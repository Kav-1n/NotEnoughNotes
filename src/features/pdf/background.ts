/**
 * The `'pdf'` page background (B7 item 4): the page's paper, the PDF page's raster on top (never inverted or tinted)
 * and B4's `+50 %` margin extension. One instance per engine (and per B4 thumbnail render); all share the raster
 * service, so a page drawn by the editor is already cached for its thumbnail and the other way round.
 */
import type { BackgroundEnv, BackgroundFactory, PageBackground, PageRecord } from '@/engine';
import {
  getPageMarginGeometry,
  paperTokensFor,
  paperTone,
  renderMarginExtension,
} from '@/features/templates';
import type { RasterOwner, RasterService, RasterTarget } from './raster';

/** Where `page.pdf` draws: the page's base area (left of an extended margin), from the top-left corner. */
export function pdfTargetOf(page: PageRecord): RasterTarget | null {
  const pdf = page.pdf;
  if (pdf === undefined) return null;
  const geometry = getPageMarginGeometry(page);
  return {
    pageId: page.id,
    hash: pdf.blob,
    pageIndex: pdf.pageIndex,
    rotation: pdf.rotation,
    widthPt: geometry.baseWidthPt,
    heightPt: geometry.heightPt,
  };
}

export function createPdfBackgroundFactory(raster: RasterService): BackgroundFactory {
  return {
    create(env: BackgroundEnv): PageBackground {
      const owner: RasterOwner = {
        attached: true,
        invalidate(pageId) {
          env.invalidate(pageId);
        },
      };
      return {
        render(ctx, page, tile) {
          // The neutral fill that shows while the PDF renders or its blob downloads (ARCH §8).
          ctx.save();
          ctx.fillStyle = paperTokensFor(page.paper).surface;
          ctx.fillRect(tile.rect.x, tile.rect.y, tile.rect.w, tile.rect.h);
          ctx.restore();
          const target = pdfTargetOf(page);
          const status = target === null ? 'done' : raster.draw(ctx, target, tile, owner);
          renderMarginExtension(ctx, page, tile);
          return status;
        },
        tone(page) {
          const pdf = page.pdf;
          if (pdf === undefined) return paperTone(page.paper);
          return raster.tone({ hash: pdf.blob, pageIndex: pdf.pageIndex });
        },
        release(pageId) {
          raster.release(owner, pageId);
        },
        destroy() {
          raster.detach(owner);
        },
      };
    },
  };
}
