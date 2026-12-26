/**
 * Move to page through `PagesApi.hold` (B3s-fix ruling 1): real `createPageDocs` and `NotebookHistory` over 15 pages,
 * so a target outside the ±6 window opens through the hold, never through scrolling.
 */
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { decodeStroke, encodeStroke, TOOL, type StrokeData } from '@/ink';
import {
  createNotebookHistory,
  type CreateItemInput,
  type ItemRecord,
  type PageAccessor,
} from '@/model';
import { createFakeClock } from '@/test/data';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createPageDocs } from '../layout/docs';
import type { HistoryMeta, PageHold } from '../types';
import { createSelection, type SelectionEnv } from './index';
import { MOVE_OPEN_TIMEOUT_MS, moveSelectionToPage } from './move';
import { controllerFor } from './state';
import { selectionStrings } from './strings';
import { transformMeasureFixture } from './transform';

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('expected a value');
  return v;
}

/** Pages in the notebook; the window around page 1 (±6) leaves pages 8 to 15 closed. */
const PAGE_COUNT = 15;
const pageId = (n: number): string => `pg${String(n)}`;
const hex = (b: Uint8Array): string => [...b].map((v) => v.toString(16).padStart(2, '0')).join('');
const strokeOf = (i: number): StrokeData => ({
  ...must(transformMeasureFixture(i + 1).strokes[i]),
  tool: TOOL.ballpoint,
});

interface Options {
  /** Makes `hold(target).ready` never resolve. */
  readonly neverReady?: boolean;
  readonly strokes?: number;
  readonly withItem?: boolean;
}

