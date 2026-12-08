import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import { CURRENT_SCHEMA, type DocId } from '@/model';
import { createFakeClock, createIsolatedIdb } from '@/test/data';
import { openLocalStore } from './localStore';
import type { LocalStore } from './types';
import {
  decodeScratchDoc,
  deleteLocalVersions,
  deleteNotebookVersions,
  getLocalVersion,
  InvalidLocalVersionError,
  listLocalVersionKeys,
  listLocalVersionNotebooks,
  listLocalVersions,
  type LocalVersion,
  LocalVersionCorruptError,
  packLocalVersionDocs,
  putLocalVersion,
  readLocalVersion,
  readLocalVersionAt,
  readVerifiedLocalVersionDocs,
  ScratchDocError,
} from './versions';

/** B11v V3: version rows, their validator and the put / list / delete helpers. */

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

async function openStore(): Promise<LocalStore> {
  const idb = createIsolatedIdb('nen-versions');
  const store = await openLocalStore({
    indexedDB: idb.indexedDB,
    name: idb.name,
    clock: createFakeClock(1_000_000, 0),
    random: () => 0.5,
  });
  cleanups.push(() => {
    store.close();
  });
  return store;
}

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

async function makeRow(
  notebookId: string,
  versionId: string,
  createdAt: number,
  overrides: Partial<LocalVersion> = {},
): Promise<LocalVersion> {
  const states: [DocId, Uint8Array][] = [
    [`nb:${notebookId}`, new Uint8Array([1, 2, 3])],
    ['pg:p1', new Uint8Array([4, 5])],
    ['pg:p2', new Uint8Array([])],
  ];
  const { docs, docIndex } = await packLocalVersionDocs(states);
  return {
    notebookId,
    versionId,
    createdAt,
    deviceId: 'dev-1',
    deviceName: 'iPad',
    title: 'Physics',
    docIndex,
    docs,
    blobs: [HASH_A, HASH_B],
    editedAt: { ms: createdAt, counter: 0 },
    ...overrides,
  };
}

async function putRaw(store: LocalStore, key: [string, string], value: unknown): Promise<void> {
  await store.tx(['versions'], 'readwrite', async (tx) => {
    await tx.objectStore('versions').put(value, key);
  });
}

describe('readLocalVersion', () => {
  it('accepts a packed row and normalizes the optional fields', async () => {
    const row = await makeRow('nb-1', 'v1', 100, { blobs: [HASH_A, HASH_A, HASH_B] });
    const read = readLocalVersion({ ...row, extra: 'tolerated', editedAt: 'nope' });
    expect(read).not.toBeNull();
    expect(read?.blobs).toEqual([HASH_A, HASH_B]);
    expect(read?.editedAt).toBeNull();
    expect(read?.docIndex.map((d) => [d.docId, d.offset, d.length])).toEqual([
      ['nb:nb-1', 0, 3],
      ['pg:p1', 3, 2],
      ['pg:p2', 5, 0],
    ]);
    expect(readLocalVersion(row)?.editedAt).toEqual({ ms: 100, counter: 0 });
  });

  it('rejects malformed rows without throwing', async () => {
    const row = await makeRow('nb-1', 'v1', 100);
    const index = row.docIndex;
    const cases: unknown[] = [
      null,
      undefined,
      42,
      'row',
      [row],
      { ...row, notebookId: '' },
      { ...row, notebookId: 'a:b' },
      { ...row, notebookId: 'a/b' },
      { ...row, notebookId: 'x'.repeat(129) },
      { ...row, versionId: 7 },
      { ...row, createdAt: -1 },
      { ...row, createdAt: Number.NaN },
      { ...row, createdAt: '100' },
      { ...row, deviceId: '' },
      { ...row, deviceName: 3 },
      { ...row, title: 'x'.repeat(4097) },
      { ...row, docs: 'bytes' },
      { ...row, docs: new Uint8Array(4) },
      { ...row, docIndex: [] },
      { ...row, docIndex: 'index' },
      { ...row, docIndex: [index[0], { ...index[1], offset: 4 }, index[2]] },
      { ...row, docIndex: [index[0], index[1], { ...index[2], length: 1 }] },
      { ...row, docIndex: [index[0], { ...index[1], docId: 'nb:nb-1' }, index[2]] },
      { ...row, docIndex: [{ ...index[0], docId: 'nb:other' }, index[1], index[2]] },
      { ...row, docIndex: [{ ...index[0], docId: 'pg:p0' }, index[1], index[2]] },
      { ...row, docIndex: [{ ...index[0], docId: 'lib' }, index[1], index[2]] },
      { ...row, docIndex: [index[0], { ...index[1], docId: 'pg:p2' }, index[2]] },
      { ...row, docIndex: [index[0], { ...index[1], sha256: 'A'.repeat(64) }, index[2]] },
      { ...row, docIndex: [index[0], { ...index[1], length: 2.5 }, index[2]] },
      { ...row, docIndex: [index[0], null, index[2]] },
      { ...row, blobs: 'a' },
      { ...row, blobs: ['xyz'] },
      {
        ...row,
        get title(): string {
          throw new Error('getter');
        },
      },
    ];
    for (const value of cases) {
      expect(readLocalVersion(value)).toBeNull();
    }
  });

  it('checks that a row sits under its own key', async () => {
    const row = await makeRow('nb-1', 'v1', 100);
    expect(readLocalVersionAt(['nb-1', 'v1'], row)).not.toBeNull();
    expect(readLocalVersionAt(['nb-1', 'v2'], row)).toBeNull();
    expect(readLocalVersionAt(['nb-2', 'v1'], row)).toBeNull();
    expect(readLocalVersionAt('nb-1', row)).toBeNull();
    expect(readLocalVersionAt(['nb-1'], row)).toBeNull();
  });
});

