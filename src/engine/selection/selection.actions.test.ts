import { describe, expect, it, vi } from 'vitest';
import { decodeStroke, encodeStroke, SHAPE_KIND, TOOL, type StrokeData } from '@/ink';
import type { ItemRecord, PageAccessor } from '@/model';
import type { PointerClaim, ToolPointer } from '../types';
import type { Action, ActionContext } from '../actions/types';
import type { EngineExtensionContext } from '../types';
import { createInterceptor } from './claims';
import { resetClipboard } from './clipboard';
import { selectionExtension } from './extension';
import { createSelection, type SelectionEnv } from './index';
import { controllerFor } from './state';
import { transformMeasureFixture } from './transform';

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
  let groupOpen = false;
  const groups: { label: string; runs: number; ended: boolean }[] = [];
  const histRuns: string[] = [];
  const invoke = vi.fn();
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
    meta: () => null,
    ensureMeta: () => undefined,
    deleteItem: (id: string) => void deleted.add(id),
    isDeleted: (id: string) => deleted.has(id),
  } as unknown as PageAccessor;
  const registerAsset = vi.fn(() => {
    order.push('registerAsset');
  });
  let interceptor: ((p: ToolPointer) => PointerClaim | null) | null = null;
  const env = {
    actions: { changed: vi.fn(), invoke },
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
      itemsAt: (): ItemRecord[] => [],
      strokesAt: (): string[] => [],
      stroke: (_p: string, id: string) => {
        const b = strokes.get(id);
        const r = b ? decodeStroke(b) : null;
        return r?.ok ? r.stroke : null;
      },
    },
    history: {
      subscribe: () => () => undefined,
      get busy() {
        return groupOpen;
      },
      group: (label: string) => {
        groupOpen = true;
        groups.push({ label, runs: 0, ended: false });
        const g = must(groups[groups.length - 1]);
        return {
          run: <T>(fn: () => T): T => {
            g.runs += 1;
            return fn();
          },
          end: () => {
            g.ended = true;
            groupOpen = false;
            return null;
          },
          cancel: () => {
            groupOpen = false;
          },
        };
      },
      run: (_l: string, _m: unknown, fn: () => void) => {
        histRuns.push(_l);
        fn();
      },
    },
    overlay: { request: vi.fn(), element: { ownerDocument: { defaultView: null } } },
    camera: {
      state: () => ({}),
      toClient: (_p: string, pt: { x: number; y: number }) => pt,
      zoom: () => 1,
    },
    strings: {},
    ids: { newId: () => `n${String((n += 1))}` },
    hlc: { now: () => ({ ms: 1_700_000_000_000 + n, counter: 0 }) },
    clock: { now: () => 1_700_000_000_000 },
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
    histRuns,
    groups,
    invoke,
    setReadOnly: (v: boolean) => {
      readOnly = v;
    },
    interceptor: () => interceptor,
  };
}

