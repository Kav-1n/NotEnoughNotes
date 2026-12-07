import type { Clock, TimerCancel } from '@/lib/clock';

interface ScheduledTimer {
  readonly id: number;
  readonly dueAtMonotonic: number;
  readonly callback: () => void;
  cancelled: boolean;
}

export interface FakeClock extends Clock {
  now(): number;
  monotonic(): number;
  setTimer(delayMs: number, callback: () => void): TimerCancel;
  /** Advances both wall and monotonic clocks by `ms` (>= 0) and fires due timers in order. */
  advance(ms: number): void;
  /** Sets the wall clock directly (may move backwards to simulate clock skew) without lowering monotonic time. */
  setWall(wallMs: number): void;
  /** Number of currently pending timers. */
  pendingTimers(): number;
}

/**
 * Deterministic injectable clock for unit and property tests (`src/test/data/fakeClock.ts`).
 */
export function createFakeClock(
  initialWallMs = 1_700_000_000_000,
  initialMonotonicMs = 0,
): FakeClock {
  let wallMs = initialWallMs;
  let monoMs = initialMonotonicMs;
  let nextTimerId = 1;
  const timers: ScheduledTimer[] = [];

  function fireDueTimers(): void {
    // Loop because timer callbacks may schedule immediate or short timers within the target window.
    for (;;) {
      let earliestIdx = -1;
      for (let i = 0; i < timers.length; i++) {
        const t = timers[i];
        if (t === undefined || t.cancelled) {
          continue;
        }
        if (t.dueAtMonotonic <= monoMs) {
          if (
            earliestIdx === -1 ||
            t.dueAtMonotonic < (timers[earliestIdx]?.dueAtMonotonic ?? Infinity) ||
            (t.dueAtMonotonic === timers[earliestIdx]?.dueAtMonotonic &&
              t.id < (timers[earliestIdx]?.id ?? Infinity))
          ) {
            earliestIdx = i;
          }
        }
      }
      if (earliestIdx === -1) {
        break;
      }
      const due = timers[earliestIdx];
      timers.splice(earliestIdx, 1);
      if (due !== undefined && !due.cancelled) {
        due.cancelled = true;
        due.callback();
      }
    }
    // Prune cancelled entries
    for (let i = timers.length - 1; i >= 0; i--) {
      if (timers[i]?.cancelled === true) {
        timers.splice(i, 1);
      }
    }
  }

  return {
    now(): number {
      return wallMs;
    },
    monotonic(): number {
      return monoMs;
    },
    setTimer(delayMs: number, callback: () => void): TimerCancel {
      const safeDelay = Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0;
      const entry: ScheduledTimer = {
        id: nextTimerId++,
        dueAtMonotonic: monoMs + safeDelay,
        callback,
        cancelled: false,
      };
      timers.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    advance(ms: number): void {
      if (!Number.isFinite(ms) || ms < 0) {
        throw new RangeError(
          `FakeClock.advance requires a non-negative finite number, got ${String(ms)}.`,
        );
      }
      const targetMono = monoMs + ms;
      const targetWall = wallMs + ms;

      // Step monotonic/wall time to each due timer in exact chronological order.
      for (;;) {
        let nextDue: ScheduledTimer | null = null;
        for (const t of timers) {
          if (!t.cancelled && t.dueAtMonotonic <= targetMono) {
            if (
              nextDue === null ||
              t.dueAtMonotonic < nextDue.dueAtMonotonic ||
              (t.dueAtMonotonic === nextDue.dueAtMonotonic && t.id < nextDue.id)
            ) {
              nextDue = t;
            }
          }
        }
        if (nextDue === null) {
          break;
        }
        const delta = Math.max(0, nextDue.dueAtMonotonic - monoMs);
        monoMs += delta;
        wallMs += delta;
        fireDueTimers();
      }

      monoMs = targetMono;
      wallMs = targetWall;
      fireDueTimers();
    },
    setWall(nextWallMs: number): void {
      wallMs = nextWallMs;
    },
    pendingTimers(): number {
      return timers.filter((t) => !t.cancelled).length;
    },
  };
}