describe('version store helpers', () => {
  it('puts, lists newest first per notebook, reads and deletes rows', async () => {
    const store = await openStore();
    await putLocalVersion(store, await makeRow('nb-1', 'v-old', 100));
    await putLocalVersion(store, await makeRow('nb-1', 'v-new', 300));
    await putLocalVersion(store, await makeRow('nb-1', 'v-mid-b', 200));
    await putLocalVersion(store, await makeRow('nb-1', 'v-mid-a', 200));
    await putLocalVersion(store, await makeRow('nb-10', 'v-other', 999));

    const listed = await listLocalVersions(store, 'nb-1');
    expect(listed.map((v) => v.versionId)).toEqual(['v-new', 'v-mid-b', 'v-mid-a', 'v-old']);
    expect(listed[0]).toMatchObject({
      bytes: 5,
      docCount: 3,
      deviceName: 'iPad',
      title: 'Physics',
    });
    expect(listed[0]).not.toHaveProperty('docs');

    const got = await getLocalVersion(store, 'nb-1', 'v-new');
    expect(got?.docs).toBeInstanceOf(Blob);
    expect(await getLocalVersion(store, 'nb-1', 'missing')).toBeNull();

    expect(await listLocalVersionNotebooks(store)).toEqual(['nb-1', 'nb-10']);
    await deleteLocalVersions(store, [
      ['nb-1', 'v-old'],
      ['nb-1', 'gone'],
    ]);
    expect((await listLocalVersionKeys(store, 'nb-1')).map((k) => k[1]).sort()).toEqual([
      'v-mid-a',
      'v-mid-b',
      'v-new',
    ]);
    expect(await listLocalVersionKeys(store, 'nb-10')).toEqual([['nb-10', 'v-other']]);
  });

  it('skips malformed rows when listing and refuses to write one', async () => {
    const store = await openStore();
    await putLocalVersion(store, await makeRow('nb-1', 'v1', 100));
    await putRaw(store, ['nb-1', 'bad'], { snap: true });
    await putRaw(store, ['nb-1', 'moved'], await makeRow('nb-1', 'elsewhere', 50));

    expect((await listLocalVersions(store, 'nb-1')).map((v) => v.versionId)).toEqual(['v1']);
    expect(await listLocalVersionKeys(store, 'nb-1')).toHaveLength(3);

    const invalid = { ...(await makeRow('nb-1', 'v2', 200)), docIndex: [] };
    await expect(putLocalVersion(store, invalid)).rejects.toBeInstanceOf(InvalidLocalVersionError);
    expect(await listLocalVersionKeys(store, 'nb-1')).toHaveLength(3);
  });

  it('deletes every row of a purged notebook, malformed ones included, and nothing else', async () => {
    const store = await openStore();
    await putLocalVersion(store, await makeRow('nb-1', 'v1', 100));
    await putRaw(store, ['nb-1', 'bad'], { snap: true });
    await putLocalVersion(store, await makeRow('nb-2', 'v1', 100));
    await deleteNotebookVersions(store, 'nb-1');
    expect(await listLocalVersionKeys(store)).toEqual([['nb-2', 'v1']]);
  });

  it('verifies every doc digest and reports the first mismatch', async () => {
    const store = await openStore();
    const row = await makeRow('nb-1', 'v1', 100);
    await putLocalVersion(store, row);
    const stored = await getLocalVersion(store, 'nb-1', 'v1');
    if (stored === null) {
      throw new Error('missing row');
    }
    const docs = await readVerifiedLocalVersionDocs(stored);
    expect([...docs.keys()]).toEqual(['nb:nb-1', 'pg:p1', 'pg:p2']);
    expect([...(docs.get('pg:p1') ?? [])]).toEqual([4, 5]);

    const corrupt: LocalVersion = { ...stored, docs: new Blob([new Uint8Array([1, 2, 3, 4, 9])]) };
    const error = await readVerifiedLocalVersionDocs(corrupt).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(LocalVersionCorruptError);
    expect((error as LocalVersionCorruptError).docId).toBe('pg:p1');
  });

  it('falls back to bytes when the host cannot store a Blob, and keeps doing so', async () => {
    const real = await openStore();
    let blobRejections = 0;
    const blobError = Object.assign(new Error('Error preparing Blob/File data to be stored'), {
      name: 'UnknownError',
    });
    const store: LocalStore = {
      ...real,
      tx: (stores, mode, fn, opts) =>
        real.tx(
          stores,
          mode,
          async (t) => {
            const wrapped = new Proxy(t, {
              get(target, prop, receiver): unknown {
                if (prop !== 'objectStore') {
                  return Reflect.get(target, prop, receiver) as unknown;
                }
                return (name: 'versions') => {
                  const os = target.objectStore(name) as unknown as {
                    put(value: unknown, key: unknown): Promise<unknown>;
                  };
                  return new Proxy(os, {
                    get(osTarget, osProp, osReceiver): unknown {
                      if (osProp === 'put') {
                        return (value: { docs?: unknown }, key: [string, string]) => {
                          if (value.docs instanceof Blob) {
                            blobRejections += 1;
                            throw blobError;
                          }
                          return osTarget.put(value, key);
                        };
                      }
                      const member = Reflect.get(osTarget, osProp, osReceiver) as unknown;
                      return typeof member === 'function'
                        ? (member as (...args: unknown[]) => unknown).bind(osTarget)
                        : member;
                    },
                  });
                };
              },
            });
            return fn(wrapped);
          },
          opts,
        ),
    };

    await putLocalVersion(store, await makeRow('nb-1', 'v1', 100));
    await putLocalVersion(store, await makeRow('nb-1', 'v2', 200));
    expect(blobRejections).toBe(1);
    const stored = await getLocalVersion(real, 'nb-1', 'v2');
    if (stored === null) {
      throw new Error('expected the stored row');
    }
    expect(stored.docs).toBeInstanceOf(Uint8Array);
    const docs = await readVerifiedLocalVersionDocs(stored);
    expect(await sha256Hex(docs.get('nb:nb-1') ?? new Uint8Array())).toBe(
      stored.docIndex[0]?.sha256,
    );
  });

  it('packs only notebook and page docs', async () => {
    await expect(packLocalVersionDocs([['lib', new Uint8Array([1])]])).rejects.toBeInstanceOf(
      InvalidLocalVersionError,
    );
  });
});

