import 'fake-indexeddb/auto';
import {
  type IDBDatabase as FakeIDBDatabase,
  IDBFactory as FakeIDBFactory,
  forceCloseDatabase,
} from 'fake-indexeddb';

export type InjectedIdbErrorName =
  'UnknownError' | 'InvalidStateError' | 'QuotaExceededError' | 'AbortError' | (string & {});

export type RequestFaultAction =
  | { readonly kind: 'error'; readonly errorName: InjectedIdbErrorName }
  | { readonly kind: 'hang' }
  | { readonly kind: 'forceClose' };

export interface RecordedTransaction {
  readonly storeNames: readonly string[];
  readonly mode: IDBTransactionMode;
  readonly durability: IDBTransactionDurability;
}

/** Per-transaction state shared by the wrapped transaction, its stores and its requests. */
interface TxState {
  hung: boolean;
  releaseCallbacks: ((mode: 'complete' | 'abort') => void)[];
  /** Set by `forceCloseOnNextTxOn`: the transaction's first request aborts it and force-closes the connection. */
  forceCloseOnRequest: boolean;
}

export interface FaultyIdbController {
  readonly indexedDB: IDBFactory;
  /** Fails the next `count` transactions (default 1) with `errorName`. */
  failNextTx(errorName: InjectedIdbErrorName, count?: number): void;
  /**
   * Fails the next `count` transactions (default 1) that open exactly `storeNames` (in any order) in `mode`, and no
   * other transaction, with `errorName`.
   */
  failNextTxOn(
    storeNames: readonly string[],
    mode: IDBTransactionMode,
    errorName: InjectedIdbErrorName,
    count?: number,
  ): void;
  /**
   * Drops the connection as a browser does when it closes a database by force: at the first request of the next
   * transaction that opens exactly `storeNames` (in any order) in `mode`, that transaction aborts and the connection
   * closes (`forceCloseDatabase`, which fires `close` once the aborted transaction has finished).
   */
  forceCloseOnNextTxOn(storeNames: readonly string[], mode: IDBTransactionMode): void;
  /**
   * Transaction faults armed by `failNextTx`, `failNextTxOn` or `forceCloseOnNextTxOn`, and `get` faults armed by
   * `failNextGet`, that have not fired yet (0 once every one has).
   */
  pendingTxFaultCount(): number;
  /**
   * Fails the next `get(key)` on object store `storeName`, and aborts its transaction, with `errorName`; every other
   * request and transaction runs normally (one read of one record fails, whatever else runs at the same time).
   */
  failNextGet(storeName: string, key: string, errorName: InjectedIdbErrorName): void;
  /** Fails `factory.open()` for the next `count` open attempts with `errorName`. */
  failNextOpen(errorName: InjectedIdbErrorName, count?: number): void;
  /** Injects a fault (`error`, `hang`, or `forceClose`) on the exact 1-based request number `n`. */
  onNthRequest(n: number, action: RequestFaultAction): void;
  /** Convenience: hangs the transaction on the 1-based `n`-th objectStore/index request. */
  hangOnNthRequest(n: number): void;
  /** Releases all currently hung requests/transactions (either completing or aborting them). */
  releaseHungRequests(mode?: 'complete' | 'abort'): void;
  /** Clears all armed transaction, open, and request faults. */
  clearFaults(): void;
  /** Calls `fake-indexeddb`'s `forceCloseDatabase` on all open connections created by this factory. */
  forceCloseAll(): void;
  /** Total objectStore / index requests issued through this factory. */
  requestCount(): number;
  /** All transactions started through this factory, with their explicit `durability`. */
  readonly transactions: readonly RecordedTransaction[];
}

const STORE_REQUEST_METHODS = new Set<string>([
  'get',
  'getKey',
  'getAll',
  'getAllKeys',
  'count',
  'put',
  'add',
  'delete',
  'clear',
  'openCursor',
  'openKeyCursor',
]);

function normalizeStoreNames(raw: string | Iterable<string>): string[] {
  return typeof raw === 'string' ? [raw] : [...raw];
}

function makeDomException(errorName: string, message?: string): DOMException {
  return new DOMException(message ?? `Injected ${errorName}`, errorName);
}

/**
 * Wraps an `IDBFactory` (defaults to a fresh `FakeIDBFactory`) with deterministic fault,
 * hang, and `forceCloseDatabase` injection (`src/test/data/faultyIdb.ts`).
 * Reused by B2 crash/resilience tests and Q3 torture tests.
 */
