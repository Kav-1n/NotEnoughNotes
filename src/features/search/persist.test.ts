import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocalStore } from '@/storage';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { INDEX_VERSION } from './constants';
import {
  createIndexLock,
  deleteRecords,
  parseRecord,
  readRecord,
  sameModified,
  writeRecord,
  type LockManagerLike,
  type SearchRecord,
} from './persist';

const record = (notebookId: string, index = '{"documentCount":0}'): SearchRecord => ({
  v: 1,
  indexVersion: INDEX_VERSION,
  notebookId,
  modified: { devA: 3, devB: 9 },
  index,
});

/** An exclusive Web Locks double: requests queue in order; an aborted queued request rejects. */
function createFakeLocks(): LockManagerLike & { readonly queued: () => number } {
  interface Entry {
    readonly callback: (lock: unknown) => Promise<void>;
    readonly resolve: (value: unknown) => void;
    readonly reject: (error: Error) => void;
  }
  const queue: Entry[] = [];
  let busy = false;
  const next = (): void => {
    if (busy) return;
    const entry = queue.shift();
    if (entry === undefined) return;
    busy = true;
    void entry
      .callback({ name: 'nen-index' })
      .then(entry.resolve, entry.reject)
      .finally(() => {
        busy = false;
        next();
      });
  };
  return {
    queued: () => queue.length,
    request(_name, options, callback) {
      return new Promise((resolve, reject) => {
        const entry: Entry = { callback, resolve, reject };
        options.signal?.addEventListener('abort', () => {
          const index = queue.indexOf(entry);
          if (index < 0) return;
          queue.splice(index, 1);
          reject(new Error('AbortError'));
        });
        queue.push(entry);
        next();
      });
    },
  };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('parseRecord', () => {
  it('accepts a record for the notebook and the current index version', () => {
    expect(parseRecord(record('nb1'), 'nb1')).toEqual(record('nb1'));
  });

  it.each([
    ['null', null],
    ['a string', 'index'],
    ['another record version', { ...record('nb1'), v: 2 }],
    ['another index version', { ...record('nb1'), indexVersion: INDEX_VERSION + 1 }],
    ['another notebook', record('nb2')],
    ['a modified map with a string', { ...record('nb1'), modified: { devA: '3' } }],
    ['a modified array', { ...record('nb1'), modified: [3] }],
    ['a non-finite modified value', { ...record('nb1'), modified: { devA: Infinity } }],
    ['an empty index', record('nb1', '')],
    ['a missing index', { ...record('nb1'), index: undefined }],
  ])('rejects %s', (_label, value) => {
    expect(parseRecord(value, 'nb1')).toBeNull();
  });
});

describe('sameModified', () => {
  it('compares key by key', () => {
    expect(sameModified({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(sameModified({}, {})).toBe(true);
    expect(sameModified({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameModified({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameModified({ a: 1, c: 2 }, { a: 1, b: 2 })).toBe(false);
  });
});

describe('records', () => {
  let handle: TestServicesHandle | null = null;
  afterEach(async () => {
    await handle?.dispose();
    handle = null;
  });

  it('writes, reads and deletes records', async () => {
    handle = await createTestServices();
    const { store } = handle.services;
    expect(await readRecord(store, 'nb1')).toBeUndefined();
    expect(await writeRecord(store, record('nb1'))).toBe(true);
    expect(await writeRecord(store, record('nb2'))).toBe(true);
    expect(await writeRecord(store, record('nb3'))).toBe(true);
    expect(parseRecord(await readRecord(store, 'nb1'), 'nb1')).toEqual(record('nb1'));

    expect(await deleteRecords(store, ['nb1'])).toBe(true);
    expect(await readRecord(store, 'nb1')).toBeUndefined();
    expect(await deleteRecords(store, null, new Set(['nb3']))).toBe(true);
    expect(await readRecord(store, 'nb2')).toBeUndefined();
    expect(parseRecord(await readRecord(store, 'nb3'), 'nb3')).not.toBeNull();
  });

  it('reports a failed write and a failed read without throwing (D7)', async () => {
    const failing = {
      tx: () => Promise.reject(new DOMException('full', 'QuotaExceededError')),
    } as unknown as LocalStore;
    expect(await writeRecord(failing, record('nb1'))).toBe(false);
    expect(await readRecord(failing, 'nb1')).toBeUndefined();
    expect(await deleteRecords(failing, null)).toBe(false);
  });
});

describe('index lock', () => {
  it('counts every tab as the holder without Web Locks', () => {
    const lock = createIndexLock(undefined);
    expect(lock.held).toBe(true);
    lock.acquire();
    lock.release();
    expect(lock.held).toBe(true);
    lock.dispose();
  });

  it('gives the lock to one tab and hands it over on release', async () => {
    const locks = createFakeLocks();
    const first = createIndexLock(locks);
    const second = createIndexLock(locks);
    const firstListener = vi.fn();
    const secondListener = vi.fn();
    first.subscribe(firstListener);
    second.subscribe(secondListener);

    first.acquire();
    second.acquire();
    second.acquire();
    await settle();
    expect(first.held).toBe(true);
    expect(second.held).toBe(false);
    expect(firstListener).toHaveBeenCalledTimes(1);
    expect(locks.queued()).toBe(1);

    first.release();
    expect(first.held).toBe(false);
    await settle();
    expect(second.held).toBe(true);
    expect(secondListener).toHaveBeenCalledTimes(1);
    expect(firstListener).toHaveBeenCalledTimes(2);

    // The first tab comes back (pageshow) and waits behind the holder.
    first.acquire();
    await settle();
    expect(first.held).toBe(false);
    second.dispose();
    await settle();
    expect(first.held).toBe(true);
    first.dispose();
  });

  it('withdraws a queued request on release (pagehide)', async () => {
    const locks = createFakeLocks();
    const holder = createIndexLock(locks);
    const hidden = createIndexLock(locks);
    const third = createIndexLock(locks);
    holder.acquire();
    await settle();
    hidden.acquire();
    await settle();
    hidden.release();
    await settle();
    expect(locks.queued()).toBe(0);

    third.acquire();
    holder.release();
    await settle();
    expect(hidden.held).toBe(false);
    expect(third.held).toBe(true);

    // A withdrawn tab can ask again later.
    hidden.acquire();
    third.release();
    await settle();
    expect(hidden.held).toBe(true);
    hidden.dispose();
    holder.dispose();
    third.dispose();
  });
});
