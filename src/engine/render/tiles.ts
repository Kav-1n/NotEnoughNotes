/**
 * Tile manager (ADR-0002 §6; B1b item 5). Splits every mounted page into 512 × 512 device-px tiles (the last row and
 * column partial) at the settled scale `zoom × dpr`, renders them on the scheduler's `visible` lane (tiles meeting the
 * viewport) and `prefetch` lane (the half-viewport margin), time-sliced by the scheduler's frame budget, and keeps
 * every canvas in the shared LRU pool.
 *
 * Zoom changes use generations: while a gesture runs, the current generation keeps drawing visible tiles at its scale
 * (the browser scales its canvases with the `.world` transform), up to `STALE_FILL_LIMIT`; once the engine reports a settled new scale, a pending generation
 * renders detached and is swapped in atomically when all of its visible tiles are drawn, so the page never flashes
 * blank or half-sharp. The first generation attaches tile by tile.
 *
 * A zoom-out soon leaves the old coverage behind, so a coarse generation of the whole pages sits under the shown one.
 * It renders in idle time (the `prefetch` lane never runs under a finger) and is put on screen only once a zoom-out
 * leaves part of the view without a tile; a gesture that finds it missing renders it on the `visible` lane.
 */
import type { Rect } from '@/lib/pure/geometry';
import type { Lane, Scheduler } from '@/lib/scheduler';
import type { IndexedStroke } from '../spatial/strokeIndex';
import type { TileView } from '../types';
import type { CanvasPool, PoolCanvasElement, PooledCanvas } from './pool';
import type { TileRenderer, TileSource } from './tileRenderer';
// region C6
import { arrowKit, dashKit, lineStyleOf, loadArrowKit, loadDashKit, needsArrowKit } from '@/ink';
// endregion C6

export const TILE_PX = 512;

/**
 * A shown generation this many times finer than the camera (zoomed far out mid-gesture) starts no new tiles: covering
 * the view takes the square of it (4× at 2), all thrown away at the swap, and from about 4× on it overflows the pool,
 * whose evictions then re-queue visible tiles forever, so the sharp generation never arrives.
 */
const STALE_FILL_LIMIT = 2;

/** The shown generation this much finer than the camera renders a missing coarse layer, before it is needed. */
const UNDER_RATIO = 1.25;

/**
 * Device-pixel offset from a page's unsnapped world origin to the nearest whole device pixel at
 * `scale` (`zoom × dpr`). Depends only on the page's world origin and `scale` (not camera pan),
 * because the camera's `.world` translation is already snapped to whole device pixels. Uses
 * `Math.floor(v + 0.5)` so integer pan shifts never flip half-integer rounding.
 */
export function pageSnapOffsetPx(worldCoord: number, scale: number): number {
  const exact = worldCoord * scale;
  return Math.floor(exact + 0.5) - exact;
}

export type TileLayer = 'base' | 'ink';

/** Where one page's tile canvases live (the engine's `.page` element). */
export interface TilePageHost<C extends PoolCanvasElement = PoolCanvasElement> {
  /**
   * Shows `canvas` at `rect` (page pt) in `layer`, beneath the sharp tiles when `under`; called again when a canvas moves
   * to a new tile.
   */
  place(canvas: C, layer: TileLayer, rect: Rect, under?: boolean): void;
  remove(canvas: C): void;
}

/** One mounted page's wanted coverage, in page pt (`null`: none). */
export interface TilePageView {
  readonly pageId: string;
  readonly size: { readonly w: number; readonly h: number };
  /** Page top-left in world pt; used to snap tile DOM placement to whole device pixels. */
  readonly origin?: { readonly x: number; readonly y: number };
  readonly visible: Rect | null;
  readonly margin: Rect | null;
}

export interface TileViewport {
  /** The zoom tiles render at (the engine passes the exact settled `camera.zoom()`). */
  readonly zoom: number;
  readonly dpr: number;
  /** `false` while the camera moves: the current generation keeps its scale and only fills new coverage. */
  readonly settled: boolean;
  readonly pages: readonly TilePageView[];
}

export interface TileManagerDeps<C extends PoolCanvasElement = PoolCanvasElement> {
  readonly pool: CanvasPool<C>;
  readonly renderer: TileRenderer;
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  source(pageId: string): TileSource | null;
  host(pageId: string): TilePageHost<C> | null;
}

