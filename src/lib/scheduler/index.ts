import { type Clock, monotonicNow, scheduleClockTimer, type TimerCancel } from '@/lib/clock';
import { createEmitter, type Unsubscribe } from '@/lib/emitter';

/**
 * Priority-ordered background lanes (ARCHITECTURE §4, §6.1 as amended A4 F10; ADR-0002 §3).
 */
export const LANES = [
  'visible',
  'compaction',
  'sync',
  'prefetch',
  'thumbnails',
  'indexing',
] as const;

export type Lane = (typeof LANES)[number];

export const DEFAULT_FRAME_BUDGET_MS = 8;
export const CONTACT_COOLDOWN_MS = 150;
export const STARVATION_QUIET_MS = 2_000;
const FALLBACK_FRAME_DELAY_MS = 16;

export interface Deadline {
  timeRemaining(): number;
}

export interface Task {
  readonly lane: Lane;
  readonly label: string;
  run(deadline: Deadline): boolean;
}

export interface FrameSource {
  request(cb: () => void): Unsubscribe;
}

export interface Scheduler {
  beginContact(): Unsubscribe;
  readonly inContact: boolean;
  enqueue(task: Task, signal?: AbortSignal): Promise<void>;
  quiet(minMs?: number, signal?: AbortSignal): Promise<void>;
  subscribe(listener: () => void): Unsubscribe;
}

export interface SchedulerOptions {
  readonly clock: Clock;
  readonly frames: FrameSource;
  readonly budgetMs?: number;
}

function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/**
 * Browser / fallback frame source:
 * - Uses `requestAnimationFrame` while visible when available.
 * - Falls back to `setTimeout` while hidden or when `requestAnimationFrame` is unavailable.
 * - If the document transitions to `hidden` while waiting on `requestAnimationFrame`,
 *   switches to `setTimeout` so work does not stall indefinitely.
 */
export function createFrameSource(): FrameSource {
  return {
    request(cb: () => void): Unsubscribe {
      let settled = false;
      let rafId: number | null = null;
      let timerId: ReturnType<typeof globalThis.setTimeout> | null = null;

      const cleanupVisibility = (): void => {
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibilityChange);
        }
      };

      const fire = (): void => {
        if (settled) return;
        settled = true;
        rafId = null;
        timerId = null;
        cleanupVisibility();
        cb();
      };

      const onVisibilityChange = (): void => {
        if (settled || !isDocumentHidden() || rafId === null) {
          return;
        }
        if (typeof globalThis.cancelAnimationFrame === 'function') {
          globalThis.cancelAnimationFrame(rafId);
        }
        rafId = null;
        cleanupVisibility();
        timerId = globalThis.setTimeout(fire, 0);
      };

      if (typeof globalThis.requestAnimationFrame === 'function' && !isDocumentHidden()) {
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', onVisibilityChange);
        }
        rafId = globalThis.requestAnimationFrame(() => {
          fire();
        });
      } else {
        timerId = globalThis.setTimeout(fire, FALLBACK_FRAME_DELAY_MS);
      }

      return () => {
        if (settled) return;
        settled = true;
        cleanupVisibility();
        if (rafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
          globalThis.cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (timerId !== null) {
          globalThis.clearTimeout(timerId);
          timerId = null;
        }
      };
    },
  };
}

interface QueuedTask {
  readonly task: Task;
  readonly resolve: () => void;
  readonly reject: (reason: unknown) => void;
  aborted: boolean;
  cleanupAbort: (() => void) | null;
}

interface QuietWaiter {
  readonly minMs: number;
  readonly resolve: () => void;
  readonly reject: (reason: unknown) => void;
  settled: boolean;
  cancelTimer: TimerCancel | null;
  cleanupAbort: (() => void) | null;
}

const NON_VISIBLE_LANES: readonly Lane[] = [
  'compaction',
  'sync',
  'prefetch',
  'thumbnails',
  'indexing',
];

/**
 * Creates the app-wide ink-first scheduler (ARCHITECTURE §4, §6.1; ADR-0002 §3).
 */
