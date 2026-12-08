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
  readonly retryBaseMs?: number;
  readonly retryMaxMs?: number;
  readonly now?: () => number;
}

interface CachedBitmapEntry {
  readonly status: 'loading' | 'ready' | 'failed';
  readonly bitmap?: ImageBitmap;
  readonly attempts: number;
  readonly retryAt?: number;
}

const DEFAULT_RETRY_BASE_MS = 1_000;
const DEFAULT_RETRY_MAX_MS = 30_000;

/**
 * Creates the `'template'` `BackgroundFactory` registered at composition step 4 (N3).
 * Renders decoupled D1 papers, 8 procedural vector templates, custom template blobs
 * (with per-blob waiting sets, capped retry backoff, and refcounted bitmap disposal — Ruling 6),
 * and the `+50%` right-margin divider. Pages with `page.pdf !== undefined` are left to B7's `'pdf'` background.
 */
export function createTemplateBackgroundFactory(deps: TemplateBackgroundDeps): BackgroundFactory {
  const retryBaseMs = deps.retryBaseMs ?? DEFAULT_RETRY_BASE_MS;
  const retryMaxMs = deps.retryMaxMs ?? DEFAULT_RETRY_MAX_MS;
  const now = deps.now ?? (() => Date.now());

  return {
    create(env: BackgroundEnv): PageBackground {
      const bitmaps = new Map<string, CachedBitmapEntry>();
      const pageBlobs = new Map<string, string>();
      const blobHolders = new Map<string, Set<string>>();
      const waitingPagesByBlob = new Map<string, Set<string>>();
      const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
      let destroyed = false;

      const detachPageFromBlob = (pageId: string): void => {
        const prevBlob = pageBlobs.get(pageId);
        if (!prevBlob) return;
        pageBlobs.delete(pageId);
        const holders = blobHolders.get(prevBlob);
        if (holders) {
          holders.delete(pageId);
          if (holders.size === 0) {
            blobHolders.delete(prevBlob);
            waitingPagesByBlob.delete(prevBlob);
            const timer = retryTimers.get(prevBlob);
            if (timer !== undefined) {
              clearTimeout(timer);
              retryTimers.delete(prevBlob);
            }
            const entry = bitmaps.get(prevBlob);
            if (entry?.bitmap) {
              entry.bitmap.close();
            }
            bitmaps.delete(prevBlob);
          }
        }
      };

      const attachPageToBlob = (pageId: string, blobSha: string): void => {
        const prevBlob = pageBlobs.get(pageId);
        if (prevBlob === blobSha) return;
        if (prevBlob) {
          detachPageFromBlob(pageId);
        }
        pageBlobs.set(pageId, blobSha);
        let holders = blobHolders.get(blobSha);
        if (!holders) {
          holders = new Set();
          blobHolders.set(blobSha, holders);
        }
        holders.add(pageId);
      };

      const addWaitingPage = (blobSha: string, pageId: string): void => {
        let set = waitingPagesByBlob.get(blobSha);
        if (!set) {
          set = new Set();
          waitingPagesByBlob.set(blobSha, set);
        }
        set.add(pageId);
      };

      const invalidateWaitingPages = (blobSha: string): void => {
        const set = waitingPagesByBlob.get(blobSha);
        if (!set) return;
        const pageIds = [...set];
        waitingPagesByBlob.delete(blobSha);
        for (const pid of pageIds) {
          env.invalidate(pid);
        }
      };

      const startDecode = (blobSha: string, prevAttempts: number): CachedBitmapEntry => {
        const prevTimer = retryTimers.get(blobSha);
        if (prevTimer !== undefined) {
          clearTimeout(prevTimer);
          retryTimers.delete(blobSha);
        }

        const attempts = prevAttempts + 1;
        const loading: CachedBitmapEntry = { status: 'loading', attempts };
        bitmaps.set(blobSha, loading);

        const markFailed = (): void => {
          if (destroyed || !blobHolders.has(blobSha)) return;
          const delay = Math.min(retryMaxMs, retryBaseMs * 2 ** (attempts - 1));
          bitmaps.set(blobSha, {
            status: 'failed',
            attempts,
            retryAt: now() + delay,
          });
          invalidateWaitingPages(blobSha);
          const timer = setTimeout(() => {
            retryTimers.delete(blobSha);
            if (destroyed) return;
            const holders = blobHolders.get(blobSha);
            if (!holders || holders.size === 0) return;
            for (const pid of [...holders]) {
              env.invalidate(pid);
            }
          }, delay);
          retryTimers.set(blobSha, timer);
        };

        void (async () => {
          try {
            const blob = await deps.blobStore.get(blobSha);
            if (destroyed || !blobHolders.has(blobSha)) return;
            if (!blob || typeof globalThis.createImageBitmap !== 'function') {
              markFailed();
              return;
            }
            const bitmap = await globalThis.createImageBitmap(blob);
            // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- async gap may destroy background or release all holders before decode resolves
            if (destroyed || !blobHolders.has(blobSha)) {
              bitmap.close();
              return;
            }
            bitmaps.set(blobSha, { status: 'ready', bitmap, attempts });
            invalidateWaitingPages(blobSha);
          } catch {
            markFailed();
          }
        })();

        return loading;
      };

      const ensureCustomBitmap = (pageId: string, spec: CustomTemplateSpec): CachedBitmapEntry => {
        attachPageToBlob(pageId, spec.blob);
        const existing = bitmaps.get(spec.blob);
        if (existing) {
          if (existing.status === 'loading') {
            addWaitingPage(spec.blob, pageId);
            return existing;
          }
          if (existing.status === 'ready') {
            return existing;
          }
          // status === 'failed': retry once backoff has elapsed.
          if (existing.retryAt !== undefined && now() < existing.retryAt) {
            return existing;
          }
          addWaitingPage(spec.blob, pageId);
          return startDecode(spec.blob, existing.attempts);
        }

        addWaitingPage(spec.blob, pageId);
        return startDecode(spec.blob, 0);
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

          // Page switched away from a custom template -> release its bitmap refcount (Ruling 6).
          detachPageFromBlob(page.id);

          const sink = createCanvasPathSink(ctx, tile.scale > 0 ? 1 / tile.scale : 0);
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
          detachPageFromBlob(pageId);
        },

        destroy(): void {
          destroyed = true;
          for (const timer of retryTimers.values()) {
            clearTimeout(timer);
          }
          retryTimers.clear();
          for (const entry of bitmaps.values()) {
            entry.bitmap?.close();
          }
          bitmaps.clear();
          pageBlobs.clear();
          blobHolders.clear();
          waitingPagesByBlob.clear();
        },
      };
    },
  };
}