export interface TileManager {
  update(view: TileViewport): void;
  /** Re-renders tiles meeting `rect` (page pt, grown by 1 device px); `null` = the whole page. */
  invalidate(pageId: string, rect: Rect | null, layers?: 'base' | 'ink' | 'both'): void;
  /**
   * The local commit path: draws `strokes` onto the drawn ink tiles now (same frame as the wet clear). Highlighters
   * re-render the affected base tiles synchronously.
   */
  append(pageId: string, strokes: readonly IndexedStroke[]): void;
  /** Releases every tile of a page (unmount). */
  dropPage(pageId: string): void;
  /** Resolves once every visible tile of the current generation is drawn. */
  whenVisibleDrawn(): Promise<void>;
  /** Number of visible tiles still waiting for a render (all generations). */
  pendingVisible(): number;
  /** The settled scale shown on screen (`0` before the first update). */
  scale(): number;
  bytes(): number;
  destroy(): void;
}

type TileState = 'queued' | 'drawn';

interface Tile<C extends PoolCanvasElement> {
  readonly key: string;
  readonly pageId: string;
  readonly view: TileView;
  readonly gen: Generation<C>;
  state: TileState;
  needsBase: boolean;
  needsInk: boolean;
  priority: Lane;
  base: PooledCanvas<C> | null;
  ink: PooledCanvas<C> | null;
  snapX: number;
  snapY: number;
  placed: boolean;
}

interface Generation<C extends PoolCanvasElement> {
  readonly id: number;
  readonly zoom: number;
  readonly dpr: number;
  readonly scale: number;
  readonly tiles: Map<string, Tile<C>>;
  /** Keys of tiles meeting the viewport at the last update. */
  visible: Set<string>;
  attached: boolean;
}

/** The page reaches beyond its wanted coverage, so a zoom-out would show parts that have no tile. */
function outrunsMargin({ margin: m, size }: TilePageView): boolean {
  return m !== null && (m.x > 0 || m.y > 0 || m.x + m.w < size.w || m.y + m.h < size.h);
}

/** The view asking for whole pages, `now` (the visible lane) or in idle time. */
function wholePages(view: TileViewport, now: boolean): TileViewport {
  const pages = view.pages.map((p) => {
    const all = { x: 0, y: 0, w: p.size.w, h: p.size.h };
    return { ...p, visible: now ? all : null, margin: now ? null : all };
  });
  return { ...view, pages };
}

