/**
 * Find highlights (B10 item 6, 07 §2.1): one box per visible hit inside `ctx.overlay.element` (screen space,
 * `pointer-events: none`, `aria-hidden`), placed with `camera.toClient` and repainted on the next frame after a camera,
 * page or find change. Typed text uses DOM `Range` rects over the item host's text nodes, PDF text the
 * character-proportional sub-box, handwriting the live `strokeBounds` union of the line's strokes. Each box carries its
 * page's `data-paper`, so that paper's tokens apply in either theme: `--hl-yellow` and `--hl-blend` (like the under-ink
 * highlighters, tokens.md §2.4, the wash multiplies on light papers and screens on dark ones instead of tinting the
 * matched text), and the `--ink-ochre` border and `--ink-lavender` current frame.
 */
import type { CameraApi, ClientRect, PagesApi } from '@/engine/types';
import { strokeBounds, type StrokeData } from '@/ink';
import type { FindController, FindHit, TypedFindHit } from './find';
import type { PageBox } from './sources';
import { matchRanges } from './text';
import styles from './highlights.module.css';

/** At most this many boxes are on screen at once (a one-letter query on a dense page). */
export const MAX_VISIBLE_BOXES = 400;
/** Typed hits are culled by their frame first; rotated frames get this much slack. */
const CULL_MARGIN_PX = 64;
const BLOCK_SELECTOR = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,div';

export interface HighlightDeps {
  readonly overlay: HTMLElement;
  readonly camera: Pick<CameraApi, 'toClient' | 'subscribe'>;
  readonly pages: Pick<PagesApi, 'subscribe'>;
  readonly stroke: (pageId: string, strokeId: string) => StrokeData | null;
  readonly controller: Pick<FindController, 'hits' | 'current' | 'subscribe' | 'getSnapshot'>;
  readonly requestFrame?: (cb: () => void) => number;
  readonly cancelFrame?: (handle: number) => void;
}

export interface Highlights {
  /** The hit's client rect (the union of its boxes), `null` while its page is not laid out. */
  rectOf(hit: FindHit): ClientRect | null;
  /** Repaints now (tests; production repaints on the next frame). */
  repaint(): void;
  destroy(): void;
}

interface ItemText {
  readonly text: string;
  readonly nodes: readonly { readonly node: Text; readonly start: number }[];
  readonly ranges: Map<string, ReturnType<typeof matchRanges>>;
}

