import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createIdFactory } from '@/lib/ids';
import { createScheduler } from '@/lib/scheduler';
import {
  createHlc,
  createOriginRegistry,
  libraryOf,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  SYSTEM_ORIGIN,
} from '@/model';
import {
  createFakeClock,
  createFaultyIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  installUnhandledRejectionGuard,
} from '@/test/data';
import {
  BLOB_TOUCHED_GRACE_MS,
  BLOB_UNREF_RETENTION_MS,
  type BlobGcReport,
  runBlobGc,
  type RunBlobGcOptions,
} from './blobGc';
import {
  createBlobStore,
  createDocBroadcast,
  createDocStore,
  type LocalStore,
  type LocalVersion,
  openLocalStore,
} from './index';
import { deleteLocalVersions, packLocalVersionDocs, putLocalVersion } from './versions';

/**
 * B11v V2: local blob GC keeps every blob a local version row references, instead of halting all
 * deletion while the `versions` store holds any row.
 */

installUnhandledRejectionGuard();

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

function tickMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

const NB = 'nb-1';
const NB_DOC = notebookDocId(NB);
const PAGE = 'p1';
const PAGE_DOC = pageDocId(PAGE);
const MIME = 'image/png';

async function createRig() {
  const faulty = createFaultyIdb();
  const clock = createFakeClock(10_000_000, 0);
  const frames = createManualFrames();
  const hub = createMemoryBroadcastHub();
  const origins = createOriginRegistry();
  const scheduler = createScheduler({ clock, frames });
  const store = await openLocalStore({ indexedDB: faulty.indexedDB, clock, random: () => 0.5 });
  const broadcast = createDocBroadcast('nen-docs', { BroadcastChannel: hub.BroadcastChannel });
  const hlc = createHlc({ clock });
  const docStore = createDocStore({
    store,
    scheduler,
    hlc,
    clock,
    frames,
    broadcast,
    origins,
    random: () => 0.5,
  });
  const blobStore = createBlobStore({ store, clock });
  const model: ModelContext = {
    origins,
    hlc,
    clock,
    ids: createIdFactory(),
    deviceId: 'dev-1',
    isReadOnly: (id) => docStore.isReadOnly(id),
  };
  cleanups.push(() => {
    docStore.destroy();
    broadcast.close();
    store.close();
    hub.closeAll();
  });

  async function drive<T>(promise: Promise<T>): Promise<T> {
    const state = { settled: false };
    const isSettled = (): boolean => state.settled;
    void promise.then(
      () => {
        state.settled = true;
      },
      () => {
        state.settled = true;
      },
    );
    for (let guard = 0; !isSettled() && guard < 4000; guard++) {
      await tickMacrotask();
      frames.flushAll({
        advanceClock: (ms) => {
          clock.advance(ms);
        },
      });
      if (!isSettled() && clock.pendingTimers() > 0) {
        clock.advance(250);
      }
    }
    return promise;
  }

  function gc(extra: Partial<RunBlobGcOptions> = {}): Promise<BlobGcReport> {
    return drive(runBlobGc({ store, docs: docStore, scheduler, clock, ...extra }));
  }

  return { clock, store, docStore, blobStore, model, drive, gc };
}

type Rig = Awaited<ReturnType<typeof createRig>>;

function pngBlob(tag: string): Blob {
  return new Blob([new TextEncoder().encode(tag)], { type: MIME });
}

/**
 * Notebook `nb-1` with page `p1` holding one picture (`live`). Its registry also lists `expired`
 * (on no page, marked more than 30 days ago), and `stray` bytes sit in the blob store with no
 * registry entry at all. Every blob is past the 24 h grace.
 */
