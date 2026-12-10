/**
 * The lazy arrow kit at the engine's drawing sites (C6b T14m). With the dash kit in and the arrow kit not yet, a dashed
 * or dotted arrow draws its heads dashed and nothing throws; when the arrow kit lands after tiles drew, the path cache
 * drops those paths and the tile manager redraws the ink layer of each tile holding a dashed or dotted polyline exactly
 * once, now with whole heads. Every other stroke keeps its path and its tile. A failed import redraws nothing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SHAPE_KIND,
  TOOL,
  shapeSamples,
  traceOutline,
  withLineStyle,
  type LineStyle,
  type Outline,
  type PathSink,
  type ShapeFit,
  type StrokeData,
  type ToolCode,
} from '@/ink';
// Test data only: the arrow fits are built with the real arrow module, outside the gated module graph below.
import { withArrowheads } from '@/ink/shapes/arrow';
import type { Rect } from '@/lib/pure/geometry';
import type { Task } from '@/lib/scheduler';
import { makeStroke, style } from '@/test/ink/fixtures';
import type { IndexedStroke } from '../spatial/strokeIndex';
import type { PageRecord, TileView } from '../types';
import type { CachedPath, PathFactory } from './path2dCache';
import type { PoolCanvasElement } from './pool';
import type { TileRenderer, TileSource } from './tileRenderer';

class SinkRecorder implements PathSink {
  readonly ops: string[] = [];
  moveTo(x: number, y: number): void {
    this.ops.push(`M${x.toFixed(3)},${y.toFixed(3)}`);
  }
  lineTo(x: number, y: number): void {
    this.ops.push(`L${x.toFixed(3)},${y.toFixed(3)}`);
  }
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this.ops.push(`Q${cpx.toFixed(3)},${cpy.toFixed(3)},${x.toFixed(3)},${y.toFixed(3)}`);
  }
  closePath(): void {
    this.ops.push('Z');
  }
}

const makeSink: PathFactory = () => new SinkRecorder();

/** The commands `traceOutline` gives for `o`. */
function traced(o: Outline): string[] {
  const s = new SinkRecorder();
  traceOutline(o, s);
  return s.ops;
}

/** The commands recorded in a cached path (fails when the entry is missing). */
function opsOf(entry: CachedPath | null | undefined): string[] {
  expect(entry?.path).toBeInstanceOf(SinkRecorder);
  return entry?.path instanceof SinkRecorder ? entry.path.ops : [];
}

/** Three columns and two rows of 512 pt tiles at zoom 1 and dpr 1. */
const PAGE: PageRecord = {
  id: 'p1',
  order: 'a',
  size: { w: 1200, h: 600 },
  template: null,
  paper: 'white',
  bookmarked: false,
  createdAt: { ms: 1, counter: 0 },
};
const BBOX: Rect = { x: 0, y: 0, w: 1200, h: 600 };

/** A snapped stroke of `fit` (with both arrow heads when `heads`), drawn `ls` with `tool`. */
function snapped(
  fit: ShapeFit,
  ls: LineStyle,
  heads: boolean,
  tool: ToolCode = TOOL.ballpoint,
): StrokeData {
  const raw = makeStroke({
    tool,
    style: withLineStyle(style({ width: 2.5 }), ls),
    x: [0, 50, 100],
    y: [0, 40, 0],
    pressure: [0.5, 0.5, 0.5],
  });
  const shape = heads ? withArrowheads(fit, { start: true, end: true }, 2.5) : fit;
  const s = shapeSamples(shape, raw);
  if (s === null) throw new Error('invalid fit');
  return s;
}

const line = (x0: number, y0: number, x1: number, y1: number): ShapeFit => ({
  kind: SHAPE_KIND.line,
  params: [x0, y0, x1, y1],
});

/** Each stroke sits in one tile, named by the tile's top-left corner (page pt). */
const STROKES: readonly (readonly [string, StrokeData, string])[] = [
  ['dashed arrow', snapped(line(80, 200, 420, 200), 'dashed', true), '0,0'],
  ['dotted arrow', snapped(line(1050, 560, 1170, 560), 'dotted', true, TOOL.fineliner), '1024,512'],
  // Dashed, but no polyline: a line and a rectangle have no heads, so their tiles never redraw for the arrow kit.
  ['dashed line', snapped(line(600, 100, 900, 100), 'dashed', false), '512,0'],
  [
    'dashed rectangle',
    snapped({ kind: SHAPE_KIND.rectangle, params: [700, 560, 200, 40, 0] }, 'dashed', false),
    '512,512',
  ],
  // A solid arrow draws its heads in its outline either way.
  ['solid arrow', snapped(line(80, 560, 420, 560), 'solid', true), '0,512'],
];

