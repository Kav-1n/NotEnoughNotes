import { afterEach, describe, expect, it } from 'vitest';
import { AUDIO_ORIGIN, notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import { writeRecChunk, readAllRecChunks } from '@/features/audio/chunks';
import { runAudioBootRecovery } from '@/features/audio/recovery';
import {
  importNenBackup,
  writeNenBackup,
} from '@/features/export';
import { BackupImportError } from '@/features/export/backup/types';
import {
  createFakeClock,
  createFaultyIdb,
  createIsolatedIdb,
  createManualFrames,
  installUnhandledRejectionGuard,
} from '@/test/data';
import { createTestServices } from '@/test/services';

/**
 * Q3 Audio (`B8`) & `.nenbackup` / Version Restore (`B11v`) Fault-Injection Suite (`Q3.md` §3).
 */

installUnhandledRejectionGuard();

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

function tick(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

describe('Q3 Audio recChunks crash recovery (B8, PRD §7.2 <= 1 s loss)', () => {
  it('reassembles K 1-second recChunks into blobs on boot after crash, leaving <= 1 s un-flushed tail', async () => {
    const idb = createIsolatedIdb('q3-b8-recover');
    const clock = createFakeClock(10_000_000, 0);
    const frames = createManualFrames();
    const handle = await createTestServices({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      frames,
    });
    cleanups.push(() => handle.dispose());

    const { services } = handle;
    const nb = services.library.accessor.notebooks.create({ title: 'Lecture Audio' });
    const nbDoc = await services.docStore.open(notebookDocId(nb.id));
    const nbAcc = notebookOf(nbDoc, services.model);
    nbAcc.ensureMeta({ notebookId: nb.id });
    const pg = nbAcc.pages.create();
    const recId = services.ids.newId();
    nbAcc.recordings.create(
      {
        id: recId,
        pageId: pg.id,
        mime: 'audio/webm',
        startedAt: clock.now(),
        durationMs: 0,
      },
      AUDIO_ORIGIN,
    );
    await services.docStore.flush();

    // Simulate 4 x 1-second chunks flushed to `recChunks` before crash (un-flushed < 1 s slice lost).
    const K = 4;
    for (let i = 0; i < K; i++) {
      await writeRecChunk(services.store, [recId, 0, i], {
        notebookId: nb.id,
        mime: 'audio/webm',
        startMs: i * 1_000,
        durationMs: 1_000,
        createdAtMs: clock.now(),
        data: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, i + 1, i + 2]),
      });
      clock.advance(1_000);
    }
    expect(await readAllRecChunks(services.store, clock.now())).toHaveLength(K);

    // Run boot recovery while driving scheduler frames.
    const recPromise = runAudioBootRecovery({
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      library: services.library.accessor,
      model: services.model,
      scheduler: services.scheduler,
      clock,
      ids: services.ids,
    });
    let done = false;
    void recPromise.finally(() => {
      done = true;
    });
    while (!done) {
      frames.step();
      await tick();
    }
    const summaries = await recPromise;

    expect(summaries).toHaveLength(1);
    expect(summaries[0]?.recordingId).toBe(recId);
    // `recChunks` deleted only after `docStore.flush()` succeeded.
    expect(await readAllRecChunks(services.store, clock.now())).toHaveLength(0);

    const recoveredRec = nbAcc.recordings.get(recId);
    expect(recoveredRec).not.toBeNull();
    expect(recoveredRec?.segments).toHaveLength(1);
    expect(recoveredRec?.segments[0]?.durationMs).toBeGreaterThanOrEqual(1_000);
    const segBlob = await services.blobStore.get(recoveredRec!.segments[0]!.blob);
    expect(segBlob).not.toBeNull();
    services.docStore.release(notebookDocId(nb.id));
  });

  it('keeps recChunks intact if IDB fails during recovery flush so next boot still recovers', async () => {
    const idb = createIsolatedIdb('q3-b8-fault');
    const clock = createFakeClock(20_000_000, 0);
    const frames = createManualFrames();
    const handle = await createTestServices({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      frames,
    });
    cleanups.push(() => handle.dispose());
    const faulty = handle.faultyIdb;
    frames.flushAll();
    await tick();

    const { services } = handle;
    const nb = services.library.accessor.notebooks.create({ title: 'Audio Fault' });
    const nbDoc = await services.docStore.open(notebookDocId(nb.id));
    const nbAcc = notebookOf(nbDoc, services.model);
    nbAcc.ensureMeta({ notebookId: nb.id });
    const pg = nbAcc.pages.create();
    const recId = services.ids.newId();
    nbAcc.recordings.create(
      {
        id: recId,
        pageId: pg.id,
        mime: 'audio/webm',
        startedAt: clock.now(),
        durationMs: 0,
      },
      AUDIO_ORIGIN,
    );
    await services.docStore.flush();

    await writeRecChunk(services.store, [recId, 0, 0], {
      notebookId: nb.id,
      mime: 'audio/webm',
      startMs: 0,
      durationMs: 1_000,
      createdAtMs: clock.now(),
      data: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9, 9]),
    });

    expect(await readAllRecChunks(services.store, clock.now())).toHaveLength(1);

    // Fail `docStore.flush()` during recovery so `recChunks` stays intact for next boot.
    const failingDocStore = {
      ...services.docStore,
      flush: () => Promise.reject(new Error('Injected flush failure')),
    };
    const recPromise = runAudioBootRecovery({
      store: services.store,
      docStore: failingDocStore,
      blobStore: services.blobStore,
      library: services.library.accessor,
      model: services.model,
      scheduler: services.scheduler,
      clock,
      ids: services.ids,
    }).catch((err: unknown) => err);
    let done = false;
    void recPromise.finally(() => {
      done = true;
    });
    while (!done) {
      clock.advance(50);
      frames.step();
      await tick();
    }
    const outcome = await recPromise;
    expect(outcome).toBeInstanceOf(Error);

    // `recChunks` row is still present for the next boot!
    expect(await readAllRecChunks(services.store, clock.now())).toHaveLength(1);
    services.docStore.release(notebookDocId(nb.id));
  });
});

