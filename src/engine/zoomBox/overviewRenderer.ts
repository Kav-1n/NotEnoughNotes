/**
 * Resumable, chunk-sliced overview renderer for Zoom Box (INK-8; ruling 8).
 *
 * Composes B1b's `renderPage.ts`, `strokeIndex.ts`, `path2dCache.ts`, `tileRenderer.ts`, and
 * `items.ts` exports unedited:
 * - Keeps one `StrokeIndex` and `Path2DCache` across renders for the current page, re-decoding
 *   only the stroke ids named by `PageChange` (`upsert`, `remove`).
 * - Rebuilds the index in deadline-bounded slices on a page switch.
 * - Draws one `RENDER_CHUNK_PX` chunk per `step(deadline)` into an offscreen context and invokes
 *   `onCommit(result)` once at the end so the visible canvas is updated in a single blit.
 */
import type { PageAccessor } from '@/model';
import { layerItems } from '../render/items';
import {
  browserPathFactory,
  createPath2DCache,
  type InkTone,
  type Path2DCache,
  type PathFactory,
} from '../render/path2dCache';
import { RENDER_CHUNK_PX, renderedPageSize, type RenderPageEnv } from '../render/renderPage';
import { createTileRenderer, type RenderResult, type TileSource } from '../render/tileRenderer';
import { createStrokeIndex, type StrokeIndex } from '../spatial/strokeIndex';
import type { Ctx2D, PageRecord, TileView } from '../types';

export interface OverviewDeadline {
  timeRemaining(): number;
}

export interface OverviewStrokeChange {
  readonly upsert: readonly string[];
  readonly remove: readonly string[];
}

export interface OverviewRenderJob {
  /** Executes one bounded slice; returns `true` while work remains, `false` when done. */
  step(deadline: OverviewDeadline): boolean;
  /** Latest render result (`'pending'` if any background/item chunk returned `'pending'`). */
  readonly result: RenderResult;
}

export interface OverviewRenderer {
  /** Switches to `pageId`, queuing a sliced index rebuild if the page changed. */
  setPage(pageId: string | null, accessor: PageAccessor | null): void;
  /** Clears cached page state so the next open starts a fresh sliced index rebuild (m1). */
  reset(): void;
  /** Records incremental stroke changes for `pageId` so only changed ids are re-decoded. */
  applyChange(pageId: string, change: OverviewStrokeChange): void;
  /**
   * Starts a resumable render job that draws into `offscreenCtx` one `RENDER_CHUNK_PX` chunk per
   * step and calls `onCommit(result)` once when all chunks are complete.
   */
  startJob(
    offscreenCtx: Ctx2D,
    page: PageRecord,
    zoom: number,
    env: RenderPageEnv,
    onCommit?: (result: RenderResult) => void,
  ): OverviewRenderJob;
  destroy(): void;
}

/** Minimum remaining budget (ms) before yielding during stroke-index decoding slices. */
const DECODE_YIELD_MS = 1.5;
/** Number of strokes decoded between deadline checks so each slice stays well below 8 ms. */
const DECODE_CHECK_BATCH = 4;

