import type { LockProvider, SyncEngineDeps } from '@/sync';
import type { AuthNavigation } from '@/sync/auth';
import type { UserAgentFacts } from './device';

/**
 * Browser facilities the sync composition needs (B11w Deliverable 4), behind one injectable record so tests run on
 * fakes: `fetch`, timers, randomness, Web Locks, the `nen-sync-status` channel, top-level navigation and the
 * starting visibility and connectivity. Missing Web Locks keep sync local-only (the engine needs `nen-sync`); a
 * missing `BroadcastChannel` only costs cross-tab status.
 */

export type SyncStatusChannel = SyncEngineDeps['statusChannel'];

export interface ClosableStatusChannel extends SyncStatusChannel {
  close(): void;
}

export interface SyncPlatform {
  readonly fetch: SyncEngineDeps['fetch'];
  readonly timers: SyncEngineDeps['timers'];
  readonly random: () => number;
  /** Cryptographically random bytes (`crypto.getRandomValues`). */
  readonly randomBytes: (length: number) => Uint8Array;
  readonly locks: LockProvider | null;
  readonly openStatusChannel: () => ClosableStatusChannel;
  readonly nav: AuthNavigation;
  readonly initiallyVisible: boolean;
  readonly initiallyOnline: boolean;
  readonly userAgent: UserAgentFacts;
}

export const SYNC_STATUS_CHANNEL = 'nen-sync-status';

const NO_CHANNEL: ClosableStatusChannel = {
  postMessage: () => undefined,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  close: () => undefined,
};

function wrapLocks(manager: LockManager): LockProvider {
  return {
    request: (name, options, callback) => manager.request(name, options, callback),
  };
}

export function browserSyncPlatform(win: Window): SyncPlatform {
  const navigator = win.navigator;
  // `navigator.locks` is typed as always present; older Safari and insecure origins lack it.
  const locks = (navigator as Partial<Pick<Navigator, 'locks'>>).locks;
  const Channel = (win as Window & Partial<Pick<typeof globalThis, 'BroadcastChannel'>>)
    .BroadcastChannel;
  return {
    fetch: (request) => win.fetch(request),
    timers: {
      setTimeout: (callback, ms) => win.setTimeout(callback, ms),
      clearTimeout: (handle) => {
        if (typeof handle === 'number') {
          win.clearTimeout(handle);
        }
      },
    },
    random: () => Math.random(),
    randomBytes: (length) => win.crypto.getRandomValues(new Uint8Array(length)),
    locks: locks !== undefined ? wrapLocks(locks) : null,
    openStatusChannel: () =>
      Channel !== undefined ? new Channel(SYNC_STATUS_CHANNEL) : NO_CHANNEL,
    nav: {
      href: () => win.location.href,
      hash: () => win.location.hash,
      assign: (url) => {
        win.location.assign(url);
      },
      replaceState: (url) => {
        win.history.replaceState(win.history.state, '', url);
      },
    },
    initiallyVisible: win.document.visibilityState !== 'hidden',
    initiallyOnline: navigator.onLine,
    userAgent: { userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints },
  };
}