export function createFaultyIdb(baseFactory?: IDBFactory): FaultyIdbController {
  const underlying = baseFactory ?? new FakeIDBFactory();
  const openDbs = new Set<IDBDatabase>();
  const recordedTransactions: RecordedTransaction[] = [];

  let pendingTxFault: { errorName: InjectedIdbErrorName; remaining: number } | null = null;
  let pendingScopedTxFault: {
    readonly scope: string;
    readonly mode: IDBTransactionMode;
    readonly errorName: InjectedIdbErrorName;
    remaining: number;
  } | null = null;
  const scopeOf = (names: readonly string[]): string => [...names].sort().join('+');
  let pendingScopedForceClose: {
    readonly scope: string;
    readonly mode: IDBTransactionMode;
  } | null = null;
  const pendingGetFaults: {
    readonly storeName: string;
    readonly key: string;
    readonly errorName: InjectedIdbErrorName;
  }[] = [];

  function takeGetFault(storeName: string, key: unknown): DOMException | null {
    const index = pendingGetFaults.findIndex(
      (fault) => fault.storeName === storeName && fault.key === key,
    );
    const fault = index === -1 ? undefined : pendingGetFaults.splice(index, 1)[0];
    return fault === undefined ? null : makeDomException(fault.errorName);
  }
  let pendingOpenFault: { errorName: InjectedIdbErrorName; remaining: number } | null = null;
  const nthRequestFaults = new Map<number, RequestFaultAction>();
  let totalRequests = 0;

  interface HungControl {
    release(mode: 'complete' | 'abort'): void;
  }
  const hungControls = new Set<HungControl>();

  function createFailingRequest(
    rawReq: IDBRequest,
    err: DOMException,
    rawTx?: IDBTransaction,
  ): IDBRequest {
    const errorListeners: EventListenerOrEventListenerObject[] = [];
    let fired = false;

    const fireError = (): void => {
      if (fired) return;
      fired = true;
      if (rawTx !== undefined) {
        try {
          rawTx.abort();
        } catch {
          // Ignore if already aborted/finished.
        }
      }
      const ev = new Event('error');
      for (const listener of [...errorListeners]) {
        if (typeof listener === 'function') {
          listener.call(proxyReq, ev);
        } else {
          listener.handleEvent(ev);
        }
      }
    };

    const proxyReq = new Proxy(rawReq, {
      get(target, prop) {
        if (prop === 'error') {
          return err;
        }
        if (prop === 'addEventListener') {
          return (type: string, listener: EventListenerOrEventListenerObject | null): void => {
            if (listener === null) return;
            if (type === 'error') {
              errorListeners.push(listener);
              queueMicrotask(fireError);
            }
          };
        }
        if (prop === 'removeEventListener') {
          return (type: string, listener: EventListenerOrEventListenerObject | null): void => {
            if (type === 'error' && listener !== null) {
              const idx = errorListeners.indexOf(listener);
              if (idx !== -1) {
                errorListeners.splice(idx, 1);
              }
            }
          };
        }
        const val = Reflect.get(target, prop, target) as unknown;
        return typeof val === 'function'
          ? (val as (...args: unknown[]) => unknown).bind(target)
          : val;
      },
    });

    queueMicrotask(fireError);
    return proxyReq;
  }

  function createHungRequest(rawReq: IDBRequest, txState: TxState): IDBRequest {
    txState.hung = true;
    let releasedMode: 'complete' | 'abort' | null = null;
    let rawFinished: 'success' | 'error' | null = null;

    const successListeners: EventListenerOrEventListenerObject[] = [];
    const errorListeners: EventListenerOrEventListenerObject[] = [];
    const abortError = makeDomException('AbortError', 'Hung transaction aborted');

    rawReq.addEventListener('success', () => {
      rawFinished = 'success';
      if (releasedMode === 'complete') {
        dispatchAll(successListeners, new Event('success'));
      }
    });
    rawReq.addEventListener('error', () => {
      rawFinished = 'error';
      if (releasedMode !== null) {
        dispatchAll(errorListeners, new Event('error'));
      }
    });

    function dispatchAll(list: readonly EventListenerOrEventListenerObject[], ev: Event): void {
      for (const l of [...list]) {
        if (typeof l === 'function') {
          l.call(proxyReq, ev);
        } else {
          l.handleEvent(ev);
        }
      }
    }

    const ctrl: HungControl = {
      release(mode: 'complete' | 'abort'): void {
        if (releasedMode !== null) return;
        releasedMode = mode;
        hungControls.delete(ctrl);
        for (const cb of txState.releaseCallbacks) {
          cb(mode);
        }
        if (mode === 'abort') {
          dispatchAll(errorListeners, new Event('error'));
        } else if (rawFinished === 'success') {
          dispatchAll(successListeners, new Event('success'));
        } else if (rawFinished === 'error') {
          dispatchAll(errorListeners, new Event('error'));
        }
      },
    };
    hungControls.add(ctrl);

    const proxyReq = new Proxy(rawReq, {
      get(target, prop) {
        if (prop === 'error' && releasedMode === 'abort') {
          return abortError;
        }
        if (prop === 'addEventListener') {
          return (type: string, listener: EventListenerOrEventListenerObject | null): void => {
            if (listener === null) return;
            if (type === 'success') {
              successListeners.push(listener);
            } else if (type === 'error') {
              errorListeners.push(listener);
            }
          };
        }
        if (prop === 'removeEventListener') {
          return (type: string, listener: EventListenerOrEventListenerObject | null): void => {
            if (listener === null) return;
            const list =
              type === 'success' ? successListeners : type === 'error' ? errorListeners : null;
            if (list !== null) {
              const idx = list.indexOf(listener);
              if (idx !== -1) list.splice(idx, 1);
            }
          };
        }
        const val = Reflect.get(target, prop, target) as unknown;
        return typeof val === 'function'
          ? (val as (...args: unknown[]) => unknown).bind(target)
          : val;
      },
    });

    return proxyReq;
  }

  function wrapIndex(
    rawIndex: IDBIndex,
    rawDb: IDBDatabase,
    rawTx: IDBTransaction,
    txFaultError: DOMException | null,
    txState: TxState,
  ): IDBIndex {
    return new Proxy(rawIndex, {
      get(target, prop) {
        const val = Reflect.get(target, prop, target) as unknown;
        if (
          typeof prop === 'string' &&
          STORE_REQUEST_METHODS.has(prop) &&
          typeof val === 'function'
        ) {
          return (...args: unknown[]): unknown => {
            return interceptStoreOrIndexRequest(
              () => (val as (...a: unknown[]) => IDBRequest).apply(target, args),
              rawDb,
              rawTx,
              txFaultError,
              txState,
            );
          };
        }
        return typeof val === 'function'
          ? (val as (...args: unknown[]) => unknown).bind(target)
          : val;
      },
    });
  }

  function interceptStoreOrIndexRequest(
    invokeRaw: () => IDBRequest,
    rawDb: IDBDatabase,
    rawTx: IDBTransaction,
    txFaultError: DOMException | null,
    txState: TxState,
  ): IDBRequest {
    totalRequests += 1;
    const reqNum = totalRequests;
    const nthAction = nthRequestFaults.get(reqNum);
    if (nthAction !== undefined) {
      nthRequestFaults.delete(reqNum);
      if (nthAction.kind === 'error') {
        const rawReq = invokeRaw();
        return createFailingRequest(rawReq, makeDomException(nthAction.errorName), rawTx);
      }
      if (nthAction.kind === 'forceClose') {
        const rawReq = invokeRaw();
        forceCloseDatabase(rawDb as unknown as typeof FakeIDBDatabase);
        return rawReq;
      }
      const rawReq = invokeRaw();
      return createHungRequest(rawReq, txState);
    }

    if (txState.forceCloseOnRequest) {
      txState.forceCloseOnRequest = false;
      const rawReq = invokeRaw();
      // A browser's forced close aborts the connection's transactions; fake-indexeddb's waits for them instead.
      rawTx.abort();
      forceCloseDatabase(rawDb as unknown as typeof FakeIDBDatabase);
      return rawReq;
    }

    if (txFaultError !== null) {
      const rawReq = invokeRaw();
      return createFailingRequest(rawReq, txFaultError, rawTx);
    }

    return invokeRaw();
  }

  function wrapObjectStore(
    rawStore: IDBObjectStore,
    rawDb: IDBDatabase,
    rawTx: IDBTransaction,
    txFaultError: DOMException | null,
    txState: TxState,
  ): IDBObjectStore {
    return new Proxy(rawStore, {
      get(target, prop) {
        if (prop === 'index') {
          return (name: string): IDBIndex => {
            const rawIdx = target.index(name);
            return wrapIndex(rawIdx, rawDb, rawTx, txFaultError, txState);
          };
        }
        const val = Reflect.get(target, prop, target) as unknown;
        if (
          typeof prop === 'string' &&
          STORE_REQUEST_METHODS.has(prop) &&
          typeof val === 'function'
        ) {
          return (...args: unknown[]): unknown => {
            const getFault = prop === 'get' ? takeGetFault(target.name, args[0]) : null;
            if (getFault !== null) {
              totalRequests += 1;
              const rawReq = (val as (...a: unknown[]) => IDBRequest).apply(target, args);
              return createFailingRequest(rawReq, getFault, rawTx);
            }
            return interceptStoreOrIndexRequest(
              () => (val as (...a: unknown[]) => IDBRequest).apply(target, args),
              rawDb,
              rawTx,
              txFaultError,
              txState,
            );
          };
        }
        return typeof val === 'function'
          ? (val as (...args: unknown[]) => unknown).bind(target)
          : val;
      },
    });
  }

  function wrapTransaction(
    rawTx: IDBTransaction,
    rawDb: IDBDatabase,
    txFaultError: DOMException | null,
    forceCloseOnRequest = false,
  ): IDBTransaction {
    const txState: TxState = {
      hung: false,
      releaseCallbacks: [],
      forceCloseOnRequest,
    };
    const storeCache = new Map<string, IDBObjectStore>();

    let rawCompleted = false;
    let rawAborted = false;
    const completeListeners: EventListenerOrEventListenerObject[] = [];
    const errorListeners: EventListenerOrEventListenerObject[] = [];
    const abortListeners: EventListenerOrEventListenerObject[] = [];
    let hungOutcome: 'complete' | 'abort' | null = null;

    rawTx.addEventListener('complete', (ev) => {
      rawCompleted = true;
      if (!txState.hung || hungOutcome === 'complete') {
        fireList(completeListeners, ev);
      }
    });
    rawTx.addEventListener('error', (ev) => {
      if (!txState.hung || hungOutcome !== null) {
        fireList(errorListeners, ev);
      }
    });
    rawTx.addEventListener('abort', (ev) => {
      rawAborted = true;
      if (!txState.hung || hungOutcome !== null) {
        fireList(abortListeners, ev);
      }
    });

    txState.releaseCallbacks.push((mode) => {
      hungOutcome = mode;
      txState.hung = false;
      if (mode === 'abort') {
        fireList(abortListeners, new Event('abort'));
      } else if (rawCompleted) {
        fireList(completeListeners, new Event('complete'));
      } else if (rawAborted) {
        fireList(abortListeners, new Event('abort'));
      }
    });

    function fireList(list: readonly EventListenerOrEventListenerObject[], ev: Event): void {
      for (const l of [...list]) {
        if (typeof l === 'function') {
          l.call(proxyTx, ev);
        } else {
          l.handleEvent(ev);
        }
      }
    }

    const proxyTx = new Proxy(rawTx, {
      get(target, prop) {
        if (prop === 'error') {
          if (txFaultError !== null) {
            return txFaultError;
          }
          if (hungOutcome === 'abort') {
            return makeDomException('AbortError', 'Hung transaction aborted');
          }
          return target.error;
        }
        if (prop === 'objectStore') {
          return (name: string): IDBObjectStore => {
            let cached = storeCache.get(name);
            if (cached === undefined) {
              cached = wrapObjectStore(
                target.objectStore(name),
                rawDb,
                target,
                txFaultError,
                txState,
              );
              storeCache.set(name, cached);
            }
            return cached;
          };
        }
        if (prop === 'addEventListener') {
          return (
            type: string,
            listener: EventListenerOrEventListenerObject | null,
            options?: boolean | AddEventListenerOptions,
          ): void => {
            if (listener === null) return;
            if (type === 'complete') {
              completeListeners.push(listener);
              return;
            }
            if (type === 'error') {
              errorListeners.push(listener);
              return;
            }
            if (type === 'abort') {
              abortListeners.push(listener);
              return;
            }
            target.addEventListener(type, listener, options);
          };
        }
        if (prop === 'removeEventListener') {
          return (
            type: string,
            listener: EventListenerOrEventListenerObject | null,
            options?: boolean | EventListenerOptions,
          ): void => {
            if (listener === null) return;
            const map =
              type === 'complete'
                ? completeListeners
                : type === 'error'
                  ? errorListeners
                  : type === 'abort'
                    ? abortListeners
                    : null;
            if (map !== null) {
              const idx = map.indexOf(listener);
              if (idx !== -1) map.splice(idx, 1);
              return;
            }
            target.removeEventListener(type, listener, options);
          };
        }
        const val = Reflect.get(target, prop, target) as unknown;
        return typeof val === 'function'
          ? (val as (...args: unknown[]) => unknown).bind(target)
          : val;
      },
    });

    return proxyTx;
  }

  function wrapDatabase(rawDb: IDBDatabase): IDBDatabase {
    openDbs.add(rawDb);
    rawDb.addEventListener('close', () => {
      openDbs.delete(rawDb);
      // Abrupt close aborts any hung requests on this connection, matching browser semantics.
      for (const ctrl of [...hungControls]) {
        ctrl.release('abort');
      }
    });

    return new Proxy(rawDb, {
      get(target, prop) {
        if (prop === 'close') {
          return (): void => {
            openDbs.delete(target);
            target.close();
          };
        }
        if (prop === 'transaction') {
          return (
            storeNames: string | Iterable<string>,
            mode: IDBTransactionMode = 'readonly',
            options?: IDBTransactionOptions,
          ): IDBTransaction => {
            const names = normalizeStoreNames(storeNames);
            const durability: IDBTransactionDurability = options?.durability ?? 'default';
            recordedTransactions.push({ storeNames: names, mode, durability });

            let forceCloseOnRequest = false;
            if (
              pendingScopedForceClose !== null &&
              pendingScopedForceClose.mode === mode &&
              pendingScopedForceClose.scope === scopeOf(names)
            ) {
              pendingScopedForceClose = null;
              forceCloseOnRequest = true;
            }

            let txFaultError: DOMException | null = null;
            if (
              pendingScopedTxFault !== null &&
              pendingScopedTxFault.mode === mode &&
              pendingScopedTxFault.scope === scopeOf(names)
            ) {
              pendingScopedTxFault.remaining -= 1;
              txFaultError = makeDomException(pendingScopedTxFault.errorName);
              if (pendingScopedTxFault.remaining <= 0) {
                pendingScopedTxFault = null;
              }
            } else if (pendingTxFault !== null && pendingTxFault.remaining > 0) {
              const errName = pendingTxFault.errorName;
              pendingTxFault.remaining -= 1;
              if (pendingTxFault.remaining <= 0) {
                pendingTxFault = null;
              }
              if (errName === 'InvalidStateError') {
                throw makeDomException(
                  'InvalidStateError',
                  'Injected InvalidStateError on transaction()',
                );
              }
              txFaultError = makeDomException(errName);
            }

            const rawTx = target.transaction(names, mode, options);
            return wrapTransaction(rawTx, target, txFaultError, forceCloseOnRequest);
          };
        }
        const val = Reflect.get(target, prop, target) as unknown;
        return typeof val === 'function'
          ? (val as (...args: unknown[]) => unknown).bind(target)
          : val;
      },
    });
  }

  function wrapOpenRequest(rawOpenReq: IDBOpenDBRequest): IDBOpenDBRequest {
    let wrappedResult: IDBDatabase | null = null;

    return new Proxy(rawOpenReq, {
      get(target, prop) {
        if (prop === 'result') {
          const rawRes = target.result;
          if (rawRes instanceof IDBDatabase) {
            wrappedResult ??= wrapDatabase(rawRes);
            return wrappedResult;
          }
          return rawRes;
        }
        const val = Reflect.get(target, prop, target) as unknown;
        return typeof val === 'function'
          ? (val as (...args: unknown[]) => unknown).bind(target)
          : val;
      },
    });
  }

  function createFailingOpenRequest(
    name: string,
    version: number | undefined,
    err: DOMException,
  ): IDBOpenDBRequest {
    const rawReq = underlying.open(`__faulty_probe_${name}`, version);
    const errorListeners: EventListenerOrEventListenerObject[] = [];
    let fired = false;

    const fire = (): void => {
      if (fired) return;
      fired = true;
      try {
        if (rawReq.readyState === 'done' && rawReq.result instanceof IDBDatabase) {
          rawReq.result.close();
        }
      } catch {
        // Ignore cleanup errors.
      }
      const ev = new Event('error');
      for (const l of [...errorListeners]) {
        if (typeof l === 'function') {
          l.call(proxyOpen, ev);
        } else {
          l.handleEvent(ev);
        }
      }
    };

    rawReq.addEventListener('success', () => {
      rawReq.result.close();
      fire();
    });
    rawReq.addEventListener('error', fire);

    const proxyOpen = new Proxy(rawReq, {
      get(target, prop) {
        if (prop === 'error') {
          return err;
        }
        if (prop === 'addEventListener') {
          return (type: string, listener: EventListenerOrEventListenerObject | null): void => {
            if (listener === null) return;
            if (type === 'error') {
              errorListeners.push(listener);
              queueMicrotask(fire);
            }
          };
        }
        const val = Reflect.get(target, prop, target) as unknown;
        return typeof val === 'function'
          ? (val as (...args: unknown[]) => unknown).bind(target)
          : val;
      },
    });

    queueMicrotask(fire);
    return proxyOpen;
  }

  const factoryProxy = new Proxy(underlying, {
    get(target, prop) {
      if (prop === 'open') {
        return (name: string, version?: number): IDBOpenDBRequest => {
          if (pendingOpenFault !== null && pendingOpenFault.remaining > 0) {
            const errName = pendingOpenFault.errorName;
            pendingOpenFault.remaining -= 1;
            if (pendingOpenFault.remaining <= 0) {
              pendingOpenFault = null;
            }
            return createFailingOpenRequest(name, version, makeDomException(errName));
          }
          const rawOpenReq = version !== undefined ? target.open(name, version) : target.open(name);
          return wrapOpenRequest(rawOpenReq);
        };
      }
      const val = Reflect.get(target, prop, target) as unknown;
      return typeof val === 'function'
        ? (val as (...args: unknown[]) => unknown).bind(target)
        : val;
    },
  });

  return {
    indexedDB: factoryProxy,

    failNextTx(errorName: InjectedIdbErrorName, count = 1): void {
      pendingTxFault = count > 0 ? { errorName, remaining: count } : null;
    },

    failNextTxOn(
      storeNames: readonly string[],
      mode: IDBTransactionMode,
      errorName: InjectedIdbErrorName,
      count = 1,
    ): void {
      pendingScopedTxFault =
        count > 0 ? { scope: scopeOf(storeNames), mode, errorName, remaining: count } : null;
    },

    forceCloseOnNextTxOn(storeNames: readonly string[], mode: IDBTransactionMode): void {
      pendingScopedForceClose = { scope: scopeOf(storeNames), mode };
    },

    pendingTxFaultCount(): number {
      return (
        (pendingTxFault?.remaining ?? 0) +
        (pendingScopedTxFault?.remaining ?? 0) +
        (pendingScopedForceClose !== null ? 1 : 0) +
        pendingGetFaults.length
      );
    },

    failNextGet(storeName: string, key: string, errorName: InjectedIdbErrorName): void {
      pendingGetFaults.push({ storeName, key, errorName });
    },

    failNextOpen(errorName: InjectedIdbErrorName, count = 1): void {
      pendingOpenFault = count > 0 ? { errorName, remaining: count } : null;
    },

    onNthRequest(n: number, action: RequestFaultAction): void {
      nthRequestFaults.set(n, action);
    },

    hangOnNthRequest(n: number): void {
      nthRequestFaults.set(n, { kind: 'hang' });
    },

    releaseHungRequests(mode: 'complete' | 'abort' = 'complete'): void {
      for (const ctrl of [...hungControls]) {
        ctrl.release(mode);
      }
    },

    clearFaults(): void {
      pendingTxFault = null;
      pendingScopedTxFault = null;
      pendingScopedForceClose = null;
      pendingGetFaults.length = 0;
      pendingOpenFault = null;
      nthRequestFaults.clear();
    },

    forceCloseAll(): void {
      for (const db of [...openDbs]) {
        openDbs.delete(db);
        forceCloseDatabase(db as unknown as typeof FakeIDBDatabase);
      }
      for (const ctrl of [...hungControls]) {
        ctrl.release('abort');
      }
    },

    requestCount(): number {
      return totalRequests;
    },

    get transactions(): readonly RecordedTransaction[] {
      return recordedTransactions;
    },
  };
}
