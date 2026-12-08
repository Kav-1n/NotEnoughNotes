import type { AppServices } from '@/app/services';
import type { SyncHandle } from '@/sync';
import type { WebTokenAuth } from '@/sync/auth';
import type { SyncDiagnosticEntry, SyncDiagnostics } from './diagnostics';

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
    const diagnostics = localOnlyDiagnostics(() => services.clock.now());
    return {
      auth: null,
      sync: null,
      diagnostics,
      bindPushOnHide: () => () => undefined,
      dispose: () => Promise.resolve(),
    };
  }
}

/** The local-only log keeps at most this many entries, as `SYNC_DIAGNOSTICS_LIMIT` does. */
const LOCAL_ONLY_LIMIT = 200;

/**
 * The local-only log, inline rather than `createSyncDiagnostics` (B11w-fix ruling 1): a static import of
 * `./diagnostics` would put it in the initial chunk. It starts with the one `app.syncUnavailable` entry.
 */
function localOnlyDiagnostics(now: () => number): SyncDiagnostics {
  const log: SyncDiagnosticEntry[] = [{ at: now(), source: 'app', code: 'app.syncUnavailable' }];
  return {
    record: (source, code, detail) => {
      log.push(
        detail === undefined ? { at: now(), source, code } : { at: now(), source, code, detail },
      );
      if (log.length > LOCAL_ONLY_LIMIT) {
        log.shift();
      }
    },
    entries: () => [...log],
  };
}
