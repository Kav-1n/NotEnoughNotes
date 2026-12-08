import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import { CURRENT_SCHEMA, type DocId, notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import type { LocalVersion } from '@/storage';
import {
  deleteNotebookVersions,
  listKeptPageIds,
  listLocalVersionKeys,
  packLocalVersionDocs,
  putLocalVersion,
} from '@/storage/versions';
import { createIsolatedIdb } from '@/test/data';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import {
  decodeVersionDocs,
  restoreLocalVersion,
  restoreVersionAsCopy,
  type VersionRestoreDeps,
  VersionRestoreError,
} from './restore';

/**
 * B11v deliverable 2, local path: "Restore as copy" verifies and decodes a `versions` row into scratch docs, needs every
 * referenced blob, and only then writes a new notebook (pages, notebook, `lib` entry last). Anything missing or
 * corrupt aborts with zero writes; the original is never touched.
 */

const handles: TestServicesHandle[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (handles.length > 0) {
    await handles.pop()?.dispose();
  }
});

const VERSION_AT = Date.UTC(2026, 11, 6, 15, 40);

function restoredTitle(title: string, createdAt: number): string {
  return `${title} (restored ${new Date(createdAt).toISOString()})`;
}

async function setup() {
  const handle = await createTestServices({ indexedDB: createIsolatedIdb().indexedDB });
  handles.push(handle);
  const { services } = handle;
  const lib = services.library.accessor;

  const bytes = async (text: string, mime: string): Promise<string> =>
    services.blobStore.put(new Blob([new TextEncoder().encode(text)], { type: mime }), mime);
  const photo = await bytes('photo', 'image/png');
  const image = await bytes('image asset', 'image/png');
  const audio = await bytes('audio segment', 'audio/mp4');

  const folder = lib.folders.create({ name: 'Physics' }, 'local');
  const tag = lib.tags.create({ name: 'exam' }, 'local');
  const entry = lib.notebooks.create(
    { title: 'Mechanics', folder: folder.id, tags: [tag.id], starred: true },
    'local',
  );
  const notebookId = entry.id;

  const nbDoc = await services.docStore.open(notebookDocId(notebookId));
  const nb = notebookOf(nbDoc, services.model);
  nb.ensureMeta({ notebookId }, 'local');
  const p1 = nb.pages.create(undefined, 'local');
  const p2 = nb.pages.create(undefined, 'local');
  const p3 = nb.pages.create(undefined, 'local');
  const p4 = nb.pages.create(undefined, 'local');
  nb.pages.trash(p2.id, 'local');
  nb.pages.trash(p4.id, 'local');
  nb.pages.markPurged(p4.id, 'local');
  nb.registerAsset({ sha256: image, kind: 'image', mime: 'image/png', bytes: 11 }, 'local');
  nb.createRecording({ id: 'rec-1', title: 'Lecture' }, 'local');
  nb.appendSegment(
    'rec-1',
    { blob: audio, startMs: 0, durationMs: 1_000, mime: 'audio/mp4' },
    'local',
  );

  const page1Doc = await services.docStore.open(pageDocId(p1.id));
  const page1 = pageOf(page1Doc, services.model);
  page1.ensureMeta({ pageId: p1.id, notebookId }, 'local');
  page1.setStroke('s-1', new Uint8Array([1, 2, 3]), 'local');
  page1.createItem(
    {
      id: 'img-1',
      kind: 'image',
      frame: { x: 0, y: 0, w: 10, h: 10, rot: 0 },
      blob: photo,
      px: { w: 10, h: 10 },
      mime: 'image/png',
    },
    'local',
  );
  const page2Doc = await services.docStore.open(pageDocId(p2.id));
  pageOf(page2Doc, services.model).ensureMeta({ pageId: p2.id, notebookId }, 'local');
  pageOf(page2Doc, services.model).setStroke('s-2', new Uint8Array([4]), 'local');
  services.docStore.release(pageDocId(p2.id));
  services.docStore.release(pageDocId(p1.id));
  services.docStore.release(notebookDocId(notebookId));
  await services.docStore.flush();

  /** Writes a `versions` row of the notebook as it is now, the way local versions take one. */
  const takeVersion = async (
    versionId: string,
    overrides: Partial<LocalVersion> = {},
    transform?: (states: [DocId, Uint8Array][]) => [DocId, Uint8Array][],
  ): Promise<LocalVersion> => {
    const doc = await services.docStore.open(notebookDocId(notebookId));
    const kept = listKeptPageIds(doc, services.model);
    services.docStore.release(notebookDocId(notebookId));
    let states: [DocId, Uint8Array][] = [
      [notebookDocId(notebookId), await services.docStore.exportState(notebookDocId(notebookId))],
    ];
    for (const pageId of kept) {
      states.push([pageDocId(pageId), await services.docStore.exportState(pageDocId(pageId))]);
    }
    if (transform !== undefined) {
      states = transform(states);
    }
    const packed = await packLocalVersionDocs(states);
    const row: LocalVersion = {
      notebookId,
      versionId,
      createdAt: VERSION_AT,
      deviceId: services.deviceId,
      deviceName: 'iPad Air',
      title: 'Mechanics',
      docIndex: packed.docIndex,
      docs: packed.docs,
      blobs: [],
      editedAt: null,
      ...overrides,
    };
    await putLocalVersion(services.store, row);
    return row;
  };

  const deps = (overrides: Partial<VersionRestoreDeps> = {}): VersionRestoreDeps => ({
    store: services.store,
    docStore: services.docStore,
    blobStore: services.blobStore,
    model: services.model,
    restoredTitle,
    ...overrides,
  });

  /** Every doc of a notebook as V2 bytes, plus its `lib` entry. */
  const snapshot = async (id: string): Promise<unknown> => {
    const doc = await services.docStore.open(notebookDocId(id));
    const pageIds = notebookOf(doc, services.model)
      .pages.list({ includeTrashed: true })
      .map((p) => p.id);
    services.docStore.release(notebookDocId(id));
    const states: Record<string, number[]> = {
      [notebookDocId(id)]: [...(await services.docStore.exportState(notebookDocId(id)))],
    };
    for (const pageId of pageIds) {
      states[pageDocId(pageId)] = [...(await services.docStore.exportState(pageDocId(pageId)))];
    }
    return { states, entry: lib.notebooks.get(id) };
  };

  const writesSince = (mark: number): string[] =>
    handle.faultyIdb.transactions
      .slice(mark)
      .filter((tx) => tx.mode === 'readwrite')
      .map((tx) => tx.storeNames.join('+'));

  return {
    handle,
    services,
    lib,
    notebookId,
    folderId: folder.id,
    pages: { p1: p1.id, p2: p2.id, p3: p3.id, p4: p4.id },
    blobs: { photo, image, audio },
    takeVersion,
    deps,
    snapshot,
    writesSince,
  };
}

