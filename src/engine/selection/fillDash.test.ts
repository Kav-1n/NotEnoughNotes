/**
 * C6 items 4, 5, 11 and 14 in the selection engine, on real page documents and the real `NotebookHistory` (the
 * harness of styleBits.test.ts): the Fill and Line style ops (`fillSelection`, `lineStyleSelection`) with Undo, Redo
 * and a refused write; the snapshot's `fill` and `lineStyle` members; a tap inside a filled shape (`hitAt`), the
 * lasso's unchanged spine rule; and the duplicates (Duplicate, the C8 Option-drag) keeping both bits. Recolour,
 * re-weight, bake, precise erase and paste keeping the bits are covered in styleBits.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  decodeStroke,
  encodeStroke,
  lineStyleOf,
  shapeSamples,
  SHAPE_KIND,
  TOOL,
  type ShapeFit,
  type StrokeData,
  type StrokeStyle,
  type ToolCode,
} from '@/ink';
import type { Point } from '@/lib/pure/geometry';
import { createNotebookHistory, type PageAccessor } from '@/model';
import { createFakeClock } from '@/test/data';
import { makeStroke } from '@/test/ink/fixtures';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createPageDocs } from '../layout/docs';
import type { HistoryMeta } from '../types';
import { duplicateSelection, resetClipboard } from './clipboard';
import { createSelection, type SelectionEnv } from './index';
import { commitDuplicateAtDelta, fillSelection, hitAt, lassoHits, lineStyleSelection } from './ops';
import { controllerFor, DEFAULT_LASSO_FILTERS } from './state';
import { selectionStrings } from './strings';

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('expected a value');
  return v;
}

const hex = (b: Uint8Array): string => [...b].map((v) => v.toString(16).padStart(2, '0')).join('');

/** A shape stroke sampled from `fit` as the shape tools write it. */
function shape(tool: ToolCode, st: Partial<StrokeStyle>, fit: ShapeFit): StrokeData {
  const raw = makeStroke({
    tool,
    style: { width: 3, ...st },
    x: [fit.params[0] ?? 0, fit.params[2] ?? 0],
    y: [fit.params[1] ?? 0, fit.params[3] ?? 0],
    pressure: [0.5, 0.5],
  });
  return must(shapeSamples(fit, raw));
}

/**
 * A ballpoint rectangle, a filled dashed fineliner triangle, a fountain ellipse (fills, never dashes), a ballpoint
 * line (dashes, never fills), a highlighter rectangle (neither) and ballpoint ink (dashes only).
 */
const SEEDS: readonly { readonly id: string; readonly stroke: StrokeData }[] = [
  {
    id: 'rect',
    stroke: shape(
      TOOL.ballpoint,
      {},
      { kind: SHAPE_KIND.rectangle, params: [150, 120, 80, 50, 0] },
    ),
  },
  {
    id: 'tri',
    stroke: shape(
      TOOL.fineliner,
      { filled: true, dashed: true },
      { kind: SHAPE_KIND.triangle, params: [260, 100, 340, 100, 300, 180] },
    ),
  },
  {
    id: 'ellipse',
    stroke: shape(TOOL.fountain, {}, { kind: SHAPE_KIND.ellipse, params: [140, 300, 45, 28, 0] }),
  },
  {
    id: 'line',
    stroke: shape(TOOL.ballpoint, {}, { kind: SHAPE_KIND.line, params: [60, 400, 260, 430] }),
  },
  {
    id: 'hl',
    stroke: shape(
      TOOL.highlighter,
      {},
      { kind: SHAPE_KIND.rectangle, params: [400, 500, 60, 40, 0] },
    ),
  },
  {
    id: 'ink',
    stroke: makeStroke({
      tool: TOOL.ballpoint,
      style: { width: 3 },
      x: [100, 130, 160, 190, 220],
      y: [560, 550, 570, 555, 565],
      pressure: [0.4, 0.5, 0.6, 0.5, 0.4],
    }),
  },
];

const ALL_IDS = SEEDS.map((s) => s.id);

interface Rig {
  readonly env: SelectionEnv;
  readonly ctrl: NonNullable<ReturnType<typeof controllerFor>>;
  readonly history: ReturnType<typeof createNotebookHistory<HistoryMeta>>;
  readonly page: PageAccessor;
  select(ids: readonly string[]): void;
  snapshot(): string;
  read(id: string): StrokeData;
  untouched(id: string): boolean;
  /** Refuses every write from now on (a read-only or closed page: `pages.edit` returns null). */
  refuse(): void;
  /** What a tap's outline hit test returns (`hit.strokesAt`) and the item hit (`hit.itemsAt`). */
  outlineHits: string[];
  itemHits: { id: string; kind: string }[];
}

