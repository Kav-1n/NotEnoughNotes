import type { AppServices } from '@/app/services';
import type { SyncHandle } from '@/sync';
import type { WebTokenAuth } from '@/sync/auth';
import { createSyncDiagnostics, type SyncDiagnostics } from './diagnostics';

/**
 * The step-6 seam's entry (B11w Deliverable 4). `./compose` (the engine, the sign-in provider and their wiring) is
 * loaded with a dynamic import, so none of it is in the initial chunk; step 6 awaits it before the first render, so
 * `services.canCollect` is set before B2w's GC can run. If the chunk cannot load (offline before the service worker
 * cached it, or a deploy removed it) the app stays local-only and the GC fails closed: it keeps every blob.
 */

export interface SyncComposition {
  /** `null` when local-only (no client id, no Web Locks, or the sync chunk failed to load). */
  readonly auth: WebTokenAuth | null;
  readonly sync: SyncHandle | null;
  readonly diagnostics: SyncDiagnostics;
  /** Binds push on hide (its own seam line beside B2w's hidden flush); returns the unbind. */
  readonly bindPushOnHide: () => () => void;
  /** Stops the engine, closes the status channel, then disposes the engine and the provider. */
  readonly dispose: () => Promise<void>;
}

export async function composeSyncLazily(services: AppServices): Promise<SyncComposition> {
  try {
    const { composeSync } = await import('./compose');
    return await composeSync(services);
  } catch {
    services.canCollect = () => false;
    const diagnostics = createSyncDiagnostics({ now: () => services.clock.now() });
    diagnostics.record('app', 'app.syncUnavailable');
    return {
      auth: null,
      sync: null,
      diagnostics,
      bindPushOnHide: () => () => undefined,
      dispose: () => Promise.resolve(),
    };
  }
}
