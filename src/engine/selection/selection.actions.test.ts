import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type * as Ink from '@/ink';
import {
  canRender,
  decodeStroke,
  encodeStroke,
  shapeSamples,
  SHAPE_KIND,
  TOOL,
  type StrokeData,
} from '@/ink';
import type { ItemRecord, PageAccessor } from '@/model';
import type { PointerClaim, ToolPointer } from '../types';
import type { Action, ActionContext } from '../actions/types';
import type { EngineExtensionContext } from '../types';
import { createInterceptor } from './claims';
import { currentClipId, resetClipboard } from './clipboard';
import { moveNode } from './shapeEdit';
import { hitAt, lassoHits } from './ops';
import { selectionStrings } from './strings';
import { PAN_SLOP_PT, QUICK_WIDTHS_PT, ROTATE_SNAP_DEG } from './constants';
import { INPUT_CONFIG } from '../input/config';
import { selectionExtension } from './extension';
import { createSelection, type SelectionEnv } from './index';
import { controllerFor, DEFAULT_LASSO_FILTERS, type LassoFilters } from './state';
import { clientBox, transformMeasureFixture } from './transform';

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('expected a value');
  return v;
}

// Every tool the codec accepts is now renderable, so "cannot render" is simulated: the real predicate
// except that pencil strokes (tool 5) are reported as unrenderable while a test asks for it.
vi.mock('@/ink', async (importOriginal) => {
  const actual = await importOriginal<typeof Ink>();
  return { ...actual, canRender: vi.fn(actual.canRender) };
});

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
  const pageSubs = new Set<() => void>();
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
      subscribe: (cb: () => void) => {
        pageSubs.add(cb);
        return () => pageSubs.delete(cb);
      },
      notebook: () => ({ registerAsset }),
      edit: (_id: string, _label: string, fn: (p: PageAccessor) => unknown) => {
        if (readOnly) return null;
        runs += 1;
        return { value: fn(page) };
      },
      scrollToPage: () => undefined,
      hold: () => ({ ready: Promise.resolve(page), release: () => undefined }),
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
    ids: { newId: () => `nid-${String((n += 1)).padStart(8, '0')}` },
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
    notifyPages: () => {
      pageSubs.forEach((cb) => {
        cb();
      });
    },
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
  // The engine's own filter type, so a fake with other field names (`ink`, `text`) no longer compiles: missing
  // fields read as "off" and made the two filter checks pass even when the engine ignored a filter.
  const device = {
    lassoFilters: undefined as LassoFilters | undefined,
    subscribe: (cb: () => void) => {
      deviceSubs.add(cb);
      return () => deviceSubs.delete(cb);
    },
  };
  const setFilters = (f: LassoFilters) => {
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
    doc,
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
    t.setFilters({ handwriting: true, typedText: false, images: true });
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

// ---------------------------------------------------------------------------------------------------------------
// B3s-fix round 2: rulings 2, 3, 7, 8, 10 and the engine part of 16.
// ---------------------------------------------------------------------------------------------------------------

const tp = (x: number, y: number, pointerType: 'pen' | 'touch' | 'mouse' = 'pen'): ToolPointer =>
  ({ pageId: 'p', at: { x, y }, client: { x, y }, pointerType }) as ToolPointer;

const TRI = { kind: SHAPE_KIND.triangle, params: [0, 0, 100, 0, 50, 80] };

function lineStroke(xs: readonly number[]): StrokeData {
  const base = stroke(0);
  const n = xs.length;
  return {
    ...base,
    samples: {
      x: Float64Array.from(xs),
      y: new Float64Array(n),
      t: Float64Array.from(xs, (_, i) => i * 8),
      pressure: new Float64Array(n).fill(0.5),
    },
  };
}

const rectPath = (x0: number, x1: number) => [
  { x: x0, y: -10 },
  { x: x1, y: -10 },
  { x: x1, y: 110 },
  { x: x0, y: 110 },
];

function strokeCount(t: ReturnType<typeof setup>): number {
  return t.strokes.size;
}

function pasteEvent(init: {
  html?: string | null;
  files?: Blob[];
  types?: string[];
  target?: unknown;
}): Event {
  const files = init.files ?? [];
  const ev = Object.assign(new Event('paste', { cancelable: true }), {
    clipboardData: {
      getData: (type: string) => (type === 'text/html' ? (init.html ?? '') : ''),
      files,
      types: init.types ?? (init.html ? ['text/html'] : files.map((f) => f.type)),
    },
  });
  if (init.target !== undefined) {
    Object.defineProperty(ev, 'target', { value: init.target });
  }
  return ev;
}

function pngSource(t: ReturnType<typeof setup>) {
  const paste = vi.fn(() => Promise.resolve());
  t.sel.registerPasteSource({
    id: 'png',
    accepts: (types) => types.includes('image/png'),
    paste,
  });
  return paste;
}

const png = () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
const flush = async (): Promise<void> => {
  await new Promise<void>((resolve) => setTimeout(resolve, 5));
};

function withClipboardRead(t: ReturnType<typeof setup>, items: unknown[]) {
  const read = vi.fn(() => Promise.resolve(items));
  Object.assign(t.win, { navigator: { clipboard: { read } } });
  return read;
}

describe('ruling 3: menu Paste and a stale copy (C1 rules 5 and 9)', () => {
  it('reads the system clipboard when the copy is stale, and not when it is fresh', async () => {
    const t = setup();
    t.pick(['a']);
    const read = withClipboardRead(t, []);
    await t.run('edit.copy');
    await t.run('edit.paste');
    expect(read).not.toHaveBeenCalled();
    t.win.dispatchEvent(new Event('blur'));
    await t.run('edit.paste');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('pastes a newer external image through the source instead of the stale copy', async () => {
    const t = setup();
    t.pick(['a']);
    await t.run('edit.copy');
    t.win.dispatchEvent(new Event('blur'));
    const paste = pngSource(t);
    const blob = png();
    withClipboardRead(t, [{ types: ['image/png'], getType: () => Promise.resolve(blob) }]);
    const n0 = strokeCount(t);
    await t.run('edit.paste');
    expect(paste).toHaveBeenCalledTimes(1);
    expect(strokeCount(t)).toBe(n0);
  });

  it('falls back to the stale copy when the read is rejected, then to nothing', async () => {
    const t = setup();
    t.pick(['a']);
    await t.run('edit.copy');
    t.win.dispatchEvent(new Event('blur'));
    const read = vi.fn(() => Promise.reject(new Error('denied')));
    Object.assign(t.win, { navigator: { clipboard: { read } } });
    const n0 = strokeCount(t);
    await t.run('edit.paste');
    expect(read).toHaveBeenCalled();
    expect(strokeCount(t)).toBe(n0 + 1);
  });
});

describe('C1 rule 4: paste order, steps 1 to 5 (synthetic ClipboardEvents)', () => {
  it('step 1: a fresh copy pastes without consulting the source', async () => {
    const t = setup();
    const paste = pngSource(t);
    t.pick(['a']);
    await t.run('edit.copy');
    const n0 = strokeCount(t);
    const ev = pasteEvent({ files: [png()] });
    t.doc.dispatchEvent(ev);
    await flush();
    expect(ev.defaultPrevented).toBe(true);
    expect(strokeCount(t)).toBe(n0 + 1);
    expect(paste).not.toHaveBeenCalled();
  });

  it('step 2: a stale copy whose marker id matches is pasted', async () => {
    const t = setup();
    const paste = pngSource(t);
    t.pick(['a']);
    await t.run('edit.copy');
    const id = must(currentClipId());
    t.win.dispatchEvent(new Event('blur'));
    const n0 = strokeCount(t);
    t.doc.dispatchEvent(
      pasteEvent({
        html: `<span data-nen-clip="${id}"></span>`,
        files: [png()],
        types: ['text/html', 'image/png'],
      }),
    );
    await flush();
    expect(strokeCount(t)).toBe(n0 + 1);
    expect(paste).not.toHaveBeenCalled();
  });

  it('step 3: an accepted file goes to the paste source with no besideItemId', async () => {
    const t = setup();
    const paste = pngSource(t);
    t.pick(['a']);
    await t.run('edit.copy');
    t.win.dispatchEvent(new Event('blur'));
    const n0 = strokeCount(t);
    t.doc.dispatchEvent(
      pasteEvent({ html: '<b>other</b>', files: [png()], types: ['text/html', 'image/png'] }),
    );
    await flush();
    expect(paste).toHaveBeenCalledTimes(1);
    const call = paste.mock.calls[0] as unknown as [
      Blob[],
      { besideItemId: string | null; pageId: string },
    ];
    expect(call[1].besideItemId).toBeNull();
    expect(call[1].pageId).toBe('p');
    expect(strokeCount(t)).toBe(n0);
  });

  it('step 4: foreign HTML falls through to the stale internal copy', async () => {
    const t = setup();
    t.pick(['a']);
    await t.run('edit.copy');
    t.win.dispatchEvent(new Event('blur'));
    const n0 = strokeCount(t);
    t.doc.dispatchEvent(pasteEvent({ html: '<p>foreign</p>' }));
    await flush();
    expect(strokeCount(t)).toBe(n0 + 1);
  });

  it('step 5: nothing usable announces nothingToPaste and writes nothing', async () => {
    const t = setup();
    const runs0 = t.runs();
    const ev = pasteEvent({ html: '<p>foreign</p>' });
    t.doc.dispatchEvent(ev);
    await flush();
    expect(ev.defaultPrevented).toBe(true);
    expect(t.runs()).toBe(runs0);
    expect(t.announced).toContain(selectionStrings({} as never).nothingToPaste);
  });
});

describe('C1 rules 6 and 7: B5 box routing and keyboard dedupe', () => {
  const boxTarget = (itemId: string) => ({
    closest: (sel: string) =>
      sel.includes('contenteditable')
        ? {}
        : sel === '.text-layer [data-item-id]'
          ? { dataset: { itemId } }
          : null,
  });

  it('routes an accepted image beside the focused box and never prevents default', async () => {
    const t = setup();
    const paste = pngSource(t);
    const ev = pasteEvent({ files: [png()], target: boxTarget('box1') });
    t.doc.dispatchEvent(ev);
    await flush();
    expect(ev.defaultPrevented).toBe(false);
    const call = paste.mock.calls[0] as unknown as [Blob[], { besideItemId: string | null }];
    expect(call[1].besideItemId).toBe('box1');
  });

  it('pastes our own fresh copy on the page beside the box, but steps 4 and 5 do not apply', async () => {
    const t = setup();
    t.pick(['a']);
    await t.run('edit.copy');
    const n0 = strokeCount(t);
    t.doc.dispatchEvent(pasteEvent({ html: 'x', target: boxTarget('box1') }));
    await flush();
    expect(strokeCount(t)).toBe(n0 + 1);
    t.win.dispatchEvent(new Event('blur'));
    t.doc.dispatchEvent(pasteEvent({ html: 'x', target: boxTarget('box1') }));
    await flush();
    expect(strokeCount(t)).toBe(n0 + 1);
    expect(t.announced).not.toContain(selectionStrings({} as never).nothingToPaste);
  });

  it('ignores a copy inside an editable element and marks the internal copy stale', async () => {
    const t = setup();
    t.pick(['a']);
    await t.run('edit.copy');
    const ev = Object.assign(new Event('copy', { cancelable: true }), { clipboardData: null });
    Object.defineProperty(ev, 'target', { value: { closest: () => ({}) } });
    t.doc.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    const read = withClipboardRead(t, []);
    await t.run('edit.paste');
    expect(read).toHaveBeenCalled();
  });

  const nativeCopy = (kind: 'copy' | 'cut') => {
    const setData = vi.fn();
    const ev = Object.assign(new Event(kind, { cancelable: true }), { clipboardData: { setData } });
    return { ev, setData };
  };
  const kb = { source: 'keyboard' } as unknown as ActionContext;

  it('native copy then keyboard copy is one copy (same clip id)', async () => {
    const t = setup();
    t.pick(['a']);
    const { ev, setData } = nativeCopy('copy');
    t.doc.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(setData).toHaveBeenCalledWith('text/html', expect.stringContaining('data-nen-clip'));
    const id = currentClipId();
    await (t.get('edit.copy').run as (c: ActionContext) => unknown)(kb);
    expect(currentClipId()).toBe(id);
  });

  it('keyboard copy then native copy is one copy and still prevents default with the same marker', async () => {
    const t = setup();
    t.pick(['a']);
    await (t.get('edit.copy').run as (c: ActionContext) => unknown)(kb);
    const id = must(currentClipId());
    const { ev, setData } = nativeCopy('copy');
    t.doc.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(currentClipId()).toBe(id);
    expect(setData).toHaveBeenCalledWith('text/html', expect.stringContaining(id));
  });

  it('keyboard cut then native cut deletes once and the second event still writes the marker', async () => {
    const t = setup();
    t.pick(['a']);
    await (t.get('edit.cut').run as (c: ActionContext) => unknown)(kb);
    expect(t.strokes.has('a')).toBe(false);
    const id = must(currentClipId());
    t.sel.clear();
    const { ev, setData } = nativeCopy('cut');
    t.doc.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(setData).toHaveBeenCalledWith('text/html', expect.stringContaining(id));
    expect(t.strokes.has('b')).toBe(true);
  });
});

describe('ruling 7: vertex two-tap path (WCAG 2.5.7)', () => {
  function shapeSetup() {
    const t = setup();
    t.strokes.set('a', encodeStroke({ ...stroke(0), shape: TRI }));
    t.pick(['a']);
    const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap: vi.fn() });
    const arm = () => {
      const claim = must(ask(tp(50, 80)));
      claim.onPointerUp(tp(50, 80));
    };
    return { t, ask, arm };
  }

  it('arms on a tap and announces the prompt', () => {
    const { t, arm } = shapeSetup();
    arm();
    expect(t.ctrl.armedVertex()).toBe(2);
    expect(t.announced).toContain(selectionStrings({} as never).vertexPrompt);
    expect(t.runs()).toBe(0);
  });

  it('moves the vertex with the same snapping on the next tap, in one run', () => {
    const { t, ask, arm } = shapeSetup();
    const before = decodeStroke(must(t.strokes.get('a')));
    arm();
    const runs0 = t.runs();
    const claim = must(ask(tp(60, 95)));
    claim.onPointerUp(tp(60, 95));
    expect(t.runs()).toBe(runs0 + 1);
    expect(t.ctrl.armedVertex()).toBeNull();
    expect(t.ctrl.phase()).toBe('idle');
    const move = must(moveNode(TRI, 2, { x: 60, y: 95 }));
    const expected = shapeSamples(move.fit, must(before.ok ? before.stroke : null));
    expect(t.strokes.get('a')).toEqual(encodeStroke(must(expected)));
  });

  it('a drag while armed only disarms', () => {
    const { t, ask, arm } = shapeSetup();
    arm();
    const claim = must(ask(tp(10, 10)));
    claim.onPointerMove(tp(200, 200));
    claim.onPointerUp(tp(200, 200));
    expect(t.ctrl.armedVertex()).toBeNull();
    expect(t.runs()).toBe(0);
  });

  it('selection.cancel disarms and the next tap writes nothing', async () => {
    const { t, ask, arm } = shapeSetup();
    arm();
    expect(t.enabled('selection.cancel')).toBe(true);
    await t.run('selection.cancel');
    expect(t.ctrl.armedVertex()).toBeNull();
    expect(ask(tp(300, 300))).toBeNull();
    expect(t.runs()).toBe(0);
  });

  it('arms nothing in read-only', () => {
    const { t, ask } = shapeSetup();
    t.setReadOnly(true);
    expect(ask(tp(50, 80))).toBeNull();
    expect(t.ctrl.armedVertex()).toBeNull();
  });

  it('writes nothing and announces the failure when shapeSamples is null', () => {
    const { t, ask, arm } = shapeSetup();
    arm();
    const before = t.strokes.get('a');
    const claim = must(ask(tp(60, 95)));
    claim.onPointerUp(tp(Number.NaN, Number.NaN));
    expect(t.runs()).toBe(0);
    expect(t.strokes.get('a')).toBe(before);
    expect(t.announced).toContain(selectionStrings({} as never).shapeEditFailed);
  });
});

describe('ruling 2: Escape during lasso and transform', () => {
  it('aborts a lasso: later moves and the release select nothing and restore the selection', async () => {
    const t = setup();
    t.pick(['b']);
    t.ctrl.setLassoActive(true);
    const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap: vi.fn() });
    const claim = must(ask(tp(-300, -300)));
    claim.onPointerMove(tp(500, -300));
    expect(t.enabled('selection.cancel')).toBe(true);
    await t.run('selection.cancel');
    expect(t.ctrl.phase()).toBe('idle');
    claim.onPointerMove(tp(500, 500));
    claim.onPointerUp(tp(-300, 500));
    expect(t.sel.get().strokeIds).toEqual(['b']);
    expect(t.runs()).toBe(0);
    expect(t.announced).toEqual([]);
  });

  it('aborts a transform: bytes, history and selection are untouched', async () => {
    const t = setup();
    t.pick(['a']);
    const before = t.strokes.get('a');
    const box = must(clientBox(t.env, t.ctrl));
    const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap: vi.fn() });
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const claim = must(ask(tp(cx, cy)));
    claim.onPointerMove(tp(cx + 40, cy + 40));
    expect(t.enabled('selection.cancel')).toBe(true);
    await t.run('selection.cancel');
    expect(t.ctrl.phase()).toBe('idle');
    claim.onPointerMove(tp(cx + 90, cy + 90));
    claim.onPointerUp(tp(cx + 90, cy + 90));
    expect(t.strokes.get('a')).toBe(before);
    expect(t.runs()).toBe(0);
    expect(t.ctrl.api.get().preview).toBeNull();
    expect(t.sel.get().strokeIds).toEqual(['a']);
  });
});