function meets(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function strokeMeets(s: IndexedStroke, r: Rect): boolean {
  return s.minX < r.x + r.w && r.x < s.maxX && s.minY < r.y + r.h && r.y < s.maxY;
}

/** Column/row range of tiles meeting `rect` (page pt) at `scale`. */
function tileRange(
  rect: Rect,
  size: { w: number; h: number },
  scale: number,
): { c0: number; c1: number; r0: number; r1: number } | null {
  const widthPx = Math.max(1, Math.ceil(size.w * scale));
  const heightPx = Math.max(1, Math.ceil(size.h * scale));
  const x0 = Math.max(0, rect.x * scale);
  const y0 = Math.max(0, rect.y * scale);
  const x1 = Math.min(widthPx, (rect.x + rect.w) * scale);
  const y1 = Math.min(heightPx, (rect.y + rect.h) * scale);
  if (!(x1 > x0) || !(y1 > y0)) return null;
  return {
    c0: Math.floor(x0 / TILE_PX),
    c1: Math.ceil(x1 / TILE_PX) - 1,
    r0: Math.floor(y0 / TILE_PX),
    r1: Math.ceil(y1 / TILE_PX) - 1,
  };
}

export function createTileManager<C extends PoolCanvasElement>(
  deps: TileManagerDeps<C>,
): TileManager {
  const { pool, renderer, scheduler } = deps;
  let nextGen = 1;
  let current: Generation<C> | null = null;
  let pending: Generation<C> | null = null;
  let under: Generation<C> | null = null;
  let underShown = false;
  /** `zoom × dpr` at the last update, and whether the camera was at rest. */
  let cameraScale = 0;
  let cameraSettled = false;
  const byPoolKey = new Map<string, Tile<C>>();
  const queues: Record<'visible' | 'prefetch', Set<Tile<C>>> = {
    visible: new Set(),
    prefetch: new Set(),
  };
  const outstanding: Record<'visible' | 'prefetch', boolean> = { visible: false, prefetch: false };
  const abort = new AbortController();
  let waiters: (() => void)[] = [];
  let destroyed = false;
  // region C6
  // The dash geometry is its own chunk (C6 split). If it lands after tiles drew, each tile holding a dashed or dotted
  // stroke (drawn solid until then) redraws its ink layer once; `path2dCache` has dropped their solid paths by then.
  // region C6b
  // Likewise when the arrow kit lands, for the tiles holding a dashed or dotted polyline, whose arrow heads drew
  // dashed until then (C6b T14m).
  const redrawInk = (needs: (data: IndexedStroke['data']) => boolean): void => {
    if (destroyed) return;
    for (const gen of gens()) {
      for (const tile of gen.tiles.values()) {
        const src = deps.source(tile.pageId);
        if (src?.strokes(tile.view.rect).some((s) => needs(s.data)) !== true) continue;
        tile.needsInk = true;
        enqueue(tile, gen.visible.has(tile.key) ? 'visible' : 'prefetch');
      }
    }
  };
  // endregion C6b
  if (dashKit() === null) {
    void loadDashKit().then((kit) => {
      if (kit !== null) redrawInk((data) => lineStyleOf(data) !== 'solid');
    });
  }
  // region C6b
  if (arrowKit() === null) {
    void loadArrowKit().then((kit) => {
      if (kit !== null) redrawInk(needsArrowKit);
    });
  }
  // endregion C6b
  // endregion C6

  const unEvict = pool.onEvict((key) => {
    const tile = byPoolKey.get(key);
    if (tile === undefined) return;
    byPoolKey.delete(key);
    const host = deps.host(tile.pageId);
    const lost = key.endsWith(':b') ? tile.base : tile.ink;
    if (lost !== null) host?.remove(lost.canvas);
    if (key.endsWith(':b')) tile.base = null;
    else tile.ink = null;
    // A tile at a scale the camera has left is not redrawn when the coarse layer covers for it: the two would take
    // each other's canvases for ever.
    const covered = under !== null && tile.gen === current && tile.gen.scale !== cameraScale;
    if (covered || !tile.gen.visible.has(tile.key)) {
      // Whatever survives of the pair is dropped too: a tile renders and shows both layers together.
      forget(tile);
      return;
    }
    // A visible tile is drawn again from scratch on the visible lane.
    unplace(tile);
    for (const pooled of [tile.base, tile.ink]) {
      if (pooled === null) continue;
      byPoolKey.delete(pooled.key);
      pool.release(pooled.key);
    }
    tile.base = null;
    tile.ink = null;
    tile.needsBase = true;
    tile.needsInk = true;
    enqueue(tile, 'visible');
  });

  function makeGen(zoom: number, dpr: number): Generation<C> {
    return {
      id: nextGen++,
      zoom,
      dpr,
      scale: zoom * dpr,
      tiles: new Map(),
      visible: new Set(),
      attached: false,
    };
  }

  function tileView(
    pageId: string,
    size: { w: number; h: number },
    gen: Generation<C>,
    col: number,
    row: number,
  ): TileView {
    const widthPx = Math.max(1, Math.ceil(size.w * gen.scale));
    const heightPx = Math.max(1, Math.ceil(size.h * gen.scale));
    const x = col * TILE_PX;
    const y = row * TILE_PX;
    const w = Math.min(TILE_PX, widthPx - x);
    const h = Math.min(TILE_PX, heightPx - y);
    return {
      pageId,
      rect: { x: x / gen.scale, y: y / gen.scale, w: w / gen.scale, h: h / gen.scale },
      zoom: gen.zoom,
      dpr: gen.dpr,
      scale: gen.scale,
      widthPx: w,
      heightPx: h,
    };
  }

  function unplace(tile: Tile<C>): void {
    if (!tile.placed) return;
    tile.placed = false;
    const host = deps.host(tile.pageId);
    if (host === null) return;
    if (tile.base !== null) host.remove(tile.base.canvas);
    if (tile.ink !== null) host.remove(tile.ink.canvas);
  }

  /** Releases a tile's canvases and removes it from its generation. */
  function forget(tile: Tile<C>): void {
    unplace(tile);
    queues.visible.delete(tile);
    queues.prefetch.delete(tile);
    tile.gen.tiles.delete(tile.key);
    tile.gen.visible.delete(tile.key);
    for (const pooled of [tile.base, tile.ink]) {
      if (pooled === null) continue;
      byPoolKey.delete(pooled.key);
      pool.release(pooled.key);
    }
    tile.base = null;
    tile.ink = null;
    settleWaiters();
  }

  function dropGen(gen: Generation<C>): void {
    for (const tile of [...gen.tiles.values()]) forget(tile);
  }

  function place(tile: Tile<C>): void {
    if (tile.placed || tile.base === null || tile.ink === null) return;
    if (tile.gen === under && !underShown) return;
    const host = deps.host(tile.pageId);
    if (host === null) return;
    const rect: Rect =
      tile.snapX === 0 && tile.snapY === 0
        ? tile.view.rect
        : {
            x: tile.view.rect.x + tile.snapX / tile.view.scale,
            y: tile.view.rect.y + tile.snapY / tile.view.scale,
            w: tile.view.rect.w,
            h: tile.view.rect.h,
          };
    const beneath = tile.gen === under;
    host.place(tile.base.canvas, 'base', rect, beneath);
    host.place(tile.ink.canvas, 'ink', rect, beneath);
    tile.placed = true;
  }

  function schedule(lane: 'visible' | 'prefetch'): void {
    if (outstanding[lane] || destroyed) return;
    outstanding[lane] = true;
    scheduler
      .enqueue(
        {
          lane,
          label: `tiles:${lane}`,
          run: (deadline) => {
            const more = drain(lane, deadline);
            if (!more) outstanding[lane] = false;
            return more;
          },
        },
        abort.signal,
      )
      .catch(() => {
        outstanding[lane] = false;
      });
  }

  function enqueue(tile: Tile<C>, lane: 'visible' | 'prefetch'): void {
    tile.state = 'queued';
    if (queues.visible.has(tile)) return;
    if (lane === 'visible') queues.prefetch.delete(tile);
    tile.priority = lane;
    queues[lane].add(tile);
    schedule(lane);
  }

  /** Renders queued tiles while the frame budget lasts; `true` when work remains. */
  function drain(lane: 'visible' | 'prefetch', deadline: { timeRemaining(): number }): boolean {
    const queue = queues[lane];
    for (const tile of queue) {
      if (deadline.timeRemaining() <= 0) return true;
      queue.delete(tile);
      renderTile(tile);
    }
    return queue.size > 0;
  }

  function renderTile(tile: Tile<C>): void {
    const src = deps.source(tile.pageId);
    if (src === null) {
      forget(tile);
      return;
    }
    const { widthPx, heightPx } = tile.view;
    const prefix = `${String(tile.gen.id)}:${tile.key}`;
    let fresh = false;
    if (tile.base === null) {
      tile.base = pool.acquire(`${prefix}:b`, widthPx, heightPx);
      if (tile.base !== null) byPoolKey.set(tile.base.key, tile);
      tile.needsBase = true;
      fresh = true;
    }
    if (tile.ink === null) {
      tile.ink = pool.acquire(`${prefix}:i`, widthPx, heightPx);
      if (tile.ink !== null) byPoolKey.set(tile.ink.key, tile);
      tile.needsInk = true;
      fresh = true;
    }
    if (tile.base === null || tile.ink === null) {
      // Over the size limit or out of pool space: the page shows its paper colour here.
      forget(tile);
      return;
    }
    if (fresh) tile.placed = false;
    try {
      if (tile.needsBase) renderer.renderBase(tile.base.ctx, tile.view, src);
      if (tile.needsInk) renderer.renderInk(tile.ink.ctx, tile.view, src);
    } catch (err) {
      console.error('[engine] tile render failed', err);
    }
    tile.needsBase = false;
    tile.needsInk = false;
    tile.state = 'drawn';
    pool.touch(tile.base.key);
    pool.touch(tile.ink.key);
    if (tile.gen === current || tile.gen === under) place(tile);
    if (tile.gen === pending) maybePromote();
    if (tile.gen === current) hideUnderIfSharp();
    settleWaiters();
  }

  function genReady(gen: Generation<C>): boolean {
    for (const key of gen.visible) {
      const tile = gen.tiles.get(key);
      if (tile?.state !== 'drawn') return false;
    }
    return true;
  }

  function maybePromote(): void {
    if (pending === null || !genReady(pending)) return;
    const next = pending;
    pending = null;
    const old = current;
    current = next;
    next.attached = true;
    for (const tile of next.tiles.values()) if (tile.state === 'drawn') place(tile);
    if (old !== null) dropGen(old);
    hideUnder();
  }

  /** A zoom that ends where it began has no swap to take the coarse layer off; the sharp tiles being whole does. */
  function hideUnderIfSharp(): void {
    if (!underShown || !cameraSettled || pending !== null || current === null) return;
    if (current.scale === cameraScale && genReady(current)) hideUnder();
  }

  function showUnder(): void {
    if (underShown || under === null) return;
    underShown = true;
    for (const tile of under.tiles.values()) if (tile.state === 'drawn') place(tile);
  }

  /** Takes the coarse layer off screen; its canvases stay for the next zoom-out. */
  function hideUnder(): void {
    if (!underShown || under === null) return;
    underShown = false;
    under.visible = new Set();
    for (const tile of under.tiles.values()) unplace(tile);
  }

  function settleWaiters(): void {
    if (waiters.length === 0) return;
    if (current !== null && pending === null && !genReady(current)) return;
    if (pending !== null) return;
    const ready = waiters;
    waiters = [];
    for (const w of ready) w();
  }

  /**
   * What a generation may start for this view: everything at its own scale; only visible tiles while the camera has
   * another zoom; nothing (`keep` its tiles) once a sharp generation is rendering, or when far too fine for the view.
   */
  function coverMode(gen: Generation<C>, scale: number): 'all' | 'visible' | 'keep' {
    if (gen.scale === scale) return 'all';
    return pending !== null || gen.scale > scale * STALE_FILL_LIMIT ? 'keep' : 'visible';
  }

  /** Creates and orders the tiles `view` wants; `true` when one meeting the viewport is not on screen yet. */
  function cover(
    gen: Generation<C>,
    view: TileViewport,
    mode: 'all' | 'visible' | 'keep',
  ): boolean {
    let hole = false;
    // Tiles never drawn are dropped, not left queued ahead of the sharp ones.
    if (mode === 'keep') {
      for (const tile of [...gen.tiles.values()]) {
        if (tile.state === 'queued' && !tile.placed) forget(tile);
      }
    }
    const visible = new Set<string>();
    for (const page of view.pages) {
      const snapX = page.origin !== undefined ? pageSnapOffsetPx(page.origin.x, gen.scale) : 0;
      const snapY = page.origin !== undefined ? pageSnapOffsetPx(page.origin.y, gen.scale) : 0;
      for (const [rect, lane] of [
        [page.visible, 'visible'],
        [page.margin, 'prefetch'],
      ] as const) {
        if (rect === null) continue;
        const range = tileRange(rect, page.size, gen.scale);
        if (range === null) continue;
        for (let row = range.r0; row <= range.r1; row++) {
          for (let col = range.c0; col <= range.c1; col++) {
            const key = `${page.pageId}:${String(col)}:${String(row)}`;
            if (lane === 'prefetch' && visible.has(key)) continue;
            let tile = gen.tiles.get(key);
            if (lane === 'visible' && tile?.placed !== true) hole = true;
            if (tile === undefined) {
              if (mode === 'keep' || (mode === 'visible' && lane === 'prefetch')) continue;
              tile = {
                key,
                pageId: page.pageId,
                view: tileView(page.pageId, page.size, gen, col, row),
                gen,
                state: 'queued',
                needsBase: true,
                needsInk: true,
                priority: lane,
                base: null,
                ink: null,
                snapX,
                snapY,
                placed: false,
              };
              gen.tiles.set(key, tile);
              if (lane === 'visible') visible.add(key);
              enqueue(tile, lane);
            } else {
              if (lane === 'visible') visible.add(key);
              if (tile.snapX !== snapX || tile.snapY !== snapY) {
                tile.snapX = snapX;
                tile.snapY = snapY;
                if (tile.placed) {
                  tile.placed = false;
                  place(tile);
                }
              }
              if (tile.state === 'queued' && tile.priority !== lane) enqueue(tile, lane);
              if (tile.base !== null) pool.touch(tile.base.key);
              if (tile.ink !== null) pool.touch(tile.ink.key);
            }
          }
        }
      }
    }
    gen.visible = visible;
    return hole;
  }

  function update(view: TileViewport): void {
    if (destroyed) return;
    const scale = view.zoom * view.dpr;
    if (!(scale > 0) || !Number.isFinite(scale)) return;
    cameraScale = scale;
    cameraSettled = view.settled;
    if (current === null) {
      current = makeGen(view.zoom, view.dpr);
      current.attached = true;
    } else if (view.settled && current.scale !== scale) {
      if (pending?.scale !== scale) {
        if (pending !== null) dropGen(pending);
        pending = makeGen(view.zoom, view.dpr);
      }
    }
    if (pending !== null && pending.scale !== scale) {
      // Zoomed again before the swap (or back to the shown scale): the pending generation is obsolete.
      dropGen(pending);
      pending = null;
    }
    // First: coarse tiles a gesture still needs queue ahead of old-scale ones.
    updateUnder(current, view, scale);
    const hole = cover(current, view, coverMode(current, scale));
    // Only where the old scale has run out: the layer costs the compositor its canvases while on screen.
    if (hole && current.scale > scale) showUnder();
    if (pending !== null) {
      cover(pending, view, 'all');
      maybePromote();
    }
    hideUnderIfSharp();
    settleWaiters();
  }

  function updateUnder(shown: Generation<C>, view: TileViewport, scale: number): void {
    // 1 device px per pt at most: a few canvases a page, soft when seen but never bare paper.
    const make = (s: number): Generation<C> => makeGen(Math.min(1, s / 2) / view.dpr, view.dpr);
    if (view.settled) {
      if (view.pages.some(outrunsMargin)) {
        // Made again when the camera has zoomed far enough in for a finer one.
        if (under !== null && under.scale < Math.min(1, scale / 2) * 0.99) {
          dropGen(under);
          under = null;
          underShown = false;
        }
        under ??= make(scale);
        cover(under, wholePages(view, false), 'all');
      }
    } else if (underShown || shown.scale > scale * UNDER_RATIO) {
      under ??= make(shown.scale);
      cover(under, wholePages(view, true), 'visible');
    }
  }

  function grow(rect: Rect, scale: number): Rect {
    const d = 1 / scale;
    return { x: rect.x - d, y: rect.y - d, w: rect.w + 2 * d, h: rect.h + 2 * d };
  }

  function gens(): Generation<C>[] {
    const out: Generation<C>[] = [];
    if (current !== null) out.push(current);
    if (pending !== null) out.push(pending);
    if (under !== null) out.push(under);
    return out;
  }

  return {
    update,
    invalidate(pageId, rect, layers = 'both') {
      for (const gen of gens()) {
        const r = rect === null ? null : grow(rect, gen.scale);
        for (const tile of gen.tiles.values()) {
          if (tile.pageId !== pageId) continue;
          if (r !== null && !meets(tile.view.rect, r)) continue;
          if (layers !== 'ink') tile.needsBase = true;
          if (layers !== 'base') tile.needsInk = true;
          enqueue(tile, gen.visible.has(tile.key) ? 'visible' : 'prefetch');
        }
      }
    },
    append(pageId, strokes) {
      if (strokes.length === 0) return;
      const src = deps.source(pageId);
      if (src === null) return;
      const pens = strokes.filter((s) => !s.highlighter);
      // region C6
      // A filled shape is a pen for the ink layer and, for its fill, a base-layer mark like a highlighter (C6 item 3).
      const marks = strokes.filter((s) => s.highlighter || s.filled);
      // endregion C6
      for (const gen of gens()) {
        for (const tile of gen.tiles.values()) {
          // A queued redraw keeps its canvases, on screen or not, and may repaint the base alone: draw the contact's
          // commit on them now, so no gap shows when the wet layer clears or the tile comes on screen.
          if (tile.pageId !== pageId) continue;
          if (tile.ink !== null && pens.some((s) => strokeMeets(s, tile.view.rect))) {
            renderer.appendInk(tile.ink.ctx, tile.view, src, pens);
          }
          if (tile.base !== null && marks.some((s) => strokeMeets(s, tile.view.rect))) {
            if (gen === current) renderer.renderBase(tile.base.ctx, tile.view, src);
            else {
              tile.needsBase = true;
              enqueue(tile, gen.visible.has(tile.key) ? 'visible' : 'prefetch');
            }
          }
        }
      }
    },
    dropPage(pageId) {
      for (const gen of gens()) {
        for (const tile of [...gen.tiles.values()]) if (tile.pageId === pageId) forget(tile);
      }
      maybePromote();
      settleWaiters();
    },
    whenVisibleDrawn() {
      if (destroyed) return Promise.resolve();
      return new Promise<void>((resolve) => {
        waiters.push(resolve);
        settleWaiters();
      });
    },
    pendingVisible() {
      let n = 0;
      for (const gen of gens()) {
        if (gen === under) continue;
        for (const key of gen.visible) if (gen.tiles.get(key)?.state !== 'drawn') n++;
      }
      return n;
    },
    scale() {
      return current?.scale ?? 0;
    },
    bytes() {
      return pool.bytes;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      abort.abort();
      unEvict();
      for (const gen of gens()) dropGen(gen);
      current = null;
      pending = null;
      under = null;
      underShown = false;
      queues.visible.clear();
      queues.prefetch.clear();
      const ready = waiters;
      waiters = [];
      for (const w of ready) w();
    },
  };
}
