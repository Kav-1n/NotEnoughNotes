import { describe, expect, it, vi } from 'vitest';
import { decodeStroke, encodeStroke, TOOL, type StrokeData } from '@/ink';
import type { ItemRecord } from '@/model';
import type { PageAccessor } from '@/model';
import type { PointerClaim, ToolPointer } from '../types';
import { PASTE_OFFSET_PT, ROTATE_SNAP_DEG, SIZE_STEP_PCT } from './constants';
import { createSelection, type SelectionEnv } from './index';
import { lassoHits } from './ops';
import { createInterceptor } from './claims';
import { controllerFor, DEFAULT_LASSO_FILTERS } from './state';
import { bakeAll, transformMeasureFixture } from './transform';

function makeEnv() {
  const strokes = new Map<string, Uint8Array>();
  const items = new Map<string, ItemRecord>();
  const deleted = new Set<string>();
  let runs = 0;
  const page = {
    strokeIds: () => [...strokes.keys()],
    stroke: (id: string) => strokes.get(id) ?? null,
    setStroke: (id: string, b: Uint8Array) => void strokes.set(id, b),
    deleteStroke: (id: string) => void strokes.delete(id),
    item: (id: string) => items.get(id) ?? null,
    items: () => [...items.values()],
    updateItem: (id: string, patch: { frame?: ItemRecord['frame'] }) => {
      const r = items.get(id);
      if (r) items.set(id, { ...r, frame: patch.frame ?? r.frame });
      return items.get(id) ?? null;
    },
    deleteItem: (id: string) => void deleted.add(id),
    isDeleted: (id: string) => deleted.has(id),
  } as unknown as PageAccessor;
  const changed = vi.fn();
  let interceptor: ((p: ToolPointer) => PointerClaim | null) | null = null;
  const env = {
    actions: { changed },
    pages: {
      page: () => page,
      subscribe: () => () => undefined,
      edit: (_id: string, _label: string, fn: (p: PageAccessor) => unknown) => {
        runs += 1;
        return { value: fn(page) };
      },
      itemEnv: () => null,
      bounds: () => ({ x: 0, y: 0, w: 612, h: 792 }),
    },
    items: { get: () => undefined },
    hit: {
      strokesInRect: (): string[] => [...strokes.keys()],
      stroke: (_p: string, id: string) => {
        const b = strokes.get(id);
        const r = b ? decodeStroke(b) : null;
        return r?.ok ? r.stroke : null;
      },
    },
    history: { subscribe: () => () => undefined },
    overlay: { request: vi.fn() },
    camera: { toClient: (_p: string, pt: { x: number; y: number }) => pt, zoom: () => 1 },
    strings: {},
    status: { readOnly: () => false },
    setPointerInterceptor: (fn: typeof interceptor) => {
      interceptor = fn;
      return () => undefined;
    },
  } as unknown as SelectionEnv;
  return { env, strokes, changed, runs: () => runs, interceptor: () => interceptor };
}

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('expected a value');
  return v;
}

function stroke(i: number, tool: StrokeData['tool'] = TOOL.ballpoint, x0 = 10): StrokeData {
  const f = transformMeasureFixture(i + 1).strokes[i];
  if (f === undefined) throw new Error('fixture');
  const x = f.samples.x.map((v) => v - (i % 40) * 12 + x0);
  return { ...f, tool, samples: { ...f.samples, x } };
}

describe('selection constants (provisional; Q1 tunes)', () => {
  it('has the spec values', () => {
    expect(ROTATE_SNAP_DEG).toBe(5);
    expect(PASTE_OFFSET_PT).toBe(16);
    expect(SIZE_STEP_PCT).toBe(10);
  });
});

