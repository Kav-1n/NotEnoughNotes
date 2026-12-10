/**
 * The lazy dash chunk at the engine's drawing sites (C6 split; ruling 7's editor cap). Before the kit loads, a dashed
 * or dotted stroke draws its solid outline and nothing throws (path cache, live builder, tiles); when the kit lands
 * after tiles drew, the path cache drops those solid paths and the tile manager redraws the ink layer of each tile
 * holding such a stroke exactly once; a failed import leaves every stroke solid and redraws nothing, and the next
 * engine's path cache tries the import again.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  outlineStroke,
  TOOL,
  traceOutline,
  type Outline,
  type PathSink,
  type StrokeData,
} from '@/ink';
import type { Rect } from '@/lib/pure/geometry';
import type { Task } from '@/lib/scheduler';
import { HLC, makeStroke, reading, style } from '@/test/ink/fixtures';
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

/** Each stroke sits in one tile, named by the tile's top-left corner (page pt). */
const STROKES: readonly (readonly [string, StrokeData, string])[] = [
  [
    'dashed',
    makeStroke({ style: { dashed: true }, x: [20, 60, 100, 140], y: [40, 40, 40, 40] }),
    '0,0',
  ],
  [
    'dotted',
    makeStroke({
      tool: TOOL.fineliner,
      style: { dotted: true },
      x: [1040, 1080, 1120],
      y: [560, 560, 560],
    }),
    '1024,512',
  ],
  ['solid', makeStroke({ x: [600, 700, 800], y: [100, 100, 100] }), '512,0'],
  // A tool C6 does not dash draws solid with the bit set, so its tile never redraws for the kit.
  [
    'fountain',
    makeStroke({
      tool: TOOL.fountain,
      style: { dashed: true },
      x: [100, 200, 300],
      y: [550, 550, 550],
    }),
    '0,512',
  ],
];

const READINGS = Array.from({ length: 12 }, (_, i) =>
  reading(10 + i * 8, 20 + 3 * Math.sin(i), i * 8),
);

/**
 * Fresh engine modules (no kit loaded yet) whose dash chunk import waits for `open()`, then loads or, with `fails`,
 * fails as an offline chunk request does.
 */
