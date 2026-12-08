import { describe, expect, it, vi } from 'vitest';
import type { SyncHandle } from '@/sync';
import { bindPushOnHide, type PushOnHideResult } from './pushOnHide';

type PushResult = Awaited<ReturnType<SyncHandle['pushOnHide']>>;

function setup(options: { throwOnRun?: boolean } = {}) {
  const listeners = new Set<(state: 'visible' | 'hidden') => void>();
  const runs: string[] = [];
  let release: ((result: PushResult) => void) | null = null;
  let fail: ((error: Error) => void) | null = null;
  const pushOnHide = vi.fn(
    () =>
      new Promise<PushResult>((resolve, reject) => {
        release = resolve;
        fail = reject;
      }),
  );
  const bridge = {
    onVisibility: (cb: (state: 'visible' | 'hidden') => void) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    runInBackground: <T>(name: string, task: () => Promise<T>): Promise<T> => {
      if (options.throwOnRun === true) {
        throw new Error('no background task support');
      }
      runs.push(name);
      return task();
    },
  };
  const results: PushOnHideResult[] = [];
  const unbind = bindPushOnHide({
    bridge,
    sync: { pushOnHide },
    onResult: (result) => {
      results.push(result);
    },
  });
  const emit = (state: 'visible' | 'hidden'): void => {
    for (const listener of [...listeners]) listener(state);
  };
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return {
    listeners,
    runs,
    results,
    pushOnHide,
    unbind,
    emit,
    settle,
    release: (result: PushResult) => {
      release?.(result);
    },
    fail: (error: Error) => {
      fail?.(error);
    },
  };
}

describe('bindPushOnHide', () => {
  it('pushes through bridge.runInBackground("sync.pushOnHide") when the page is hidden', async () => {
    const s = setup();
    s.emit('visible');
    expect(s.pushOnHide).not.toHaveBeenCalled();
    s.emit('hidden');
    expect(s.runs).toEqual(['sync.pushOnHide']);
    expect(s.pushOnHide).toHaveBeenCalledTimes(1);
    s.release('pushed');
    await s.settle();
    expect(s.results).toEqual(['pushed']);
  });

  it('keeps one push in flight: a second hidden event while pushing starts nothing', async () => {
    const s = setup();
    s.emit('hidden');
    s.emit('hidden');
    expect(s.pushOnHide).toHaveBeenCalledTimes(1);
    s.release('nothing');
    await s.settle();
    s.emit('hidden');
    expect(s.pushOnHide).toHaveBeenCalledTimes(2);
    s.release('timedOut');
    await s.settle();
    expect(s.results).toEqual(['nothing', 'timedOut']);
  });

  it('reports a rejected push or a throwing bridge as failed, and recovers for the next hide', async () => {
    const s = setup();
    s.emit('hidden');
    s.fail(new Error('quota'));
    await s.settle();
    expect(s.results).toEqual(['failed']);
    s.emit('hidden');
    expect(s.pushOnHide).toHaveBeenCalledTimes(2);

    const throwing = setup({ throwOnRun: true });
    throwing.emit('hidden');
    throwing.emit('hidden');
    expect(throwing.results).toEqual(['failed', 'failed']);
  });

  it('after unbind it neither listens nor reports a push still in flight', async () => {
    const s = setup();
    s.emit('hidden');
    s.unbind();
    expect(s.listeners.size).toBe(0);
    s.release('notLeader');
    await s.settle();
    expect(s.results).toEqual([]);
  });
});
