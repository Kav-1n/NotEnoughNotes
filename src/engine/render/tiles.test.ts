import { describe, expect, it, vi } from 'vitest';
import type { Rect } from '@/lib/pure/geometry';
import type { Task } from '@/lib/scheduler';
import { makeStroke } from '@/test/ink/fixtures';
import { TOOL } from '@/ink';
import { createStrokeIndex } from '../spatial/strokeIndex';
import type { PageRecord, TileView } from '../types';
import { createCanvasPool, type PoolCanvasElement } from './pool';
import type { TileRenderer, TileSource } from './tileRenderer';
import { createTileManager, TILE_PX, type TileLayer, type TilePageHost } from './tiles';

interface FakeCanvas extends PoolCanvasElement {
  readonly serial: number;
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

function setup(capBytes?: number) {
  let serial = 0;
  const pool = createCanvasPool<FakeCanvas>({
    createCanvas: () => ({
      serial: serial++,
      width: 0,
      height: 0,
      getContext: () => ({}) as CanvasRenderingContext2D,
    }),
    ...(capBytes !== undefined ? { capBytes } : {}),
  });
  const tasks: Task[] = [];
  const scheduler = {
    enqueue: (task: Task) => {
      tasks.push(task);
      return new Promise<void>(() => undefined);
    },
  };
  /** Runs queued tasks; `budget` = tiles per slice. */
  function run(budget = Infinity): void {
    let guard = 0;
    while (tasks.length > 0 && guard++ < 1000) {
      const task = tasks[0];
      if (task === undefined) break;
      let left = budget;
      const more = task.run({ timeRemaining: () => (left-- > 0 ? 8 : 0) });
      if (!more) tasks.shift();
      if (budget !== Infinity) break;
    }
  }
  const placed = new Map<FakeCanvas, { layer: TileLayer; rect: Rect; under: boolean }>();
  const host: TilePageHost<FakeCanvas> = {
    place: (canvas, layer, rect, under) =>
      placed.set(canvas, { layer, rect, under: under === true }),
    remove: (canvas) => placed.delete(canvas),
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
  const tiles = createTileManager<FakeCanvas>({
    pool,
    renderer,
    scheduler,
    source: (id) => (id === 'p1' ? src : null),
    host: (id) => (id === 'p1' ? host : null),
  });
  return { pool, tasks, run, placed, renderer: mocks, tiles, index };
}

const FULL: Rect = { x: 0, y: 0, w: 600, h: 800 };

/** Base renders made at `scale`. */
function rendered(
  renderer: { renderBase: { mock: { calls: unknown[][] } } },
  scale: number,
): number {
  return renderer.renderBase.mock.calls.filter((c) => (c[1] as TileView).scale === scale).length;
}

describe('createTileManager', () => {
  it('splits a page into 512 device-px tiles with a partial last row and column', () => {
    const t = setup();
    t.tiles.update({
      zoom: 1,
      dpr: 2,
      settled: true,
      pages: [{ pageId: 'p1', size: PAGE.size, visible: FULL, margin: null }],
    });
    t.run();
    // 1200 × 1600 device px → 3 columns × 4 rows.
    const rects = [...t.placed.values()].filter((p) => p.layer === 'base').map((p) => p.rect);
    expect(rects).toHaveLength(12);
    expect(rects).toContainEqual({ x: 0, y: 0, w: 256, h: 256 });
    expect(rects).toContainEqual({ x: 512, y: 768, w: 88, h: 32 });
    expect(t.pool.count).toBe(24);
    expect(t.tiles.pendingVisible()).toBe(0);
  });

  it('renders visible tiles before margin tiles and slices by the frame budget', () => {
    const t = setup();
    t.tiles.update({
      zoom: 1,
      dpr: 1,
      settled: true,
      pages: [
        { pageId: 'p1', size: PAGE.size, visible: { x: 0, y: 0, w: 100, h: 100 }, margin: FULL },
      ],
    });
    expect(t.tasks.map((task) => task.lane)).toEqual(['visible', 'prefetch']);
    t.run(1);
    expect(t.renderer.renderBase).toHaveBeenCalledTimes(1);
    expect(t.tiles.pendingVisible()).toBe(0);
    t.run();
    expect(t.renderer.renderBase).toHaveBeenCalledTimes(4);
  });

  it('keeps the shown generation until a settled new scale is fully drawn, then swaps atomically', () => {
    const t = setup();
    const page = { pageId: 'p1', size: PAGE.size, visible: FULL, margin: null };
    t.tiles.update({ zoom: 1, dpr: 1, settled: true, pages: [page] });
    t.run();
    const first = new Set(t.placed.keys());
    expect(first.size).toBe(8);
    // During a gesture the shown scale stays.
    t.tiles.update({ zoom: 1.5, dpr: 1, settled: false, pages: [page] });
    expect(t.tiles.scale()).toBe(1);
    t.tiles.update({ zoom: 1.5, dpr: 1, settled: true, pages: [page] });
    t.run(1);
    // Nothing of the new generation is attached yet; the old tiles stay.
    expect(new Set(t.placed.keys())).toEqual(first);
    t.run();
    expect(t.tiles.scale()).toBe(1.5);
    const after = [...t.placed.keys()];
    // 900 × 1200 device px → 2 × 3 tiles, two canvases each.
    expect(after).toHaveLength(12);
    expect(after.some((c) => first.has(c))).toBe(false);
  });

  it('starts no old-scale tiles after a far zoom-out, so the sharp generation swaps in (zoom thrash)', () => {
    // Room for 64 canvases: the view at either end fits, the old scale over the whole page does not.
    const t = setup(TILE_PX * TILE_PX * 4 * 64);
    const view = (zoom: number, settled: boolean) => {
      const visible = { x: 0, y: 0, w: Math.min(600, 1200 / zoom), h: Math.min(800, 1600 / zoom) };
      t.tiles.update({
        zoom,
        dpr: 1,
        settled,
        pages: [{ pageId: 'p1', size: PAGE.size, visible, margin: FULL }],
      });
    };
    view(8, true);
    t.run();
    view(2, false);
    t.renderer.renderBase.mockClear();
    t.run(100);
    expect(rendered(t.renderer, 8)).toBe(0);
    view(2, true);
    for (let i = 0; i < 20 && t.tiles.scale() !== 2; i++) {
      t.run(4);
      view(2, false);
    }
    expect(t.tiles.scale()).toBe(2);
    // 1200 × 1600 device px: 3 × 4 tiles, nothing drawn at the old scale on the way.
    t.run();
    expect(rendered(t.renderer, 2)).toBe(12);
    expect(rendered(t.renderer, 8)).toBe(0);
  });

  /** A portrait iPad page seen through an 834 × 1112 pt viewport at DPR 2, centred. */
  function pinchRig() {
    const t = setup();
    const size = { w: 834, h: 1112 };
    const clip = (zoom: number, factor: number): Rect => {
      const w = Math.min(size.w, (size.w / zoom) * factor);
      const h = Math.min(size.h, (size.h / zoom) * factor);
      return { x: (size.w - w) / 2, y: (size.h - h) / 2, w, h };
    };
    const view = (zoom: number, settled: boolean, idle = true): void => {
      const margin = idle ? clip(zoom, 2) : null;
      const page = { pageId: 'p1', size, visible: clip(zoom, 1), margin };
      t.tiles.update({ zoom, dpr: 2, settled, pages: [page] });
    };
    /** Share of the visible page under no drawn canvas. */
    const blank = (zoom: number): number => {
      const v = clip(zoom, 1);
      const rects = [...t.placed.values()].filter((p) => p.layer === 'base').map((p) => p.rect);
      let bare = 0;
      for (let i = 0; i < 40; i++) {
        for (let j = 0; j < 40; j++) {
          const x = v.x + ((i + 0.5) / 40) * v.w;
          const y = v.y + ((j + 0.5) / 40) * v.h;
          if (!rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)) bare++;
        }
      }
      return bare / 1600;
    };
    return { t, view, blank };
  }

  it.each([3, 6])('a slow pinch-out from %i× never shows blank paper', (from) => {
    const { t, view, blank } = pinchRig();
    view(from, true);
    t.run();
    let worst = 0;
    // 90 frames down to 1×, with room for two tiles a frame.
    for (let f = 1; f <= 90; f++) {
      const zoom = from ** (1 - f / 90);
      view(zoom, false);
      t.run(2);
      worst = Math.max(worst, blank(zoom));
    }
    expect(worst).toBe(0);
    // Settled: sharp, and only the sharp generation is left.
    view(1, true);
    t.run();
    view(1, true);
    expect(t.tiles.scale()).toBe(2);
    expect([...t.placed.values()].some((p) => p.under)).toBe(false);
    expect(blank(1)).toBe(0);
  });

  it('the coarse layer is drawn in idle time, off screen, so a pinch-out renders none of it', () => {
    const { t, view } = pinchRig();
    view(6, true);
    t.run();
    expect(rendered(t.renderer, 1)).toBeGreaterThan(0);
    expect([...t.placed.values()].some((p) => p.under)).toBe(false);
    t.renderer.renderBase.mockClear();
    for (let f = 1; f <= 90; f++) {
      view(6 ** (1 - f / 90), false);
      t.run(2);
    }
    expect(rendered(t.renderer, 1)).toBe(0);
    expect([...t.placed.values()].some((p) => p.under)).toBe(true);
  });

  it('a pinch-out the old tiles still cover leaves the coarse layer off screen', () => {
    const { t, view } = pinchRig();
    view(6, true);
    t.run();
    for (let f = 1; f <= 30; f++) {
      view(6 / 1.7 ** (f / 30), false);
      t.run(2);
    }
    expect([...t.placed.values()].some((p) => p.under)).toBe(false);
  });

  it('a pinch-out that finds no coarse layer renders it on the way', () => {
    const { t, view, blank } = pinchRig();
    view(6, true, false);
    t.run();
    expect(rendered(t.renderer, 1)).toBe(0);
    let worst = 0;
    for (let f = 1; f <= 90; f++) {
      const zoom = 6 ** (1 - f / 90);
      view(zoom, false);
      t.run(2);
      worst = Math.max(worst, blank(zoom));
    }
    // Under 1 %: with no margin tiles the old scale itself lags a frame at two tiles a frame.
    expect(worst).toBeLessThan(0.01);
  });

  it('shows the coarse layer where the view runs past the old tiles while the sharp ones render', () => {
    const { t, view, blank } = pinchRig();
    view(6, true);
    t.run();
    view(2, false);
    view(2, true);
    // Nothing of the sharp generation is drawn yet.
    expect(blank(2)).toBe(0);
    expect(t.tiles.scale()).toBe(12);
  });

  it('a stroke committed where only the coarse layer covers is drawn on it', () => {
    const { t, view } = pinchRig();
    view(4, true);
    t.run();
    view(1.5, false);
    t.run();
    t.renderer.appendInk.mockClear();
    t.index.put('corner', makeStroke({ x: [10, 40], y: [10, 40] }));
    t.tiles.append('p1', t.index.search({ x: 0, y: 0, w: 50, h: 50 }));
    expect(t.renderer.appendInk).toHaveBeenCalled();
  });

  it.each([
    ['coarse', 1],
    ['pending', 4],
  ])(
    'a pen stroke committed after a highlighter still reaches a %s tile awaiting its redraw',
    (kind, scale) => {
      const t = setup();
      // A margin short of the page, so the coarse layer is made; the pending case zooms to 4 and stops mid-render.
      const page = { pageId: 'p1', size: PAGE.size, visible: FULL, margin: { ...FULL, h: 700 } };
      t.tiles.update({ zoom: 2, dpr: 1, settled: true, pages: [page] });
      t.run();
      if (kind === 'pending') {
        t.tiles.update({ zoom: 4, dpr: 1, settled: true, pages: [page] });
        t.run(3);
        expect(t.tiles.scale()).toBe(2);
      }
      const on = (): number =>
        t.renderer.appendInk.mock.calls.filter((c) => (c[1] as TileView).scale === scale).length;
      t.index.put('mark', makeStroke({ tool: TOOL.highlighter, x: [10, 40], y: [10, 40] }));
      t.tiles.append(
        'p1',
        t.index.search({ x: 0, y: 0, w: 50, h: 50 }).filter((s) => s.id === 'mark'),
      );
      t.renderer.appendInk.mockClear();
      t.index.put('pen', makeStroke({ x: [10, 40], y: [10, 40] }));
      t.tiles.append(
        'p1',
        t.index.search({ x: 0, y: 0, w: 50, h: 50 }).filter((s) => s.id === 'pen'),
      );
      expect(on()).toBe(1);
    },
  );

  it('takes the coarse layer off when a zoom ends at its starting scale before the tiles are sharp', () => {
    const { t, view } = pinchRig();
    const under = (): boolean => [...t.placed.values()].some((p) => p.under);
    view(6, true);
    t.run();
    // An edit leaves sharp tiles waiting for a redraw as the pinch goes out and comes back.
    view(1.5, false);
    expect(under()).toBe(true);
    t.tiles.invalidate('p1', null);
    view(6, false);
    view(6, true);
    t.run();
    expect(under()).toBe(false);
  });

  it('drops a pending generation as soon as the zoom changes again', () => {
    const t = setup();
    const page = { pageId: 'p1', size: PAGE.size, visible: FULL, margin: null };
    t.tiles.update({ zoom: 1, dpr: 1, settled: true, pages: [page] });
    t.run();
    t.tiles.update({ zoom: 1.5, dpr: 1, settled: true, pages: [page] });
    t.renderer.renderBase.mockClear();
    t.tiles.update({ zoom: 1.25, dpr: 1, settled: false, pages: [page] });
    t.run();
    // Only the shown generation's coverage; nothing at the abandoned 1.5.
    expect(t.renderer.renderBase).not.toHaveBeenCalled();
    expect(t.tiles.scale()).toBe(1);
    expect(t.tiles.pendingVisible()).toBe(0);
  });

  it('invalidates only tiles meeting the rect (grown by one device px)', () => {
    const t = setup();
    t.tiles.update({
      zoom: 1,
      dpr: 1,
      settled: true,
      pages: [{ pageId: 'p1', size: PAGE.size, visible: FULL, margin: null }],
    });
    t.run();
    t.renderer.renderInk.mockClear();
    t.renderer.renderBase.mockClear();
    t.tiles.invalidate('p1', { x: 10, y: 10, w: 20, h: 20 }, 'ink');
    t.run();
    expect(t.renderer.renderInk).toHaveBeenCalledTimes(1);
    expect(t.renderer.renderBase).not.toHaveBeenCalled();
    // A rect ending exactly on a tile edge also touches the neighbour (1 device px growth).
    t.tiles.invalidate('p1', { x: 500, y: 10, w: 12 - 0.5, h: 20 }, 'base');
    t.run();
    expect(t.renderer.renderBase).toHaveBeenCalledTimes(2);
  });

  it('appends committed pen strokes into drawn ink tiles synchronously', () => {
    const t = setup();
    t.tiles.update({
      zoom: 1,
      dpr: 1,
      settled: true,
      pages: [{ pageId: 'p1', size: PAGE.size, visible: FULL, margin: null }],
    });
    t.run();
    const s = t.index.put('s1', makeStroke({ x: [10, 50], y: [10, 50] }));
    expect(s).not.toBeNull();
    if (s === null) return;
    t.tiles.append('p1', [s]);
    expect(t.renderer.appendInk).toHaveBeenCalledTimes(1);
    expect(t.tasks).toHaveLength(0);

    // A remote redraw is already queued, but the old canvas is still on screen.
    t.tiles.invalidate('p1', { x: 10, y: 10, w: 20, h: 20 }, 'ink');
    t.tiles.append('p1', [s]);
    expect(t.renderer.appendInk).toHaveBeenCalledTimes(2);
  });

  it('re-queues a visible tile the pool evicts and frees everything on destroy', async () => {
    const tileBytes = TILE_PX * TILE_PX * 4;
    const t = setup(tileBytes * 4);
    t.tiles.update({
      zoom: 1,
      dpr: 1,
      settled: true,
      pages: [
        { pageId: 'p1', size: PAGE.size, visible: { x: 0, y: 0, w: 10, h: 10 }, margin: FULL },
      ],
    });
    t.run();
    expect(t.pool.bytes).toBeLessThanOrEqual(tileBytes * 4);
    await expect(t.tiles.whenVisibleDrawn()).resolves.toBeUndefined();
    t.tiles.dropPage('p1');
    expect(t.placed.size).toBe(0);
    expect(t.pool.count).toBe(0);
    t.tiles.destroy();
    t.tiles.destroy();
    expect(t.pool.bytes).toBe(0);
  });
});
