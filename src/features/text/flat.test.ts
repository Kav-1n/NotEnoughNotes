// @vitest-environment jsdom
/**
 * C2b: the text kind's flat render. `paintFlatText` replays a plan on a recording context (fonts, colours, positions,
 * the rotation about the box centre); `layoutFlatText` reads a laid-out box into that plan. jsdom has no layout, so
 * the layout tests give the DOM a fixed geometry (8 px per character, 20 px lines) and computed styles, and stub
 * `document.fonts`: what they check is what the plan takes from the DOM and that every run font is loaded first, a
 * failing or stalled font falling back.
 */
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx2D, FlatRenderEnv } from '@/engine/types';
import type { ItemRecord, PageAccessor, TextItemRecord } from '@/model';
import { createRecordingContext, type RecordingContext2D } from '@/test/recordingContext';
import { buildTextContent, type TextDocNode } from './content';
import {
  canvasFont,
  FLAT_FONT_WAIT_MS,
  flatRenderText,
  layoutFlatText,
  markerText,
  paintFlatText,
  webkitMarkers,
  type FlatTextOp,
  type FlatTextPlan,
} from './flat';

function asCtx(rc: RecordingContext2D): Ctx2D {
  return rc as unknown as Ctx2D;
}

const TEXT: Extract<FlatTextOp, { op: 'text' }> = {
  op: 'text',
  x: 4,
  y: 18,
  text: 'Hello',
  font: 'italic 700 16px Inter, sans-serif',
  color: 'rgb(25, 24, 32)',
  alpha: 1,
  spacing: 'normal',
  align: 'left',
  width: 40,
};