async function rig(): Promise<Rig> {
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, createFakeClock());
  const history = createNotebookHistory<HistoryMeta>({ docs, origins: kit.model.origins });
  const pages = createPageDocs({
    docs,
    model: kit.model,
    history,
    onOpened: vi.fn(),
    onClosing: vi.fn(),
  });
  pages.setWanted(['p']);
  const page: PageAccessor = must(await pages.opened('p'));
  page.ensureMeta({ notebookId: 'nb1' }, 'seed');
  const seeded = new Map<string, string>();
  for (const s of SEEDS) {
    const bytes = encodeStroke(s.stroke);
    page.setStroke(s.id, bytes, 'seed');
    seeded.set(s.id, hex(bytes));
  }
  let refused = false;
  let ids = 0;
  const decoded = (id: string): StrokeData | null => {
    const b = page.stroke(id);
    const r = b === null ? null : decodeStroke(b);
    return r?.ok === true ? r.stroke : null;
  };
  const t = {
    outlineHits: [] as string[],
    itemHits: [] as { id: string; kind: string }[],
  };
  const env = {
    actions: { changed: vi.fn(), invoke: vi.fn() },
    pages: {
      page: () => page,
      subscribe: () => () => undefined,
      notebook: () => ({ registerAsset: vi.fn() }),
      edit: (_id: string, label: string, fn: (p: PageAccessor) => unknown) => {
        if (refused || history.busy) return null;
        const value = history.run(label, { pageId: 'p', camera: null, selection: null }, () =>
          fn(page),
        );
        return { value };
      },
      scrollToPage: () => undefined,
      hold: () => ({ ready: Promise.resolve(page), release: () => undefined }),
      itemEnv: () => ({ notebookId: 'nb1' }),
      bounds: () => ({ x: 0, y: 0, w: 612, h: 792 }),
      record: () => ({ size: { w: 612, h: 792 } }),
    },
    items: {
      get: (kind: string) =>
        kind === 'note' ? { bounds: () => ({ x: 280, y: 120, w: 20, h: 20 }) } : undefined,
    },
    hit: {
      // Topmost first, as the engine's index answers.
      strokesInRect: (): string[] => page.strokeIds().reverse(),
      strokesAt: (): string[] => t.outlineHits,
      itemsAt: () => t.itemHits,
      stroke: (_p: string, id: string) => decoded(id),
    },
    history,
    overlay: { request: vi.fn(), element: { ownerDocument: { defaultView: null } } },
    camera: {
      state: () => ({}),
      toClient: (_p: string, pt: Point) => pt,
      zoom: () => 1,
    },
    strings: {},
    ids: { newId: () => `n${String((ids += 1))}` },
    hlc: kit.hlc,
    clock: kit.clock,
    excludeFromTiles: () => () => undefined,
    renderSelection: () => Promise.reject(new Error('no canvas')),
    status: { readOnly: () => refused },
    setPointerInterceptor: () => () => undefined,
  } as unknown as SelectionEnv;
  const sel = createSelection(env).selection;
  const ctrl = must(controllerFor(sel));
  return Object.assign(t, {
    env,
    ctrl,
    history,
    page,
    select: (strokeIds: readonly string[]) => {
      sel.set({ empty: false, pageId: 'p', strokeIds, itemIds: [] });
    },
    snapshot: () =>
      page
        .strokeIds()
        .sort()
        .map((id) => `${id}:${hex(must(page.stroke(id)))}`)
        .join('|'),
    read: (id: string) => must(decoded(id)),
    untouched: (id: string) => hex(must(page.stroke(id))) === seeded.get(id),
    refuse: () => {
      refused = true;
    },
  });
}

const strings = selectionStrings({} as never);

