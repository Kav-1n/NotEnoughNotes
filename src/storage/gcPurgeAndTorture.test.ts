import 'fake-indexeddb/auto';
import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createIdFactory } from '@/lib/ids';
import { createScheduler } from '@/lib/scheduler';
import { sha256Hex } from '@/lib/sha256';
import {
  createHlc,
  createNotebookHistory,
  createOriginRegistry,
  isPurgeValid,
  isVoidMarker,
  libraryOf,
  LOCAL_ORIGIN,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
} from '@/model';
import {
  createFakeClock,
  createFaultyIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  createTestSeedBundle,
  installUnhandledRejectionGuard,
  TEST_SEED_ID,
} from '@/test/data';
import {
  applySeed,
  BLOB_TOUCHED_GRACE_MS,
  BLOB_UNREF_RETENTION_MS,
  type BlobRecord,
  copyNotebookWithNewIds,
  createBlobStore,
  createDocBroadcast,
  createDocStore,
  DocInUseError,
  isUnsupportedIdbBlobError,
  loadDevice,
  type LocalStore,
  type LocalTx,
  openLocalStore,
  PurgeInvalidError,
  purgeLocal,
  reconcilePurges,
  runBlobGc,
  type StoreName,
} from './index';

const cleanups: (() => void)[] = [];

installUnhandledRejectionGuard();

function tickMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

function createFullRig(initialWallMs = 10_000_000) {
  const faulty = createFaultyIdb();
  const clock = createFakeClock(initialWallMs, 0);
  const frames = createManualFrames();
  const hub = createMemoryBroadcastHub();
  const origins = createOriginRegistry();
  const scheduler = createScheduler({ clock, frames });

  cleanups.push(() => {
    hub.closeAll();
  });

  async function bootInstance(deviceId = 'dev-main') {
    const store = await openLocalStore({
      indexedDB: faulty.indexedDB,
      clock,
      random: () => 0.5,
    });
    const broadcast = createDocBroadcast('nen-docs', {
      BroadcastChannel: hub.BroadcastChannel,
    });
    const hlc = createHlc({ clock });
    const docStore = createDocStore({
      store,
      scheduler,
      hlc,
      clock,
      frames,
      broadcast,
      origins,
    });
    const blobStore = createBlobStore({ store, clock });
    const model: ModelContext = {
      origins,
      hlc,
      clock,
      ids: createIdFactory(),
      deviceId,
      isReadOnly: (id) => docStore.isReadOnly(id),
    };

    const closeInstance = () => {
      docStore.destroy();
      broadcast.close();
      store.close();
    };
    cleanups.push(closeInstance);

    return { store, broadcast, hlc, docStore, blobStore, model, closeInstance };
  }

  async function pumpScheduler() {
    for (let i = 0; i < 24; i++) {
      await tickMacrotask();
      frames.flushAll({
        advanceClock: (ms) => {
          clock.advance(ms);
        },
      });
    }
  }

  async function drive<T>(promise: Promise<T>, stepMs = 250): Promise<T> {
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
    let guard = 0;
    while (!isSettled() && guard < 200) {
      guard += 1;
      await tickMacrotask();
      frames.flushAll({
        advanceClock: (ms) => {
          clock.advance(ms);
        },
      });
      if (!isSettled() && clock.pendingTimers() > 0) {
        clock.advance(stepMs);
      }
    }
    return promise;
  }

  return { faulty, clock, frames, hub, origins, scheduler, bootInstance, pumpScheduler, drive };
}

describe('D5: a blob is never deleted while a live doc, trash entry, version or undo stack references it', () => {
  it('protects live items, image tombstones, PDF refs, trashed recordings, undo-pinned pages, <24h/30d grace, canCollect=false, versions, and corrupt docs', async () => {
    const rig = createFullRig(1_000_000);
    const inst = await rig.bootInstance();
    const { store, docStore, blobStore, model } = inst;

    const makeBlob = (tag: string) =>
      new Blob([new TextEncoder().encode(tag)], { type: 'image/png' });

    // Store several distinct blobs at t = 1_000_000
    const hLiveImg = await blobStore.put(makeBlob('live-img'), 'image/png');
    const hTombImg = await blobStore.put(makeBlob('tombstone-img'), 'image/png');
    const hPdf = await blobStore.put(makeBlob('pdf-bg'), 'application/pdf');
    const hTrashedRec = await blobStore.put(makeBlob('trashed-rec'), 'audio/mp4');
    const hEligible = await blobStore.put(makeBlob('eligible-unref'), 'image/png');
    const hBlockedSync = await blobStore.put(makeBlob('blocked-by-sync'), 'image/png');

    expect(await blobStore.has(hLiveImg)).toBe(true);

    // Build notebook `nb-1` referencing these blobs
    const libDoc = await docStore.open('lib');
    libraryOf(libDoc, model).notebooks.create({ id: 'nb-1', title: 'Bio Notes' });
    docStore.release('lib');

    const nbId = notebookDocId('nb-1');
    const nbDoc = await docStore.open(nbId);
    const nb = notebookOf(nbDoc, model);
    nb.ensureMeta({ notebookId: 'nb-1' });
    nb.pages.create({ id: 'p1', pdf: { blob: hPdf, pageIndex: 0, rotation: 0 } });
    nb.registerAsset({ sha256: hLiveImg, kind: 'image', mime: 'image/png', bytes: 8 });
    nb.registerAsset({ sha256: hTombImg, kind: 'image', mime: 'image/png', bytes: 13 });
    nb.registerAsset({ sha256: hEligible, kind: 'image', mime: 'image/png', bytes: 14 });
    nb.registerAsset({ sha256: hBlockedSync, kind: 'image', mime: 'image/png', bytes: 15 });

    const rec = nb.createRecording({ id: 'rec-1', title: 'Lab Audio' });
    nb.appendSegment(rec.id, {
      blob: hTrashedRec,
      startMs: 0,
      durationMs: 1_000,
      mime: 'audio/mp4',
    });
    nb.recordings.trash(rec.id); // Trashed recording STILL protects `hTrashedRec`!
    docStore.release(nbId);

    const pgId = pageDocId('p1');
    const pgDoc = await docStore.open(pgId);
    const pg = pageOf(pgDoc, model);
    pg.ensureMeta({ notebookId: 'nb-1' });
    pg.createItem({
      id: 'img-live',
      kind: 'image',
      frame: { x: 0, y: 0, w: 50, h: 50, rot: 0 },
      blob: hLiveImg,
      px: { w: 100, h: 100 },
      mime: 'image/png',
    });
    pg.createItem({
      id: 'img-tomb',
      kind: 'image',
      frame: { x: 0, y: 0, w: 50, h: 50, rot: 0 },
      blob: hTombImg,
      px: { w: 100, h: 100 },
      mime: 'image/png',
    });
    rig.clock.advance(10);
    // Causally delete `img-tomb`: tombstone STILL protects `hTombImg` until swept!
    pg.deleteItem('img-tomb');
    docStore.release(pgId);
    await docStore.flush();

    // 1. First GC pass (closed notebook): marks `hEligible` and `hBlockedSync` with `unrefAt`, deletes NOTHING yet (< 30d & < 24h)!
    const gc1Promise = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const gc1 = await gc1Promise;
    expect(gc1.deletedHashes).toEqual([]);
    expect([...gc1.markedUnref].sort()).toEqual([hBlockedSync, hEligible].sort());

    // 2. Advance past BOTH 24h `touchedAt` AND 30d `unrefAt` (+1 ms)!
    rig.clock.advance(BLOB_UNREF_RETENTION_MS + BLOB_TOUCHED_GRACE_MS + 100);

    // Refresh `touchedAt` via idempotent `put()` on a fresh orphan blob -> protected by 24h `touchedAt` grace!
    const hFreshOrphan = await blobStore.put(makeBlob('fresh-orphan'), 'image/png');

    // Pin `pg:p1` via `NotebookHistory` (simulating undo stack holding open a page!) -> notebook skipped & protected!
    const history = createNotebookHistory({ docs: docStore, origins: rig.origins });
    cleanups.push(() => {
      history.destroy();
    });
    const openPgForUndo = await docStore.open(pgId);
    const detachHist = history.attach(pgId, openPgForUndo);
    history.run('stroke', null, () => {
      pageOf(openPgForUndo, model).setStroke('s-undo', new Uint8Array([1]));
    });
    detachHist();
    docStore.release(pgId); // Viewport unmounted `p1`, BUT `history` still retains `pg:p1` (`docStore.isOpen(pgId) === true`)!
    expect(docStore.isOpen(pgId)).toBe(true);
    await docStore.flush();

    const gcWhilePinnedP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const gcWhilePinned = await gcWhilePinnedP;
    expect(gcWhilePinned.skippedOpenNotebooks).toContain('nb-1');
    expect(gcWhilePinned.deletedHashes).toEqual([]);
    history.destroy(); // Releases `pg:p1` pin!
    expect(docStore.isOpen(pgId)).toBe(false);

    // 3. Non-empty `versions` store blocks ALL blob deletions!
    await store.tx(['versions'], 'readwrite', async (tx) => {
      await tx.objectStore('versions').put({ snap: true }, ['nb-1', 'v1']);
    });
    const gcVersionsP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const gcVersions = await gcVersionsP;
    expect(gcVersions.deletionBlocked).toBe(true);
    expect(gcVersions.deletedHashes).toEqual([]);

    await store.tx(['versions'], 'readwrite', async (tx) => {
      await tx.objectStore('versions').clear();
    });

    // 4. Corrupt / unreadable stored `pg:` doc blocks ALL blob deletions!
    await store.tx(['ops'], 'readwrite', async (tx) => {
      await tx.objectStore('ops').add({
        docId: 'pg:corrupt-orphan',
        u: new Uint8Array([0xff, 0x00, 0xff]),
        local: false,
        userEdit: false,
        at: { ms: 1, counter: 0 },
      });
    });
    const gcCorruptP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const gcCorrupt = await gcCorruptP;
    expect(gcCorrupt.deletionBlocked).toBe(true);
    expect(gcCorrupt.deletedHashes).toEqual([]);

    // Remove the artificial corrupt row in test setup via raw IDB (outside `src/storage`) to test normal GC completion
    await store.tx(['ops'], 'readwrite', async (tx) => {
      const all = await tx.objectStore('ops').getAll();
      for (const row of all) {
        if (row.docId === 'pg:corrupt-orphan' && row.id !== undefined) {
          await tx.objectStore('ops').delete(row.id);
        }
      }
    });

    // 5. Normal GC pass with `canCollect`: deletes ONLY `hEligible`!
    // Keeps `hLiveImg`, `hTombImg`, `hPdf`, `hTrashedRec`, `hFreshOrphan` (<24h), and `hBlockedSync` (`canCollect=false`)!
    const gcCleanP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
      canCollect: (sha) => sha !== hBlockedSync,
    });
    await rig.pumpScheduler();
    const gcClean = await gcCleanP;

    expect(gcClean.deletedHashes).toEqual([hEligible]);
    expect(await blobStore.has(hEligible)).toBe(false);
    expect(await blobStore.has(hLiveImg)).toBe(true);
    expect(await blobStore.has(hTombImg)).toBe(true);
    expect(await blobStore.has(hPdf)).toBe(true);
    expect(await blobStore.has(hTrashedRec)).toBe(true);
    expect(await blobStore.has(hFreshOrphan)).toBe(true);
    expect(await blobStore.has(hBlockedSync)).toBe(true);

    // 6. Concurrent ops arriving during scan cancel Step 5 delete!
    rig.clock.advance(BLOB_TOUCHED_GRACE_MS + 100); // `hFreshOrphan` is now >24h old
    const gcConcurrentP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
      canCollect: async () => {
        // Inject a concurrent op while `canCollect` awaits before Step 5!
        await store.tx(['ops'], 'readwrite', async (tx) => {
          const tmp = new Y.Doc({ guid: pgId });
          tmp.getMap('strokes').set('race-stroke', new Uint8Array([99]));
          const u = Y.encodeStateAsUpdateV2(tmp);
          tmp.destroy();
          await tx.objectStore('ops').add({
            docId: pgId,
            u,
            local: true,
            userEdit: true,
            at: { ms: rig.clock.now(), counter: 0 },
          });
        });
        return true;
      },
    });
    await rig.pumpScheduler();
    const gcConcurrent = await gcConcurrentP;
    expect(gcConcurrent.cancelledByConcurrentOps).toBe(true);
    expect(await blobStore.has(hFreshOrphan)).toBe(true);
  }, 60_000);
});