function setup() {
  resetClipboard();
  const h = makeEnv();
  const sel = createSelection(h.env).selection;
  const ctrl = must(controllerFor(sel));
  h.strokes.set('a', encodeStroke(stroke(0)));
  h.strokes.set('b', encodeStroke(stroke(1)));
  const actions = new Map<string, Action<never>>();
  const announced: string[] = [];
  const select = vi.fn(() => true);
  const deviceSubs = new Set<() => void>();
  const device = {
    lassoFilters: undefined as { ink: boolean; text: boolean; images: boolean } | undefined,
    subscribe: (cb: () => void) => {
      deviceSubs.add(cb);
      return () => deviceSubs.delete(cb);
    },
  };
  const setFilters = (f: { ink: boolean; text: boolean; images: boolean }) => {
    device.lassoFilters = f;
    deviceSubs.forEach((cb) => {
      cb();
    });
  };
  const win = new EventTarget();
  let current = 'p';
  let pageList = ['p'];
  const engineSubs = new Map<string, Set<() => void>>();
  const fire = (topic: string): void => {
    engineSubs.get(topic)?.forEach((cb) => {
      cb();
    });
  };
  const doc = Object.assign(new EventTarget(), {
    defaultView: win,
    visibilityState: 'visible',
    querySelector: () => null,
  });
  const element = {
    ownerDocument: doc,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  };
  const ctx = {
    selection: sel,
    strings: {},
    device,
    engine: {
      subscribe: (topic: string, cb: () => void) => {
        const set = engineSubs.get(topic) ?? new Set<() => void>();
        set.add(cb);
        engineSubs.set(topic, set);
        return () => set.delete(cb);
      },
      announce: () => undefined,
    },
    history: { busy: false },
    tools: { select, activeId: () => null },
    pages: {
      currentId: () => current,
      list: () => pageList.map((id) => ({ id })),
      pageAt: (c: { x: number; y: number }) => ({ pageId: 'p', at: c }),
    },
    overlay: { element },
    actions: {
      register: (a: Action<never>) => {
        actions.set(a.id, a);
        return () => actions.delete(a.id);
      },
      changed: vi.fn(),
    },
    announce: (m: string) => announced.push(m),
  } as unknown as EngineExtensionContext;
  const ext = selectionExtension(ctx);
  const actx = (point?: { x: number; y: number }) =>
    ({ source: 'menu', point }) as unknown as ActionContext;
  const get = (id: string) => must(actions.get(id)) as unknown as Action<unknown>;
  const run = async (id: string, args?: unknown, point?: { x: number; y: number }) => {
    const a = get(id);
    await (a.run as (c: ActionContext, a?: unknown) => unknown)(actx(point), args);
  };
  const enabled = (id: string) => get(id).enabled(actx());
  const pick = (ids: string[]) => {
    sel.set({ empty: false, pageId: 'p', strokeIds: ids, itemIds: [] });
  };
  return {
    ...h,
    sel,
    ctrl,
    actions,
    announced,
    select,
    setFilters,
    win,
    fire,
    setCurrent: (id: string) => {
      current = id;
    },
    setPageCount: (n: number) => {
      pageList = Array.from({ length: n }, (_, i) => `pg${String(i)}`);
    },
    ext,
    run,
    enabled,
    pick,
    get,
    ctx,
  };
}

