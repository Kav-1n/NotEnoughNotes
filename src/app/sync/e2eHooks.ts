import type { LocalStore } from '@/storage';
import type { AuthState, SyncEvent, SyncHandle, SyncState, SyncStatus } from '@/sync';
import { AUTH_META_KEY, readAuthMetaRecord, type WebTokenAuth } from '@/sync/auth';
import type { SyncDiagnosticEntry, SyncDiagnostics } from './diagnostics';
import { syncViewStore, type SyncResolveAction } from './store';

/**
 * E2E-only `window.__nen.sync` hook (B11w Deliverable 8). `composeSync` loads this module through a literal
 * `import()` only when `import.meta.env.MODE === 'e2e'`, so it is absent from `dist/` (`check:dist` forbids
 * `__nen`). Every member returns plain, structured-cloneable data and none returns a token: the account is reduced to
 * its email, and the stored token record is only ever rewritten in place (`expireToken`), never read out.
 */

export interface NenSyncAuthState {
  readonly status: AuthState['status'];
  readonly email: string | null;
}

export interface NenSyncHook {
  /** The engine's status (a copy). */
  status(): SyncStatus;
  /** The state the sync chips show (the view store's six-state value; never `synced` while unverified). */
  state(): SyncState;
  /** The sign-in state, reduced to its status and email. */
  authState(): NenSyncAuthState;
  syncNow(): Promise<void>;
  /** `SyncHandle.resolve`; `repair` is reachable only here (Coordinator ruling 12). Unknown actions reject. */
  resolve(action: SyncResolveAction): Promise<void>;
  /**
   * Marks the stored token as expired now (its `expiresAt` in `meta.auth`) and makes the provider re-read it, as if
   * the hour ran out while the app was closed. Resolves `false` when no token is stored.
   */
  expireToken(): Promise<boolean>;
  /** The engine's events since this boot (`trashedElsewhere`), oldest first. */
  events(): readonly SyncEvent[];
  /** The sync diagnostics ring (ids and codes only), oldest first. */
  diagnostics(): readonly SyncDiagnosticEntry[];
}

declare global {
  interface NenTestHooks {
    sync?: NenSyncHook;
  }
}

const RESOLVE_ACTIONS: readonly SyncResolveAction[] = [
  'restoreFolder',
  'useNewFolder',
  'repair',
  'retryNow',
  'adoptAccount',
];

/** At most this many events are kept (a long E2E run must not grow the page without bound). */
export const SYNC_EVENT_LOG_LIMIT = 200;

export interface SyncEventLog {
  readonly record: (event: SyncEvent) => void;
  readonly entries: () => readonly SyncEvent[];
}

/** Created before the engine, so the hook sees every event of this boot. */
export function createSyncEventLog(limit = SYNC_EVENT_LOG_LIMIT): SyncEventLog {
  const events: SyncEvent[] = [];
  return {
    record(event) {
      events.push({ ...event });
      if (events.length > limit) {
        events.splice(0, events.length - limit);
      }
    },
    entries: () => events.map((event) => ({ ...event })),
  };
}

export interface SyncE2eHookDeps {
  readonly auth: Pick<WebTokenAuth, 'state' | 'reload'>;
  readonly sync: Pick<SyncHandle, 'engine' | 'resolve'>;
  readonly store: Pick<LocalStore, 'tx'>;
  readonly now: () => number;
  readonly events: SyncEventLog;
  readonly diagnostics: Pick<SyncDiagnostics, 'entries'>;
  /** Defaults to `window`; `undefined` (or a target without `__nen`) installs nothing. */
  readonly target?: { __nen?: NenTestHooks } | undefined;
}

function isResolveAction(value: unknown): value is SyncResolveAction {
  return RESOLVE_ACTIONS.some((action) => action === value);
}

/** Installs `__nen.sync` when `__nen` exists; returns the uninstall (a no-op when nothing was installed). */
export function installSyncE2eHook(deps: SyncE2eHookDeps): () => void {
  const target = 'target' in deps ? deps.target : globalThis.window;
  const hooks = target?.__nen;
  if (hooks === undefined) {
    return () => undefined;
  }
  const { auth, sync, store } = deps;
  const hook: NenSyncHook = {
    status: () => structuredClone(sync.engine.status()),
    state: () => syncViewStore.getState().state,
    authState: () => {
      const { status, account } = auth.state();
      return { status, email: account?.email ?? null };
    },
    syncNow: () => sync.engine.syncNow(),
    resolve: (action) => {
      if (!isResolveAction(action)) {
        return Promise.reject(new Error(`Unknown sync resolve action: ${String(action)}`));
      }
      return sync.resolve(action);
    },
    async expireToken() {
      const expired = await store.tx(['meta'], 'readwrite', async (t) => {
        const meta = t.objectStore('meta');
        const record = readAuthMetaRecord(await meta.get(AUTH_META_KEY));
        if (record === null) {
          return false;
        }
        await meta.put({ ...record, expiresAt: deps.now() }, AUTH_META_KEY);
        return true;
      });
      if (expired) {
        await auth.reload();
      }
      return expired;
    },
    events: () => deps.events.entries(),
    diagnostics: () => deps.diagnostics.entries().map((entry) => structuredClone(entry)),
  };
  hooks.sync = hook;
  return () => {
    if (hooks.sync === hook) {
      delete hooks.sync;
    }
  };
}
