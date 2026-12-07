import type { Unsubscribe } from '@/lib/emitter';
import type { FrameSource } from '@/lib/scheduler';

interface PendingFrame {
  readonly id: number;
  readonly cb: () => void;
  cancelled: boolean;
}

export interface ManualFrames extends FrameSource {
  /** Runs one animation frame generation (all callbacks currently queued before this frame began). */
  step(advanceClock?: (ms: number) => void, frameMs?: number): number;
  /** Runs frames up to `maxFrames` until no callbacks remain queued. */
  flushAll(opts?: {
    maxFrames?: number;
    advanceClock?: (ms: number) => void;
    frameMs?: number;
  }): number;
  /** Number of currently active frame callbacks waiting. */
  pendingCount(): number;
}

/**
 * Deterministic manual `FrameSource` for unit and property tests (`src/test/data/manualFrames.ts`).
 */
export function createManualFrames(): ManualFrames {
  let nextId = 1;
  const queue: PendingFrame[] = [];

  return {
    request(cb: () => void): Unsubscribe {
      const entry: PendingFrame = { id: nextId++, cb, cancelled: false };
      queue.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },

    step(advanceClock?: (ms: number) => void, frameMs = 16): number {
      if (advanceClock !== undefined) {
        advanceClock(frameMs);
      }
      const batch = queue.splice(0, queue.length);
      let executed = 0;
      for (const item of batch) {
        if (!item.cancelled) {
          item.cancelled = true;
          executed += 1;
          item.cb();
        }
      }
      return executed;
    },

    flushAll(opts): number {
      const maxFrames = opts?.maxFrames ?? 1_000;
      const frameMs = opts?.frameMs ?? 16;
      let framesRun = 0;
      while (this.pendingCount() > 0) {
        if (framesRun >= maxFrames) {
          throw new Error(`ManualFrames.flushAll exceeded maxFrames (${String(maxFrames)}).`);
        }
        this.step(opts?.advanceClock, frameMs);
        framesRun += 1;
      }
      return framesRun;
    },

    pendingCount(): number {
      return queue.filter((f) => !f.cancelled).length;
    },
  };
}
