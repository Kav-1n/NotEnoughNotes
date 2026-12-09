/**
 * `services.search` (B10 items 1 and 2): a tiny facade in the Library entry. It loads the runtime (worker connection,
 * indexer, lock) with `import()` at the first `scheduler.quiet()` or the first call, so nothing heavy reaches the
 * Library entry. A failed chunk load is retried on the next call.
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { createSearchRuntime, SearchRuntime, SearchRuntimeDeps } from './runtime';
import type { SearchClient, SearchStatus } from './types';

export type SearchClientDeps = SearchRuntimeDeps;

/** Loads the runtime chunk (a test seam; the default is a literal `import()`). */
export type SearchRuntimeLoader = () => Promise<{
  readonly createSearchRuntime: typeof createSearchRuntime;
}>;

const IDLE_STATUS: SearchStatus = { indexing: false, pendingPages: 0 };

type Listeners = Set<() => void>;

function emitAll(listeners: Listeners): void {
  for (const listener of [...listeners]) listener();
}

function subscriber(listeners: Listeners): (listener: () => void) => Unsubscribe {
  return (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
}

export function createSearchClient(
  deps: SearchClientDeps,
  load: SearchRuntimeLoader = () => import('./runtime'),
): SearchClient {
  const status: Listeners = new Set();
  const index: Listeners = new Set();
  const holder: Listeners = new Set();
  const quiet = new AbortController();
  let runtime: SearchRuntime | null = null;
  let loading: Promise<SearchRuntime> | null = null;
  let disposed = false;

  const start = (): Promise<SearchRuntime> => {
    loading ??= load().then(
      ({ createSearchRuntime }) => {
        if (disposed) throw new Error('search: disposed');
        const next = createSearchRuntime(deps);
        next.subscribe(() => {
          emitAll(status);
        });
        next.subscribeIndex(() => {
          emitAll(index);
        });
        next.subscribeHolder(() => {
          emitAll(holder);
        });
        runtime = next;
        emitAll(status);
        emitAll(holder);
        return next;
      },
      (error: unknown) => {
        loading = null;
        throw error;
      },
    );
    return loading;
  };

  deps.scheduler
    .quiet(undefined, quiet.signal)
    .then(start)
    .catch(() => undefined);

  return {
    status: () => runtime?.status() ?? IDLE_STATUS,
    subscribe: subscriber(status),
    subscribeIndex: subscriber(index),
    isHolder: () => runtime?.isHolder() ?? false,
    subscribeHolder: subscriber(holder),
    query: async (text, options) => (await start()).query(text, options),
    find: async (notebookId, text) => (await start()).find(notebookId, text),
    clearHandwriting: async () => {
      await (await start()).clearHandwriting();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      quiet.abort();
      runtime?.dispose();
      runtime = null;
      status.clear();
      index.clear();
      holder.clear();
    },
  };
}