function codeOf(error: unknown): string {
  return error instanceof VersionRestoreError ? error.code : String(error);
}

describe('restoreVersionAsCopy (local)', () => {
  it('writes a new notebook from the version, pages then notebook then lib, and leaves the original byte-identical', async () => {
    const rig = await setup();
    const { services, lib, notebookId, pages } = rig;
    await rig.takeVersion('v1');

    // The live notebook moves on after the version.
    const page1Doc = await services.docStore.open(pageDocId(pages.p1));
    pageOf(page1Doc, services.model).setStroke('s-later', new Uint8Array([7]), 'local');
    services.docStore.release(pageDocId(pages.p1));
    await services.docStore.flush();
    const before = await rig.snapshot(notebookId);

    const opened: string[] = [];
    const open = services.docStore.open.bind(services.docStore);
    vi.spyOn(services.docStore, 'open').mockImplementation((docId) => {
      opened.push(docId);
      return open(docId);
    });

    const result = await restoreVersionAsCopy(rig.deps(), {
      kind: 'local',
      notebookId,
      versionId: 'v1',
    });

    expect(result.notebookId).not.toBe(notebookId);
    expect(result.title).toBe(restoredTitle('Mechanics', VERSION_AT));
    const copy = lib.notebooks.get(result.notebookId);
    expect(copy?.title).toBe(result.title);
    expect(copy?.folder).toBe(rig.folderId);
    expect(copy?.tags).toEqual([]);
    expect(copy?.starred).toBe(false);

    const copyNb = await services.docStore.open(notebookDocId(result.notebookId));
    const acc = notebookOf(copyNb, services.model);
    const copyPages = acc.pages.list({ includeTrashed: true }).map((p) => p.id);
    expect(copyPages).toEqual(result.pageIds);
    expect(copyPages).toHaveLength(3);
    expect(copyPages.some((id) => Object.values(pages).includes(id))).toBe(false);
    expect(acc.pages.list().map((p) => p.id)).toEqual([copyPages[0], copyPages[2]]);
    expect(acc.recordings.list({ includeTrashed: true }).map((r) => r.id)).toEqual(['rec-1']);
    expect(acc.assets().map((a) => a.sha256)).toEqual([rig.blobs.image]);
    services.docStore.release(notebookDocId(result.notebookId));

    const copyPage1 = await services.docStore.open(pageDocId(copyPages[0] ?? ''));
    expect(pageOf(copyPage1, services.model).strokeIds()).toEqual(['s-1']);
    const item = copyPage1.getMap<unknown>('items').get('img-1');
    expect(item instanceof Y.Map ? (item as Y.Map<unknown>).get('blob') : null).toBe(
      rig.blobs.photo,
    );
    services.docStore.release(pageDocId(copyPages[0] ?? ''));
    const copyPage2 = await services.docStore.open(pageDocId(copyPages[1] ?? ''));
    expect(pageOf(copyPage2, services.model).strokeIds()).toEqual(['s-2']);
    services.docStore.release(pageDocId(copyPages[1] ?? ''));

    // Pages first, then the notebook, then the `lib` entry (an earlier `lib` open only reads the placement).
    const nbAt = opened.indexOf(notebookDocId(result.notebookId));
    const libAt = opened.lastIndexOf('lib');
    expect(nbAt).toBeGreaterThan(0);
    for (const pageId of copyPages.slice(0, 2)) {
      const at = opened.indexOf(pageDocId(pageId));
      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(nbAt);
    }
    expect(nbAt).toBeLessThan(libAt);
    expect(opened).not.toContain(pageDocId(copyPages[2] ?? ''));

    expect(await rig.snapshot(notebookId)).toEqual(before);
  });

  it('uses the waiting lane when given a scheduler and restores twice as two independent copies', async () => {
    const rig = await setup();
    await rig.takeVersion('v1');
    const enqueue = vi.spyOn(rig.services.scheduler, 'enqueue');
    const pending = restoreLocalVersion(
      rig.deps({ scheduler: rig.services.scheduler }),
      rig.notebookId,
      'v1',
    );
    for (let i = 0; i < 50 && enqueue.mock.calls.length < 2; i++) {
      await new Promise((resolve) => {
        globalThis.setTimeout(resolve, 0);
      });
      rig.handle.frames.flushAll();
    }
    const first = await pending;
    const second = await restoreLocalVersion(rig.deps(), rig.notebookId, 'v1');
    // One waiting-lane slice per written page of the first copy (p1, p2; blank p3 is skipped), none without.
    const copySlices = enqueue.mock.calls
      .filter(([job]) => job.label === 'copy.fromScratch')
      .map(([job]) => job.lane);
    expect(copySlices).toEqual(['compaction', 'compaction']);
    expect(first.notebookId).not.toBe(second.notebookId);
    expect(first.pageIds.some((id) => second.pageIds.includes(id))).toBe(false);
    expect(rig.lib.notebooks.list().filter((n) => n.title === first.title)).toHaveLength(2);
  });

  it('aborts with zero writes when a doc no longer matches its digest', async () => {
    const rig = await setup();
    const row = await rig.takeVersion('v1');
    const bytes = new Uint8Array(await new Blob([row.docs as Blob]).arrayBuffer());
    const at = (row.docIndex[1]?.offset ?? 0) + 2;
    bytes[at] = (bytes[at] ?? 0) ^ 0xff;
    await putLocalVersion(rig.services.store, { ...row, versionId: 'v2', docs: new Blob([bytes]) });
    await rig.services.docStore.flush();
    const count = rig.lib.notebooks.list().length;
    const mark = rig.handle.faultyIdb.transactions.length;

    const error = await restoreLocalVersion(rig.deps(), rig.notebookId, 'v2').catch(
      (e: unknown) => e,
    );
    expect(codeOf(error)).toBe('corrupt');
    expect((error as VersionRestoreError).detail).toBe(row.docIndex[1]?.docId);
    await rig.services.docStore.flush();
    expect(rig.writesSince(mark)).toEqual([]);
    expect(rig.lib.notebooks.list()).toHaveLength(count);
  });

  it('refuses a newer schema, a missing kept page and a malformed or unknown row, writing nothing', async () => {
    const rig = await setup();
    const newer = (states: [DocId, Uint8Array][]): [DocId, Uint8Array][] =>
      states.map(([docId, state]) => {
        if (!docId.startsWith('nb:')) {
          return [docId, state];
        }
        const doc = new Y.Doc();
        Y.applyUpdateV2(doc, state);
        doc.getMap('meta').set('schema', CURRENT_SCHEMA.nb + 1);
        const out = Y.encodeStateAsUpdateV2(doc);
        doc.destroy();
        return [docId, out];
      });
    await rig.takeVersion('newer', {}, newer);
    await rig.takeVersion('no-page', {}, (states) =>
      states.filter(([docId]) => docId !== pageDocId(rig.pages.p2)),
    );
    // A row without its notebook doc fails `readLocalVersion`, so it reads as not found (never restored).
    const valid = await rig.takeVersion('no-nb');
    const malformed = {
      ...valid,
      docIndex: valid.docIndex.filter((d) => d.docId.startsWith('pg:')),
    };
    await rig.services.store.tx(['versions'], 'readwrite', async (tx) => {
      await tx.objectStore('versions').put(malformed, [rig.notebookId, 'no-nb']);
    });
    await rig.services.docStore.flush();
    const mark = rig.handle.faultyIdb.transactions.length;

    const codes: string[] = [];
    for (const versionId of ['newer', 'no-page', 'no-nb', 'unknown']) {
      codes.push(
        await restoreLocalVersion(rig.deps(), rig.notebookId, versionId).then(() => 'ok', codeOf),
      );
    }
    expect(codes).toEqual(['newerSchema', 'missing', 'notFound', 'notFound']);
    await rig.services.docStore.flush();
    expect(rig.writesSince(mark)).toEqual([]);
  });

  it('fetches a referenced blob that is not stored yet, and aborts before any doc write when it cannot', async () => {
    const rig = await setup();
    const lateBytes = new TextEncoder().encode('late scan');
    const late = await sha256Hex(lateBytes);
    // Reference a blob whose bytes never arrived here, as when another device's upload is still pending.
    const page1Doc = await rig.services.docStore.open(pageDocId(rig.pages.p1));
    pageOf(page1Doc, rig.services.model).createItem(
      {
        id: 'img-2',
        kind: 'image',
        frame: { x: 0, y: 0, w: 5, h: 5, rot: 0 },
        blob: late,
        px: { w: 5, h: 5 },
        mime: 'image/png',
      },
      'local',
    );
    rig.services.docStore.release(pageDocId(rig.pages.p1));
    await rig.takeVersion('v1');
    await rig.services.docStore.flush();
    const count = rig.lib.notebooks.list().length;
    const mark = rig.handle.faultyIdb.transactions.length;

    expect(await restoreLocalVersion(rig.deps(), rig.notebookId, 'v1').catch(codeOf)).toBe(
      'missing',
    );
    const liar = vi.fn(() => Promise.resolve(true));
    expect(
      await restoreLocalVersion(rig.deps({ fetchBlob: liar }), rig.notebookId, 'v1').catch(codeOf),
    ).toBe('missing');
    expect(liar).toHaveBeenCalledWith(late, undefined);
    const broken = vi.fn(() => Promise.reject(new Error('offline')));
    expect(
      await restoreLocalVersion(rig.deps({ fetchBlob: broken }), rig.notebookId, 'v1').catch(
        codeOf,
      ),
    ).toBe('missing');
    await rig.services.docStore.flush();
    expect(rig.writesSince(mark)).toEqual([]);
    expect(rig.lib.notebooks.list()).toHaveLength(count);

    // A fetch that stores the bytes lets the restore go on.
    const fetchBlob = vi.fn(async (sha256: string) => {
      expect(sha256).toBe(late);
      await rig.services.blobStore.put(new Blob([lateBytes]), 'image/png');
      return true;
    });
    const restored = await restoreLocalVersion(rig.deps({ fetchBlob }), rig.notebookId, 'v1');
    expect(fetchBlob).toHaveBeenCalledTimes(1);
    expect(rig.lib.notebooks.get(restored.notebookId)).not.toBeNull();
  });

  it('cancels before the first write, and falls back to the root when the folder is gone', async () => {
    const rig = await setup();
    await rig.takeVersion('v1', { title: '' });
    await rig.services.docStore.flush();
    const mark = rig.handle.faultyIdb.transactions.length;
    const aborted = new AbortController();
    aborted.abort();
    const error = await restoreLocalVersion(rig.deps(), rig.notebookId, 'v1', aborted.signal).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DOMException);
    await rig.services.docStore.flush();
    expect(rig.writesSince(mark)).toEqual([]);

    // A folder in Trash, or under a folder in Trash, is not live: the copy goes to the root.
    const parent = rig.lib.folders.create({ name: 'Year 1' }, 'local');
    rig.lib.folders.move(rig.folderId, parent.id, undefined, 'local');
    rig.lib.folders.trash(parent.id, { cascade: false, origin: 'local' });
    const underTrash = await restoreLocalVersion(rig.deps(), rig.notebookId, 'v1');
    expect(rig.lib.notebooks.get(underTrash.notebookId)?.folder).toBeNull();
    // An empty version title falls back to the notebook's current title.
    expect(underTrash.title).toBe(restoredTitle('Mechanics', VERSION_AT));

    rig.lib.folders.restore(parent.id, { cascade: false, origin: 'local' });
    const live = await restoreLocalVersion(rig.deps(), rig.notebookId, 'v1');
    expect(rig.lib.notebooks.get(live.notebookId)?.folder).toBe(rig.folderId);

    rig.lib.folders.trash(rig.folderId, { origin: 'local' });
    const trashed = await restoreLocalVersion(rig.deps(), rig.notebookId, 'v1');
    expect(rig.lib.notebooks.get(trashed.notebookId)?.folder).toBeNull();
  });

  it('refuses a validly purged notebook as notFound before reading or writing anything, local and Drive (fix round 1)', async () => {
    const rig = await setup();
    await rig.takeVersion('v1');
    rig.lib.notebooks.trash(rig.notebookId, 'local');
    // A trashed notebook still restores; only a valid purge marker refuses.
    const fromTrash = await restoreLocalVersion(rig.deps(), rig.notebookId, 'v1');
    expect(fromTrash.notebookId).not.toBe(rig.notebookId);
    rig.lib.notebooks.markPurged(rig.notebookId, 'local');
    await rig.services.docStore.flush();

    // The row is still there (a purge from before the fix left it): the marker alone refuses.
    const mark = rig.handle.faultyIdb.transactions.length;
    const local = await restoreLocalVersion(rig.deps(), rig.notebookId, 'v1').catch(
      (e: unknown) => e,
    );
    const loadStates = vi.fn(() => Promise.resolve(new Map<string, Uint8Array>()));
    const drive = await restoreVersionAsCopy(rig.deps(), {
      kind: 'drive',
      notebookId: rig.notebookId,
      title: 'Mechanics',
      createdAt: VERSION_AT,
      loadStates,
    }).catch((e: unknown) => e);
    for (const error of [local, drive]) {
      expect(error).toBeInstanceOf(VersionRestoreError);
      expect(error instanceof VersionRestoreError ? [error.code, error.detail] : null).toEqual([
        'notFound',
        rig.notebookId,
      ]);
    }
    expect(loadStates).not.toHaveBeenCalled();
    await rig.services.docStore.flush();
    expect(rig.writesSince(mark)).toEqual([]);
  });

  it('a delete of the rows waits for a restore that is reading them, so no row vanishes mid-read (fix round 1)', async () => {
    const rig = await setup();
    await rig.takeVersion('v1');
    const { store } = rig.services;
    const events: string[] = [];
    const pending: { deleting: Promise<void> | null } = { deleting: null };
    const subtle = globalThis.crypto.subtle;
    const digest = subtle.digest.bind(subtle);
    // Each doc of the row is hashed while it is read: start the delete during the first read, then give it ample
    // time to commit before the read goes on.
    vi.spyOn(subtle, 'digest').mockImplementation(async (algorithm, data) => {
      pending.deleting ??= deleteNotebookVersions(store, rig.notebookId).then(() => {
        events.push('deleted');
      });
      for (let i = 0; i < 40; i++) {
        await new Promise((resolve) => {
          globalThis.setTimeout(resolve, 0);
        });
      }
      events.push(
        `rows during read: ${String((await listLocalVersionKeys(store, rig.notebookId)).length)}`,
      );
      return digest(algorithm, data);
    });

    const restored = await restoreLocalVersion(rig.deps(), rig.notebookId, 'v1');
    vi.restoreAllMocks();
    await pending.deleting;
    // The rows are there for every read, the delete lands after the reads, and the restore still writes its copy.
    expect(events.filter((event) => event !== 'deleted').length).toBeGreaterThanOrEqual(2);
    expect(events.at(-1)).toBe('deleted');
    expect(events.filter((event) => event.startsWith('rows'))).not.toContain('rows during read: 0');
    expect(rig.lib.notebooks.get(restored.notebookId)).not.toBeNull();
    expect(await listLocalVersionKeys(store, rig.notebookId)).toEqual([]);
  });
});

