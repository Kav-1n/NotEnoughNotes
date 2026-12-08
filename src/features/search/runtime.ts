/**
 * The search runtime (B10 items 2 and 4), loaded by the `client.ts` facade with `import()`: the worker connection,
 * the index lock, the indexer and the page lifecycle. `query` and `find` drop stale replies by sequence number.
 */
import type { Clock } from '@/lib/clock';
import { createEmitter, type Unsubscribe } from '@/lib/emitter';
import type { Scheduler } from '@/lib/scheduler';
import type { LibraryAccessor, ModelContext } from '@/model';
import type { DocStore, LocalStore } from '@/storage';
import { DERIVED_CHANNEL } from './constants';
import { createSearchConnection, type WorkerLike } from './connection';
import { createIndexer, type DerivedChannelLike, type SessionLike } from './indexer';
import { createIndexLock, type LockManagerLike } from './persist';
import type { FindResult, QueryOptions, QueryResult, SearchStatus } from './types';

/** `window` for `pagehide` and `pageshow`, `document` for `visibilitychange`. */
export interface LifecycleTargetLike {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface VisibilityTargetLike extends LifecycleTargetLike {
  readonly visibilityState: string;
}

export interface SearchRuntimeDeps {
  readonly docStore: Pick<DocStore, 'open' | 'release' | 'subscribeCommitted' | 'recovered'>;
  readonly store: LocalStore;
  readonly model: ModelContext;
  readonly library: { readonly accessor: LibraryAccessor };
  readonly session: SessionLike;
  readonly scheduler: Pick<Scheduler, 'enqueue' | 'quiet'>;
  readonly clock: Clock;
  readonly createWorker?: (() => WorkerLike) | undefined;
  /** Test seams; `undefined` uses the browser global, `null` means none. */
  readonly locks?: LockManagerLike | null;
  readonly window?: LifecycleTargetLike | null;
  readonly document?: VisibilityTargetLike | null;
  readonly derived?: (DerivedChannelLike & { close?(): void }) | null;
}

export interface SearchRuntime {
  status(): SearchStatus;
  subscribe(listener: () => void): Unsubscribe;
  subscribeIndex(listener: () => void): Unsubscribe;
  query(text: string, options?: QueryOptions): Promise<QueryResult | null>;
  find(notebookId: string, text: string): Promise<FindResult | null>;
  clearHandwriting(): Promise<void>;
  /** True in the tab that persists the index and recognises handwriting (R4). */
  isHolder(): boolean;
  subscribeHolder(listener: () => void): Unsubscribe;
  dispose(): void;
}

function browserLocks(): LockManagerLike | undefined {
  return typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : undefined;
}

function browserChannel(): (DerivedChannelLike & { close(): void }) | null {
  return typeof BroadcastChannel === 'function' ? new BroadcastChannel(DERIVED_CHANNEL) : null;
}

export function createSearchRuntime(deps: SearchRuntimeDeps): SearchRuntime {
  const indexReset = createEmitter();
  const connection = createSearchConnection({
    createWorker: deps.createWorker,
    loadFallback: () => import('./worker').then((m) => m.createSearchRequestHandler()),
    clock: deps.clock,
    onReset: () => {
      indexReset.emit();
    },
  });
  const lock = createIndexLock(
    deps.locks === undefined ? browserLocks() : (deps.locks ?? undefined),
  );
  const derived = deps.derived === undefined ? browserChannel() : deps.derived;
  const indexer = createIndexer({
    docStore: deps.docStore,
    store: deps.store,
    model: deps.model,
    library: deps.library,
    session: deps.session,
    scheduler: deps.scheduler,
    clock: deps.clock,
    connection,
    lock,
    derived,
  });
  const offs: Unsubscribe[] = [
    indexReset.subscribe(() => {
      indexer.reset();
    }),
  ];

  const win =
    deps.window === undefined ? (typeof window !== 'undefined' ? window : null) : deps.window;
  const doc =
    deps.document === undefined
      ? typeof document !== 'undefined'
        ? document
        : null
      : deps.document;
  const visible = (): boolean => doc === null || doc.visibilityState === 'visible';
  const listen = (target: LifecycleTargetLike | null, type: string, listener: () => void): void => {
    if (target === null) return;
    target.addEventListener(type, listener);
    offs.push(() => {
      target.removeEventListener(type, listener);
    });
  };
  // `flush` checks the lock synchronously, so it starts before `pagehide` releases it.
  listen(win, 'pagehide', () => {
    void indexer.flush();
    lock.release();
  });
  listen(win, 'pageshow', () => {
    if (visible()) lock.acquire();
  });
  listen(doc, 'visibilitychange', () => {
    if (visible()) lock.acquire();
    else void indexer.flush();
  });
  if (visible()) lock.acquire();
  indexer.start();

  let querySeq = 0;
  const findSeq = new Map<string, number>();
  let disposed = false;

  return {
    status: () => indexer.status(),
    subscribe: (listener) => indexer.subscribe(listener),
    subscribeIndex: (listener) => indexer.subscribeIndex(listener),

    async query(text, options): Promise<QueryResult | null> {
      const seq = ++querySeq;
      try {
        const result = await connection.request(
          'query',
          options === undefined ? { text } : { text, options },
        );
        return seq === querySeq ? result : null;
      } catch (error: unknown) {
        if (seq !== querySeq) return null;
        throw error;
      }
    },

    async find(notebookId, text): Promise<FindResult | null> {
      const seq = (findSeq.get(notebookId) ?? 0) + 1;
      findSeq.set(notebookId, seq);
      try {
        const result = await connection.request('find', { notebookId, text });
        return findSeq.get(notebookId) === seq ? result : null;
      } catch (error: unknown) {
        if (findSeq.get(notebookId) !== seq) return null;
        throw error;
      }
    },

    clearHandwriting: () => indexer.clearHandwriting(),
    isHolder: () => lock.held,
    subscribeHolder: (listener) => lock.subscribe(listener),

    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const off of offs.splice(0)) off();
      indexer.dispose();
      lock.dispose();
      connection.dispose();
      if (deps.derived === undefined) derived?.close?.();
      indexReset.clear();
    },
  };
}
