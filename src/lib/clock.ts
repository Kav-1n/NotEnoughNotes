export type TimerCancel = () => void;

/**
 * Injectable clock abstraction (ADR-0007 §4, ARCHITECTURE §6.2).
 * `now()` returns wall-clock milliseconds since the Unix epoch.
 * `monotonic()` returns monotonic milliseconds for frame/interval measurements.
 * `setTimer` is an optional deterministic timer hook implemented by `FakeClock` in tests;
 * production callers fall back to `globalThis.setTimeout`.
 */
export interface Clock {
  now(): number;
  monotonic?(): number;
  setTimer?(delayMs: number, callback: () => void): TimerCancel;
}

export interface SystemClock extends Clock {
  monotonic(): number;
  setTimer(delayMs: number, callback: () => void): TimerCancel;
}

/**
 * Reads monotonic time from `clock`, falling back to `clock.now()` when a minimal `{ now }`
 * double is supplied.
 */
export function monotonicNow(clock: Clock): number {
  return typeof clock.monotonic === 'function' ? clock.monotonic() : clock.now();
}

/**
 * Schedules a one-shot callback after `delayMs`, using `clock.setTimer` when provided
 * (deterministic fake clocks) or `globalThis.setTimeout` otherwise.
 * Calling the returned cancel function is idempotent.
 */
export function scheduleClockTimer(
  clock: Clock,
  delayMs: number,
  callback: () => void,
): TimerCancel {
  const safeDelay = Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0;
  if (typeof clock.setTimer === 'function') {
    return clock.setTimer(safeDelay, callback);
  }
  let cancelled = false;
  const handle = globalThis.setTimeout(() => {
    if (cancelled) return;
    cancelled = true;
    callback();
  }, safeDelay);
  return () => {
    if (cancelled) return;
    cancelled = true;
    globalThis.clearTimeout(handle);
  };
}

/**
 * Production clock backed by `Date.now()`, `performance.now()`, and `setTimeout`.
 */
export const systemClock: SystemClock = {
  now(): number {
    return Date.now();
  },
  monotonic(): number {
    return typeof globalThis.performance !== 'undefined' &&
      typeof globalThis.performance.now === 'function'
      ? globalThis.performance.now()
      : Date.now();
  },
  setTimer(delayMs: number, callback: () => void): TimerCancel {
    const safeDelay = Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0;
    let cancelled = false;
    const handle = globalThis.setTimeout(() => {
      if (cancelled) return;
      cancelled = true;
      callback();
    }, safeDelay);
    return () => {
      if (cancelled) return;
      cancelled = true;
      globalThis.clearTimeout(handle);
    };
  },
};