/**
 * Fresh engine modules with the dash kit loaded and no arrow kit yet, whose arrow chunk import waits for `open()`,
 * then loads or, with `fails`, fails as an offline chunk request does.
 */
async function engineWithGatedArrowKit(fails: boolean) {
  vi.resetModules();
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  vi.doMock('@/ink/shapes/arrow', async (importOriginal) => {
    await gate;
    if (fails) throw new Error('offline');
    return importOriginal();
  });
  const [ink, cacheMod, tilesMod, poolMod, indexMod] = await Promise.all([
    import('@/ink'),
    import('./path2dCache'),
    import('./tiles'),
    import('./pool'),
    import('../spatial/strokeIndex'),
  ]);
  const dash = await ink.loadDashKit();
  if (dash === null) throw new Error('the dash kit did not load');
  return { ink, dash, cacheMod, tilesMod, poolMod, indexMod, open };
}

type Engine = Awaited<ReturnType<typeof engineWithGatedArrowKit>>;

/** One page of `STROKES` behind a path cache and a tile manager whose renderer records the tiles it draws. */
function harness(e: Engine) {
  const index = e.indexMod.createStrokeIndex();
  const cache = e.cacheMod.createPath2DCache(makeSink);
  const byId = new Map<string, IndexedStroke>();
  for (const [id, data, tile] of STROKES) {
    const s = index.put(id, data);
    expect(s, id).not.toBeNull();
    if (s === null) continue;
    byId.set(id, s);
    // Each stroke lies inside its one tile, so the redraw below names exactly the tiles that hold a polyline.
    const [tx, ty] = tile.split(',').map(Number);
    expect(s.bounds.x, id).toBeGreaterThan(tx ?? 0);
    expect(s.bounds.y, id).toBeGreaterThan(ty ?? 0);
    expect(s.bounds.x + s.bounds.w, id).toBeLessThan((tx ?? 0) + 512);
    expect(s.bounds.y + s.bounds.h, id).toBeLessThan((ty ?? 0) + 512);
  }
  const path = (s: IndexedStroke): CachedPath | null =>
    cache.get('p1', s.id, s.data, s.bounds, () => index.outline(s.id));
  const src: TileSource = {
    pageId: 'p1',
    page: PAGE,
    tone: 'light',
    background: null,
    strokes: (rect: Rect) => index.search(rect),
    path,
    canvasItems: () => [],
    itemEnv: null,
    isExcluded: () => false,
  };
  /** The tiles whose ink layer drew, by top-left corner, in drawing order. */
  const inkDrawn: string[] = [];
  const renderInk = vi.fn((_ctx: unknown, view: TileView, from: TileSource) => {
    inkDrawn.push(`${String(view.rect.x)},${String(view.rect.y)}`);
    for (const s of from.strokes(view.rect)) from.path(s);
  });
  const renderBase = vi.fn(() => 'done' as const);
  const renderer: TileRenderer = { renderBase, renderInk, appendInk: vi.fn(), destroy: vi.fn() };
  const tasks: Task[] = [];
  const pool = e.poolMod.createCanvasPool<PoolCanvasElement>({
    createCanvas: () => ({
      width: 0,
      height: 0,
      getContext: () => ({}) as CanvasRenderingContext2D,
    }),
  });
  const tiles = e.tilesMod.createTileManager<PoolCanvasElement>({
    pool,
    renderer,
    scheduler: {
      enqueue: (task: Task) => {
        tasks.push(task);
        return new Promise<void>(() => undefined);
      },
    },
    source: (id) => (id === 'p1' ? src : null),
    host: (id) => (id === 'p1' ? { place: () => undefined, remove: () => undefined } : null),
  });
  return {
    cache,
    tiles,
    renderBase,
    inkDrawn,
    /** The cached paths of stroke `id` (built on a miss). */
    entry(id: string): CachedPath | null {
      const s = byId.get(id);
      return s === undefined ? null : path(s);
    },
    show(): void {
      tiles.update({
        zoom: 1,
        dpr: 1,
        settled: true,
        pages: [{ pageId: 'p1', size: PAGE.size, visible: BBOX, margin: null }],
      });
    },
    /** Runs the scheduler's queued tile work to the end. */
    drain(): void {
      let guard = 0;
      while (tasks.length > 0 && guard++ < 1000) {
        const task = tasks[0];
        if (task === undefined) break;
        if (!task.run({ timeRemaining: () => 8 })) tasks.shift();
      }
    },
  };
}