describe('selection actions (B3s item 16)', () => {
  it('registers the full action table and removes it on destroy', () => {
    const t = setup();
    for (const id of [
      'tool.select:lasso',
      'edit.delete',
      'edit.selectAll',
      'selection.selectAt',
      'selection.cancel',
      'selection.clear',
      'selection.nudge:left',
      'selection.nudgeFar:down',
      'selection.recolor',
      'selection.reweight',
      'selection.rotate90',
      'selection.scale',
      'edit.copy',
      'edit.cut',
      'edit.duplicate',
      'edit.paste',
      'selection.moveToPage',
      'selection.moveTo',
      'selection.moveHere',
    ]) {
      expect(t.actions.has(id), id).toBe(true);
    }
    t.ext.destroy();
    expect(t.actions.size).toBe(0);
  });

  it('selects the lasso tool through the active-tool API and reflects filters in its icon', async () => {
    const t = setup();
    await t.run('tool.select:lasso');
    expect(t.select).toHaveBeenCalledWith('lasso');
    expect(t.get('tool.select:lasso').icon).toBe('lasso');
    t.setFilters({ ink: true, text: false, images: true });
    expect(t.get('tool.select:lasso').icon).toBe('lasso-select');
    expect(t.get('tool.select:lasso').checked?.(undefined as never)).toBe(false);
  });

  it('disables selection-dependent actions without a selection', () => {
    const t = setup();
    for (const id of [
      'edit.delete',
      'edit.copy',
      'edit.cut',
      'edit.duplicate',
      'selection.nudge:left',
      'selection.recolor',
      'selection.clear',
      'selection.cancel',
      'selection.moveHere',
    ]) {
      expect(t.enabled(id), id).toBe(false);
    }
    expect(t.enabled('edit.selectAll')).toBe(true);
  });

  it('selects all, nudges, recolors, reweights, rotates and scales as one write each', async () => {
    const t = setup();
    await t.run('edit.selectAll');
    expect(t.sel.get().strokeIds.length).toBe(2);
    const runs0 = t.runs();
    const before = t.strokes.get('a');
    await t.run('selection.nudge:right');
    expect(t.runs()).toBe(runs0 + 1);
    expect(t.strokes.get('a')).not.toBe(before);
    await t.run('selection.nudgeFar:up');
    expect(t.runs()).toBe(runs0 + 2);
    await t.run('selection.recolor', { color: '#ff0000' });
    await t.run('selection.reweight', { width: 3 });
    await t.run('selection.rotate90', { dir: 'right' });
    await t.run('selection.rotate90', { dir: 'left' });
    await t.run('selection.scale', { percent: 110 });
    expect(t.runs()).toBe(runs0 + 7);
    const decoded = decodeStroke(must(t.strokes.get('a')));
    expect(decoded.ok).toBe(true);
  });

  it('disables writes read-only but keeps copy and select-all', () => {
    const t = setup();
    t.pick(['a']);
    t.setReadOnly(true);
    expect(t.enabled('edit.delete')).toBe(false);
    expect(t.enabled('selection.nudge:left')).toBe(false);
    expect(t.enabled('edit.cut')).toBe(false);
    expect(t.enabled('edit.duplicate')).toBe(false);
    expect(t.enabled('edit.copy')).toBe(true);
  });

  it('deletes, clears, cancels and announces', async () => {
    const t = setup();
    t.pick(['a']);
    await t.run('edit.delete');
    expect(t.strokes.has('a')).toBe(false);
    t.pick(['b']);
    await t.run('selection.clear');
    expect(t.sel.get().empty).toBe(true);
    expect(t.announced.length).toBeGreaterThan(0);
    t.pick(['b']);
    await t.run('selection.moveHere');
    expect(t.ctrl.phase()).toBe('moveHere');
    expect(t.enabled('selection.cancel')).toBe(true);
    await t.run('selection.cancel');
    expect(t.ctrl.phase()).toBe('idle');
  });

  it('copies, pastes and duplicates through the actions, and moves to a point', async () => {
    const t = setup();
    t.pick(['a']);
    await t.run('edit.copy');
    expect(t.enabled('edit.paste')).toBe(true);
    const n0 = t.strokes.size;
    await t.run('edit.paste', undefined, { x: 100, y: 100 });
    expect(t.strokes.size).toBe(n0 + 1);
    t.pick(['a']);
    await t.run('edit.duplicate');
    expect(t.strokes.size).toBe(n0 + 2);
    t.pick(['a']);
    await t.run('edit.cut');
    expect(t.strokes.has('a')).toBe(false);
    t.pick(['b']);
    await t.run('selection.moveTo', undefined, { x: 300, y: 300 });
    await t.run('selection.moveTo');
    await t.run('selection.moveToPage', { pageId: 'p' });
  });

  it('selects at a point through selection.selectAt', async () => {
    const t = setup();
    const b = decodeStroke(must(t.strokes.get('a')));
    expect(b.ok).toBe(true);
    await t.run('selection.selectAt', undefined, { x: 5000, y: 5000 });
    expect(t.sel.get().empty).toBe(true);
  });

  it('handles clipboard events on the document and cleans up', () => {
    const t = setup();
    t.pick(['a']);
    const doc = t.ctx.overlay.element.ownerDocument;
    doc.dispatchEvent(
      Object.assign(new Event('copy', { cancelable: true }), { clipboardData: null }),
    );
    doc.dispatchEvent(
      Object.assign(new Event('cut', { cancelable: true }), { clipboardData: null }),
    );
    doc.dispatchEvent(
      Object.assign(new Event('paste', { cancelable: true }), { clipboardData: null }),
    );
    doc.dispatchEvent(new Event('visibilitychange'));
    t.ext.destroy();
  });
});

describe('tap select and move to page', () => {
  it('selects the stroke or item under a tap, runs tap handlers first, and clears on empty space', async () => {
    const t = setup();
    const hit = t.env.hit as unknown as { strokesAt: () => string[]; itemsAt: () => ItemRecord[] };
    hit.strokesAt = () => ['a'];
    await t.run('selection.selectAt', undefined, { x: 5, y: 5 });
    expect(t.sel.get().strokeIds).toEqual(['a']);
    const handled = vi.fn(() => true);
    const off = t.sel.registerTapHandler(handled);
    t.sel.clear();
    await t.run('selection.selectAt', undefined, { x: 5, y: 5 });
    expect(handled).toHaveBeenCalled();
    expect(t.sel.get().empty).toBe(true);
    off();
    t.items.set('i1', {
      id: 'i1',
      kind: 'image',
      frame: { x: 0, y: 0, w: 10, h: 10 },
    } as ItemRecord);
    hit.itemsAt = () => [must(t.items.get('i1'))];
    await t.run('selection.selectAt', undefined, { x: 5, y: 5 });
    expect(t.sel.get().itemIds).toEqual(['i1']);
    hit.strokesAt = () => [];
    hit.itemsAt = () => [];
    await t.run('selection.selectAt', undefined, { x: 500, y: 500 });
    expect(t.sel.get().empty).toBe(true);
  });

  it('moves the selection to another page in one history run', async () => {
    const t = setup();
    t.pick(['a']);
    await t.run('selection.moveToPage', { pageId: 'q' });
    expect(t.histRuns.length).toBe(1);
  });
});

