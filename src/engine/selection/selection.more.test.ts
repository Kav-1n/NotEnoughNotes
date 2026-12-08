import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
  decodeStroke,
  encodeStroke,
  TOOL,
  SHAPE_KIND,
  type ShapeFit,
  type StrokeData,
} from '@/ink';
import type { ItemRecord, PageAccessor } from '@/model';
import type { PointerClaim, ToolPointer } from '../types';
import { createInterceptor } from './claims';
import {
  clipboardHasContent,
  copySelection,
  findClipMarker,
  clipMarker,
  pasteInternal,
  resetClipboard,
} from './clipboard';
import { createSelection, type SelectionEnv } from './index';
import { applyMatrixToSelection, deleteSelection, lassoHits, recolorSelection } from './ops';
import { moveNode, shapeNodes, snapEdge } from './shapeEdit';
import { controllerFor, DEFAULT_LASSO_FILTERS } from './state';
import { selectionStrings } from './strings';
import { bakeAll, transformMeasureFixture } from './transform';

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('expected a value');
  return v;
}

function stroke(i: number, tool: StrokeData['tool'] = TOOL.ballpoint): StrokeData {
  const f = must(transformMeasureFixture(i + 1).strokes[i]);
  const x = f.samples.x.map((v) => v - (i % 40) * 12 + 10);
  return { ...f, tool, samples: { ...f.samples, x } };
}

function makeEnv(opts: { readOnly?: boolean } = {}) {
  const strokes = new Map<string, Uint8Array>();
  const items = new Map<string, ItemRecord>();
  const deleted = new Set<string>();
  const order: string[] = [];
  let runs = 0;
  let readOnly = opts.readOnly === true;
  let n = 0;
  const page = {
    strokeIds: () => [...strokes.keys()],
    stroke: (id: string) => strokes.get(id) ?? null,
    setStroke: (id: string, b: Uint8Array) => void strokes.set(id, b),
    deleteStroke: (id: string) => void strokes.delete(id),
    item: (id: string) => items.get(id) ?? null,
    items: () => [...items.values()],
    createItem: (input: ItemRecord) => {
      order.push('createItem');
      items.set(input.id, input);
      return input;
    },
    updateItem: () => null,
    deleteItem: (id: string) => void deleted.add(id),
    isDeleted: (id: string) => deleted.has(id),
  } as unknown as PageAccessor;
  const registerAsset = vi.fn(() => {
    order.push('registerAsset');
  });
  let interceptor: ((p: ToolPointer) => PointerClaim | null) | null = null;
  const env = {
    actions: { changed: vi.fn() },
    pages: {
      page: () => page,
      subscribe: () => () => undefined,
      notebook: () => ({ registerAsset }),
      edit: (_id: string, _label: string, fn: (p: PageAccessor) => unknown) => {
        if (readOnly) return null;
        runs += 1;
        return { value: fn(page) };
      },
      itemEnv: () => ({ notebookId: 'nb-b' }),
      bounds: () => ({ x: 0, y: 0, w: 612, h: 792 }),
      record: () => ({ size: { w: 612, h: 792 } }),
    },
    items: {
      get: (kind: string) =>
        kind === 'image'
          ? {
              id: 'image',
              bounds: (rec: ItemRecord) => ({ ...rec.frame }),
              prepareClone: (rec: ItemRecord) => {
                order.push('prepareClone');
                return Promise.resolve({ kind: 'image', frame: rec.frame });
              },
            }
          : undefined,
    },
    hit: {
      strokesInRect: (): string[] => [...strokes.keys()],
      stroke: (_p: string, id: string) => {
        const b = strokes.get(id);
        const r = b ? decodeStroke(b) : null;
        return r?.ok ? r.stroke : null;
      },
    },
    history: { subscribe: () => () => undefined, busy: false },
    overlay: { request: vi.fn(), element: { ownerDocument: { defaultView: null } } },
    camera: { toClient: (_p: string, pt: { x: number; y: number }) => pt, zoom: () => 1 },
    strings: {},
    ids: { newId: () => `n${String((n += 1))}` },
    hlc: { now: () => `h${String(n)}` },
    clock: { now: () => 1 },
    excludeFromTiles: () => () => undefined,
    renderSelection: () => Promise.reject(new Error('no canvas')),
    status: { readOnly: () => readOnly },
    setPointerInterceptor: (fn: typeof interceptor) => {
      interceptor = fn;
      return () => undefined;
    },
  } as unknown as SelectionEnv;
  return {
    env,
    strokes,
    items,
    order,
    registerAsset,
    runs: () => runs,
    setReadOnly: (v: boolean) => {
      readOnly = v;
    },
    interceptor: () => interceptor,
  };
}

