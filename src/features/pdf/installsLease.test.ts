import { describe, expect, it, vi } from 'vitest';
import {
  createInstallsLease,
  INSTALLS_LEASE_LINGER_MS,
  type InstallsLeaseTimers,
} from './installsLease';

function fakeTimers(): InstallsLeaseTimers & { fire(): void; readonly pending: number } {
  const queue = new Map<number, () => void>();
  let next = 1;
  return {
    setTimeout(callback) {
      const id = next;
      next += 1;
      queue.set(id, callback);
      return id;
    },
    clearTimeout(handle) {
      queue.delete(handle as number);
    },
    fire() {
      const callbacks = [...queue.values()];
      queue.clear();
      for (const callback of callbacks) callback();
    },
    get pending() {
      return queue.size;
    },
  };
}

describe('createInstallsLease (B7 R5b)', () => {
  it('loads once for overlapping holds and releases once, after the linger', async () => {
    const release = vi.fn();
    const load = vi.fn(() => Promise.resolve(release));
    const timers = fakeTimers();
    const hold = createInstallsLease(load, { timers, lingerMs: 1000 });

    const [a, b] = await Promise.all([hold(), hold()]);
    expect(load).toHaveBeenCalledTimes(1);
    a();
    a(); // idempotent
    expect(timers.pending).toBe(0);
    b();
    expect(timers.pending).toBe(1);
    expect(release).not.toHaveBeenCalled();
    timers.fire();
    await Promise.resolve();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('reuses the installs when a hold arrives within the linger', async () => {
    const release = vi.fn();
    const load = vi.fn(() => Promise.resolve(release));
    const timers = fakeTimers();
    const hold = createInstallsLease(load, { timers });

    (await hold())();
    expect(timers.pending).toBe(1);
    const again = await hold();
    expect(timers.pending).toBe(0);
    expect(load).toHaveBeenCalledTimes(1);
    again();
    timers.fire();
    await Promise.resolve();
    expect(release).toHaveBeenCalledTimes(1);

    // After the teardown, the next hold loads again.
    (await hold())();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('rejects a hold whose load failed and loads again on the next hold', async () => {
    const release = vi.fn();
    const load = vi
      .fn<() => Promise<() => void>>()
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValueOnce(release);
    const timers = fakeTimers();
    const hold = createInstallsLease(load, { timers });

    await expect(hold()).rejects.toThrow('chunk failed');
    expect(timers.pending).toBe(0);
    const ok = await hold();
    expect(load).toHaveBeenCalledTimes(2);
    ok();
    timers.fire();
    await Promise.resolve();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('defaults to the global timers and a 15 s linger', async () => {
    vi.useFakeTimers();
    try {
      const release = vi.fn();
      const hold = createInstallsLease(() => Promise.resolve(release));
      (await hold())();
      await vi.advanceTimersByTimeAsync(INSTALLS_LEASE_LINGER_MS - 1);
      expect(release).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(release).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
