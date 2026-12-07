import { describe, expect, it } from 'vitest';
import {
  createOutlineBuilder,
  OUTLINE_FILL_RULE,
  outlineStroke,
  TOOL,
  traceOutline,
  type PathSink,
} from '@/ink';
import { reading, style } from '@/test/ink/fixtures';
import { createRecordingContext, type RecordingContext2D } from '@/test/recordingContext';
import { createStrokeIndex } from '../spatial/strokeIndex';
import type { Ctx2D, PageRecord, TileView } from '../types';
import { createPath2DCache, type PathFactory } from '../render/path2dCache';
import { createTileRenderer, type TileSource } from '../render/tileRenderer';
import { createWetLayer, type WetPlacement } from './wetLayer';

type PathOp = readonly [string, ...number[]];

/** A path factory that records every path's commands. */
function recordingPaths(): { factory: PathFactory; paths: PathOp[][] } {
  const paths: PathOp[][] = [];
  const factory: PathFactory = (): PathSink => {
    const ops: PathOp[] = [];
    paths.push(ops);
    return {
      moveTo: (x, y) => ops.push(['moveTo', x, y]),
      lineTo: (x, y) => ops.push(['lineTo', x, y]),
      quadraticCurveTo: (a, b, c, d) => ops.push(['quadraticCurveTo', a, b, c, d]),
      closePath: () => ops.push(['closePath']),
    };
  };
  return { factory, paths };
}

function asCtx(rc: RecordingContext2D): Ctx2D {
  return rc as unknown as Ctx2D;
}

const PAGE: PageRecord = {
  id: 'p1',
  order: 'a',
  size: { w: 600, h: 800 },
  template: null,
  paper: 'white',
  bookmarked: false,
  createdAt: { ms: 1, counter: 0 },
};

const PLACE: WetPlacement = { scale: 2, originX: 40, originY: 10, size: PAGE.size, tone: 'light' };

function penReadings() {
  return [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
    reading(20 + i * 6, 30 + Math.sin(i) * 8, i * 8, { pointerType: 'pen', pressure: 0.5 }),
  );
}

function fills(rc: RecordingContext2D) {
  return rc.calls('fill').map((c) => c.args[1]);
}

function fillStyles(rc: RecordingContext2D): unknown[] {
  return rc.log
    .filter((e) => e.kind === 'set' && e.prop === 'fillStyle')
    .map((e) => (e.kind === 'set' ? e.value : null));
}

