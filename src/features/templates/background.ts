import type {
  BackgroundEnv,
  BackgroundFactory,
  Ctx2D,
  PageBackground,
  PageRecord,
  PageTone,
  TileView,
} from '@/engine';
import type { BlobStore } from '@/storage';
import { paperTokensFor, paperTone } from './paper';
import {
  createCanvasPathSink,
  parseTemplateSpec,
  renderProceduralTemplate,
  type CustomTemplateSpec,
} from './procedural';
import { getPageMarginGeometry, renderMarginExtension } from './sizes';

export interface TemplateBackgroundDeps {
  readonly blobStore: BlobStore;
}

interface CachedBitmapEntry {
  readonly status: 'loading' | 'ready' | 'failed';
  readonly bitmap?: ImageBitmap;
}

/**
 * Creates the `'template'` `BackgroundFactory` registered at composition step 4 (N3).
 * Renders decoupled D1 papers, 8 procedural vector templates, custom template blobs,
 * and the `+50%` right-margin divider. Pages with `page.pdf !== undefined` are left to B7's `'pdf'` background.
 */
export function createTemplateBackgroundFactory(deps: TemplateBackgroundDeps): BackgroundFactory {
  return {
    create(env: BackgroundEnv): PageBackground {
      const bitmaps = new Map<string, CachedBitmapEntry>();
      const pageBlobs = new Map<string, string>();
      let destroyed = false;

      const ensureCustomBitmap = (pageId: string, spec: CustomTemplateSpec): CachedBitmapEntry => {
        pageBlobs.set(pageId, spec.blob);
        const existing = bitmaps.get(spec.blob);
        if (existing) return existing;

        const loading: CachedBitmapEntry = { status: 'loading' };
        bitmaps.set(spec.blob, loading);

        void (async () => {
          try {
            const blob = await deps.blobStore.get(spec.blob);
            if (destroyed) return;
            if (!blob || typeof globalThis.createImageBitmap !== 'function') {
              bitmaps.set(spec.blob, { status: 'failed' });
              env.invalidate(pageId);
              return;
            }
            const bitmap = await globalThis.createImageBitmap(blob);
            // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- async gap may destroy background before decode resolves
            if (destroyed) {
              bitmap.close();
              return;
            }
            bitmaps.set(spec.blob, { status: 'ready', bitmap });
            env.invalidate(pageId);
          } catch {
            if (!destroyed) {
              bitmaps.set(spec.blob, { status: 'failed' });
              env.invalidate(pageId);
            }
          }
        })();

        return loading;
      };

      return {
        render(ctx: Ctx2D, page: PageRecord, tile: TileView): 'done' | 'pending' {
          const spec = parseTemplateSpec(page.template);

          if (spec.kind === 'custom') {
            const tokens = paperTokensFor(page.paper);
            ctx.save();
            ctx.fillStyle = tokens.surface;
            ctx.fillRect(tile.rect.x, tile.rect.y, tile.rect.w, tile.rect.h);
            ctx.restore();

            const entry = ensureCustomBitmap(page.id, spec);
            if (entry.status === 'loading') {
              renderMarginExtension(ctx, page, tile);
              return 'pending';
            }
            if (entry.status === 'ready' && entry.bitmap) {
              const geom = getPageMarginGeometry(page);
              ctx.save();
              ctx.drawImage(entry.bitmap, 0, 0, geom.baseWidthPt, geom.heightPt);
              ctx.restore();
            }
            renderMarginExtension(ctx, page, tile);
            return 'done';
          }

          const sink = createCanvasPathSink(ctx);
          renderProceduralTemplate(sink, page, spec, tile.rect);
          renderMarginExtension(ctx, page, tile);
          return 'done';
        },

        tone(page: PageRecord): PageTone {
          if (page.pdf !== undefined) {
            return 'light';
          }
          return paperTone(page.paper);
        },

        release(pageId: string): void {
          const blob = pageBlobs.get(pageId);
          pageBlobs.delete(pageId);
          if (!blob) return;
          for (const other of pageBlobs.values()) {
            if (other === blob) return;
          }
          const entry = bitmaps.get(blob);
          if (entry?.bitmap) {
            entry.bitmap.close();
          }
          bitmaps.delete(blob);
        },

        destroy(): void {
          destroyed = true;
          for (const entry of bitmaps.values()) {
            entry.bitmap?.close();
          }
          bitmaps.clear();
          pageBlobs.clear();
        },
      };
    },
  };
}
