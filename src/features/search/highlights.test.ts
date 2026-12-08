// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Point } from '@/lib/pure/geometry';
import { makeStroke } from '@/test/ink/fixtures';
import type { FindHit, FindSnapshot, HwrFindHit, PdfFindHit, TypedFindHit } from './find';
import { createHighlights, itemTextOf, MAX_VISIBLE_BOXES, type HighlightDeps } from './highlights';

const VIEW = { left: 0, top: 0, width: 800, height: 600 };

function typedHit(
  id: string,
  itemId: string,
  match: number,
  terms: string[],
  y = 100,
): TypedFindHit {
  return {
    id,
    source: 'typed',
    pageId: 'p1',
    pageNo: 1,
    x: 50,
    y,
    seq: match,
    terms,
    itemId,
    match,
    range: { start: 0, end: 1 },
    frame: { x: 50, y, w: 300, h: 60, rot: 0 },
  };
}

function pdfHit(id: string, box: PdfFindHit['box'], pageId = 'p1'): PdfFindHit {
  return { id, source: 'pdf', pageId, pageNo: 1, x: box.x, y: box.y, seq: 0, terms: ['x'], box };
}

function hwrHit(id: string, strokeIds: string[], bounds: HwrFindHit['bounds']): HwrFindHit {
  return {
    id,
    source: 'hwr',
    pageId: 'p1',
    pageNo: 1,
    x: bounds.x,
    y: bounds.y,
    seq: 0,
    terms: ['x'],
    strokeIds,
    bounds,
  };
}

function fakeController(initial: readonly FindHit[], currentId: string | null = null) {
  const listeners = new Set<() => void>();
  const state = { open: true, hits: initial, currentId };
  const snapshot = (): FindSnapshot => ({
    open: state.open,
    query: 'q',
    total: state.hits.length,
    index: state.hits.findIndex((hit) => hit.id === state.currentId),
    pending: false,
    partial: false,
    focusSeq: 1,
  });
  return {
    hits: () => state.hits,
    current: () => state.hits.find((hit) => hit.id === state.currentId) ?? null,
    getSnapshot: snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update(patch: Partial<typeof state>) {
      Object.assign(state, patch);
      for (const listener of listeners) listener();
    },
  };
}

interface Harness {
  readonly viewport: HTMLElement;
  readonly overlay: HTMLElement;
  readonly frames: (() => void)[];
  readonly camera: { zoom: number; emit: () => void };
  readonly pagesEmit: () => void;
  readonly deps: Omit<HighlightDeps, 'controller' | 'stroke'>;
}

function harness(): Harness {
  const viewport = document.createElement('div');
  const overlay = document.createElement('div');
  viewport.appendChild(overlay);
  document.body.appendChild(viewport);
  overlay.getBoundingClientRect = () =>
    ({ ...VIEW, x: 0, y: 0, right: 800, bottom: 600 }) as DOMRect;
  const frames: (() => void)[] = [];
  const cameraListeners = new Set<() => void>();
  const pageListeners = new Set<() => void>();
  const camera = {
    zoom: 1,
    emit() {
      for (const listener of cameraListeners) listener();
    },
  };
  return {
    viewport,
    overlay,
    frames,
    camera,
    pagesEmit() {
      for (const listener of pageListeners) listener();
    },
    deps: {
      overlay,
      camera: {
        // Page `p1` is laid out at the origin; any other page is not laid out.
        toClient: (pageId: string, pt: Point) =>
          pageId === 'p1' ? { x: pt.x * camera.zoom, y: pt.y * camera.zoom } : null,
        subscribe(listener: () => void) {
          cameraListeners.add(listener);
          return () => {
            cameraListeners.delete(listener);
          };
        },
      },
      pages: {
        subscribe(listener: () => void) {
          pageListeners.add(listener);
          return () => {
            pageListeners.delete(listener);
          };
        },
      },
      requestFrame(cb: () => void) {
        frames.push(cb);
        return frames.length;
      },
      cancelFrame: vi.fn(),
    },
  };
}