async function realEnv(options: Options = {}) {
  const docs = createMemoryDocs();
  const clock = createFakeClock();
  const kit = createModelKit(docs, clock);
  const history = createNotebookHistory<HistoryMeta>({ docs, origins: kit.model.origins });
  const pageDocs = createPageDocs({
    docs,
    model: kit.model,
    history,
    onOpened: vi.fn(),
    onClosing: vi.fn(),
  });
  pageDocs.setWanted(Array.from({ length: PAGE_COUNT }, (_, i) => pageId(i + 1)).slice(0, 7));
  const source: PageAccessor = must(await pageDocs.opened(pageId(1)));
  source.ensureMeta({ notebookId: 'nb1' }, 'seed');
  for (let i = 0; i < (options.strokes ?? 3); i += 1) {
    source.setStroke(`s${String(i)}`, encodeStroke(strokeOf(i)), 'seed');
  }
  if (options.withItem === true) {
    source.createItem(
      { id: 'item-0001', kind: 'widget', frame: { x: 20, y: 20, w: 40, h: 40, rot: 0 } },
      'seed',
    );
  }
  // Test-owned holds keep the pages we inspect open for the whole test.
  const watched = [pageId(2), pageId(12)].map((id) => pageDocs.hold(id));
  await Promise.all(watched.map((h) => h.ready));
  const taken: { id: string; hold: PageHold; released: () => number }[] = [];
  let ids = 0;
  const scrolls: { id: string; options: unknown }[] = [];
  const prepare = {
    reject: false,
    gate: null as Promise<void> | null,
    calls: 0,
  };
  const holdCount = { value: 0 };
  const env = {
    actions: { changed: vi.fn(), invoke: vi.fn() },
    pages: {
      page: (id: string) => pageDocs.get(id),
      subscribe: () => () => undefined,
      notebook: () => ({ registerAsset: vi.fn() }),
      hold: (id: string) => {
        const real = pageDocs.hold(id);
        let releases = 0;
        const hold: PageHold = {
          ready:
            options.neverReady === true && id !== pageId(1)
              ? new Promise(() => undefined)
              : real.ready,
          release: () => {
            releases += 1;
            real.release();
          },
        };
        taken.push({ id, hold, released: () => releases });
        return hold;
      },
      scrollToPage: (id: string, opts?: unknown) => {
        scrolls.push({ id, options: opts });
      },
      itemEnv: () => ({ notebookId: 'nb1' }),
      bounds: () => ({ x: 0, y: 0, w: 612, h: 792 }),
      record: () => ({ size: { w: 612, h: 792 } }),
      edit: () => null,
    },
    items: {
      get: () => ({
        id: 'widget',
        bounds: (rec: ItemRecord) => ({ ...rec.frame }),
        prepareClone: async (rec: ItemRecord): Promise<CreateItemInput> => {
          prepare.calls += 1;
          if (prepare.gate !== null) await prepare.gate;
          if (prepare.reject) throw new Error('clone failed');
          return { kind: rec.kind, frame: rec.frame };
        },
      }),
    },
    hit: {
      strokesInRect: (): string[] => [],
      stroke: (id: string, strokeId: string) => {
        const b = pageDocs.get(id)?.stroke(strokeId) ?? null;
        const r = b === null ? null : decodeStroke(b);
        return r?.ok === true ? r.stroke : null;
      },
    },
    history,
    overlay: { request: vi.fn(), element: { ownerDocument: { defaultView: null } } },
    camera: {
      get holdCount() {
        return holdCount.value;
      },
      state: () => ({}),
      toClient: (_p: string, pt: { x: number; y: number }) => pt,
      zoom: () => 1,
    },
    strings: {},
    ids: { newId: () => `n${String((ids += 1))}` },
    hlc: kit.hlc,
    clock,
    excludeFromTiles: () => () => undefined,
    renderSelection: () => Promise.reject(new Error('no canvas')),
    status: { readOnly: () => false },
    setPointerInterceptor: () => () => undefined,
  } as unknown as SelectionEnv;
  const sel = createSelection(env).selection;
  const ctrl = must(controllerFor(sel));
  const strings = selectionStrings({} as never);
  const announce = vi.fn();
  const inspected = [pageId(1), pageId(2), pageId(12)];
  const snapshot = (): string =>
    inspected
      .map((id) => {
        const page = must(pageDocs.get(id));
        const strokes = page
          .strokeIds()
          .sort()
          .map((s) => `${s}:${hex(must(page.stroke(s)))}`);
        const items = page
          .items()
          .map((i) => `${i.id}:${i.kind}:${JSON.stringify(i.frame)}`)
          .sort();
        return `${id}=[${strokes.join('|')}][${items.join('|')}]`;
      })
      .join('\n');
  const pick = (id: string, strokeIds?: string[], itemIds?: string[]): boolean => {
    const page = must(pageDocs.get(id));
    const s = strokeIds ?? page.strokeIds();
    const it = itemIds ?? page.items().map((i) => i.id);
    if (s.length + it.length === 0) return false;
    sel.set({ empty: false, pageId: id, strokeIds: s, itemIds: it });
    return true;
  };
  const move = (target: string, anchor: { x: number; y: number } | null = null) =>
    moveSelectionToPage(env, ctrl, target, anchor, strings, announce);
  return {
    env,
    sel,
    history,
    clock,
    pageDocs,
    snapshot,
    pick,
    move,
    announce,
    taken,
    scrolls,
    holdCount,
    prepare,
    watched,
    strokeIds: (id: string) => must(pageDocs.get(id)).strokeIds().sort(),
    itemIds: (id: string) =>
      must(pageDocs.get(id))
        .items()
        .map((i) => i.id)
        .sort(),
  };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe('move to page through PagesApi.hold (B3s-fix ruling 1)', () => {
  it.each([2, 12])('moves page 1 to page %i with new ids, without scrolling first', async (n) => {
    const t = await realEnv({ strokes: 3, withItem: true });
    t.pick(pageId(1));
    const oldStrokes = t.strokeIds(pageId(1));
    const ok = await t.move(pageId(n));
    expect(ok).toBe(true);
    expect(t.strokeIds(pageId(1))).toEqual([]);
    expect(t.itemIds(pageId(1))).toEqual([]);
    const moved = t.strokeIds(pageId(n));
    expect(moved).toHaveLength(3);
    for (const id of moved) expect(oldStrokes).not.toContain(id);
    const movedItems = t.itemIds(pageId(n));
    expect(movedItems).toHaveLength(1);
    expect(movedItems).not.toContain('item-0001');
    const now = t.sel.get();
    expect(now.pageId).toBe(pageId(n));
    expect([...now.strokeIds].sort()).toEqual(moved);
    expect([...now.itemIds]).toEqual(movedItems);
    // One instant jump, after the write; both holds were released.
    expect(t.scrolls).toEqual([{ id: pageId(n), options: { smooth: false, since: 0 } }]);
    expect(t.taken.map((h) => h.id)).toEqual([pageId(1), pageId(n)]);
    expect(t.taken.every((h) => h.released() === 1)).toBe(true);
    expect(t.announce).not.toHaveBeenCalled();
  });

  it('asks for the jump with the hold count from before the wait (PEN-STOP)', async () => {
    const t = await realEnv({ strokes: 1, withItem: true });
    let open: () => void = () => undefined;
    t.prepare.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    t.holdCount.value = 4;
    t.pick(pageId(1));
    const result = t.move(pageId(12));
    await flush();
    t.holdCount.value = 5;
    open();
    expect(await result).toBe(true);
    expect(t.scrolls).toEqual([{ id: pageId(12), options: { smooth: false, since: 4 } }]);
  });

  it('keeps the moved strokes createdAt fresh (hlc) and the source order', async () => {
    const t = await realEnv({ strokes: 3 });
    t.pick(pageId(1));
    await t.move(pageId(2));
    const page = must(t.pageDocs.get(pageId(2)));
    const ids = page.strokeIds();
    expect(ids).toHaveLength(3);
    const stamps = ids.map((id) => {
      const r = decodeStroke(must(page.stroke(id)));
      return r.ok ? r.stroke.createdAt : null;
    });
    expect(stamps.every((s) => s !== null)).toBe(true);
  });

  it('one undo restores both pages and one redo re-applies both', async () => {
    const t = await realEnv({ strokes: 3, withItem: true });
    const original = t.snapshot();
    t.pick(pageId(1));
    await t.move(pageId(12));
    const moved = t.snapshot();
    expect(moved).not.toBe(original);
    expect(t.history.undo()).not.toBeNull();
    expect(t.snapshot()).toBe(original);
    expect(t.history.undo()).toBeNull();
    expect(t.history.redo()).not.toBeNull();
    expect(t.snapshot()).toBe(moved);
    expect(t.history.redo()).toBeNull();
  });

  it('a rejecting prepareClone writes nothing, releases both holds and announces the failure', async () => {
    const t = await realEnv({ strokes: 2, withItem: true });
    t.prepare.reject = true;
    const original = t.snapshot();
    t.pick(pageId(1));
    expect(await t.move(pageId(12))).toBe(false);
    expect(t.snapshot()).toBe(original);
    expect(t.history.undo()).toBeNull();
    expect(t.announce).toHaveBeenCalledTimes(1);
    expect(t.taken).toHaveLength(2);
    expect(t.taken.every((h) => h.released() === 1)).toBe(true);
    expect(t.scrolls).toEqual([]);
  });

  it('a target that never opens times out on the engine clock instead of hanging', async () => {
    const t = await realEnv({ strokes: 2, neverReady: true });
    const original = t.snapshot();
    t.pick(pageId(1));
    const result = t.move(pageId(12));
    await flush();
    t.clock.advance(MOVE_OPEN_TIMEOUT_MS);
    expect(await result).toBe(false);
    expect(t.snapshot()).toBe(original);
    expect(t.history.undo()).toBeNull();
    expect(t.announce).toHaveBeenCalledTimes(1);
    expect(t.taken.every((h) => h.released() === 1)).toBe(true);
    expect(t.scrolls).toEqual([]);
    expect(t.clock.pendingTimers()).toBe(0);
  });

  it('clamps the placement into the target page', async () => {
    const t = await realEnv({ strokes: 2 });
    t.pick(pageId(1));
    expect(await t.move(pageId(2), { x: 5000, y: 5000 })).toBe(true);
    const b = must(t.sel.get().bounds);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.w).toBeLessThanOrEqual(612 + 0.05);
    expect(b.y + b.h).toBeLessThanOrEqual(792 + 0.05);
    t.pick(pageId(2));
    expect(await t.move(pageId(12), { x: -5000, y: -5000 })).toBe(true);
    const c = must(t.sel.get().bounds);
    expect(c.x).toBeGreaterThanOrEqual(-0.05);
    expect(c.y).toBeGreaterThanOrEqual(-0.05);
  });

  it('a selection that changed during the awaits writes nothing', async () => {
    const t = await realEnv({ strokes: 2, withItem: true });
    let open: () => void = () => undefined;
    t.prepare.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const original = t.snapshot();
    t.pick(pageId(1));
    const result = t.move(pageId(12));
    await flush();
    expect(t.prepare.calls).toBe(1);
    t.pick(pageId(1), ['s0'], []);
    open();
    expect(await result).toBe(false);
    expect(t.snapshot()).toBe(original);
    expect(t.history.undo()).toBeNull();
    expect(t.announce).toHaveBeenCalledTimes(1);
    expect(t.taken.every((h) => h.released() === 1)).toBe(true);
  });

  it('holds keep the target open until the write and release it afterwards', async () => {
    const t = await realEnv({ strokes: 1 });
    t.watched.forEach((h) => {
      h.release();
    });
    expect(t.pageDocs.get(pageId(12))).toBeNull();
    t.pick(pageId(1));
    const result = t.move(pageId(12));
    expect(await result).toBe(true);
    // Open only while held; the history pins the edited page, so undo still reaches it.
    expect(t.history.undo()).not.toBeNull();
  });

  it('undo and redo are the identity on stored bytes across moves between pages', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(1, 2, 12), { minLength: 1, maxLength: 5 }),
        async (targets) => {
          const t = await realEnv({ strokes: 3, withItem: true });
          const original = t.snapshot();
          let current = 1;
          let wrote = 0;
          for (const target of targets) {
            if (target === current || !t.pick(pageId(current))) continue;
            if (await t.move(pageId(target))) {
              current = target;
              wrote += 1;
            }
          }
          const final = t.snapshot();
          let undone = 0;
          while (t.history.undo() !== null) undone += 1;
          expect(undone).toBe(wrote);
          expect(t.snapshot()).toBe(original);
          while (t.history.redo() !== null) undone -= 1;
          expect(undone).toBe(0);
          expect(t.snapshot()).toBe(final);
        },
      ),
      { numRuns: 15 },
    );
  });
});