describe('paintFlatText', () => {
  it('turns the plan about the box centre and draws each run with its font, colour and DOM width', () => {
    const rc = createRecordingContext();
    const plan: FlatTextPlan = {
      x: 100,
      y: 200,
      w: 80,
      h: 40,
      rot: Math.PI / 6,
      ops: [
        TEXT,
        {
          ...TEXT,
          x: 52,
          text: 'world',
          font: 'normal 400 16px Inter, sans-serif',
          color: '#3D4DB7',
          alpha: 0.5,
        },
      ],
    };
    paintFlatText(asCtx(rc), plan);
    const moves = rc.calls().filter((c) => ['translate', 'rotate'].includes(c.method));
    expect(moves.map((c) => [c.method, ...c.args])).toEqual([
      ['translate', 140, 220],
      ['rotate', Math.PI / 6],
      ['translate', -40, -20],
    ]);
    const texts = rc.calls('fillText');
    expect(texts.map((c) => c.args)).toEqual([
      ['Hello', 4, 18, 40 * 1.01 + 0.5],
      ['world', 52, 18, 40 * 1.01 + 0.5],
    ]);
    // The state each run was drawn with, in order.
    const sets = rc.log.filter((e) => e.kind === 'set').map((e) => [e.prop, e.value]);
    expect(sets).toEqual([
      ['textBaseline', 'alphabetic'],
      ['globalAlpha', 1],
      ['font', 'italic 700 16px Inter, sans-serif'],
      ['fillStyle', 'rgb(25, 24, 32)'],
      ['textAlign', 'left'],
      ['globalAlpha', 0.5],
      ['font', 'normal 400 16px Inter, sans-serif'],
      ['fillStyle', '#3D4DB7'],
      ['textAlign', 'left'],
    ]);
    // Balanced: the caller's transform and state come back.
    expect(rc.calls('save')).toHaveLength(1);
    expect(rc.calls('restore')).toHaveLength(1);
    expect(rc.getTransform()).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  });

  it('does not rotate an upright box, and draws a right-aligned run without a width at its full width', () => {
    const rc = createRecordingContext();
    const marker = {
      ...TEXT,
      text: '1. ',
      align: 'right' as const,
      width: Number.POSITIVE_INFINITY,
    };
    paintFlatText(asCtx(rc), { x: 0, y: 0, w: 10, h: 10, rot: 0, ops: [marker] });
    expect(rc.calls('rotate')).toHaveLength(0);
    expect(rc.calls('fillText').map((c) => c.args)).toEqual([['1. ', 4, 18]]);
    expect(rc.textAlign).toBe('start');
  });

  it('draws WebKit’s bullet shapes: a filled disc, a stroked circle and a filled square', () => {
    const rc = createRecordingContext();
    const dot = { op: 'dot', x: 10, y: 20, size: 6, color: 'rgb(25, 24, 32)', alpha: 1 } as const;
    paintFlatText(asCtx(rc), {
      x: 0,
      y: 0,
      w: 100,
      h: 40,
      rot: 0,
      ops: [
        { ...dot, shape: 'disc' },
        { ...dot, shape: 'circle', color: '#3D4DB7' },
        { ...dot, shape: 'square', alpha: 0.5 },
      ],
    });
    expect(rc.calls('ellipse').map((c) => c.args.slice(0, 4))).toEqual([
      [13, 23, 3, 3],
      // The circle's 1 px outline lies inside the bullet's box.
      [13, 23, 2.5, 2.5],
    ]);
    expect(rc.calls('fill')).toHaveLength(1);
    expect(rc.calls('stroke')).toHaveLength(1);
    expect(rc.calls('fillRect').map((c) => c.args)).toEqual([[10, 20, 6, 6]]);
    const sets = rc.log
      .filter((e) => e.kind === 'set' && e.prop !== 'textBaseline')
      .map((e) => (e.kind === 'set' ? `${e.prop}=${String(e.value)}` : ''));
    expect(sets).toEqual([
      'globalAlpha=1',
      'fillStyle=rgb(25, 24, 32)',
      'globalAlpha=1',
      'strokeStyle=#3D4DB7',
      'lineWidth=1',
      'globalAlpha=0.5',
      'fillStyle=rgb(25, 24, 32)',
    ]);
  });

  it('sets letter-spacing and kerning where the canvas has them', () => {
    const rc = createRecordingContext();
    const spaced = Object.assign(rc, { letterSpacing: '0px', fontKerning: 'auto' });
    const seen: string[] = [];
    const fillText = rc.fillText.bind(rc);
    vi.spyOn(rc, 'fillText').mockImplementation((text, x, y, maxWidth) => {
      seen.push(`${text}:${spaced.letterSpacing}:${spaced.fontKerning}`);
      fillText(text, x, y, maxWidth);
    });
    paintFlatText(asCtx(rc), {
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      rot: 0,
      ops: [
        { ...TEXT, spacing: '1.5px' },
        { ...TEXT, text: 'plain', spacing: 'normal' },
      ],
    });
    expect(seen).toEqual(['Hello:1.5px:normal', 'plain:0px:normal']);
  });

  it('fills backgrounds (rounded where the DOM rounds them), decorations and checkboxes', () => {
    const rc = createRecordingContext();
    paintFlatText(asCtx(rc), {
      x: 0,
      y: 0,
      w: 100,
      h: 40,
      rot: 0,
      ops: [
        { op: 'rect', x: 2, y: 3, w: 30, h: 20, radius: 3, color: 'rgb(255, 224, 102)', alpha: 1 },
        { op: 'rect', x: 4, y: 22, w: 30, h: 1.6, radius: 0, color: 'rgb(25, 24, 32)', alpha: 1 },
        { op: 'check', x: 0, y: 24, size: 13, checked: true, color: 'rgb(113, 81, 184)', alpha: 1 },
        {
          op: 'check',
          x: 20,
          y: 24,
          size: 13,
          checked: false,
          color: 'rgb(113, 81, 184)',
          alpha: 1,
        },
      ],
    });
    expect(rc.calls('roundRect')[0]?.args).toEqual([2, 3, 30, 20, 3]);
    expect(rc.calls('fillRect').map((c) => c.args)).toEqual([[4, 22, 30, 1.6]]);
    const styles = rc.log
      .filter((e) => e.kind === 'set' && (e.prop === 'fillStyle' || e.prop === 'strokeStyle'))
      .map((e) => (e.kind === 'set' ? `${e.prop}=${String(e.value)}` : ''));
    expect(styles).toEqual([
      'fillStyle=rgb(255, 224, 102)',
      'fillStyle=rgb(25, 24, 32)',
      // Checked: the accent fill and a white tick.
      'fillStyle=rgb(113, 81, 184)',
      'strokeStyle=#FFFFFF',
      // Unchecked: white with the UA's grey outline.
      'fillStyle=#FFFFFF',
      'strokeStyle=#767676',
    ]);
    expect(rc.calls('stroke')).toHaveLength(2);
  });

  it('restores the context when a draw throws', () => {
    const rc = createRecordingContext();
    vi.spyOn(rc, 'fillText').mockImplementation(() => {
      throw new Error('lost context');
    });
    expect(() => {
      paintFlatText(asCtx(rc), { x: 0, y: 0, w: 1, h: 1, rot: 1, ops: [TEXT] });
    }).toThrow('lost context');
    expect(rc.calls('restore')).toHaveLength(1);
    expect(rc.getTransform()).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  });
});