function flush(frames: (() => void)[]): void {
  for (const cb of frames.splice(0)) cb();
}

function boxes(overlay: HTMLElement): HTMLElement[] {
  return [...overlay.querySelectorAll<HTMLElement>('[data-find-hit]')].filter((el) => !el.hidden);
}

function geometry(el: HTMLElement): number[] {
  return [el.style.left, el.style.top, el.style.width, el.style.height].map((v) =>
    Number.parseFloat(v),
  );
}

/** Builds an element from text and child nodes (no HTML parsing, ADR-0002 §10). */
function el(tag: string, ...children: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  node.append(...children);
  return node;
}

/** A text item host the way B5 renders it: `[data-item-id]` around a `[data-text-root]`. */
function addTextItem(viewport: HTMLElement, itemId: string, ...blocks: Node[]): HTMLElement {
  const host = document.createElement('div');
  host.dataset.itemId = itemId;
  const root = document.createElement('div');
  root.dataset.textRoot = 'true';
  root.append(...blocks);
  host.appendChild(root);
  viewport.appendChild(host);
  return host;
}

describe('itemTextOf', () => {
  it('joins blocks with a newline and records where every text node starts', () => {
    const root = el(
      'div',
      el('p', 'Hello ', el('b', 'big'), ' world'),
      el('p', 'Second line'),
      el('ul', el('li', 'one'), el('li', 'two')),
    );
    const { text, nodes } = itemTextOf(root);
    expect(text).toBe('Hello big world\nSecond line\none\ntwo');
    expect(nodes.map((n) => [n.node.data, n.start])).toEqual([
      ['Hello ', 0],
      ['big', 6],
      [' world', 9],
      ['Second line', 16],
      ['one', 28],
      ['two', 32],
    ]);
  });

  it('is empty for an empty root', () => {
    expect(itemTextOf(document.createElement('div'))).toEqual({ text: '', nodes: [] });
  });
});

