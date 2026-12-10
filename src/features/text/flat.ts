/**
 * The text kind's flat render (C2b; ARCH §6.5 as amended). `layoutFlatText` lays the box out off-screen exactly as
 * `mountText` shows it (`styleBox`, the `.root` class, light paper in the light theme: the look a selection PNG
 * prints), loads the fonts its text uses (a font that fails or stalls falls back, as the DOM does) and reads that
 * layout once into a plan. `paintFlatText` replays the plan on any canvas in page pt: backgrounds and borders,
 * underlines, the text word by word at the DOM's own positions, line-throughs, list markers and checkboxes, all
 * turned about the box centre as the host's CSS rotation turns it.
 */
import type * as Y from 'yjs';
import type { Ctx2D, FlatPainter, FlatRenderEnv } from '@/engine/types';
import type { ItemRecord, TextItemRecord } from '@/model';
import { styleBox } from './box';
import { renderStatic } from './static/render';
import styles from './text.module.css';

/** How long the flat render waits for a font before the text draws in its fallback. */
export const FLAT_FONT_WAIT_MS = 3000;

/** The checkbox outline Chrome and WebKit draw on light paper. */
const CHECK_BORDER = '#767676';

export type FlatTextOp =
  | {
      readonly op: 'rect';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly radius: number;
      readonly color: string;
      readonly alpha: number;
    }
  | {
      readonly op: 'text';
      readonly x: number;
      /** The alphabetic baseline. */
      readonly y: number;
      readonly text: string;
      /** A canvas `font` shorthand (style, weight, px size, the resolved family list). */
      readonly font: string;
      readonly color: string;
      readonly alpha: number;
      /** CSS `letter-spacing`: `normal` or px. */
      readonly spacing: string;
      /** `left`: the run starts at `x`; `right`: it ends at `x`. */
      readonly align: 'left' | 'right';
      /** The DOM's width for the run; a wider canvas run is condensed to it, never spills into the next word. */
      readonly width: number;
    }
  | {
      readonly op: 'check';
      readonly x: number;
      readonly y: number;
      readonly size: number;
      readonly checked: boolean;
      /** The checked fill (`accent-color`). */
      readonly color: string;
      readonly alpha: number;
    }
  | {
      /** A list bullet WebKit draws as a shape: a disc, a circle or a square in `size`, top-left at `x`, `y`. */
      readonly op: 'dot';
      readonly shape: 'disc' | 'circle' | 'square';
      readonly x: number;
      readonly y: number;
      readonly size: number;
      readonly color: string;
      readonly alpha: number;
    };

export interface FlatTextPlan {
  /** The host's top-left in page pt and its laid-out size: the rotation turns about its centre, as in CSS. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rot: number;
  /** Host-local pt, unrotated, in paint order. */
  readonly ops: readonly FlatTextOp[];
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function fillBox(ctx: Ctx2D, op: Extract<FlatTextOp, { op: 'rect' }>): void {
  ctx.fillStyle = op.color;
  if (op.radius > 0 && typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(op.x, op.y, op.w, op.h, Math.min(op.radius, op.w / 2, op.h / 2));
    ctx.fill();
  } else {
    ctx.fillRect(op.x, op.y, op.w, op.h);
  }
}

function drawText(ctx: Ctx2D, op: Extract<FlatTextOp, { op: 'text' }>): void {
  ctx.font = op.font;
  ctx.fillStyle = op.color;
  ctx.textAlign = op.align;
  if ('letterSpacing' in ctx) ctx.letterSpacing = op.spacing === 'normal' ? '0px' : op.spacing;
  // The DOM draws an upright line of text on a whole device-pixel row; so does the canvas.
  let y = op.y;
  const m = ctx.getTransform();
  if (m.b === 0 && m.c === 0 && m.d !== 0) y = (Math.round(m.d * y + m.f) - m.f) / m.d;
  if (Number.isFinite(op.width) && op.width > 0) {
    // Sub-pixel rounding in the DOM's widths is not a reason to condense.
    ctx.fillText(op.text, op.x, y, op.width * 1.01 + 0.5);
  } else {
    ctx.fillText(op.text, op.x, y);
  }
}

function drawCheck(ctx: Ctx2D, op: Extract<FlatTextOp, { op: 'check' }>): void {
  const { x, y, size: s } = op;
  const radius = s * 0.15;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, s, s, radius);
  else ctx.rect(x, y, s, s);
  if (op.checked) {
    ctx.fillStyle = op.color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + s * 0.22, y + s * 0.52);
    ctx.lineTo(x + s * 0.42, y + s * 0.72);
    ctx.lineTo(x + s * 0.78, y + s * 0.3);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = s * 0.12;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.beginPath();
    const inset = Math.min(0.5, s / 4);
    if (typeof ctx.roundRect === 'function')
      ctx.roundRect(x + inset, y + inset, s - inset * 2, s - inset * 2, radius);
    else ctx.rect(x + inset, y + inset, s - inset * 2, s - inset * 2);
    ctx.strokeStyle = CHECK_BORDER;
    ctx.lineWidth = Math.min(1, s / 8);
    ctx.stroke();
  }
}