describe('decodeVersionDocs', () => {
  it('omits blank pages, keeps Drive versions without page docs, and refuses an empty notebook doc', async () => {
    const rig = await setup();
    const nbState = await rig.services.docStore.exportState(notebookDocId(rig.notebookId));
    const page1 = await rig.services.docStore.exportState(pageDocId(rig.pages.p1));
    const blank = Y.encodeStateAsUpdateV2(new Y.Doc());
    const states = new Map<string, Uint8Array>([
      [notebookDocId(rig.notebookId), nbState],
      [pageDocId(rig.pages.p1), page1],
      [pageDocId(rig.pages.p3), blank],
    ]);

    const decoded = decodeVersionDocs(rig.notebookId, states, rig.services.model, {
      requireAllPages: false,
    });
    expect([...decoded.pages.keys()]).toEqual([rig.pages.p1]);
    decoded.destroy();

    expect(() =>
      decodeVersionDocs(rig.notebookId, states, rig.services.model, { requireAllPages: true }),
    ).toThrow(VersionRestoreError);

    const emptyNb = new Map(states);
    emptyNb.set(notebookDocId(rig.notebookId), blank);
    let code = '';
    try {
      decodeVersionDocs(rig.notebookId, emptyNb, rig.services.model, { requireAllPages: false });
    } catch (error) {
      code = codeOf(error);
    }
    expect(code).toBe('corrupt');

    const garbage = new Map(states);
    garbage.set(pageDocId(rig.pages.p1), new Uint8Array([9, 9, 9]));
    try {
      decodeVersionDocs(rig.notebookId, garbage, rig.services.model, { requireAllPages: false });
    } catch (error) {
      code = `${codeOf(error)}:${String((error as VersionRestoreError).detail)}`;
    }
    expect(code).toBe(`corrupt:${pageDocId(rig.pages.p1)}`);

    const noNb = new Map(states);
    noNb.delete(notebookDocId(rig.notebookId));
    try {
      decodeVersionDocs(rig.notebookId, noNb, rig.services.model, { requireAllPages: false });
    } catch (error) {
      code = `${codeOf(error)}:${String((error as VersionRestoreError).detail)}`;
    }
    expect(code).toBe(`missing:${notebookDocId(rig.notebookId)}`);
  });
});
