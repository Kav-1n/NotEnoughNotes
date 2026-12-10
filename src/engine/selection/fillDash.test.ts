/**
 * C6 items 4, 5, 11 and 14 in the selection engine, on real page documents and the real `NotebookHistory` (the
 * harness of styleBits.test.ts): the Fill and Line style ops (`fillSelection`, `lineStyleSelection`) with Undo, Redo
 * and a refused write; the snapshot's `fill` and `lineStyle` members; a tap inside a filled shape (`hitAt`), the
 * lasso's unchanged spine rule; the duplicates (Duplicate, the C8 Option-drag) keeping both bits; and the item 14
 * consumers that needed no code change: recolour (the fill follows the ink colour), re-weight (dashes and dots follow
 * the width), a vertex drag (`shapeNodes`, `moveNode`), the B3x `tapeShield`, the B10 input (tool and fit) and the
 * Yjs V2 page state that B11v versions and `.nen` store. Bake, precise erase and paste keeping the bits are covered
 * in styleBits.test.ts, erasing in src/engine/tools/fillDash.test.ts (the real eraser), the tape layer order in
 * src/engine/render/fillDash.test.ts and `isWritingStroke` in src/features/recognition/fillDash.test.ts (engine tests
 * cannot import '@/features').
 */
import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  decodeStroke,
  encodeStroke,
  fillComposite,
  fillPolygon,
  lineStyleOf,
  loadDashKit,
  outlineStroke,
  shapeSamples,
  SHAPE_KIND,
  splitInkHex,
  TOOL,
  traceOutline,
  withLineStyle,
  type Outline,
  type ShapeFit,
  type StrokeData,
  type StrokeStyle,
  type ToolCode,
} from '@/ink';
import type { Point } from '@/lib/pure/geometry';
import {
  createNotebookHistory,
  pageDocId,
  pageOf,
  type ModelContext,
  type PageAccessor,
} from '@/model';
import { createFakeClock } from '@/test/data';
import { makeStroke } from '@/test/ink/fixtures';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createPageDocs } from '../layout/docs';
import { inkColor } from '../render/path2dCache';
import { tapeShield } from '../tape/shield';
import type { HistoryMeta, ToolPointer } from '../types';
import { duplicateSelection, resetClipboard } from './clipboard';
import { createSelection, type SelectionEnv } from './index';
import {
  commitDuplicateAtDelta,
  fillSelection,
  hitAt,
  lassoHits,
  lineStyleSelection,
  recolorSelection,
  reweightSelection,
} from './ops';
import { shapeNodes, startShapeClaim } from './shapeEdit';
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
  /** The page's Yjs document and the model context it was opened with. */
  readonly doc: Y.Doc;
  readonly model: ModelContext;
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
    doc: must(docs.docs.get(pageDocId('p'))),
    model: kit.model,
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

/** The contours an outline traces: one `moveTo` each. */
function moves(outline: Outline): number {
  let n = 0;
  traceOutline(outline, {
    moveTo: () => {
      n += 1;
    },
    lineTo: () => undefined,
    quadraticCurveTo: () => undefined,
    closePath: () => undefined,
  });
  return n;
}

/** A pen pointer on page `p` (the rig's camera maps page points to client points one to one). */
function pointer(at: Point): ToolPointer {
  return {
    pointerId: 1,
    pointerType: 'pen',
    pageId: 'p',
    at,
    client: at,
    samples: [],
    predicted: [],
    t: 0,
    buttons: 1,
    twistSeen: false,
    shiftKey: false,
    altKey: false,
  };
}

/** The colour and alpha the base layer paints a fill in (tileRenderer: `inkColor`, `splitInkHex`, `fillComposite`). */
function fillPaint(s: StrokeData, tone: 'light' | 'dark'): { rgb: string; alpha: number } {
  const color = inkColor(s.style.color, s.tool, tone);
  return { rgb: splitInkHex(color).rgb, alpha: fillComposite(tone, color).alpha };
}