describe('[SHP-4] the Fill op', () => {
  it('fills every selected fillable stroke in one Undo step and leaves the rest alone', async () => {
    const t = await rig();
    const before = t.snapshot();
    t.select(ALL_IDS);
    expect(fillSelection(t.env, t.ctrl, true, 'Fill')).toBe(true);
    expect(t.read('rect').style.filled).toBe(true);
    expect(t.read('ellipse').style.filled).toBe(true);
    // Already filled, and the strokes that cannot fill: the bytes are the seeded ones.
    for (const id of ['tri', 'line', 'hl', 'ink']) expect(t.untouched(id), id).toBe(true);
    expect(t.read('rect').style.dashed).toBe(false);
    expect(t.history.undo()).not.toBeNull();
    expect(t.snapshot()).toBe(before);
    expect(t.history.redo()).not.toBeNull();
    expect(t.read('rect').style.filled).toBe(true);
    expect(t.read('ellipse').style.filled).toBe(true);
  });

  it('removes the fill, and returns false with no Undo step when nothing changes', async () => {
    const t = await rig();
    t.select(['tri', 'rect']);
    expect(fillSelection(t.env, t.ctrl, false, 'Fill')).toBe(true);
    expect('filled' in t.read('tri').style).toBe(false);
    expect(t.read('tri').style.dashed).toBe(true);
    const after = t.snapshot();
    expect(fillSelection(t.env, t.ctrl, false, 'Fill')).toBe(false);
    expect(t.snapshot()).toBe(after);
    t.select(['line', 'hl', 'ink']);
    expect(fillSelection(t.env, t.ctrl, true, 'Fill')).toBe(false);
    expect(t.history.undo()).not.toBeNull();
    expect(t.read('tri').style.filled).toBe(true);
  });

  it('changes nothing on a page that refuses writes', async () => {
    const t = await rig();
    const before = t.snapshot();
    t.refuse();
    t.select(ALL_IDS);
    expect(fillSelection(t.env, t.ctrl, true, 'Fill')).toBe(false);
    expect(lineStyleSelection(t.env, t.ctrl, 'dotted', 'Line style')).toBe(false);
    expect(t.snapshot()).toBe(before);
  });
});

describe('[INK-11] the Line style op', () => {
  it('restyles only the ballpoint and fineliner strokes, dotted clearing dashed, in one Undo step', async () => {
    const t = await rig();
    const before = t.snapshot();
    t.select(ALL_IDS);
    expect(lineStyleSelection(t.env, t.ctrl, 'dotted', 'Line style')).toBe(true);
    for (const id of ['rect', 'tri', 'line', 'ink']) {
      const s = t.read(id);
      expect(lineStyleOf(s), id).toBe('dotted');
      expect(s.style.dashed, id).toBe(false);
      expect(s.style.dotted, id).toBe(true);
    }
    expect(t.read('tri').style.filled).toBe(true);
    expect(t.untouched('ellipse')).toBe(true);
    expect(t.untouched('hl')).toBe(true);
    expect(t.history.undo()).not.toBeNull();
    expect(t.snapshot()).toBe(before);
    expect(t.history.redo()).not.toBeNull();
    expect(lineStyleOf(t.read('ink'))).toBe('dotted');
  });

  it('solid clears both keys; a style already in place makes no Undo step', async () => {
    const t = await rig();
    t.select(['tri']);
    expect(lineStyleSelection(t.env, t.ctrl, 'solid', 'Line style')).toBe(true);
    const tri = t.read('tri');
    expect(tri.style.dashed).toBe(false);
    expect('dotted' in tri.style).toBe(false);
    expect(lineStyleSelection(t.env, t.ctrl, 'solid', 'Line style')).toBe(false);
    t.select(['ellipse', 'hl']);
    expect(lineStyleSelection(t.env, t.ctrl, 'dashed', 'Line style')).toBe(false);
  });
});

describe('the snapshot members', () => {
  it('fill counts the fillable strokes; lineStyle reads the dashable ones', async () => {
    const t = await rig();
    t.select(['tri']);
    expect(t.ctrl.api.get().fill).toBe('all');
    expect(t.ctrl.api.get().lineStyle).toBe('dashed');
    t.select(['rect', 'tri']);
    expect(t.ctrl.api.get().fill).toBe('some');
    expect(t.ctrl.api.get().lineStyle).toBe('mixed');
    t.select(['rect', 'ellipse']);
    expect(t.ctrl.api.get().fill).toBe('none');
    expect(t.ctrl.api.get().lineStyle).toBe('solid');
    // Nothing fillable, nothing dashable: both rows hide.
    t.select(['hl']);
    expect(t.ctrl.api.get().fill ?? null).toBeNull();
    expect(t.ctrl.api.get().lineStyle ?? null).toBeNull();
    t.select(['line', 'ink']);
    expect(t.ctrl.api.get().fill ?? null).toBeNull();
    expect(t.ctrl.api.get().lineStyle).toBe('solid');
  });

  it('follows an op through refresh', async () => {
    const t = await rig();
    t.select(['rect', 'ellipse']);
    expect(fillSelection(t.env, t.ctrl, true, 'Fill')).toBe(true);
    expect(t.ctrl.api.get().fill).toBe('all');
    t.select(['rect', 'line']);
    expect(lineStyleSelection(t.env, t.ctrl, 'dashed', 'Line style')).toBe(true);
    expect(t.ctrl.api.get().lineStyle).toBe('dashed');
  });
});

