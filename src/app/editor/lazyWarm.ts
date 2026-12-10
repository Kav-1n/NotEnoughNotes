import type { IdleGate } from '@/app/pwa/idleGate';
import type { Scheduler } from '@/lib/scheduler';

export interface IdleWarmOptions {
  readonly idle?: Pick<IdleGate, 'isIdle' | 'whenIdle'>;
  readonly scheduler?: Pick<Scheduler, 'inContact' | 'quiet'>;
  readonly idleTimeoutMs?: number;
  readonly fallbackDelayMs?: number;
}

const DEFAULT_IDLE_TIMEOUT_MS = 4000;
const DEFAULT_FALLBACK_DELAY_MS = 1500;

/**
 * Warms on-demand editor chunks at idle after the editor's first frame, never while a pen or
 * finger is down (T14l). Also re-triggers on `online` so a warm-up that failed offline retries
 * once connectivity returns (same recovery pattern as `lazySheets.tsx`).
 */
export function scheduleIdleWarm(
  warm: () => Promise<unknown>,
  options: IdleWarmOptions = {},
): () => void {
  const {
    idle,
    scheduler,
    idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
    fallbackDelayMs = DEFAULT_FALLBACK_DELAY_MS,
  } = options;
  let cancelled = false;
  let rafId: number | null = null;
  let idleId: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let waitController: AbortController | null = null;

  const clearScheduled = (): void => {
    if (rafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (idleId !== null && typeof globalThis.cancelIdleCallback === 'function') {
      globalThis.cancelIdleCallback(idleId);
      idleId = null;
    }
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (waitController !== null) {
      waitController.abort();
      waitController = null;
    }
  };

  const runWhenSafe = (): void => {
    if (cancelled) return;
    const busy = scheduler?.inContact === true || (idle !== undefined && !idle.isIdle());
    if (!busy) {
      void warm();
      return;
    }
    waitController?.abort();
    const controller = new AbortController();
    waitController = controller;
    const wait =
      idle !== undefined
        ? idle.whenIdle(controller.signal)
        : scheduler !== undefined
          ? scheduler.quiet(undefined, controller.signal)
          : Promise.resolve();
    void wait.then(
      () => {
        if (waitController === controller) waitController = null;
        if (cancelled) return;
        if (scheduler?.inContact === true || (idle !== undefined && !idle.isIdle())) {
          runWhenSafe();
          return;
        }
        void warm();
      },
      () => {
        if (waitController === controller) waitController = null;
      },
    );
  };

  const scheduleAfterFrame = (): void => {
    if (cancelled) return;
    if (typeof globalThis.requestIdleCallback === 'function') {
      idleId = globalThis.requestIdleCallback(
        () => {
          idleId = null;
          runWhenSafe();
        },
        { timeout: idleTimeoutMs },
      );
    } else {
      timerId = setTimeout(() => {
        timerId = null;
        runWhenSafe();
      }, fallbackDelayMs);
    }
  };

  const start = (): void => {
    clearScheduled();
    if (cancelled) return;
    if (typeof globalThis.requestAnimationFrame === 'function') {
      rafId = globalThis.requestAnimationFrame(() => {
        rafId = null;
        scheduleAfterFrame();
      });
    } else {
      timerId = setTimeout(() => {
        timerId = null;
        scheduleAfterFrame();
      }, 0);
    }
  };

  const onOnline = (): void => {
    if (cancelled) return;
    runWhenSafe();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
  }
  start();

  return () => {
    if (cancelled) return;
    cancelled = true;
    clearScheduled();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onOnline);
    }
  };
}