async function seedNotebook(rig: Rig) {
  const { docStore, blobStore, model, clock } = rig;
  const live = await blobStore.put(pngBlob('live'), MIME);
  const expired = await blobStore.put(pngBlob('expired'), MIME);
  const stray = await blobStore.put(pngBlob('stray'), MIME);

  const libDoc = await docStore.open('lib');
  libraryOf(libDoc, model).notebooks.create({ id: NB, title: 'Field notes' });
  docStore.release('lib');

  const nbDoc = await docStore.open(NB_DOC);
  const nb = notebookOf(nbDoc, model);
  nb.ensureMeta({ notebookId: NB });
  nb.pages.create({ id: PAGE });
  nb.registerAsset({ sha256: live, kind: 'image', mime: MIME, bytes: 4 });
  nb.registerAsset({ sha256: expired, kind: 'image', mime: MIME, bytes: 7 });
  nb.markUnref(expired, clock.now(), SYSTEM_ORIGIN);
  docStore.release(NB_DOC);

  const pgDoc = await docStore.open(PAGE_DOC);
  const page = pageOf(pgDoc, model);
  page.ensureMeta({ notebookId: NB });
  page.createItem({
    id: 'img-live',
    kind: 'image',
    frame: { x: 0, y: 0, w: 40, h: 40, rot: 0 },
    blob: live,
    px: { w: 40, h: 40 },
    mime: MIME,
  });
  docStore.release(PAGE_DOC);
  await docStore.flush();

  clock.advance(BLOB_UNREF_RETENTION_MS + BLOB_TOUCHED_GRACE_MS + 60_000);
  return { live, expired, stray };
}

async function versionRow(
  versionId: string,
  blobs: readonly string[],
  notebookId = NB,
): Promise<LocalVersion> {
  const { docs, docIndex } = await packLocalVersionDocs([
    [notebookDocId(notebookId), new Uint8Array([1, 2, 3])],
    [PAGE_DOC, new Uint8Array([4])],
  ]);
  return {
    notebookId,
    versionId,
    createdAt: 1_000,
    deviceId: 'dev-1',
    deviceName: 'iPad',
    title: 'Field notes',
    docIndex,
    docs,
    blobs,
    editedAt: null,
  };
}

async function putRawVersion(store: LocalStore, key: [string, string], value: unknown) {
  await store.tx(['versions'], 'readwrite', async (tx) => {
    await tx.objectStore('versions').put(value, key);
  });
}

