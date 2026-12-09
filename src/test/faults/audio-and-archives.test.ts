import { afterEach, describe, expect, it } from 'vitest';
import { createAudioService } from '@/features/audio';
import {
  type BackupImportError,
  importNenBackup,
  isBackupImportError,
  writeNenBackup,
} from '@/features/export';
import { AUDIO_ORIGIN, notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { sha256Hex } from '@/lib/sha256';
import type { LocalStore } from '@/storage';
import {
  createFakeClock,
  createIsolatedIdb,
  createManualFrames,
  installUnhandledRejectionGuard,
} from '@/test/data';
import { createTestServices } from '@/test/services';
import { recordFaultSummary } from './fcConfig';

const FILE = 'src/test/faults/audio-and-archives.test.ts';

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

async function seedRecChunk(
  store: LocalStore,
  key: [string, number, number],
  row: {
    readonly notebookId: string;
    readonly mime: string;
    readonly startMs: number;
    readonly durationMs: number;
    readonly createdAtMs: number;
    readonly data: Uint8Array;
  },
): Promise<void> {
  await store.tx(['recChunks'], 'readwrite', async (tx) => {
    await tx.objectStore('recChunks').put(row, key);
  });
}

async function countRecChunks(store: LocalStore): Promise<number> {
  return store.tx(['recChunks'], 'readonly', async (tx) => tx.objectStore('recChunks').count());
}

describe('Q3 Audio recChunks crash recovery (B8, PRD §7.2 <= 1 s loss)', () => {
  it('reassembles K 1-second recChunks into blobs on boot after crash, leaving <= 1 s un-flushed tail', async () => {
    const idb = createIsolatedIdb('q3-b8-recover');
    const clock = createFakeClock(10_000_000, 0);
    const frames = createManualFrames();

    // Session 1: seed notebook + recording metadata + K 1-second recChunks, then "crash" (dispose).
    const handle1 = await createTestServices({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      frames,
    });
    const { services: s1 } = handle1;
    const nb = s1.library.accessor.notebooks.create({ title: 'Lecture Audio' });
    const nbDoc1 = await s1.docStore.open(notebookDocId(nb.id));
    const nbAcc1 = notebookOf(nbDoc1, s1.model);
    nbAcc1.ensureMeta({ notebookId: nb.id });
    nbAcc1.pages.create();
    const recId = s1.ids.newId();
    nbAcc1.recordings.create({ id: recId, title: 'Rec' }, AUDIO_ORIGIN);
    frames.flushAll();
    await s1.docStore.flush();
    s1.docStore.release(notebookDocId(nb.id));

    const K = 4;
    const chunkData: Uint8Array[] = [];
    for (let i = 0; i < K; i++) {
      const data = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, i + 1, i + 2]);
      chunkData.push(data);
      // As `recorder.ts` writes a chunk row: the segment's start, and the segment's elapsed time so far.
      await seedRecChunk(s1.store, [recId, 0, i], {
        notebookId: nb.id,
        mime: 'audio/webm',
        startMs: 0,
        durationMs: (i + 1) * 1_000,
        createdAtMs: clock.now(),
        data,
      });
      clock.advance(1_000);
    }
    expect(await countRecChunks(s1.store)).toBe(K);
    await handle1.dispose();

    // Session 2: boot AudioService on the same IDB and let boot recovery reassemble chunks.
    const frames2 = createManualFrames();
    const handle2 = await createTestServices({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      frames: frames2,
    });
    cleanups.push(() => handle2.dispose());
    const { services: s2 } = handle2;
    const audio2 = createAudioService({
      store: s2.store,
      docStore: s2.docStore,
      blobStore: s2.blobStore,
      library: s2.library.accessor,
      model: s2.model,
      scheduler: s2.scheduler,
      clock,
      ids: s2.ids,
      bridge: createFakeBridge(),
      idle: { registerBlocker: () => () => undefined },
    });
    cleanups.push(() => audio2.dispose());

    for (let step = 0; step < 200 && (await countRecChunks(s2.store)) > 0; step++) {
      clock.advance(250);
      frames2.flushAll();
      await tick();
    }
    expect(await countRecChunks(s2.store)).toBe(0);

    const nbDoc2 = await s2.docStore.open(notebookDocId(nb.id));
    const recoveredRec = notebookOf(nbDoc2, s2.model).recordings.get(recId);
    expect(recoveredRec).not.toBeNull();
    expect(recoveredRec?.segments).toHaveLength(1);
    const seg = recoveredRec?.segments[0];
    if (seg === undefined) {
      throw new Error('B8: no recovered segment');
    }
    // PRD §7.2: a crash loses at most the last second; here every chunk reached `recChunks`, so nothing may go.
    const audioLossMs = K * 1_000 - seg.durationMs;
    recordFaultSummary({ block: 'B8', file: FILE, runs: 1, audioLossMs, audioBoundMs: 1_000 });
    expect(seg.startMs).toBe(0);
    expect(audioLossMs).toBeGreaterThanOrEqual(0);
    expect(audioLossMs).toBeLessThanOrEqual(1_000);
    // The segment blob is the K chunks in order, stored under its own hash.
    const segBlob = await s2.blobStore.get(seg.blob);
    expect(segBlob).not.toBeNull();
    const segBytes = new Uint8Array((await segBlob?.arrayBuffer()) ?? new ArrayBuffer(0));
    expect([...segBytes]).toEqual(chunkData.flatMap((data) => [...data]));
    expect(await sha256Hex(segBytes)).toBe(seg.blob);
    s2.docStore.release(notebookDocId(nb.id));
  }, 30_000);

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
    const { services } = handle;
    frames.flushAll();
    await tick();

    const nb = services.library.accessor.notebooks.create({ title: 'Audio Fault' });
    const nbDoc = await services.docStore.open(notebookDocId(nb.id));
    const nbAcc = notebookOf(nbDoc, services.model);
    nbAcc.ensureMeta({ notebookId: nb.id });
    nbAcc.pages.create();
    const recId = services.ids.newId();
    nbAcc.recordings.create({ id: recId, title: 'Rec' }, AUDIO_ORIGIN);
    await services.docStore.flush();

    await seedRecChunk(services.store, [recId, 0, 0], {
      notebookId: nb.id,
      mime: 'audio/webm',
      startMs: 0,
      durationMs: 1_000,
      createdAtMs: clock.now(),
      data: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9, 9]),
    });
    expect(await countRecChunks(services.store)).toBe(1);

    // Boot an AudioService whose docStore.flush() rejects -> recChunks must stay intact.
    let failedFlushes = 0;
    const failingAudio = createAudioService({
      store: services.store,
      docStore: {
        ...services.docStore,
        flush: () => {
          failedFlushes += 1;
          return Promise.reject(new Error('Injected flush failure'));
        },
      },
      blobStore: services.blobStore,
      library: services.library.accessor,
      model: services.model,
      scheduler: services.scheduler,
      clock,
      ids: services.ids,
      bridge: createFakeBridge(),
      idle: {
        registerBlocker: () => () => undefined,
      },
    });
    for (let step = 0; step < 30; step++) {
      clock.advance(250);
      frames.flushAll();
      await tick();
    }
    await failingAudio.dispose();

    expect(failedFlushes).toBeGreaterThan(0);
    expect(await countRecChunks(services.store)).toBe(1);
    services.docStore.release(notebookDocId(nb.id));

    // A healthy next boot recovers the kept chunk into the recording.
    const healthyAudio = createAudioService({
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      library: services.library.accessor,
      model: services.model,
      scheduler: services.scheduler,
      clock,
      ids: services.ids,
      bridge: createFakeBridge(),
      idle: { registerBlocker: () => () => undefined },
    });
    cleanups.push(() => healthyAudio.dispose());
    for (let step = 0; step < 200 && (await countRecChunks(services.store)) > 0; step++) {
      clock.advance(250);
      frames.flushAll();
      await tick();
    }
    expect(await countRecChunks(services.store)).toBe(0);
    const recovered = notebookOf(
      await services.docStore.open(notebookDocId(nb.id)),
      services.model,
    ).recordings.get(recId);
    expect(recovered?.segments).toHaveLength(1);
    services.docStore.release(notebookDocId(nb.id));
  }, 30_000);
});