export function createScheduler(opts: SchedulerOptions): Scheduler {
  const { clock, frames } = opts;
  const budgetMs = opts.budgetMs ?? DEFAULT_FRAME_BUDGET_MS;
  const events = createEmitter();

  const queues: Record<Lane, QueuedTask[]> = {
    visible: [],
    compaction: [],
    sync: [],
    prefetch: [],
    thumbnails: [],
    indexing: [],
  };

  const quietWaitMs: Record<Lane, number> = {
    visible: 0,
    compaction: 0,
    sync: 0,
    prefetch: 0,
    thumbnails: 0,
    indexing: 0,
  };

  let activeContacts = 0;
  let lastContactEndedAt: number | null = null;
  let lastQuietAccountedAt: number | null = null;
  let cancelPendingFrame: Unsubscribe | null = null;
  let cancelCooldownTimer: TimerCancel | null = null;
  const quietWaiters = new Set<QuietWaiter>();

  function isBackgroundRunnable(now: number): boolean {
    if (activeContacts > 0) {
      return false;
    }
    if (lastContactEndedAt === null) {
      return true;
    }
    return now - lastContactEndedAt >= CONTACT_COOLDOWN_MS;
  }

  function hasNonVisibleTasks(): boolean {
    for (const lane of NON_VISIBLE_LANES) {
      if (queues[lane].length > 0) {
        return true;
      }
    }
    return false;
  }

  function accrueQuietTime(now: number): void {
    if (!isBackgroundRunnable(now)) {
      lastQuietAccountedAt = null;
      return;
    }
    let base: number;
    if (lastContactEndedAt !== null) {
      const quietFloor = lastContactEndedAt + CONTACT_COOLDOWN_MS;
      base =
        lastQuietAccountedAt !== null ? Math.max(lastQuietAccountedAt, quietFloor) : quietFloor;
    } else {
      base = lastQuietAccountedAt ?? now;
    }
    const delta = Math.max(0, now - base);
    if (delta > 0) {
      for (const lane of NON_VISIBLE_LANES) {
        if (queues[lane].length > 0) {
          quietWaitMs[lane] += delta;
        } else {
          quietWaitMs[lane] = 0;
        }
      }
    }
    lastQuietAccountedAt = now;
  }

  function clearCooldownTimer(): void {
    if (cancelCooldownTimer !== null) {
      const cancel = cancelCooldownTimer;
      cancelCooldownTimer = null;
      cancel();
    }
  }

  function armCooldownIfNeeded(now: number): void {
    if (activeContacts > 0 || !hasNonVisibleTasks() || lastContactEndedAt === null) {
      clearCooldownTimer();
      return;
    }
    const elapsed = now - lastContactEndedAt;
    if (elapsed >= CONTACT_COOLDOWN_MS) {
      clearCooldownTimer();
      return;
    }
    if (cancelCooldownTimer !== null) {
      return;
    }
    const remaining = CONTACT_COOLDOWN_MS - elapsed;
    cancelCooldownTimer = scheduleClockTimer(clock, remaining, () => {
      cancelCooldownTimer = null;
      const wakeNow = monotonicNow(clock);
      accrueQuietTime(wakeNow);
      settleReadyQuietWaiters(wakeNow);
      scheduleWorkIfNeeded(wakeNow);
    });
  }

  function settleWaiter(waiter: QuietWaiter): void {
    if (waiter.settled) return;
    waiter.settled = true;
    if (waiter.cancelTimer !== null) {
      const cancel = waiter.cancelTimer;
      waiter.cancelTimer = null;
      cancel();
    }
    if (waiter.cleanupAbort !== null) {
      const cleanup = waiter.cleanupAbort;
      waiter.cleanupAbort = null;
      cleanup();
    }
    quietWaiters.delete(waiter);
    waiter.resolve();
  }

  function rearmQuietWaiter(waiter: QuietWaiter, now: number): void {
    if (waiter.settled) return;
    if (waiter.cancelTimer !== null) {
      const cancel = waiter.cancelTimer;
      waiter.cancelTimer = null;
      cancel();
    }
    if (activeContacts > 0) {
      return;
    }
    if (lastContactEndedAt === null || waiter.minMs <= 0) {
      settleWaiter(waiter);
      return;
    }
    const elapsed = now - lastContactEndedAt;
    if (elapsed >= waiter.minMs) {
      settleWaiter(waiter);
      return;
    }
    const remaining = waiter.minMs - elapsed;
    waiter.cancelTimer = scheduleClockTimer(clock, remaining, () => {
      waiter.cancelTimer = null;
      const wakeNow = monotonicNow(clock);
      if (
        activeContacts === 0 &&
        (lastContactEndedAt === null || wakeNow - lastContactEndedAt >= waiter.minMs)
      ) {
        settleWaiter(waiter);
      } else {
        rearmQuietWaiter(waiter, wakeNow);
      }
    });
  }

  function settleReadyQuietWaiters(now: number): void {
    if (activeContacts > 0 || quietWaiters.size === 0) {
      return;
    }
    for (const waiter of [...quietWaiters]) {
      if (
        lastContactEndedAt === null ||
        waiter.minMs <= 0 ||
        now - lastContactEndedAt >= waiter.minMs
      ) {
        settleWaiter(waiter);
      } else if (waiter.cancelTimer === null) {
        rearmQuietWaiter(waiter, now);
      }
    }
  }

  function hasRunnableTaskNow(now: number): boolean {
    if (queues.visible.length > 0) {
      return true;
    }
    if (!isBackgroundRunnable(now)) {
      return false;
    }
    return hasNonVisibleTasks();
  }

  function scheduleWorkIfNeeded(now: number): void {
    if (hasRunnableTaskNow(now)) {
      clearCooldownTimer();
      cancelPendingFrame ??= frames.request(onFrame);
      return;
    }
    if (cancelPendingFrame !== null) {
      const cancel = cancelPendingFrame;
      cancelPendingFrame = null;
      cancel();
    }
    armCooldownIfNeeded(now);
  }

  function pickStarvedLane(): Lane | null {
    let bestLane: Lane | null = null;
    let bestWait = STARVATION_QUIET_MS;
    for (const lane of NON_VISIBLE_LANES) {
      if (queues[lane].length > 0 && quietWaitMs[lane] > bestWait) {
        bestWait = quietWaitMs[lane];
        bestLane = lane;
      }
    }
    return bestLane;
  }

  function pickNextNormalLane(backgroundAllowed: boolean): Lane | null {
    if (queues.visible.length > 0) {
      return 'visible';
    }
    if (!backgroundAllowed) {
      return null;
    }
    for (const lane of NON_VISIBLE_LANES) {
      if (queues[lane].length > 0) {
        return lane;
      }
    }
    return null;
  }

  function executeLaneHead(lane: Lane, deadline: Deadline): 'completed' | 'yielded' {
    const queue = queues[lane];
    const head = queue[0];
    if (head === undefined) {
      return 'completed';
    }

    if (lane !== 'visible') {
      quietWaitMs[lane] = 0;
    }

    let moreWork = false;
    let thrown: { error: unknown } | null = null;
    try {
      moreWork = head.task.run(deadline);
    } catch (error: unknown) {
      thrown = { error };
    }

    if (head.aborted) {
      if (queue[0] === head) {
        queue.shift();
      }
      if (queue.length === 0 && lane !== 'visible') {
        quietWaitMs[lane] = 0;
      }
      return 'completed';
    }

    if (thrown !== null) {
      if (queue[0] === head) {
        queue.shift();
      }
      if (queue.length === 0 && lane !== 'visible') {
        quietWaitMs[lane] = 0;
      }
      head.cleanupAbort?.();
      head.cleanupAbort = null;
      head.reject(thrown.error);
      events.emit();
      return 'completed';
    }

    if (!moreWork) {
      if (queue[0] === head) {
        queue.shift();
      }
      if (queue.length === 0 && lane !== 'visible') {
        quietWaitMs[lane] = 0;
      }
      head.cleanupAbort?.();
      head.cleanupAbort = null;
      head.resolve();
      events.emit();
      return 'completed';
    }

    return 'yielded';
  }

  function onFrame(): void {
    cancelPendingFrame = null;
    const frameStart = monotonicNow(clock);
    const frameEnd = frameStart + budgetMs;

    accrueQuietTime(frameStart);
    settleReadyQuietWaiters(frameStart);

    const deadline: Deadline = {
      timeRemaining(): number {
        return Math.max(0, frameEnd - monotonicNow(clock));
      },
    };

    let ranAtLeastOnce = false;
    let usedStarvationBoost = false;

    while (!ranAtLeastOnce || deadline.timeRemaining() > 0) {
      const now = monotonicNow(clock);
      accrueQuietTime(now);
      const backgroundAllowed = isBackgroundRunnable(now);

      let lane: Lane | null = null;
      if (!usedStarvationBoost && backgroundAllowed) {
        const starved = pickStarvedLane();
        if (starved !== null) {
          usedStarvationBoost = true;
          lane = starved;
        }
      }

      lane ??= pickNextNormalLane(backgroundAllowed);

      if (lane === null) {
        break;
      }

      ranAtLeastOnce = true;
      const outcome = executeLaneHead(lane, deadline);
      if (outcome === 'yielded') {
        break;
      }
    }

    const endNow = monotonicNow(clock);
    accrueQuietTime(endNow);
    settleReadyQuietWaiters(endNow);
    scheduleWorkIfNeeded(endNow);
  }

  return {
    beginContact(): Unsubscribe {
      const now = monotonicNow(clock);
      if (activeContacts === 0) {
        accrueQuietTime(now);
        lastQuietAccountedAt = null;
        clearCooldownTimer();
        for (const waiter of quietWaiters) {
          if (waiter.cancelTimer !== null) {
            const cancel = waiter.cancelTimer;
            waiter.cancelTimer = null;
            cancel();
          }
        }
      }
      activeContacts += 1;
      if (activeContacts === 1) {
        scheduleWorkIfNeeded(now);
        events.emit();
      }

      let released = false;
      return () => {
        if (released) return;
        released = true;
        activeContacts = Math.max(0, activeContacts - 1);
        if (activeContacts === 0) {
          const releaseNow = monotonicNow(clock);
          lastContactEndedAt = releaseNow;
          lastQuietAccountedAt = null;
          for (const waiter of [...quietWaiters]) {
            rearmQuietWaiter(waiter, releaseNow);
          }
          scheduleWorkIfNeeded(releaseNow);
          events.emit();
        }
      };
    },

    get inContact(): boolean {
      return activeContacts > 0;
    },

    enqueue(task: Task, signal?: AbortSignal): Promise<void> {
      if (signal?.aborted === true) {
        return Promise.reject(createAbortError());
      }

      return new Promise<void>((resolve, reject) => {
        const now = monotonicNow(clock);
        accrueQuietTime(now);

        const queue = queues[task.lane];
        if (queue.length === 0 && task.lane !== 'visible') {
          quietWaitMs[task.lane] = 0;
        }

        const entry: QueuedTask = {
          task,
          resolve,
          reject,
          aborted: false,
          cleanupAbort: null,
        };

        if (signal !== undefined) {
          const onAbort = (): void => {
            if (entry.aborted) return;
            entry.aborted = true;
            entry.cleanupAbort?.();
            entry.cleanupAbort = null;
            const idx = queue.indexOf(entry);
            if (idx !== -1) {
              queue.splice(idx, 1);
              if (queue.length === 0 && task.lane !== 'visible') {
                quietWaitMs[task.lane] = 0;
              }
            }
            scheduleWorkIfNeeded(monotonicNow(clock));
            events.emit();
            reject(createAbortError());
          };
          signal.addEventListener('abort', onAbort, { once: true });
          entry.cleanupAbort = () => {
            signal.removeEventListener('abort', onAbort);
          };
        }

        queue.push(entry);
        scheduleWorkIfNeeded(now);
        events.emit();
      });
    },

    quiet(minMs = CONTACT_COOLDOWN_MS, signal?: AbortSignal): Promise<void> {
      if (signal?.aborted === true) {
        return Promise.reject(createAbortError());
      }

      const now = monotonicNow(clock);
      if (
        activeContacts === 0 &&
        (lastContactEndedAt === null || minMs <= 0 || now - lastContactEndedAt >= minMs)
      ) {
        return Promise.resolve();
      }

      return new Promise<void>((resolve, reject) => {
        const waiter: QuietWaiter = {
          minMs,
          resolve,
          reject,
          settled: false,
          cancelTimer: null,
          cleanupAbort: null,
        };

        if (signal !== undefined) {
          const onAbort = (): void => {
            if (waiter.settled) return;
            waiter.settled = true;
            if (waiter.cancelTimer !== null) {
              const cancel = waiter.cancelTimer;
              waiter.cancelTimer = null;
              cancel();
            }
            waiter.cleanupAbort?.();
            waiter.cleanupAbort = null;
            quietWaiters.delete(waiter);
            reject(createAbortError());
          };
          signal.addEventListener('abort', onAbort, { once: true });
          waiter.cleanupAbort = () => {
            signal.removeEventListener('abort', onAbort);
          };
        }

        quietWaiters.add(waiter);
        rearmQuietWaiter(waiter, now);
      });
    },

    subscribe(listener: () => void): Unsubscribe {
      return events.subscribe(listener);
    },
  };
}
