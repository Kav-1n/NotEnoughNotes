import { describe, expect, it, vi } from 'vitest';
import { decodeStroke, encodeStroke, TOOL, type StrokeData } from '@/ink';
import type { ItemRecord } from '@/model';
import type { PageAccessor } from '@/model';
import type { PointerClaim, ToolPointer } from '../types';
import { PASTE_OFFSET_PT, ROTATE_SNAP_DEG, SIZE_STEP_PCT } from './constants';
import { installSelection, type SelectionEnv } from './index';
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
    },
    items: { get: () => undefined },
    hit: { stroke: (_p: string, id: string) => { const b = strokes.get(id); const r = b ? decodeStroke(b) : null; return r?.ok ? r.stroke : null; } },
    history: { subscribe: () => () => undefined },
    overlay: { request: vi.fn() },
    strings: {},
    status: { readOnly: () => false },
    setPointerInterceptor: (fn: typeof interceptor) => { interceptor = fn; return () => undefined; },
  } as unknown as SelectionEnv;
  return { env, strokes, changed, runs: () => runs, interceptor: () => interceptor };
}

function stroke(i: number, tool: StrokeData['tool'] = TOOL.ballpoint, x0 = 10): StrokeData {
  const f = transformMeasureFixture(i + 1).strokes[i] as StrokeData;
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
    const first = decodeStroke(out[0] as Uint8Array);
    expect(first.ok).toBe(true);
    const src = strokes[0] as StrokeData;
    if (first.ok) {
      const x0 = (src.samples.x[0] as number) * (matrix[0]) + (src.samples.y[0] as number) * matrix[2] + matrix[4];
      expect(Math.abs((first.stroke.samples.x[0] as number) - x0)).toBeLessThan(1 / 32);
    }
  });
});

describe('lasso selection (D3, thresholds)', () => {
  it('selects inked strokes, never tape (D3), and an empty result selects nothing', () => {
    const { env, strokes } = makeEnv();
    strokes.set('a', encodeStroke(stroke(0)));
    strokes.set('tape', encodeStroke(stroke(1, TOOL.tape)));
    const big = [{ x: -50, y: -50 }, { x: 500, y: -50 }, { x: 500, y: 500 }, { x: -50, y: 500 }];
    const r = lassoHits(env, 'p', big, DEFAULT_LASSO_FILTERS);
    expect(r.strokeIds).toEqual(['a']);
    const tiny = [{ x: 900, y: 900 }, { x: 910, y: 900 }, { x: 910, y: 910 }];
    expect(lassoHits(env, 'p', tiny, DEFAULT_LASSO_FILTERS).strokeIds).toEqual([]);
    expect(lassoHits(env, 'p', big, { ...DEFAULT_LASSO_FILTERS, handwriting: false }).strokeIds).toEqual([]);
  });
});

describe('selection state, claims and ops', () => {
  it('keeps one stable snapshot, restores meta, and drops vanished ids', () => {
    const { env, strokes } = makeEnv();
    const sel = installSelection(env).selection;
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
    const sel = installSelection(env).selection;
    const ctrl = controllerFor(sel)!;
    strokes.set('a', encodeStroke(stroke(0)));
    strokes.set('tape', encodeStroke(stroke(1, TOOL.tape)));
    sel.set({ empty: false, pageId: 'p', strokeIds: ['a', 'tape'], itemIds: [] });
    const ops = await import('./ops');
    expect(ops.applyMatrixToSelection(env, ctrl, [1, 0, 0, 1, 5, 7], 'Move')).toBe(true);
    expect(runs()).toBe(1);
    expect([...strokes.keys()].sort()).toEqual(['a', 'tape']);
    const a = decodeStroke(strokes.get('a') as Uint8Array);
    expect(a.ok && Math.abs((a.stroke.samples.x[0] as number) - 15)).toBeLessThan(1 / 32);
    expect(ops.recolorSelection(env, ctrl, '#FF0000FF', 'Recolor')).toBe(true);
    const tape = decodeStroke(strokes.get('tape') as Uint8Array);
    expect(tape.ok && tape.stroke.style.color).not.toBe('#FF0000FF');
    const recolored = decodeStroke(strokes.get('a') as Uint8Array);
    expect(recolored.ok && recolored.stroke.style.color).toBe('#FF0000FF');
    expect(runs()).toBe(2);
  });

  it('claims every down while the lasso is active, selects on release, and a cancel restores with no write', () => {
    const { env, strokes, runs } = makeEnv();
    const sel = installSelection(env).selection;
    const ctrl = controllerFor(sel)!;
    strokes.set('a', encodeStroke(stroke(0)));
    const onTap = vi.fn();
    const ask = createInterceptor({ env, ctrl, onTap });
    const ptr = (x: number, y: number): ToolPointer =>
      ({ pageId: 'p', at: { x, y }, client: { x, y }, pointerType: 'pen' }) as ToolPointer;
    expect(ask(ptr(0, 0))).toBeNull();
    ctrl.setLassoActive(true);
    const claim = ask(ptr(-50, -50))!;
    expect(claim).not.toBeNull();
    expect(ctrl.phase()).toBe('lasso');
    claim.onPointerMove(ptr(500, -50));
    claim.onPointerMove(ptr(500, 500));
    claim.onPointerUp(ptr(-50, 500));
    expect(sel.get().strokeIds).toEqual(['a']);
    expect(ctrl.phase()).toBe('idle');
    const c2 = ask(ptr(900, 900))!;
    c2.onPointerMove(ptr(950, 950));
    c2.onPointerCancel(ptr(950, 950), 'palm');
    expect(sel.get().strokeIds).toEqual(['a']);
    expect(runs()).toBe(0);
    const c3 = ask(ptr(10, 10))!;
    c3.onPointerUp(ptr(11, 11));
    expect(onTap).toHaveBeenCalledOnce();
  });
});
