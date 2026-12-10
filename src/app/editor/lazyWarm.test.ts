// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scheduleIdleWarm } from './lazyWarm';

describe('scheduleIdleWarm', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits for the first animation frame and idle before warming', () => {
    vi.useFakeTimers();
    const warm = vi.fn(() => Promise.resolve());
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return 1;
    });
    vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);

    const cancel = scheduleIdleWarm(warm, { fallbackDelayMs: 500 });
    expect(warm).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(warm).not.toHaveBeenCalled();

    rafQueue.shift()?.(16);
    expect(warm).not.toHaveBeenCalled();

    vi.advanceTimersByTime(499);
    expect(warm).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(warm).toHaveBeenCalledTimes(1);
    cancel();
  });

  it('defers warming while pen/finger contact is active and warms once idle', async () => {
    vi.useFakeTimers();
    const warm = vi.fn(() => Promise.resolve());
    let inContact = true;
    let resolveIdle!: () => void;
    const idle = {
      isIdle: () => !inContact,
      whenIdle: () =>
        new Promise<void>((resolve) => {
          resolveIdle = resolve;
        }),
    };
    const scheduler = {
      get inContact() {
        return inContact;
      },
      quiet: () => Promise.resolve(),
    };
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(16);
      return 1;
    });

    const cancel = scheduleIdleWarm(warm, { idle, scheduler, fallbackDelayMs: 10 });
    vi.advanceTimersByTime(20);
    expect(warm).not.toHaveBeenCalled();

    inContact = false;
    resolveIdle();
    await Promise.resolve();
    await Promise.resolve();
    expect(warm).toHaveBeenCalledTimes(1);
    cancel();
  });

  it('cancels before warming when disposed early', () => {
    vi.useFakeTimers();
    const warm = vi.fn(() => Promise.resolve());
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(16);
      return 1;
    });

    const cancel = scheduleIdleWarm(warm, { fallbackDelayMs: 100 });
    cancel();
    vi.advanceTimersByTime(500);
    expect(warm).not.toHaveBeenCalled();
  });

  it('retries warming on online event when idle', () => {
    vi.useFakeTimers();
    const warm = vi.fn(() => Promise.resolve());
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(16);
      return 1;
    });

    const cancel = scheduleIdleWarm(warm, { fallbackDelayMs: 100 });
    vi.advanceTimersByTime(100);
    expect(warm).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('online'));
    expect(warm).toHaveBeenCalledTimes(2);
    cancel();

    window.dispatchEvent(new Event('online'));
    expect(warm).toHaveBeenCalledTimes(2);
  });
});