describe('transform measure', () => {
  it('bakes 1,000 strokes with the same ids and decodes within quantisation', () => {
    const { strokes, matrix } = transformMeasureFixture(1000);
    const out = bakeAll(strokes, matrix);
    expect(out).toHaveLength(1000);
    const first = decodeStroke(must(out[0]));
    expect(first.ok).toBe(true);
    const src = must(strokes[0]);
    if (first.ok) {
      const x0 =
        must(src.samples.x[0]) * matrix[0] + must(src.samples.y[0]) * matrix[2] + matrix[4];
      expect(Math.abs(must(first.stroke.samples.x[0]) - x0)).toBeLessThan(1 / 32);
    }
  });
});

describe('lasso selection (D3, thresholds)', () => {
  it('selects inked strokes, never tape (D3), and an empty result selects nothing', () => {
    const { env, strokes } = makeEnv();
    strokes.set('a', encodeStroke(stroke(0)));
    strokes.set('tape', encodeStroke(stroke(1, TOOL.tape)));
    const big = [
      { x: -50, y: -50 },
      { x: 500, y: -50 },
      { x: 500, y: 500 },
      { x: -50, y: 500 },
    ];
    const r = lassoHits(env, 'p', big, DEFAULT_LASSO_FILTERS);
    // B3x named exception 5: Study Tape filter defaults to true; disabling it excludes tape.
    expect(r.strokeIds).toEqual(['a', 'tape']);
    expect(
      lassoHits(env, 'p', big, { ...DEFAULT_LASSO_FILTERS, studyTape: false }).strokeIds,
    ).toEqual(['a']);
    const tiny = [
      { x: 900, y: 900 },
      { x: 910, y: 900 },
      { x: 910, y: 910 },
    ];
    expect(lassoHits(env, 'p', tiny, DEFAULT_LASSO_FILTERS).strokeIds).toEqual([]);
    expect(
      lassoHits(env, 'p', big, { ...DEFAULT_LASSO_FILTERS, handwriting: false }).strokeIds,
    ).toEqual(['tape']);
    expect(
      lassoHits(env, 'p', big, { ...DEFAULT_LASSO_FILTERS, handwriting: false, studyTape: false })
        .strokeIds,
    ).toEqual([]);
  });

  it('sets filtersActive when Study Tape filter is off (B3x ruling 6)', () => {
    const { env } = makeEnv();
    const sel = createSelection(env).selection;
    const ctrl = controllerFor(sel);
    expect(sel.get().filtersActive).toBe(false);
    ctrl?.setFilters({ ...DEFAULT_LASSO_FILTERS, studyTape: false });
    expect(sel.get().filtersActive).toBe(true);
    ctrl?.setFilters({ ...DEFAULT_LASSO_FILTERS, studyTape: true });
    expect(sel.get().filtersActive).toBe(false);
  });
});

