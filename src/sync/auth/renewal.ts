import type { Clock } from '@/lib/clock';
import type { Unsubscribe } from '@/lib/emitter';
import type { OnlineSource, SyncTimers, VisibilitySource } from '../engine/types';
import type { AuthState } from './types';

/**
 * Silent renewal at a safe moment (ADR-0004 §13.1, PRD `SYNC-3`, B11w Deliverable 3). `isSafeMoment` is pure; the
 * activity tracker turns idle and visibility events into the durations it needs. B14's idle gate covers "no contact,
 * DocStore saved, no focused text box or IME, no busy blocker"; the work condition is B11w's own. The scheduler
 * re-checks the rule on every event and arms one timer for the moment time alone can make it hold.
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

/**
 * Every ADR-0004 §13.1 condition (B11w Deliverable 3) must hold, and the app is visible: a redirect that starts in a
 * hidden (possibly suspended) Home Screen app may never finish, and the "just visible" rule covers the return.
 */
export function isSafeMoment(input: SafeMomentInput): boolean {
  const { now } = input;
  if (!input.online || input.visibleSince === null) {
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
  const justVisible = input.hiddenForMs >= HIDDEN_FOR_MS && !input.inputSinceVisible;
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
    // Only the three work fields: a whole engine status passed as `work` must not add or override anything.
    pendingChanges: parts.work.pendingChanges,
    pendingFiles: parts.work.pendingFiles,
    lastSyncAt: parts.work.lastSyncAt,
    now: parts.now,
    online: parts.online.online(),
    expiresAt: parts.expiresAt,
    lastSilentAt: parts.lastSilentAt,
  };
}

/**
 * The earliest time at which `isSafeMoment` holds if no event happens before it (`input.now` when it holds now), or
 * `null` when only an event can make it hold (back online, visible, idle again, a status change). The expiry, stale
 * pull and idle conditions stay true once true until some event, so they all hold from the latest of their times on;
 * the 30-min budget then holds unless that time is within 30 min of `lastSilentAt` (it may lie ahead after a clock
 * jump back), in which case the budget's end is the answer.
 */
export function nextSafeMomentAt(input: SafeMomentInput): number | null {
  const { now, lastSilentAt } = input;
  if (!input.online || input.visibleSince === null || !input.idle) {
    return null;
  }
  const times: number[] = [now];
  if (input.expiresAt !== null && input.expiresAt - now > RENEW_BEFORE_EXPIRY_MS) {
    times.push(input.expiresAt - RENEW_BEFORE_EXPIRY_MS);
  }
  const pending = input.pendingChanges + input.pendingFiles > 0;
  if (!pending && input.lastSyncAt !== null && now - input.lastSyncAt <= STALE_PULL_MS) {
    times.push(input.lastSyncAt + STALE_PULL_MS + 1);
  }
  const justVisible = input.hiddenForMs >= HIDDEN_FOR_MS && !input.inputSinceVisible;
  if (!justVisible) {
    if (input.idleSince === null) {
      return null;
    }
    times.push(input.idleSince + IDLE_FOR_MS);
  }
  const at = Math.max(...times);
  if (lastSilentAt !== null && !silentBudgetAllows(at, lastSilentAt)) {
    return lastSilentAt + SILENT_RENEWAL_BUDGET_MS;
  }
  return at;
}

/** After an attempt that did not leave the page, the next one waits at least this long (no tight loop). */
export const RENEWAL_RETRY_MS = 60 * 1000;
/** Timer bounds: never sooner than 1 s, never later than 24 h (a long sleep is simply re-checked). */
export const RENEWAL_TIMER_MIN_MS = 1000;
export const RENEWAL_TIMER_MAX_MS = 24 * 60 * 60 * 1000;

/** What the scheduler reads from the provider (never a token). */
export interface RenewalInputs {
  /** Expiry of the stored token, `null` when none is stored. */
  readonly expiresAt: number | null;
  readonly lastSilentAt: number | null;
  /**
   * The stored token is the one a silent attempt answered with `login_required`, `interaction_required` or
   * `consent_required`: Google wants the user, so only Reconnect (a tap) helps and no silent retry is made.
   */
  readonly silentFailed: boolean;
}

