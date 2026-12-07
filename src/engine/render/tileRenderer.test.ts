import { describe, expect, it, vi } from 'vitest';
import { highlighterComposite, TOOL, type PathSink } from '@/ink';
import type { Rect } from '@/lib/pure/geometry';
import type { ItemRecord } from '@/model';
import { makeStroke, style } from '@/test/ink/fixtures';
import { createRecordingContext, type RecordingContext2D } from '@/test/recordingContext';
import { createStrokeIndex, type IndexedStroke } from '../spatial/strokeIndex';
import type { Ctx2D, ItemEnv, ItemKind, PageBackground, PageRecord, TileView } from '../types';
import { createHighlighterScratch } from './highlighterScratch';
import { createPath2DCache, type PathFactory } from './path2dCache';
import type { PoolCanvasElement } from './pool';
import { createTileRenderer, type CanvasItem, type TileSource } from './tileRenderer';

const sink: PathFactory = (): PathSink => ({
  moveTo: () => undefined,
  lineTo: () => undefined,
  quadraticCurveTo: () => undefined,
  closePath: () => undefined,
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

interface Fixture {
  readonly src: TileSource;
  readonly strokes: Map<string, IndexedStroke>;
  readonly excluded: Set<string>;
}

function fixture(
  opts: {
    background?: PageBackground | null;
    items?: CanvasItem[];
    tone?: 'light' | 'dark';
  } = {},
): Fixture {
  const index = createStrokeIndex();
  const cache = createPath2DCache(sink);
  const excluded = new Set<string>();
  const pen = index.put('pen', makeStroke({ x: [10, 50, 90], y: [10, 40, 10] }));
  const hl = index.put(
    'hl',
    makeStroke({
      x: [10, 90],
      y: [60, 60],
      tool: TOOL.highlighter,
      style: style({ color: '#FFE45C80', width: 12 }),
    }),
  );
  const strokes = new Map<string, IndexedStroke>();
  if (pen !== null) strokes.set('pen', pen);
  if (hl !== null) strokes.set('hl', hl);
  const src: TileSource = {
    pageId: 'p1',
    page: PAGE,
    tone: opts.tone ?? 'light',
    background: opts.background ?? null,
    strokes: (rect: Rect) => index.search(rect),
    path: (s) => cache.get('p1', s.id, s.data, s.bounds, () => index.outline(s.id)),
    canvasItems: () => opts.items ?? [],
    itemEnv: opts.items === undefined ? null : ({} as ItemEnv),
    isExcluded: (id) => excluded.has(id),
  };
  return { src, strokes, excluded };
}

function scratchWith(rc: RecordingContext2D) {
  const canvas: PoolCanvasElement = {
    width: 0,
    height: 0,
    getContext: () => rc as unknown as CanvasRenderingContext2D,
  };
  return { scratch: createHighlighterScratch(() => canvas), canvas };
}

describe('createTileRenderer', () => {
  it('draws background, then canvas items, then the highlighter composite on the base layer', () => {
    const order: string[] = [];
    const background: PageBackground = {
      render: () => {
        order.push('background');
        return 'done';
      },
      tone: () => 'light',
      release: () => undefined,
      destroy: () => undefined,
    };
    const kind: ItemKind = {
      kind: 'shape',
      layer: 'canvas',
      bounds: () => ({ x: 0, y: 0, w: 20, h: 20 }),
      hitTest: () => false,
      render: () => {
        order.push('item');
        return 'pending';
      },
      transform: () => ({}),
      exportPart: () => Promise.reject(new Error('unused')),
    };
    const item = { id: 'i1' } as unknown as ItemRecord;
    const { src } = fixture({ background, items: [{ item, kind }] });
    const rc = createRecordingContext();
    const scratchCtx = createRecordingContext();
    const { scratch } = scratchWith(scratchCtx);
    const renderer = createTileRenderer(scratch);
    const result = renderer.renderBase(asCtx(rc), TILE, src);
    order.push(...rc.calls('drawImage').map(() => 'composite'));
    expect(order).toEqual(['background', 'item', 'composite']);
    expect(result).toBe('pending');
    // Only the highlighter reaches the scratch, drawn opaque.
    const fills = scratchCtx.log.filter((e) => e.kind === 'set' && e.prop === 'fillStyle');
    expect(fills).toHaveLength(1);
    expect(fills[0]?.kind === 'set' ? String(fills[0].value) : '').toHaveLength(7);
    const spec = highlighterComposite('light');
    expect(rc.log).toContainEqual({
      kind: 'set',
      prop: 'globalCompositeOperation',
      value: spec.blend,
    });
    expect(rc.log).toContainEqual({ kind: 'set', prop: 'globalAlpha', value: spec.alpha });
    // The base never fills pen strokes.
    expect(rc.calls('fill')).toHaveLength(0);
  });

  it('clears the tile and sets the page-pt transform with the tile offset', () => {
    const { src } = fixture();
    const rc = createRecordingContext();
    createTileRenderer(null).renderInk(asCtx(rc), TILE, src, { x: 1024, y: 512 });
    expect(rc.calls('clearRect')[0]?.args).toEqual([1024, 512, 512, 512]);
    expect(rc.calls('setTransform')).toContainEqual({
      kind: 'call',
      method: 'setTransform',
      args: [2, 0, 0, 2, 1024, 512],
    });
  });

  it('fills pen strokes only on the ink layer and skips excluded ids', () => {
    const f = fixture();
    const rc = createRecordingContext();
    const renderer = createTileRenderer(null);
    renderer.renderInk(asCtx(rc), TILE, f.src);
    expect(rc.calls('fill')).toHaveLength(1);
    const rc2 = createRecordingContext();
    f.excluded.add('pen');
    renderer.renderInk(asCtx(rc2), TILE, f.src);
    expect(rc2.calls('fill')).toHaveLength(0);
  });

  it('skips the scratch entirely when a tile has no highlighter', () => {
    const f = fixture();
    f.excluded.add('hl');
    const scratchCtx = createRecordingContext();
    const { scratch, canvas } = scratchWith(scratchCtx);
    const begin = vi.spyOn(scratch, 'begin');
    const rc = createRecordingContext();
    createTileRenderer(scratch).renderBase(asCtx(rc), TILE, f.src);
    expect(begin).not.toHaveBeenCalled();
    expect(canvas.width).toBe(0);
    expect(rc.calls('drawImage')).toHaveLength(0);
  });

  it('appends committed strokes without clearing, only those meeting the tile', () => {
    const f = fixture();
    const rc = createRecordingContext();
    const pen = f.strokes.get('pen');
    expect(pen).toBeDefined();
    if (pen === undefined) return;
    const far = { ...pen, id: 'far', minX: 5000, maxX: 5100 };
    createTileRenderer(null).appendInk(asCtx(rc), TILE, f.src, [pen, far]);
    expect(rc.calls('clearRect')).toHaveLength(0);
    expect(rc.calls('fill')).toHaveLength(1);
  });

  it('keeps rendering when a background or an item throws', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const background: PageBackground = {
      render: () => {
        throw new Error('boom');
      },
      tone: () => 'light',
      release: () => undefined,
      destroy: () => undefined,
    };
    const { src } = fixture({ background });
    const rc = createRecordingContext();
    expect(createTileRenderer(null).renderBase(asCtx(rc), TILE, src)).toBe('done');
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('frees the scratch on destroy', () => {
    const { scratch, canvas } = scratchWith(createRecordingContext());
    scratch.begin(10, 10);
    expect(canvas.width).toBe(512);
    createTileRenderer(scratch).destroy();
    expect(canvas.width).toBe(0);
  });
});
