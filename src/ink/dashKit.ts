/**
 * The dash kit loader (C6 split; ruling 7: the editor chunk's +4.0 KB gz cap). `./dash` (the dashed and dotted
 * outline geometry and its live stream) is its own chunk: the editor's installs (`src/app/editor/installs.ts`) start
 * `loadDashKit()` when the editor opens, never awaited, and every C6 drawing site reads `dashKit()`. Until the import
 * resolves that is `null` and a dashed or dotted stroke draws its solid outline; its stored line style is untouched.
 * The engine redraws the tiles holding such strokes once when the kit lands. Library thumbnails (main thread and
 * worker) await `loadDashKit()` themselves and the exports import `./dash` directly, so neither stores nor ships a
 * solid copy. A failed import leaves dashed and dotted strokes solid without an error; the next call (the next editor
 * open) tries again. The chunk is in the service worker precache, so dashes load offline too.
 *
 * Pure: imports `src/ink/**` only.
 */
import type * as DashModule from './dash';

/** The dash module's runtime API, once `loadDashKit` has resolved. */
export type DashKit = typeof DashModule;

let kit: DashKit | null = null;
let pending: Promise<DashKit | null> | null = null;

/**
 * Starts the dash-kit import (once; calls share it) and resolves to the kit, or to `null` when the import fails.
 * Never rejects. After a failure the next call starts a new import. A chunk that fails online can also resolve
 * `undefined` (the app's `vite:preloadError` handler prevents the event), which counts as a failure.
 */
export function loadDashKit(): Promise<DashKit | null> {
  pending ??= import('./dash')
    .then((loaded: DashKit | undefined) => {
      if (loaded === undefined) throw new Error('dash kit unavailable');
      kit = loaded;
      return loaded;
    })
    .catch(() => {
      pending = null;
      return null;
    });
  return pending;
}

/** The loaded dash kit, or `null` until `loadDashKit` has resolved with it. */
export function dashKit(): DashKit | null {
  return kit;
}