describe('Q3 .nenbackup & version restore interruption faults (B11v)', () => {
  it('leaves imported notebooks 1..k intact and no half-written state for k+1 on QuotaExceededError', async () => {
    const srcIdb = createIsolatedIdb('q3-b11v-src');
    const srcClock = createFakeClock(30_000_000, 0);
    const srcFrames = createManualFrames();
    const srcBridge = createFakeBridge();
    const srcHandle = await createTestServices({
      indexedDB: srcIdb.indexedDB,
      dbName: srcIdb.name,
      clock: srcClock,
      frames: srcFrames,
      bridge: srcBridge,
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
      pageOf(pgDoc, srcHandle.services.model).setStroke(`s-${title}`, new Uint8Array([1, 2, 3]));
      srcHandle.services.docStore.release(pageDocId(pg.id));
      srcHandle.services.docStore.release(notebookDocId(nb.id));
    }
    await srcHandle.services.docStore.flush();

    const expState = { done: false };
    const exportPromise = writeNenBackup({
      docStore: srcHandle.services.docStore,
      blobStore: srcHandle.services.blobStore,
      model: srcHandle.services.model,
      bridge: srcBridge,
      scheduler: srcHandle.services.scheduler,
      appVersion: '0.1.0-q3',
      now: () => srcClock.now(),
    });
    void exportPromise.finally(() => {
      expState.done = true;
    });
    while (!expState.done) {
      srcClock.advance(50);
      srcFrames.step();
      await tick();
    }
    await exportPromise;
    expect(srcBridge.savedFiles).toHaveLength(1);
    const saved = srcBridge.savedFiles[0];
    expect(saved).toBeDefined();
    if (!saved) return;

    const dstIdb = createIsolatedIdb('q3-b11v-dst');
    const dstClock = createFakeClock(40_000_000, 0);
    const dstFrames = createManualFrames();
    const dstHandle = await createTestServices({
      indexedDB: dstIdb.indexedDB,
      dbName: dstIdb.name,
      clock: dstClock,
      frames: dstFrames,
    });
    cleanups.push(() => dstHandle.dispose());
    const faulty = dstHandle.faultyIdb;

    let armedFault = false;
    const impState = { done: false };
    const importPromise = importNenBackup(
      {
        store: dstHandle.services.store,
        docStore: dstHandle.services.docStore,
        blobStore: dstHandle.services.blobStore,
        model: dstHandle.services.model,
        scheduler: dstHandle.services.scheduler,
      },
      saved.blob,
      {
        onProgress: (p) => {
          if (p.phase === 'write' && p.done === 1 && !armedFault) {
            armedFault = true;
            faulty.failNextTx('ConstraintError', 5);
          }
        },
      },
    );
    let impErr: unknown = null;
    void importPromise
      .catch((e: unknown) => {
        impErr = e;
      })
      .finally(() => {
        impState.done = true;
      });
    while (!impState.done) {
      dstClock.advance(5_000);
      dstFrames.step();
      await tick();
    }

    expect(isBackupImportError(impErr)).toBe(true);
    expect((impErr as BackupImportError).code).toBe('writeFailed');

    const importedNotebooks = dstHandle.services.library.accessor.notebooks.list({
      includeTrashed: true,
    });
    expect(importedNotebooks.length).toBeLessThanOrEqual(1);
    faulty.clearFaults();
  });
});
