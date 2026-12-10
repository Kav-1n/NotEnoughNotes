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

import { dragMatrix, hitHandle, snapRotationDeg, startTransformClaim } from './transform';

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

describe('[SEL-2] C8 Option-drag duplicate', () => {
  function makeOptionEnv(opts?: { readOnly?: boolean }) {
    const strokes = new Map<string, Uint8Array>();
    const items = new Map<string, ItemRecord>();
    const deleted = new Set<string>();
    let runs = 0;
    let nextId = 1;
    let hlcCounter = 1;
    const excludeFromTiles = vi.fn(() => vi.fn());
    const prepareClone = vi.fn((rec: ItemRecord) =>
      Promise.resolve({
        kind: rec.kind,
        frame: { ...rec.frame },
        z: rec.z,
      }),
    );
    const page = {
      strokeIds: () => [...strokes.keys()],
      stroke: (id: string) => strokes.get(id) ?? null,
      setStroke: (id: string, b: Uint8Array) => void strokes.set(id, b),
      deleteStroke: (id: string) => void strokes.delete(id),
      item: (id: string) => items.get(id) ?? null,
      items: () => [...items.values()],
      createItem: (input: {
        id?: string;
        kind: string;
        frame: ItemRecord['frame'];
        z?: string;
      }) => {
        const rec = {
          id: input.id ?? `item-${String(nextId++)}`,
          kind: input.kind,
          frame: input.frame,
          z: input.z ?? 'a0',
          createdAt: { ms: 1_700_000_000_000, counter: hlcCounter++ },
          edits: {},
        } as unknown as ItemRecord;
        items.set(rec.id, rec);
        return rec;
      },
      updateItem: (id: string, patch: { frame?: ItemRecord['frame'] }) => {
        const r = items.get(id);
        if (r) items.set(id, { ...r, frame: patch.frame ?? r.frame });
        return items.get(id) ?? null;
      },
      deleteItem: (id: string) => void deleted.add(id),
      isDeleted: (id: string) => deleted.has(id),
    } as unknown as PageAccessor;
    let currentPage = 'p';
    const env = {
      actions: { changed: vi.fn() },
      pages: {
        currentId: () => currentPage,
        page: () => page,
        record: () => ({ id: 'p', size: { w: 612, h: 792 } }),
        notebook: () => ({ registerAsset: vi.fn() }),
        subscribe: () => () => undefined,
        edit: (_id: string, _label: string, fn: (p: PageAccessor) => unknown) => {
          if (opts?.readOnly === true) return null;
          runs += 1;
          return { value: fn(page) };
        },
        itemEnv: () => ({ notebookId: 'nb-1' }),
        bounds: () => ({ x: 0, y: 0, w: 612, h: 792 }),
      },
      items: {
        get: (kind: string) =>
          kind === 'text'
            ? {
                kind: 'text',
                bounds: (rec: ItemRecord) => rec.frame,
                capture: () => ({ text: 'hello' }),
                prepareClone,
                transform: (rec: ItemRecord) => ({ frame: rec.frame }),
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
      ids: { newId: () => `clone-${String(nextId++)}` },
      hlc: { now: () => ({ ms: 1_800_000_000_000, counter: hlcCounter++ }) },
      clock: { now: () => 1_800_000_000_000 },
      overlay: { request: vi.fn() },
      camera: { toClient: (_p: string, pt: { x: number; y: number }) => pt, zoom: () => 1 },
      strings: {},
      device: { smartGuides: false },
      status: { readOnly: () => opts?.readOnly === true },
      setPointerInterceptor: () => () => undefined,
      excludeFromTiles,
      renderSelection: () => Promise.resolve(new Blob(['x'], { type: 'image/png' })),
    } as unknown as SelectionEnv;
    return {
      env,
      strokes,
      items,
      runs: () => runs,
      excludeFromTiles,
      prepareClone,
      setCurrentPage: (id: string) => {
        currentPage = id;
      },
    };
  }

  for (const pointerType of ['pen', 'touch', 'mouse'] as const) {
    it(`duplicates strokes and items with altKey (${pointerType}) without hiding originals`, async () => {
      const { env, strokes, items, runs, excludeFromTiles, prepareClone } = makeOptionEnv();
      const origStroke = stroke(0);
      strokes.set('orig-s', encodeStroke(origStroke));
      items.set('orig-i', {
        id: 'orig-i',
        kind: 'text',
        frame: { x: 20, y: 30, w: 100, h: 40, rot: 0 },
        z: 'a0',
      } as unknown as ItemRecord);
      const sel = createSelection(env).selection;
      const ctrl = must(controllerFor(sel));
      sel.set({ empty: false, pageId: 'p', strokeIds: ['orig-s'], itemIds: ['orig-i'] });

      const ptr = (x: number, y: number): ToolPointer =>
        ({
          pageId: 'p',
          at: { x, y },
          client: { x, y },
          pointerType,
          altKey: true,
        }) as ToolPointer;

      const claim = startTransformClaim(env, ctrl, 'move', ptr(50, 50), 'Move');
      claim.onPointerMove(ptr(110, 90));
      // Allow renderSelection microtask to settle
      await Promise.resolve();
      expect(excludeFromTiles).not.toHaveBeenCalled();

      claim.onPointerUp(ptr(110, 90));
      // Wait for async commitDuplicateAtDelta
      await new Promise((r) => setTimeout(r, 0));

      expect(prepareClone).toHaveBeenCalledOnce();
      expect(runs()).toBe(1);
      expect(strokes.size).toBe(2);
      expect(items.size).toBe(2);

      // Selection now points to the newly minted clone IDs
      const after = sel.get();
      expect(after.strokeIds).toHaveLength(1);
      expect(after.strokeIds[0]).not.toBe('orig-s');
      expect(after.itemIds).toHaveLength(1);
      expect(after.itemIds[0]).not.toBe('orig-i');

      // Cloned stroke has strictly greater createdAt HLC and translated coordinates (+60, +40)
      const clonedStrokeRes = decodeStroke(must(strokes.get(must(after.strokeIds[0]))));
      expect(clonedStrokeRes.ok).toBe(true);
      if (clonedStrokeRes.ok) {
        expect(clonedStrokeRes.stroke.createdAt.ms).toBeGreaterThan(origStroke.createdAt.ms);
        expect(
          Math.abs(
            must(clonedStrokeRes.stroke.samples.x[0]) - (must(origStroke.samples.x[0]) + 60),
          ),
        ).toBeLessThan(1 / 32);
      }

      // Cloned item translated by (+60, +40) and original untouched
      const clonedItem = must(items.get(must(after.itemIds[0])));
      expect(clonedItem.frame.x).toBe(80);
      expect(clonedItem.frame.y).toBe(70);
      expect(must(items.get('orig-i')).frame.x).toBe(20);
      expect(must(items.get('orig-i')).frame.y).toBe(30);
    });
  }

  it('rolls back on palm cancel, Escape, zero-distance lift, and blocks in read-only', async () => {
    const { env, strokes, runs } = makeOptionEnv();
    strokes.set('orig-s', encodeStroke(stroke(0)));
    const sel = createSelection(env).selection;
    const ctrl = must(controllerFor(sel));
    sel.set({ empty: false, pageId: 'p', strokeIds: ['orig-s'], itemIds: [] });

    const ptr = (x: number, y: number): ToolPointer =>
      ({
        pageId: 'p',
        at: { x, y },
        client: { x, y },
        pointerType: 'pen',
        altKey: true,
      }) as ToolPointer;

    // 1. Palm cancel
    const c1 = startTransformClaim(env, ctrl, 'move', ptr(50, 50), 'Move');
    c1.onPointerMove(ptr(120, 120));
    c1.onPointerCancel(ptr(120, 120), 'palm');
    await new Promise((r) => setTimeout(r, 0));
    expect(runs()).toBe(0);
    expect(strokes.size).toBe(1);

    // 2. Escape mid-drag (cancelActive)
    const c2 = startTransformClaim(env, ctrl, 'move', ptr(50, 50), 'Move');
    c2.onPointerMove(ptr(120, 120));
    expect(ctrl.cancelActive()).toBe(true);
    c2.onPointerUp(ptr(120, 120));
    await new Promise((r) => setTimeout(r, 0));
    expect(runs()).toBe(0);
    expect(strokes.size).toBe(1);

    // 3. Zero-distance / sub-slop lift
    const c3 = startTransformClaim(env, ctrl, 'move', ptr(50, 50), 'Move');
    c3.onPointerUp(ptr(51, 51));
    await new Promise((r) => setTimeout(r, 0));
    expect(runs()).toBe(0);
    expect(strokes.size).toBe(1);

    // 4. Read-only blocks duplication
    const ro = makeOptionEnv({ readOnly: true });
    ro.strokes.set('orig-s', encodeStroke(stroke(0)));
    const roSel = createSelection(ro.env).selection;
    const roCtrl = must(controllerFor(roSel));
    roSel.set({ empty: false, pageId: 'p', strokeIds: ['orig-s'], itemIds: [] });
    const c4 = startTransformClaim(ro.env, roCtrl, 'move', ptr(50, 50), 'Move');
    c4.onPointerMove(ptr(120, 120));
    c4.onPointerUp(ptr(120, 120));
    await new Promise((r) => setTimeout(r, 0));
    expect(ro.runs()).toBe(0);
    expect(ro.strokes.size).toBe(1);
  });

  it('F6/F7: aborts and announces when history changes (undo) or notebook turns read-only during deferred prepareClone', async () => {
    // 1) F6: undo during deferred prepareClone
    let resolveClone1!: (val: { kind: string; frame: ItemRecord['frame']; z: string }) => void;
    const base1 = makeOptionEnv();
    let historyTop: object | null = { id: 'step-1' };
    Object.defineProperty(base1.env.history, 'top', { get: () => historyTop });
    base1.prepareClone.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveClone1 = resolve;
        }),
    );
    base1.items.set('orig-i', {
      id: 'orig-i',
      kind: 'text',
      frame: { x: 20, y: 30, w: 100, h: 40, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    const sel1 = createSelection(base1.env).selection;
    const ctrl1 = must(controllerFor(sel1));
    const announced1: string[] = [];
    ctrl1.setAnnouncer((m) => announced1.push(m));
    sel1.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['orig-i'] });

    const ptr = (x: number, y: number): ToolPointer =>
      ({
        pageId: 'p',
        at: { x, y },
        client: { x, y },
        pointerType: 'pen',
        altKey: true,
      }) as ToolPointer;

    const c1 = startTransformClaim(base1.env, ctrl1, 'move', ptr(50, 50), 'Move');
    c1.onPointerMove(ptr(110, 90));
    c1.onPointerUp(ptr(110, 90));
    // Simulate undo while prepareClone is still pending
    historyTop = { id: 'step-0' };
    resolveClone1({ kind: 'text', frame: { x: 20, y: 30, w: 100, h: 40, rot: 0 }, z: 'a0' });
    await new Promise((r) => setTimeout(r, 0));
    expect(base1.runs()).toBe(0);
    expect(base1.items.size).toBe(1);
    expect(announced1).toHaveLength(1);

    // 2) F7 / M6: read-only flips to true during deferred prepareClone
    let resolveClone2!: (val: { kind: string; frame: ItemRecord['frame']; z: string }) => void;
    let isRo = false;
    const base2 = makeOptionEnv();
    (base2.env.status as { readOnly: () => boolean }).readOnly = () => isRo;
    base2.prepareClone.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveClone2 = resolve;
        }),
    );
    base2.items.set('orig-i', {
      id: 'orig-i',
      kind: 'text',
      frame: { x: 20, y: 30, w: 100, h: 40, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    const sel2 = createSelection(base2.env).selection;
    const ctrl2 = must(controllerFor(sel2));
    const announced2: string[] = [];
    ctrl2.setAnnouncer((m) => announced2.push(m));
    sel2.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['orig-i'] });

    const c2 = startTransformClaim(base2.env, ctrl2, 'move', ptr(50, 50), 'Move');
    c2.onPointerMove(ptr(110, 90));
    c2.onPointerUp(ptr(110, 90));
    // Flip read-only while prepareClone is pending
    isRo = true;
    resolveClone2({ kind: 'text', frame: { x: 20, y: 30, w: 100, h: 40, rot: 0 }, z: 'a0' });
    await new Promise((r) => setTimeout(r, 0));
    expect(base2.runs()).toBe(0);
    expect(base2.items.size).toBe(1);
    expect(announced2).toHaveLength(1);

    // 3) R3 / MP: page switches during deferred prepareClone -> aborts and announces
    let resolveClone3!: (val: { kind: string; frame: ItemRecord['frame']; z: string }) => void;
    const base3 = makeOptionEnv();
    base3.prepareClone.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveClone3 = resolve;
        }),
    );
    base3.items.set('orig-i', {
      id: 'orig-i',
      kind: 'text',
      frame: { x: 20, y: 30, w: 100, h: 40, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    const sel3 = createSelection(base3.env).selection;
    const ctrl3 = must(controllerFor(sel3));
    const announced3: string[] = [];
    ctrl3.setAnnouncer((m) => announced3.push(m));
    sel3.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['orig-i'] });

    const c3 = startTransformClaim(base3.env, ctrl3, 'move', ptr(50, 50), 'Move');
    c3.onPointerMove(ptr(110, 90));
    c3.onPointerUp(ptr(110, 90));
    base3.setCurrentPage('p2');
    resolveClone3({ kind: 'text', frame: { x: 20, y: 30, w: 100, h: 40, rot: 0 }, z: 'a0' });
    await new Promise((r) => setTimeout(r, 0));
    expect(base3.runs()).toBe(0);
    expect(base3.items.size).toBe(1);
    expect(announced3).toHaveLength(1);

    // 4) R3 / MS: selection is cleared during deferred prepareClone -> aborts and announces
    let resolveClone4!: (val: { kind: string; frame: ItemRecord['frame']; z: string }) => void;
    const base4 = makeOptionEnv();
    base4.prepareClone.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveClone4 = resolve;
        }),
    );
    base4.items.set('orig-i', {
      id: 'orig-i',
      kind: 'text',
      frame: { x: 20, y: 30, w: 100, h: 40, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    const sel4 = createSelection(base4.env).selection;
    const ctrl4 = must(controllerFor(sel4));
    const announced4: string[] = [];
    ctrl4.setAnnouncer((m) => announced4.push(m));
    sel4.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['orig-i'] });

    const c4 = startTransformClaim(base4.env, ctrl4, 'move', ptr(50, 50), 'Move');
    c4.onPointerMove(ptr(110, 90));
    c4.onPointerUp(ptr(110, 90));
    sel4.clear();
    resolveClone4({ kind: 'text', frame: { x: 20, y: 30, w: 100, h: 40, rot: 0 }, z: 'a0' });
    await new Promise((r) => setTimeout(r, 0));
    expect(base4.runs()).toBe(0);
    expect(base4.items.size).toBe(1);
    expect(announced4).toHaveLength(1);
  });
});

