/**
 * C6 render wiring (items 3 and 6): the path cache keeps a filled shape's fill polygon and traces a dashed or dotted
 * stroke's dash outline; the base layer paints each fill after canvas items and before the highlighter composite, in
 * the resolved ink colour under `fillComposite`; the ink layer never paints a fill; a committed filled shape
 * redraws the base tiles it meets, as a highlighter does; and a B3x tape strip draws on the ink layer, over the fill
 * (C6 item 14).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  fillComposite,
  fillPolygon,
  loadDashKit,
  OUTLINE_FILL_RULE,
  outlineStroke,
  SHAPE_FILL_ALPHA,
  SHAPE_KIND,
  splitInkHex,
  TOOL,
  traceOutline,
  type Outline,
  type PathSink,
  type ShapeFit,
  type StrokeData,
  type StrokeStyle,
  type ToolCode,
} from '@/ink';
import { styledOutline } from '@/ink/dash';
import type { Rect } from '@/lib/pure/geometry';
import type { Task } from '@/lib/scheduler';
import type { ItemRecord } from '@/model';
import { makeStroke } from '@/test/ink/fixtures';
import {
  createRecordingContext,
  type RecordedCanvasEntry,
  type RecordingContext2D,
} from '@/test/recordingContext';
import { createStrokeIndex, type IndexedStroke } from '../spatial/strokeIndex';
import type { Ctx2D, ItemEnv, ItemKind, PageRecord, TileView } from '../types';
import { createHighlighterScratch } from './highlighterScratch';
import { createPath2DCache, inkColor, type CachedPath, type PathFactory } from './path2dCache';
import { createCanvasPool, type PoolCanvasElement } from './pool';
import {
  createTileRenderer,
  type CanvasItem,
  type TileRenderer,
  type TileSource,
} from './tileRenderer';
import { createTileManager } from './tiles';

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

/** The commands recorded in a cached path (fails when the path is missing). */
function opsOf(path: PathSink | undefined): string[] {
  expect(path).toBeInstanceOf(SinkRecorder);
  return path instanceof SinkRecorder ? path.ops : [];
}

const RECT: ShapeFit = { kind: SHAPE_KIND.rectangle, params: [60, 60, 100, 50, 0] };
const ELLIPSE: ShapeFit = { kind: SHAPE_KIND.ellipse, params: [70, 70, 40, 25, 0.3] };
const LINE: ShapeFit = { kind: SHAPE_KIND.line, params: [10, 10, 110, 10] };
const BBOX: Rect = { x: 0, y: 0, w: 120, h: 120 };

/** A snapped shape stroke (ballpoint unless `tool` says otherwise). */
function shape(
  fit: ShapeFit,
  extra: Partial<StrokeStyle> = {},
  tool: ToolCode = TOOL.ballpoint,
): StrokeData {
  return makeStroke({
    tool,
    style: extra,
    x: [10, 110, 110, 10, 10],
    y: [35, 35, 85, 85, 35],
    shape: fit,
  });
}

// The path cache traces dashes once the dash kit is in (C6 split): install it, as the editor does.
beforeAll(async () => {
  expect(await loadDashKit()).not.toBeNull();
});

