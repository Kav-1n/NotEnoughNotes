import type { Unsubscribe } from '@/lib/emitter';
import type { Scheduler } from '@/lib/scheduler';
import type { DocStore } from '@/storage';

/**
 * The app's one shared idle gate (`services.idle`, ARCH §5, ADR-0004 §13.1, B14 §2).
 * Idle holds iff (1) no pen/finger contact for `IDLE_QUIET_MS`, (2) `docStore.status() === 'saved'`,
 * (3) no editable element is focused and no IME composition is active, (4) no registered blocker is busy.
 */
export const IDLE_QUIET_MS = 150;

export interface IdleBlocker {
  readonly id: string;
  isBusy(): boolean;
  /** Called whenever busy state may have changed; returns the unsubscribe. */
  subscribe(listener: () => void): Unsubscribe;
}

export interface IdleGate {
  isIdle(): boolean;
  /**
   * Resolves once idle (immediately if already idle); rejects with `AbortError` on `signal`.
   * Like `isIdle()`, a disposed gate is never idle: after `dispose()` the promise never resolves, and waiters
   * pending at dispose stay pending (they may still reject on `signal`).
   */
  whenIdle(signal?: AbortSignal): Promise<void>;
  subscribe(cb: () => void): Unsubscribe;
  registerBlocker(blocker: IdleBlocker): Unsubscribe;
  dispose(): void;
}

export interface CreateIdleGateOptions {
  readonly scheduler: Pick<Scheduler, 'inContact' | 'subscribe'>;
  readonly docStore: Pick<DocStore, 'status' | 'subscribe'>;
  readonly win?: Window;
}

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

function isEditable(el: Element | null | undefined): boolean {
  if (el === null || el === undefined) return false;
  if (el.matches(EDITABLE_SELECTOR)) return true;
  const attr = el.getAttribute('contenteditable');
  return attr === '' || attr === 'true';
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

export function createIdleGate(options: CreateIdleGateOptions): IdleGate {
  const { scheduler, docStore } = options;
  // Node-environment unit tests have no DOM: the gate then only follows scheduler, docStore and blockers.
  const win: Window | undefined =
    options.win ?? (typeof window !== 'undefined' ? window : undefined);
  const doc: Document | undefined = win?.document;
  const listeners = new Set<() => void>();
  const blockers = new Map<IdleBlocker, Unsubscribe>();
  const activePointers = new Set<number>();
  let quietTimer: ReturnType<typeof setTimeout> | null = null;
  let composing = false;
  let disposed = false;
  let last = false;

  const clearQuiet = (): void => {
    if (quietTimer !== null) {
      (win ?? globalThis).clearTimeout(quietTimer);
      quietTimer = null;
    }
  };

  const contactNow = (): boolean => scheduler.inContact || activePointers.size > 0;

  const compute = (): boolean =>
    quietTimer === null &&
    !contactNow() &&
    docStore.status() === 'saved' &&
    !composing &&
    !isEditable(doc?.activeElement) &&
    ![...blockers.keys()].some((b) => b.isBusy());

  const recompute = (): void => {
    if (disposed) return;
    const next = compute();
    if (next === last) return;
    last = next;
    for (const cb of [...listeners]) cb();
  };

  /** Restarts the 150 ms quiet window; only runs while no contact is held (`compute()` checks contact). */
  const touch = (): void => {
    clearQuiet();
    if (contactNow()) return;
    quietTimer = (win ?? globalThis).setTimeout(() => {
      quietTimer = null;
      recompute();
    }, IDLE_QUIET_MS);
  };

  const onPointerDown = (e: Event): void => {
    activePointers.add((e as PointerEvent).pointerId);
    touch();
    recompute();
  };
  const onPointerEnd = (e: Event): void => {
    activePointers.delete((e as PointerEvent).pointerId);
    touch();
    recompute();
  };
  const resetPointers = (): void => {
    if (activePointers.size === 0) return;
    activePointers.clear();
    touch();
    recompute();
  };
  const onVisibility = (): void => {
    if (doc?.visibilityState === 'hidden') resetPointers();
  };
  const onFocusChange = (): void => {
    recompute();
  };
  const onCompositionStart = (): void => {
    composing = true;
    recompute();
  };
  const onCompositionEnd = (): void => {
    composing = false;
    recompute();
  };

  const cap = { capture: true, passive: true } as const;
  win?.addEventListener('pointerdown', onPointerDown, cap);
  win?.addEventListener('pointerup', onPointerEnd, cap);
  win?.addEventListener('pointercancel', onPointerEnd, cap);
  win?.addEventListener('blur', resetPointers);
  doc?.addEventListener('visibilitychange', onVisibility);
  doc?.addEventListener('focusin', onFocusChange, true);
  doc?.addEventListener('focusout', onFocusChange, true);
  doc?.addEventListener('compositionstart', onCompositionStart, true);
  doc?.addEventListener('compositionend', onCompositionEnd, true);

  let lastInContact = scheduler.inContact;
  const offScheduler = scheduler.subscribe(() => {
    const now = scheduler.inContact;
    if (now !== lastInContact) {
      lastInContact = now;
      touch();
    }
    recompute();
  });
  const offDocStore = docStore.subscribe(recompute);

  last = compute();

  const gate: IdleGate = {
    isIdle: () => !disposed && compute(),
    whenIdle(signal): Promise<void> {
      if (signal?.aborted === true) return Promise.reject(abortError());
      if (disposed)
        return new Promise<void>((_, reject) => {
          signal?.addEventListener(
            'abort',
            () => {
              reject(abortError());
            },
            { once: true },
          );
        });
      if (compute()) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const finish = (): void => {
          off();
          signal?.removeEventListener('abort', onAbort);
        };
        const onAbort = (): void => {
          finish();
          reject(abortError());
        };
        const off = gate.subscribe(() => {
          if (compute()) {
            finish();
            resolve();
          }
        });
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    registerBlocker(blocker) {
      if (!blockers.has(blocker)) {
        blockers.set(blocker, blocker.subscribe(recompute));
        recompute();
      }
      return () => {
        const off = blockers.get(blocker);
        if (off === undefined) return;
        off();
        blockers.delete(blocker);
        recompute();
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearQuiet();
      win?.removeEventListener('pointerdown', onPointerDown, cap);
      win?.removeEventListener('pointerup', onPointerEnd, cap);
      win?.removeEventListener('pointercancel', onPointerEnd, cap);
      win?.removeEventListener('blur', resetPointers);
      doc?.removeEventListener('visibilitychange', onVisibility);
      doc?.removeEventListener('focusin', onFocusChange, true);
      doc?.removeEventListener('focusout', onFocusChange, true);
      doc?.removeEventListener('compositionstart', onCompositionStart, true);
      doc?.removeEventListener('compositionend', onCompositionEnd, true);
      offScheduler();
      offDocStore();
      for (const off of blockers.values()) off();
      blockers.clear();
      listeners.clear();
    },
  };
  return gate;
}
