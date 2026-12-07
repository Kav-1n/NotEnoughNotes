import { type Clock, scheduleClockTimer, type TimerCancel } from '@/lib/clock';
import type {
  LockProvider,
  OnlineSource,
  SyncLock,
  SyncStatusChannel,
  SyncTimers,
  VisibilitySource,
} from '../engine/types';

/**
 * Small deterministic doubles for the browser surfaces the engine touches (B11 Deliverable 10):
 * Web Locks, page visibility, online state, the `nen-sync-status` channel and timers over the
 * injected `Clock`. Non-test source: no DOM-only or Node-only APIs.
 */

/** `SyncTimers` over `Clock.setTimer` (the fake clock in tests). */
export function createClockTimers(clock: Clock): SyncTimers {
  return {
    setTimeout(callback, ms) {
      return scheduleClockTimer(clock, ms, callback);
    },
    clearTimeout(handle) {
      if (typeof handle === 'function') {
        (handle as TimerCancel)();
      }
    },
  };
}

export interface FakeLockManager {
  /** A `navigator.locks`-shaped provider for one tab. */
  provider(tab: string): LockProvider;
  /** Tab currently holding `name`, or `null`. */
  holder(name: string): string | null;
  /** Number of queued (not yet granted) requests for `name`. */
  queued(name: string): number;
}

interface LockWaiter {
  readonly tab: string;
  readonly grant: () => void;
}

export function createFakeLockManager(): FakeLockManager {
  const holders = new Map<string, string>();
  const queues = new Map<string, LockWaiter[]>();

  function release(name: string): void {
    holders.delete(name);
    const queue = queues.get(name) ?? [];
    const next = queue.shift();
    if (next !== undefined) {
      next.grant();
    }
  }

  return {
    provider(tab) {
      return {
        request<T>(
          name: string,
          options: {
            readonly mode?: 'exclusive';
            readonly ifAvailable?: boolean;
            readonly signal?: AbortSignal;
          },
          callback: (lock: SyncLock | null) => Promise<T>,
        ): Promise<T> {
          const run = async (): Promise<T> => {
            holders.set(name, tab);
            try {
              return await callback({ name });
            } finally {
              release(name);
            }
          };
          if (!holders.has(name) && (queues.get(name)?.length ?? 0) === 0) {
            return run();
          }
          if (options.ifAvailable === true) {
            return callback(null);
          }
          return new Promise<T>((resolve, reject) => {
            if (options.signal?.aborted === true) {
              reject(new DOMException('The operation was aborted.', 'AbortError'));
              return;
            }
            const queue = queues.get(name) ?? [];
            queues.set(name, queue);
            const waiter: LockWaiter = {
              tab,
              grant: () => {
                options.signal?.removeEventListener('abort', onAbort);
                run().then(resolve, reject);
              },
            };
            const onAbort = (): void => {
              const index = queue.indexOf(waiter);
              if (index >= 0) {
                queue.splice(index, 1);
              }
              reject(new DOMException('The operation was aborted.', 'AbortError'));
            };
            options.signal?.addEventListener('abort', onAbort, { once: true });
            queue.push(waiter);
          });
        },
      };
    },
    holder(name) {
      return holders.get(name) ?? null;
    },
    queued(name) {
      return queues.get(name)?.length ?? 0;
    },
  };
}

export interface FakeVisibility extends VisibilitySource {
  setVisible(visible: boolean): void;
}

export function createFakeVisibility(initial = true): FakeVisibility {
  let visible = initial;
  const listeners = new Set<() => void>();
  return {
    visible: () => visible,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setVisible(next) {
      if (next !== visible) {
        visible = next;
        for (const listener of [...listeners]) {
          listener();
        }
      }
    },
  };
}

export interface FakeOnline extends OnlineSource {
  setOnline(online: boolean): void;
}

export function createFakeOnline(initial = true): FakeOnline {
  let online = initial;
  const listeners = new Set<() => void>();
  return {
    online: () => online,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setOnline(next) {
      if (next !== online) {
        online = next;
        for (const listener of [...listeners]) {
          listener();
        }
      }
    },
  };
}

export interface StatusChannelHub {
  /** A new `BroadcastChannel`-shaped endpoint; messages reach every other endpoint (async). */
  channel(): SyncStatusChannel;
  /** Every message posted so far (for privacy assertions). */
  readonly posted: unknown[];
}

export function createStatusChannelHub(): StatusChannelHub {
  type Listener = (event: { readonly data: unknown }) => void;
  const endpoints = new Set<Set<Listener>>();
  const posted: unknown[] = [];
  return {
    posted,
    channel() {
      const listeners = new Set<Listener>();
      endpoints.add(listeners);
      return {
        postMessage(message) {
          const data = structuredClone(message);
          posted.push(data);
          for (const other of endpoints) {
            if (other === listeners) {
              continue;
            }
            for (const listener of [...other]) {
              queueMicrotask(() => {
                listener({ data });
              });
            }
          }
        },
        addEventListener(_type, listener) {
          listeners.add(listener);
        },
        removeEventListener(_type, listener) {
          listeners.delete(listener);
        },
      };
    },
  };
}