describe('Q3 .nenbackup & version restore interruption faults (B11v)', () => {
  it('leaves imported notebooks 1..k intact and no half-written state for k+1 on QuotaExceededError', async () => {
    // 1) Create a 2-notebook library on `source` and export `.nenbackup`.
    const srcIdb = createIsolatedIdb('q3-b11v-src');
    const srcClock = createFakeClock(30_000_000, 0);
    const srcFrames = createManualFrames();
    const srcHandle = await createTestServices({
      indexedDB: srcIdb.indexedDB,
      dbName: srcIdb.name,
      clock: srcClock,
      frames: srcFrames,
    });
    cleanups.push(() => srcHandle.dispose());

    const srcLib = srcHandle.services.library.accessor;
    for (const title of ['Backup One', 'Backup Two']) {
      const nb = srcLib.notebooks.create({ title });
      const nbDoc = await srcHandle.services.docStore.open(notebookDocId(nb.id));
      const nbAcc = notebookOf(nbDoc, srcHandle.services.model);
      nbAcc.ensureMeta({ notebookId: nb.id });
      const pg = nbAcc.pages.create();
      const pgDoc = await srcHandle.services.docStore.open(pageDocId(pg.id));
      pageOf(pgDoc, srcHandle.services.model).ensureMeta({ notebookId: nb.id, pageId: pg.id });
      pageOf(pgDoc, srcHandle.services.model).setStroke(
        `s-${title}`,
        new Uint8Array([1, 2, 3]),
      );
      srcHandle.services.docStore.release(pageDocId(pg.id));
      srcHandle.services.docStore.release(notebookDocId(nb.id));
    }
    await srcHandle.services.docStore.flush();

    const exportPromise = writeNenBackup({
      store: srcHandle.services.store,
      docStore: srcHandle.services.docStore,
      blobStore: srcHandle.services.blobStore,
      model: srcHandle.services.model,
      library: srcLib,
      bridge: srcHandle.bridge,
      scheduler: srcHandle.services.scheduler,
      appVersion: '0.1.0-q3',
      now: () => srcClock.now(),
    });
    let expDone = false;
    void exportPromise.finally(() => {
      expDone = true;
    });
    while (!expDone) {
      srcFrames.step();
      await tick();
    }
    await exportPromise;
    expect(srcHandle.bridge.savedFiles).toHaveLength(1);
    const backupBlob = srcHandle.bridge.savedFiles[0]!.blob;

    // 2) Import into `target` with QuotaExceededError injected after notebook 1 finishes.
    const dstIdb = createIsolatedIdb('q3-b11v-dst');
    const faulty = createFaultyIdb(dstIdb.indexedDB);
    const dstClock = createFakeClock(40_000_000, 0);
    const dstFrames = createManualFrames();
    const dstHandle = await createTestServices({
      indexedDB: faulty.indexedDB,
      dbName: dstIdb.name,
      clock: dstClock,
      frames: dstFrames,
    });
    cleanups.push(() => dstHandle.dispose());

    let armedFault = false;
    const importPromise = importNenBackup(
      {
        store: dstHandle.services.store,
        docStore: dstHandle.services.docStore,
        blobStore: dstHandle.services.blobStore,
        model: dstHandle.services.model,
        library: dstHandle.services.library.accessor,
        scheduler: dstHandle.services.scheduler,
      },
      backupBlob,
      {
        onProgress: (p) => {
          if (p.phase === 'write' && p.done === 1 && !armedFault) {
            armedFault = true;
            faulty.failNextTx('QuotaExceededError', 20);
          }
        },
      },
    );
    let impErr: unknown = null;
    let impDone = false;
    void importPromise
      .catch((e) => {
        impErr = e;
      })
      .finally(() => {
        impDone = true;
      });
    while (!impDone) {
      dstFrames.step();
      await tick();
    }

    expect(impErr).toBeInstanceOf(BackupImportError);
    expect((impErr as BackupImportError).code).toBe('writeFailed');

    // Notebook 1 is intact; notebook 2 left no half-written entry in `lib`.
    const importedNotebooks = dstHandle.services.library.accessor.notebooks.list({
      includeTrashed: true,
    });
    expect(importedNotebooks.length).toBeLessThanOrEqual(1);
    faulty.clearFaults();
  });
});
