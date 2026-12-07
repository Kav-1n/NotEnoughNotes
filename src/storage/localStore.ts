import { type IDBPDatabase, wrap } from 'idb';
import { type Clock, scheduleClockTimer, systemClock } from '@/lib/clock';
import type { Unsubscribe } from '@/lib/emitter';
import {
  DB_NAME,
  DB_VERSION,
  type LocalStore,
  type LocalTx,
  type NenDbSchema,
  StorageUnavailableError,
  STORE_NAMES,
  StoreClosedError,
  type StoreName,
  type StorageProblem,
  type TxOptions,
} from './types';

/**
 * Resilient IndexedDB `LocalStore` wrapper (ADR-0003 §5 & §8, ARCHITECTURE §6.3, B2 §4, B2-fix Ruling 2).
 * - Opens via injected `IDBFactory.open()` + `idb.wrap()` (`openDB` in idb 8.0.4 uses the global).
 * - Uses `durability: 'strict'` unless only `'derived'` / `'search'` are in scope.
 * - Reopens and retries `fn` on `UnknownError`, `InvalidStateError`, connection `close`, or an
 *   `AbortError` whose `tx.error` is `null` or itself an `AbortError`, with exponential backoff
 *   (100 ms doubling to 5,000 ms, ±25% jitter). `fn` must have no outside side effects and must
 *   never call `tx.abort()` — throw a typed error instead, which is rethrown without retry.
 * - On `QuotaExceededError`, clears `'derived'` and `'search'` once, retries, and if still failing
 *   reports `onProblem({ code: 'storage.full' })` while continuing to retry.
 * - On `versionchange`, awaits `onVersionChange` listeners up to 1,000 ms (so `DocStore` flushes),
 *   closes the connection, and rejects subsequent transactions with `StoreClosedError`.
 */

export const RETRY_INITIAL_BACKOFF_MS = 100;
export const RETRY_MAX_BACKOFF_MS = 5_000;
export const RETRY_JITTER_RATIO = 0.25;
export const VERSION_CHANGE_FLUSH_TIMEOUT_MS = 1_000;

const RELAXED_ONLY_STORES: ReadonlySet<StoreName> = new Set<StoreName>(['derived', 'search']);

export interface OpenLocalStoreOptions {
  readonly name?: string;
  readonly indexedDB?: IDBFactory;
  readonly clock?: Clock;
  readonly random?: () => number;
  readonly onBlocked?: () => void;
  readonly onProblem?: (problem: StorageProblem) => void;
}

export function computeRetryBackoffMs(attempt: number, randomSample: number): number {
  const safeAttempt = Math.max(0, Math.min(20, Math.floor(attempt)));
  const base = Math.min(RETRY_MAX_BACKOFF_MS, RETRY_INITIAL_BACKOFF_MS * 2 ** safeAttempt);
  const clampedRand = Number.isFinite(randomSample) ? Math.max(0, Math.min(1, randomSample)) : 0.5;
  // ±25% jitter -> multiplier in [0.75, 1.25]
  const multiplier = 1 - RETRY_JITTER_RATIO + 2 * RETRY_JITTER_RATIO * clampedRand;
  return Math.max(1, Math.round(base * multiplier));
}

function resolveDefaultDurability(stores: readonly StoreName[]): 'strict' | 'relaxed' {
  if (stores.length > 0 && stores.every((s) => RELAXED_ONLY_STORES.has(s))) {
    return 'relaxed';
  }
  return 'strict';
}

function getErrorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = (error as { readonly name?: unknown }).name;
    if (typeof name === 'string') {
      return name;
    }
  }
  return '';
}

function getErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { readonly message?: unknown }).message;
    if (typeof message === 'string') {
      return message;
    }
  }
  return '';
}

export function isUnsupportedIdbBlobError(error: unknown): boolean {
  return (
    getErrorName(error) === 'UnknownError' &&
    /preparing Blob\/File data/i.test(getErrorMessage(error))
  );
}