/** Structural slice of `WebTokenAuth`. */
export interface RenewalAuth {
  state(): AuthState;
  subscribe(listener: () => void): Unsubscribe;
  /** The S7/S8 problem of the last verify; renewal waits while one is open. */
  problem(): string | null;
  renewal(): RenewalInputs;
  renewSilently(): Promise<'renewed' | 'navigating' | 'unavailable'>;
}

export interface RenewalSchedulerDeps {
  readonly clock: Clock;
  readonly timers: SyncTimers;
  readonly online: OnlineSource;
  /** The tracker the provider's own safe-moment check reads, so both judge the same moment. */
  readonly activity: ActivityTracker;
  readonly auth: RenewalAuth;
  /** Work waiting (the engine's status). */
  readonly work: () => RenewalWork;
  /** Called whenever the work inputs may have changed (the engine's `subscribe`). */
  readonly subscribeWork: (listener: () => void) => Unsubscribe;
  /** Ids only. */
  readonly onDiagnostic?: ((id: string) => void) | undefined;
}

export interface RenewalScheduler {
  /** Re-checks the rule now; every subscribed change calls it too. */
  evaluate(): void;
  /** When the armed timer fires, `null` when none is armed. */
  nextCheckAt(): number | null;
  dispose(): void;
}

/**
 * Runs `renewSilently()` at the first safe moment while a token is stored and verified or waiting in Reconnect
 * (B11w Deliverable 3). It never polls: it re-checks on idle, visibility, online, auth and engine changes, and arms
 * one timer for the moment time alone makes the rule hold (token expiry window, 60 s idle, stale pull, 30-min budget).
 * The engine's `AuthError` → `renewSilently()` path goes through the provider's same rule and the same tracker.
 */
export function createRenewalScheduler(deps: RenewalSchedulerDeps): RenewalScheduler {
  const { clock, timers, online, activity, auth } = deps;
  let timer: unknown = null;
  let dueAt: number | null = null;
  let inFlight = false;
  let retryAt = Number.NEGATIVE_INFINITY;
  let disposed = false;

  const diagnostic = (id: string): void => {
    try {
      deps.onDiagnostic?.(id);
    } catch {
      // Diagnostics never break renewal.
    }
  };
  const disarm = (): void => {
    if (timer !== null) {
      timers.clearTimeout(timer);
    }
    timer = null;
    dueAt = null;
  };
  const arm = (at: number, now: number): void => {
    const delay = Math.min(Math.max(at - now, RENEWAL_TIMER_MIN_MS), RENEWAL_TIMER_MAX_MS);
    dueAt = now + delay;
    timer = timers.setTimeout(() => {
      timer = null;
      dueAt = null;
      evaluate();
    }, delay);
  };

  const settle = (result: 'renewed' | 'navigating' | 'unavailable'): void => {
    inFlight = false;
    if (disposed) {
      return;
    }
    if (result !== 'renewed') {
      // `navigating`: the page is leaving; if it somehow stays, the 30-min budget already holds the next try.
      retryAt = clock.now() + RENEWAL_RETRY_MS;
    }
    evaluate();
  };

  function evaluate(): void {
    if (disposed || inFlight) {
      return;
    }
    disarm();
    const { status } = auth.state();
    if ((status !== 'verified' && status !== 'reconnect') || auth.problem() !== null) {
      return;
    }
    const inputs = auth.renewal();
    if (inputs.expiresAt === null || inputs.silentFailed) {
      return;
    }
    const now = clock.now();
    const input = safeMomentInput({
      now,
      online,
      activity: activity.snapshot(),
      work: deps.work(),
      expiresAt: inputs.expiresAt,
      lastSilentAt: inputs.lastSilentAt,
    });
    if (now >= retryAt && isSafeMoment(input)) {
      inFlight = true;
      diagnostic('auth.renewAtSafeMoment');
      auth.renewSilently().then(settle, () => {
        diagnostic('auth.renewFailed');
        settle('unavailable');
      });
      return;
    }
    const at = nextSafeMomentAt(input);
    if (at !== null) {
      arm(Math.max(at, retryAt), now);
    }
  }

  const offs = [
    activity.subscribe(evaluate),
    online.subscribe(evaluate),
    auth.subscribe(evaluate),
    deps.subscribeWork(evaluate),
  ];
  evaluate();

  return {
    evaluate,
    nextCheckAt: () => dueAt,
    dispose() {
      disposed = true;
      disarm();
      for (const off of offs) {
        off();
      }
    },
  };
}