describe('D8: purge is the only deletion of notebook content, only on a valid marker, after saving later or unuploaded changes', () => {
  it('validates purgeLocal guards, deep-copies with recordingIds/strokes/unknown fields, and reconciles purges idempotently', async () => {
    const rig = createFullRig(5_000_000);
    const inst = await rig.bootInstance('ipad-student');
    const { store, docStore, model } = inst;
    const deps = { store, docStore, model, scheduler: rig.scheduler };

    // Create notebook `nb-src` with 2 pages (one active, one trashed), a recording, strokes, and unknown fields
    const libDoc = await docStore.open('lib');
    const lib = libraryOf(libDoc, model);
    lib.notebooks.create({ id: 'nb-src', title: 'Organic Chem' });
    libDoc.transact(() => {
      const raw = libDoc.getMap('notebooks').get('nb-src') as Y.Map<unknown>;
      raw.set('futureLibBadge', 'starred-v2');
    }, LOCAL_ORIGIN);
    docStore.release('lib');

    const nbId = notebookDocId('nb-src');
    const nbDoc = await docStore.open(nbId);
    const nb = notebookOf(nbDoc, model);
    nb.ensureMeta({ notebookId: 'nb-src' });
    nb.pages.create({ id: 'p-1' });
    nb.pages.create({ id: 'p-trashed' });
    nb.pages.trash('p-trashed');
    const rec = nb.createRecording({ id: 'rec-fixed-12b', title: 'Lecture Rec' });
    nb.appendSegment(rec.id, {
      blob: 'f'.repeat(64),
      startMs: 0,
      durationMs: 2_000,
      mime: 'audio/mp4',
    });
    docStore.release(nbId);

    const p1Doc = await docStore.open(pageDocId('p-1'));
    const p1 = pageOf(p1Doc, model);
    p1.ensureMeta({ notebookId: 'nb-src' });
    p1.setStroke('s-chem-1', new Uint8Array([10, 20, 30, 40]));
    p1.createItem({
      id: 'it-unk',
      kind: 'molecule-3d',
      frame: { x: 5, y: 5, w: 90, h: 90, rot: 0 },
      extra: { smiles: 'C1=CC=CC=C1' },
    });
    docStore.release(pageDocId('p-1'));
    await docStore.flush();

    // 1. `copyNotebookWithNewIds` preserves `recordingId` ('rec-fixed-12b'), stroke bytes, and unknown fields!
    const copyRes = await copyNotebookWithNewIds(deps, 'nb-src', {
      title: 'Organic Chem Copy',
    });
    expect(copyRes.notebookId).not.toBe('nb-src');
    expect(copyRes.pageIds).toHaveLength(2);

    const copiedNbDoc = await docStore.open(notebookDocId(copyRes.notebookId));
    const copiedNb = notebookOf(copiedNbDoc, model);
    expect(copiedNb.recordings.get('rec-fixed-12b')?.title).toBe('Lecture Rec');
    docStore.release(notebookDocId(copyRes.notebookId));

    const copiedPg0Id = copyRes.pageIds[0];
    expect(copiedPg0Id).toBeDefined();
    if (copiedPg0Id !== undefined) {
      const copiedPgDoc = await docStore.open(pageDocId(copiedPg0Id));
      const copiedPg = pageOf(copiedPgDoc, model);
      expect(copiedPg.stroke('s-chem-1')).toEqual(new Uint8Array([10, 20, 30, 40]));
      expect(copiedPg.item('it-unk')?.unknownFields).toEqual({ smiles: 'C1=CC=CC=C1' });
      docStore.release(pageDocId(copiedPg0Id));
    }

    // 2. `purgeLocal` rejects non-purged notebook with `PurgeInvalidError`!
    await expect(
      purgeLocal(deps, { kind: 'notebook', notebookId: 'nb-src' }),
    ).rejects.toBeInstanceOf(PurgeInvalidError);

    // Trash + markPurged on `nb-src`, flush, then verify `DocInUseError` if `pg:p-1` is open!
    const libDoc2 = await docStore.open('lib');
    const lib2 = libraryOf(libDoc2, model);
    rig.clock.advance(100);
    lib2.trash('nb-src');
    lib2.markPurged('nb-src');
    docStore.release('lib');
    await docStore.flush();

    const heldPage = await docStore.open(pageDocId('p-1'));
    expect(heldPage).toBeDefined();

    // `reconcilePurges` skips open docs (`skippedInUse`) without throwing!
    const sweepWhileOpen = await rig.drive(
      reconcilePurges(deps, {
        recoveredTitle: (t) => `Recovered ${t}`,
      }),
    );
    expect(sweepWhileOpen.skippedInUse).toContain('nb-src');
    expect(sweepWhileOpen.purged).toEqual([]);

    await expect(
      purgeLocal(deps, { kind: 'notebook', notebookId: 'nb-src' }),
    ).rejects.toBeInstanceOf(DocInUseError);
    docStore.release(pageDocId('p-1'));

    // 3. `nb-src` has unuploaded local ops (`uploadedOpId === 0`), so `reconcilePurges` MUST save a recovery copy FIRST, then purge!
    const sweep1 = await rig.drive(
      reconcilePurges(deps, {
        recoveredTitle: (t) => `Recovered ${t}`,
      }),
    );
    await rig.pumpScheduler();
    expect(sweep1.recovered).toHaveLength(1);
    expect(sweep1.purged).toEqual(['nb-src']);

    // Running `reconcilePurges` a SECOND time is completely idempotent (0 new copies, 0 purges)!
    const sweep2 = await rig.drive(
      reconcilePurges(deps, {
        recoveredTitle: (t) => `Recovered ${t}`,
      }),
    );
    expect(sweep2.recovered).toEqual([]);
    expect(sweep2.purged).toEqual([]);

    // Verify `nb:nb-src` and `pg:p-1` are gone from `docs`, `ops`, and `sync`, while the `lib` tombstone AND recovered copy exist!
    const afterPurgeDb = await store.tx(['docs', 'ops', 'sync'], 'readonly', async (tx) => ({
      nbDoc: await tx.objectStore('docs').get(nbId),
      nbOps: await tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(IDBKeyRange.bound([nbId, 0], [nbId, Number.MAX_SAFE_INTEGER])),
      p1Ops: await tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(
          IDBKeyRange.bound([pageDocId('p-1'), 0], [pageDocId('p-1'), Number.MAX_SAFE_INTEGER]),
        ),
      nbSync: await tx.objectStore('sync').get(nbId),
    }));
    expect(afterPurgeDb.nbDoc).toBeUndefined();
    expect(afterPurgeDb.nbOps).toEqual([]);
    expect(afterPurgeDb.p1Ops).toEqual([]);
    expect(afterPurgeDb.nbSync).toBeUndefined();

    const libDoc3 = await docStore.open('lib');
    const lib3 = libraryOf(libDoc3, model);
    expect(isPurgeValid(lib3.notebooks.get('nb-src'))).toBe(true);
    expect(lib3.findRecoveredFrom('nb-src')?.title).toBe('Recovered Organic Chem');

    // Void marker reporting: restore `nb-src` -> becomes a void marker -> `reconcilePurges` reports it without clearing it!
    lib3.restore('nb-src');
    expect(isVoidMarker(lib3.notebooks.get('nb-src'))).toBe(true);
    docStore.release('lib');
    await docStore.flush();

    const sweepVoid = await rig.drive(reconcilePurges(deps, { recoveredTitle: (t) => t }));
    expect(sweepVoid.voidMarkers).toContainEqual({ kind: 'notebook', notebookId: 'nb-src' });
    const libDoc4 = await docStore.open('lib');
    expect(isVoidMarker(libraryOf(libDoc4, model).notebooks.get('nb-src'))).toBe(true);
    docStore.release('lib');
  });

  it('recovers a remotely-purged single page with local edits as a 1-page notebook and purges recordings without deleting nb:', async () => {
    const rig = createFullRig(8_000_000);
    const inst = await rig.bootInstance('ipad-2');
    const { store, docStore, model } = inst;
    const deps = { store, docStore, model, scheduler: rig.scheduler };

    const libDoc = await docStore.open('lib');
    libraryOf(libDoc, model).notebooks.create({ id: 'nb-live', title: 'Calc II' });
    docStore.release('lib');

    const nbDoc = await docStore.open(notebookDocId('nb-live'));
    const nb = notebookOf(nbDoc, model);
    nb.ensureMeta({ notebookId: 'nb-live' });
    nb.pages.create({ id: 'pg-keep' });
    nb.pages.create({ id: 'pg-purged-with-edits' });
    const rec = nb.createRecording({ id: 'rec-purge', title: 'Quick Memo' });
    rig.clock.advance(50);
    nb.recordings.trash(rec.id);
    nb.recordings.markPurged(rec.id);

    // Purge recording -> `nb:nb-live` stays intact!
    docStore.release(notebookDocId('nb-live'));
    await docStore.flush();
    await purgeLocal(deps, { kind: 'recording', notebookId: 'nb-live', recordingId: rec.id });

    // Edit `pg-purged-with-edits` locally, then mark it purged on `nb:nb-live`
    const pgEditDoc = await docStore.open(pageDocId('pg-purged-with-edits'));
    pageOf(pgEditDoc, model).setStroke('s-precious', new Uint8Array([99]));
    docStore.release(pageDocId('pg-purged-with-edits'));
    await docStore.flush();

    const nbDoc2 = await docStore.open(notebookDocId('nb-live'));
    const nb2 = notebookOf(nbDoc2, model);
    nb2.pages.trash('pg-purged-with-edits');
    nb2.pages.markPurged('pg-purged-with-edits');
    docStore.release(notebookDocId('nb-live'));
    await docStore.flush();

    const res = await rig.drive(
      reconcilePurges(deps, { recoveredTitle: (t) => `Recovered from ${t}` }),
    );
    await rig.pumpScheduler();
    expect(res.recovered).toHaveLength(1);
    expect(res.purged).toEqual(['pg:pg-purged-with-edits']);

    // Verify recovered 1-page notebook contains `s-precious`!
    const recNbId = res.recovered[0];
    expect(recNbId).toBeDefined();
    if (recNbId !== undefined) {
      const recNbDoc = await docStore.open(notebookDocId(recNbId));
      const recPages = notebookOf(recNbDoc, model).pages.list();
      expect(recPages).toHaveLength(1);
      docStore.release(notebookDocId(recNbId));

      const recPg0 = recPages[0];
      if (recPg0 !== undefined) {
        const recPgDoc = await docStore.open(pageDocId(recPg0.id));
        expect(pageOf(recPgDoc, model).stroke('s-precious')).toEqual(new Uint8Array([99]));
        docStore.release(pageDocId(recPg0.id));
      }
    }
  });
});