export function createOverviewRenderer(makePath?: PathFactory): OverviewRenderer {
  const index: StrokeIndex = createStrokeIndex();
  const paths: Path2DCache = createPath2DCache(makePath ?? browserPathFactory);
  let currentPageId: string | null = null;
  let rebuildIds: string[] = [];
  let rebuildCursor = 0;
  const pendingUpserts = new Set<string>();
  const pendingRemoves = new Set<string>();
  let changeEpoch = 0;

  function resetForPage(pageId: string | null, accessor: PageAccessor | null): void {
    index.clear();
    paths.clear();
    pendingUpserts.clear();
    pendingRemoves.clear();
    currentPageId = pageId;
    rebuildIds = accessor !== null ? [...accessor.strokeIds()] : [];
    rebuildCursor = 0;
    changeEpoch += 1;
  }

  function decodeOne(id: string, accessor: PageAccessor | null): void {
    if (accessor === null) {
      index.remove(id);
      return;
    }
    const bytes = accessor.stroke(id);
    if (bytes !== null) {
      index.upsert(id, bytes);
    } else {
      index.remove(id);
    }
  }

  function drainDecodeSlice(accessor: PageAccessor | null, deadline: OverviewDeadline): boolean {
    if (pendingRemoves.size > 0) {
      for (const id of pendingRemoves) {
        index.remove(id);
      }
      pendingRemoves.clear();
    }

    let decoded = 0;
    while (rebuildCursor < rebuildIds.length) {
      const id = rebuildIds[rebuildCursor++];
      if (id !== undefined) {
        decodeOne(id, accessor);
        pendingUpserts.delete(id);
        decoded += 1;
      }
      if (decoded % DECODE_CHECK_BATCH === 0 && deadline.timeRemaining() <= DECODE_YIELD_MS) {
        return true;
      }
    }
    if (rebuildIds.length > 0 && rebuildCursor >= rebuildIds.length) {
      rebuildIds = [];
      rebuildCursor = 0;
    }

    if (pendingUpserts.size > 0) {
      for (const id of pendingUpserts) {
        pendingUpserts.delete(id);
        decodeOne(id, accessor);
        decoded += 1;
        if (
          pendingUpserts.size > 0 &&
          decoded % DECODE_CHECK_BATCH === 0 &&
          deadline.timeRemaining() <= DECODE_YIELD_MS
        ) {
          return true;
        }
      }
    }

    return false;
  }

  return {
    setPage(pageId, accessor) {
      if (pageId === currentPageId) return;
      resetForPage(pageId, accessor);
    },

    reset() {
      resetForPage(null, null);
    },

    applyChange(pageId, change) {
      if (pageId !== currentPageId) return;
      for (const id of change.remove) {
        pendingUpserts.delete(id);
        pendingRemoves.add(id);
      }
      for (const id of change.upsert) {
        pendingRemoves.delete(id);
        pendingUpserts.add(id);
      }
      if (change.remove.length > 0 || change.upsert.length > 0) {
        changeEpoch += 1;
      }
    },

    startJob(offscreenCtx, page, zoom, env, onCommit) {
      if (page.id !== currentPageId) {
        resetForPage(page.id, env.accessor);
      }
      const dpr = env.dpr ?? 1;
      const scale = zoom * dpr;
      const validScale = scale > 0 && Number.isFinite(scale);
      const { widthPx, heightPx } = validScale
        ? renderedPageSize(page, zoom, dpr)
        : { widthPx: 0, heightPx: 0 };

      const chunks: { x: number; y: number; w: number; h: number }[] = [];
      if (validScale) {
        for (let y = 0; y < heightPx; y += RENDER_CHUNK_PX) {
          for (let x = 0; x < widthPx; x += RENDER_CHUNK_PX) {
            chunks.push({
              x,
              y,
              w: Math.min(RENDER_CHUNK_PX, widthPx - x),
              h: Math.min(RENDER_CHUNK_PX, heightPx - y),
            });
          }
        }
      }

      const renderer = createTileRenderer(env.scratch ?? null);
      const tone: InkTone =
        env.tone ??
        (env.background !== null && env.background.tone(page) === 'dark' ? 'dark' : 'light');

      let chunkIdx = 0;
      let startedEpoch = changeEpoch;
      let result: RenderResult = 'done';
      let done = false;
      let chunkStrokes: ReturnType<StrokeIndex['search']> | null = null;
      let warmCursor = 0;

      function buildSource(): TileSource {
        const canvasItems =
          env.accessor !== null && env.items !== undefined
            ? layerItems(env.accessor.items(), env.items).canvas
            : [];
        return {
          pageId: page.id,
          page,
          tone,
          ...(env.darkPaperHex !== undefined ? { darkPaperHex: env.darkPaperHex } : {}),
          background: env.background,
          strokes: (rect) => index.search(rect),
          path: (s) => paths.get(page.id, s.id, s.data, s.bounds, () => index.outline(s.id)),
          canvasItems: () => canvasItems,
          itemEnv: env.itemEnv ?? null,
          isExcluded: () => false,
        };
      }

      let src: TileSource | null = null;

      return {
        get result() {
          return result;
        },
        step(deadline) {
          if (done) return false;
          if (!validScale) {
            done = true;
            onCommit?.('done');
            return false;
          }

          // If a PageChange arrived mid-job, drain it and restart chunk rendering from chunk 0
          // so the final offscreen image matches a fresh render.
          if (changeEpoch !== startedEpoch) {
            startedEpoch = changeEpoch;
            chunkIdx = 0;
            chunkStrokes = null;
            warmCursor = 0;
            result = 'done';
            src = null;
          }

          const moreDecode = drainDecodeSlice(env.accessor, deadline);
          if (moreDecode) {
            return true;
          }

          if (chunkIdx < chunks.length) {
            src ??= buildSource();
            const chunk = chunks[chunkIdx];
            if (chunk !== undefined) {
              const tile: TileView = {
                pageId: page.id,
                rect: {
                  x: chunk.x / scale,
                  y: chunk.y / scale,
                  w: chunk.w / scale,
                  h: chunk.h / scale,
                },
                zoom,
                dpr,
                scale,
                widthPx: chunk.w,
                heightPx: chunk.h,
              };
              if (chunkStrokes === null) {
                chunkStrokes = index.search(tile.rect);
                warmCursor = 0;
              }
              // Pre-warm outlines & Path2D entries in deadline-bounded slices so each slice stays <= 8 ms.
              let warmed = 0;
              while (warmCursor < chunkStrokes.length) {
                const s = chunkStrokes[warmCursor++];
                if (s !== undefined) {
                  src.path(s);
                  warmed += 1;
                }
                if (
                  warmCursor < chunkStrokes.length &&
                  warmed % 2 === 0 &&
                  deadline.timeRemaining() <= DECODE_YIELD_MS
                ) {
                  return true;
                }
              }
              if (
                renderer.renderBase(offscreenCtx, tile, src, { x: chunk.x, y: chunk.y }) ===
                'pending'
              ) {
                result = 'pending';
              }
              renderer.appendInk(offscreenCtx, tile, src, chunkStrokes, {
                x: chunk.x,
                y: chunk.y,
              });
            }
            chunkIdx += 1;
            chunkStrokes = null;
            warmCursor = 0;
            if (chunkIdx < chunks.length) {
              return true;
            }
          }

          done = true;
          onCommit?.(result);
          return false;
        },
      };
    },

    destroy() {
      index.clear();
      paths.clear();
      pendingUpserts.clear();
      pendingRemoves.clear();
      rebuildIds = [];
      rebuildCursor = 0;
      currentPageId = null;
    },
  };
}
