/**
 * The search worker connection (B10 item 2): requests over the `protocol.ts` envelopes with a per-request timeout. A
 * crashed worker (an `error` or `messageerror` event, or a request that never answers) restarts once; after a second
 * crash, or when no worker can be created, the same handler runs in-process (`./worker`, loaded on demand). Every
 * crash rejects the requests in flight and calls `onReset`: the new backend starts empty, so the indexer reloads.
 */
import { scheduleClockTimer, type Clock, type TimerCancel } from '@/lib/clock';
import { REQUEST_TIMEOUT_MS } from './constants';
import type {
  SearchRequestHandler,
  SearchRequestMap,
  SearchRequestType,
  SearchResultMap,
} from './worker';

/** The part of `Worker` the connection uses (structural, so tests pass fakes). */
export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  addEventListener(
    type: 'message' | 'error' | 'messageerror',
    listener: (event: Event) => void,
  ): void;
}

export interface ConnectionDeps {
  /** Absent or throwing: the handler runs in-process from the first request. */
  readonly createWorker?: (() => WorkerLike) | undefined;
  readonly loadFallback: () => Promise<SearchRequestHandler>;
  readonly clock: Clock;
  readonly timeoutMs?: number;
  /** A crash emptied the index; called once the replacement backend is chosen. */
  readonly onReset: () => void;
}

export type ConnectionMode = 'idle' | 'worker' | 'fallback';

export interface SearchConnection {
  request<T extends SearchRequestType>(
    type: T,
    payload: SearchRequestMap[T],
  ): Promise<SearchResultMap[T]>;
  mode(): ConnectionMode;
  dispose(): void;
}

interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly cancel: TimerCancel;
}

function replyOf(
  data: unknown,
): { id: string; ok: boolean; result?: unknown; error?: unknown } | null {
  if (typeof data !== 'object' || data === null) return null;
  const r = data as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.ok !== 'boolean') return null;
  return { id: r.id, ok: r.ok, result: r.result, error: r.error };
}

export function createSearchConnection(deps: ConnectionDeps): SearchConnection {
  const timeoutMs = deps.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const pending = new Map<string, Pending>();
  let worker: WorkerLike | null = null;
  let fallback: Promise<SearchRequestHandler> | null = null;
  let crashes = 0;
  let nextId = 0;
  let disposed = false;

  function onReply(data: unknown): void {
    const reply = replyOf(data);
    if (reply === null) return;
    const entry = pending.get(reply.id);
    if (entry === undefined) return;
    pending.delete(reply.id);
    entry.cancel();
    if (reply.ok) entry.resolve(reply.result);
    else entry.reject(new Error(typeof reply.error === 'string' ? reply.error : 'search: failed'));
  }

  function startWorker(): WorkerLike | null {
    if (deps.createWorker === undefined) return null;
    try {
      const created = deps.createWorker();
      created.addEventListener('message', (event) => {
        if (created === worker) onReply((event as MessageEvent<unknown>).data);
      });
      const onFailure = (): void => {
        if (created === worker) crash();
      };
      created.addEventListener('error', onFailure);
      created.addEventListener('messageerror', onFailure);
      return created;
    } catch {
      return null;
    }
  }

  function crash(): void {
    const dead = worker;
    worker = null;
    try {
      dead?.terminate();
    } catch {
      // Already gone.
    }
    crashes++;
    const error = new Error('search: worker crashed');
    const entries = [...pending.values()];
    pending.clear();
    for (const entry of entries) {
      entry.cancel();
      entry.reject(error);
    }
    if (disposed) return;
    // One restart; after that (or when the restart fails) the handler runs in-process.
    if (crashes <= 1) worker = startWorker();
    deps.onReset();
  }

  function useFallback(): Promise<SearchRequestHandler> {
    fallback ??= deps.loadFallback();
    return fallback;
  }

  return {
    request<T extends SearchRequestType>(
      type: T,
      payload: SearchRequestMap[T],
    ): Promise<SearchResultMap[T]> {
      if (disposed) return Promise.reject(new Error('search: disposed'));
      if (worker === null && fallback === null && crashes === 0) worker = startWorker();
      const target = worker;
      if (target === null) {
        return useFallback().then((handler) => handler.handle(type, payload) as SearchResultMap[T]);
      }
      const id = `s${String(++nextId)}`;
      return new Promise<SearchResultMap[T]>((resolve, reject) => {
        const cancel = scheduleClockTimer(deps.clock, timeoutMs, () => {
          if (pending.has(id) && target === worker) crash();
        });
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject, cancel });
        try {
          target.postMessage({ id, type, payload });
        } catch (error: unknown) {
          pending.delete(id);
          cancel();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },

    mode(): ConnectionMode {
      if (worker !== null) return 'worker';
      return fallback !== null ? 'fallback' : 'idle';
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      const entries = [...pending.values()];
      pending.clear();
      for (const entry of entries) {
        entry.cancel();
        entry.reject(new Error('search: disposed'));
      }
      try {
        worker?.terminate();
      } catch {
        // Already gone.
      }
      worker = null;
    },
  };
}
