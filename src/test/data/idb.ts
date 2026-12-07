import 'fake-indexeddb/auto';
import { IDBFactory as FakeIDBFactory } from 'fake-indexeddb';

let nextDbSeq = 1;

export interface IsolatedIdb {
  readonly indexedDB: IDBFactory;
  readonly name: string;
}

/**
 * Creates a fresh isolated `fake-indexeddb` `IDBFactory` and unique database name per test
 * (`src/test/data/idb.ts`, ADR-0007 §4, B0-fix item 11 `isolate: false`).
 */
export function createIsolatedIdb(prefix = 'nen-test'): IsolatedIdb {
  const seq = nextDbSeq++;
  return {
    indexedDB: new FakeIDBFactory(),
    name: `${prefix}-${String(seq)}`,
  };
}