const CHROME_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IPAD_UA =
  'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

describe('markerText, webkitMarkers and canvasFont', () => {
  it('places markers as WebKit does in Safari and every iPad browser, as Blink does in Chrome and Edge', () => {
    const ua = vi.spyOn(navigator, 'userAgent', 'get');
    ua.mockReturnValue(IPAD_UA);
    expect(webkitMarkers()).toBe(true);
    // Chrome on the iPad is WebKit too.
    ua.mockReturnValue(IPAD_UA.replace('Version/18.1', 'CriOS/131.0.6778.73'));
    expect(webkitMarkers()).toBe(true);
    ua.mockReturnValue(CHROME_UA);
    expect(webkitMarkers()).toBe(false);
    ua.mockReturnValue(`${CHROME_UA} Edg/131.0.2903.70`);
    expect(webkitMarkers()).toBe(false);
    ua.mockReturnValue('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0');
    expect(webkitMarkers()).toBe(false);
  });

  it('writes the UA marker text for each list style, with its suffix', () => {
    expect(markerText('disc', 1)).toBe('\u2022 ');
    expect(markerText('circle', 2)).toBe('\u25E6 ');
    expect(markerText('square', 3)).toBe('\u25AA ');
    expect(markerText('decimal', 12)).toBe('12. ');
    expect(markerText('lower-alpha', 1)).toBe('a. ');
    expect(markerText('lower-latin', 27)).toBe('aa. ');
    expect(markerText('upper-alpha', 28)).toBe('AB. ');
    expect(markerText('lower-roman', 4)).toBe('iv. ');
    expect(markerText('upper-roman', 1994)).toBe('MCMXCIV. ');
    expect(markerText('lower-alpha', 0)).toBe('0. ');
    expect(markerText('none', 1)).toBeNull();
  });

  it('builds the canvas font from the computed style', () => {
    const cs = {
      fontStyle: 'italic',
      fontWeight: '700',
      fontSize: '18px',
      fontFamily: '"Source Serif 4", Georgia, serif',
    };
    expect(canvasFont(cs as CSSStyleDeclaration)).toBe(
      'italic 700 18px "Source Serif 4", Georgia, serif',
    );
    expect(canvasFont({ ...cs, fontStyle: '', fontWeight: '' } as CSSStyleDeclaration)).toBe(
      'normal 400 18px "Source Serif 4", Georgia, serif',
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Layout, on a fixed fake geometry
// ---------------------------------------------------------------------------------------------------------------

const CHAR_PX = 8;
const LINE_PX = 20;
/** The host's client position; the plan is host-local. */
const HOST = { left: 1000, top: 500 };
/** Where every line starts inside the host (a list's indent, say). */
const INDENT = 24;

const ITEM: TextItemRecord = {
  id: 't1',
  kind: 'text',
  frame: { x: 90, y: 300, w: 300, h: 60, rot: 0.25 },
  z: 'a',
  createdAt: { ms: 1, counter: 0 },
  edits: {},
  style: { v: 1, face: 'serif', size: 16, color: '#191820' },
  autoWidth: false,
};

type Run = string | { readonly text: string; readonly marks: readonly string[] };

function para(...runs: readonly Run[]): TextDocNode {
  return {
    type: 'paragraph',
    content: runs.map((run) =>
      typeof run === 'string'
        ? { type: 'text', text: run }
        : { type: 'text', text: run.text, marks: run.marks.map((type) => ({ type })) },
    ),
  };
}

/** A fragment in a document, as the page keeps it (a prelim fragment cannot be read). */
function fragmentOf(...content: readonly TextDocNode[]): Y.XmlFragment {
  const fragment = buildTextContent({ type: 'doc', content });
  new Y.Doc().getMap('m').set('f', fragment);
  return fragment;
}

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    x: left,
    y: top,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  };
}

function rectList(rects: readonly DOMRect[]): DOMRectList {
  return Object.assign([...rects], {
    item: (i: number) => rects[i] ?? null,
  });
}

/** One line per paragraph or heading, in document order. */
function lineOf(el: Element): number {
  const blocks = Array.from(el.ownerDocument.querySelectorAll('p, h1'));
  const block = el.closest('p, h1') ?? el.querySelector('p, h1');
  return block === null ? 0 : Math.max(0, blocks.indexOf(block));
}

/** The column of `offset` in text node `node` on its line. */
function columnOf(node: Node, offset: number): number {
  const block = node.parentElement?.closest('p, h1');
  if (block === null || block === undefined) return offset;
  let column = 0;
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t !== null && t !== node; t = walker.nextNode()) {
    column += (t.nodeValue ?? '').length;
  }
  return column + offset;
}

function textRect(node: Node, start: number, end: number): DOMRect {
  const line = node.parentElement === null ? 0 : lineOf(node.parentElement);
  return rect(
    HOST.left + INDENT + columnOf(node, start) * CHAR_PX,
    HOST.top + line * LINE_PX,
    (end - start) * CHAR_PX,
    LINE_PX,
  );
}

/** Computed styles by tag name, over the cascade's defaults. */
function computedStyles(byTag: Readonly<Record<string, Readonly<Record<string, string>>>>) {
  const base: Readonly<Record<string, string>> = {
    display: 'block',
    fontStyle: 'normal',
    fontWeight: '400',
    fontSize: '16px',
    fontFamily: '"Source Serif 4", serif',
    color: 'rgb(25, 24, 32)',
    letterSpacing: 'normal',
    backgroundColor: 'rgba(0, 0, 0, 0)',
    borderTopLeftRadius: '0px',
    opacity: '1',
    textDecorationLine: 'none',
    textDecorationColor: '',
    listStyleType: 'none',
    lineHeight: '20px',
    accentColor: 'auto',
  };
  return (el: Element): CSSStyleDeclaration => {
    const own: Readonly<Record<string, string>> = { ...base, ...byTag[el.tagName.toLowerCase()] };
    const getPropertyValue = (name: string): string =>
      own[name.replace(/-([a-z])/gu, (_, c: string) => c.toUpperCase())] ??
      (name.endsWith('-width') ? '0px' : name.endsWith('-style') ? 'none' : '');
    return { ...own, getPropertyValue } as unknown as CSSStyleDeclaration;
  };
}

describe('layoutFlatText', () => {
  let loads: { font: string; text: string }[];
  let fontLoad: (font: string) => Promise<unknown>;
  let styleOf: (el: Element) => CSSStyleDeclaration;
  /** Where the baseline probe's inline-block sits below its text's top, or `null`: it cannot be measured. */
  let probeAscent: number | null;
  /** How many times a baseline probe was measured. */
  let probeReads: number;

  beforeEach(() => {
    loads = [];
    fontLoad = () => Promise.resolve([]);
    styleOf = computedStyles({});
    probeAscent = 16;
    probeReads = 0;
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        load: (font: string, text: string) => {
          loads.push({ font, text });
          return fontLoad(font);
        },
      },
    });
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => styleOf(el));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          font: '',
          measureText: () => ({ fontBoundingBoxAscent: 14, fontBoundingBoxDescent: 4 }),
        }) as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.parentElement?.dataset.theme === 'light') return rect(HOST.left, HOST.top, 300, 60);
      // The baseline probe: a zero-size inline-block on its text's baseline.
      if (this instanceof HTMLElement && this.style.verticalAlign === 'baseline') {
        probeReads += 1;
        return rect(HOST.left, HOST.top + (probeAscent ?? Number.NaN), 0, 0);
      }
      return rect(HOST.left + INDENT, HOST.top + lineOf(this) * LINE_PX, 200, LINE_PX);
    });
    // An inline element's boxes: one per line its text covers (here one).
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
      const texts: Node[] = [];
      const walker = this.ownerDocument.createTreeWalker(this, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t !== null; t = walker.nextNode()) texts.push(t);
      const [first] = texts;
      if (first === undefined) return rectList([]);
      const length = texts.reduce((n, t) => n + (t.nodeValue ?? '').length, 0);
      return rectList([textRect(first, 0, length)]);
    });
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value(this: Range): DOMRectList {
        if (this.startContainer.nodeType !== Node.TEXT_NODE) return rectList([]);
        if (this.endOffset <= this.startOffset) return rectList([]);
        return rectList([textRect(this.startContainer, this.startOffset, this.endOffset)]);
      },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'fonts');
    Reflect.deleteProperty(Range.prototype, 'getClientRects');
    vi.useRealTimers();
  });

  /** The probe's baseline: 16 pt below the top of a fragment's box. */
  const BASELINE = 16;
  const REGULAR = 'normal 400 16px "Source Serif 4", serif';
  const BOLD = 'normal 700 16px "Source Serif 4", serif';

  it('reads each word at its DOM position, on the DOM’s baseline, in its font and colour', async () => {
    styleOf = computedStyles({ strong: { fontWeight: '700', color: 'rgb(61, 77, 183)' } });
    const plan = await layoutFlatText(
      ITEM,
      fragmentOf(para('Hello ', { text: 'bold', marks: ['bold'] }, ' world')),
      { w: 612, h: 792 },
    );
    if (plan === null) throw new Error('No plan');
    expect([plan.x, plan.y, plan.w, plan.h, plan.rot]).toEqual([90, 300, 300, 60, 0.25]);
    const texts = plan.ops.flatMap((op) =>
      op.op === 'text' ? [[op.text, op.x, op.y, op.width, op.font, op.color]] : [],
    );
    expect(texts).toEqual([
      ['Hello', INDENT, BASELINE, 5 * CHAR_PX, REGULAR, 'rgb(25, 24, 32)'],
      ['bold', INDENT + 6 * CHAR_PX, BASELINE, 4 * CHAR_PX, BOLD, 'rgb(61, 77, 183)'],
      ['world', INDENT + 11 * CHAR_PX, BASELINE, 5 * CHAR_PX, REGULAR, 'rgb(25, 24, 32)'],
    ]);
    // Every run font was loaded first, each for the text it draws.
    expect(loads).toEqual([
      { font: REGULAR, text: 'Hello  world' },
      { font: BOLD, text: 'bold' },
    ]);
    // The off-screen stage is gone.
    expect(document.body.childElementCount).toBe(0);
  });

  it('puts the baseline where the probe finds it, else centres the font in the line box', async () => {
    const words = async () =>
      (
        await layoutFlatText(ITEM, fragmentOf(para('Hello'), para('again')), { w: 612, h: 792 })
      )?.ops.flatMap((op) => (op.op === 'text' ? [[op.text, op.y]] : []));
    expect(await words()).toEqual([
      ['Hello', BASELINE],
      ['again', LINE_PX + BASELINE],
    ]);
    // No measure: (20 − (14 + 4)) / 2 + 14, the canvas font's ascent + descent centred in the 20 pt box.
    probeAscent = null;
    expect(await words()).toEqual([
      ['Hello', 15],
      ['again', LINE_PX + 15],
    ]);
    expect(document.body.childElementCount).toBe(0);
  });

  it('lays the box out in the light theme on light paper, unrotated, as wide as the page', async () => {
    const seen: { theme?: string; width?: string; transform?: string; tone?: string }[] = [];
    fontLoad = () => {
      const host = document.body.querySelector<HTMLElement>('[data-theme] > div');
      const root = host?.firstElementChild;
      seen.push({
        ...(host?.parentElement?.dataset.theme !== undefined && {
          theme: host.parentElement.dataset.theme,
        }),
        ...(host?.parentElement && { width: host.parentElement.style.width }),
        ...(host && { transform: host.style.transform }),
        ...(root instanceof HTMLElement &&
          root.dataset.tone !== undefined && { tone: root.dataset.tone }),
      });
      return Promise.resolve([]);
    };
    await layoutFlatText(ITEM, fragmentOf(para('Paper')), { w: 612, h: 792 });
    expect(seen).toEqual([{ theme: 'light', width: '612px', transform: '', tone: 'light' }]);
  });

  it('draws in the fallback font when a font fails to load or stalls', async () => {
    vi.useFakeTimers();
    fontLoad = (font) =>
      font === BOLD ? Promise.reject(new Error('network')) : new Promise(() => undefined);
    styleOf = computedStyles({ strong: { fontWeight: '700' } });
    let settled = false;
    const pending = layoutFlatText(
      ITEM,
      fragmentOf(para('Slow ', { text: 'gone', marks: ['bold'] })),
      { w: 612, h: 792 },
    ).then((plan) => {
      settled = true;
      return plan;
    });
    await vi.advanceTimersByTimeAsync(FLAT_FONT_WAIT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const plan = await pending;
    expect(plan?.ops.flatMap((op) => (op.op === 'text' ? [op.text] : []))).toEqual([
      'Slow',
      'gone',
    ]);
  });

  it('puts highlights, underlines, line-throughs and list numbers where the DOM has them', async () => {
    styleOf = computedStyles({
      li: { display: 'list-item', listStyleType: 'decimal' },
      mark: {
        display: 'inline',
        backgroundColor: 'rgb(255, 224, 102)',
        borderTopLeftRadius: '2px',
      },
      u: { display: 'inline', textDecorationLine: 'underline' },
      s: {
        display: 'inline',
        textDecorationLine: 'line-through',
        textDecorationColor: 'rgb(200, 0, 0)',
      },
    });
    const item = (...runs: readonly Run[]): TextDocNode => ({
      type: 'listItem',
      content: [para(...runs)],
    });
    const plan = await layoutFlatText(
      ITEM,
      fragmentOf({
        type: 'orderedList',
        content: [
          item('One ', { text: 'two', marks: ['underline'] }),
          item({ text: 'hi', marks: ['highlight'] }, ' ', { text: 'no', marks: ['strike'] }),
        ],
      }),
      { w: 612, h: 792 },
    );
    if (plan === null) throw new Error('No plan');
    const ops = plan.ops.map((op) =>
      op.op === 'text' ? `text:${op.text}` : `${op.op}:${op.color}`,
    );
    expect(ops).toEqual([
      // Backgrounds, underlines, text, line-throughs, then the markers.
      'rect:rgb(255, 224, 102)',
      'rect:rgb(25, 24, 32)',
      'text:One',
      'text:two',
      'text:hi',
      'text:no',
      'rect:rgb(200, 0, 0)',
      // The numbers, glyph by glyph (each centred in its tabular cell; the suffix space draws nothing).
      'text:1',
      'text:.',
      'text:2',
      'text:.',
    ]);
    const geometry = plan.ops.flatMap((op) =>
      op.op === 'rect' ? [[op.x, op.y, op.w, op.h, op.radius]] : [],
    );
    expect(geometry).toEqual([
      // The highlight covers "hi" on the second line, with its radius.
      [INDENT, LINE_PX, 2 * CHAR_PX, LINE_PX, 2],
      // The underline: 1.6 pt thick (16 / 10), a gap of 1 below the baseline, under "two".
      [INDENT + 4 * CHAR_PX, BASELINE + 1, 3 * CHAR_PX, 1.6, 0],
      // The line-through: a third of the ascent above the baseline, over "no".
      [INDENT + 3 * CHAR_PX, LINE_PX + BASELINE - 14 / 3 - 0.8, 2 * CHAR_PX, 1.6, 0],
    ]);
    // jsdom's user agent is WebKit's: a number and its suffix end at the item, as in Blink.
    const markers = plan.ops
      .slice(-4)
      .flatMap((op) => (op.op === 'text' ? [[op.text, op.x, op.y, op.align]] : []));
    expect(markers).toEqual([
      ['1', INDENT - 3 * CHAR_PX, BASELINE, 'left'],
      ['.', INDENT - 2 * CHAR_PX, BASELINE, 'left'],
      ['2', INDENT - 3 * CHAR_PX, LINE_PX + BASELINE, 'left'],
      ['.', INDENT - 2 * CHAR_PX, LINE_PX + BASELINE, 'left'],
    ]);
  });

  const list = (type: 'orderedList' | 'bulletList', ...texts: readonly string[]) =>
    fragmentOf({
      type,
      content: texts.map((text) => ({ type: 'listItem', content: [para(text)] })),
    });

  it('ends a number at its item in both engines, each glyph centred in its tabular cell', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(CHROME_UA);
    styleOf = computedStyles({ li: { display: 'list-item', listStyleType: 'decimal' } });
    // An 8 pt tabular cell holds a 6 pt canvas glyph: 1 pt either side.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          font: '',
          measureText: (text: string) => ({
            fontBoundingBoxAscent: 14,
            fontBoundingBoxDescent: 4,
            width: text === 'Hg' ? 16 : CHAR_PX - 2,
          }),
        }) as unknown as CanvasRenderingContext2D,
    );
    const plan = await layoutFlatText(ITEM, list('orderedList', 'First'), { w: 612, h: 792 });
    const ops = plan?.ops.flatMap((op) => (op.op === 'text' ? [[op.text, op.x, op.y]] : []));
    expect(ops).toEqual([
      ['First', INDENT, BASELINE],
      ['1', INDENT - 3 * CHAR_PX + 1, BASELINE],
      ['.', INDENT - 2 * CHAR_PX + 1, BASELINE],
    ]);
    // The probe that measured the tabular figures is gone with the stage.
    expect(document.body.childElementCount).toBe(0);
  });

  it('draws a bullet trunc(ascent × 2/3) + 8 before its item: Blink’s glyph, WebKit’s disc', async () => {
    styleOf = computedStyles({
      li: { display: 'list-item', listStyleType: 'disc', color: 'rgb(61, 77, 183)' },
    });
    // WebKit (jsdom's user agent): a disc of (9 + 1) / 2 → 5 pt, 1 pt into the marker box, its top
    // 3 × (14 − 9) / 2 → 7 pt below the line's ascent.
    const webkit = await layoutFlatText(ITEM, list('bulletList', 'Dot'), { w: 612, h: 792 });
    expect(webkit?.ops.at(-1)).toEqual({
      op: 'dot',
      shape: 'disc',
      x: INDENT - 9 - 8 + 1,
      y: BASELINE - 14 + 7,
      size: 5,
      color: 'rgb(61, 77, 183)',
      alpha: 1,
    });
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(CHROME_UA);
    const blink = await layoutFlatText(ITEM, list('bulletList', 'Dot'), { w: 612, h: 792 });
    expect(blink?.ops.at(-1)).toMatchObject({
      op: 'text',
      text: '\u2022',
      x: INDENT - 9 - 8,
      y: BASELINE,
      align: 'left',
      font: REGULAR,
      color: 'rgb(61, 77, 183)',
    });
  });

  it('resolves to no plan for an empty box, and removes its stage', async () => {
    expect(await layoutFlatText(ITEM, fragmentOf(para()), { w: 612, h: 792 })).toBeNull();
    expect(loads).toEqual([]);
    expect(document.body.childElementCount).toBe(0);
  });

  it('lays the boxes of one render out on one stage, which leaves after the last box is read', async () => {
    const seen: { stages: number; hosts: number }[] = [];
    fontLoad = () => {
      const stages = document.body.querySelectorAll('[data-theme]');
      seen.push({ stages: stages.length, hosts: stages[0]?.childElementCount ?? 0 });
      return Promise.resolve([]);
    };
    const size = { w: 612, h: 792 };
    const plans = await Promise.all([
      layoutFlatText(ITEM, fragmentOf(para('One')), size),
      layoutFlatText({ ...ITEM, id: 't2' }, fragmentOf(para('Two')), size),
    ]);
    expect(plans.map((p) => p?.ops.flatMap((op) => (op.op === 'text' ? [op.text] : [])))).toEqual([
      ['One'],
      ['Two'],
    ]);
    // Both boxes were on the one stage before either read a style or a box.
    expect(seen).toEqual([
      { stages: 1, hosts: 2 },
      { stages: 1, hosts: 2 },
    ]);
    expect(document.body.childElementCount).toBe(0);
  });

  it('keeps a loaded font’s baseline probe for the next layouts, never a fallback’s', async () => {
    // Its own line height, so no other test meets this probe.
    styleOf = computedStyles({ p: { lineHeight: '22px' } });
    let ready = false;
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { load: () => Promise.resolve([]), check: () => ready },
    });
    const baselines = async (): Promise<number[] | undefined> =>
      (await layoutFlatText(ITEM, fragmentOf(para('Hi')), { w: 612, h: 792 }))?.ops.flatMap((op) =>
        op.op === 'text' ? [op.y] : [],
      );
    // A fallback font's probe is measured again next time.
    expect(await baselines()).toEqual([BASELINE]);
    expect(await baselines()).toEqual([BASELINE]);
    expect(probeReads).toBe(2);
    // Once the font has loaded, its probe is measured once and kept.
    ready = true;
    expect(await baselines()).toEqual([BASELINE]);
    probeAscent = 99;
    expect(await baselines()).toEqual([BASELINE]);
    expect(probeReads).toBe(3);
  });

  it('is the kind’s flatRender: a painter for a text item, null for another kind or a missing fragment', async () => {
    const fragment = fragmentOf(para('Hi'));
    const page = {
      textFragment: (id: string) => (id === 't1' ? fragment : null),
    } as unknown as PageAccessor;
    const env: FlatRenderEnv = { page, pageSize: { w: 612, h: 792 } };
    const paint = await flatRenderText(ITEM, env);
    if (paint === null) throw new Error('No painter');
    const rc = createRecordingContext();
    paint(asCtx(rc));
    expect(rc.calls('fillText').map((c) => c.args[0])).toEqual(['Hi']);
    expect(await flatRenderText({ ...ITEM, id: 'gone' }, env)).toBeNull();
    const image = { ...ITEM, kind: 'image' } as unknown as ItemRecord;
    expect(await flatRenderText(image, env)).toBeNull();
  });
});