describe('wet layer', () => {
  it('E1: wet and committed strokes use the same outlineStroke path, fill rule and colour at equal scale', () => {
    const builder = createOutlineBuilder({
      tool: TOOL.ballpoint,
      style: style(),
      pointerType: 'pen',
      twistSeen: false,
    });
    builder.push(penReadings());
    const { stroke, outline } = builder.finish({ createdAt: { ms: 5, counter: 0 } });

    // Wet: the finished outline drawn by the wet layer.
    const wetPaths = recordingPaths();
    const wetCtx = createRecordingContext();
    const wet = createWetLayer({
      ctx: asCtx(wetCtx),
      size: () => ({ widthPx: 2000, heightPx: 2000 }),
      placement: () => PLACE,
      makePath: wetPaths.factory,
    });
    wet.draw('p1', outline, { color: stroke.style.color, tool: stroke.tool }, null);

    // Committed: the same stroke through the index, Path2D cache and tile renderer.
    const tilePaths = recordingPaths();
    const index = createStrokeIndex();
    const indexed = index.put('s1', stroke);
    expect(indexed).not.toBeNull();
    if (indexed === null) return;
    const cache = createPath2DCache(tilePaths.factory);
    const src: TileSource = {
      pageId: 'p1',
      page: PAGE,
      tone: 'light',
      background: null,
      strokes: (r) => index.search(r),
      path: (s) => cache.get('p1', s.id, s.data, s.bounds, () => index.outline(s.id)),
      canvasItems: () => [],
      itemEnv: null,
      isExcluded: () => false,
    };
    const tile: TileView = {
      pageId: 'p1',
      rect: { x: 0, y: 0, w: 256, h: 256 },
      zoom: 1,
      dpr: 2,
      scale: 2,
      widthPx: 512,
      heightPx: 512,
    };
    const tileCtx = createRecordingContext();
    createTileRenderer(null).appendInk(asCtx(tileCtx), tile, src, [indexed]);

    expect(wetPaths.paths).toHaveLength(1);
    expect(tilePaths.paths).toHaveLength(1);
    expect(wetPaths.paths[0]).toEqual(tilePaths.paths[0]);
    // Both equal B1a's canonical path of the stored stroke.
    const canonical = recordingPaths();
    traceOutline(outlineStroke(stroke), canonical.factory());
    expect(wetPaths.paths[0]).toEqual(canonical.paths[0]);
    expect(fills(wetCtx)).toEqual([OUTLINE_FILL_RULE]);
    expect(fills(tileCtx)).toEqual([OUTLINE_FILL_RULE]);
    expect(fillStyles(wetCtx)).toEqual(fillStyles(tileCtx));
    // Same device scale: the last transforms before each fill scale by 2.
    const lastScale = (rc: RecordingContext2D) =>
      rc
        .calls('setTransform')
        .map((c) => c.args[0])
        .filter((a) => a !== 1)
        .at(-1);
    expect(lastScale(wetCtx)).toBe(2);
    expect(lastScale(tileCtx)).toBe(2);
  });

  it('clears and redraws only the dirty rect grown by 1 device px, clipped to the page', () => {
    const rc = createRecordingContext();
    const wet = createWetLayer({
      ctx: asCtx(rc),
      size: () => ({ widthPx: 2000, heightPx: 2000 }),
      placement: () => PLACE,
      makePath: recordingPaths().factory,
    });
    const outline = {
      points: new Float64Array([10, 10, 20, 10, 20, 20]),
      contours: Uint32Array.of(0),
    };
    wet.draw(
      'p1',
      outline,
      { color: '#191820FF', tool: TOOL.ballpoint },
      { x: 10, y: 10, w: 10, h: 10 },
    );
    // Device box: origin (40, 10) + rect × 2 → [60, 30]–[80, 50], grown by 1 px.
    expect(rc.calls('clearRect').at(-1)?.args).toEqual([59, 29, 22, 22]);
    expect(rc.calls('rect').at(-1)?.args).toEqual([59, 29, 22, 22]);
    expect(wet.active).toBe(true);
    // A dirty rect left of the page is clipped to the page's left edge (device x = 40).
    wet.draw(
      'p1',
      outline,
      { color: '#191820FF', tool: TOOL.ballpoint },
      { x: -30, y: 10, w: 40, h: 5 },
    );
    expect(rc.calls('clearRect').at(-1)?.args[0]).toBe(40);
    wet.clear();
    expect(rc.calls('clearRect').at(-1)?.args).toEqual([40, 29, 41, 22]);
    expect(wet.active).toBe(false);
  });

  it('draws highlighter wet ink as one opaque-colour fill with the shared composite alpha', () => {
    const rc = createRecordingContext();
    const wet = createWetLayer({
      ctx: asCtx(rc),
      size: () => ({ widthPx: 2000, heightPx: 2000 }),
      placement: () => PLACE,
      makePath: recordingPaths().factory,
    });
    const outline = {
      points: new Float64Array([10, 10, 20, 10, 20, 20]),
      contours: Uint32Array.of(0),
    };
    wet.draw('p1', outline, { color: '#FFE45C80', tool: TOOL.highlighter }, null);
    const alphas = rc.log.filter((e) => e.kind === 'set' && e.prop === 'globalAlpha');
    expect(alphas.length).toBeGreaterThan(0);
    const styles = fillStyles(rc);
    expect(String(styles.at(-1))).toMatch(/^#[0-9A-F]{6}$/i);
  });

  it('skips pages without a placement and refreshes the last outline in full', () => {
    const rc = createRecordingContext();
    let place: WetPlacement | null = null;
    const wet = createWetLayer({
      ctx: asCtx(rc),
      size: () => ({ widthPx: 100, heightPx: 100 }),
      placement: () => place,
      makePath: recordingPaths().factory,
    });
    const outline = { points: new Float64Array([1, 1, 5, 1, 5, 5]), contours: Uint32Array.of(0) };
    wet.draw('p1', outline, { color: '#191820FF', tool: TOOL.ballpoint }, null);
    expect(rc.calls('fill')).toHaveLength(0);
    place = PLACE;
    wet.refresh();
    expect(rc.calls('fill')).toHaveLength(1);
  });
});
