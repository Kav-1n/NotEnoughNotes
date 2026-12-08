import type { Engine } from '@/engine';
import { imagesControllerOf } from '@/features/images';

interface NenImagesHooks {
  /** The image items of the current page (id, frame, crop, blob, mime, px, z), in z order. */
  items(): readonly Record<string, unknown>[];
  /** The sha256 of every stored image blob that exists in the blob store. */
  hasBlob(sha256: string): Promise<boolean>;
  /** The stored bytes of a blob as base64, or null when it is not in the store. */
  blobBase64(sha256: string): Promise<string | null>;
}

declare global {
  interface NenTestHooks {
    images?: NenImagesHooks;
  }
}

/** E2E-only hook (`window.__nen` exists only in test builds); removes itself on unmount. */
export function installImagesHooks(
  engine: Engine,
  blobStore: { get(sha256: string): Promise<Blob | null> },
): () => void {
  const target = window.__nen;
  if (!target) return () => undefined;
  const hooks: NenImagesHooks = {
    items: () => (imagesControllerOf(engine)?.listImages()?.items ?? []).map((i) => ({ ...i })),
    hasBlob: async (sha256) => (await blobStore.get(sha256)) !== null,
    blobBase64: async (sha256) => {
      const blob = await blobStore.get(sha256);
      if (blob === null) return null;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    },
  };
  target.images = hooks;
  return () => {
    if (target.images === hooks) delete target.images;
  };
}