describe('blob GC with local versions (B11v V2)', () => {
  it('keeps a blob referenced only by a version row', async () => {
    const rig = await createRig();
    const { expired, stray } = await seedNotebook(rig);
    await putLocalVersion(rig.store, await versionRow('v1', [expired, stray]));

    const report = await rig.gc();
    expect(report.deletionBlocked).toBe(false);
    expect(report.cancelledByConcurrentOps).toBe(false);
    expect(report.deletedHashes).toEqual([]);
    expect(await rig.blobStore.has(expired)).toBe(true);
    expect(await rig.blobStore.has(stray)).toBe(true);
  });

  it('deletes an unreferenced blob while versions exist', async () => {
    const rig = await createRig();
    const { live, expired, stray } = await seedNotebook(rig);
    await putLocalVersion(rig.store, await versionRow('v1', [live]));
    await putLocalVersion(rig.store, await versionRow('v2', [live], 'nb-other'));

    const report = await rig.gc();
    expect(report.deletionBlocked).toBe(false);
    expect([...report.deletedHashes].sort()).toEqual([expired, stray].sort());
    expect(await rig.blobStore.has(live)).toBe(true);
    expect(await rig.blobStore.has(expired)).toBe(false);
  });

  it('cancels the run when a row is added between the scan and the delete', async () => {
    const rig = await createRig();
    const { expired } = await seedNotebook(rig);
    await putLocalVersion(rig.store, await versionRow('v1', []));
    const late = await versionRow('v-late', [expired]);
    let added = false;

    const report = await rig.gc({
      canCollect: async () => {
        if (!added) {
          added = true;
          await putLocalVersion(rig.store, late);
        }
        return true;
      },
    });
    expect(report.cancelledByConcurrentOps).toBe(true);
    expect(report.deletedHashes).toEqual([]);
    expect(await rig.blobStore.has(expired)).toBe(true);

    // The next run scans the new row and keeps the blob it references.
    const next = await rig.gc();
    expect(next.cancelledByConcurrentOps).toBe(false);
    expect(next.deletedHashes).not.toContain(expired);
    expect(await rig.blobStore.has(expired)).toBe(true);
  });

  it('does not cancel when a scanned row is deleted before the delete step', async () => {
    const rig = await createRig();
    const { expired } = await seedNotebook(rig);
    await putLocalVersion(rig.store, await versionRow('v1', []));
    const report = await rig.gc({
      canCollect: async () => {
        await deleteLocalVersions(rig.store, [[NB, 'v1']]);
        return true;
      },
    });
    expect(report.cancelledByConcurrentOps).toBe(false);
    expect(report.deletedHashes).toContain(expired);
  });

  it.each([
    ['a row that fails validation', ['nb-1', 'v-bad'] as [string, string], { snap: true }],
    ['a valid row under another key', ['nb-1', 'v-moved'] as [string, string], null],
  ])('blocks deletion for %s', async (_, key, raw) => {
    const rig = await createRig();
    const { expired } = await seedNotebook(rig);
    await putLocalVersion(rig.store, await versionRow('v1', []));
    await putRawVersion(rig.store, key, raw ?? (await versionRow('v-elsewhere', [])));

    const report = await rig.gc();
    expect(report.deletionBlocked).toBe(true);
    expect(report.deletedHashes).toEqual([]);
    expect(await rig.blobStore.has(expired)).toBe(true);
  });

  it('scans 500 rows in one pass and keeps exactly the blobs they reference', async () => {
    const rig = await createRig();
    const { live, expired, stray } = await seedNotebook(rig);
    const referenced = Array.from({ length: 50 }, (_, i) => i.toString(16).padStart(64, 'c'));
    for (let i = 0; i < 500; i++) {
      const notebookId = `nb-${String(i % 25)}`;
      await putLocalVersion(
        rig.store,
        await versionRow(`v-${String(i)}`, [referenced[i % 50] ?? live], notebookId),
      );
    }
    await putLocalVersion(rig.store, await versionRow('v-keep', [stray]));

    const report = await rig.gc();
    expect(report.deletionBlocked).toBe(false);
    expect(report.cancelledByConcurrentOps).toBe(false);
    expect(report.deletedHashes).toEqual([expired]);
    expect(await rig.blobStore.has(stray)).toBe(true);
    expect(await rig.blobStore.has(live)).toBe(true);
  }, 60_000);

  it('ignores the rows of a validly purged notebook: their blobs go and their malformed rows block nothing (fix round 1)', async () => {
    const rig = await createRig();
    const { live, expired, stray } = await seedNotebook(rig);
    const libDoc = await rig.docStore.open('lib');
    const lib = libraryOf(libDoc, rig.model);
    lib.notebooks.create({ id: 'nb-gone', title: 'Purged' });
    lib.notebooks.trash('nb-gone');
    lib.notebooks.markPurged('nb-gone');
    rig.docStore.release('lib');
    await rig.docStore.flush();
    // Rows a purge left behind (from before the fix, or a failed row delete) until the boot prune runs.
    await putLocalVersion(rig.store, await versionRow('v1', [live]));
    await putLocalVersion(rig.store, await versionRow('v-gone', [stray], 'nb-gone'));
    await putRawVersion(rig.store, ['nb-gone', 'v-bad'], { snap: true });

    const report = await rig.gc();
    expect(report.deletionBlocked).toBe(false);
    expect(report.cancelledByConcurrentOps).toBe(false);
    expect([...report.deletedHashes].sort()).toEqual([expired, stray].sort());
    expect(await rig.blobStore.has(live)).toBe(true);
    expect(await rig.blobStore.has(stray)).toBe(false);
  });

  it("keeps every row's blobs when `lib` is missing: no notebook counts as purged", async () => {
    const rig = await createRig();
    const kept = await rig.blobStore.put(pngBlob('kept'), MIME);
    const other = await rig.blobStore.put(pngBlob('other'), MIME);
    rig.clock.advance(BLOB_UNREF_RETENTION_MS + BLOB_TOUCHED_GRACE_MS + 60_000);
    await putLocalVersion(rig.store, await versionRow('v1', [kept], 'nb-x'));

    const report = await rig.gc();
    expect(report.deletionBlocked).toBe(false);
    expect(report.deletedHashes).toEqual([other]);
    expect(await rig.blobStore.has(kept)).toBe(true);
  });
});
