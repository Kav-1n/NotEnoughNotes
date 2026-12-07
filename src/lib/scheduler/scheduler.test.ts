import { describe, expect, it } from 'vitest';
import {
  CONTACT_COOLDOWN_MS,
  createFrameSource,
  createScheduler,
  DEFAULT_FRAME_BUDGET_MS,
  LANES,
  STARVATION_QUIET_MS,
} from '@/lib/scheduler';
import { createFakeClock } from '@/test/data/fakeClock';
import { createManualFrames } from '@/test/data/manualFrames';

describe('lib/scheduler', () => {
  it('orders LANES exactly per amended ARCHITECTURE §4 (A4 F10) and keeps FIFO within each lane', async () => {
    expect(LANES).toEqual(['visible', 'compaction', 'sync', 'prefetch', 'thumbnails', 'indexing']);
    expect(DEFAULT_FRAME_BUDGET_MS).toBe(8);

    const clock = createFakeClock(1_000, 0);
    const frames = createManualFrames();
    const scheduler = createScheduler({ clock, frames });

    const order: string[] = [];
    const promises = [
      scheduler.enqueue({
        lane: 'indexing',
        label: 'idx-1',
        run: () => {
          order.push('indexing:1');
          return false;
        },
      }),
      scheduler.enqueue({
        lane: 'sync',
        label: 'sync-1',
        run: () => {
          order.push('sync:1');
          return false;
        },
      }),
      scheduler.enqueue({
        lane: 'sync',
        label: 'sync-2',
        run: () => {
          order.push('sync:2');
          return false;
        },
      }),
      scheduler.enqueue({
        lane: 'compaction',
        label: 'comp-1',
        run: () => {
          order.push('compaction:1');
          return false;
        },
      }),
      scheduler.enqueue({
        lane: 'visible',
        label: 'vis-1',
        run: () => {
          order.push('visible:1');
          return false;
        },
      }),
      scheduler.enqueue({
        lane: 'prefetch',
        label: 'pre-1',
        run: () => {
          order.push('prefetch:1');
          return false;
        },
      }),
      scheduler.enqueue({
        lane: 'thumbnails',
        label: 'thumb-1',
        run: () => {
          order.push('thumbnails:1');
          return false;
        },
      }),
    ];

    frames.step();
    await Promise.all(promises);

    expect(order).toEqual([
      'visible:1',
      'compaction:1',
      'sync:1',
      'sync:2',
      'prefetch:1',
      'thumbnails:1',
      'indexing:1',
    ]);
  });

  it('shares the 8 ms frame budget across tasks and yields across frames when exhausted', async () => {
    const clock = createFakeClock(0, 0);
    const frames = createManualFrames();
    const scheduler = createScheduler({ clock, frames, budgetMs: 8 });

    const log: string[] = [];

    const p1 = scheduler.enqueue({
      lane: 'compaction',
      label: 'c1',
      run: (deadline) => {
        log.push(`c1:${String(deadline.timeRemaining())}`);
        clock.advance(5);
        return false;
      },
    });

    let c2Slices = 0;
    const p2 = scheduler.enqueue({
      lane: 'compaction',
      label: 'c2',
      run: (deadline) => {
        c2Slices += 1;
        log.push(`c2#${String(c2Slices)}:${String(deadline.timeRemaining())}`);
        clock.advance(4);
        return c2Slices < 2;
      },
    });

    const p3 = scheduler.enqueue({
      lane: 'sync',
      label: 's1',
      run: (deadline) => {
        log.push(`s1:${String(deadline.timeRemaining())}`);
        clock.advance(2);
        return false;
      },
    });

    // Frame 1: c1 takes 5ms (3ms left), c2#1 sees 3ms, takes 4ms & returns true -> yields!
    frames.step();
    expect(log).toEqual(['c1:8', 'c2#1:3']);

    // Frame 2: c2#2 sees 8ms, takes 4ms & finishes (4ms left), s1 sees 4ms & finishes!
    frames.step();
    await Promise.all([p1, p2, p3]);
    expect(log).toEqual(['c1:8', 'c2#1:3', 'c2#2:8', 's1:4']);
  });

  it('rejects aborted tasks with AbortError and isolates throwing tasks', async () => {
    const clock = createFakeClock(0, 0);
    const frames = createManualFrames();
    const scheduler = createScheduler({ clock, frames });

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      scheduler.enqueue({ lane: 'sync', label: 'aborted', run: () => false }, preAborted.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });

    const midAbort = new AbortController();
    const midPromise = scheduler.enqueue(
      { lane: 'indexing', label: 'mid-abort', run: () => false },
      midAbort.signal,
    );
    midAbort.abort();
    await expect(midPromise).rejects.toMatchObject({ name: 'AbortError' });

    const boomPromise = scheduler.enqueue({
      lane: 'compaction',
      label: 'boom',
      run: () => {
        throw new Error('task exploded');
      },
    });
    let afterBoomRan = false;
    const okPromise = scheduler.enqueue({
      lane: 'sync',
      label: 'survivor',
      run: () => {
        afterBoomRan = true;
        return false;
      },
    });

    frames.step();
    await expect(boomPromise).rejects.toThrow('task exploded');
    await okPromise;
    expect(afterBoomRan).toBe(true);
  });

  describe('E4: during contact only visible lane runs and background lanes wait 150 ms after last release', () => {
    it('counts contact tokens idempotently, runs visible during contact, and resumes 150 ms after lift', async () => {
      const clock = createFakeClock(0, 0);
      const frames = createManualFrames();
      const scheduler = createScheduler({ clock, frames });

      let notifications = 0;
      const unsub = scheduler.subscribe(() => {
        notifications += 1;
      });

      const releasePen = scheduler.beginContact();
      const releaseFinger = scheduler.beginContact();
      expect(scheduler.inContact).toBe(true);
      expect(notifications).toBeGreaterThanOrEqual(1);

      const ran: string[] = [];
      const bgPromise = scheduler.enqueue({
        lane: 'compaction',
        label: 'bg-compact',
        run: () => {
          ran.push('compaction');
          return false;
        },
      });
      const visPromise = scheduler.enqueue({
        lane: 'visible',
        label: 'vis-tile',
        run: () => {
          ran.push('visible');
          return false;
        },
      });

      frames.step(() => {
        clock.advance(16);
      });
      await visPromise;
      expect(ran).toEqual(['visible']);

      // Release pen (idempotent double call); finger still down -> still inContact!
      releasePen();
      releasePen();
      expect(scheduler.inContact).toBe(true);
      clock.advance(500);
      frames.step();
      expect(ran).toEqual(['visible']);

      // Release finger -> contact ends; still paused at 149 ms!
      releaseFinger();
      releaseFinger();
      expect(scheduler.inContact).toBe(false);

      clock.advance(CONTACT_COOLDOWN_MS - 1);
      frames.step();
      expect(ran).toEqual(['visible']);

      // At 150 ms after lift -> background lane wakes and runs!
      clock.advance(1);
      frames.step();
      await bgPromise;
      expect(ran).toEqual(['visible', 'compaction']);

      unsub();
    });

    it('resolves quiet(minMs) only after uninterrupted non-contact and resets if a new contact begins', async () => {
      const clock = createFakeClock(0, 0);
      const frames = createManualFrames();
      const scheduler = createScheduler({ clock, frames });

      // Never contacted -> resolves immediately
      await scheduler.quiet(200);

      const r1 = scheduler.beginContact();
      let settled = false;
      const q = scheduler.quiet(200).then(() => {
        settled = true;
      });

      clock.advance(500);
      await Promise.resolve();
      expect(settled).toBe(false);

      r1();
      clock.advance(100);
      await Promise.resolve();
      expect(settled).toBe(false);

      // New contact interrupts quiet window at 100 ms!
      const r2 = scheduler.beginContact();
      clock.advance(300);
      r2();

      clock.advance(199);
      await Promise.resolve();
      expect(settled).toBe(false);

      clock.advance(1);
      await q;
      expect(settled).toBe(true);

      // Abortable quiet()
      const r3 = scheduler.beginContact();
      const ac = new AbortController();
      const abortedQuiet = scheduler.quiet(500, ac.signal);
      ac.abort();
      await expect(abortedQuiet).rejects.toMatchObject({ name: 'AbortError' });
      r3();
    });

    it('gives one 8 ms slice to a non-visible lane that waited > 2,000 ms of quiet time (starvation bound)', async () => {
      const clock = createFakeClock(0, 0);
      const frames = createManualFrames();
      const scheduler = createScheduler({ clock, frames, budgetMs: 8 });

      const slices: string[] = [];
      let keepFlooding = true;

      // Indexing task waiting at the bottom of the priority order
      const idxPromise = scheduler.enqueue({
        lane: 'indexing',
        label: 'starved-index',
        run: () => {
          slices.push('indexing');
          return false;
        },
      });

      // Compaction task hogging 8ms every frame
      void scheduler.enqueue({
        lane: 'compaction',
        label: 'hog',
        run: () => {
          slices.push('compaction');
          clock.advance(8);
          return keepFlooding;
        },
      });

      // Run frames up to <= 2000 ms of quiet time: indexing has NOT exceeded 2000 ms yet.
      while (clock.monotonic() <= STARVATION_QUIET_MS - 16) {
        frames.step((ms) => {
          clock.advance(ms);
        }, 8);
      }
      expect(slices.includes('indexing')).toBe(false);

      // Contact time must NOT count toward quiet starvation wait!
      const release = scheduler.beginContact();
      clock.advance(5_000);
      release();
      clock.advance(CONTACT_COOLDOWN_MS);

      // Advance past > 2000 ms of cumulative quiet wait
      clock.advance(30);
      frames.step();

      await idxPromise;
      expect(slices.includes('indexing')).toBe(true);
      keepFlooding = false;
      frames.flushAll({
        advanceClock: (ms) => {
          clock.advance(ms);
        },
      });
    });
  });

  it('provides a fallback createFrameSource in Node (without rAF)', async () => {
    const source = createFrameSource();
    let called = false;
    const cancel = source.request(() => {
      called = true;
    });
    cancel();
    expect(called).toBe(false);

    await new Promise<void>((resolve) => {
      source.request(() => {
        called = true;
        resolve();
      });
    });
    expect(called).toBe(true);
  });

  it('handles rAF visibilitychange fallback, mid-run task aborts, and pre-aborted signals', async () => {
    // 1. Pre-aborted signals & mid-run abort
    const clock = createFakeClock(0, 0);
    const frames = createManualFrames();
    const scheduler = createScheduler({ clock, frames });

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      scheduler.enqueue({ lane: 'sync', label: 'pre', run: () => false }, preAborted.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    await expect(scheduler.quiet(100, preAborted.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });

    // Mid-run self-abort
    const selfAc = new AbortController();
    const midPromise = scheduler.enqueue(
      {
        lane: 'sync',
        label: 'mid-abort',
        run: () => {
          selfAc.abort();
          return true;
        },
      },
      selfAc.signal,
    );
    frames.step();
    await expect(midPromise).rejects.toMatchObject({ name: 'AbortError' });

    // quiet(0) and already-elapsed quiet after contact
    const r = scheduler.beginContact();
    r();
    await scheduler.quiet(0);
    clock.advance(500);
    await scheduler.quiet(100);

    // 2. Mocked rAF + document visibility transition ('visible' -> 'hidden')
    const savedRaf = globalThis.requestAnimationFrame;
    const savedCaf = globalThis.cancelAnimationFrame;
    const savedDoc = (globalThis as { document?: unknown }).document;

    const rafCallbacks: FrameRequestCallback[] = [];
    const cancelledIds: number[] = [];
    let visState = 'visible';
    const docListeners = new Set<() => void>();

    try {
      globalThis.requestAnimationFrame = (cb: FrameRequestCallback): number => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      };
      globalThis.cancelAnimationFrame = (id: number): void => {
        cancelledIds.push(id);
      };
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: {
          get visibilityState() {
            return visState;
          },
          addEventListener(_type: string, fn: () => void) {
            docListeners.add(fn);
          },
          removeEventListener(_type: string, fn: () => void) {
            docListeners.delete(fn);
          },
        },
      });

      const fs = createFrameSource();

      // Normal rAF fire + cancel
      let fired1 = false;
      const cancel1 = fs.request(() => {
        fired1 = true;
      });
      cancel1();
      cancel1();
      expect(cancelledIds).toEqual([1]);
      expect(fired1).toBe(false);

      let fired2 = false;
      fs.request(() => {
        fired2 = true;
      });
      rafCallbacks[1]?.(16);
      expect(fired2).toBe(true);

      // Transition to hidden while waiting on rAF -> cancels rAF and fires via setTimeout!
      let firedHidden = false;
      const hiddenDone = new Promise<void>((resolve) => {
        fs.request(() => {
          firedHidden = true;
          resolve();
        });
      });
      visState = 'hidden';
      for (const l of [...docListeners]) {
        l();
      }
      await hiddenDone;
      expect(firedHidden).toBe(true);
    } finally {
      globalThis.requestAnimationFrame = savedRaf;
      globalThis.cancelAnimationFrame = savedCaf;
      if (savedDoc === undefined) {
        Reflect.deleteProperty(globalThis, 'document');
      } else {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: savedDoc,
        });
      }
    }
  });
});