describe('decodeScratchDoc', () => {
  function nbState(schema?: unknown): Uint8Array {
    const doc = new Y.Doc();
    doc.transact(() => {
      const meta = doc.getMap('meta');
      meta.set('notebookId', 'nb-1');
      if (schema !== undefined) {
        meta.set('schema', schema);
      }
    });
    const state = Y.encodeStateAsUpdateV2(doc);
    doc.destroy();
    return state;
  }

  function codeOf(run: () => unknown): string {
    try {
      run();
    } catch (error) {
      return error instanceof ScratchDocError ? `${error.code}:${error.docId}` : 'other';
    }
    return 'none';
  }

  it('decodes a state into a detached doc and reports blank states', () => {
    const decoded = decodeScratchDoc('nb:nb-1', nbState(CURRENT_SCHEMA.nb));
    expect(decoded.empty).toBe(false);
    expect(decoded.doc.guid).toBe('nb:nb-1');
    expect(decoded.doc.getMap('meta').get('notebookId')).toBe('nb-1');
    decoded.doc.destroy();

    const blank = new Y.Doc();
    const empty = decodeScratchDoc('pg:p1', Y.encodeStateAsUpdateV2(blank));
    expect(empty.empty).toBe(true);
    empty.doc.destroy();
    blank.destroy();
  });

  it('refuses garbage, partial states and unknown doc ids as corrupt', () => {
    expect(codeOf(() => decodeScratchDoc('pg:p1', new Uint8Array([1, 2, 3])))).toBe(
      'corrupt:pg:p1',
    );
    expect(codeOf(() => decodeScratchDoc('pg:p1', new Uint8Array(0)))).toBe('corrupt:pg:p1');

    // An update whose structs depend on an earlier update that is not there.
    const doc = new Y.Doc();
    doc.getMap('meta').set('a', 1);
    const before = Y.encodeStateVector(doc);
    doc.getMap('meta').set('b', 2);
    const tail = Y.encodeStateAsUpdateV2(doc, before);
    doc.destroy();
    expect(codeOf(() => decodeScratchDoc('nb:nb-1', tail))).toBe('corrupt:nb:nb-1');

    const full = nbState(CURRENT_SCHEMA.nb);
    expect(codeOf(() => decodeScratchDoc('nb:nb-1', full.slice(0, full.byteLength - 4)))).toBe(
      'corrupt:nb:nb-1',
    );
    expect(codeOf(() => decodeScratchDoc('../evil', full))).toBe('corrupt:../evil');
  });

  it('refuses a schema newer than this app or a malformed one', () => {
    expect(codeOf(() => decodeScratchDoc('nb:nb-1', nbState(CURRENT_SCHEMA.nb + 1)))).toBe(
      'newerSchema:nb:nb-1',
    );
    expect(codeOf(() => decodeScratchDoc('nb:nb-1', nbState('two')))).toBe('newerSchema:nb:nb-1');
  });
});
