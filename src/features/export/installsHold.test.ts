/**
 * One export hold of the editor installs (B7 item 1, R4): `ready` follows the load, a release before the load settles
 * releases the installs as soon as they arrive, every release is idempotent and a failed load rejects only where it is
 * awaited.
 */
import { describe, expect, it, vi } from 'vitest';
import { holdEditorInstalls } from './installsHold';

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('holdEditorInstalls', () => {
  it('holds the installs once loaded and releases them once', async () => {
    const releaseInstalls = vi.fn();
    const load = vi.fn(() => Promise.resolve(releaseInstalls));
    const hold = holdEditorInstalls(load);
    await hold.ready;
    expect(load).toHaveBeenCalledTimes(1);
    expect(releaseInstalls).not.toHaveBeenCalled();
    hold.release();
    hold.release();
    expect(releaseInstalls).toHaveBeenCalledTimes(1);
  });

  it('a release before the load settles releases the installs as soon as they arrive', async () => {
    const loaded = deferred<() => void>();
    const releaseInstalls = vi.fn();
    const hold = holdEditorInstalls(() => loaded.promise);
    hold.release();
    expect(releaseInstalls).not.toHaveBeenCalled();
    loaded.resolve(releaseInstalls);
    await hold.ready;
    expect(releaseInstalls).toHaveBeenCalledTimes(1);
    hold.release();
    expect(releaseInstalls).toHaveBeenCalledTimes(1);
  });

  it('a failed load rejects `ready` and leaves the release harmless', async () => {
    const loaded = deferred<() => void>();
    const hold = holdEditorInstalls(() => loaded.promise);
    loaded.reject(new Error('chunk failed'));
    await expect(hold.ready).rejects.toThrow('chunk failed');
    expect(() => {
      hold.release();
    }).not.toThrow();
  });

  it('a failed load that nobody awaits raises no unhandled rejection (Vitest fails the run on one)', async () => {
    const hold = holdEditorInstalls(() => Promise.reject(new Error('offline')));
    hold.release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(() => {
      hold.release();
    }).not.toThrow();
  });
});
