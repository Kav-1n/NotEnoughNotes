/**
 * Render-a-page seam (B1b item 23, ADR-0002 §6 thumbnails): draws one whole page into a caller's context with the same
 * layer renderers the tiles use, so thumbnails and exports look exactly like the editor. The page is drawn from the
 * context's device-px origin at `zoom × dpr` device px per pt, in 512 px chunks so the shared highlighter scratch
 * composite stays per-chunk like a tile.
 */
import type { PageAccessor } from '@/model';
import { createStrokeIndex } from '../spatial/strokeIndex';
import type {
  Ctx2D,
  FlatPainter,
  ItemEnv,
  ItemKindRegistry,
  PageBackground,
  PageRecord,
  TileView,
} from '../types';
import type { HighlighterScratch } from './highlighterScratch';
import { layerItems } from './items';
import {
  browserPathFactory,
  createPath2DCache,
  type InkTone,
  type PathFactory,
} from './path2dCache';
import { createTileRenderer, type RenderResult, type TileSource } from './tileRenderer';

export const RENDER_CHUNK_PX = 512;

export interface RenderPageEnv {
  /** The open page document; `null` renders the background only (a page never edited has no document content). */
  readonly accessor: PageAccessor | null;
  readonly background: PageBackground | null;
  /** Item kinds for canvas-layer items; omitted: items are skipped. */
  readonly items?: Pick<ItemKindRegistry, 'get'>;
  readonly itemEnv?: ItemEnv;
  /** Device px per CSS px (default 1). */
  readonly dpr?: number;
  /** Paper tone for ink colours; default from `background.tone(page)` (`unknown` → light). */
  readonly tone?: InkTone;
  readonly darkPaperHex?: string;
  readonly makePath?: PathFactory;
  /** Highlighter scratch; without one, highlighter strokes are skipped. */
  readonly scratch?: HighlighterScratch | null;
  /**
   * Prepared flat renders of DOM-layer items by id (`ItemKind.flatRender`, C2b), drawn over the ink in item order as
   * the DOM layer sits over the tiles. Only `SelectionApi.renderSelection` passes them; without, DOM items are skipped.
   */
  readonly flat?: ReadonlyMap<string, FlatPainter>;
}

/** Device-px size of a page rendered at `zoom × dpr`. */
export function renderedPageSize(
  page: PageRecord,
  zoom: number,
  dpr = 1,
): { widthPx: number; heightPx: number } {
  const s = zoom * dpr;
  return {
    widthPx: Math.max(1, Math.ceil(page.size.w * s)),
    heightPx: Math.max(1, Math.ceil(page.size.h * s)),
  };
}

/** Draws `page` (base layer, then ink layer) into `ctx`; `pending` when a background or item finishes later. */
export function renderPageToCanvas(
  ctx: Ctx2D,
  page: PageRecord,
  zoom: number,
  env: RenderPageEnv,
): RenderResult {
  const dpr = env.dpr ?? 1;
  const scale = zoom * dpr;
  if (!(scale > 0) || !Number.isFinite(scale)) return 'done';
  const index = createStrokeIndex();
  const accessor = env.accessor;
  if (accessor !== null) {
    for (const id of accessor.strokeIds()) {
      const bytes = accessor.stroke(id);
      if (bytes !== null) index.upsert(id, bytes);
    }
  }
  const paths = createPath2DCache(env.makePath ?? browserPathFactory);
  const split =
    accessor !== null && env.items !== undefined ? layerItems(accessor.items(), env.items) : null;
  const canvasItems = split?.canvas ?? [];
  const tone: InkTone =
    env.tone ??
    (env.background !== null && env.background.tone(page) === 'dark' ? 'dark' : 'light');
  const src: TileSource = {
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
  // The scratch belongs to the caller; this renderer must not destroy it.
  const renderer = createTileRenderer(env.scratch ?? null);
  const { widthPx, heightPx } = renderedPageSize(page, zoom, dpr);
  let result: RenderResult = 'done';
  for (let y = 0; y < heightPx; y += RENDER_CHUNK_PX) {
    for (let x = 0; x < widthPx; x += RENDER_CHUNK_PX) {
      const w = Math.min(RENDER_CHUNK_PX, widthPx - x);
      const h = Math.min(RENDER_CHUNK_PX, heightPx - y);
      const tile: TileView = {
        pageId: page.id,
        rect: { x: x / scale, y: y / scale, w: w / scale, h: h / scale },
        zoom,
        dpr,
        scale,
        widthPx: w,
        heightPx: h,
      };
      if (renderer.renderBase(ctx, tile, src, { x, y }) === 'pending') result = 'pending';
      // Ink is drawn over the base in the same context (tiles keep two canvases; a flat render has one).
      renderer.appendInk(ctx, tile, src, index.search(tile.rect), { x, y });
    }
  }
  paths.clear();
  index.clear();
  const flat = env.flat;
  if (flat !== undefined && flat.size > 0 && split !== null) {
    for (const { item } of split.dom) {
      const paint = flat.get(item.id);
      if (paint === undefined) continue;
      ctx.save();
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      try {
        paint(ctx);
      } finally {
        ctx.restore();
      }
    }
  }
  return result;
}