afterEach(() => {
  vi.doUnmock('@/ink/shapes/arrow');
});

/** The data of stroke `id` in `STROKES`. */
function strokeOf(id: string): StrokeData {
  const data = STROKES.find(([sid]) => sid === id)?.[1];
  if (data === undefined) throw new Error(id);
  return data;
}

describe('when the arrow kit lands after tiles drew (C6b T14m)', () => {
  it('drops the dashed-head paths and redraws the ink layer of each tile holding a dashed or dotted arrow once', async () => {
    const e = await engineWithGatedArrowKit(false);
    expect(e.ink.arrowKit()).toBeNull();
    const h = harness(e);
    h.show();
    h.drain();
    // The page drew in full without the arrow kit: the arrows' heads dashed, as dashOutline cuts them.
    expect(h.inkDrawn).toHaveLength(6);
    for (const id of ['dashed arrow', 'dotted arrow']) {
      expect(opsOf(h.entry(id)), id).toEqual(traced(e.dash.dashOutline(strokeOf(id))));
    }
    const kept = new Map(
      ['dashed line', 'dashed rectangle', 'solid arrow'].map((id) => [id, h.entry(id)] as const),
    );
    expect(h.cache.size).toBe(5);
    h.inkDrawn.length = 0;
    h.renderBase.mockClear();

    e.open();
    const kit = await e.ink.loadArrowKit();
    expect(kit).not.toBeNull();
    // The two dashed-head paths are gone; the redraw is queued on the scheduler, not drawn in the callback.
    expect(h.cache.size).toBe(3);
    expect(h.inkDrawn).toEqual([]);
    h.drain();
    expect([...h.inkDrawn].sort()).toEqual(['0,0', '1024,512']);
    expect(h.renderBase).not.toHaveBeenCalled();
    // The redraw traced whole heads: fewer contours than the dashed heads had.
    for (const id of ['dashed arrow', 'dotted arrow']) {
      const data = strokeOf(id);
      const ops = opsOf(h.entry(id));
      expect(ops, id).toEqual(traced(e.dash.styledOutline(data)));
      const moves = (list: string[]): number => list.filter((op) => op.startsWith('M')).length;
      expect(moves(ops), id).toBeLessThan(moves(traced(e.dash.dashOutline(data))));
    }
    for (const [id, entry] of kept) expect(h.entry(id), id).toBe(entry);
    // Once: a later load or a new frame redraws nothing more.
    h.inkDrawn.length = 0;
    expect(await e.ink.loadArrowKit()).toBe(kit);
    h.drain();
    expect(h.inkDrawn).toEqual([]);
    h.tiles.destroy();
  });

  it('keeps every path and redraws nothing when the arrow chunk fails to load', async () => {
    const e = await engineWithGatedArrowKit(true);
    const h = harness(e);
    h.show();
    h.drain();
    const before = h.entry('dashed arrow');
    h.inkDrawn.length = 0;
    e.open();
    await expect(e.ink.loadArrowKit()).resolves.toBeNull();
    h.drain();
    expect(h.inkDrawn).toEqual([]);
    expect(e.ink.arrowKit()).toBeNull();
    expect(h.entry('dashed arrow')).toBe(before);
    expect(h.cache.size).toBe(5);
    h.tiles.destroy();
  });

  it('redraws nothing for a tile manager destroyed before the kit lands', async () => {
    const e = await engineWithGatedArrowKit(false);
    const h = harness(e);
    h.show();
    h.drain();
    h.inkDrawn.length = 0;
    h.tiles.destroy();
    e.open();
    expect(await e.ink.loadArrowKit()).not.toBeNull();
    h.drain();
    expect(h.inkDrawn).toEqual([]);
  });
});