describe('ruling 10: canRender and strokesInRect', () => {
  it('lassoHits asks strokesInRect with the path bounds first', () => {
    const t = setup();
    const spy = vi.fn(() => ['a']);
    (t.env.hit as unknown as { strokesInRect: unknown }).strokesInRect = spy;
    const path = [
      { x: -50, y: -40 },
      { x: 500, y: -40 },
      { x: 500, y: 300 },
      { x: -50, y: 300 },
    ];
    const hits = lassoHits(t.env, 'p', path, DEFAULT_LASSO_FILTERS);
    expect(spy).toHaveBeenCalledWith('p', { x: -50, y: -40, w: 550, h: 340 });
    expect(hits.strokeIds).not.toContain('b');
  });

  it('skips strokes that fail canRender in every selection path', async () => {
    const t = setup();
    const real = vi.mocked(canRender).getMockImplementation();
    if (!real) throw new Error('canRender mock');
    vi.mocked(canRender).mockImplementation((st) => st.tool !== TOOL.pencil && real(st));
    onTestFinished(() => {
      vi.mocked(canRender).mockImplementation(real);
    });
    t.strokes.set('x', encodeStroke(stroke(5, TOOL.pencil)));
    const bad = must(decodeStroke(must(t.strokes.get('x'))).ok ? 'ok' : null);
    expect(bad).toBe('ok');
    // lasso
    const big = [
      { x: -500, y: -500 },
      { x: 900, y: -500 },
      { x: 900, y: 900 },
      { x: -500, y: 900 },
    ];
    expect(lassoHits(t.env, 'p', big, DEFAULT_LASSO_FILTERS).strokeIds).not.toContain('x');
    // select all
    await t.run('edit.selectAll');
    expect(t.sel.get().strokeIds).not.toContain('x');
    // tap hit test
    (t.env.hit as unknown as { strokesAt: unknown }).strokesAt = () => ['x'];
    expect(hitAt(t.env, 'p', { x: 0, y: 0 }).strokeId).toBeNull();
    // state snapshot
    t.sel.set({ empty: false, pageId: 'p', strokeIds: ['x'], itemIds: [] });
    expect(t.sel.get().hasInk).toBe(false);
    expect(t.sel.get().bounds).toBeNull();
    // writes and copy
    const before = t.strokes.get('x');
    await t.run('selection.recolor', { color: '#FF0000FF' });
    await t.run('selection.nudge:right');
    expect(t.strokes.get('x')).toBe(before);
    await t.run('edit.copy');
    expect(t.enabled('edit.paste')).toBe(false);
  });
});

