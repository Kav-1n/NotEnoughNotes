import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeClock, createIsolatedIdb } from '@/test/data';
import { spyOnOpsValueReads } from '@/test/sync/opsReads';
import {
  type LocalStore,
  type OpRecord,
  openLocalStore,
  opDocIds,
  pendingOpStats,
  readDocOps,
} from './index';

/**
 * B11-fix ruling 9: bounded `ops` reads for sync. `readDocOps` reads one doc's ops through a
 * bounded `byDoc` range; `opDocIds` and `pendingOpStats` use key cursors and counts only, so they
 * read no op value (payload), whatever the store holds.
 */

const opened: LocalStore[] = [];

afterEach(() => {
  while (opened.length > 0) {
    opened.pop()?.close();
  }
});

interface Rig {
  readonly store: LocalStore;
  readonly name: string;
}

async function openRig(): Promise<Rig> {
  const idb = createIsolatedIdb('ops-query');
  const store = await openLocalStore({
    indexedDB: idb.indexedDB,
    name: idb.name,
    clock: createFakeClock(),
    random: () => 0.5,
  });
  opened.push(store);
  return { store, name: idb.name };
}

function op(docId: string, local: boolean, size = 4): OpRecord {
  return {
    docId,
    u: new Uint8Array(size).fill(7),
    local,
    userEdit: local,
    at: { ms: 1_000, counter: 0 },
  };
}

/** Adds `ops` in order (ids interleave across docs) and returns the id of each. */
function addOps(store: LocalStore, ops: readonly OpRecord[]): Promise<number[]> {
  return store.tx(['ops'], 'readwrite', async (t) => {
    const ids: number[] = [];
    for (const record of ops) {
      ids.push(await t.objectStore('ops').add(record));
    }
    return ids;
  });
}

function deleteOps(store: LocalStore, ids: readonly number[]): Promise<void> {
  return store.tx(['ops'], 'readwrite', async (t) => {
    for (const id of ids) {
      await t.objectStore('ops').delete(id);
    }
  });
}

// Doc ids where one is a prefix of another, so the per-doc cursor jump must not skip or merge docs.
const LIB = 'lib';
const NB_A = 'nb:a';
const NB_AB = 'nb:ab';
const PG = 'pg:p1';

/** 12 ops over four docs, interleaved: ids 1..12. */
async function plant(store: LocalStore): Promise<number[]> {
  return addOps(store, [
    op(PG, true), // 1
    op(NB_A, false), // 2
    op(PG, false), // 3
    op(LIB, true), // 4
    op(NB_AB, true), // 5
    op(NB_A, true), // 6
    op(PG, true), // 7
    op(NB_AB, false), // 8
    op(NB_A, false), // 9
    op(PG, false), // 10
    op(LIB, false), // 11
    op(NB_A, true), // 12
  ]);
}

describe('opsQuery (B11-fix ruling 9)', () => {
  it('readDocOps returns one doc in id order, above `afterId` only', async () => {
    const { store } = await openRig();
    const ids = await plant(store);
    expect(ids).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const read = (docId: string, afterId?: number) =>
      store.tx(['ops'], 'readonly', async (t) =>
        (await readDocOps(t, docId, afterId === undefined ? {} : { afterId })).map((rec) => ({
          id: rec.id,
          docId: rec.docId,
          local: rec.local,
        })),
      );

    expect(await read(NB_A)).toEqual([
      { id: 2, docId: NB_A, local: false },
      { id: 6, docId: NB_A, local: true },
      { id: 9, docId: NB_A, local: false },
      { id: 12, docId: NB_A, local: true },
    ]);
    // The prefix doc stays separate.
    expect((await read(NB_AB)).map((rec) => rec.id)).toEqual([5, 8]);
    expect((await read(PG, 3)).map((rec) => rec.id)).toEqual([7, 10]);
    expect((await read(PG, 7)).map((rec) => rec.id)).toEqual([10]);
    expect(await read(PG, 10)).toEqual([]);
    expect(await read('pg:none')).toEqual([]);
  });

  it('opDocIds lists every doc with ops once, in doc id order', async () => {
    const { store } = await openRig();
    const docIds = () => store.tx(['ops'], 'readonly', (t) => opDocIds(t));
    expect(await docIds()).toEqual([]);

    await plant(store);
    expect(await docIds()).toEqual([LIB, NB_A, NB_AB, PG]);

    // Compaction removes a doc's ops: the doc drops out; a gap in the ids changes nothing.
    await deleteOps(store, [5, 8, 3]);
    expect(await docIds()).toEqual([LIB, NB_A, PG]);
  });

  it('pendingOpStats gives each doc its newest op and the count above its mark', async () => {
    const { store } = await openRig();
    const stats = (marks: ReadonlyMap<string, number>) =>
      store.tx(['ops'], 'readonly', async (t) => [...(await pendingOpStats(t, marks))]);
    expect(await stats(new Map())).toEqual([]);

    await plant(store);
    await deleteOps(store, [3]);
    const marks = new Map<string, number>([
      // NB_A: mark below its newest op (ops 9 and 12 are above it).
      [NB_A, 6],
      // NB_AB: mark at its newest op.
      [NB_AB, 8],
      // PG: mark above its newest op (a mark moved past ops compaction removed later).
      [PG, 40],
      // A doc without ops is not listed.
      ['pg:none', 3],
      // LIB has no mark: every op counts.
    ]);
    expect(await stats(marks)).toEqual([
      [LIB, { newest: 11, above: 2 }],
      [NB_A, { newest: 12, above: 2 }],
      [NB_AB, { newest: 8, above: 0 }],
      [PG, { newest: 10, above: 0 }],
    ]);
    expect(await stats(new Map([[PG, 1]]))).toEqual([
      [LIB, { newest: 11, above: 2 }],
      [NB_A, { newest: 12, above: 4 }],
      [NB_AB, { newest: 8, above: 2 }],
      [PG, { newest: 10, above: 2 }],
    ]);
  });

  it('opDocIds and pendingOpStats read no op value; readDocOps reads only its own doc', async () => {
    const { store, name } = await openRig();
    await plant(store);
    // Large payloads, so a value read would be the expensive part.
    await addOps(store, [op(PG, true, 512 * 1024), op(NB_A, false, 512 * 1024)]);
    const spy = spyOnOpsValueReads();
    try {
      const [docIds, stats] = await store.tx(['ops'], 'readonly', async (t) => [
        await opDocIds(t),
        await pendingOpStats(t, new Map([[NB_A, 2]])),
      ]);
      expect(docIds).toEqual([LIB, NB_A, NB_AB, PG]);
      expect(stats.get(PG)).toEqual({ newest: 13, above: 5 });
      expect(spy.reads.filter((read) => read.db === name)).toEqual([]);

      const ops = await store.tx(['ops'], 'readonly', (t) => readDocOps(t, NB_AB));
      expect(ops.map((rec) => rec.id)).toEqual([5, 8]);
      expect(spy.reads.filter((read) => read.db === name)).toEqual([
        { db: name, source: 'byDoc', method: 'getAll', docId: NB_AB },
      ]);
    } finally {
      spy.restore();
    }
  });
});
