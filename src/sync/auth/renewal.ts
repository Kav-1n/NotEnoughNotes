import type { Clock } from '@/lib/clock';
import type { Unsubscribe } from '@/lib/emitter';
import type { OnlineSource, VisibilitySource } from '../engine/types';

/**
 * Silent renewal at a safe moment (ADR-0004 §13.1, PRD `SYNC-3`, B11w Deliverable 3). `isSafeMoment` is pure; the
 * activity tracker turns idle and visibility events into the durations it needs. B14's idle gate covers "no contact,
 * DocStore saved, no focused text box or IME, no busy blocker"; the work condition is B11w's own.
 */

export const RENEW_BEFORE_EXPIRY_MS = 5 * 60 * 1000;
export const STALE_PULL_MS = 10 * 60 * 1000;
export const IDLE_FOR_MS = 60 * 1000;
export const HIDDEN_FOR_MS = 60 * 1000;
export const SILENT_RENEWAL_BUDGET_MS = 30 * 60 * 1000;

/** Structural slice of B14's idle gate (never imported from `app`). */
export interface IdleSource {
  isIdle(): boolean;
  subscribe(cb: () => void): Unsubscribe;
}

/** Work waiting, from the engine's status. */
export interface RenewalWork {
  readonly pendingChanges: number;
  readonly pendingFiles: number;
  /** Last successful pull (wall clock), `null` if never. */
  readonly lastSyncAt: number | null;
}

export interface ActivitySnapshot {
  readonly idle: boolean;
  /** Start of the current uninterrupted idle period, `null` while not idle. */
  readonly idleSince: number | null;
  /** When the app last became visible (a cold start counts), `null` while hidden. */
  readonly visibleSince: number | null;
  /** How long the app was hidden before `visibleSince` (`Infinity` for a cold start). */
  readonly hiddenForMs: number;
  /** Whether the idle gate was broken (contact, typing, saving) since `visibleSince`. */
  readonly inputSinceVisible: boolean;
}

export interface SafeMomentInput extends ActivitySnapshot, RenewalWork {
  readonly now: number;
  readonly online: boolean;
  /** Expiry of the stored token, `null` when none is stored. */
  readonly expiresAt: number | null;
  readonly lastSilentAt: number | null;
}

/** True when the silent-renewal budget (one attempt per 30 min, across reloads) allows an attempt. */
export function silentBudgetAllows(now: number, lastSilentAt: number | null): boolean {
  // A clock that jumped far back must not block renewal for days, so the distance counts both ways.
  return lastSilentAt === null || Math.abs(now - lastSilentAt) >= SILENT_RENEWAL_BUDGET_MS;
}

/** Every ADR-0004 §13.1 condition (B11w Deliverable 3) must hold. */
export function isSafeMoment(input: SafeMomentInput): boolean {
  const { now } = input;
  if (!input.online) {
    return false;
  }
  if (input.expiresAt !== null && input.expiresAt - now > RENEW_BEFORE_EXPIRY_MS) {
    return false;
  }
  const workWaiting =
    input.pendingChanges + input.pendingFiles > 0 ||
    input.lastSyncAt === null ||
    now - input.lastSyncAt > STALE_PULL_MS;
  if (!workWaiting || !input.idle) {
    return false;
  }
  const idleLongEnough = input.idleSince !== null && now - input.idleSince >= IDLE_FOR_MS;
  const justVisible =
    input.visibleSince !== null && input.hiddenForMs >= HIDDEN_FOR_MS && !input.inputSinceVisible;
  if (!idleLongEnough && !justVisible) {
    return false;
  }
  return silentBudgetAllows(now, input.lastSilentAt);
}

export interface ActivityTracker {
  snapshot(): ActivitySnapshot;
  /** Called after every idle or visibility change the tracker saw. */
  subscribe(listener: () => void): Unsubscribe;
  dispose(): void;
}

export interface ActivityTrackerDeps {
  readonly clock: Clock;
  readonly idle: IdleSource;
  readonly visibility: VisibilitySource;
}

/**
 * Tracks the idle and visibility durations `isSafeMoment` needs. A cold start counts as "just became visible after a
 * long time hidden": the app was not running, and the first input ends that window.
 */
export function createActivityTracker(deps: ActivityTrackerDeps): ActivityTracker {
  const { clock, idle, visibility } = deps;
  const listeners = new Set<() => void>();
  const start = clock.now();
  let idleNow = idle.isIdle();
  let idleSince: number | null = idleNow ? start : null;
  let visibleNow = visibility.visible();
  let visibleSince: number | null = visibleNow ? start : null;
  let hiddenAt: number | null = visibleNow ? null : start;
  let hiddenForMs = Number.POSITIVE_INFINITY;
  let inputSinceVisible = false;

  const notify = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };
  const offIdle = idle.subscribe(() => {
    const next = idle.isIdle();
    if (next === idleNow) {
      return;
    }
    idleNow = next;
    if (next) {
      idleSince = clock.now();
    } else {
      idleSince = null;
      if (visibleNow) {
        inputSinceVisible = true;
      }
    }
    notify();
  });
  const offVisibility = visibility.subscribe(() => {
    const next = visibility.visible();
    if (next === visibleNow) {
      return;
    }
    visibleNow = next;
    const now = clock.now();
    if (next) {
      hiddenForMs = hiddenAt === null ? Number.POSITIVE_INFINITY : Math.max(0, now - hiddenAt);
      visibleSince = now;
      hiddenAt = null;
      inputSinceVisible = false;
    } else {
      hiddenAt = now;
      visibleSince = null;
    }
    notify();
  });

  return {
    snapshot: () => ({ idle: idleNow, idleSince, visibleSince, hiddenForMs, inputSinceVisible }),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      offIdle();
      offVisibility();
      listeners.clear();
    },
  };
}

/** Builds the `isSafeMoment` input from live sources. */
export function safeMomentInput(parts: {
  readonly now: number;
  readonly online: OnlineSource;
  readonly activity: ActivitySnapshot;
  readonly work: RenewalWork;
  readonly expiresAt: number | null;
  readonly lastSilentAt: number | null;
}): SafeMomentInput {
  return {
    ...parts.activity,
    ...parts.work,
    now: parts.now,
    online: parts.online.online(),
    expiresAt: parts.expiresAt,
    lastSilentAt: parts.lastSilentAt,
  };
}