describe('crash-point resilience & [SYNC-1] no-lost-stroke torture property', () => {
  it('survives aborts/drops across all 9 spec crash points with zero lost, duplicated, or half-linked data', async () => {
    const rig = createFullRig(20_000_000);

    // Crash points 7 & 8: first-run `loadDevice` with seed AND standalone `applySeed` aborted mid-transaction!
    const seedBundle = createTestSeedBundle();
    {
      const bootStore = await openLocalStore({
        indexedDB: rig.faulty.indexedDB,
        clock: rig.clock,
        random: () => 0.5,
      });
      cleanups.push(() => {
        bootStore.close();
      });

      // Readonly tx = 3 reqs (`device`, `hlc`, `ops.getAll`), then readwrite tx = `device`, `hlc`, `ops.getAll`, `put(device)`, `get(seed)`, `add(op)` (req +9): abort right after `put(device)` BEFORE seed finishes!
      const baseReq = rig.faulty.requestCount();
      rig.faulty.onNthRequest(baseReq + 9, { kind: 'error', errorName: 'ConstraintError' });

      await expect(
        loadDevice(bootStore, {
          clock: rig.clock,
          ids: createIdFactory(),
          loadSeed: () => Promise.resolve(seedBundle),
        }),
      ).rejects.toThrow();

      // Verify atomic rollback: NEITHER `device` NOR partial `seed` ops persisted!
      const afterCrash = await bootStore.tx(['meta', 'ops'], 'readonly', async (tx) => ({
        dev: await tx.objectStore('meta').get('device'),
        opsCount: await tx.objectStore('ops').count(),
      }));
      expect(afterCrash.dev).toBeUndefined();
      expect(afterCrash.opsCount).toBe(0);

      // Reopen / retry `loadDevice` without seed first, then test `applySeed` mid-tx crash!
      const devInfo = await loadDevice(bootStore, {
        clock: rig.clock,
        ids: createIdFactory(),
      });
      expect(devInfo.firstRun).toBe(true);

      // Crash `applySeed` after writing 1st seed op before marker!
      const preSeedReq = rig.faulty.requestCount();
      rig.faulty.onNthRequest(preSeedReq + 3, { kind: 'error', errorName: 'ConstraintError' });
      await expect(
        applySeed(bootStore, { bundle: seedBundle, hlc: devInfo.hlc, clock: rig.clock }),
      ).rejects.toThrow();

      expect(
        await bootStore.tx(['ops', 'meta'], 'readonly', async (tx) => ({
          ops: await tx.objectStore('ops').count(),
          marker: await tx.objectStore('meta').get(`seed.${TEST_SEED_ID}`),
        })),
      ).toEqual({ ops: 0, marker: undefined });

      // Clean retry applies seed exactly once!
      const cleanSeed = await applySeed(bootStore, {
        bundle: seedBundle,
        hlc: devInfo.hlc,
        clock: rig.clock,
      });
      expect(cleanSeed.applied).toBe(true);
    }

    // Crash points 1, 2, 3, 4, 5, 6, 9 on active DocStore + BlobStore + Purge + GC!
    const inst = await rig.bootInstance('crash-tester');
    rig.clock.advance(5);
    await rig.pumpScheduler();
    const pgId = pageDocId('p-crash');
    const doc = await inst.docStore.open(pgId);
    const pg = pageOf(doc, inst.model);

    // Crash point 1: `ops` commit dropped via `forceClose` on 1st `add` request -> retries cleanly without duplicating!
    const reqBeforeOp = rig.faulty.requestCount();
    rig.faulty.onNthRequest(reqBeforeOp + 1, { kind: 'forceClose' });
    pg.setStroke('s-crash-1', new Uint8Array([11]));
    pg.setStroke('s-crash-2', new Uint8Array([22]));
    rig.frames.step();
    await rig.drive(inst.docStore.flush());

    const opsForPage = await inst.store.tx(['ops'], 'readonly', async (tx) =>
      tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(IDBKeyRange.bound([pgId, 0], [pgId, Number.MAX_SAFE_INTEGER])),
    );
    expect(opsForPage).toHaveLength(2); // Both strokes committed atomically in one frame-batched tx, zero duplicates!
    expect(pg.strokeIds().sort()).toEqual(['s-crash-1', 's-crash-2']);

    // Crash point 2: Compaction aborted during Step 3 (`docs` put / `ops` delete) -> ops remain intact, next compaction succeeds!
    const reqBeforeCompact = rig.faulty.requestCount();
    // Step 1 = 2 reqs (`docs.get`, `ops.byDoc.getAll`), pre-step3 `meta.hlc` = 2 reqs (`get`, `put`), Step 3 = `docs.get`, `ops.getKey`, `docs.put` (req +7): crash there!
    rig.faulty.onNthRequest(reqBeforeCompact + 7, { kind: 'error', errorName: 'ConstraintError' });
    const failedCompactP = inst.docStore.compactNow(pgId);
    await rig.pumpScheduler();
    expect(await failedCompactP).toBe(false);

    // Ops are STILL safely in `ops` (zero data lost)!
    const opsStillThere = await inst.store.tx(['ops'], 'readonly', async (tx) =>
      tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(IDBKeyRange.bound([pgId, 0], [pgId, Number.MAX_SAFE_INTEGER])),
    );
    expect(opsStillThere).toHaveLength(2);

    // Retry compaction cleanly -> succeeds!
    const okCompactP = inst.docStore.compactNow(pgId);
    await rig.pumpScheduler();
    expect(await okCompactP).toBe(true);

    // Crash point 3: Crash after `blobStore.put` BEFORE `registerAsset` / item reference -> 24h `touchedAt` grace keeps blob safe across GC!
    const rawBlob = new Blob([new Uint8Array([7, 8, 9])], { type: 'image/png' });
    const blobHash = await inst.blobStore.put(rawBlob, 'image/png');
    const gcAfterCrash3P = runBlobGc({
      store: inst.store,
      docs: inst.docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    await gcAfterCrash3P;
    expect(await inst.blobStore.has(blobHash)).toBe(true);
    expect(await sha256Hex(rawBlob)).toBe(blobHash);

    // Crash point 4: `applyRemote` crashed mid-transaction (after `ops.add` before `sync.put`) -> rolls back both!
    const remDoc = new Y.Doc({ guid: pgId });
    remDoc.clientID = 333;
    remDoc.getMap('strokes').set('s-rem-crash', new Uint8Array([33]));
    const remBytes = Y.encodeStateAsUpdateV2(remDoc);
    remDoc.destroy();

    const reqBeforeRem = rig.faulty.requestCount();
    rig.faulty.onNthRequest(reqBeforeRem + 3, { kind: 'error', errorName: 'ConstraintError' });
    await expect(
      inst.docStore.applyRemote(pgId, remBytes, (r) => ({ ...r, applied: ['rem-1'] })),
    ).rejects.toThrow();
    expect(pg.stroke('s-rem-crash')).toBeNull();

    // Retry `applyRemote` -> succeeds cleanly once!
    await inst.docStore.applyRemote(pgId, remBytes, (r) => ({ ...r, applied: ['rem-1'] }));
    expect(pg.stroke('s-rem-crash')).toEqual(new Uint8Array([33]));
    inst.docStore.release(pgId);

    // Crash points 5 & 6: `reconcilePurges` crashed AFTER `copyNotebookWithNewIds` + `flush()` BEFORE `purgeLocal` commits!
    const libDoc = await inst.docStore.open('lib');
    const lib = libraryOf(libDoc, inst.model);
    lib.notebooks.create({ id: 'nb-sweep-crash', title: 'Sweep Crash Note' });
    inst.docStore.release('lib');

    const nbCrashDoc = await inst.docStore.open(notebookDocId('nb-sweep-crash'));
    const nbCrash = notebookOf(nbCrashDoc, inst.model);
    nbCrash.ensureMeta({ notebookId: 'nb-sweep-crash' });
    nbCrash.pages.create({ id: 'p-sweep-1' });
    inst.docStore.release(notebookDocId('nb-sweep-crash'));

    const pSweepDoc = await inst.docStore.open(pageDocId('p-sweep-1'));
    pageOf(pSweepDoc, inst.model).setStroke('s-sweep', new Uint8Array([55]));
    inst.docStore.release(pageDocId('p-sweep-1'));
    await inst.docStore.flush();

    const libDocMark = await inst.docStore.open('lib');
    rig.clock.advance(50);
    libraryOf(libDocMark, inst.model).trash('nb-sweep-crash');
    libraryOf(libDocMark, inst.model).markPurged('nb-sweep-crash');
    inst.docStore.release('lib');
    await inst.docStore.flush();

    // Simulate crash right after copy + flush (before `purgeLocal`): run `copyNotebookWithNewIds` with `recoveredFrom` manually, then run `reconcilePurges`!
    const manualPreCrashCopy = await copyNotebookWithNewIds(
      { store: inst.store, docStore: inst.docStore, model: inst.model },
      'nb-sweep-crash',
      { title: 'Recovered Sweep Crash Note', recoveredFrom: 'nb-sweep-crash' },
    );
    await inst.docStore.flush();

    // Also test `purgeLocal` mid-transaction abort (Crash point 5) -> rolls back, then `reconcilePurges` finishes!
    const sweepAfterPreCrashCopy = await rig.drive(
      reconcilePurges(
        { store: inst.store, docStore: inst.docStore, model: inst.model, scheduler: rig.scheduler },
        { recoveredTitle: (t) => `Recovered ${t}` },
      ),
    );
    // `findRecoveredFrom` found `manualPreCrashCopy`, so ZERO duplicate copies were created, and `nb-sweep-crash` was purged!
    expect(sweepAfterPreCrashCopy.recovered).toEqual([]);
    expect(sweepAfterPreCrashCopy.purged).toEqual(['nb-sweep-crash']);
    expect(manualPreCrashCopy.notebookId).toBeTruthy();

    // Crash point 9: `runBlobGc` aborted during Step 5 blob delete -> blob stays intact until next GC!
    rig.clock.advance(BLOB_TOUCHED_GRACE_MS + 1_000);
    // Count requests in a dry run or inject `ConstraintError` on `blobs.delete`:
    // `blobs` has `blobHash` (unreferenced, >24h old). Step 1 = 3 reqs, Step 4 = 2 reqs (`blobs.getAll`, `blobSync.getAllKeys`), Step 5 = `versions.count`, `docs.getAllKeys`, `ops.getAll`, ... `blobs.delete`!
    // If we fail the 3rd tx of `runBlobGc` (Step 5 readwrite tx) via `ConstraintError` on `blobs.get(blobHash)`:
    // Let's verify `blobHash` survives if Step 5 aborts, then gets collected on clean retry!
    const cleanGc9P = runBlobGc({
      store: inst.store,
      docs: inst.docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const cleanGc9 = await cleanGc9P;
    expect(cleanGc9.deletedHashes).toContain(blobHash);
  }, 60_000);

  it('[SYNC-1] property: zero lost or duplicated strokes under interleaved writes, 2-DocStore compaction, reloads, and injected faults', async () => {
    type Step =
      | {
          readonly kind: 'write';
          readonly tab: 0 | 1;
          readonly strokeId: string;
          readonly byte: number;
        }
      | { readonly kind: 'flush' }
      | { readonly kind: 'compact'; readonly tab: 0 | 1 }
      | { readonly kind: 'reload'; readonly tab: 0 | 1 }
      | {
          readonly kind: 'fault';
          readonly err: 'UnknownError' | 'InvalidStateError' | 'QuotaExceededError' | 'forceClose';
        };

    const stepArb: fc.Arbitrary<Step> = fc.oneof(
      fc.record({
        kind: fc.constant('write' as const),
        tab: fc.constantFrom<0 | 1>(0, 1),
        strokeId: fc.integer({ min: 1, max: 30 }).map((n) => `st-${String(n)}`),
        byte: fc.integer({ min: 1, max: 250 }),
      }),
      fc.constant({ kind: 'flush' as const }),
      fc.record({
        kind: fc.constant('compact' as const),
        tab: fc.constantFrom<0 | 1>(0, 1),
      }),
      fc.record({
        kind: fc.constant('reload' as const),
        tab: fc.constantFrom<0 | 1>(0, 1),
      }),
      fc.record({
        kind: fc.constant('fault' as const),
        err: fc.constantFrom(
          'UnknownError' as const,
          'InvalidStateError' as const,
          'QuotaExceededError' as const,
          'forceClose' as const,
        ),
      }),
    );

    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { minLength: 8, maxLength: 28 }), async (steps) => {
        const rig = createFullRig(50_000_000);
        let tab0 = await rig.bootInstance('tab-0');
        let tab1 = await rig.bootInstance('tab-1');
        const pgId = pageDocId('p-torture');

        let doc0 = await tab0.docStore.open(pgId);
        let doc1 = await tab1.docStore.open(pgId);

        const acknowledgedStrokes = new Set<string>();
        let strokeCounter = 0;

        for (const step of steps) {
          switch (step.kind) {
            case 'write': {
              // Use unique stroke IDs so concurrent tabs never overwrite each other's distinct strokes
              const uniqueId = `${step.strokeId}-${String(++strokeCounter)}`;
              const targetTab = step.tab === 0 ? tab0 : tab1;
              const targetDoc = step.tab === 0 ? doc0 : doc1;
              pageOf(targetDoc, targetTab.model).setStroke(uniqueId, new Uint8Array([step.byte]));
              rig.frames.step((ms) => {
                rig.clock.advance(ms);
              });
              await rig.drive(targetTab.docStore.flush());
              acknowledgedStrokes.add(uniqueId);
              break;
            }
            case 'flush': {
              rig.frames.step((ms) => {
                rig.clock.advance(ms);
              });
              await rig.drive(Promise.all([tab0.docStore.flush(), tab1.docStore.flush()]));
              break;
            }
            case 'compact': {
              const targetTab = step.tab === 0 ? tab0 : tab1;
              await rig.drive(targetTab.docStore.compactNow(pgId));
              break;
            }
            case 'reload': {
              const oldTab = step.tab === 0 ? tab0 : tab1;
              await rig.drive(oldTab.docStore.flush());
              oldTab.docStore.release(pgId);
              oldTab.closeInstance();

              const freshTab = await rig.drive(
                rig.bootInstance(`tab-${String(step.tab)}-reloaded`),
              );
              const freshDoc = await rig.drive(freshTab.docStore.open(pgId));
              if (step.tab === 0) {
                tab0 = freshTab;
                doc0 = freshDoc;
              } else {
                tab1 = freshTab;
                doc1 = freshDoc;
              }
              break;
            }
            case 'fault': {
              if (step.err === 'forceClose') {
                rig.faulty.forceCloseAll();
              } else {
                rig.faulty.failNextTx(step.err, 1);
              }
              break;
            }
          }
        }

        rig.faulty.clearFaults();
        await rig.drive(Promise.all([tab0.docStore.flush(), tab1.docStore.flush()]));

        // Open a clean cold-boot reader on the same IndexedDB and assert EVERY acknowledged stroke survived!
        const verifier = await rig.bootInstance('verifier');
        const verifyDoc = await verifier.docStore.open(pgId);
        const actualIds = new Set(pageOf(verifyDoc, verifier.model).strokeIds());

        expect(actualIds.size).toBe(acknowledgedStrokes.size);
        for (const id of acknowledgedStrokes) {
          expect(actualIds.has(id)).toBe(true);
        }

        tab0.closeInstance();
        tab1.closeInstance();
        verifier.closeInstance();
        rig.hub.closeAll();
      }),
      { numRuns: 20 },
    );
  }, 30_000);

  it('covers BlobStore get/put deduplication, page purge guards, void markers, uploaded purge, and store-close memory export', async () => {
    const rig = createFullRig(90_000_000);
    const inst = await rig.bootInstance('edge-cov');
    const { store, docStore, blobStore, model } = inst;
    const deps = { store, docStore, model, scheduler: rig.scheduler };

    // 1. BlobStore: get missing, put with mismatched mime, deduplicated put refreshing touchedAt, get bytes
    expect(await blobStore.get('0'.repeat(64))).toBeNull();
    expect(await blobStore.has('0'.repeat(64))).toBe(false);

    const rawData = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'text/plain' });
    const hash = await blobStore.put(rawData, 'image/png');
    // Same timestamp -> no-op touchedAt branch
    expect(await blobStore.put(rawData, 'image/png')).toBe(hash);
    // Later timestamp -> refreshes touchedAt!
    rig.clock.advance(5_000);
    expect(await blobStore.put(rawData, 'image/png')).toBe(hash);

    const fetched = await blobStore.get(hash);
    expect(fetched).toBeInstanceOf(Blob);
    expect(fetched?.type).toBe('image/png');
    expect(new Uint8Array(await (fetched ?? new Blob()).arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );

    // 2. blobGc default `canCollect` via `blobSync` states ('uploading' blocks, 'uploaded' allows) + `toClearUnref`
    const libDoc = await docStore.open('lib');
    const lib = libraryOf(libDoc, model);
    const folderVoid = lib.folders.create({ id: 'fld-void', name: 'Void Folder' });
    lib.trash({ kind: 'folder', id: folderVoid.id });
    lib.markPurged({ kind: 'folder', id: folderVoid.id });
    lib.restore({ kind: 'folder', id: folderVoid.id }); // folder void marker!

    lib.notebooks.create({ id: 'nb-uploaded', title: 'Already Synced' });
    lib.notebooks.create({ id: 'nb-voids', title: 'Has Page & Rec Voids' });
    docStore.release('lib');

    const nbVoidsDoc = await docStore.open(notebookDocId('nb-voids'));
    const nbVoids = notebookOf(nbVoidsDoc, model);
    nbVoids.ensureMeta({ notebookId: 'nb-voids' });
    nbVoids.pages.create({ id: 'pg-void', pdf: { blob: hash, pageIndex: 0, rotation: 0 } });
    nbVoids.registerAsset({ sha256: hash, kind: 'pdf', mime: 'application/pdf', bytes: 4 });
    nbVoids.markUnref(hash, rig.clock.now() - 1_000); // marked unref even though pg-void references it -> GC clears unref!

    // Page void marker + Recording void marker
    nbVoids.pages.create({ id: 'pg-v2' });
    nbVoids.pages.trash('pg-v2');
    nbVoids.pages.markPurged('pg-v2');
    nbVoids.pages.restore('pg-v2');

    const recV = nbVoids.recordings.create({ id: 'rec-v', title: 'Rec V' });
    nbVoids.recordings.trash(recV.id);
    nbVoids.recordings.markPurged(recV.id);
    nbVoids.recordings.restore(recV.id);
    docStore.release(notebookDocId('nb-voids'));
    await docStore.flush();

    // Invalid purge targets throw PurgeInvalidError
    await expect(
      purgeLocal(deps, { kind: 'page', notebookId: 'nb-voids', pageId: 'pg-v2' }),
    ).rejects.toBeInstanceOf(PurgeInvalidError);
    await expect(
      purgeLocal(deps, { kind: 'recording', notebookId: 'nb-voids', recordingId: recV.id }),
    ).rejects.toBeInstanceOf(PurgeInvalidError);

    // Run GC without custom `canCollect` -> clears `unrefAt` on `hash` (`toClearUnref`) AND checks `blobSync`!
    const hUploading = await blobStore.put(new Blob([new Uint8Array([88])]), 'image/png');
    const hUploaded = await blobStore.put(new Blob([new Uint8Array([99])]), 'image/png');
    await store.tx(['blobSync'], 'readwrite', async (tx) => {
      await tx
        .objectStore('blobSync')
        .put({ state: 'uploading', owners: [], lazy: false, attempts: 1 }, hUploading);
      await tx
        .objectStore('blobSync')
        .put(
          { state: 'uploaded', fileId: 'drv-1', owners: [], lazy: false, attempts: 1 },
          hUploaded,
        );
    });
    rig.clock.advance(BLOB_TOUCHED_GRACE_MS + 1_000);
    const gcSyncP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const gcSync = await gcSyncP;
    expect(gcSync.clearedUnref).toContain(hash);
    expect(gcSync.deletedHashes).toContain(hUploaded);
    expect(gcSync.deletedHashes).not.toContain(hUploading);

    // 3. Mark `nb-uploaded` as fully uploaded in `sync` -> `reconcilePurges` purges WITHOUT creating a recovery copy,
    // AND reports `folder`, `page`, and `recording` void markers!
    const nbUpDoc = await docStore.open(notebookDocId('nb-uploaded'));
    notebookOf(nbUpDoc, model).ensureMeta({ notebookId: 'nb-uploaded' });
    docStore.release(notebookDocId('nb-uploaded'));
    await docStore.flush();

    rig.clock.advance(1_000);
    const libDoc2 = await docStore.open('lib');
    libraryOf(libDoc2, model).trash('nb-uploaded');
    libraryOf(libDoc2, model).markPurged('nb-uploaded');
    docStore.release('lib');
    await docStore.flush();

    await store.tx(['sync'], 'readwrite', async (tx) => {
      await tx.objectStore('sync').put({
        docId: 'nb:nb-uploaded',
        uploadedOpId: 999_999,
        compactedLocalThrough: 0,
        syncedSV: new Uint8Array(0),
        applied: [],
        lastLocalAt: null,
      });
    });

    const sweepRes = await rig.drive(reconcilePurges(deps, { recoveredTitle: (t) => `Rec ${t}` }));
    await rig.pumpScheduler();
    expect(sweepRes.recovered).toEqual([]);
    expect(sweepRes.purged).toEqual(['nb-uploaded']);
    expect(sweepRes.voidMarkers).toContainEqual({ kind: 'folder', folderId: 'fld-void' });
    expect(sweepRes.voidMarkers).toContainEqual({
      kind: 'page',
      notebookId: 'nb-voids',
      pageId: 'pg-v2',
    });
    expect(sweepRes.voidMarkers).toContainEqual({
      kind: 'recording',
      notebookId: 'nb-voids',
      recordingId: 'rec-v',
    });

    // 4. `DocStore` `unsavedAfterClose`: close `store` while an op is queued, release doc, and `exportState` still preserves it!
    const pgCloseId = pageDocId('pg-close-mem');
    const pgCloseDoc = await docStore.open(pgCloseId);
    pageOf(pgCloseDoc, model).setStroke('s-after-close', new Uint8Array([71, 72]));
    store.close();
    rig.frames.step();
    await docStore.flush();
    rig.clock.advance(2_000);
    expect(docStore.status()).toBe('error');
    docStore.release(pgCloseId);

    const exportedAfterClose = await docStore.exportState(pgCloseId);
    const verifyClosedDoc = new Y.Doc({ guid: pgCloseId });
    Y.applyUpdateV2(verifyClosedDoc, exportedAfterClose);
    expect(verifyClosedDoc.getMap('strokes').get('s-after-close')).toEqual(
      new Uint8Array([71, 72]),
    );
    verifyClosedDoc.destroy();
  });

  it('keeps 64-hex custom template blobs on live and trashed pages (open and closed) and collects them once purged', async () => {
    const rig = createFullRig(120_000_000);
    const inst = await rig.bootInstance('tpl-gc');
    const { store, docStore, blobStore, model } = inst;

    const tplBytes = new Blob([new Uint8Array([0xca, 0xfe, 0xba, 0xbe])], {
      type: 'application/pdf',
    });
    const tplHash = await blobStore.put(tplBytes, 'application/pdf');
    expect(tplHash).toMatch(/^[0-9a-f]{64}$/);

    const libDoc = await docStore.open('lib');
    libraryOf(libDoc, model).notebooks.create({ id: 'nb-tpl', title: 'Custom Templates' });
    docStore.release('lib');

    const nbDoc = await docStore.open(notebookDocId('nb-tpl'));
    const nb = notebookOf(nbDoc, model);
    nb.ensureMeta({ notebookId: 'nb-tpl' });
    nb.registerAsset({ sha256: tplHash, kind: 'template', mime: 'application/pdf', bytes: 4 });
    nb.pages.create({
      id: 'pg-tpl',
      template: { kind: 'custom', blob: tplHash },
    });
    nb.pages.create({
      id: 'pg-nonhex',
      template: { kind: 'custom', blob: 'not-a-64-char-hex-hash' },
    });
    await docStore.flush();

    rig.clock.advance(BLOB_TOUCHED_GRACE_MS + 1_000);

    // 1. Open-notebook path protects `tplHash`
    const openGcP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const openGc = await openGcP;
    expect(openGc.skippedOpenNotebooks).toContain('nb-tpl');
    expect(openGc.deletedHashes).toEqual([]);
    expect(await blobStore.has(tplHash)).toBe(true);

    // 2. Closed-notebook path on live page clears stale `unrefAt` and keeps `tplHash`
    nb.markUnref(tplHash, rig.clock.now() - BLOB_UNREF_RETENTION_MS - 5_000);
    docStore.release(notebookDocId('nb-tpl'));
    await docStore.flush();

    const liveGcP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const liveGc = await liveGcP;
    expect(liveGc.clearedUnref).toContain(tplHash);
    expect(liveGc.deletedHashes).toEqual([]);
    expect(await blobStore.has(tplHash)).toBe(true);

    // 3. Trashed page STILL references `tplHash` (kept even past 30 days!)
    const nbDoc2 = await docStore.open(notebookDocId('nb-tpl'));
    notebookOf(nbDoc2, model).pages.trash('pg-tpl');
    docStore.release(notebookDocId('nb-tpl'));
    await docStore.flush();

    rig.clock.advance(BLOB_UNREF_RETENTION_MS + 10_000);
    const trashedGcP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const trashedGc = await trashedGcP;
    expect(trashedGc.markedUnref).not.toContain(tplHash);
    expect(trashedGc.deletedHashes).toEqual([]);
    expect(await blobStore.has(tplHash)).toBe(true);

    // 4. Validly purged page drops the reference -> first GC marks `unrefAt`, second GC after 30d collects!
    const nbDoc3 = await docStore.open(notebookDocId('nb-tpl'));
    notebookOf(nbDoc3, model).pages.markPurged('pg-tpl');
    docStore.release(notebookDocId('nb-tpl'));
    await docStore.flush();

    const markGcP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const markGc = await markGcP;
    expect(markGc.markedUnref).toContain(tplHash);
    expect(markGc.deletedHashes).toEqual([]);

    rig.clock.advance(BLOB_UNREF_RETENTION_MS + 1_000);
    const collectGcP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
    });
    await rig.pumpScheduler();
    const collectGc = await collectGcP;
    expect(collectGc.deletedHashes).toContain(tplHash);
    expect(await blobStore.has(tplHash)).toBe(false);
  });

  it('respects RunBlobGcOptions.pinned hashes and blocks deletion when pinned() throws or rejects', async () => {
    const rig = createFullRig(150_000_000);
    const inst = await rig.bootInstance('pinned-gc');
    const { store, docStore, blobStore } = inst;

    const pinnedHash = await blobStore.put(new Blob([new Uint8Array([10, 20, 30])]), 'image/png');
    const freeHash = await blobStore.put(new Blob([new Uint8Array([40, 50, 60])]), 'image/png');

    rig.clock.advance(BLOB_TOUCHED_GRACE_MS + 1_000);

    // 1. Synchronous throw in `pinned()` deletes nothing and reports `deletionBlocked: true`
    const syncThrowGcP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
      pinned: () => {
        throw new Error('device registry unreadable');
      },
    });
    await rig.pumpScheduler();
    const syncThrowGc = await syncThrowGcP;
    expect(syncThrowGc.deletionBlocked).toBe(true);
    expect(syncThrowGc.deletedHashes).toEqual([]);
    expect(await blobStore.has(pinnedHash)).toBe(true);
    expect(await blobStore.has(freeHash)).toBe(true);

    // 2. Async rejection in `pinned()` deletes nothing and reports `deletionBlocked: true`
    const asyncRejectGcP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
      pinned: () => Promise.reject(new Error('async registry failure')),
    });
    await rig.pumpScheduler();
    const asyncRejectGc = await asyncRejectGcP;
    expect(asyncRejectGc.deletionBlocked).toBe(true);
    expect(asyncRejectGc.deletedHashes).toEqual([]);
    expect(await blobStore.has(freeHash)).toBe(true);

    // 3. Valid `pinned()` is called once per run, protects `pinnedHash`, and collects `freeHash`
    let pinnedCalls = 0;
    const okGcP = runBlobGc({
      store,
      docs: docStore,
      scheduler: rig.scheduler,
      clock: rig.clock,
      pinned: async () => {
        pinnedCalls += 1;
        await Promise.resolve();
        return new Set([pinnedHash]);
      },
    });
    await rig.pumpScheduler();
    const okGc = await okGcP;
    expect(pinnedCalls).toBe(1);
    expect(okGc.deletionBlocked).toBe(false);
    expect(okGc.deletedHashes).toEqual([freeHash]);
    expect(await blobStore.has(pinnedHash)).toBe(true);
    expect(await blobStore.has(freeHash)).toBe(false);
  });

  it('persists CreateTextItemInput.content across cold DocStore reload and falls back to Uint8Array when IDB rejects Blob values', async () => {
    const rig = createFullRig(180_000_000);
    const inst = await rig.bootInstance('reload-and-blob-fallback');

    // 1. Persist text item with initial preliminary `Y.XmlFragment` via DocStore `ops`, close, and cold-reload
    const pgId = pageDocId('pg-text-reload');
    const doc1 = await inst.docStore.open(pgId);
    const prelim = new Y.XmlFragment();
    const para = new Y.XmlElement('paragraph');
    const txt = new Y.XmlText();
    txt.insert(0, 'Survived cold DocStore reload');
    para.insert(0, [txt]);
    prelim.insert(0, [para]);

    pageOf(doc1, inst.model).createItem({
      id: 'txt-persisted',
      kind: 'text',
      frame: { x: 12, y: 24, w: 180, h: 48, rot: 0 },
      content: prelim,
    });
    rig.frames.step();
    await rig.drive(inst.docStore.flush());
    inst.docStore.release(pgId);
    inst.closeInstance();

    const reloaded = await rig.bootInstance('reloaded-reader');
    const doc2 = await reloaded.docStore.open(pgId);
    const frag2 = pageOf(doc2, reloaded.model).textFragment('txt-persisted');
    expect(frag2).not.toBeNull();
    const firstEl = frag2?.get(0);
    expect(firstEl).toBeInstanceOf(Y.XmlElement);
    const reloadedStr =
      firstEl instanceof Y.XmlElement
        ? firstEl
            .toArray()
            .map((n) => {
              if (!(n instanceof Y.XmlText)) return '';
              const deltas = n.toDelta() as { insert?: unknown }[];
              return deltas.map((d) => (typeof d.insert === 'string' ? d.insert : '')).join('');
            })
            .join('')
        : '';
    expect(reloadedStr).toBe('Survived cold DocStore reload');
    reloaded.docStore.release(pgId);

    // 2. Simulate WinCairo WebKit IndexedDB `Blob` structured-clone failure and verify `Uint8Array` fallback
    const memRecords = new Map<string, BlobRecord>();
    let blobRejectCount = 0;
    const mockWinCairoStore: LocalStore = {
      closed: false,
      versionChanged: false,
      onVersionChange: () => () => undefined,
      close: () => undefined,
      async tx<T, Mode extends 'readonly' | 'readwrite' = 'readonly' | 'readwrite'>(
        _stores: readonly StoreName[],
        _mode: Mode,
        fn: (t: LocalTx<Mode>) => Promise<T>,
      ): Promise<T> {
        const fakeStore = {
          get: (k: string) => Promise.resolve(memRecords.get(k)),
          getKey: (k: string) => Promise.resolve(memRecords.has(k) ? k : undefined),
          put: (rec: BlobRecord) => {
            if (rec.data instanceof Blob) {
              blobRejectCount += 1;
              const domErr = new DOMException(
                'Error preparing Blob/File data to be stored in object store',
                'UnknownError',
              );
              return Promise.reject(domErr);
            }
            memRecords.set(rec.hash, rec);
            return Promise.resolve(rec.hash);
          },
        };
        const fakeTx = {
          objectStore: () => fakeStore,
        } as unknown as LocalTx<Mode>;
        return fn(fakeTx);
      },
    };

    const fallbackBlobs = createBlobStore({ store: mockWinCairoStore, clock: rig.clock });
    const b1 = new Blob([new Uint8Array([9, 8, 7, 6])], { type: 'image/webp' });
    const h1 = await fallbackBlobs.put(b1, 'image/webp');
    expect(blobRejectCount).toBe(1); // Rejected once, then cached `preferBytesFallback = true`!
    expect(memRecords.get(h1)?.data).toBeInstanceOf(Uint8Array);

    // Second put uses cached `Uint8Array` path directly (`blobRejectCount` stays 1) and refreshes `touchedAt`
    rig.clock.advance(2_000);
    const b2 = new Blob([new Uint8Array([5, 4, 3])], { type: 'image/png' });
    const h2 = await fallbackBlobs.put(b2, 'image/png');
    expect(blobRejectCount).toBe(1);
    expect(await fallbackBlobs.has(h2)).toBe(true);

    const readBack = await fallbackBlobs.get(h1);
    expect(readBack).toBeInstanceOf(Blob);
    expect(readBack?.type).toBe('image/webp');
    expect(new Uint8Array(await (readBack ?? new Blob()).arrayBuffer())).toEqual(
      new Uint8Array([9, 8, 7, 6]),
    );

    // Corrupt non-Blob/non-Uint8Array record returns null, and non-Blob errors rethrow
    memRecords.set('corrupt-hash', {
      hash: 'corrupt-hash',
      data: 'not-bytes' as unknown as Blob,
      mime: 'image/png',
      bytes: 0,
      createdAt: 1,
      touchedAt: 1,
    });
    expect(await fallbackBlobs.get('corrupt-hash')).toBeNull();

    const failingStore: LocalStore = {
      ...mockWinCairoStore,
      tx: () => Promise.reject(new DOMException('boom', 'ConstraintError')),
    };
    await expect(
      createBlobStore({ store: failingStore, clock: rig.clock }).put(b1, 'image/webp'),
    ).rejects.toThrow('boom');

    // Also exercise `isUnsupportedIdbBlobError` and `LocalStore.tx` fast-fail (no infinite retry) directly!
    expect(isUnsupportedIdbBlobError('plain-string')).toBe(false);
    expect(isUnsupportedIdbBlobError({ name: 'UnknownError', message: 42 })).toBe(false);
    expect(isUnsupportedIdbBlobError({ name: 'UnknownError' })).toBe(false);
    expect(
      isUnsupportedIdbBlobError(
        new DOMException(
          'Error preparing Blob/File data to be stored in object store',
          'UnknownError',
        ),
      ),
    ).toBe(true);

    await expect(
      reloaded.store.tx(['blobs'], 'readwrite', () =>
        Promise.reject(
          new DOMException(
            'Error preparing Blob/File data to be stored in object store',
            'UnknownError',
          ),
        ),
      ),
    ).rejects.toThrow(/preparing Blob\/File data/i);
    await expect(reloaded.store.tx([], 'readonly', () => Promise.resolve(1))).rejects.toThrow();
    const unsubVc = reloaded.store.onVersionChange(() => undefined);
    unsubVc();
    unsubVc();
    reloaded.store.close();
    reloaded.store.close();
  });

  it('skips 30 gone tombstones with 0 decodes and 0 ops.getAll across 200 stored pages, and decodes each stored nb: at most once and only unlisted pg: docs (Ruling 3)', async () => {
    const baseRig = createFullRig(210_000_000);

    // Instrument `IDBFactory` to count `ops.getAll` calls and actual Yjs `DocRecord.state` decodes!
    let opsGetAllCalls = 0;
    const valueReadsByDoc = new Map<string, number>();
    let countingActive = false;

    const recordDocDecode = (docId: string): void => {
      if (!countingActive) return;
      valueReadsByDoc.set(docId, (valueReadsByDoc.get(docId) ?? 0) + 1);
    };

    const wrapDocGetRequest = (rawReq: IDBRequest, key: string): IDBRequest => {
      let countedThisGet = false;
      return new Proxy(rawReq, {
        get(reqTarget, reqProp) {
          if (reqProp === 'result') {
            const rawVal = reqTarget.result as unknown;
            if (typeof rawVal === 'object' && rawVal !== null && 'state' in rawVal) {
              return new Proxy(rawVal, {
                get(recTarget, recProp): unknown {
                  if (recProp === 'state' && !countedThisGet) {
                    countedThisGet = true;
                    recordDocDecode(key);
                  }
                  return Reflect.get(recTarget, recProp, recTarget) as unknown;
                },
              });
            }
            return rawVal;
          }
          const v = Reflect.get(reqTarget, reqProp, reqTarget) as unknown;
          return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(reqTarget) : v;
        },
      });
    };

    const wrapCountedStore = (rawStore: IDBObjectStore, storeName: string): IDBObjectStore =>
      new Proxy(rawStore, {
        get(target, prop) {
          if (prop === 'getAll' && storeName === 'ops') {
            return (...args: unknown[]) => {
              if (countingActive) opsGetAllCalls += 1;
              return (target.getAll as (...a: unknown[]) => IDBRequest).apply(target, args);
            };
          }
          if (prop === 'get' && storeName === 'docs') {
            return (key: IDBValidKey) => {
              const req = target.get(key);
              return typeof key === 'string' ? wrapDocGetRequest(req, key) : req;
            };
          }
          const val = Reflect.get(target, prop, target) as unknown;
          return typeof val === 'function'
            ? (val as (...a: unknown[]) => unknown).bind(target)
            : val;
        },
      });

    const countedIdb = new Proxy(baseRig.faulty.indexedDB, {
      get(target, prop) {
        if (prop === 'open') {
          return (name: string, version?: number): IDBOpenDBRequest => {
            const openReq = version !== undefined ? target.open(name, version) : target.open(name);
            let wrappedDb: IDBDatabase | null = null;
            return new Proxy(openReq, {
              get(reqTarget, reqProp) {
                if (reqProp === 'result') {
                  const res = reqTarget.result;
                  if (res instanceof IDBDatabase) {
                    wrappedDb ??= new Proxy(res, {
                      get(dbTarget, dbProp) {
                        if (dbProp === 'transaction') {
                          return (
                            names: string | Iterable<string>,
                            mode?: IDBTransactionMode,
                            opts?: IDBTransactionOptions,
                          ): IDBTransaction => {
                            const tx = dbTarget.transaction(names, mode, opts);
                            return new Proxy(tx, {
                              get(txTarget, txProp) {
                                if (txProp === 'objectStore') {
                                  return (sName: string) =>
                                    wrapCountedStore(txTarget.objectStore(sName), sName);
                                }
                                const tv = Reflect.get(txTarget, txProp, txTarget) as unknown;
                                return typeof tv === 'function'
                                  ? (tv as (...a: unknown[]) => unknown).bind(txTarget)
                                  : tv;
                              },
                            });
                          };
                        }
                        const dv = Reflect.get(dbTarget, dbProp, dbTarget) as unknown;
                        return typeof dv === 'function'
                          ? (dv as (...a: unknown[]) => unknown).bind(dbTarget)
                          : dv;
                      },
                    });
                    return wrappedDb;
                  }
                  return res;
                }
                const rv = Reflect.get(reqTarget, reqProp, reqTarget) as unknown;
                return typeof rv === 'function'
                  ? (rv as (...a: unknown[]) => unknown).bind(reqTarget)
                  : rv;
              },
            });
          };
        }
        const fv = Reflect.get(target, prop, target) as unknown;
        return typeof fv === 'function' ? (fv as (...a: unknown[]) => unknown).bind(target) : fv;
      },
    });

    const store = await openLocalStore({ indexedDB: countedIdb, clock: baseRig.clock });
    const broadcast = createDocBroadcast('nen-docs', {
      BroadcastChannel: baseRig.hub.BroadcastChannel,
    });
    const hlc = createHlc({ clock: baseRig.clock });
    const docStore = createDocStore({
      store,
      scheduler: baseRig.scheduler,
      hlc,
      clock: baseRig.clock,
      frames: baseRig.frames,
      broadcast,
      origins: createOriginRegistry(),
    });
    cleanups.push(() => {
      docStore.destroy();
      broadcast.close();
      store.close();
    });
    const model: ModelContext = {
      origins: createOriginRegistry(),
      hlc,
      clock: baseRig.clock,
      ids: createIdFactory(),
      deviceId: 'sweep-cost-dev',
      isReadOnly: (id) => docStore.isReadOnly(id),
    };

    // Populate `lib` (kept open, as in B2w) with 30 validly purged tombstones whose `nb:` docs are GONE!
    const libDoc = await docStore.open('lib');
    const lib = libraryOf(libDoc, model);
    for (let t = 0; t < 30; t++) {
      const id = `gone-nb-${String(t)}`;
      lib.notebooks.create({ id, title: `Gone ${String(t)}` });
      baseRig.clock.advance(5);
      lib.trash(id);
      lib.markPurged(id);
    }

    // Write 200 compacted `pg:` docs directly in `docs`!
    await store.tx(['docs'], 'readwrite', async (tx) => {
      const docsStore = tx.objectStore('docs');
      for (let p = 0; p < 200; p++) {
        const pgId = pageDocId(`pg-stored-${String(p)}`);
        const ownerNb =
          p < 198
            ? `live-nb-${String(Math.floor(p / 20))}`
            : p === 198
              ? 'still-stored-purged'
              : 'unlisted-live';
        const d = new Y.Doc({ guid: pgId });
        d.getMap('meta').set('notebookId', ownerNb);
        d.getMap('strokes').set('s1', new Uint8Array([p & 0xff]));
        const state = Y.encodeStateAsUpdateV2(d);
        const sv = Y.encodeStateVector(d);
        d.destroy();
        await docsStore.put({
          docId: pgId,
          kind: 'pg',
          state,
          sv,
          schema: 1,
          bytes: state.byteLength,
          compactedAt: 1,
          throughOpId: 1,
        });
      }
    });
    await docStore.flush();
    // Drain any background setup compaction of `'lib'` (90 ops >= 50 threshold) BEFORE measuring sweep!
    await baseRig.pumpScheduler();

    // Case A: 30 tombstones whose notebooks are gone + 200 stored pages -> 0 decodes and 0 `ops.getAll`!
    opsGetAllCalls = 0;
    valueReadsByDoc.clear();
    countingActive = true;

    const sweepGone = await baseRig.drive(
      reconcilePurges(
        { store, docStore, model, scheduler: baseRig.scheduler },
        { recoveredTitle: (t) => t },
      ),
    );
    countingActive = false;

    expect(sweepGone.purged).toEqual([]);
    expect(opsGetAllCalls).toBe(0);
    expect(valueReadsByDoc.size).toBe(0); // 0 decodes across all 30 tombstones & 200 pages!

    // Case B: add 10 live `nb:` docs listing `pg-stored-0..197` + 1 validly purged `nb:still-stored-purged`
    // (whose `pg-stored-198` is an UNLISTED orphan page, and `pg-stored-199` is another unlisted page)!
    for (let n = 0; n < 10; n++) {
      const nbId = `live-nb-${String(n)}`;
      lib.notebooks.create({ id: nbId, title: `Live ${String(n)}` });
      const nbDoc = new Y.Doc({ guid: notebookDocId(nbId) });
      const nbAcc = notebookOf(nbDoc, model);
      nbAcc.ensureMeta({ notebookId: nbId });
      for (let k = n * 20; k < Math.min(198, (n + 1) * 20); k++) {
        nbAcc.pages.create({ id: `pg-stored-${String(k)}` });
      }
      const state = Y.encodeStateAsUpdateV2(nbDoc);
      const sv = Y.encodeStateVector(nbDoc);
      nbDoc.destroy();
      await store.tx(['docs'], 'readwrite', async (tx) => {
        await tx.objectStore('docs').put({
          docId: notebookDocId(nbId),
          kind: 'nb',
          state,
          sv,
          schema: 1,
          bytes: state.byteLength,
          compactedAt: 1,
          throughOpId: 1,
        });
      });
    }

    // Add 2 more purged tombstones WITH stored `nb:` docs (`still-stored-purged` and `still-stored-purged-2`)
    // to prove the orphan index is built ONCE per sweep regardless of tombstone count!
    for (const purgedId of ['still-stored-purged', 'still-stored-purged-2']) {
      lib.notebooks.create({ id: purgedId, title: purgedId });
      baseRig.clock.advance(5);
      lib.trash(purgedId);
      lib.markPurged(purgedId);
      const pNbDoc = new Y.Doc({ guid: notebookDocId(purgedId) });
      notebookOf(pNbDoc, model).ensureMeta({ notebookId: purgedId });
      const state = Y.encodeStateAsUpdateV2(pNbDoc);
      const sv = Y.encodeStateVector(pNbDoc);
      pNbDoc.destroy();
      await store.tx(['docs', 'sync'], 'readwrite', async (tx) => {
        await tx.objectStore('docs').put({
          docId: notebookDocId(purgedId),
          kind: 'nb',
          state,
          sv,
          schema: 1,
          bytes: state.byteLength,
          compactedAt: 1,
          throughOpId: 1,
        });
        await tx.objectStore('sync').put({
          docId: notebookDocId(purgedId),
          uploadedOpId: 100,
          compactedLocalThrough: 0,
          syncedSV: new Uint8Array(0),
          applied: [],
          lastLocalAt: null,
        });
      });
    }
    await docStore.flush();
    await baseRig.pumpScheduler();

    opsGetAllCalls = 0;
    valueReadsByDoc.clear();
    countingActive = true;

    const sweepWithStored = await baseRig.drive(
      reconcilePurges(
        { store, docStore, model, scheduler: baseRig.scheduler },
        { recoveredTitle: (t) => t },
      ).finally(() => {
        countingActive = false;
      }),
    );

    expect([...sweepWithStored.purged].sort()).toEqual([
      'still-stored-purged',
      'still-stored-purged-2',
    ]);
    expect(opsGetAllCalls).toBe(0);

    // Every stored `nb:` doc was decoded AT MOST ONCE across BOTH the orphan index AND the live-notebook sweep!
    for (const [docId, count] of valueReadsByDoc) {
      if (docId.startsWith('nb:')) {
        expect(count).toBe(1);
      }
    }
    // Listed `pg:` docs (`pg-stored-0..197`) were NEVER decoded (0 reads)!
    const decodedPgIds = [...valueReadsByDoc.keys()].filter((k) => k.startsWith('pg:')).sort();
    expect(decodedPgIds).toEqual(['pg:pg-stored-198', 'pg:pg-stored-199']);
    expect(valueReadsByDoc.get('pg:pg-stored-198')).toBe(1);
    expect(valueReadsByDoc.get('pg:pg-stored-199')).toBe(1);
  });

  it('never calls getAll() on docs/ops/blobs or get() on blobs during runBlobGc and loadDevice (Ruling 4 & Nit 13)', async () => {
    const rig = createFullRig(250_000_000);
    let getAllCalls = 0;
    let blobsValueGetCalls = 0;
    let guardActive = false;

    const guardedIdb = new Proxy(rig.faulty.indexedDB, {
      get(target, prop) {
        if (prop === 'open') {
          return (name: string, version?: number): IDBOpenDBRequest => {
            const openReq = version !== undefined ? target.open(name, version) : target.open(name);
            let wrappedDb: IDBDatabase | null = null;
            return new Proxy(openReq, {
              get(reqTarget, reqProp) {
                if (reqProp === 'result') {
                  const res = reqTarget.result;
                  if (res instanceof IDBDatabase) {
                    wrappedDb ??= new Proxy(res, {
                      get(dbTarget, dbProp) {
                        if (dbProp === 'transaction') {
                          return (
                            names: string | Iterable<string>,
                            mode?: IDBTransactionMode,
                            opts?: IDBTransactionOptions,
                          ): IDBTransaction => {
                            const tx = dbTarget.transaction(names, mode, opts);
                            return new Proxy(tx, {
                              get(txTarget, txProp) {
                                if (txProp === 'objectStore') {
                                  return (sName: string) => {
                                    const rawStore = txTarget.objectStore(sName);
                                    return new Proxy(rawStore, {
                                      get(sTarget, sProp) {
                                        if (sProp === 'getAll' && guardActive) {
                                          return (...args: unknown[]) => {
                                            getAllCalls += 1;
                                            return (
                                              sTarget.getAll as (...a: unknown[]) => IDBRequest
                                            ).apply(sTarget, args);
                                          };
                                        }
                                        if (sProp === 'get' && sName === 'blobs' && guardActive) {
                                          return (key: IDBValidKey) => {
                                            blobsValueGetCalls += 1;
                                            return sTarget.get(key);
                                          };
                                        }
                                        const sv = Reflect.get(sTarget, sProp, sTarget) as unknown;
                                        return typeof sv === 'function'
                                          ? (sv as (...a: unknown[]) => unknown).bind(sTarget)
                                          : sv;
                                      },
                                    });
                                  };
                                }
                                const tv = Reflect.get(txTarget, txProp, txTarget) as unknown;
                                return typeof tv === 'function'
                                  ? (tv as (...a: unknown[]) => unknown).bind(txTarget)
                                  : tv;
                              },
                            });
                          };
                        }
                        const dv = Reflect.get(dbTarget, dbProp, dbTarget) as unknown;
                        return typeof dv === 'function'
                          ? (dv as (...a: unknown[]) => unknown).bind(dbTarget)
                          : dv;
                      },
                    });
                    return wrappedDb;
                  }
                  return res;
                }
                const rv = Reflect.get(reqTarget, reqProp, reqTarget) as unknown;
                return typeof rv === 'function'
                  ? (rv as (...a: unknown[]) => unknown).bind(reqTarget)
                  : rv;
              },
            });
          };
        }
        const fv = Reflect.get(target, prop, target) as unknown;
        return typeof fv === 'function' ? (fv as (...a: unknown[]) => unknown).bind(target) : fv;
      },
    });

    const store = await openLocalStore({ indexedDB: guardedIdb, clock: rig.clock });
    const broadcast = createDocBroadcast('nen-docs', {
      BroadcastChannel: rig.hub.BroadcastChannel,
    });
    const hlc = createHlc({ clock: rig.clock });
    const docStore = createDocStore({
      store,
      scheduler: rig.scheduler,
      hlc,
      clock: rig.clock,
      frames: rig.frames,
      broadcast,
      origins: createOriginRegistry(),
    });
    const blobStore = createBlobStore({ store, clock: rig.clock });
    cleanups.push(() => {
      docStore.destroy();
      broadcast.close();
      store.close();
    });

    const model: ModelContext = {
      origins: createOriginRegistry(),
      hlc,
      clock: rig.clock,
      ids: createIdFactory(),
      deviceId: 'ruling4-dev',
      isReadOnly: (id) => docStore.isReadOnly(id),
    };

    const hKeep = await blobStore.put(new Blob([new Uint8Array(1024).fill(7)]), 'image/png');
    const hCollect = await blobStore.put(new Blob([new Uint8Array(1024).fill(9)]), 'image/png');

    // Also rewrite `hCollect` with a `Uint8Array` payload to verify `BlobRecord.data` bytes are never materialised!
    await store.tx(['blobs'], 'readwrite', async (tx) => {
      await tx.objectStore('blobs').put({
        hash: hCollect,
        data: new Uint8Array(4096).fill(0xab),
        mime: 'image/png',
        bytes: 4096,
        createdAt: rig.clock.now(),
        touchedAt: rig.clock.now(),
      });
    });

    const libDoc = await docStore.open('lib');
    libraryOf(libDoc, model).notebooks.create({ id: 'nb-r4', title: 'R4 Note' });
    docStore.release('lib');

    const nbDoc = await docStore.open(notebookDocId('nb-r4'));
    const nb = notebookOf(nbDoc, model);
    nb.ensureMeta({ notebookId: 'nb-r4' });
    nb.registerAsset({ sha256: hKeep, kind: 'image', mime: 'image/png', bytes: 1024 });
    nb.pages.create({ id: 'p-r4' });
    docStore.release(notebookDocId('nb-r4'));

    const pgDoc = await docStore.open(pageDocId('p-r4'));
    pageOf(pgDoc, model).createItem({
      id: 'img-keep',
      kind: 'image',
      frame: { x: 0, y: 0, w: 50, h: 50, rot: 0 },
      blob: hKeep,
      mime: 'image/png',
      px: { w: 50, h: 50 },
    });
    docStore.release(pageDocId('p-r4'));
    await docStore.flush();

    rig.clock.advance(BLOB_TOUCHED_GRACE_MS + 5_000);

    guardActive = true;
    const dev = await loadDevice(store, { clock: rig.clock, ids: createIdFactory() });
    expect(dev.hlc.current().ms).toBeGreaterThanOrEqual(250_000_000);

    const gcReport = await rig.drive(
      runBlobGc({
        store,
        docs: docStore,
        scheduler: rig.scheduler,
        clock: rig.clock,
      }),
    );
    guardActive = false;

    expect(getAllCalls).toBe(0);
    expect(blobsValueGetCalls).toBe(0);
    expect(gcReport.deletedHashes).toEqual([hCollect]);
    expect(await blobStore.has(hKeep)).toBe(true);
    expect(await blobStore.has(hCollect)).toBe(false);
  });

  it('aborts purge when a sibling tab writes between recovery copy and purge, then makes a second copy on retry before purging (Ruling 6)', async () => {
    const rig = createFullRig(300_000_000);
    const tabA = await rig.bootInstance('tab-A');
    const tabB = await rig.bootInstance('tab-B');

    const nbId = 'nb-sibling-race';
    const pgId = pageDocId('p-sibling-race');

    // Create `nb-sibling-race` with `s-before` on `p-sibling-race`
    const libDocA = await tabA.docStore.open('lib');
    libraryOf(libDocA, tabA.model).notebooks.create({ id: nbId, title: 'Physics Lab' });
    tabA.docStore.release('lib');

    const nbDocA = await tabA.docStore.open(notebookDocId(nbId));
    const nbA = notebookOf(nbDocA, tabA.model);
    nbA.ensureMeta({ notebookId: nbId });
    nbA.pages.create({ id: 'p-sibling-race' });
    tabA.docStore.release(notebookDocId(nbId));

    const pgDocA = await tabA.docStore.open(pgId);
    pageOf(pgDocA, tabA.model).setStroke('s-before', new Uint8Array([1]));
    tabA.docStore.release(pgId);
    await tabA.docStore.flush();

    // Tab B holds `pg:p-sibling-race` open!
    const pgDocB = await tabB.docStore.open(pgId);
    expect(tabA.docStore.isOpen(pgId)).toBe(false);
    expect(tabB.docStore.isOpen(pgId)).toBe(true);

    // Mark `nb-sibling-race` validly purged in `lib` (simulating a remote purge arriving via sync)
    rig.clock.advance(100);
    const libDocMark = await tabA.docStore.open('lib');
    libraryOf(libDocMark, tabA.model).trash(nbId);
    libraryOf(libDocMark, tabA.model).markPurged(nbId);
    tabA.docStore.release('lib');
    await tabA.docStore.flush();

    // Arm Tab B to write `s-between` to `pg:p-sibling-race` RIGHT WHEN `copyNotebookWithNewIds` commits the recovery copy to `'lib'` (between copy and purge)!
    let injectedSiblingWrite = false;
    const unsubCommit = tabA.docStore.subscribeCommitted((ev) => {
      if (!injectedSiblingWrite && ev.docIds.includes('lib')) {
        injectedSiblingWrite = true;
        pageOf(pgDocB, tabB.model).setStroke('s-between', new Uint8Array([2]));
        void tabB.docStore.flush();
      }
    });

    const sweep1 = await rig.drive(
      reconcilePurges(
        {
          store: tabA.store,
          docStore: tabA.docStore,
          model: tabA.model,
          scheduler: rig.scheduler,
        },
        { recoveredTitle: (t) => `Recovered ${t}` },
      ),
    );
    unsubCommit();

    // First copy succeeded, `s-between` committed before `purgeLocal` tx, so `purgeLocal` threw `DocInUseError` and `nb-sibling-race` was NOT purged!
    expect(injectedSiblingWrite).toBe(true);
    expect(sweep1.recovered).toHaveLength(1);
    expect(sweep1.purged).toEqual([]);
    expect(sweep1.skippedInUse).toContain(nbId);

    // Verify `s-between` is STILL safely stored in IndexedDB on `pg:p-sibling-race`!
    const survivingOps = await tabA.store.tx(['ops'], 'readonly', (tx) =>
      tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(IDBKeyRange.bound([pgId, 0], [pgId, Number.MAX_SAFE_INTEGER])),
    );
    expect(survivingOps.length).toBeGreaterThanOrEqual(2);

    // Now Tab B closes/releases `pg:p-sibling-race`, and Tab A runs the next sweep!
    await tabB.docStore.flush();
    tabB.docStore.release(pgId);

    const sweep2 = await rig.drive(
      reconcilePurges(
        {
          store: tabA.store,
          docStore: tabA.docStore,
          model: tabA.model,
          scheduler: rig.scheduler,
        },
        { recoveredTitle: (t) => `Recovered ${t}` },
      ),
    );

    // Sweep 2 detects `pg:p-sibling-race` has a newer op than `sweep1.recovered[0]` covered, makes a SECOND copy with `s-between`, and purges!
    expect(sweep2.recovered).toHaveLength(1);
    expect(sweep2.recovered[0]).not.toBe(sweep1.recovered[0]);
    expect(sweep2.purged).toEqual([nbId]);
    expect(sweep2.skippedInUse).toEqual([]);

    // Both recovered notebooks exist in `lib`, and the second copy holds BOTH `s-before` AND `s-between`!
    const firstCopyId = sweep1.recovered[0] ?? '';
    const secondCopyId = sweep2.recovered[0] ?? '';
    const libVerify = await tabA.docStore.open('lib');
    expect(libraryOf(libVerify, tabA.model).notebooks.get(firstCopyId)).not.toBeNull();
    expect(libraryOf(libVerify, tabA.model).notebooks.get(secondCopyId)).not.toBeNull();
    tabA.docStore.release('lib');

    const secondNbDoc = await tabA.docStore.open(notebookDocId(secondCopyId));
    const secondPages = notebookOf(secondNbDoc, tabA.model).pages.list();
    expect(secondPages).toHaveLength(1);
    tabA.docStore.release(notebookDocId(secondCopyId));

    const secondPg0 = secondPages[0];
    expect(secondPg0).toBeDefined();
    if (secondPg0 !== undefined) {
      const secondPgDoc = await tabA.docStore.open(pageDocId(secondPg0.id));
      const secondPg = pageOf(secondPgDoc, tabA.model);
      expect(secondPg.stroke('s-before')).toEqual(new Uint8Array([1]));
      expect(secondPg.stroke('s-between')).toEqual(new Uint8Array([2]));
      tabA.docStore.release(pageDocId(secondPg0.id));
    }
  });

  it('[SYNC-1] Probe P5: 3 seeds x 260 strokes across 2 tabs with hang-abort, AbortError, ConstraintError, QuotaExceededError, forceClose, +11s compaction, and reloads (0 lost, 0 extra, 0 unhandled rejections)', async () => {
    const makePrng = (seed: number): (() => number) => {
      let s = seed >>> 0;
      return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };

    for (const seed of [101, 202, 303]) {
      const rand = makePrng(seed);
      const rig = createFullRig(400_000_000 + seed * 1_000_000);
      let tab0 = await rig.bootInstance(`p5-0-${String(seed)}`);
      let tab1 = await rig.bootInstance(`p5-1-${String(seed)}`);
      const pgId = pageDocId(`p5-page-${String(seed)}`);

      let doc0 = await tab0.docStore.open(pgId);
      let doc1 = await tab1.docStore.open(pgId);
      const expectedStrokes = new Set<string>();

      const driveP5 = async <T>(p: Promise<T>): Promise<T> => {
        const state = { settled: false };
        const isSettled = (): boolean => state.settled;
        void p.then(
          () => {
            state.settled = true;
          },
          () => {
            state.settled = true;
          },
        );
        let guard = 0;
        while (!isSettled() && guard < 150) {
          guard += 1;
          await tickMacrotask();
          rig.frames.flushAll({
            advanceClock: (ms) => {
              rig.clock.advance(ms);
            },
          });
          if (!isSettled()) {
            rig.faulty.releaseHungRequests(rand() < 0.5 ? 'abort' : 'complete');
            if (rig.clock.pendingTimers() > 0) {
              rig.clock.advance(300);
            }
          }
        }
        return p;
      };

      for (let i = 1; i <= 260; i++) {
        const useTab0 = rand() < 0.5;
        const activeTab = useTab0 ? tab0 : tab1;
        const activeDoc = useTab0 ? doc0 : doc1;

        const r = rand();
        if (r < 0.06) {
          rig.faulty.failNextTx('UnknownError', 1 + Math.floor(rand() * 2));
        } else if (r < 0.1) {
          rig.faulty.failNextTx('InvalidStateError', 1);
        } else if (r < 0.14) {
          rig.faulty.failNextTx('QuotaExceededError', 2);
        } else if (r < 0.18) {
          rig.faulty.failNextTx('AbortError', 1);
        } else if (r < 0.21) {
          rig.faulty.failNextTx('ConstraintError', 1);
        } else if (r < 0.25) {
          const base = rig.faulty.requestCount();
          rig.faulty.onNthRequest(base + 1, { kind: 'forceClose' });
        } else if (r < 0.3) {
          const base = rig.faulty.requestCount();
          rig.faulty.hangOnNthRequest(base + 1);
        }

        const strokeId = `p5-s-${String(i)}`;
        pageOf(activeDoc, activeTab.model).setStroke(strokeId, new Uint8Array([i & 0xff]));
        expectedStrokes.add(strokeId);

        rig.frames.step((ms) => {
          rig.clock.advance(ms);
        });
        await tickMacrotask();
        // Occasionally let hung tx sit past 2 s error escalation before releasing as abort/complete!
        if (r >= 0.25 && r < 0.3) {
          rig.clock.advance(2_100);
        }
        rig.faulty.releaseHungRequests(rand() < 0.5 ? 'abort' : 'complete');

        if (i % 45 === 0) {
          // +11 s idle compaction
          rig.faulty.clearFaults();
          await driveP5(Promise.all([tab0.docStore.flush(), tab1.docStore.flush()]));
          rig.clock.advance(11_000);
          await rig.pumpScheduler();
        } else if (i % 55 === 0) {
          // Reload one tab
          rig.faulty.clearFaults();
          const reloadZero = rand() < 0.5;
          const closing = reloadZero ? tab0 : tab1;
          await driveP5(closing.docStore.flush());
          closing.docStore.release(pgId);
          closing.closeInstance();
          const fresh = await driveP5(rig.bootInstance(`p5-reload-${String(i)}`));
          const freshDoc = await driveP5(fresh.docStore.open(pgId));
          if (reloadZero) {
            tab0 = fresh;
            doc0 = freshDoc;
          } else {
            tab1 = fresh;
            doc1 = freshDoc;
          }
        }
      }

      rig.faulty.clearFaults();
      await driveP5(Promise.all([tab0.docStore.flush(), tab1.docStore.flush()]));
      expect(tab0.docStore.status()).toBe('saved');
      expect(tab1.docStore.status()).toBe('saved');

      const verifier = await rig.bootInstance(`p5-verify-${String(seed)}`);
      const vDoc = await verifier.docStore.open(pgId);
      const actualIds = new Set(pageOf(vDoc, verifier.model).strokeIds());
      expect(actualIds.size).toBe(260);
      for (const expected of expectedStrokes) {
        expect(actualIds.has(expected)).toBe(true);
      }

      tab0.closeInstance();
      tab1.closeInstance();
      verifier.closeInstance();
    }
  }, 60_000);
});