function drawDot(ctx: Ctx2D, op: Extract<FlatTextOp, { op: 'dot' }>): void {
  const { x, y, size: s } = op;
  if (op.shape === 'square') {
    ctx.fillStyle = op.color;
    ctx.fillRect(x, y, s, s);
    return;
  }
  ctx.beginPath();
  if (op.shape === 'disc') {
    ctx.ellipse(x + s / 2, y + s / 2, s / 2, s / 2, 0, 0, Math.PI * 2);
    ctx.fillStyle = op.color;
    ctx.fill();
  } else {
    ctx.ellipse(
      x + s / 2,
      y + s / 2,
      Math.max(0, s / 2 - 0.5),
      Math.max(0, s / 2 - 0.5),
      0,
      0,
      Math.PI * 2,
    );
    ctx.strokeStyle = op.color;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/** Replays a plan in page pt (the caller set the pt → device px transform). */
export function paintFlatText(ctx: Ctx2D, plan: FlatTextPlan): void {
  ctx.save();
  try {
    ctx.translate(plan.x + plan.w / 2, plan.y + plan.h / 2);
    if (plan.rot !== 0) ctx.rotate(plan.rot);
    ctx.translate(-plan.w / 2, -plan.h / 2);
    ctx.textBaseline = 'alphabetic';
    if ('fontKerning' in ctx) ctx.fontKerning = 'normal';
    for (const op of plan.ops) {
      ctx.globalAlpha = op.alpha;
      if (op.op === 'rect') fillBox(ctx, op);
      else if (op.op === 'text') drawText(ctx, op);
      else if (op.op === 'dot') drawDot(ctx, op);
      else drawCheck(ctx, op);
    }
  } finally {
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------------------------------

/** The canvas `font` for an element's computed style (`var(...)` already resolved). */
export function canvasFont(cs: CSSStyleDeclaration): string {
  const style = cs.fontStyle === '' ? 'normal' : cs.fontStyle;
  const weight = cs.fontWeight === '' ? '400' : cs.fontWeight;
  return `${style} ${weight} ${cs.fontSize} ${cs.fontFamily}`;
}

function transparent(color: string): boolean {
  return (
    color === '' ||
    color === 'transparent' ||
    /^rgba\(.*,\s*0(\.0+)?\)$/.test(color) ||
    /\/\s*0(\.0+)?\)$/.test(color)
  );
}

function px(value: string): number {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function withTimeout(task: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    task.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}

/**
 * Whether outside list markers follow WebKit's placement (every iPad browser; Safari on the Mac) rather than Blink's.
 * Layout reports no marker boxes, and the two engines place and draw bullets and numbers differently.
 */
export function webkitMarkers(): boolean {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  return ua.includes('AppleWebKit/') && !/(Chrome|Chromium|Edg|OPR)\//.test(ua);
}

function graphemes(text: string): string[] {
  const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Segmenter === undefined) return Array.from(text);
  return Array.from(
    new Segmenter(undefined, { granularity: 'grapheme' }).segment(text),
    (s) => s.segment,
  );
}

const ROMAN: readonly (readonly [number, string])[] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];

function roman(n: number): string {
  let out = '';
  let rest = n;
  for (const [value, digits] of ROMAN) {
    while (rest >= value) {
      out += digits;
      rest -= value;
    }
  }
  return out;
}

function alpha(n: number): string {
  let out = '';
  let rest = n;
  while (rest > 0) {
    rest -= 1;
    out = String.fromCharCode(97 + (rest % 26)) + out;
    rest = Math.floor(rest / 26);
  }
  return out;
}

/** The UA's outside `::marker` text for a list item (with its suffix), or `null` when none shows. */
export function markerText(type: string, ordinal: number): string | null {
  switch (type) {
    case 'disc':
      return '\u2022 ';
    case 'circle':
      return '\u25E6 ';
    case 'square':
      return '\u25AA ';
    case 'decimal':
      return `${String(ordinal)}. `;
    case 'lower-alpha':
    case 'lower-latin':
      return ordinal > 0 ? `${alpha(ordinal)}. ` : `${String(ordinal)}. `;
    case 'upper-alpha':
    case 'upper-latin':
      return ordinal > 0 ? `${alpha(ordinal).toUpperCase()}. ` : `${String(ordinal)}. `;
    case 'lower-roman':
      return ordinal > 0 && ordinal < 4000 ? `${roman(ordinal)}. ` : `${String(ordinal)}. `;
    case 'upper-roman':
      return ordinal > 0 && ordinal < 4000
        ? `${roman(ordinal).toUpperCase()}. `
        : `${String(ordinal)}. `;
    default:
      return null;
  }
}

function ordinalOf(li: Element): number {
  const list = li.parentElement;
  const start = list?.tagName === 'OL' ? Number.parseInt(list.getAttribute('start') ?? '1', 10) : 1;
  let n = Number.isFinite(start) ? start : 1;
  for (let s = li.previousElementSibling; s !== null; s = s.previousElementSibling) {
    if (s.tagName === 'LI') n += 1;
  }
  return n;
}

interface Metrics {
  readonly ascent: number;
  readonly descent: number;
}

/** Reads the box's layout into a plan; `host` and `root` are laid out in the document. */
function readPlan(item: TextItemRecord, host: HTMLElement, root: HTMLElement): FlatTextPlan {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? window;
  const origin = host.getBoundingClientRect();
  const local = (r: DOMRect): Box => ({
    x: r.left - origin.left,
    y: r.top - origin.top,
    w: r.width,
    h: r.height,
  });
  const styleCache = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (el: Element): CSSStyleDeclaration => {
    let cs = styleCache.get(el);
    if (cs === undefined) {
      cs = view.getComputedStyle(el);
      styleCache.set(el, cs);
    }
    return cs;
  };
  const alphaCache = new Map<Element, number>();
  const alphaOf = (el: Element): number => {
    const known = alphaCache.get(el);
    if (known !== undefined) return known;
    const own = el === host ? 1 : Number.parseFloat(styleOf(el).opacity);
    const parent = el === host || el.parentElement === null ? 1 : alphaOf(el.parentElement);
    const value = (Number.isFinite(own) ? own : 1) * parent;
    alphaCache.set(el, value);
    return value;
  };
  const probe = measureContext(doc);
  const metricsCache = new Map<string, Metrics>();
  const metricsOf = (font: string, size: number): Metrics => {
    let m = metricsCache.get(font);
    if (m === undefined) {
      let read: TextMetrics | null = null;
      if (probe !== null) {
        probe.font = font;
        read = probe.measureText('Hg');
      }
      const ascent = read?.fontBoundingBoxAscent;
      const descent = read?.fontBoundingBoxDescent;
      m =
        ascent !== undefined && descent !== undefined && Number.isFinite(ascent + descent)
          ? { ascent, descent }
          : { ascent: size * 0.8, descent: size * 0.2 };
      metricsCache.set(font, m);
    }
    return m;
  };
  /**
   * The alphabetic baseline of a text fragment. A fragment's box sits a fixed distance above its baseline: the
   * font's ascent as layout rounds it (to device px in Blink, to CSS px in WebKit). A probe measures that distance
   * in the same font and line height (a zero-size inline-block sits on the baseline), so the canvas baseline lands on
   * the DOM's pixel row; without a measure, the box centres the canvas font's ascent + descent (half-leading).
   */
  const lift = new Map<string, number | null>();
  const ascentOf = (font: string, lineHeight: string): number | null => {
    const key = `${font}|${lineHeight}|${String(view.devicePixelRatio)}`;
    if (lift.has(key)) return lift.get(key) ?? null;
    const cached = ascents.get(key);
    if (cached !== undefined) return cached;
    const line = doc.createElement('div');
    line.style.cssText = `position:absolute;left:0;top:0;white-space:pre;font:${font};line-height:${lineHeight};`;
    const text = doc.createTextNode('Hg');
    const mark = doc.createElement('span');
    mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline;';
    line.append(text, mark);
    (host.parentElement ?? host).append(line);
    let value: number | null = null;
    try {
      const span = doc.createRange();
      span.selectNodeContents(text);
      const box = Array.from(span.getClientRects()).find((b) => b.height > 0);
      const at = mark.getBoundingClientRect().top;
      if (box !== undefined && Number.isFinite(at - box.top)) value = at - box.top;
    } finally {
      line.remove();
    }
    lift.set(key, value);
    if (value !== null && fontReady(doc, font)) ascents.set(key, value);
    return value;
  };
  const baselineOf = (box: Box, m: Metrics, el?: Element): number => {
    if (el !== undefined) {
      const cs = styleOf(el);
      const ascent = ascentOf(canvasFont(cs), cs.lineHeight);
      if (ascent !== null) return box.y + ascent;
    }
    return box.y + (box.h - (m.ascent + m.descent)) / 2 + m.ascent;
  };
  const range = doc.createRange();

  const backs: FlatTextOp[] = [];
  const unders: FlatTextOp[] = [];
  const texts: FlatTextOp[] = [];
  const strikes: FlatTextOp[] = [];
  const marks: FlatTextOp[] = [];

  // Backgrounds and borders (a highlight's mark, a quote's rule), in document order.
  for (const el of root.querySelectorAll('*')) {
    if (el.tagName === 'INPUT') continue;
    const cs = styleOf(el);
    if (cs.display === 'none') continue;
    const a = alphaOf(el);
    const boxes =
      cs.display === 'inline'
        ? Array.from(el.getClientRects(), local)
        : [local(el.getBoundingClientRect())];
    const nonEmpty = boxes.filter((b) => b.w > 0 && b.h > 0);
    if (!transparent(cs.backgroundColor)) {
      const radius = px(cs.borderTopLeftRadius);
      for (const b of nonEmpty)
        backs.push({ op: 'rect', ...b, radius, color: cs.backgroundColor, alpha: a });
    }
    const sides = [
      ['Top', (b: Box, w: number): Box => ({ x: b.x, y: b.y, w: b.w, h: w })],
      ['Right', (b: Box, w: number): Box => ({ x: b.x + b.w - w, y: b.y, w, h: b.h })],
      ['Bottom', (b: Box, w: number): Box => ({ x: b.x, y: b.y + b.h - w, w: b.w, h: w })],
      ['Left', (b: Box, w: number): Box => ({ x: b.x, y: b.y, w, h: b.h })],
    ] as const;
    for (const [side, edge] of sides) {
      const width = px(cs.getPropertyValue(`border-${side.toLowerCase()}-width`));
      const line = cs.getPropertyValue(`border-${side.toLowerCase()}-style`);
      const color = cs.getPropertyValue(`border-${side.toLowerCase()}-color`);
      if (width <= 0 || line === 'none' || line === 'hidden' || transparent(color)) continue;
      for (const b of nonEmpty)
        backs.push({ op: 'rect', ...edge(b, width), radius: 0, color, alpha: a });
    }
  }

  // Text, word by word at the DOM's positions, and its decorations per line fragment.
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    const el = node.parentElement;
    if (text.trim() === '' || el === null) continue;
    const cs = styleOf(el);
    const font = canvasFont(cs);
    const size = px(cs.fontSize);
    const m = metricsOf(font, size);
    const run = {
      font,
      color: cs.color,
      alpha: alphaOf(el),
      spacing: cs.letterSpacing,
    };
    const push = (value: string, box: Box): void => {
      texts.push({
        op: 'text',
        x: box.x,
        y: baselineOf(box, m, el),
        text: value,
        align: 'left',
        width: box.w,
        ...run,
      });
    };
    for (const word of text.matchAll(/\S+/gu)) {
      const start = word.index;
      const value = word[0];
      range.setStart(node, start);
      range.setEnd(node, start + value.length);
      const boxes = Array.from(range.getClientRects(), local).filter((b) => b.w > 0 || b.h > 0);
      const [only] = boxes;
      if (only === undefined) continue;
      if (boxes.length === 1) {
        push(value, only);
        continue;
      }
      // A word the box broke over lines: its graphemes grouped by line.
      let offset = start;
      let line: { text: string; box: Box } | null = null;
      for (const g of graphemes(value)) {
        range.setStart(node, offset);
        range.setEnd(node, offset + g.length);
        offset += g.length;
        const r = Array.from(range.getClientRects(), local).find((b) => b.w > 0 || b.h > 0);
        if (r === undefined) {
          if (line !== null) line.text += g;
          continue;
        }
        if (line !== null && Math.abs(r.y - line.box.y) < 1) {
          line.text += g;
          line.box = { ...line.box, w: r.x + r.w - line.box.x };
        } else {
          if (line !== null) push(line.text, line.box);
          line = { text: g, box: r };
        }
      }
      if (line !== null) push(line.text, line.box);
    }
    // Decorations come from the element that declares them, in its colour (CSS text-decoration propagation).
    const lines: { readonly kind: 'underline' | 'line-through'; readonly color: string }[] = [];
    for (let e: Element | null = el; e !== null && e !== host; e = e.parentElement) {
      const ds = styleOf(e);
      const declared = ds.textDecorationLine || ds.getPropertyValue('-webkit-text-decoration-line');
      const color = ds.textDecorationColor || ds.color;
      if (declared.includes('underline')) lines.push({ kind: 'underline', color });
      if (declared.includes('line-through')) lines.push({ kind: 'line-through', color });
    }
    if (lines.length > 0) {
      range.selectNodeContents(node);
      const fragments = Array.from(range.getClientRects(), local).filter((b) => b.w > 0);
      // Chrome's auto thickness and offsets: max(1, size / 10); underline a gap below the baseline, line-through a
      // third of the ascent above it.
      const thick = Math.max(1, size / 10);
      for (const b of fragments) {
        const baseline = baselineOf(b, m, el);
        for (const line of lines) {
          if (line.kind === 'underline') {
            const gap = Math.max(1, Math.ceil(thick / 2));
            unders.push({
              op: 'rect',
              x: b.x,
              y: baseline + gap,
              w: b.w,
              h: thick,
              radius: 0,
              color: line.color,
              alpha: run.alpha,
            });
          } else {
            strikes.push({
              op: 'rect',
              x: b.x,
              y: baseline - m.ascent / 3 - thick / 2,
              w: b.w,
              h: thick,
              radius: 0,
              color: line.color,
              alpha: run.alpha,
            });
          }
        }
      }
    }
  }

  // Outside list markers (the UA's `::marker`), on the item's first baseline. No DOM API reports where a marker
  // sits, so this follows the engines' own placement (Blink `ListMarker::InlineMarginsForOutside`, WebKit
  // `RenderListMarker::updateInlineMargins`): a bullet's box starts `ascent × 2/3 + 8` before the item, Blink
  // drawing the counter style's glyph in it and WebKit a shape; a number and its suffix end at the item in both
  // engines (checked on WebKit in the C2b fidelity shots), in the tabular figures the UA's `::marker` style asks for.
  const webkit = webkitMarkers();
  const tabular = (font: string, text: string): { glyphs: Box[]; width: number } => {
    const span = doc.createElement('span');
    span.style.cssText = `position:absolute;left:0;top:0;white-space:pre;font:${font};font-variant-numeric:tabular-nums;letter-spacing:normal;`;
    span.textContent = text;
    (host.parentElement ?? host).append(span);
    try {
      const node = span.firstChild;
      if (node === null) return { glyphs: [], width: 0 };
      range.selectNodeContents(node);
      const whole = Array.from(range.getClientRects()).find((b) => b.width > 0);
      if (whole === undefined) return { glyphs: [], width: 0 };
      const glyphs: Box[] = [];
      let offset = 0;
      for (const g of graphemes(text)) {
        range.setStart(node, offset);
        range.setEnd(node, offset + g.length);
        offset += g.length;
        const r = Array.from(range.getClientRects()).find((b) => b.width > 0);
        if (r !== undefined) glyphs.push({ x: r.left - whole.left, y: 0, w: r.width, h: r.height });
        else glyphs.push({ x: Number.NaN, y: 0, w: 0, h: 0 });
      }
      return { glyphs, width: whole.width };
    } finally {
      span.remove();
    }
  };
  for (const li of root.querySelectorAll('li')) {
    if (li.dataset.type === 'taskItem') continue;
    const cs = styleOf(li);
    if (cs.display !== 'list-item') continue;
    const type = cs.listStyleType;
    const value = markerText(type, ordinalOf(li));
    if (value === null) continue;
    const font = canvasFont(cs);
    const m = metricsOf(font, px(cs.fontSize));
    const itemBox = local(li.getBoundingClientRect());
    let first: Box | undefined;
    let firstMetrics = m;
    let firstEl: Element | undefined;
    const inner = doc.createTreeWalker(li, NodeFilter.SHOW_TEXT);
    for (let t = inner.nextNode(); t !== null && first === undefined; t = inner.nextNode()) {
      if ((t.nodeValue ?? '').trim() === '' || t.parentElement === null) continue;
      range.selectNodeContents(t);
      first = Array.from(range.getClientRects(), local).find((b) => b.w > 0);
      const ts = styleOf(t.parentElement);
      firstMetrics = metricsOf(canvasFont(ts), px(ts.fontSize));
      firstEl = t.parentElement;
    }
    const lineHeight = px(cs.lineHeight) || px(cs.fontSize) * 1.45;
    const baseline =
      first !== undefined
        ? baselineOf(first, firstMetrics, firstEl)
        : baselineOf({ x: itemBox.x, y: itemBox.y, w: 0, h: lineHeight }, m);
    const ascent = Math.round(m.ascent);
    const twoThirds = (ascent * 2) / 3;
    const color = cs.color;
    const alpha = alphaOf(li);
    const glyph = (text: string, x: number): FlatTextOp => ({
      op: 'text',
      x,
      y: baseline,
      text,
      font,
      color,
      alpha,
      spacing: 'normal',
      align: 'left',
      width: Number.POSITIVE_INFINITY,
    });
    if (type === 'disc' || type === 'circle' || type === 'square') {
      const start = itemBox.x - (webkit ? Math.trunc(twoThirds) : Math.round(twoThirds)) - 8;
      if (webkit) {
        const a23 = Math.trunc(twoThirds);
        marks.push({
          op: 'dot',
          shape: type,
          x: start + 1,
          y: baseline - ascent + Math.trunc((3 * (ascent - a23)) / 2),
          size: Math.trunc((a23 + 1) / 2),
          color,
          alpha,
        });
      } else {
        marks.push(glyph(value.trimEnd(), start));
      }
      continue;
    }
    const { glyphs, width } = tabular(font, value);
    const start = itemBox.x - width;
    if (probe !== null) probe.font = font;
    for (const [i, g] of graphemes(value).entries()) {
      const box = glyphs[i];
      if (g.trim() === '' || box === undefined || !Number.isFinite(box.x)) continue;
      // The canvas has no tabular figures: each glyph centres in its tabular cell.
      const advance = probe?.measureText(g).width;
      const inset = advance !== undefined && Number.isFinite(advance) ? (box.w - advance) / 2 : 0;
      marks.push(glyph(g, start + box.x + inset));
    }
  }

  // Task checkboxes.
  for (const input of root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
    const b = local(input.getBoundingClientRect());
    if (b.w <= 0 || b.h <= 0) continue;
    const cs = styleOf(input);
    const accent = cs.accentColor === '' || cs.accentColor === 'auto' ? cs.color : cs.accentColor;
    marks.push({
      op: 'check',
      x: b.x,
      y: b.y,
      size: Math.min(b.w, b.h),
      checked: input.checked,
      color: accent,
      alpha: alphaOf(input),
    });
  }

  return {
    x: item.frame.x,
    y: item.frame.y,
    w: origin.width,
    h: origin.height,
    rot: item.frame.rot,
    ops: [...backs, ...unders, ...texts, ...strikes, ...marks],
  };
}

/** Loads every font the laid-out text uses, each for the text it draws; failures and stalls fall back. */
async function loadFonts(root: HTMLElement): Promise<void> {
  const doc = root.ownerDocument;
  const fonts = (doc as Partial<Document>).fonts;
  if (fonts === undefined) return;
  const view = doc.defaultView ?? window;
  const wanted = new Map<string, string>();
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const el = node.parentElement;
    const text = node.nodeValue ?? '';
    if (el === null || text.trim() === '') continue;
    const font = canvasFont(view.getComputedStyle(el));
    wanted.set(font, (wanted.get(font) ?? '') + text);
  }
  await Promise.all(
    Array.from(wanted, ([font, text]) => {
      let task: Promise<unknown>;
      try {
        task = fonts.load(font, text);
      } catch (error) {
        task = Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
      return withTimeout(task, FLAT_FONT_WAIT_MS);
    }),
  );
}

/**
 * Off-screen stages by page size, shared by the layouts that overlap (a render prepares all its boxes at once): each
 * box adds its host, and a stage leaves the document, hosts and all, when its last layout ends. Nothing leaves a
 * stage while layouts still read it, so the boxes of one render share one layout pass.
 */
const stages = new Map<string, { readonly el: HTMLElement; users: number }>();

function enterStage(
  doc: Document,
  pageSize: { readonly w: number; readonly h: number },
): { readonly el: HTMLElement; readonly leave: () => void } {
  const key = `${String(pageSize.w)}x${String(pageSize.h)}`;
  let stage = stages.get(key);
  if (stage === undefined || !stage.el.isConnected || stage.el.ownerDocument !== doc) {
    // Page-wide, so an auto-width box stops at the page edge; light theme and light paper (the PNG's print look).
    const el = doc.createElement('div');
    el.dataset.theme = 'light';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = `position:fixed;left:-100000px;top:0;width:${String(pageSize.w)}px;height:${String(pageSize.h)}px;visibility:hidden;pointer-events:none;`;
    doc.body.append(el);
    stage = { el, users: 0 };
    stages.set(key, stage);
  }
  const entered = stage;
  entered.users += 1;
  return {
    el: entered.el,
    leave: () => {
      entered.users -= 1;
      if (entered.users > 0) return;
      entered.el.remove();
      if (stages.get(key) === entered) stages.delete(key);
    },
  };
}

/**
 * Baseline probes (`readPlan`'s `ascentOf`) by font, line height and device scale, kept across layouts once the font
 * has loaded (never a fallback's): a probe changes the document, and the next box's read would lay it out again.
 */
const ascents = new Map<string, number>();

/** One measuring canvas per document, shared by every read (a canvas per box costs a context and its fonts). */
const measurers = new WeakMap<Document, HTMLCanvasElement>();

function measureContext(doc: Document): CanvasRenderingContext2D | null {
  let canvas = measurers.get(doc);
  if (canvas === undefined) {
    canvas = doc.createElement('canvas');
    measurers.set(doc, canvas);
  }
  // The same context each time after the first.
  return canvas.getContext('2d');
}

function fontReady(doc: Document, font: string): boolean {
  const fonts = (doc as Partial<Document>).fonts as Partial<FontFaceSet> | undefined;
  try {
    return fonts?.check?.(font) === true;
  } catch {
    // A font list the set cannot parse.
    return false;
  }
}

/**
 * Lays the box out as the editor does (in a shared page-wide stage, light theme and light paper) and reads it into a
 * plan; `null` when the box shows no text.
 */
export async function layoutFlatText(
  item: TextItemRecord,
  fragment: Y.XmlFragment,
  pageSize: { readonly w: number; readonly h: number },
): Promise<FlatTextPlan | null> {
  const doc = document;
  const host = doc.createElement('div');
  const root = doc.createElement('div');
  root.className = styles.root ?? '';
  host.append(root);
  styleBox(host, root, item, 'light');
  // The canvas turns the plan about the same centre; the stage lays the box out unrotated.
  host.style.transform = '';
  renderStatic(fragment, root);
  if (root.textContent === '' && root.querySelector('input,li') === null) return null;
  const stage = enterStage(doc, pageSize);
  stage.el.append(host);
  try {
    // Every box of a render joins the stage before the first one reads a style or a box, so the document resolves
    // their styles once and lays them out once.
    await Promise.resolve();
    await loadFonts(root);
    return readPlan(item, host, root);
  } finally {
    stage.leave();
  }
}

/** `ItemKind.flatRender` for text (C2b). */
export async function flatRenderText(
  item: ItemRecord,
  env: FlatRenderEnv,
): Promise<FlatPainter | null> {
  if (item.kind !== 'text') return null;
  const fragment = env.page.textFragment(item.id);
  if (fragment === null) return null;
  const plan = await layoutFlatText(item as TextItemRecord, fragment, env.pageSize);
  if (plan === null || plan.ops.length === 0) return null;
  return (ctx) => {
    paintFlatText(ctx, plan);
  };
}
