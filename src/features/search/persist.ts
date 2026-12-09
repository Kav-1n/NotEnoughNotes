/**
 * Index records and the index lock (B10 item 4, R4; ADR-0003 §5). The holder tab writes `search[notebookId]` =
 * `{ v: 1, indexVersion, notebookId, modified, index }` with `store.tx(['search'], 'readwrite', …)`; a record that is
 * missing, corrupt, from another index version or for a different `modified` map rebuilds. Failed reads count as
 * missing and failed writes leave the index in memory (D7).
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { LocalStore } from '@/storage';
import { INDEX_LOCK_NAME, INDEX_VERSION } from './constants';

export interface SearchRecord {
  readonly v: 1;
  readonly indexVersion: number;
  readonly notebookId: string;
  /** The notebook's per-device `NotebookEntry.modified` map the index reflects. */
  readonly modified: Readonly<Record<string, number>>;
  /** The worker's MiniSearch JSON for the notebook. */
  readonly index: string;
}

function parseModified(value: unknown): Record<string, number> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const out: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== 'number' || !Number.isFinite(entry)) return null;
    out[key] = entry;
  }
  return out;
}

/** A usable record for `notebookId`, or `null` (missing, corrupt, other version: rebuild). */
export function parseRecord(value: unknown, notebookId: string): SearchRecord | null {
  if (typeof value !== 'object' || value === null) return null;
  const r = value as Record<string, unknown>;
  if (r.v !== 1 || r.indexVersion !== INDEX_VERSION || r.notebookId !== notebookId) return null;
  const modified = parseModified(r.modified);
  if (modified === null || typeof r.index !== 'string' || r.index.length === 0) return null;
  return { v: 1, indexVersion: INDEX_VERSION, notebookId, modified, index: r.index };
}

/** Compares two `modified` maps key by key. */
export function sameModified(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>>,
): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && b[key] === a[key]);
}

export async function readRecord(store: LocalStore, notebookId: string): Promise<unknown> {
  try {
    return await store.tx(['search'], 'readonly', (t) => t.objectStore('search').get(notebookId));
  } catch {
    return undefined;
  }
}

/** `false` when the write failed (quota, closed database): the caller keeps the index in memory. */
export async function writeRecord(store: LocalStore, record: SearchRecord): Promise<boolean> {
  try {
    await store.tx(['search'], 'readwrite', (t) =>
      t.objectStore('search').put(record, record.notebookId),
    );
    return true;
  } catch {
    return false;
  }
}

/** Deletes the records of `notebookIds`, or of every notebook not in `keep` when `notebookIds` is `null`. */
export async function deleteRecords(
  store: LocalStore,
  notebookIds: readonly string[] | null,
  keep: ReadonlySet<string> = new Set(),
): Promise<boolean> {
  try {
    await store.tx(['search'], 'readwrite', async (t) => {
      const records = t.objectStore('search');
      const ids =
        notebookIds ??
        (await records.getAllKeys()).filter((key): key is string => typeof key === 'string');
      for (const id of ids) if (!keep.has(id)) await records.delete(id);
    });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The index lock (R4): a visible tab holds the Web Lock `'nen-index'` until `pagehide`.

/** The part of `navigator.locks` the lock uses. */
export interface LockManagerLike {
  request(
    name: string,
    options: { readonly signal?: AbortSignal },
    callback: (lock: unknown) => Promise<void>,
  ): Promise<unknown>;
}

export interface IndexLock {
  /** True in the holder tab (and in every tab without Web Locks). */
  readonly held: boolean;
  /** Requests the lock if it is neither held nor requested. */
  acquire(): void;
  /** Releases the lock or withdraws the request (`pagehide`). */
  release(): void;
  subscribe(listener: () => void): Unsubscribe;
  dispose(): void;
}

export function createIndexLock(locks: LockManagerLike | undefined): IndexLock {
  const listeners = new Set<() => void>();
  let held = locks === undefined;
  let request: AbortController | null = null;
  let releaseHold: (() => void) | null = null;
  let disposed = false;

  const emit = (): void => {
    for (const listener of [...listeners]) listener();
  };

  return {
    get held(): boolean {
      return held;
    },

    acquire(): void {
      if (locks === undefined || disposed || held || request !== null) return;
      const controller = new AbortController();
      request = controller;
      locks
        .request(INDEX_LOCK_NAME, { signal: controller.signal }, () => {
          if (request === controller) request = null;
          if (disposed || controller.signal.aborted) return Promise.resolve();
          return new Promise<void>((resolve) => {
            held = true;
            releaseHold = () => {
              releaseHold = null;
              held = false;
              resolve();
              emit();
            };
            emit();
          });
        })
        .catch(() => {
          // AbortError after `release()`, or no lock support at run time.
          if (request === controller) request = null;
        });
    },

    release(): void {
      if (locks === undefined) return;
      request?.abort();
      request = null;
      releaseHold?.();
    },

    subscribe(listener: () => void): Unsubscribe {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      request?.abort();
      request = null;
      releaseHold?.();
      listeners.clear();
    },
  };
}