async function engineWithGatedKit(fails: boolean) {
  vi.resetModules();
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  vi.doMock('@/ink/dash', async (importOriginal) => {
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
  return { ink, cacheMod, tilesMod, poolMod, indexMod, open };
}

type Engine = Awaited<ReturnType<typeof engineWithGatedKit>>;

/** One page of `STROKES` behind a path cache and a tile manager whose renderer records the tiles it draws. */
function harness(e: Engine) {
  const index = e.indexMod.createStrokeIndex();
  const cache = e.cacheMod.createPath2DCache(makeSink);
  const byId = new Map<string, IndexedStroke>();
  for (const [id, data] of STROKES) {
    const s = index.put(id, data);
    expect(s, id).not.toBeNull();
    if (s !== null) byId.set(id, s);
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
  vi.doUnmock('@/ink/dash');
});

describe('before the dash kit loads (C6 split)', () => {
  it('the path cache and the live builder draw dashed and dotted strokes solid without throwing', async () => {
    const e = await engineWithGatedKit(false);
    expect(e.ink.dashKit()).toBeNull();
    const cache = e.cacheMod.createPath2DCache(makeSink);
    for (const [id, data] of STROKES) {
      expect(opsOf(cache.get('p1', id, data, BBOX, () => outlineStroke(data))), id).toEqual(
        traced(outlineStroke(data)),
      );
    }
    // The live builder streams and commits the solid outline; the stroke keeps its line style.
    const draw = (): ReturnType<ReturnType<typeof e.ink.createOutlineBuilder>['finish']> => {
      const b = e.ink.createOutlineBuilder({
        tool: TOOL.ballpoint,
        style: style({ dashed: true }),
        pointerType: 'pen',
        twistSeen: false,
      });
      b.push(READINGS.slice(0, 6));
      b.peek(READINGS.slice(6, 8));
      b.push(READINGS.slice(6));
      return b.finish({ createdAt: HLC });
    };
    const early = draw();
    expect(e.ink.lineStyleOf(early.stroke)).toBe('dashed');
    expect(early.outline.points).toEqual(outlineStroke(early.stroke).points);
    // The solid fallback is render-only: the model and the saved bytes keep the line style bits (dashed and dotted).
    for (const ls of ['dashed', 'dotted'] as const) {
      const b = e.ink.createOutlineBuilder({
        tool: TOOL.fineliner,
        style: e.ink.withLineStyle(style({ width: 2 }), ls),
        pointerType: 'pen',
        twistSeen: false,
      });
      b.push(READINGS);
      const { stroke } = b.finish({ createdAt: HLC });
      expect(e.ink.dashKit()).toBeNull();
      expect(stroke.style.dashed === true).toBe(ls === 'dashed');
      expect(stroke.style.dotted === true).toBe(ls === 'dotted');
      const back = e.ink.decodeStroke(e.ink.encodeStroke(stroke));
      expect(back.ok).toBe(true);
      if (back.ok) {
        expect(back.stroke.style.dashed).toBe(stroke.style.dashed);
        expect(back.stroke.style.dotted).toBe(stroke.style.dotted);
        expect(e.ink.lineStyleOf(back.stroke)).toBe(ls);
      }
    }

    e.open();
    const kit = await e.ink.loadDashKit();
    expect(kit).not.toBeNull();
    if (kit === null) return;
    // A stroke started after the load streams and commits its dashes.
    const late = draw();
    expect(late.outline.points).toEqual(kit.styledOutline(late.stroke).points);
    expect(late.outline.points).not.toEqual(outlineStroke(late.stroke).points);
  });
});

describe('when the dash kit lands after tiles drew (C6 split)', () => {
  it('drops the solid paths and redraws the ink layer of each tile holding a dashed or dotted stroke once', async () => {
    const e = await engineWithGatedKit(false);
    const h = harness(e);
    h.show();
    h.drain();
    // The page drew in full without the kit: six tiles, dashed and dotted strokes solid.
    expect(h.inkDrawn).toHaveLength(6);
    for (const [id, data] of STROKES)
      expect(opsOf(h.entry(id)), id).toEqual(traced(outlineStroke(data)));
    const solid = h.entry('solid');
    const fountain = h.entry('fountain');
    expect(h.cache.size).toBe(4);
    h.inkDrawn.length = 0;
    h.renderBase.mockClear();

    e.open();
    const kit = await e.ink.loadDashKit();
    expect(kit).not.toBeNull();
    if (kit === null) return;
    // The two solid fallbacks are gone; the redraw is queued on the scheduler, not drawn in the callback.
    expect(h.cache.size).toBe(2);
    expect(h.inkDrawn).toEqual([]);
    h.drain();
    expect([...h.inkDrawn].sort()).toEqual(['0,0', '1024,512']);
    expect(h.renderBase).not.toHaveBeenCalled();
    // The redraw traced the dash outlines; the other strokes kept their paths.
    for (const id of ['dashed', 'dotted']) {
      const data = STROKES.find(([sid]) => sid === id)?.[1];
      expect(data, id).toBeDefined();
      if (data === undefined) continue;
      const ops = opsOf(h.entry(id));
      expect(ops, id).toEqual(traced(kit.styledOutline(data)));
      expect(ops.filter((op) => op.startsWith('M')).length, id).toBeGreaterThan(1);
    }
    expect(h.entry('solid')).toBe(solid);
    expect(h.entry('fountain')).toBe(fountain);
    // Once: a later load or a new frame redraws nothing more.
    h.inkDrawn.length = 0;
    expect(await e.ink.loadDashKit()).toBe(kit);
    h.drain();
    expect(h.inkDrawn).toEqual([]);
    h.tiles.destroy();
  });

  it('redraws nothing for a tile manager destroyed before the kit lands', async () => {
    const e = await engineWithGatedKit(false);
    const h = harness(e);
    h.show();
    h.drain();
    h.inkDrawn.length = 0;
    h.tiles.destroy();
    e.open();
    expect(await e.ink.loadDashKit()).not.toBeNull();
    h.drain();
    expect(h.inkDrawn).toEqual([]);
  });
});

describe('when the dash chunk fails to load (C6 split)', () => {
  it('keeps every stroke solid and redraws nothing; the next engine retries the import and draws dashes', async () => {
    const e = await engineWithGatedKit(true);
    const h = harness(e);
    h.show();
    h.drain();
    expect(h.inkDrawn).toHaveLength(6);
    const before = h.entry('dashed');
    h.inkDrawn.length = 0;

    e.open();
    await expect(e.ink.loadDashKit()).resolves.toBeNull();
    h.drain();
    expect(h.inkDrawn).toEqual([]);
    expect(e.ink.dashKit()).toBeNull();
    expect(h.entry('dashed')).toBe(before);
    expect(h.cache.size).toBe(4);

    // The chunk is reachable again: the next editor open's path cache starts a new import.
    vi.doUnmock('@/ink/dash');
    const next = e.cacheMod.createPath2DCache(makeSink);
    const kit = await e.ink.loadDashKit();
    expect(kit).not.toBeNull();
    if (kit === null) return;
    const data = STROKES[0]?.[1];
    expect(data).toBeDefined();
    if (data === undefined) return;
    expect(opsOf(next.get('p1', 'dashed', data, BBOX, () => outlineStroke(data)))).toEqual(
      traced(kit.styledOutline(data)),
    );
    h.tiles.destroy();
  });
});
