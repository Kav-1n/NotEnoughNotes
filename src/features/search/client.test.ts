import { describe, expect, it, vi } from 'vitest';
import { createEmitter } from '@/lib/emitter';
import { createSearchClient, type SearchClientDeps } from './client';
import type { SearchRuntime } from './runtime';
import type { QueryResult, SearchStatus } from './types';

const RESULT: QueryResult = {
  hits: [],
  counts: { all: 0, notebooks: 0, textPdf: 0, handwriting: 0 },
  partial: false,
};

function fakeRuntime() {
  const status = createEmitter();
  const index = createEmitter();
  const holder = createEmitter();
  let current: SearchStatus = { indexing: true, pendingPages: 3 };
  let held = false;
  const query = vi.fn(() => Promise.resolve(RESULT));
  const clearHandwriting = vi.fn(() => Promise.resolve());
  const dispose = vi.fn();
  const runtime: SearchRuntime = {
    status: () => current,
    subscribe: (listener) => status.subscribe(listener),
    subscribeIndex: (listener) => index.subscribe(listener),
    query,
    find: vi.fn(() => Promise.resolve({ pages: [], partial: false })),
    clearHandwriting,
    isHolder: () => held,
    subscribeHolder: (listener) => holder.subscribe(listener),
    dispose,
  };
  return {
    runtime,
    query,
    clearHandwriting,
    dispose,
    setStatus(next: SearchStatus) {
      current = next;
      status.emit();
    },
    setHeld(next: boolean) {
      held = next;
      holder.emit();
    },
    emitIndex: () => {
      index.emit();
    },
  };
}

function rig(options: { failFirst?: boolean } = {}) {
  let releaseQuiet: () => void = () => undefined;
  let quietSignal: AbortSignal | undefined;
  const deps = {
    scheduler: {
      quiet: (_min?: number, signal?: AbortSignal) => {
        quietSignal = signal;
        return new Promise<void>((resolve, reject) => {
          releaseQuiet = resolve;
          signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        });
      },
      enqueue: () => Promise.resolve(),
    },
  } as unknown as SearchClientDeps;
  const fake = fakeRuntime();
  let failures = options.failFirst === true ? 1 : 0;
  const load = vi.fn(() => {
    if (failures > 0) {
      failures--;
      return Promise.reject(new Error('chunk failed'));
    }
    return Promise.resolve({ createSearchRuntime: () => fake.runtime });
  });
  const client = createSearchClient(deps, load);
  return {
    client,
    fake,
    load,
    releaseQuiet: () => {
      releaseQuiet();
    },
    signal: () => quietSignal,
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('search client facade', () => {
  it('answers safely before the runtime has loaded', () => {
    const { client, load } = rig();
    expect(client.status()).toEqual({ indexing: false, pendingPages: 0 });
    expect(client.isHolder()).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it('loads the runtime at the first quiet moment and forwards its events', async () => {
    const { client, fake, load, releaseQuiet } = rig();
    const status = vi.fn();
    const holder = vi.fn();
    const index = vi.fn();
    client.subscribe(status);
    client.subscribeHolder(holder);
    client.subscribeIndex(index);
    releaseQuiet();
    await tick();
    expect(load).toHaveBeenCalledTimes(1);
    expect(client.status()).toEqual({ indexing: true, pendingPages: 3 });
    expect(status).toHaveBeenCalledTimes(1);
    fake.setStatus({ indexing: false, pendingPages: 0 });
    expect(status).toHaveBeenCalledTimes(2);
    fake.setHeld(true);
    expect(client.isHolder()).toBe(true);
    expect(holder).toHaveBeenCalledTimes(2);
    fake.emitIndex();
    expect(index).toHaveBeenCalledTimes(1);
  });

  it('loads once for concurrent calls before the quiet moment', async () => {
    const { client, fake, load } = rig();
    const [a, b] = await Promise.all([client.query('cell'), client.find('nb', 'cell')]);
    expect(a).toBe(RESULT);
    expect(b).toEqual({ pages: [], partial: false });
    expect(load).toHaveBeenCalledTimes(1);
    expect(fake.query).toHaveBeenCalledWith('cell', undefined);
    await client.clearHandwriting();
    expect(fake.clearHandwriting).toHaveBeenCalledTimes(1);
  });

  it('retries the chunk after a failed load', async () => {
    const { client, load } = rig({ failFirst: true });
    await expect(client.query('cell')).rejects.toThrow('chunk failed');
    await expect(client.query('cell')).resolves.toBe(RESULT);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('dispose stops the quiet wait and disposes the runtime', async () => {
    const first = rig();
    first.client.dispose();
    expect(first.signal()?.aborted).toBe(true);
    await tick();
    expect(first.load).not.toHaveBeenCalled();

    const second = rig();
    await second.client.query('x');
    const listener = vi.fn();
    second.client.subscribe(listener);
    second.client.dispose();
    second.client.dispose();
    expect(second.fake.dispose).toHaveBeenCalledTimes(1);
    expect(second.client.status()).toEqual({ indexing: false, pendingPages: 0 });
  });

  it('refuses to start a runtime after dispose', async () => {
    const { client, load } = rig();
    const pending = client.query('cell');
    client.dispose();
    await expect(pending).rejects.toThrow('search: disposed');
    expect(load).toHaveBeenCalledTimes(1);
  });
});