describe('ruling 8: review probes P2, P10, P11 (engine side) and remote deletion', () => {
  it('P2: pen, mouse and touch claim node, handle, box, lasso and move-here; null elsewhere; nothing read-only', () => {
    for (const type of ['pen', 'mouse', 'touch'] as const) {
      const t = setup();
      t.strokes.set('a', encodeStroke({ ...stroke(0), shape: TRI }));
      t.pick(['a']);
      const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap: vi.fn() });
      const box = must(clientBox(t.env, t.ctrl));
      expect(ask(tp(50, 80, type)), `node ${type}`).not.toBeNull();
      t.ctrl.setPhase('idle');
      expect(ask(tp(box.x + box.w, box.y + box.h, type)), `handle ${type}`).not.toBeNull();
      t.ctrl.setPhase('idle');
      expect(ask(tp(box.x + box.w / 2, box.y + box.h / 4, type)), `box ${type}`).not.toBeNull();
      t.ctrl.setPhase('idle');
      expect(ask(tp(-400, -400, type)), `outside ${type}`).toBeNull();
      t.sel.clear();
      t.ctrl.setLassoActive(true);
      expect(ask(tp(10, 10, type)), `lasso ${type}`).not.toBeNull();
      t.ctrl.setPhase('idle');
      t.ctrl.setPhase('moveHere');
      expect(ask(tp(10, 10, type)), `moveHere ${type}`).not.toBeNull();
      t.ctrl.setPhase('idle');
      t.pick(['a']);
      t.setReadOnly(true);
      for (const [x, y] of [
        [50, 80],
        [box.x + box.w / 2, box.y + box.h / 2],
        [10, 10],
      ] as const) {
        expect(ask(tp(x, y, type)), `read-only ${type}`).toBeNull();
      }
    }
  });

  it('P10: constants come from the input config and the device filters reach the engine', () => {
    expect(ROTATE_SNAP_DEG).toBe(INPUT_CONFIG.angleLockToleranceDeg.value);
    expect(PAN_SLOP_PT).toBe(INPUT_CONFIG.panSlopPt.value);
    const t = setup();
    t.setFilters({ handwriting: false, typedText: true, images: true });
    expect(t.ctrl.filters()).toEqual({
      handwriting: false,
      typedText: true,
      images: true,
      studyTape: true,
    });
    expect(t.get('tool.select:lasso').icon).toBe('lasso-select');
  });

  it('P11a: width steps follow the quick widths by index and stay pen-only', async () => {
    const t = setup();
    t.pick(['a']);
    const widths: number[] = [];
    for (const index of [0, 1, 2, 9]) {
      await t.run('selection.reweight', { index });
      const d = decodeStroke(must(t.strokes.get('a')));
      widths.push(d.ok ? d.stroke.style.width : -1);
    }
    expect(widths).toEqual([
      QUICK_WIDTHS_PT[0],
      QUICK_WIDTHS_PT[1],
      QUICK_WIDTHS_PT[2],
      QUICK_WIDTHS_PT[2],
    ]);
  });

  it('P11b: every writing action is disabled read-only, copy and clear stay', () => {
    const t = setup();
    t.pick(['a']);
    t.setPageCount(2);
    t.setReadOnly(true);
    for (const id of [
      'selection.recolor',
      'selection.reweight',
      'selection.rotate90',
      'selection.scale',
      'selection.moveToPage',
      'selection.nudge:left',
      'edit.paste',
      'edit.duplicate',
    ]) {
      expect(t.enabled(id), id).toBe(false);
    }
    expect(t.enabled('edit.copy')).toBe(true);
    expect(t.enabled('selection.clear')).toBe(true);
  });

  it('clears the selection when every selected id is deleted remotely', () => {
    const t = setup();
    t.pick(['a', 'b']);
    t.strokes.delete('a');
    t.notifyPages();
    expect(t.sel.get().strokeIds).toEqual(['b']);
    t.strokes.delete('b');
    t.notifyPages();
    expect(t.sel.get().empty).toBe(true);
  });
});