describe('pointer claims', () => {
  const at = (x: number, y: number): ToolPointer =>
    ({ pageId: 'p', at: { x, y }, client: { x, y }, pointerType: 'pen' }) as ToolPointer;

  it('drags a shape vertex and rewrites the stroke under the same id in one run', () => {
    const t = setup();
    const base = stroke(0);
    const tri = { kind: SHAPE_KIND.triangle, params: [0, 0, 100, 0, 50, 80] };
    t.strokes.set('a', encodeStroke({ ...base, shape: tri }));
    t.pick(['a']);
    const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap: vi.fn() });
    const claim = must(ask(at(50, 80)));
    expect(t.ctrl.phase()).toBe('shape');
    const runs0 = t.runs();
    claim.onPointerMove(at(60, 95));
    claim.onPointerUp(at(60, 95));
    expect(t.runs()).toBe(runs0 + 1);
    expect(t.ctrl.phase()).toBe('idle');
    const cancelled = must(ask(at(50, 80)));
    cancelled.onPointerMove(at(70, 70));
    cancelled.onPointerCancel(at(70, 70), 'system');
    expect(t.runs()).toBe(runs0 + 1);
  });

  it('Escape aborts a shape-vertex drag: later move and up write nothing', () => {
    const t = setup();
    const tri = { kind: SHAPE_KIND.triangle, params: [0, 0, 100, 0, 50, 80] };
    t.strokes.set('a', encodeStroke({ ...stroke(0), shape: tri }));
    t.pick(['a']);
    const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap: vi.fn() });
    const claim = must(ask(at(50, 80)));
    const runs0 = t.runs();
    claim.onPointerMove(at(60, 95));
    expect(t.enabled('selection.cancel')).toBe(true);
    void t.run('selection.cancel');
    expect(t.ctrl.phase()).toBe('idle');
    claim.onPointerMove(at(70, 70));
    claim.onPointerUp(at(70, 70));
    expect(t.runs()).toBe(runs0);
    expect(t.announced).toEqual([]);
  });

  it('Escape disarms move-here so the next tap does nothing', () => {
    const t = setup();
    t.pick(['a']);
    t.ctrl.setPhase('moveHere');
    const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap: vi.fn() });
    const tap = must(ask(at(20, 20)));
    expect(t.enabled('selection.cancel')).toBe(true);
    void t.run('selection.cancel');
    tap.onPointerUp(at(20, 20));
    expect(t.invoke).not.toHaveBeenCalled();
    expect(t.enabled('selection.cancel')).toBe(false);
  });

  it('places the selection with the next tap in move-here mode and disarms on a drag', () => {
    const t = setup();
    t.pick(['a']);
    t.ctrl.setPhase('moveHere');
    const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap: vi.fn() });
    const drag = must(ask(at(10, 10)));
    drag.onPointerMove(at(200, 200));
    drag.onPointerUp(at(200, 200));
    expect(t.ctrl.phase()).toBe('idle');
    expect(t.invoke).not.toHaveBeenCalled();
    t.ctrl.setPhase('moveHere');
    const tap = must(ask(at(20, 20)));
    tap.onPointerCancel(at(20, 20), 'system');
    expect(t.ctrl.phase()).toBe('moveHere');
    const tap2 = must(ask(at(20, 20)));
    tap2.onPointerUp(at(20, 20));
    expect(t.invoke).toHaveBeenCalledWith(
      'selection.moveTo',
      expect.objectContaining({ point: { x: 20, y: 20 } }),
    );
  });
});

