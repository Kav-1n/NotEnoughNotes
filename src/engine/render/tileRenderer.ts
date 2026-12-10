/**
 * The main-thread `TileRenderer` (ADR-0002 §6). Base tiles: paper/template → PDF (both the `PageBackground`) →
 * canvas items in z-order → highlighter strokes (drawn opaque into the shared scratch, composited once with B1a
 * `highlighterComposite`). Ink tiles: pen strokes in z-order. A worker/OffscreenCanvas renderer can replace this
 * behind the same interface later.
 *
 * Every draw happens in page pt: the context is set to `setTransform(scale, 0, 0, scale, ox − rect.x·scale,
 * oy − rect.y·scale)` and clipped to the tile, where (`ox`, `oy`) is the tile's device-px origin inside the target
 * canvas (0, 0 for a tile canvas; chunk offsets for `renderPageToCanvas`).
 */
import { splitInkHex } from '@/ink';
import type { ItemRecord } from '@/model';
import type { Rect } from '@/lib/pure/geometry';
import type { IndexedStroke } from '../spatial/strokeIndex';
import type { Ctx2D, ItemEnv, ItemKind, PageBackground, PageRecord, TileView } from '../types';
import type { HighlighterScratch } from './highlighterScratch';
import { fillPath, inkColor, type CachedPath, type InkTone } from './path2dCache';
// region C6
import { fillComposite } from '@/ink';
// endregion C6

/** One canvas-layer item with its kind, in z-order. */
export interface CanvasItem {
  readonly item: ItemRecord;
  readonly kind: ItemKind;
}

/** Everything a tile render reads about one page. */
export interface TileSource {
  readonly pageId: string;
  readonly page: PageRecord;
  /** The page tone for colours and the highlighter composite (`unknown` already mapped to light). */
  readonly tone: InkTone;
  /** The dark paper surface (`#RRGGBB`) for adaptive ink on dark paper, when known. */
  readonly darkPaperHex?: string;
  readonly background: PageBackground | null;
  /** Indexed strokes meeting `rect` (page pt), bottom first. */
  strokes(rect: Rect): readonly IndexedStroke[];
  path(stroke: IndexedStroke): CachedPath | null;
  /** Canvas-layer items meeting `rect`, bottom first. */
  canvasItems(rect: Rect): readonly CanvasItem[];
  readonly itemEnv: ItemEnv | null;
  /** Ids hidden from tiles while B3s's selection draws them (`excludeFromTiles`). */
  isExcluded(id: string): boolean;
}

export type RenderResult = 'done' | 'pending';

/** Device-px origin of the tile inside the target canvas. */
export interface TileOffset {
  readonly x: number;
  readonly y: number;
}

export interface TileRenderer {
  /** Clears and draws the base layer; `pending` when the background or an item will finish later. */
  renderBase(ctx: Ctx2D, tile: TileView, src: TileSource, at?: TileOffset): RenderResult;
  /** Clears and draws the ink layer. */
  renderInk(ctx: Ctx2D, tile: TileView, src: TileSource, at?: TileOffset): void;
  /** Draws `strokes` on top of the existing ink layer without clearing (the local commit path). */
  appendInk(
    ctx: Ctx2D,
    tile: TileView,
    src: TileSource,
    strokes: readonly IndexedStroke[],
    at?: TileOffset,
  ): void;
  destroy(): void;
}

const ORIGIN: TileOffset = { x: 0, y: 0 };

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function boxMeets(s: IndexedStroke, r: Rect): boolean {
  return s.minX < r.x + r.w && r.x < s.maxX && s.minY < r.y + r.h && r.y < s.maxY;
}

/** Sets the page-pt transform and clips to the tile's device-px box. */
function enter(ctx: Ctx2D, tile: TileView, at: TileOffset): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(at.x, at.y, tile.widthPx, tile.heightPx);
  ctx.clip();
  const s = tile.scale;
  ctx.setTransform(s, 0, 0, s, at.x - tile.rect.x * s, at.y - tile.rect.y * s);
}

function clearTile(ctx: Ctx2D, tile: TileView, at: TileOffset): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(at.x, at.y, tile.widthPx, tile.heightPx);
  ctx.restore();
}

function drawStroke(ctx: Ctx2D, src: TileSource, s: IndexedStroke, color: string): void {
  const cached = src.path(s);
  if (cached !== null) fillPath(ctx, cached.path, color);
}