describe('[C6 item 14] consumers with no code change keep fill and line style', () => {
  it('recolour: the fill follows the new ink colour on both tones; its polygon, alpha and dashes stay', async () => {
    const t = await rig();
    const before = t.read('tri');
    t.select(['tri']);
    expect(recolorSelection(t.env, t.ctrl, '#E5484D', 'Recolour')).toBe(true);
    const after = t.read('tri');
    expect(after.style.color).toBe(`#E5484D${before.style.color.slice(7)}`);
    expect(after.style.filled).toBe(true);
    expect(lineStyleOf(after)).toBe('dashed');
    expect(fillPolygon(after)).toEqual(fillPolygon(before));
    expect(fillPaint(after, 'light').rgb).toBe('#E5484D');
    for (const tone of ['light', 'dark'] as const) {
      expect(fillPaint(after, tone).rgb, tone).not.toBe(fillPaint(before, tone).rgb);
      expect(fillPaint(after, tone).alpha, tone).toBe(fillPaint(before, tone).alpha);
    }
  });

  it('re-weight: dashes and dots follow the new width, about half as many at twice the width; the fill stays', async () => {
    const kit = must(await loadDashKit());
    const t = await rig();
    t.select(['line']);
    expect(lineStyleSelection(t.env, t.ctrl, 'dotted', 'Line style')).toBe(true);
    const thin = { tri: t.read('tri'), line: t.read('line') };
    t.select(['tri', 'line']);
    expect(reweightSelection(t.env, t.ctrl, 6, 'Weight')).toBe(true);
    const wide = { tri: t.read('tri'), line: t.read('line') };
    expect(wide.tri.style.width).toBe(6);
    expect(wide.line.style.width).toBe(6);
    expect(wide.tri.style.filled).toBe(true);
    expect(lineStyleOf(wide.tri)).toBe('dashed');
    expect(lineStyleOf(wide.line)).toBe('dotted');
    expect(fillPolygon(wide.tri)).toEqual(fillPolygon(thin.tri));
    for (const id of ['tri', 'line'] as const) {
      const before = moves(kit.styledOutline(thin[id]));
      const after = moves(kit.styledOutline(wide[id]));
      // Still a pattern, never the solid outline, and the period grows with the width.
      expect(after, id).toBeGreaterThan(moves(outlineStroke(wide[id])) + 1);
      expect(after, id).toBeLessThan(before);
      expect(after / before, id).toBeGreaterThan(0.4);
      expect(after / before, id).toBeLessThan(0.7);
    }
  });

  it('vertex handles: dragging a node of the filled dashed triangle keeps both bits and moves the fill with it', async () => {
    const kit = must(await loadDashKit());
    const t = await rig();
    t.select(['tri']);
    const fit = must(t.ctrl.api.get().shape);
    const to = { x: 300, y: 220 };
    const claim = startShapeClaim(
      t.env,
      t.ctrl,
      2,
      pointer(must(shapeNodes(fit)[2])),
      { label: 'Edit shape', failed: 'Shape edit failed', prompt: 'Tap where the point goes' },
      vi.fn(),
    );
    claim.onPointerMove(pointer(to));
    claim.onPointerUp(pointer(to));
    const after = t.read('tri');
    const moved = must(after.shape);
    expect(moved.params).toEqual([260, 100, 340, 100, 300, 220]);
    expect(after.style.filled).toBe(true);
    expect(lineStyleOf(after)).toBe('dashed');
    expect(must(fillPolygon(after)).slice(0, -1)).toEqual(shapeNodes(moved));
    expect(moves(kit.styledOutline(after))).toBeGreaterThan(moves(outlineStroke(after)) + 1);
    for (const id of ['rect', 'ellipse', 'line', 'hl', 'ink'])
      expect(t.untouched(id), id).toBe(true);
  });

  it('B3x tapeShield: a covered strip shields a filled, dashed or dotted shape exactly as it shields the plain one', () => {
    const fit: ShapeFit = { kind: SHAPE_KIND.rectangle, params: [300, 300, 120, 80, 0] };
    const plain: StrokeData = {
      ...shape(TOOL.fineliner, {}, fit),
      createdAt: { ms: 1000, counter: 0 },
    };
    const strip = (x0: number, x1: number): StrokeData => ({
      ...makeStroke({
        tool: TOOL.tape,
        style: { color: '#7151B8FF', width: 24 },
        x: [x0, x1],
        y: [300, 300],
      }),
      createdAt: { ms: 2000, counter: 0 },
    });
    // Across the left side (x 240), and within the fill 28 pt clear of every side.
    const across = strip(200, 280);
    const within = strip(280, 320);
    const filled: StrokeStyle = { ...plain.style, filled: true };
    const looks: readonly (readonly [string, StrokeData])[] = [
      ['plain', plain],
      ['filled', { ...plain, style: filled }],
      ['filled dashed', { ...plain, style: withLineStyle(filled, 'dashed') }],
      ['filled dotted', { ...plain, style: withLineStyle(filled, 'dotted') }],
    ];
    const shield = (box: StrokeData, tape: StrokeData, at: Point, mode: 'stroke' | 'precise') =>
      tapeShield(
        [
          { id: 'box', stroke: box },
          { id: 'tape', stroke: tape },
        ],
        ['box'],
        [at],
        12,
        mode,
      );
    for (const [name, box] of looks) {
      expect(shield(box, across, { x: 240, y: 300 }, 'stroke'), name).toEqual([]);
      expect(shield(box, across, { x: 240, y: 300 }, 'precise'), name).toEqual([]);
      expect(shield(box, across, { x: 360, y: 300 }, 'precise'), name).toEqual(['box']);
      // The shield reads the stroke's spine, never its fill: a strip inside the fill shields nothing.
      expect(shield(box, within, { x: 240, y: 300 }, 'stroke'), name).toEqual(['box']);
    }
  });

  it('B10 input: the Line style op leaves freehand ink on its pen without a fit; a filled shape keeps its fit', async () => {
    const t = await rig();
    t.select(['ink', 'tri']);
    expect(lineStyleSelection(t.env, t.ctrl, 'dotted', 'Line style')).toBe(true);
    const ink = t.read('ink');
    expect(lineStyleOf(ink)).toBe('dotted');
    expect(ink.tool).toBe(TOOL.ballpoint);
    expect(ink.shape).toBeUndefined();
    const tri = t.read('tri');
    expect(tri.style.filled).toBe(true);
    expect(tri.tool).toBe(TOOL.fineliner);
    expect(tri.shape?.kind).toBe(SHAPE_KIND.triangle);
  });

  it('B11v versions and .nen: the Yjs V2 page state they store carries every stroke and both bits byte for byte', async () => {
    const t = await rig();
    t.select(['line', 'ink']);
    expect(lineStyleSelection(t.env, t.ctrl, 'dotted', 'Line style')).toBe(true);
    // A version row and a .nen `docs/<id>.ybin` hold `encodeStateAsUpdateV2`; restoring applies it to a fresh doc.
    const restored = new Y.Doc({ guid: pageDocId('p') });
    Y.applyUpdateV2(restored, Y.encodeStateAsUpdateV2(t.doc));
    const copy = pageOf(restored, t.model);
    const ids = t.page.strokeIds().sort();
    expect(copy.strokeIds().sort()).toEqual(ids);
    for (const id of ids) expect(hex(must(copy.stroke(id))), id).toBe(hex(must(t.page.stroke(id))));
    const read = (id: string): StrokeData => {
      const r = decodeStroke(must(copy.stroke(id)));
      if (!r.ok) throw new Error(`${id} did not decode`);
      return r.stroke;
    };
    expect(read('tri').style.filled).toBe(true);
    expect(lineStyleOf(read('tri'))).toBe('dashed');
    expect(lineStyleOf(read('line'))).toBe('dotted');
    expect(lineStyleOf(read('ink'))).toBe('dotted');
    expect(lineStyleOf(read('rect'))).toBe('solid');
  });
});