const ptr = (x: number, y: number, pointerType: 'pen' | 'touch' | 'mouse' = 'pen'): ToolPointer =>
  ({ pageId: 'p', at: { x, y }, client: { x, y }, pointerType }) as ToolPointer;

const BIG = [
  { x: -50, y: -50 },
  { x: 500, y: -50 },
  { x: 500, y: 500 },
  { x: -50, y: 500 },
];

function selectA() {
  const h = makeEnv();
  const sel = createSelection(h.env).selection;
  const ctrl = must(controllerFor(sel));
  h.strokes.set('a', encodeStroke(stroke(0)));
  sel.set({ empty: false, pageId: 'p', strokeIds: ['a'], itemIds: [] });
  return { ...h, sel, ctrl };
}

describe('E2: lasso and transform end on blur, hidden and lost capture', () => {
  for (const reason of ['system', 'lifecycle'] as const) {
    it(`ends a lasso on ${reason} without selecting or writing`, () => {
      const { env, strokes, runs } = makeEnv();
      const sel = createSelection(env).selection;
      const ctrl = must(controllerFor(sel));
      strokes.set('a', encodeStroke(stroke(0)));
      ctrl.setLassoActive(true);
      const ask = createInterceptor({ env, ctrl, onTap: vi.fn() });
      const claim = must(ask(ptr(-50, -50)));
      claim.onPointerMove(ptr(500, -50));
      claim.onPointerCancel(ptr(500, 500), reason);
      expect(ctrl.phase()).toBe('idle');
      expect(sel.get().empty).toBe(true);
      expect(runs()).toBe(0);
    });
    it(`ends a transform on ${reason} restoring the box`, () => {
      const t = selectA();
      const before = t.strokes.get('a');
      const b = must(t.sel.get().bounds);
      const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap: vi.fn() });
      const claim = must(ask(ptr(b.x + b.w / 2, b.y + b.h / 2)));
      claim.onPointerMove(ptr(b.x + b.w / 2 + 40, b.y + b.h / 2 + 40));
      claim.onPointerCancel(ptr(0, 0), reason);
      expect(t.ctrl.phase()).toBe('idle');
      expect(t.strokes.get('a')).toBe(before);
      expect(t.runs()).toBe(0);
      expect(t.sel.get().strokeIds).toEqual(['a']);
    });
  }
});

describe('E3: palm cancel rolls back lasso and transform', () => {
  for (const type of ['pen', 'touch'] as const) {
    it(`rolls back a ${type} lasso and transform`, () => {
      const t = selectA();
      const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap: vi.fn() });
      const b = must(t.sel.get().bounds);
      const claim = must(ask(ptr(b.x + b.w / 2, b.y + b.h / 2, type)));
      claim.onPointerMove(ptr(b.x + b.w / 2 + 30, b.y + b.h / 2, type));
      claim.onPointerCancel(ptr(0, 0, type), 'palm');
      expect(t.runs()).toBe(0);
      expect(t.ctrl.api.get().preview).toBeNull();
      expect(t.sel.get().strokeIds).toEqual(['a']);
      t.sel.clear();
      t.ctrl.setLassoActive(true);
      const lasso = must(ask(ptr(-50, -50, type)));
      lasso.onPointerMove(ptr(500, 500, type));
      lasso.onPointerCancel(ptr(0, 0, type), 'palm');
      expect(t.sel.get().empty).toBe(true);
      expect(t.runs()).toBe(0);
    });
  }
});

