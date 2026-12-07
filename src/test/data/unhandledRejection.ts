import { afterEach, beforeEach } from 'vitest';

interface NodeProcessRejectionEmitter {
  on?(
    event: 'unhandledRejection',
    listener: (reason: unknown, promise: Promise<unknown>) => void,
  ): unknown;
  off?(
    event: 'unhandledRejection',
    listener: (reason: unknown, promise: Promise<unknown>) => void,
  ): unknown;
}

function formatRejectionReason(reason: unknown): string {
  if (reason instanceof Error) {
    return `${reason.name}: ${reason.message}`;
  }
  return String(reason);
}

/**
 * Installs `beforeEach` / `afterEach` hooks that fail the exact test during which any
 * unhandled promise rejection occurs (B2-fix Ruling 8).
 */
export function installUnhandledRejectionGuard(): void {
  const caught: unknown[] = [];
  let activeCleanup: (() => void) | null = null;

  beforeEach(() => {
    caught.length = 0;
    const proc = (globalThis as unknown as { readonly process?: NodeProcessRejectionEmitter })
      .process;

    if (typeof proc?.on === 'function' && typeof proc.off === 'function') {
      const onNodeUnhandled = (reason: unknown): void => {
        caught.push(reason);
      };
      proc.on('unhandledRejection', onNodeUnhandled);
      activeCleanup = () => {
        proc.off?.('unhandledRejection', onNodeUnhandled);
      };
      return;
    }

    if (typeof globalThis.addEventListener === 'function') {
      const onDomUnhandled = (ev: PromiseRejectionEvent): void => {
        caught.push(ev.reason);
      };
      globalThis.addEventListener('unhandledrejection', onDomUnhandled);
      activeCleanup = () => {
        globalThis.removeEventListener('unhandledrejection', onDomUnhandled);
      };
    }
  });

  afterEach(async () => {
    // Allow queued microtasks / macrotask turns from the test or its teardown to surface first.
    await new Promise<void>((resolve) => {
      globalThis.setTimeout(resolve, 0);
    });

    activeCleanup?.();
    activeCleanup = null;

    if (caught.length > 0) {
      const errors = [...caught];
      caught.length = 0;
      const summary = errors.map(formatRejectionReason).join('; ');
      throw new Error(
        `Unhandled promise rejection (${String(errors.length)}) during test: ${summary}`,
        { cause: errors[0] },
      );
    }
  });
}
