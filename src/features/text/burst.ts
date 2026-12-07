/** Typing bursts (A4x ruling 6): one `markEdited` stamp per burst, zero undo steps (origin `system`). */
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { Clock } from '@/lib/clock';
import type { TextDeps } from './types';

export const BURST_IDLE_MS = 1000;
export const KEY_GUARD_MS = 150;

export interface Burst {
  /** Call on every local transaction; opens the burst on the first. */
  touch(): void;
  setComposing(composing: boolean): void;
  isOpen(): boolean;
  /** Ends the burst now and writes the stamp when typing followed the last write. */
  end(): void;
  destroy(): void;
}

export interface BurstOptions {
  readonly deps: Pick<TextDeps, 'idle' | 'docStore'>;
  readonly clock: Clock;
  readonly pageDocId: string;
  readonly stamp: () => void;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

export function createBurst(o: BurstOptions): Burst {
  const setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer =
    o.clearTimer ??
    ((h) => {
      clearTimeout(h as ReturnType<typeof setTimeout>);
    });
  const tick = (): number => o.clock.monotonic?.() ?? o.clock.now();
  let open = false;
  let dirty = false;
  let composing = false;
  let lastKey = Number.NEGATIVE_INFINITY;
  let timer: unknown = null;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const l of [...listeners]) l();
  };
  const stampIfDirty = (): void => {
    if (!dirty) return;
    dirty = false;
    o.stamp();
  };
  const end = (): void => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    stampIfDirty();
    if (open) {
      open = false;
      notify();
    }
  };
  const offBlocker: Unsubscribe = o.deps.idle.registerBlocker({
    id: 'text-burst',
    isBusy: () => open,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  const offGate = o.deps.docStore.gateRemoteApply(
    (docId) => docId === o.pageDocId && (composing || tick() - lastKey < KEY_GUARD_MS),
  );
  const offFlush = o.deps.docStore.onBeforeFlush(stampIfDirty);
  return {
    touch(): void {
      lastKey = tick();
      dirty = true;
      if (!open) {
        open = true;
        notify();
      }
      if (timer !== null) clearTimer(timer);
      timer = setTimer(end, BURST_IDLE_MS);
    },
    setComposing(value) {
      composing = value;
    },
    isOpen: () => open,
    end,
    destroy(): void {
      end();
      offBlocker();
      offGate();
      offFlush();
    },
  };
}