function union(rects: readonly ClientRect[]): ClientRect | null {
  if (rects.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function intersects(a: ClientRect, b: ClientRect, margin = 0): boolean {
  return (
    a.x < b.x + b.w + margin &&
    a.x + a.w > b.x - margin &&
    a.y < b.y + b.h + margin &&
    a.y + a.h > b.y - margin
  );
}

/** The text of a B5 text root with a newline between blocks, and where each text node starts in it. */
export function itemTextOf(root: Element): Pick<ItemText, 'text' | 'nodes'> {
  const nodes: { node: Text; start: number }[] = [];
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  let text = '';
  let lastBlock: Element | null = null;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const textNode = node as Text;
    const block = textNode.parentElement?.closest(BLOCK_SELECTOR) ?? null;
    if (text.length > 0 && block !== lastBlock) text += '\n';
    lastBlock = block;
    nodes.push({ node: textNode, start: text.length });
    text += textNode.data;
  }
  return { text, nodes };
}

function locate(item: ItemText, offset: number): { node: Text; offset: number } | null {
  let found: { node: Text; start: number } | null = null;
  for (const entry of item.nodes) {
    if (entry.start > offset) break;
    found = entry;
  }
  if (found === null) return null;
  return { node: found.node, offset: Math.min(offset - found.start, found.node.data.length) };
}

export function createHighlights(deps: HighlightDeps): Highlights {
  const requestFrame = deps.requestFrame ?? ((cb: () => void) => requestAnimationFrame(cb));
  const cancelFrame =
    deps.cancelFrame ??
    ((handle: number) => {
      cancelAnimationFrame(handle);
    });
  const doc = deps.overlay.ownerDocument;
  const container = doc.createElement('div');
  container.className = styles.layer ?? '';
  container.dataset.findHighlights = 'true';
  container.hidden = true;
  deps.overlay.appendChild(container);
  const pool: HTMLDivElement[] = [];
  let frame = 0;
  let hosts: Map<string, Element> | null = null;
  let papers: Map<string, string> | null = null;
  const itemTexts = new Map<string, ItemText | null>();
  const hwrBoxes = new Map<string, PageBox>();

  function hostOf(itemId: string): Element | null {
    if (hosts === null) {
      hosts = new Map();
      const scope = deps.overlay.parentElement ?? doc;
      for (const el of scope.querySelectorAll('[data-item-id]')) {
        const id = el.getAttribute('data-item-id');
        if (id !== null && !hosts.has(id)) hosts.set(id, el);
      }
    }
    return hosts.get(itemId) ?? null;
  }

  /** The paper of a laid-out page (the engine's page element carries `data-page-id` and `data-paper`). */
  function paperOf(pageId: string): string | null {
    if (papers === null) {
      papers = new Map();
      const scope = deps.overlay.parentElement ?? doc;
      for (const el of scope.querySelectorAll('[data-page-id][data-paper]')) {
        const id = el.getAttribute('data-page-id');
        const paper = el.getAttribute('data-paper');
        if (id !== null && paper !== null && !papers.has(id)) papers.set(id, paper);
      }
    }
    return papers.get(pageId) ?? null;
  }

  function textOf(itemId: string): ItemText | null {
    if (itemTexts.has(itemId)) return itemTexts.get(itemId) ?? null;
    const host = hostOf(itemId);
    const root = host?.querySelector('[data-text-root]') ?? host;
    const value = root ? { ...itemTextOf(root), ranges: new Map() } : null;
    itemTexts.set(itemId, value);
    return value;
  }

  function boxRect(pageId: string, box: PageBox): ClientRect | null {
    const a = deps.camera.toClient(pageId, { x: box.x, y: box.y });
    const b = deps.camera.toClient(pageId, { x: box.x + box.w, y: box.y + box.h });
    if (a === null || b === null) return null;
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(b.x - a.x),
      h: Math.abs(b.y - a.y),
    };
  }

  function hwrBox(hit: Extract<FindHit, { source: 'hwr' }>): PageBox {
    const cached = hwrBoxes.get(hit.id);
    if (cached) return cached;
    const rects: ClientRect[] = [];
    for (const id of hit.strokeIds) {
      const stroke = deps.stroke(hit.pageId, id);
      if (stroke) rects.push(strokeBounds(stroke));
    }
    // Only a complete union is cached: strokes of a page that is still loading would pin the stored bounds.
    if (rects.length < hit.strokeIds.length) return union(rects) ?? hit.bounds;
    const box = union(rects) ?? hit.bounds;
    hwrBoxes.set(hit.id, box);
    return box;
  }

  function typedRects(hit: TypedFindHit): ClientRect[] | null {
    const item = textOf(hit.itemId);
    if (item === null) return null;
    const key = hit.terms.join('\u0000');
    let ranges = item.ranges.get(key);
    if (ranges === undefined) {
      ranges = matchRanges(item.text, new Set(hit.terms));
      item.ranges.set(key, ranges);
    }
    const range = ranges[hit.match];
    if (range === undefined) return null;
    const start = locate(item, range.start);
    const end = locate(item, range.end);
    if (start === null || end === null) return null;
    const domRange = doc.createRange();
    try {
      domRange.setStart(start.node, start.offset);
      domRange.setEnd(end.node, end.offset);
    } catch {
      return null;
    }
    if (typeof domRange.getClientRects !== 'function') return null;
    const rects: ClientRect[] = [];
    for (const r of domRange.getClientRects()) {
      if (r.width > 0 && r.height > 0) rects.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    return rects.length > 0 ? rects : null;
  }

  /** Client rects of a hit; typed hits outside `cull` skip the DOM work. */
  function rectsOf(hit: FindHit, cull: ClientRect | null): ClientRect[] {
    if (hit.source === 'pdf') {
      const r = boxRect(hit.pageId, hit.box);
      return r ? [r] : [];
    }
    if (hit.source === 'hwr') {
      const r = boxRect(hit.pageId, hwrBox(hit));
      return r ? [r] : [];
    }
    const frameRect = boxRect(hit.pageId, hit.frame);
    if (frameRect === null) return [];
    const margin = hit.frame.rot === 0 ? CULL_MARGIN_PX : Math.max(frameRect.w, frameRect.h);
    if (cull !== null && !intersects(frameRect, cull, margin)) return [];
    return typedRects(hit) ?? [frameRect];
  }

  function beginPass(): void {
    hosts = null;
    papers = null;
    itemTexts.clear();
  }

  function box(i: number): HTMLDivElement {
    let el = pool[i];
    if (el === undefined) {
      el = doc.createElement('div');
      el.className = styles.box ?? '';
      el.dataset.findHit = 'true';
      container.appendChild(el);
      pool.push(el);
    }
    return el;
  }

  function paint(): void {
    frame = 0;
    const list = deps.controller.getSnapshot().open ? deps.controller.hits() : [];
    if (list.length === 0) {
      container.hidden = true;
      for (const el of pool) el.hidden = true;
      return;
    }
    beginPass();
    const origin = deps.overlay.getBoundingClientRect();
    const view: ClientRect = { x: origin.left, y: origin.top, w: origin.width, h: origin.height };
    const currentId = deps.controller.current()?.id;
    let used = 0;
    for (const hit of list) {
      if (used >= MAX_VISIBLE_BOXES) break;
      const rects = rectsOf(hit, view);
      const paper = rects.length > 0 ? paperOf(hit.pageId) : null;
      for (const r of rects) {
        if (used >= MAX_VISIBLE_BOXES || !intersects(r, view)) continue;
        const el = box(used++);
        el.hidden = false;
        // Physical offsets on purpose: the overlay is screen space and `r` comes from client coordinates.
        el.style.left = `${String(r.x - view.x)}px`;
        el.style.top = `${String(r.y - view.y)}px`;
        el.style.width = `${String(r.w)}px`;
        el.style.height = `${String(r.h)}px`;
        if (hit.id === currentId) el.dataset.current = 'true';
        else delete el.dataset.current;
        el.dataset.source = hit.source;
        if (paper === null) delete el.dataset.paper;
        else el.dataset.paper = paper;
      }
    }
    for (let i = used; i < pool.length; i++) {
      const el = pool[i];
      if (el) el.hidden = true;
    }
    container.hidden = used === 0;
  }

  function schedule(): void {
    if (frame === 0) frame = requestFrame(paint);
  }

  function invalidate(): void {
    hwrBoxes.clear();
    schedule();
  }

  const offs = [
    deps.camera.subscribe(schedule),
    deps.pages.subscribe(invalidate),
    deps.controller.subscribe(invalidate),
  ];

  return {
    rectOf(hit) {
      beginPass();
      return union(rectsOf(hit, null));
    },
    repaint: paint,
    destroy() {
      for (const off of offs) off();
      if (frame !== 0) cancelFrame(frame);
      frame = 0;
      container.remove();
      pool.length = 0;
    },
  };
}
