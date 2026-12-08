import { describe, expect, it, vi } from 'vitest';
import type { Scheduler, Task } from '@/lib/scheduler';
import { createFakeClock } from '@/test/data';
import { createImageCache } from './cache';
import { createFakeCodec } from './__fixtures__/images';

function setup(
  opts: {
    blobs?: Map<string, Blob>;
    maxBytes?: number;
    request?: (sha256: string) => void | Promise<void>;
  } = {},
) {
  const clock = createFakeClock();
  const codec = createFakeCodec({ size: () => ({ width: 100, height: 100 }) });
  const queue: Task[] = [];
  const state = { inContact: false };
  const scheduler = {
    get inContact() {
      return state.inContact;
    },
    enqueue(task: Task) {
      queue.push(task);
      return Promise.resolve();
    },
  } as unknown as Scheduler;
  const blobs = opts.blobs ?? new Map<string, Blob>();
  // Default: a download that is still in flight (never settles).
  const requestBlob = vi.fn(opts.request ?? (() => new Promise<void>(() => undefined)));
  const onChange = vi.fn();
  const cache = createImageCache({
    blobStore: { get: (sha) => Promise.resolve(blobs.get(sha) ?? null) },
    codec,
    scheduler,
    clock,
    requestBlob,
    onChange,
    ...(opts.maxBytes === undefined ? {} : { maxBytes: opts.maxBytes }),
  });
  async function flush(): Promise<void> {
    const pending = queue.splice(0);
    for (const task of pending) {
      if (task.run({ timeRemaining: () => 10 })) queue.push(task);
    }
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  }
  return { cache, codec, clock, blobs, requestBlob, onChange, state, flush, queue };
}

describe('image cache', () => {
  it('decodes on the scheduler and then serves the bitmap', async () => {
    const s = setup({ blobs: new Map([['a', new Blob(['x'])]]) });
    expect(s.cache.lookup('a')).toEqual({ state: 'loading' });
    expect(s.codec.decodes).toHaveLength(0);
    await s.flush();
    expect(s.cache.lookup('a').state).toBe('ready');
    expect(s.onChange).toHaveBeenCalledWith('a');
    expect(s.codec.decodes).toHaveLength(1);
  });

  it('never decodes during contact', async () => {
    const s = setup({ blobs: new Map([['a', new Blob(['x'])]]) });
    s.state.inContact = true;
    s.cache.lookup('a');
    await s.flush();
    await s.flush();
    expect(s.codec.decodes).toHaveLength(0);
    s.state.inContact = false;
    await s.flush();
    expect(s.codec.decodes).toHaveLength(1);
  });

  it('evicts least recently used bitmaps above the byte budget and closes them', async () => {
    const blobs = new Map(['a', 'b', 'c'].map((k) => [k, new Blob([k])] as const));
    const s = setup({ blobs, maxBytes: 100 * 100 * 4 * 2 });
    for (const k of ['a', 'b']) {
      s.cache.lookup(k);
      await s.flush();
    }
    s.cache.lookup('a'); // a is now most recent
    s.cache.lookup('c');
    await s.flush();
    expect(s.codec.closed).toHaveLength(1);
    expect(s.cache.lookup('a').state).toBe('ready');
    expect(s.cache.lookup('c').state).toBe('ready');
    expect(s.cache.lookup('b').state).toBe('loading');
    expect(s.cache.bytes).toBe(100 * 100 * 4 * 2);
  });

  it('closes every bitmap on destroy', async () => {
    const s = setup({ blobs: new Map([['a', new Blob(['x'])]]) });
    s.cache.lookup('a');
    await s.flush();
    s.cache.destroy();
    expect(s.codec.open()).toBe(0);
    expect(s.cache.lookup('a')).toEqual({ state: 'loading' });
  });

  it('a missing blob is requested once, shows its message only after 250 ms, and retries when online', async () => {
    const s = setup();
    s.cache.lookup('gone');
    await s.flush();
    expect(s.cache.lookup('gone')).toEqual({
      state: 'missing',
      showMessage: false,
      unavailable: null,
    });
    expect(s.requestBlob).toHaveBeenCalledTimes(1);
    s.clock.advance(300);
    expect(s.cache.lookup('gone')).toEqual({
      state: 'missing',
      showMessage: true,
      unavailable: null,
    });
    expect(s.requestBlob).toHaveBeenCalledTimes(1);
    s.cache.retryMissing();
    expect(s.requestBlob).toHaveBeenCalledTimes(2);
    s.blobs.set('gone', new Blob(['now here']));
    await s.flush();
    expect(s.cache.lookup('gone').state).toBe('ready');
  });

  it('a decode failure is a failed state, not a throw', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const blobs = new Map([['bad', new Blob(['x'])]]);
    const clock = createFakeClock();
    const codec = createFakeCodec({ failDecode: () => true });
    const queue: Task[] = [];
    const cache = createImageCache({
      blobStore: { get: (sha) => Promise.resolve(blobs.get(sha) ?? null) },
      codec,
      scheduler: {
        inContact: false,
        enqueue: (t: Task) => {
          queue.push(t);
          return Promise.resolve();
        },
      } as unknown as Scheduler,
      clock,
      onChange: () => undefined,
    });
    cache.lookup('bad');
    for (const t of queue.splice(0)) t.run({ timeRemaining: () => 10 });
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(cache.lookup('bad')).toEqual({ state: 'failed' });
  });
});

