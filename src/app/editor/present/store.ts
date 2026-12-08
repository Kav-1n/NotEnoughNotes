/**
 * Ephemeral presentation mode state store (APP-4, B14p Deliverable 5).
 *
 * Intentionally NOT persisted: each editor open starts outside presentation mode.
 * Holds the active wake-lock release handle and guarantees idempotent exit.
 */
import { useSyncExternalStore } from 'react';
import { createEmitter } from '@/lib/emitter';

export interface PresentSnapshot {
  readonly presenting: boolean;
}

const INITIAL: PresentSnapshot = Object.freeze({ presenting: false });

const emitter = createEmitter();
let state: PresentSnapshot = INITIAL;
let wakeLockRelease: (() => void) | null = null;
let sessionToken = 0;

function releaseWakeLock(): void {
  const release = wakeLockRelease;
  wakeLockRelease = null;
  if (release !== null) {
    try {
      release();
    } catch {
      // Best-effort wake lock release.
    }
  }
}

export const presentStore = {
  getSnapshot: (): PresentSnapshot => state,
  subscribe: (cb: () => void) => emitter.subscribe(cb),

  /** Enters presentation mode and acquires a best-effort wake lock. Returns true if entered. */
  enter(acquireWakeLock: () => Promise<() => void>): boolean {
    if (state.presenting) return false;
    const token = ++sessionToken;
    state = Object.freeze({ presenting: true });
    emitter.emit();

    void Promise.resolve()
      .then(() => acquireWakeLock())
      .then(
        (release) => {
          if (sessionToken !== token || !state.presenting) {
            try {
              release();
            } catch {
              // Best-effort release if exited before lock resolved.
            }
            return;
          }
          wakeLockRelease = release;
        },
        () => {
          // Best-effort: wake lock failure never blocks presentation mode.
        },
      );

    return true;
  },

  /** Exits presentation mode and releases any wake lock. Idempotent; returns true if exited. */
  exit(): boolean {
    if (!state.presenting) {
      releaseWakeLock();
      return false;
    }
    sessionToken++;
    state = INITIAL;
    releaseWakeLock();
    emitter.emit();
    return true;
  },

  /** Resets store state (for tests). */
  reset(): void {
    sessionToken++;
    releaseWakeLock();
    if (state.presenting) {
      state = INITIAL;
      emitter.emit();
    }
  },
};

export function usePresentStore<T>(selector: (s: PresentSnapshot) => T): T {
  return useSyncExternalStore(
    presentStore.subscribe,
    () => selector(presentStore.getSnapshot()),
    () => selector(INITIAL),
  );
}
