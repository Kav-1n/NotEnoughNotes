/**
 * Per-install shared state: the bitmap cache, the codec and the online tracker. The item kind (registered once per app)
 * and every engine's extension share it, so thumbnails and exports (no extension) draw images through the same cache.
 */
import type { Engine } from '@/engine';
import { createEmitter, type Unsubscribe } from '@/lib/emitter';
import { t } from '@/ui/strings';
import { createImageCache, type BlobUnavailable, type ImageCache } from './cache';
import { createBrowserCodec, type ImageCodec } from './codec';
import type { ImagesDeps } from './types';

/** What the item kind asks of the engine it renders for (the extension implements it; absent for thumbnails). */
export interface ImageHost {
  /** Item whose crop overlay is open: its tile render is skipped. */
  croppingItemId(): string | null;
  /** Second tap within the double-tap window on the sole-selected image opens crop mode. */
  handleTap(itemId: string, at: { readonly x: number; readonly y: number }): boolean;
}

export interface ImagesRuntime {
  readonly cache: ImageCache;
  readonly codec: ImageCodec;
  readonly hosts: WeakMap<Engine, ImageHost>;
  /** Byte-size lookups into the open notebook's asset index (each engine extension registers one; `null` = unknown). */
  readonly assetLookups: Set<(sha256: string) => number | null>;
  /** Message for a blob that is not on this device. */
  missingMessage(unavailable: BlobUnavailable | null): string;
  /** Fires with the hash whose bitmap or availability changed. */
  onChange(cb: (sha256: string) => void): Unsubscribe;
  destroy(): void;
}

export function createImagesRuntime(deps: ImagesDeps): ImagesRuntime {
  const changes = createEmitter<string>();
  const codec = deps.codec ?? createBrowserCodec();
  let online =
    typeof navigator === 'undefined' ? true : ((navigator as { onLine?: boolean }).onLine ?? true);
  const cache = createImageCache({
    blobStore: deps.blobStore,
    codec,
    scheduler: deps.scheduler,
    clock: deps.clock,
    requestBlob: deps.requestBlob,
    onChange: (sha) => {
      changes.emit(sha);
    },
  });
  const offOnline = deps.bridge.onOnline((now) => {
    online = now;
    if (now) cache.retryMissing();
  });
  return {
    cache,
    codec,
    hosts: new WeakMap(),
    assetLookups: new Set(),
    missingMessage(unavailable) {
      if (unavailable?.reason === 'notUploadedYet' && unavailable.device !== null) {
        return t('blob.notUploadedYet', { device: unavailable.device });
      }
      if (unavailable !== null) return t('blob.availableOnline');
      return online && deps.requestBlob !== undefined
        ? t('blob.downloading')
        : t('blob.availableOnline');
    },
    onChange: (cb) => changes.subscribe(cb),
    destroy() {
      offOnline();
      cache.destroy();
    },
  };
}