describe('image cache: requestBlob outcomes (B6-fix ruling 3)', () => {
  it('reloads and re-renders when requestBlob resolves and the blob is now local', async () => {
    const blobs = new Map<string, Blob>();
    const s = setup({
      blobs,
      request: () => {
        blobs.set('late', new Blob(['arrived']));
        return Promise.resolve();
      },
    });
    s.cache.lookup('late');
    await s.flush();
    await s.flush();
    expect(s.cache.lookup('late').state).toBe('ready');
    expect(s.onChange).toHaveBeenLastCalledWith('late');
    expect(s.requestBlob).toHaveBeenCalledTimes(1);
  });

  it('a resolved request whose blob is still absent settles on missing without looping', async () => {
    const s = setup({ request: () => Promise.resolve() });
    s.cache.lookup('gone');
    for (let i = 0; i < 4; i += 1) await s.flush();
    expect(s.cache.lookup('gone').state).toBe('missing');
    expect(s.requestBlob).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['notUploadedYet', { reason: 'notUploadedYet', device: 'Kav iPad' }],
    ['offline', { reason: 'offline' }],
    ['signedOut', { reason: 'signedOut' }],
  ])('a %s rejection is kept on the missing state and re-rendered', async (reason, err) => {
    const s = setup({ request: () => Promise.reject(Object.assign(new Error('x'), err)) });
    s.cache.lookup('gone');
    await s.flush();
    await s.flush();
    const found = s.cache.lookup('gone');
    expect(found.state).toBe('missing');
    if (found.state === 'missing') {
      expect(found.unavailable).toEqual({
        reason,
        device: 'device' in err ? err.device : null,
      });
    }
    expect(s.onChange.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('an unrelated rejection leaves the entry as it was', async () => {
    const s = setup({ request: () => Promise.reject(new Error('boom')) });
    s.cache.lookup('gone');
    await s.flush();
    await s.flush();
    expect(s.cache.lookup('gone')).toMatchObject({ state: 'missing', unavailable: null });
  });

  it('a synchronous throw from requestBlob never loses the item', async () => {
    const s = setup({
      request: () => {
        throw Object.assign(new Error('x'), { reason: 'offline' });
      },
    });
    s.cache.lookup('gone');
    await s.flush();
    await s.flush();
    expect(s.cache.lookup('gone')).toMatchObject({
      state: 'missing',
      unavailable: { reason: 'offline' },
    });
  });

  it('retryMissing clears the stored reason and asks again', async () => {
    let calls = 0;
    const s = setup({
      request: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(Object.assign(new Error('x'), { reason: 'offline' }))
          : new Promise<void>(() => undefined);
      },
    });
    s.cache.lookup('gone');
    await s.flush();
    await s.flush();
    expect(s.cache.lookup('gone')).toMatchObject({ unavailable: { reason: 'offline' } });
    s.cache.retryMissing();
    await s.flush();
    expect(s.requestBlob).toHaveBeenCalledTimes(2);
    expect(s.cache.lookup('gone')).toMatchObject({ state: 'missing', unavailable: null });
  });
});