describe('[SHP-4] a tap inside a filled shape', () => {
  const insideTri: Point = { x: 300, y: 140 };
  const insideRect: Point = { x: 150, y: 120 };

  it('selects it once no item and no outline is hit; an unfilled shape is not selected', async () => {
    const t = await rig();
    expect(hitAt(t.env, 'p', insideTri)).toEqual({ itemId: null, strokeId: 'tri' });
    expect(hitAt(t.env, 'p', insideRect)).toEqual({ itemId: null, strokeId: null });
    expect(hitAt(t.env, 'p', { x: 20, y: 20 })).toEqual({ itemId: null, strokeId: null });
  });

  it('ink under the finger wins over the fill, and an item wins over both', async () => {
    const t = await rig();
    t.outlineHits = ['ink'];
    expect(hitAt(t.env, 'p', insideTri)).toEqual({ itemId: null, strokeId: 'ink' });
    t.itemHits = [{ id: 'i1', kind: 'note' }];
    expect(hitAt(t.env, 'p', insideTri)).toEqual({ itemId: 'i1', strokeId: null });
  });

  it('the topmost filled shape wins where two overlap', async () => {
    const t = await rig();
    const over = shape(
      TOOL.ballpoint,
      { filled: true },
      { kind: SHAPE_KIND.rectangle, params: [300, 140, 40, 40, 0] },
    );
    t.page.setStroke('over', encodeStroke(over), 'seed');
    expect(hitAt(t.env, 'p', insideTri).strokeId).toBe('over');
  });

  it('the lasso keeps the spine rule: a loop inside the fill selects nothing, one round it selects it', async () => {
    const t = await rig();
    const inner = [
      { x: 290, y: 130 },
      { x: 310, y: 130 },
      { x: 310, y: 150 },
      { x: 290, y: 150 },
    ];
    expect(lassoHits(t.env, 'p', inner, DEFAULT_LASSO_FILTERS).strokeIds).toEqual([]);
    const round = [
      { x: 240, y: 80 },
      { x: 360, y: 80 },
      { x: 360, y: 200 },
      { x: 240, y: 200 },
    ];
    expect(lassoHits(t.env, 'p', round, DEFAULT_LASSO_FILTERS).strokeIds).toEqual(['tri']);
  });
});

describe('[C6 item 14] duplicates keep fill and line style', () => {
  it('Duplicate copies both bits', async () => {
    resetClipboard();
    const t = await rig();
    t.select(['tri']);
    expect(await duplicateSelection(t.env, t.ctrl, strings, vi.fn())).toBe(true);
    const [copy] = t.ctrl.api.get().strokeIds;
    const s = t.read(must(copy));
    expect(copy).not.toBe('tri');
    expect(s.style.filled).toBe(true);
    expect(s.style.dashed).toBe(true);
    expect(t.untouched('tri')).toBe(true);
    resetClipboard();
  });

  it('the C8 Option-drag duplicate copies both bits, dotted included', async () => {
    resetClipboard();
    const t = await rig();
    t.select(['tri']);
    expect(lineStyleSelection(t.env, t.ctrl, 'dotted', 'Line style')).toBe(true);
    const res = must(await commitDuplicateAtDelta(t.env, t.ctrl, 40, 30));
    expect(res.strokeIds).toHaveLength(1);
    const s = t.read(must(res.strokeIds[0]));
    expect(s.style.filled).toBe(true);
    expect(lineStyleOf(s)).toBe('dotted');
    expect(s.samples.x[0]).toBeCloseTo((t.read('tri').samples.x[0] ?? 0) + 40, 3);
    resetClipboard();
  });
});