describe('[SEL-2] C4 alignment guides in selection transforms', () => {
  function makeGuideEnv(opts?: { smartGuides?: boolean; withHaptic?: boolean }) {
    const strokes = new Map<string, Uint8Array>();
    const items = new Map<string, ItemRecord>();
    const deleted = new Set<string>();
    const haptic = vi.fn();
    let nextId = 1;
    let hlcCounter = 1;
    let runs = 0;
    const strokesInRect = vi.fn((): string[] => [...strokes.keys()]);
    const page = {
      strokeIds: () => [...strokes.keys()],
      stroke: (id: string) => strokes.get(id) ?? null,
      addStroke: (id: string, bytes: Uint8Array) => {
        strokes.set(id, bytes);
      },
      deleteStroke: (id: string) => void strokes.delete(id),
      items: () => [...items.values()],
      item: (id: string) => items.get(id) ?? null,
      createItem: (input: { kind: string; frame: ItemRecord['frame'] }) => {
        const rec = {
          id: `clone-${String(nextId++)}`,
          kind: input.kind,
          frame: input.frame,
          z: 'a1',
        } as unknown as ItemRecord;
        items.set(rec.id, rec);
        return rec;
      },
      updateItem: (id: string, patch: { frame?: ItemRecord['frame'] }) => {
        const r = items.get(id);
        if (r) items.set(id, { ...r, frame: patch.frame ?? r.frame });
        return items.get(id) ?? null;
      },
      deleteItem: (id: string) => void deleted.add(id),
      isDeleted: (id: string) => deleted.has(id),
    } as unknown as PageAccessor;
    const env = {
      actions: { changed: vi.fn() },
      pages: {
        currentId: () => 'p',
        page: () => page,
        record: () => ({ id: 'p', size: { w: 600, h: 800 }, template: { kind: 'blank' } }),
        notebook: () => ({ registerAsset: vi.fn() }),
        subscribe: () => () => undefined,
        edit: (_id: string, _label: string, fn: (p: PageAccessor) => unknown) => {
          runs += 1;
          return { value: fn(page) };
        },
        itemEnv: () => ({ notebookId: 'nb-1' }),
        bounds: () => ({ x: 0, y: 0, w: 600, h: 800 }),
      },
      items: {
        get: (kind: string) =>
          kind === 'text'
            ? {
                kind: 'text',
                bounds: (rec: ItemRecord) => rec.frame,
                capture: () => ({ text: 'hi' }),
                prepareClone: (rec: ItemRecord) =>
                  Promise.resolve({
                    kind: 'text',
                    frame: { ...rec.frame },
                  }),
                transform: (rec: ItemRecord, m: readonly number[]) => ({
                  frame: {
                    x: (m[0] ?? 1) * rec.frame.x + (m[4] ?? 0),
                    y: (m[3] ?? 1) * rec.frame.y + (m[5] ?? 0),
                    w: (m[0] ?? 1) * rec.frame.w,
                    h: (m[3] ?? 1) * rec.frame.h,
                    rot: rec.frame.rot,
                  },
                }),
              }
            : undefined,
      },
      hit: {
        strokesInRect,
        stroke: (_p: string, id: string) => {
          const b = strokes.get(id);
          const r = b ? decodeStroke(b) : null;
          return r?.ok ? r.stroke : null;
        },
      },
      history: { subscribe: () => () => undefined, busy: false },
      ids: { newId: () => `clone-${String(nextId++)}` },
      hlc: { now: () => ({ ms: 1_800_000_000_000, counter: hlcCounter++ }) },
      clock: { now: () => 1_800_000_000_000 },
      overlay: { request: vi.fn() },
      camera: { toClient: (_p: string, pt: { x: number; y: number }) => pt, zoom: () => 1 },
      strings: {},
      device: { smartGuides: opts?.smartGuides ?? true },
      ...(opts?.withHaptic !== false ? { haptic } : {}),
      status: { readOnly: () => false },
      setPointerInterceptor: () => () => undefined,
      excludeFromTiles: () => () => undefined,
      renderSelection: () => Promise.resolve(new Blob(['x'], { type: 'image/png' })),
    } as unknown as SelectionEnv;
    return { env, items, haptic, runs: () => runs, strokesInRect };
  }

  const ptr = (
    x: number,
    y: number,
    extra: { shiftKey?: boolean; altKey?: boolean } = {},
  ): ToolPointer =>
    ({
      pageId: 'p',
      at: { x, y },
      client: { x, y },
      pointerType: 'mouse',
      shiftKey: extra.shiftKey ?? false,
      altKey: extra.altKey ?? false,
    }) as ToolPointer;

  it('snaps move to page centre, fires one haptic per snap entry, suspends with Shift, and clears on up/cancel/Escape', () => {
    const { env, items, haptic } = makeGuideEnv();
    // 100x40 item at (100, 100): centre = (150, 120). Page centre = (300, 400).
    items.set('i1', {
      id: 'i1',
      kind: 'text',
      frame: { x: 100, y: 100, w: 100, h: 40, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    const sel = createSelection(env).selection;
    const ctrl = must(controllerFor(sel));
    sel.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['i1'] });

    const claim = startTransformClaim(env, ctrl, 'move', ptr(150, 120), 'Move');
    // Move near page centre (298, 402) -> snaps to (300, 400)
    claim.onPointerMove(ptr(298, 402));
    expect(sel.get().guides).toHaveLength(2);
    expect(sel.get().guides?.map((g) => [g.axis, g.at])).toEqual([
      ['x', 300],
      ['y', 400],
    ]);
    expect(haptic).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalledWith('alignment', { x: 300, y: 400 });

    // Staying snapped to the same lines does not re-fire haptic
    claim.onPointerMove(ptr(299, 401));
    expect(haptic).toHaveBeenCalledTimes(1);

    // Holding Shift suspends snapping and clears guides
    claim.onPointerMove(ptr(299, 401, { shiftKey: true }));
    expect(sel.get().guides).toEqual([]);

    // Releasing Shift re-enters snap and fires haptic once more
    claim.onPointerMove(ptr(298, 402));
    expect(sel.get().guides).toHaveLength(2);
    expect(haptic).toHaveBeenCalledTimes(2);

    // Up commits snapped position and clears guides
    claim.onPointerUp(ptr(298, 402));
    expect(sel.get().guides).toEqual([]);
    expect(must(items.get('i1')).frame.x).toBe(250);
    expect(must(items.get('i1')).frame.y).toBe(380);

    // Cancel clears guides (move past PAN_SLOP_PT first so guides activate)
    const c2 = startTransformClaim(env, ctrl, 'move', ptr(300, 400), 'Move');
    c2.onPointerMove(ptr(330, 400));
    c2.onPointerMove(ptr(302, 402));
    expect(sel.get().guides?.length).toBeGreaterThan(0);
    c2.onPointerCancel(ptr(302, 402), 'palm');
    expect(sel.get().guides).toEqual([]);

    // Escape (cancelActive) clears guides
    const c3 = startTransformClaim(env, ctrl, 'move', ptr(300, 400), 'Move');
    c3.onPointerMove(ptr(330, 400));
    c3.onPointerMove(ptr(302, 402));
    expect(sel.get().guides?.length).toBeGreaterThan(0);
    expect(ctrl.cancelActive()).toBe(true);
    expect(sel.get().guides).toEqual([]);
  });

  it('does not snap, commit, publish guides, or fire haptic on taps or sub-slop jitter (finding 1)', () => {
    const { env, items, haptic, runs, strokesInRect } = makeGuideEnv();
    // 1) Selection tap 3 pt off page centre (300, 400): centre is (297, 397)
    items.set('i1', {
      id: 'i1',
      kind: 'text',
      frame: { x: 247, y: 377, w: 100, h: 40, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    const sel = createSelection(env).selection;
    const ctrl = must(controllerFor(sel));
    sel.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['i1'] });

    const tap = startTransformClaim(env, ctrl, 'move', ptr(297, 397), 'Move');
    tap.onPointerUp(ptr(297, 397));
    expect(must(items.get('i1')).frame).toEqual({ x: 247, y: 377, w: 100, h: 40, rot: 0 });
    expect(runs()).toBe(0);
    expect(sel.get().guides).toEqual([]);
    expect(haptic).not.toHaveBeenCalled();
    expect(strokesInRect).not.toHaveBeenCalled();

    // 2) Corner-handle tap 3 pt off page centre (x=297 vs 300)
    items.set('i1', {
      id: 'i1',
      kind: 'text',
      frame: { x: 100, y: 100, w: 197, h: 100, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    ctrl.refresh();
    const cornerTap = startTransformClaim(env, ctrl, 'se', ptr(297, 200), 'Resize');
    cornerTap.onPointerUp(ptr(297, 200));
    expect(must(items.get('i1')).frame).toEqual({ x: 100, y: 100, w: 197, h: 100, rot: 0 });
    expect(runs()).toBe(0);
    expect(sel.get().guides).toEqual([]);
    expect(haptic).not.toHaveBeenCalled();

    // 3) Sub-slop jitter (0.5 pt < PAN_SLOP_PT) publishes no guides and no haptic
    items.set('i1', {
      id: 'i1',
      kind: 'text',
      frame: { x: 247, y: 377, w: 100, h: 40, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    ctrl.refresh();
    const jitter = startTransformClaim(env, ctrl, 'move', ptr(297, 397), 'Move');
    jitter.onPointerMove(ptr(297.5, 397));
    expect(sel.get().guides).toEqual([]);
    expect(haptic).not.toHaveBeenCalled();
    jitter.onPointerCancel(ptr(297.5, 397), 'palm');
  });

  it('publishes once per snapped pointermove and passes the snapped pointer point to haptic (findings 5 & 6)', () => {
    const { env, items, haptic } = makeGuideEnv();
    // 100x40 item at (100, 100): centre = (150, 120). Drag horizontally near page centre x=300 (y stays 120, away from y=400).
    items.set('i1', {
      id: 'i1',
      kind: 'text',
      frame: { x: 100, y: 100, w: 100, h: 40, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    const sel = createSelection(env).selection;
    const ctrl = must(controllerFor(sel));
    sel.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['i1'] });

    let emits = 0;
    const off = sel.subscribe(() => {
      emits += 1;
    });
    const claim = startTransformClaim(env, ctrl, 'move', ptr(150, 120), 'Move');
    emits = 0;
    // Move to (298, 120) -> snaps x to 300 (dx=+150, dy=0); snapped pointer point is (300, 120), NOT page midpoint (300, 400)
    claim.onPointerMove(ptr(298, 120));
    expect(emits).toBe(1);
    expect(haptic).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalledWith('alignment', { x: 300, y: 120 });

    emits = 0;
    claim.onPointerMove(ptr(299, 125));
    expect(emits).toBe(1);
    claim.onPointerCancel(ptr(299, 125), 'palm');
    off();
  });

  it('does not throw or snap when env.haptic is omitted or smartGuides is false', () => {
    const noHaptic = makeGuideEnv({ withHaptic: false });
    noHaptic.items.set('i1', {
      id: 'i1',
      kind: 'text',
      frame: { x: 100, y: 100, w: 100, h: 40, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    const sel1 = createSelection(noHaptic.env).selection;
    const ctrl1 = must(controllerFor(sel1));
    sel1.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['i1'] });
    const c1 = startTransformClaim(noHaptic.env, ctrl1, 'move', ptr(150, 120), 'Move');
    c1.onPointerMove(ptr(298, 402));
    expect(sel1.get().guides).toHaveLength(2);
    c1.onPointerCancel(ptr(298, 402), 'palm');

    const off = makeGuideEnv({ smartGuides: false });
    off.items.set('i1', {
      id: 'i1',
      kind: 'text',
      frame: { x: 100, y: 100, w: 100, h: 40, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    const sel2 = createSelection(off.env).selection;
    const ctrl2 = must(controllerFor(sel2));
    sel2.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['i1'] });
    const c2 = startTransformClaim(off.env, ctrl2, 'move', ptr(150, 120), 'Move');
    c2.onPointerMove(ptr(298, 402));
    expect(sel2.get().guides).toEqual([]);
    expect(off.haptic).not.toHaveBeenCalled();
    c2.onPointerUp(ptr(298, 402));
    expect(must(off.items.get('i1')).frame.x).toBe(248);
  });

  it('snaps corner and edge resize, suspends with Alt, and snaps Option-drag duplicate to the snapped delta', async () => {
    const { env, items } = makeGuideEnv();
    // 100x100 item at (100, 100)
    items.set('i1', {
      id: 'i1',
      kind: 'text',
      frame: { x: 100, y: 100, w: 100, h: 100, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    const sel = createSelection(env).selection;
    const ctrl = must(controllerFor(sel));
    sel.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: ['i1'] });

    // Corner resize 'se' near page centre x=300 (anchor is 100,100; start at 200,200; drag to 298,298)
    const corner = startTransformClaim(env, ctrl, 'se', ptr(200, 200), 'Resize');
    corner.onPointerMove(ptr(298, 298));
    expect(sel.get().guides).toHaveLength(1);
    expect(sel.get().guides?.[0]?.at).toBe(300);

    // Alt suspends corner snapping
    corner.onPointerMove(ptr(298, 298, { altKey: true }));
    expect(sel.get().guides).toEqual([]);
    corner.onPointerCancel(ptr(298, 298), 'palm');

    // Option-drag duplicate lands at the snapped delta (left edge snaps to original right edge x=160, away from page centre 300)
    items.set('i1', {
      id: 'i1',
      kind: 'text',
      frame: { x: 60, y: 100, w: 100, h: 100, rot: 0 },
      z: 'a0',
    } as unknown as ItemRecord);
    ctrl.refresh();
    const dup = startTransformClaim(env, ctrl, 'move', ptr(110, 150, { altKey: true }), 'Move');
    // Raw dx = +98 -> rawBox.x = 158, snaps to original right edge 160 (dx = +100); raw dy = +2 -> snaps to original top 100 (dy = 0)
    dup.onPointerMove(ptr(208, 152, { altKey: true }));
    expect(sel.get().guides?.some((g) => g.axis === 'x' && g.at === 160)).toBe(true);
    dup.onPointerUp(ptr(208, 152, { altKey: true }));
    await new Promise((r) => setTimeout(r, 0));
    const clonedId = must(sel.get().itemIds[0]);
    expect(clonedId).not.toBe('i1');
    expect(must(items.get(clonedId)).frame.x).toBe(160);
    expect(must(items.get(clonedId)).frame.y).toBe(100);
  });
});