describe('selection fix round (B3s-fix rulings 5, 8, 9, 11)', () => {
  it('clears the selection when the current page changes to another page (8)', () => {
    const t = setup();
    t.pick(['a']);
    t.setCurrent('q');
    t.fire('page');
    expect(t.sel.get().empty).toBe(true);
  });

  it('keeps the selection when the page snapshot fires without a page change (8)', () => {
    const t = setup();
    t.pick(['a']);
    t.fire('page');
    expect(t.sel.get().empty).toBe(false);
  });

  it('cancels the active claim and clears the selection on entering read-only (8)', () => {
    const t = setup();
    t.pick(['a']);
    t.ctrl.setPhase('moveHere');
    t.setReadOnly(true);
    t.fire('status');
    expect(t.sel.get().empty).toBe(true);
    expect(t.ctrl.phase()).toBe('idle');
  });

  it('claims nothing in read-only (8)', () => {
    const t = setup();
    t.pick(['a']);
    t.setReadOnly(true);
    const claim = t.interceptor()?.({
      pageId: 'p',
      at: { x: 20, y: 20 },
      client: { x: 20, y: 20 },
      pointerType: 'pen',
    } as unknown as ToolPointer);
    expect(claim ?? null).toBeNull();
  });

  it('enables select-all only with selectable content and move-to-page with several pages (11)', () => {
    const t = setup();
    expect(t.enabled('edit.selectAll')).toBe(true);
    t.strokes.clear();
    expect(t.enabled('edit.selectAll')).toBe(false);
    t.strokes.set('a', encodeStroke(stroke(0)));
    t.pick(['a']);
    expect(t.enabled('selection.moveToPage')).toBe(false);
    t.setPageCount(2);
    expect(t.enabled('selection.moveToPage')).toBe(true);
  });

  it('keeps Delete as a second shortcut for edit.delete (11)', () => {
    const t = setup();
    const keys = (t.get('edit.delete').shortcuts ?? []).map((k) => k.key);
    expect(keys).toEqual(['Backspace', 'Delete']);
  });

  it('recolours pens only in a mixed selection and reweights pens only by quick-width index (5)', async () => {
    const t = setup();
    t.strokes.set('hl', encodeStroke(stroke(2, TOOL.highlighter)));
    t.pick(['a', 'hl']);
    const hlBefore = t.strokes.get('hl');
    await t.run('selection.recolor', { color: '#FF0000FF' });
    const pen = decodeStroke(must(t.strokes.get('a')));
    expect(pen.ok && pen.stroke.style.color).toBe('#FF0000FF');
    expect(t.strokes.get('hl')).toBe(hlBefore);
    const runs0 = t.runs();
    await t.run('selection.reweight', { index: 2 });
    expect(t.runs()).toBe(runs0 + 1);
    const w = decodeStroke(must(t.strokes.get('a')));
    expect(w.ok && w.stroke.style.width).toBe(4);
    expect(t.strokes.get('hl')).toBe(hlBefore);
  });

  it('coalesces held keyboard nudges into one history group ended by keyup (9)', async () => {
    const t = setup();
    t.pick(['a']);
    const kb = { source: 'keyboard' } as unknown as ActionContext;
    const nudge = get_(t, 'selection.nudge:right');
    for (let i = 0; i < 4; i += 1) {
      await nudge(kb);
    }
    expect(t.groups.length).toBe(1);
    expect(must(t.groups[0]).runs).toBe(4);
    expect(must(t.groups[0]).ended).toBe(false);
    t.win.dispatchEvent(Object.assign(new Event('keyup'), { key: 'ArrowRight' }));
    expect(must(t.groups[0]).ended).toBe(true);
    await nudge(kb);
    expect(t.groups.length).toBe(2);
  });

  it('ends the nudge group when another chord starts (9)', async () => {
    const t = setup();
    t.pick(['a']);
    const kb = { source: 'keyboard' } as unknown as ActionContext;
    await get_(t, 'selection.nudge:right')(kb);
    await get_(t, 'selection.nudge:left')(kb);
    expect(t.groups.length).toBe(2);
    expect(must(t.groups[0]).ended).toBe(true);
  });
});

function get_(t: ReturnType<typeof setup>, id: string): (c: ActionContext) => Promise<void> {
  return async (c) => {
    await (t.get(id).run as (c: ActionContext, a?: unknown) => unknown)(c, undefined);
  };
}