function isTransientConnectionError(error: unknown, connectionDropped: boolean): boolean {
  if (connectionDropped) {
    return true;
  }
  if (isUnsupportedIdbBlobError(error)) {
    return false;
  }
  const name = getErrorName(error);
  return name === 'UnknownError' || name === 'InvalidStateError';
}

function upgradeSchemaStepwise(
  rawDb: IDBDatabase,
  oldVersion: number,
  rawTx: IDBTransaction | null,
): void {
  // Stepwise schema upgrades that NEVER delete a user-data store (ADR-0003 §8).
  if (oldVersion < 1) {
    const ensureStore = (name: StoreName, params?: IDBObjectStoreParameters): IDBObjectStore => {
      if (rawDb.objectStoreNames.contains(name)) {
        if (rawTx !== null) {
          return rawTx.objectStore(name);
        }
        throw new Error(`Unexpected missing upgrade transaction for store "${name}".`);
      }
      return rawDb.createObjectStore(name, params);
    };

    ensureStore('docs', { keyPath: 'docId' });
    const opsStore = ensureStore('ops', { keyPath: 'id', autoIncrement: true });
    if (!opsStore.indexNames.contains('byDoc')) {
      opsStore.createIndex('byDoc', ['docId', 'id'], { unique: false });
    }
    ensureStore('sync', { keyPath: 'docId' });
    const blobsStore = ensureStore('blobs', { keyPath: 'hash' });
    if (!blobsStore.indexNames.contains('byTouchedAt')) {
      blobsStore.createIndex('byTouchedAt', ['hash', 'touchedAt'], { unique: true });
    }
    ensureStore('blobSync');
    ensureStore('meta');
    ensureStore('prefs');
    ensureStore('recChunks');
    ensureStore('derived');
    ensureStore('search');
    ensureStore('versions');
  }
}