describe('D3: undecodable strokes are never selected or rewritten', () => {
  it('skips junk bytes in lasso hits and in a bake', () => {
    const t = selectA();
    const junk = new Uint8Array([1, 2, 3, 4]);
    t.strokes.set('bad', junk);
    expect(lassoHits(t.env, 'p', BIG, DEFAULT_LASSO_FILTERS).strokeIds).toEqual(['a']);
    t.sel.set({ empty: false, pageId: 'p', strokeIds: ['a', 'bad'], itemIds: [] });
    expect(t.sel.get().strokeIds).toEqual(['a']);
    applyMatrixToSelection(t.env, t.ctrl, [1, 0, 0, 1, 5, 5], 'Move');
    expect(t.strokes.get('bad')).toBe(junk);
  });
});

describe('D4: read-only never writes from selection actions', () => {
  it('refuses every writing operation but still copies', () => {
    const t = selectA();
    const before = t.strokes.get('a');
    t.setReadOnly(true);
    expect(applyMatrixToSelection(t.env, t.ctrl, [1, 0, 0, 1, 5, 5], 'Move')).toBe(false);
    expect(deleteSelection(t.env, t.ctrl, 'Delete')).toBe(false);
    expect(recolorSelection(t.env, t.ctrl, '#FF0000FF', 'Recolor')).toBe(false);
    const strings = selectionStrings({} as never);
    expect(copySelection(t.env, t.ctrl, { cut: true, strings, announce: vi.fn() })).toBe(false);
    expect(copySelection(t.env, t.ctrl, { strings, announce: vi.fn() })).toBe(true);
    expect(t.strokes.get('a')).toBe(before);
    expect(t.runs()).toBe(0);
    resetClipboard();
  });
});

describe('D5: pasted image blobs are registered before the item is written', () => {
  it('awaits prepareClone (which registers the asset) before the single run creates the item', async () => {
    const t = makeEnv();
    const sel = createSelection(t.env).selection;
    const ctrl = must(controllerFor(sel));
    t.items.set('i1', {
      id: 'i1',
      kind: 'image',
      frame: { x: 0, y: 0, w: 40, h: 40 },
    } as unknown as ItemRecord);
    sel.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['i1'] });
    const strings = selectionStrings({} as never);
    resetClipboard();
    expect(copySelection(t.env, ctrl, { strings, announce: vi.fn() })).toBe(true);
    expect(clipboardHasContent()).toBe(true);
    const res = await pasteInternal(t.env, ctrl, {
      pageId: 'p',
      place: { anchor: null, viewportAt: null },
      strings,
      announce: vi.fn(),
    });
    expect(res?.itemIds).toHaveLength(1);
    expect(t.order).toEqual(['prepareClone', 'createItem']);
    expect(t.runs()).toBe(1);
    resetClipboard();
  });
});

describe('clipboard marker', () => {
  it('round-trips a clip id', () => {
    expect(findClipMarker(`<div ${clipMarker('abcd1234')}></div>`)).toBe('abcd1234');
    expect(findClipMarker('<p>nothing</p>')).toBeNull();
  });
});

describe('shape vertex editing (SHP-2)', () => {
  const tri: ShapeFit = { kind: SHAPE_KIND.triangle, params: [0, 0, 100, 0, 50, 80] };
  it('snaps a moved vertex to 45° steps against its neighbour', () => {
    const s = snapEdge({ x: 0, y: 0 }, { x: 100, y: 3 });
    expect(s.snapped).toBe(true);
    expect(s.point.y).toBeCloseTo(0, 5);
    expect(snapEdge({ x: 0, y: 0 }, { x: 100, y: 30 }).snapped).toBe(false);
  });
  it('moves one node and keeps the others', () => {
    const m = must(moveNode(tri, 2, { x: 60, y: 90 }, false));
    expect(shapeNodes(m.fit)[2]).toEqual({ x: 60, y: 90 });
    expect(shapeNodes(m.fit)[0]).toEqual({ x: 0, y: 0 });
    expect(moveNode(tri, 9, { x: 0, y: 0 })).toBeNull();
  });
});

