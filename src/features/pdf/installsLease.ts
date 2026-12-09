/**
 * A lingering hold of the editor installs for B4's PDF page thumbnails and covers (R5b). The `'pdf'` background, its
 * raster pool and the open pdf.js documents live in the installs, so letting them go the moment a render returns
 * `'pending'` would cancel the decode whose `invalidate` re-queues the page, and every cover would install the editor
 * again. The lease keeps the installs for `lingerMs` after its last release; a hold in that window reuses them.
 * Library-side and pure: the pdf boot's `createInstallsLease` loads it through the lazy `lateBoot.ts` (`holdInstalls`,
 * one lease per compose `load`).
 */

/** How long the installs outlive the last thumbnail hold. */
export const INSTALLS_LEASE_LINGER_MS = 15_000;

export interface InstallsLeaseTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const globalTimers: InstallsLeaseTimers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => {
    globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>);
  },
};

export interface InstallsLeaseOptions {
  readonly lingerMs?: number;
  readonly timers?: InstallsLeaseTimers;
}

/**
 * Wraps a ref-counted install loader (`installEditor`) into `hold()`: each hold resolves with its own idempotent
 * release, and the loader's release runs once, `lingerMs` after the last hold ended. A failed load rejects that hold
 * and the next hold loads again.
 */
export function createInstallsLease(
  load: () => Promise<() => void>,
  options: InstallsLeaseOptions = {},
): () => Promise<() => void> {
  const lingerMs = options.lingerMs ?? INSTALLS_LEASE_LINGER_MS;
  const timers = options.timers ?? globalTimers;
  let holds = 0;
  let installs: Promise<() => void> | null = null;
  let timer: unknown = null;

  const cancelTimer = (): void => {
    if (timer === null) return;
    timers.clearTimeout(timer);
    timer = null;
  };

  const teardown = (): void => {
    timer = null;
    const current = installs;
    if (holds > 0 || current === null) return;
    installs = null;
    void current.then(
      (release) => {
        release();
      },
      () => undefined,
    );
  };

  return async () => {
    holds += 1;
    cancelTimer();
    const current = (installs ??= load());
    try {
      await current;
    } catch (error) {
      holds -= 1;
      if (installs === current) installs = null;
      throw error;
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      holds -= 1;
      if (holds === 0) timer = timers.setTimeout(teardown, lingerMs);
    };
  };
}