export function createTileRenderer(scratch: HighlighterScratch | null): TileRenderer {
  function drawInk(
    ctx: Ctx2D,
    tile: TileView,
    src: TileSource,
    strokes: readonly IndexedStroke[],
    at: TileOffset,
  ): void {
    enter(ctx, tile, at);
    try {
      for (const s of strokes) {
        if (s.highlighter || src.isExcluded(s.id)) continue;
        drawStroke(
          ctx,
          src,
          s,
          inkColor(s.data.style.color, s.data.tool, src.tone, src.darkPaperHex),
        );
      }
    } finally {
      ctx.restore();
    }
  }

  function drawHighlighters(
    ctx: Ctx2D,
    tile: TileView,
    src: TileSource,
    strokes: readonly IndexedStroke[],
    at: TileOffset,
  ): void {
    const marks = strokes.filter((s) => s.highlighter && !src.isExcluded(s.id));
    if (marks.length === 0 || scratch === null) return;
    const sctx = scratch.begin(tile.widthPx, tile.heightPx);
    if (sctx === null) return;
    const s = tile.scale;
    sctx.save();
    sctx.beginPath();
    sctx.rect(0, 0, tile.widthPx, tile.heightPx);
    sctx.clip();
    sctx.setTransform(s, 0, 0, s, -tile.rect.x * s, -tile.rect.y * s);
    for (const m of marks) {
      // Opaque in the scratch so overlaps never darken; the composite applies the one shared alpha.
      const color = inkColor(m.data.style.color, m.data.tool, src.tone, src.darkPaperHex);
      drawStroke(sctx, src, m, splitInkHex(color).rgb);
    }
    sctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.rect(at.x, at.y, tile.widthPx, tile.heightPx);
    ctx.clip();
    scratch.composite(ctx, at.x, at.y, tile.widthPx, tile.heightPx, src.tone);
    ctx.restore();
  }

  return {
    renderBase(ctx, tile, src, at = ORIGIN) {
      clearTile(ctx, tile, at);
      let result: RenderResult = 'done';
      enter(ctx, tile, at);
      try {
        if (src.background !== null) {
          ctx.save();
          try {
            if (src.background.render(ctx, src.page, tile) === 'pending') result = 'pending';
          } catch (err) {
            console.error('[engine] background render failed', err);
          } finally {
            ctx.restore();
          }
        }
        const env = src.itemEnv;
        if (env !== null) {
          for (const { item, kind } of src.canvasItems(tile.rect)) {
            if (kind.render === undefined || src.isExcluded(item.id)) continue;
            if (!intersects(kind.bounds(item), tile.rect)) continue;
            ctx.save();
            try {
              if (kind.render(ctx, item, tile, env) === 'pending') result = 'pending';
            } catch (err) {
              console.error(`[engine] item render failed (${kind.kind})`, err);
            } finally {
              ctx.restore();
            }
          }
        }
        // region C6
        // Shape fills (C6 item 3; ADR-0002 §6 amended): after canvas items, before the highlighter, in z order, in
        // the resolved ink colour under `fillComposite`. Each fill composites on its own, so overlapping fills stack.
        for (const s of src.strokes(tile.rect)) {
          if (!s.filled || src.isExcluded(s.id)) continue;
          const fill = src.path(s)?.fill;
          if (fill === undefined) continue;
          const color = inkColor(s.data.style.color, s.data.tool, src.tone, src.darkPaperHex);
          const spec = fillComposite(src.tone, color);
          ctx.save();
          ctx.globalCompositeOperation = spec.blend;
          ctx.globalAlpha = spec.alpha;
          fillPath(ctx, fill, splitInkHex(color).rgb);
          ctx.restore();
        }
        // endregion C6
      } finally {
        ctx.restore();
      }
      drawHighlighters(ctx, tile, src, src.strokes(tile.rect), at);
      return result;
    },
    renderInk(ctx, tile, src, at = ORIGIN) {
      clearTile(ctx, tile, at);
      drawInk(ctx, tile, src, src.strokes(tile.rect), at);
    },
    appendInk(ctx, tile, src, strokes, at = ORIGIN) {
      drawInk(
        ctx,
        tile,
        src,
        strokes.filter((s) => boxMeets(s, tile.rect)),
        at,
      );
    },
    destroy() {
      scratch?.destroy();
    },
  };
}