describe('fast-check properties', () => {
  it('a bake then its inverse returns within codec quantisation', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: -50, max: 50, noNaN: true }),
        (dx, dy) => {
          const { strokes } = transformMeasureFixture(3);
          const fwd = bakeAll(strokes, [1, 0, 0, 1, dx, dy]);
          const back = bakeAll(
            fwd.map((b) => {
              const d = decodeStroke(b);
              if (!d.ok) throw new Error('decode');
              return d.stroke;
            }),
            [1, 0, 0, 1, -dx, -dy],
          );
          const a = must(strokes[0]);
          const r = decodeStroke(must(back[0]));
          expect(r.ok).toBe(true);
          if (r.ok) {
            expect(Math.abs(must(r.stroke.samples.x[0]) - must(a.samples.x[0]))).toBeLessThan(0.1);
          }
        },
      ),
      { numRuns: 25 },
    );
  });

  it('undo∘redo of a move is the identity on the stored bytes', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -40, max: 40 }),
        fc.integer({ min: -40, max: 40 }),
        (dx, dy) => {
          const t = selectA();
          const orig = t.strokes.get('a');
          applyMatrixToSelection(t.env, t.ctrl, [1, 0, 0, 1, dx, dy], 'Move');
          applyMatrixToSelection(t.env, t.ctrl, [1, 0, 0, 1, -dx, -dy], 'Move');
          const a = decodeStroke(must(orig));
          const b = decodeStroke(must(t.strokes.get('a')));
          expect(a.ok && b.ok).toBe(true);
          if (a.ok && b.ok) {
            expect(
              Math.abs(must(a.stroke.samples.x[0]) - must(b.stroke.samples.x[0])),
            ).toBeLessThan(0.1);
          }
        },
      ),
      { numRuns: 20 },
    );
  });
});

describe('B3s-fix ruling 4: placement is clamped into the target page', () => {
  async function pasteWith(
    pageId: string,
    place: { anchor: { x: number; y: number } | null; viewportAt: { x: number; y: number } | null },
  ) {
    const t = makeEnv();
    const sel = createSelection(t.env).selection;
    const ctrl = must(controllerFor(sel));
    t.items.set('i1', {
      id: 'i1',
      kind: 'image',
      frame: { x: 0, y: 0, w: 40, h: 40 },
    } as unknown as ItemRecord);
    sel.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['i1'] });
    const strings = selectionStrings({} as never);
    resetClipboard();
    copySelection(t.env, ctrl, { strings, announce: vi.fn() });
    const res = await pasteInternal(t.env, ctrl, { pageId, place, strings, announce: vi.fn() });
    resetClipboard();
    const id = must(res?.itemIds[0]);
    return must(t.items.get(id)).frame;
  }

  it('keeps content inside the page when the anchor is near the corner', async () => {
    const f = await pasteWith('p', { anchor: { x: 610, y: 790 }, viewportAt: null });
    expect(f.x + f.w).toBeLessThanOrEqual(612);
    expect(f.y + f.h).toBeLessThanOrEqual(792);
    expect(f.x).toBeGreaterThanOrEqual(0);
  });

  it('centres on the viewport point of another page and falls back to the page centre', async () => {
    const f = await pasteWith('q', { anchor: null, viewportAt: { x: 306, y: 396 } });
    expect(f.x).toBeCloseTo(286, 5);
    expect(f.y).toBeCloseTo(376, 5);
    const g = await pasteWith('q', { anchor: null, viewportAt: null });
    expect(g.x).toBeCloseTo(286, 5);
  });
});