describe('selection state, claims and ops', () => {
  it('keeps one stable snapshot, restores meta, and drops vanished ids', () => {
    const { env, strokes } = makeEnv();
    const sel = createSelection(env).selection;
    strokes.set('a', encodeStroke(stroke(0)));
    sel.set({ empty: false, pageId: 'p', strokeIds: ['a', 'gone'], itemIds: [] });
    const snap = sel.get();
    expect(snap.strokeIds).toEqual(['a']);
    expect(snap.hasInk).toBe(true);
    expect(sel.get()).toBe(snap);
    const meta = sel.toMeta();
    sel.clear();
    expect(sel.get().empty).toBe(true);
    sel.restore(meta);
    expect(sel.get().strokeIds).toEqual(['a']);
  });

  it('bakes a transform under the same ids in one run, and recolour skips tape', async () => {
    const { env, strokes, runs } = makeEnv();
    const sel = createSelection(env).selection;
    const ctrl = must(controllerFor(sel));
    strokes.set('a', encodeStroke(stroke(0)));
    strokes.set('tape', encodeStroke(stroke(1, TOOL.tape)));
    sel.set({ empty: false, pageId: 'p', strokeIds: ['a', 'tape'], itemIds: [] });
    const ops = await import('./ops');
    expect(ops.applyMatrixToSelection(env, ctrl, [1, 0, 0, 1, 5, 7], 'Move')).toBe(true);
    expect(runs()).toBe(1);
    expect([...strokes.keys()].sort()).toEqual(['a', 'tape']);
    const a = decodeStroke(must(strokes.get('a')));
    expect(a.ok && Math.abs(must(a.stroke.samples.x[0]) - 15)).toBeLessThan(1 / 32);
    expect(ops.recolorSelection(env, ctrl, '#FF0000FF', 'Recolor')).toBe(true);
    const tape = decodeStroke(must(strokes.get('tape')));
    expect(tape.ok && tape.stroke.style.color).not.toBe('#FF0000FF');
    const recolored = decodeStroke(must(strokes.get('a')));
    expect(recolored.ok && recolored.stroke.style.color).toBe('#FF0000FF');
    expect(runs()).toBe(2);
  });

  it('claims every down while the lasso is active, selects on release, and a cancel restores with no write', () => {
    const { env, strokes, runs } = makeEnv();
    const sel = createSelection(env).selection;
    const ctrl = must(controllerFor(sel));
    strokes.set('a', encodeStroke(stroke(0)));
    const onTap = vi.fn();
    const ask = createInterceptor({ env, ctrl, onTap });
    const ptr = (x: number, y: number): ToolPointer =>
      ({ pageId: 'p', at: { x, y }, client: { x, y }, pointerType: 'pen' }) as ToolPointer;
    expect(ask(ptr(0, 0))).toBeNull();
    ctrl.setLassoActive(true);
    const claim = must(ask(ptr(-50, -50)));
    expect(claim).not.toBeNull();
    expect(ctrl.phase()).toBe('lasso');
    claim.onPointerMove(ptr(500, -50));
    claim.onPointerMove(ptr(500, 500));
    claim.onPointerUp(ptr(-50, 500));
    expect(sel.get().strokeIds).toEqual(['a']);
    expect(ctrl.phase()).toBe('idle');
    const c2 = must(ask(ptr(900, 900)));
    c2.onPointerMove(ptr(950, 950));
    c2.onPointerCancel(ptr(950, 950), 'palm');
    expect(sel.get().strokeIds).toEqual(['a']);
    expect(runs()).toBe(0);
    sel.clear();
    const c3 = must(ask(ptr(10, 10)));
    c3.onPointerUp(ptr(11, 11));
    expect(onTap).toHaveBeenCalledOnce();
  });
});

import { dragMatrix, hitHandle, snapRotationDeg } from './transform';

describe('transform box maths', () => {
  const box = { x: 100, y: 100, w: 200, h: 100 };
  it('hits 44pt handle zones before the box interior', () => {
    expect(hitHandle(box, { x: 100, y: 100 }, true)).toBe('nw');
    expect(hitHandle(box, { x: 120, y: 120 }, true)).toBe('nw');
    expect(hitHandle(box, { x: 200, y: 150 }, true)).toBe('move');
    expect(hitHandle(box, { x: 200, y: 64 }, true)).toBe('rotate');
    expect(hitHandle(box, { x: 700, y: 700 }, true)).toBeNull();
    expect(hitHandle(box, { x: 100, y: 100 }, false)).toBe('move');
  });
  it('keeps the middle of a small box a move zone', () => {
    const small = { x: 100, y: 100, w: 160, h: 30 };
    expect(hitHandle(small, { x: 180, y: 115 }, true)).toBe('move');
  });
  it('scales proportionally about the opposite corner and snaps rotation', () => {
    const r = dragMatrix('se', box, { x: 300, y: 200 }, { x: 500, y: 300 });
    expect(r.matrix[0]).toBeCloseTo(2);
    expect(r.matrix[3]).toBeCloseTo(2);
    expect(snapRotationDeg(87)).toBe(90);
    expect(snapRotationDeg(80)).toBe(80);
    expect(snapRotationDeg(-3)).toBe(0);
  });
});