describe('createHighlights', () => {
  let h: Harness;

  beforeEach(() => {
    h = harness();
  });

  afterEach(() => {
    h.viewport.remove();
    Reflect.deleteProperty(Range.prototype, 'getClientRects');
  });

  it('places typed boxes on the DOM range of the n-th match', () => {
    addTextItem(h.viewport, 't1', el('p', 'alpha beta'), el('p', 'gamma ', el('i', 'beta')));
    // jsdom has no layout: each character is 10 px wide, each block starts 20 px lower.
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value(this: Range) {
        const block = this.startContainer.parentElement?.closest('p');
        const row = block?.previousElementSibling ? 1 : 0;
        const offset = this.startContainer.textContent === 'beta' ? 6 : 0;
        const left = 100 + (offset + this.startOffset) * 10;
        const width = (this.endOffset - this.startOffset) * 10;
        return [
          { left, top: 200 + row * 20, width, height: 16 },
          { left: 0, top: 0, width: 0, height: 0 },
        ];
      },
    });
    const controller = fakeController(
      [typedHit('a', 't1', 0, ['beta']), typedHit('b', 't1', 1, ['beta'])],
      'b',
    );
    const highlights = createHighlights({ ...h.deps, controller, stroke: () => null });
    highlights.repaint();
    const shown = boxes(h.overlay);
    expect(shown.map(geometry)).toEqual([
      [160, 200, 40, 16],
      [160, 220, 40, 16],
    ]);
    expect(shown.map((el) => el.dataset.source)).toEqual(['typed', 'typed']);
    expect(shown.map((el) => el.dataset.current)).toEqual([undefined, 'true']);
    expect(h.overlay.querySelector('[data-find-highlights]')?.hasAttribute('hidden')).toBe(false);
    expect(highlights.rectOf(typedHit('b', 't1', 1, ['beta']))).toEqual({
      x: 160,
      y: 220,
      w: 40,
      h: 16,
    });
    highlights.destroy();
  });

  it('falls back to the item frame without range rects or a host', () => {
    addTextItem(h.viewport, 't1', el('p', 'alpha beta'));
    const controller = fakeController([
      typedHit('a', 't1', 0, ['beta']),
      typedHit('m', 'missing', 0, ['beta'], 300),
    ]);
    const highlights = createHighlights({ ...h.deps, controller, stroke: () => null });
    highlights.repaint();
    expect(boxes(h.overlay).map(geometry)).toEqual([
      [50, 100, 300, 60],
      [50, 300, 300, 60],
    ]);
    // A match index past the item's live text (the item changed since the query ran) uses the frame too.
    expect(highlights.rectOf(typedHit('z', 't1', 5, ['beta']))).toEqual({
      x: 50,
      y: 100,
      w: 300,
      h: 60,
    });
    highlights.destroy();
  });

  it('places PDF sub-boxes and culls hits outside the overlay or on pages without a layout', () => {
    const controller = fakeController([
      pdfHit('in', { x: 10, y: 20, w: 30, h: 12 }),
      pdfHit('below', { x: 10, y: 900, w: 30, h: 12 }),
      pdfHit('far', { x: 10, y: 20, w: 30, h: 12 }, 'p9'),
    ]);
    const highlights = createHighlights({ ...h.deps, controller, stroke: () => null });
    highlights.repaint();
    expect(boxes(h.overlay).map(geometry)).toEqual([[10, 20, 30, 12]]);
    expect(boxes(h.overlay)[0]?.dataset.source).toBe('pdf');
    expect(highlights.rectOf(pdfHit('far', { x: 10, y: 20, w: 30, h: 12 }, 'p9'))).toBeNull();
    highlights.destroy();
  });

  it("gives every box its page's paper, so that paper's highlight colour and blend apply", () => {
    // The engine's page element carries both attributes; the highlight boxes themselves never match.
    const pageEl = document.createElement('div');
    pageEl.dataset.pageId = 'p1';
    pageEl.dataset.paper = 'dark';
    h.viewport.prepend(pageEl);
    const controller = fakeController([
      pdfHit('a', { x: 10, y: 20, w: 30, h: 12 }),
      pdfHit('b', { x: 50, y: 20, w: 30, h: 12 }),
    ]);
    const highlights = createHighlights({ ...h.deps, controller, stroke: () => null });
    highlights.repaint();
    expect(boxes(h.overlay).map((el) => el.dataset.paper)).toEqual(['dark', 'dark']);
    // A new paper shows on the next pass.
    pageEl.dataset.paper = 'ivory';
    h.pagesEmit();
    flush(h.frames);
    expect(boxes(h.overlay).map((el) => el.dataset.paper)).toEqual(['ivory', 'ivory']);
    // Without a page element the box drops the attribute and takes the root tokens.
    pageEl.remove();
    highlights.repaint();
    expect(boxes(h.overlay).map((el) => el.hasAttribute('data-paper'))).toEqual([false, false]);
    highlights.destroy();
  });

  it('boxes handwriting with the union of its live strokes, else the stored bounds', () => {
    const strokes = new Map([
      ['s1', makeStroke({ x: [100, 140], y: [50, 60] })],
      ['s2', makeStroke({ x: [150, 200], y: [55, 70] })],
    ]);
    const stroke = vi.fn((_pageId: string, id: string) => strokes.get(id) ?? null);
    const live = hwrHit('live', ['s1', 's2'], { x: 0, y: 0, w: 1, h: 1 });
    const stored = hwrHit('stored', ['gone'], { x: 300, y: 300, w: 80, h: 20 });
    const controller = fakeController([live, stored]);
    const highlights = createHighlights({ ...h.deps, controller, stroke });
    highlights.repaint();
    const [first, second] = boxes(h.overlay).map(geometry);
    // Both strokes lie inside the union (inflated by the pen footprint).
    expect(first?.[0]).toBeLessThanOrEqual(100);
    expect(first?.[1]).toBeLessThanOrEqual(50);
    expect((first?.[0] ?? 0) + (first?.[2] ?? 0)).toBeGreaterThanOrEqual(200);
    expect((first?.[1] ?? 0) + (first?.[3] ?? 0)).toBeGreaterThanOrEqual(70);
    expect(second).toEqual([300, 300, 80, 20]);
    // The complete union is cached until the pages change.
    stroke.mockClear();
    highlights.repaint();
    expect(stroke.mock.calls.map((call) => call[1])).toEqual(['gone']);
    h.pagesEmit();
    flush(h.frames);
    expect(stroke.mock.calls.map((call) => call[1])).toEqual(['gone', 's1', 's2', 'gone']);
    highlights.destroy();
  });

  it('repaints on the next frame after a camera change, once per frame', () => {
    const controller = fakeController([pdfHit('a', { x: 10, y: 20, w: 30, h: 12 })], 'a');
    const highlights = createHighlights({ ...h.deps, controller, stroke: () => null });
    h.camera.emit();
    expect(h.frames).toHaveLength(1);
    flush(h.frames);
    expect(boxes(h.overlay).map(geometry)).toEqual([[10, 20, 30, 12]]);
    expect(boxes(h.overlay)[0]?.dataset.current).toBe('true');
    h.camera.zoom = 2;
    h.camera.emit();
    h.camera.emit();
    expect(h.frames).toHaveLength(1);
    flush(h.frames);
    expect(boxes(h.overlay).map(geometry)).toEqual([[20, 40, 60, 24]]);
    highlights.destroy();
  });

  it('hides every box when find closes and reuses them when it reopens', () => {
    const controller = fakeController([pdfHit('a', { x: 10, y: 20, w: 30, h: 12 })]);
    const highlights = createHighlights({ ...h.deps, controller, stroke: () => null });
    highlights.repaint();
    const layer = h.overlay.querySelector<HTMLElement>('[data-find-highlights]');
    expect(boxes(h.overlay)).toHaveLength(1);
    controller.update({ open: false });
    flush(h.frames);
    expect(boxes(h.overlay)).toHaveLength(0);
    expect(layer?.hidden).toBe(true);
    controller.update({ open: true, hits: [pdfHit('b', { x: 40, y: 50, w: 10, h: 10 })] });
    flush(h.frames);
    expect(h.overlay.querySelectorAll('[data-find-hit]')).toHaveLength(1);
    expect(boxes(h.overlay).map(geometry)).toEqual([[40, 50, 10, 10]]);
    highlights.destroy();
  });

  it(`shows at most ${String(MAX_VISIBLE_BOXES)} boxes`, () => {
    const many = Array.from({ length: MAX_VISIBLE_BOXES + 50 }, (_, i) =>
      pdfHit(`h${String(i)}`, { x: (i % 40) * 20, y: Math.floor(i / 40) * 10, w: 10, h: 8 }),
    );
    const controller = fakeController(many);
    const highlights = createHighlights({ ...h.deps, controller, stroke: () => null });
    highlights.repaint();
    expect(boxes(h.overlay)).toHaveLength(MAX_VISIBLE_BOXES);
    highlights.destroy();
  });

  it('destroy unsubscribes, cancels a pending frame and removes the layer', () => {
    const controller = fakeController([pdfHit('a', { x: 10, y: 20, w: 30, h: 12 })]);
    const highlights = createHighlights({ ...h.deps, controller, stroke: () => null });
    h.camera.emit();
    highlights.destroy();
    expect(h.deps.cancelFrame).toHaveBeenCalledWith(1);
    expect(h.overlay.querySelector('[data-find-highlights]')).toBeNull();
    h.frames.length = 0;
    h.camera.emit();
    controller.update({ hits: [] });
    expect(h.frames).toHaveLength(0);
  });
});
