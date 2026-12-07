import { BACKOFF_INITIAL_MS, BACKOFF_MAX_MS, REQUEST_MAX_ATTEMPTS } from '../config';
import type { SyncTimers } from '../engine/types';
import { AbortedError, RetryableError } from './errors';

/**
 * Full-jitter exponential backoff (ADR-0004 §12): attempt n waits a uniform random time in
 * [0, min(5 min, 1 s × 2ⁿ)), drawn from the injected `random`. A server `Retry-After` is honoured
 * (seconds or HTTP date); one longer than the 5 min cap fails the request so the cycle-level
 * backoff can wait instead.
 */

export function backoffDelayMs(attempt: number, random: () => number): number {
  const cap = Math.min(
    BACKOFF_MAX_MS,
    BACKOFF_INITIAL_MS * 2 ** Math.min(Math.max(attempt, 0), 30),
  );
  return Math.floor(Math.min(Math.max(random(), 0), 0.999_999) * cap);
}

/** Resolves after `ms` on the injected timers; rejects with `AbortedError` when `signal` aborts. */
export function sleep(timers: SyncTimers, ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(new AbortedError());
      return;
    }
    const onAbort = (): void => {
      timers.clearTimeout(handle);
      reject(new AbortedError());
    };
    const handle = timers.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface BackoffOptions {
  readonly timers: SyncTimers;
  readonly random: () => number;
  readonly signal?: AbortSignal | undefined;
  readonly maxAttempts?: number;
  readonly onRetry?: (attempt: number, delayMs: number, error: RetryableError) => void;
}

/** Runs `op`, retrying only `RetryableError`s, at most `maxAttempts` (default 4) times. */
export async function withBackoff<T>(
  op: (attempt: number) => Promise<T>,
  options: BackoffOptions,
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? REQUEST_MAX_ATTEMPTS;
  for (let attempt = 0; ; attempt++) {
    try {
      return await op(attempt);
    } catch (error: unknown) {
      if (!(error instanceof RetryableError) || attempt + 1 >= maxAttempts) {
        throw error;
      }
      if (error.retryAfterMs !== null && error.retryAfterMs > BACKOFF_MAX_MS) {
        throw error;
      }
      const jitter = backoffDelayMs(attempt, options.random);
      const delay = error.retryAfterMs === null ? jitter : Math.max(error.retryAfterMs, jitter);
      options.onRetry?.(attempt, delay, error);
      await sleep(options.timers, delay, options.signal);
    }
  }
}