export async function openLocalStore(options?: OpenLocalStoreOptions): Promise<LocalStore> {
  const dbName = options?.name ?? DB_NAME;
  const factory: IDBFactory | undefined =
    options?.indexedDB ?? (globalThis as { readonly indexedDB?: IDBFactory }).indexedDB;

  if (factory === undefined) {
    throw new StorageUnavailableError();
  }
  const idbFactory: IDBFactory = factory;

  const clock = options?.clock ?? systemClock;
  const random = options?.random ?? Math.random;

  const state = {
    currentDb: null as IDBPDatabase<NenDbSchema> | null,
    currentRawDb: null as IDBDatabase | null,
    openingPromise: null as Promise<IDBPDatabase<NenDbSchema>> | null,
    explicitlyClosed: false,
    closedByVersionChange: false,
    versionChangeInProgress: false,
    currentConnectionDropped: false,
  };
  const isClosed = (): boolean => state.explicitlyClosed || state.closedByVersionChange;

  const versionChangeListeners = new Set<() => void | Promise<void>>();
  const activeSleepCancels = new Set<() => void>();

  function cancelAllSleeps(): void {
    for (const cancel of [...activeSleepCancels]) {
      cancel();
    }
    activeSleepCancels.clear();
  }

  function sleepOrAbort(delayMs: number): Promise<void> {
    if (isClosed()) {
      return Promise.reject(new StoreClosedError());
    }
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const cancelTimer = scheduleClockTimer(clock, delayMs, () => {
        if (settled) return;
        settled = true;
        activeSleepCancels.delete(abortSleep);
        if (isClosed()) {
          reject(new StoreClosedError());
        } else {
          resolve();
        }
      });

      const abortSleep = (): void => {
        if (settled) return;
        settled = true;
        cancelTimer();
        activeSleepCancels.delete(abortSleep);
        reject(new StoreClosedError());
      };

      activeSleepCancels.add(abortSleep);
    });
  }

  async function handleVersionChange(): Promise<void> {
    if (state.versionChangeInProgress || isClosed()) {
      return;
    }
    state.versionChangeInProgress = true;

    if (versionChangeListeners.size > 0) {
      const listenerPromises: Promise<unknown>[] = [];
      for (const cb of [...versionChangeListeners]) {
        try {
          listenerPromises.push(Promise.resolve(cb()));
        } catch {
          // Listener errors never prevent clean connection shutdown.
        }
      }

      const timerHolder: { cancel: (() => void) | null } = { cancel: null };
      const timeoutPromise = new Promise<void>((resolve) => {
        timerHolder.cancel = scheduleClockTimer(clock, VERSION_CHANGE_FLUSH_TIMEOUT_MS, () => {
          resolve();
        });
      });

      await Promise.race([Promise.allSettled(listenerPromises), timeoutPromise]);
      timerHolder.cancel?.();
    }

    state.closedByVersionChange = true;
    state.versionChangeInProgress = false;
    cancelAllSleeps();
    if (state.currentRawDb !== null) {
      try {
        state.currentRawDb.close();
      } catch {
        // Ignore close errors.
      }
      state.currentRawDb = null;
      state.currentDb = null;
    }
  }

  function openSingleConnection(): Promise<IDBPDatabase<NenDbSchema>> {
    const req = idbFactory.open(dbName, DB_VERSION);
    req.addEventListener('upgradeneeded', (event) => {
      upgradeSchemaStepwise(req.result, event.oldVersion, req.transaction);
    });
    req.addEventListener('blocked', () => {
      options?.onBlocked?.();
    });

    const wrappedPromise = wrap(req);
    return wrappedPromise.then((wrappedDb) => {
      const rawDb = req.result;
      state.currentConnectionDropped = false;

      rawDb.addEventListener('close', () => {
        if (state.currentRawDb === rawDb) {
          state.currentConnectionDropped = true;
          state.currentDb = null;
          state.currentRawDb = null;
        }
      });

      rawDb.addEventListener('versionchange', () => {
        handleVersionChange().catch(() => {
          /* never produce an unhandled rejection */
        });
      });

      state.currentRawDb = rawDb;
      const typedDb = wrappedDb as unknown as IDBPDatabase<NenDbSchema>;
      state.currentDb = typedDb;
      return typedDb;
    });
  }

  async function ensureConnection(): Promise<IDBPDatabase<NenDbSchema>> {
    if (isClosed()) {
      throw new StoreClosedError();
    }
    if (state.currentDb !== null && !state.currentConnectionDropped) {
      return state.currentDb;
    }
    if (state.openingPromise !== null) {
      return state.openingPromise;
    }

    state.openingPromise = (async () => {
      let attempt = 0;
      for (;;) {
        if (isClosed()) {
          throw new StoreClosedError();
        }
        try {
          return await openSingleConnection();
        } catch (err: unknown) {
          if (isClosed()) {
            throw new StoreClosedError();
          }
          if (
            getErrorName(err) !== 'AbortError' &&
            !isTransientConnectionError(err, false)
          ) {
            throw err;
          }
          const delay = computeRetryBackoffMs(attempt++, random());
          await sleepOrAbort(delay);
        }
      }
    })();

    try {
      return await state.openingPromise;
    } finally {
      state.openingPromise = null;
    }
  }

  async function clearDisposableStoresOnce(db: IDBPDatabase<NenDbSchema>): Promise<void> {
    try {
      const clearTx = db.transaction(['derived', 'search'], 'readwrite', {
        durability: 'relaxed',
      });
      const done = clearTx.done;
      done.catch(() => {
        /* suppress unhandled rejection */
      });
      await clearTx.objectStore('derived').clear();
      await clearTx.objectStore('search').clear();
      await done;
    } catch {
      // Best-effort cache eviction; user data is never touched.
    }
  }

  // Establish initial connection during `openLocalStore()`.
  await ensureConnection();

  return {
    get closed(): boolean {
      return isClosed();
    },

    get versionChanged(): boolean {
      return state.closedByVersionChange;
    },

    async tx<T, Mode extends 'readonly' | 'readwrite' = 'readonly' | 'readwrite'>(
      stores: readonly StoreName[],
      mode: Mode,
      fn: (t: LocalTx<Mode>) => Promise<T>,
      opts?: TxOptions,
    ): Promise<T> {
      if (stores.length === 0) {
        throw new Error('LocalStore.tx requires at least one store name.');
      }
      if (isClosed()) {
        throw new StoreClosedError();
      }

      const durability = opts?.durability ?? resolveDefaultDurability(stores);
      let attempt = 0;
      let clearedDisposableForQuota = false;

      for (;;) {
        if (isClosed()) {
          throw new StoreClosedError();
        }

        const db = await ensureConnection();
        const rawSnapshot = state.currentRawDb;
        const dropHolder = { dropped: false };
        const onDrop = (): void => {
          dropHolder.dropped = true;
        };
        rawSnapshot?.addEventListener('close', onDrop, { once: true });

        let idbTx: LocalTx<Mode> | null = null;
        let donePromise: Promise<void> | null = null;

        try {
          idbTx = db.transaction([...stores], mode, { durability });
          donePromise = idbTx.done;
          donePromise.catch(() => {
            /* handled below */
          });

          const result = await fn(idbTx);
          await donePromise;
          return result;
        } catch (err: unknown) {
          const txErrorBeforeCleanup: unknown = idbTx?.error ?? null;
          if (idbTx !== null) {
            try {
              idbTx.abort();
            } catch {
              // Already finished or aborted.
            }
          }
          if (donePromise !== null) {
            await donePromise.catch(() => {
              /* wait for abort settle */
            });
          }

          if (isClosed()) {
            throw new StoreClosedError();
          }

          const thrownName = getErrorName(err);
          const txErrName = getErrorName(txErrorBeforeCleanup);
          const effectiveErr =
            thrownName === 'AbortError' && txErrName !== '' && txErrName !== 'AbortError'
              ? txErrorBeforeCleanup
              : err;
          const effectiveName = getErrorName(effectiveErr);

          if (effectiveName === 'QuotaExceededError' || txErrName === 'QuotaExceededError') {
            if (!clearedDisposableForQuota) {
              clearedDisposableForQuota = true;
              await clearDisposableStoresOnce(db);
              continue;
            }
            options?.onProblem?.({ code: 'storage.full', error: effectiveErr });
            const delay = computeRetryBackoffMs(attempt++, random());
            await sleepOrAbort(delay);
            continue;
          }

          const isPlainAbortError =
            thrownName === 'AbortError' && (txErrName === '' || txErrName === 'AbortError');

          if (
            isPlainAbortError ||
            isTransientConnectionError(
              effectiveErr,
              dropHolder.dropped || state.currentConnectionDropped,
            )
          ) {
            if (state.currentRawDb === rawSnapshot && rawSnapshot !== null) {
              try {
                rawSnapshot.close();
              } catch {
                // Ignore close error.
              }
              state.currentRawDb = null;
              state.currentDb = null;
            }
            const delay = computeRetryBackoffMs(attempt++, random());
            await sleepOrAbort(delay);
            continue;
          }

          // Non-transient error (e.g. caller domain error, ConstraintError, DataError): do not retry.
          if (isUnsupportedIdbBlobError(effectiveErr)) {
            throw effectiveErr;
          }
          throw effectiveErr;
        } finally {
          rawSnapshot?.removeEventListener('close', onDrop);
        }
      }
    },

    onVersionChange(cb: () => void | Promise<void>): Unsubscribe {
      versionChangeListeners.add(cb);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        versionChangeListeners.delete(cb);
      };
    },

    close(): void {
      if (state.explicitlyClosed) {
        return;
      }
      state.explicitlyClosed = true;
      cancelAllSleeps();
      if (state.currentRawDb !== null) {
        try {
          state.currentRawDb.close();
        } catch {
          // Ignore close errors.
        }
        state.currentRawDb = null;
        state.currentDb = null;
      }
    },
  };
}

// Re-export STORE_NAMES so schema tests can assert exact store parity from `localStore.ts` or `index.ts`.
export { STORE_NAMES };