describe('path cache (C6 items 3 and 6)', () => {
  it('keeps the closed fill polygon of a filled closed shape beside its unchanged outline path', () => {
    const cache = createPath2DCache(makeSink);
    for (const fit of [RECT, ELLIPSE]) {
      const data = shape(fit, { filled: true });
      const polygon = fillPolygon(data);
      expect(polygon).not.toBeNull();
      const entry = cache.get('p1', `s${String(fit.kind)}`, data, BBOX, () => outlineStroke(data));
      const expected = (polygon ?? []).map(
        (pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(3)},${pt.y.toFixed(3)}`,
      );
      expect(opsOf(entry?.fill)).toEqual([...expected, 'Z']);
      expect(opsOf(entry?.path)).toEqual(traced(outlineStroke(data)));
    }
  });

  it('has no fill key without the bit, for an open kind, for the highlighter or for a freehand stroke', () => {
    const cache = createPath2DCache(makeSink);
    const cases: Record<string, StrokeData> = {
      unfilled: shape(RECT),
      open: shape(LINE, { filled: true }),
      highlighter: shape(RECT, { filled: true, color: '#FFE45C80', width: 12 }, TOOL.highlighter),
      freehand: makeStroke({ style: { filled: true }, x: [10, 60, 110], y: [10, 60, 10] }),
    };
    for (const [id, data] of Object.entries(cases)) {
      const entry = cache.get('p1', id, data, BBOX, () => outlineStroke(data));
      expect(entry, id).not.toBeNull();
      expect(entry !== null && 'fill' in entry, id).toBe(false);
    }
  });

  it('traces the dash outline of a dashed or dotted ballpoint or fineliner stroke, and the solid one otherwise', () => {
    const cache = createPath2DCache(makeSink);
    const x = [0, 30, 60, 90, 120];
    const y = [0, 0, 0, 0, 0];
    for (const tool of [TOOL.ballpoint, TOOL.fineliner]) {
      const solid = makeStroke({ tool, x, y });
      const solidOps = opsOf(
        cache.get('p1', `solid${String(tool)}`, solid, BBOX, () => outlineStroke(solid))?.path,
      );
      expect(solidOps).toEqual(traced(outlineStroke(solid)));
      for (const extra of [{ dashed: true }, { dotted: true }] as const) {
        const data = makeStroke({ tool, style: extra, x, y });
        // The caller's outline stays the solid one (hit tests and bounds use it); only the drawn path is dashed.
        const outline = vi.fn(() => outlineStroke(data));
        const id = `${String(tool)}${Object.keys(extra).join()}`;
        const ops = opsOf(cache.get('p1', id, data, BBOX, outline)?.path);
        expect(outline).toHaveBeenCalledTimes(1);
        expect(ops, id).toEqual(traced(styledOutline(data)));
        expect(ops, id).not.toEqual(solidOps);
        expect(ops.filter((op) => op.startsWith('M')).length, id).toBeGreaterThan(1);
      }
    }
    // Tools C6 does not dash draw solid even with the bit set.
    for (const tool of [TOOL.fountain, TOOL.pencil]) {
      const data = makeStroke({ tool, style: { dashed: true }, x, y });
      const ops = opsOf(
        cache.get('p1', `undashed${String(tool)}`, data, BBOX, () => outlineStroke(data))?.path,
      );
      expect(ops).toEqual(traced(outlineStroke(data)));
    }
  });
});

const PAGE: PageRecord = {
  id: 'p1',
  order: 'a',
  size: { w: 600, h: 800 },
  template: null,
  paper: 'white',
  bookmarked: false,
  createdAt: { ms: 1, counter: 0 },
};

const TILE: TileView = {
  pageId: 'p1',
  rect: { x: 0, y: 0, w: 256, h: 256 },
  zoom: 1,
  dpr: 2,
  scale: 2,
  widthPx: 512,
  heightPx: 512,
};

function asCtx(rc: RecordingContext2D): Ctx2D {
  return rc as unknown as Ctx2D;
}

interface Scene {
  readonly src: TileSource;
  readonly excluded: Set<string>;
  /** The cached paths of stroke `id`. */
  entry(id: string): CachedPath | null;
}

/** Indexes `strokes` in order (bottom first) on one page with a recording path cache. */
function scene(
  strokes: readonly (readonly [string, StrokeData])[],
  opts: { tone?: 'light' | 'dark'; items?: CanvasItem[] } = {},
): Scene {
  const index = createStrokeIndex();
  const cache = createPath2DCache(makeSink);
  const excluded = new Set<string>();
  const byId = new Map<string, IndexedStroke>();
  for (const [id, data] of strokes) {
    const s = index.put(id, data);
    expect(s, id).not.toBeNull();
    if (s !== null) byId.set(id, s);
  }
  const path = (s: IndexedStroke): CachedPath | null =>
    cache.get('p1', s.id, s.data, s.bounds, () => index.outline(s.id));
  const src: TileSource = {
    pageId: 'p1',
    page: PAGE,
    tone: opts.tone ?? 'light',
    background: null,
    strokes: (rect: Rect) => index.search(rect),
    path,
    canvasItems: () => opts.items ?? [],
    itemEnv: opts.items === undefined ? null : ({} as ItemEnv),
    isExcluded: (id) => excluded.has(id),
  };
  return {
    src,
    excluded,
    entry: (id) => {
      const s = byId.get(id);
      return s === undefined ? null : path(s);
    },
  };
}

/** Each `fill` call that paints `path`, with the four log entries before it and the one after. */
function fillRuns(rc: RecordingContext2D, path: PathSink | undefined): RecordedCanvasEntry[][] {
  const runs: RecordedCanvasEntry[][] = [];
  rc.log.forEach((e, i) => {
    if (e.kind === 'call' && e.method === 'fill' && e.args[0] === path) {
      runs.push(rc.log.slice(i - 4, i + 2));
    }
  });
  return runs;
}

/** The log entries of one fill: its own state, the composite of the tone and the ink colour, then a restore. */
function expectedRun(path: PathSink | undefined, tone: 'light' | 'dark', ink: string) {
  const spec = fillComposite(tone, ink);
  return [
    { kind: 'call', method: 'save', args: [] },
    { kind: 'set', prop: 'globalCompositeOperation', value: spec.blend },
    { kind: 'set', prop: 'globalAlpha', value: spec.alpha },
    { kind: 'set', prop: 'fillStyle', value: splitInkHex(ink).rgb },
    { kind: 'call', method: 'fill', args: [path, OUTLINE_FILL_RULE] },
    { kind: 'call', method: 'restore', args: [] },
  ];
}

describe('base layer fill pass (C6 item 3)', () => {
  it.each(['light', 'dark'] as const)(
    'paints a filled shape once on %s paper in its resolved ink colour under fillComposite',
    (tone) => {
      const color = '#3366CCFF';
      const sc = scene(
        [
          ['rect', shape(RECT, { filled: true, color })],
          ['pen', makeStroke({ x: [10, 50, 90], y: [150, 180, 150] })],
        ],
        { tone },
      );
      const rc = createRecordingContext();
      createTileRenderer(null).renderBase(asCtx(rc), TILE, sc.src);
      const fill = sc.entry('rect')?.fill;
      expect(fill).toBeDefined();
      // Only the fill reaches the base layer: no outline is filled there.
      expect(rc.calls('fill').map((c) => c.args[0])).toEqual([fill]);
      const ink = inkColor(color, TOOL.ballpoint, tone);
      // Opaque ink: the highlighter's blend of the tone at SHAPE_FILL_ALPHA.
      expect(fillComposite(tone, ink)).toEqual({
        blend: tone === 'light' ? 'multiply' : 'screen',
        alpha: SHAPE_FILL_ALPHA,
      });
      expect(fillRuns(rc, fill)).toEqual([expectedRun(fill, tone, ink)]);
    },
  );

  it('stacks overlapping fills bottom first, scales each by its ink alpha and skips excluded or unfilled shapes', () => {
    const sc = scene([
      ['a', shape(RECT, { filled: true, color: '#3366CC80' })],
      ['b', shape(ELLIPSE, { filled: true, color: '#CC3366FF' })],
      ['c', shape(RECT, { color: '#33CC66FF' })],
    ]);
    const renderer = createTileRenderer(null);
    const rc = createRecordingContext();
    renderer.renderBase(asCtx(rc), TILE, sc.src);
    const a = sc.entry('a')?.fill;
    const b = sc.entry('b')?.fill;
    expect(sc.entry('c')?.fill).toBeUndefined();
    expect(rc.calls('fill').map((c) => c.args[0])).toEqual([a, b]);
    const inkA = inkColor('#3366CC80', TOOL.ballpoint, 'light');
    expect(fillRuns(rc, a)).toEqual([expectedRun(a, 'light', inkA)]);
    expect(fillComposite('light', inkA).alpha).toBeCloseTo((SHAPE_FILL_ALPHA * 0x80) / 0xff, 12);
    expect(fillRuns(rc, b)).toEqual([
      expectedRun(b, 'light', inkColor('#CC3366FF', TOOL.ballpoint, 'light')),
    ]);

    // B3s draws a selected stroke itself: its fill leaves the tile too.
    sc.excluded.add('a');
    const rc2 = createRecordingContext();
    renderer.renderBase(asCtx(rc2), TILE, sc.src);
    expect(rc2.calls('fill').map((c) => c.args[0])).toEqual([b]);
  });

  it('paints fills after canvas items and before the highlighter composite', () => {
    const kind: ItemKind = {
      kind: 'shape',
      layer: 'canvas',
      bounds: () => ({ x: 0, y: 0, w: 20, h: 20 }),
      hitTest: () => false,
      render: (ctx) => {
        ctx.fillRect(0, 0, 1, 1);
        return 'done';
      },
      transform: () => ({}),
      exportPart: () => Promise.reject(new Error('unused')),
    };
    const item = { id: 'i1' } as unknown as ItemRecord;
    const sc = scene(
      [
        ['rect', shape(RECT, { filled: true })],
        [
          'hl',
          makeStroke({
            tool: TOOL.highlighter,
            style: { color: '#FFE45C80', width: 12 },
            x: [10, 90],
            y: [60, 60],
          }),
        ],
      ],
      { items: [{ item, kind }] },
    );
    const scratchCtx = createRecordingContext();
    const canvas: PoolCanvasElement = {
      width: 0,
      height: 0,
      getContext: () => scratchCtx as unknown as CanvasRenderingContext2D,
    };
    const rc = createRecordingContext();
    createTileRenderer(createHighlighterScratch(() => canvas)).renderBase(asCtx(rc), TILE, sc.src);
    const order = rc
      .calls()
      .filter((c) => c.method === 'fillRect' || c.method === 'fill' || c.method === 'drawImage')
      .map((c) => c.method);
    expect(order).toEqual(['fillRect', 'fill', 'drawImage']);
    expect(rc.calls('fill')[0]?.args[0]).toBe(sc.entry('rect')?.fill);
  });

  it('leaves the fill off the ink layer, which fills only the outline path', () => {
    const sc = scene([['rect', shape(RECT, { filled: true })]]);
    const rc = createRecordingContext();
    createTileRenderer(null).renderInk(asCtx(rc), TILE, sc.src);
    const entry = sc.entry('rect');
    expect(entry?.fill).toBeDefined();
    expect(rc.calls('fill').map((c) => c.args[0])).toEqual([entry?.path]);
  });
});

describe('tile manager append (C6 item 3)', () => {
  it('redraws the base tile a committed filled shape meets and only appends the ink of an unfilled one', () => {
    const pool = createCanvasPool<PoolCanvasElement>({
      createCanvas: () => ({
        width: 0,
        height: 0,
        getContext: () => ({}) as CanvasRenderingContext2D,
      }),
    });
    const tasks: Task[] = [];
    const scheduler = {
      enqueue: (task: Task) => {
        tasks.push(task);
        return new Promise<void>(() => undefined);
      },
    };
    const index = createStrokeIndex();
    const mocks = {
      renderBase: vi.fn(() => 'done' as const),
      renderInk: vi.fn(),
      appendInk: vi.fn(),
      destroy: vi.fn(),
    };
    const renderer: TileRenderer = mocks;
    const src: TileSource = {
      pageId: 'p1',
      page: PAGE,
      tone: 'light',
      background: null,
      strokes: (rect) => index.search(rect),
      path: () => null,
      canvasItems: () => [],
      itemEnv: null,
      isExcluded: () => false,
    };
    const tiles = createTileManager<PoolCanvasElement>({
      pool,
      renderer,
      scheduler,
      source: (id) => (id === 'p1' ? src : null),
      host: (id) => (id === 'p1' ? { place: () => undefined, remove: () => undefined } : null),
    });
    tiles.update({
      zoom: 1,
      dpr: 1,
      settled: true,
      pages: [
        { pageId: 'p1', size: PAGE.size, visible: { x: 0, y: 0, w: 600, h: 800 }, margin: null },
      ],
    });
    let guard = 0;
    while (tasks.length > 0 && guard++ < 1000) {
      const task = tasks[0];
      if (task === undefined) break;
      if (!task.run({ timeRemaining: () => 8 })) tasks.shift();
    }
    mocks.renderBase.mockClear();

    const plain = index.put('plain', shape(RECT));
    expect(plain).not.toBeNull();
    if (plain === null) return;
    tiles.append('p1', [plain]);
    expect(mocks.appendInk).toHaveBeenCalledTimes(1);
    expect(mocks.renderBase).not.toHaveBeenCalled();

    const filled = index.put('filled', shape(RECT, { filled: true }));
    expect(filled).not.toBeNull();
    if (filled === null) return;
    tiles.append('p1', [filled]);
    // The outline still appends to the ink layer; the fill redraws the one base tile it meets (512 pt at dpr 1).
    expect(mocks.appendInk).toHaveBeenCalledTimes(2);
    expect(mocks.renderBase).toHaveBeenCalledTimes(1);
    tiles.destroy();
  });
});

describe('[C6 item 14, B3x] tape over a filled shape', () => {
  it('draws a covered strip on the ink layer, above the base layer that holds the fill', () => {
    const tape = makeStroke({
      tool: TOOL.tape,
      style: { color: '#7151B8FF', width: 24 },
      x: [20, 140],
      y: [60, 60],
    });
    // Ids order the two strokes (same creation time): the strip is newer, so it draws on top.
    const sc = scene([
      ['a-rect', shape(RECT, { filled: true, dashed: true })],
      ['b-tape', tape],
    ]);
    const renderer = createTileRenderer(null);
    const base = createRecordingContext();
    renderer.renderBase(asCtx(base), TILE, sc.src);
    const ink = createRecordingContext();
    renderer.renderInk(asCtx(ink), TILE, sc.src);
    const rect = sc.entry('a-rect');
    const strip = sc.entry('b-tape');
    expect(rect?.fill).toBeDefined();
    expect(strip?.fill).toBeUndefined();
    // The base layer paints only the fill; the dashed outline and then the strip are ink, which composites above it.
    expect(base.calls('fill').map((c) => c.args[0])).toEqual([rect?.fill]);
    expect(ink.calls('fill').map((c) => c.args[0])).toEqual([rect?.path, strip?.path]);
  });
});
