/**
 * The arrow kit loader (C3, ruling 3: the editor chunk's +3.0 KB gz budget). `./arrow` (arrow
 * geometry, the one-stroke detector and the shaft edits) is its own chunk: the editor starts
 * `loadArrowKit()` when it opens (`src/app/editor/installs.ts`), and every C3 call site reads
 * `arrowKit()`. Until the import resolves that is `null` and the call site behaves exactly as before
 * C3: no stroke is detected, parsed or rebuilt as an arrow, and the Arrowheads toggles do not exist.
 * A failed import leaves arrows off without an error; the next call (the next editor open) tries
 * again. The chunk is in the service worker precache, so arrows load offline too.
 *
 * Pure: imports `src/ink/**` only.
 */
import type * as ArrowModule from './arrow';

/** The arrow module's runtime API, once `loadArrowKit` has resolved. */
export type ArrowKit = typeof ArrowModule;

let kit: ArrowKit | null = null;
let pending: Promise<ArrowKit | null> | null = null;

/**
 * Starts the arrow-kit import (once; calls share it) and resolves to the kit, or to `null` when the
 * import fails. Never rejects. After a failure the next call starts a new import. A chunk that fails
 * online can also resolve `undefined` (the app's `vite:preloadError` handler prevents the event),
 * which counts as a failure.
 */
export function loadArrowKit(): Promise<ArrowKit | null> {
  pending ??= import('./arrow')
    .then((loaded: ArrowKit | undefined) => {
      if (loaded === undefined) throw new Error('arrow kit unavailable');
      kit = loaded;
      return loaded;
    })
    .catch(() => {
      pending = null;
      return null;
    });
  return pending;
}

/** The loaded arrow kit, or `null` until `loadArrowKit` has resolved with it. */
export function arrowKit(): ArrowKit | null {
  return kit;
}
