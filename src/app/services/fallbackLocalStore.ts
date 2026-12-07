import type { Unsubscribe } from '@/lib/emitter';
import {
  type LocalStore,
  type LocalTx,
  type OpRecord,
  STORE_NAMES,
  StoreClosedError,
  type StoredOpRecord,
  type StoreName,
  type TxOptions,
} from '@/storage';

interface BoundRangeLike {
  readonly lower: unknown;
  readonly upper: unknown;
  readonly lowerOpen: boolean;
  readonly upperOpen: boolean;
}

function ensureMinimalIdbKeyRange(): void {
  const g = globalThis as { IDBKeyRange?: unknown };
  if (g.IDBKeyRange !== undefined) {
    return;
  }
  g.IDBKeyRange = {
    bound(lower: unknown, upper: unknown, lowerOpen = false, upperOpen = false): BoundRangeLike {
      return { lower, upper, lowerOpen, upperOpen };
    },
  };
}

/**
 * Ephemeral in-memory `LocalStore` fallback used ONLY when `compose(input)` is invoked in
 * unit tests without an explicit `store` (e.g. U1's `src/app/shell.test.tsx` in jsdom).
 * Production `main.tsx` always opens IndexedDB at boot step 1 via `openLocalStore`.
 */
export function createFallbackMemoryLocalStore(): LocalStore {
  ensureMinimalIdbKeyRange();

  const kvStores = new Map<StoreName, Map<string, unknown>>();
  for (const name of STORE_NAMES) {
    kvStores.set(name, new Map());
  }
  const opsRows: StoredOpRecord[] = [];
  let nextOpId = 1;
  let closed = false;
  const versionListeners = new Set<() => void | Promise<void>>();

  const makeStoreFacade = (storeName: StoreName): Record<string, unknown> => {
    if (storeName === 'ops') {
      return {
        getAll(): Promise<StoredOpRecord[]> {
          return Promise.resolve([...opsRows]);
        },
        add(record: OpRecord): Promise<number> {
          const id = nextOpId++;
          opsRows.push({ ...record, id });
          return Promise.resolve(id);
        },
        delete(id: number): Promise<void> {
          const idx = opsRows.findIndex((r) => r.id === id);
          if (idx !== -1) {
            opsRows.splice(idx, 1);
          }
          return Promise.resolve();
        },
        clear(): Promise<void> {
          opsRows.length = 0;
          return Promise.resolve();
        },
        index(indexName: string) {
          if (indexName !== 'byDoc') {
            throw new Error(`Unknown index "${indexName}" on fallback ops store.`);
          }
          return {
            getAll(range?: BoundRangeLike): Promise<StoredOpRecord[]> {
              if (!range || !Array.isArray(range.lower) || !Array.isArray(range.upper)) {
                return Promise.resolve([...opsRows]);
              }
              const docId = String(range.lower[0]);
              const minId = Number(range.lower[1]);
              const maxId = Number(range.upper[1]);
              return Promise.resolve(
                opsRows.filter((op) => op.docId === docId && op.id >= minId && op.id <= maxId),
              );
            },
            getKey(range?: BoundRangeLike): Promise<[string, number] | undefined> {
              if (!range || !Array.isArray(range.lower) || !Array.isArray(range.upper)) {
                const first = opsRows[0];
                return Promise.resolve(first ? [first.docId, first.id] : undefined);
              }
              const docId = String(range.lower[0]);
              const minId = Number(range.lower[1]);
              const maxId = Number(range.upper[1]);
              const found = opsRows.find(
                (op) => op.docId === docId && op.id >= minId && op.id <= maxId,
              );
              return Promise.resolve(found ? [found.docId, found.id] : undefined);
            },
          };
        },
      };
    }

    const map = kvStores.get(storeName) ?? new Map<string, unknown>();
    const keyPath =
      storeName === 'docs' || storeName === 'sync'
        ? 'docId'
        : storeName === 'blobs'
          ? 'hash'
          : null;

    const serializeKey = (rawKey: unknown): string =>
      typeof rawKey === 'string' ? rawKey : JSON.stringify(rawKey);

    return {
      get(key: unknown): Promise<unknown> {
        return Promise.resolve(map.get(serializeKey(key)));
      },
      getKey(key: unknown): Promise<unknown> {
        const k = serializeKey(key);
        return Promise.resolve(map.has(k) ? key : undefined);
      },
      getAll(): Promise<unknown[]> {
        return Promise.resolve([...map.values()]);
      },
      getAllKeys(): Promise<string[]> {
        return Promise.resolve([...map.keys()]);
      },
      put(value: unknown, explicitKey?: unknown): Promise<unknown> {
        const resolvedKey =
          explicitKey !== undefined
            ? explicitKey
            : keyPath !== null && typeof value === 'object' && value !== null
              ? (value as Record<string, unknown>)[keyPath]
              : undefined;
        const k = serializeKey(resolvedKey);
        map.set(k, value);
        return Promise.resolve(resolvedKey);
      },
      delete(key: unknown): Promise<void> {
        map.delete(serializeKey(key));
        return Promise.resolve();
      },
      clear(): Promise<void> {
        map.clear();
        return Promise.resolve();
      },
      openCursor(): Promise<unknown> {
        const entries = [...map.entries()];
        let cursorIdx = 0;
        const step = (): unknown => {
          const item = entries[cursorIdx];
          if (!item) {
            return null;
          }
          const [key, value] = item;
          cursorIdx += 1;
          return {
            key,
            value,
            continue: () => Promise.resolve(step()),
          };
        };
        return Promise.resolve(step());
      },
    };
  };

  return {
    get closed(): boolean {
      return closed;
    },
    get versionChanged(): boolean {
      return false;
    },
    async tx<T, Mode extends 'readonly' | 'readwrite' = 'readonly' | 'readwrite'>(
      _stores: readonly StoreName[],
      _mode: Mode,
      fn: (t: LocalTx<Mode>) => Promise<T>,
      _opts?: TxOptions,
    ): Promise<T> {
      if (closed) {
        throw new StoreClosedError();
      }
      const fakeTx = {
        objectStore: (name: StoreName) => makeStoreFacade(name),
      } as unknown as LocalTx<Mode>;
      return fn(fakeTx);
    },
    onVersionChange(cb: () => void | Promise<void>): Unsubscribe {
      versionListeners.add(cb);
      return () => {
        versionListeners.delete(cb);
      };
    },
    close(): void {
      closed = true;
      versionListeners.clear();
    },
  };
}