describe('ruling 16: lasso boundaries, tap slop and tap handler order', () => {
  const hitsL = (t: ReturnType<typeof setup>, xs: number[], path: { x: number; y: number }[]) => {
    t.strokes.clear();
    t.strokes.set('L', encodeStroke(lineStroke(xs)));
    return lassoHits(t.env, 'p', path, DEFAULT_LASSO_FILTERS).strokeIds;
  };

  it('selects a stroke at 60% of its spine inside and not at 59.9%', () => {
    const t = setup();
    const xs = [0, 599, 600, 700, 800, 1000];
    expect(hitsL(t, xs, rectPath(-10, 599.7))).toEqual(['L']);
    expect(hitsL(t, xs, rectPath(-10, 599.2))).toEqual([]);
  });

  it('selects a 4-sample stroke by any point inside and a 5-sample one by length', () => {
    const t = setup();
    const lasso = rectPath(-10, 10);
    expect(hitsL(t, [0, 100, 200, 300], lasso)).toEqual(['L']);
    expect(hitsL(t, [0, 100, 200, 300, 400], lasso)).toEqual([]);
  });

  it('selects an item at 50% of its area and not at 49%', () => {
    const t = setup();
    t.strokes.clear();
    t.items.set('i', {
      id: 'i',
      kind: 'image',
      frame: { x: 0, y: 0, w: 100, h: 100 },
    } as unknown as ItemRecord);
    expect(lassoHits(t.env, 'p', rectPath(-10, 50), DEFAULT_LASSO_FILTERS).itemIds).toEqual(['i']);
    expect(lassoHits(t.env, 'p', rectPath(-10, 49), DEFAULT_LASSO_FILTERS).itemIds).toEqual([]);
  });

  it('treats a contact under panSlopPt as a tap and one at panSlopPt as a lasso', () => {
    const t = setup();
    t.ctrl.setLassoActive(true);
    const onTap = vi.fn();
    const ask = createInterceptor({ env: t.env, ctrl: t.ctrl, onTap });
    const under = must(ask(tp(100, 100)));
    under.onPointerUp(tp(100 + PAN_SLOP_PT - 0.01, 100));
    expect(onTap).toHaveBeenCalledTimes(1);
    const at = must(ask(tp(100, 100)));
    at.onPointerUp(tp(100 + PAN_SLOP_PT, 100));
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('runs tap handlers newest first and stops at the first that consumes the tap', async () => {
    const t = setup();
    const order: string[] = [];
    t.sel.registerTapHandler(() => {
      order.push('old');
      return true;
    });
    t.sel.registerTapHandler(() => {
      order.push('new');
      return false;
    });
    await t.run('selection.selectAt', undefined, { x: 5, y: 5 });
    expect(order).toEqual(['new', 'old']);
    t.sel.registerTapHandler(() => {
      order.push('newest');
      return true;
    });
    order.length = 0;
    await t.run('selection.selectAt', undefined, { x: 5, y: 5 });
    expect(order).toEqual(['newest']);
  });
});
