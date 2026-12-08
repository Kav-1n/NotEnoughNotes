import { createImageKind } from './itemKind';
import { createImagesExtension, type ImagesController } from './extension';
import { createImagesRuntime } from './runtime';
import { imagesControllerOfRaw } from './state';
import type { Engine } from '@/engine';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { ImagesDeps } from './types';
import type * as UiModule from './ui';

/**
 * Registers the `image` item kind and the engine extension (actions, paste source, drop, crop mode); returns the
 * uninstall. Runs from `installEditor` (`src/app/editor/installs.ts` region B6; amendment 2026-12-08).
 */
export function install(deps: ImagesDeps): Unsubscribe {
  const runtime = createImagesRuntime(deps);
  const offs = [
    deps.items.register(createImageKind(runtime, deps.blobStore)),
    deps.extensions.register('images', createImagesExtension(deps, runtime)),
  ];
  return () => {
    for (const off of offs.reverse()) off();
    runtime.destroy();
  };
}

export const installImages = install;

export function imagesControllerOf(engine: Engine): ImagesController | null {
  return imagesControllerOfRaw<ImagesController>(engine);
}

/** Lazy chunk: the only eager-code door to the crop overlay and its React UI. */
export function loadImagesUi(): Promise<typeof UiModule> {
  return import('./ui');
}

export { imagesStateOf } from './state';
export type { ImagesController } from './extension';
export { insertImageFiles, decodeAndNormalizeImage } from './ingest';
export { readImageHeader } from './header';
export { stripImageMetadata } from './strip';
export type { ImageHeaderInfo } from './header';
export type { ImagesDeps, ImagesSnapshot, CropSessionState } from './types';
export {
  MAX_IMAGE_EDGE_PX,
  MAX_HEADER_SCAN_BYTES,
  JPEG_ENCODE_QUALITY,
  MIN_IMAGE_PT,
  BITMAP_CACHE_MAX_BYTES,
} from './constants';
