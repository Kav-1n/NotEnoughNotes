/**
 * The recognition worker connection (B10 items 9 and 10): requests over the `protocol.ts` envelopes. The worker
 * starts on the first request and `terminate()` stops it (the runtime calls it after `RECOGNITION_IDLE_MS` without
 * work, so the model's memory is returned). A crash (an `error` or `messageerror` event, or a request that outlives
 * its timeout) rejects every request in flight; the next request starts a new worker, at most `MAX_RESTARTS` times
 * per session, after which every request fails (ORT never runs on the main thread). `download` has no timeout: its
 * duration depends on the network. Id-less messages are worker events (`progress`).
 */
import { scheduleClockTimer, type Clock, type TimerCancel } from '@/lib/clock';
import { RECOGNITION_TIMEOUT_MS } from './constants';
import {
  transferOf,
  type RecognitionProgressEvent,
  type RecognitionRequestMap,
  type RecognitionRequestType,
  type RecognitionResultMap,
} from './protocol';

/** The part of `Worker` the connection uses (structural, so tests pass fakes). */
export interface WorkerLike {
  /** `transfer`: the request's own packed buffers (`transferOf`), moved to the worker instead of copied. */
  postMessage(message: unknown, transfer: ArrayBuffer[]): void;
  terminate(): void;
  addEventListener(
    type: 'message' | 'error' | 'messageerror',
    listener: (event: Event) => void,
  ): void;
}

export interface RecognitionConnectionDeps {
  readonly createWorker: () => WorkerLike;
  readonly clock: Clock;
  readonly timeoutMs?: number;
  readonly onEvent: (event: RecognitionProgressEvent) => void;
}

export interface RecognitionConnection {
  request<T extends RecognitionRequestType>(
    type: T,
    payload: RecognitionRequestMap[T],
  ): Promise<RecognitionResultMap[T]>;
  /** Posts to a running worker without waiting (pause and resume); never starts one. */
  notify(type: 'pause' | 'resume' | 'cancel'): void; // message types: catalogue-guard: not-an-icon
  /** True while a worker is running. */
  running(): boolean;
  /** Requests in flight. */
  busy(): boolean;
  /** Stops the worker (not a crash): requests in flight are rejected. */
  terminate(): void;
  dispose(): void;
}

/** A crashed or unresponsive worker is replaced this many times per session. */
export const MAX_RESTARTS = 2;

export const WORKER_CRASHED = 'recognition: worker crashed';
export const WORKER_STOPPED = 'recognition: worker stopped';
export const WORKER_UNAVAILABLE = 'recognition: worker unavailable';

interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly cancel: TimerCancel;
}

function isProgressEvent(data: unknown): data is RecognitionProgressEvent {
  if (typeof data !== 'object' || data === null) return false;
  const r = data as Record<string, unknown>;
  return r.type === 'progress' && typeof r.done === 'number' && typeof r.total === 'number';
}

export function createRecognitionConnection(
  deps: RecognitionConnectionDeps,
): RecognitionConnection {
  const timeoutMs = deps.timeoutMs ?? RECOGNITION_TIMEOUT_MS;
  const pending = new Map<string, Pending>();
  let worker: WorkerLike | null = null;
  let crashes = 0;
  let nextId = 0;
  let disposed = false;

  function onMessage(data: unknown): void {
    if (typeof data !== 'object' || data === null) return;
    const r = data as Record<string, unknown>;
    if (typeof r.id !== 'string') {
      if (isProgressEvent(data)) deps.onEvent(data);
      return;
    }
    const entry = pending.get(r.id);
    if (entry === undefined || typeof r.ok !== 'boolean') return;
    pending.delete(r.id);
    entry.cancel();
    if (r.ok) entry.resolve(r.result);
    else entry.reject(new Error(typeof r.error === 'string' ? r.error : 'recognition: failed'));
  }

  function rejectAll(message: string): void {
    const error = new Error(message);
    const entries = [...pending.values()];
    pending.clear();
    for (const entry of entries) {
      entry.cancel();
      entry.reject(error);
    }
  }

  function stop(message: string): void {
    const dead = worker;
    worker = null;
    try {
      dead?.terminate();
    } catch {
      // Already gone.
    }
    rejectAll(message);
  }

  function crash(): void {
    crashes++;
    stop(WORKER_CRASHED);
  }

  function ensureWorker(): WorkerLike | null {
    if (worker !== null) return worker;
    if (disposed || crashes > MAX_RESTARTS) return null;
    try {
      const created = deps.createWorker();
      created.addEventListener('message', (event) => {
        if (created === worker) onMessage((event as MessageEvent<unknown>).data);
      });
      const onFailure = (): void => {
        if (created === worker) crash();
      };
      created.addEventListener('error', onFailure);
      created.addEventListener('messageerror', onFailure);
      worker = created;
      return created;
    } catch {
      crashes++;
      return null;
    }
  }

  return {
    request<T extends RecognitionRequestType>(
      type: T,
      payload: RecognitionRequestMap[T],
    ): Promise<RecognitionResultMap[T]> {
      const target = ensureWorker();
      if (target === null) return Promise.reject(new Error(WORKER_UNAVAILABLE));
      const id = `r${String(++nextId)}`;
      return new Promise<RecognitionResultMap[T]>((resolve, reject) => {
        const cancel =
          type === 'download'
            ? () => undefined
            : scheduleClockTimer(deps.clock, timeoutMs, () => {
                if (pending.has(id) && target === worker) crash();
              });
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject, cancel });
        try {
          target.postMessage({ id, type, payload }, transferOf(payload));
        } catch (error: unknown) {
          pending.delete(id);
          cancel();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },

    notify(type): void {
      if (worker === null) return;
      try {
        worker.postMessage({ id: `n${String(++nextId)}`, type, payload: null }, []);
      } catch {
        // A dead worker: its error event follows.
      }
    },

    running: () => worker !== null,
    busy: () => pending.size > 0,

    terminate(): void {
      stop(WORKER_STOPPED);
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      stop(WORKER_STOPPED);
    },
  };
}
