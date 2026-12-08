import {
  IDBIndex as FakeIDBIndex,
  IDBKeyRange as FakeIDBKeyRange,
  IDBObjectStore as FakeIDBObjectStore,
} from 'fake-indexeddb';

/**
 * Records every read of op values (update payloads) from the `ops` store of any `fake-indexeddb`
 * database (B11-fix ruling 9 tests): `get`, `getAll`, `getAllRecords` and `openCursor` on the store
 * or its `byDoc` index. Key-only reads (`getKey`, `getAllKeys`, `count`, `openKeyCursor`) read no
 * payload and are not recorded. Every `fake-indexeddb` factory shares these prototypes, and `idb`
 * looks a method up on each call, so the spy also sees stores opened before it was installed.
 */

/** One value read of the `ops` store. */
export interface OpsValueRead {
  /** The database (one simulated device). */
  readonly db: string;
  /** `store` for the `ops` store itself, `byDoc` for its index. */
  readonly source: 'store' | 'byDoc';
  readonly method: string;
  /** The one doc a `byDoc` query covers, `null` for a store read or a query over several docs. */
  readonly docId: string | null;
}

export interface OpsReadSpy {
  readonly reads: readonly OpsValueRead[];
  /** The reads of the databases whose name starts with `dbPrefix`. */
  of(dbPrefix: string): OpsValueRead[];
  clear(): void;
  restore(): void;
}

const VALUE_METHODS = ['get', 'getAll', 'getAllRecords', 'openCursor'] as const;

type Method = (this: unknown, ...args: unknown[]) => unknown;

/** The doc of a `byDoc` key `[docId, id]` or of a range whose bounds name the same doc. */
function docOfQuery(query: unknown): string | null {
  if (Array.isArray(query)) {
    return typeof query[0] === 'string' ? query[0] : null;
  }
  if (query instanceof FakeIDBKeyRange) {
    const lower: unknown = query.lower;
    const upper: unknown = query.upper;
    if (Array.isArray(lower) && Array.isArray(upper) && lower[0] === upper[0]) {
      return typeof lower[0] === 'string' ? lower[0] : null;
    }
  }
  return null;
}

function describeRead(
  target: unknown,
  source: OpsValueRead['source'],
  method: string,
  query: unknown,
): OpsValueRead | null {
  if (source === 'store' && target instanceof FakeIDBObjectStore) {
    return target.name === 'ops'
      ? { db: target.transaction.db.name, source, method, docId: null }
      : null;
  }
  if (source === 'byDoc' && target instanceof FakeIDBIndex) {
    return target.objectStore.name === 'ops' && target.name === 'byDoc'
      ? { db: target.objectStore.transaction.db.name, source, method, docId: docOfQuery(query) }
      : null;
  }
  return null;
}

/** Installs the spy; call `restore()` (in a `finally`) when done. */
export function spyOnOpsValueReads(): OpsReadSpy {
  const reads: OpsValueRead[] = [];
  const restores: (() => void)[] = [];
  const patch = (proto: object, source: OpsValueRead['source']): void => {
    for (const method of VALUE_METHODS) {
      const original = Reflect.get(proto, method) as Method | undefined;
      if (original === undefined) {
        continue;
      }
      const replacement: Method = function (this: unknown, ...args: unknown[]) {
        const read = describeRead(this, source, method, args[0]);
        if (read !== null) {
          reads.push(read);
        }
        return original.apply(this, args);
      };
      Reflect.set(proto, method, replacement);
      restores.push(() => {
        Reflect.set(proto, method, original);
      });
    }
  };
  patch(FakeIDBObjectStore.prototype, 'store');
  patch(FakeIDBIndex.prototype, 'byDoc');
  return {
    reads,
    of: (dbPrefix) => reads.filter((read) => read.db.startsWith(dbPrefix)),
    clear: () => {
      reads.length = 0;
    },
    restore: () => {
      while (restores.length > 0) {
        restores.pop()?.();
      }
    },
  };
}

export interface CountsReadSpy {
  /** Status counts reads of the matching databases since the spy was installed. */
  count(): number;
  restore(): void;
}

/**
 * Counts the status refresh's reads (`readLocalCounts`, the only `blobSync.getAll`) of the
 * databases whose name starts with `dbPrefix`. Install it after `spyOnOpsValueReads` and restore it
 * first, since both wrap `getAll`.
 */
export function spyOnCountsReads(dbPrefix: string): CountsReadSpy {
  const proto = FakeIDBObjectStore.prototype;
  const original = Reflect.get(proto, 'getAll') as Method;
  let count = 0;
  const replacement: Method = function (this: unknown, ...args: unknown[]) {
    if (
      this instanceof FakeIDBObjectStore &&
      this.name === 'blobSync' &&
      this.transaction.db.name.startsWith(dbPrefix)
    ) {
      count += 1;
    }
    return original.apply(this, args);
  };
  Reflect.set(proto, 'getAll', replacement);
  return {
    count: () => count,
    restore: () => {
      Reflect.set(proto, 'getAll', original);
    },
  };
}
