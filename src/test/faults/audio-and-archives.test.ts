import { afterEach, describe, expect, it } from 'vitest';
import type * as Y from 'yjs';
import { createAudioService, type LockManagerLike } from '@/features/audio';
import {
  type BackupImportError,
  type BackupProgress,
  type ImportNenBackupResult,
  importNenBackup,
  isBackupImportError,
  writeNenBackup,
} from '@/features/export';
import { AUDIO_ORIGIN, type DocId, notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createFakeLockManager } from '@/test/audio';
import { sha256Hex } from '@/lib/sha256';
import type { DocStore, LocalStore, StorageProblem } from '@/storage';
import { listKeptPageIds, packLocalVersionDocs, putLocalVersion } from '@/storage/versions';
import { restoreLocalVersion, type VersionRestoreResult } from '@/sync/versions/restore';
import {
  createFakeClock,
  createIsolatedIdb,
  createManualFrames,
  type FakeClock,
  type FaultyIdbController,
  installUnhandledRejectionGuard,
  type ManualFrames,
} from '@/test/data';
import { createTestServices, type TestServices, type TestServicesHandle } from '@/test/services';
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

/**
 * The recording Web Lock's name prefix (`WEB_LOCK_PREFIX`, `src/features/audio/constants.ts:29`), which
 * `@/features/audio` does not export (ADR-0002 §2 import boundaries). Should production rename it, the held-lock test
 * fails instead of passing vacuously: boot recovery would then ask for a lock this test never holds.
 */
const RECORDING_LOCK_PREFIX = 'nen-audio-rec:';

/** `locks`, also recording the name of each `ifAvailable` request (boot recovery's try for a recording's lock). */
function countingLocks(locks: LockManagerLike, tries: string[]): LockManagerLike {
  return {
    request<T>(
      name: string,
      optionsOrCallback:
        | { readonly ifAvailable?: boolean; readonly mode?: 'exclusive' | 'shared' }
        | ((lock: object | null) => Promise<T>),
      callback?: (lock: object | null) => Promise<T>,
    ): Promise<T> {
      if (typeof optionsOrCallback !== 'function' && optionsOrCallback.ifAvailable === true) {
        tries.push(name);
      }
      return locks.request(name, optionsOrCallback, callback);
    },
  };
}

describe('Q3 Audio recChunks crash recovery (B8, PRD §7.2 <= 1 s loss)', () => {
  it("leaves a live tab's recChunks alone while it holds the recording's Web Lock, then, once the lock is dropped, reassembles the K 1-second chunks into one segment in order, losing <= 1 s", async () => {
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

    // Session 2: another tab still records and holds `nen-audio-rec:<id>`. Boot recovery tries the lock, is refused,
    // and must leave every chunk and the recording as they are.
    const lockName = `${RECORDING_LOCK_PREFIX}${recId}`;
    const lockManager = createFakeLockManager();
    const lockTries: string[] = [];
    const releaseLock = lockManager.holdManually(lockName);
    await tick();
    expect(lockManager.isHeld(lockName)).toBe(true);
    const framesHeld = createManualFrames();
    const handleHeld = await createTestServices({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      frames: framesHeld,
    });
    const { services: sHeld } = handleHeld;
    const heldAudio = createAudioService({
      store: sHeld.store,
      docStore: sHeld.docStore,
      blobStore: sHeld.blobStore,
      library: sHeld.library.accessor,
      model: sHeld.model,
      scheduler: sHeld.scheduler,
      clock,
      ids: sHeld.ids,
      bridge: createFakeBridge(),
      idle: { registerBlocker: () => () => undefined },
      locks: countingLocks(lockManager.locks, lockTries),
    });
    for (let step = 0; step < 200 && !lockTries.includes(lockName); step++) {
      clock.advance(250);
      framesHeld.flushAll();
      await tick();
    }
    // The same steps a healthy boot needs to seal the chunks (MB8a in the Q3 note turns this red).
    for (let step = 0; step < 40; step++) {
      clock.advance(250);
      framesHeld.flushAll();
      await tick();
    }
    expect(lockTries).toEqual([lockName]);
    expect(await countRecChunks(sHeld.store)).toBe(K);
    const nbDocHeld = await sHeld.docStore.open(notebookDocId(nb.id));
    expect(notebookOf(nbDocHeld, sHeld.model).recordings.get(recId)?.segments).toEqual([]);
    sHeld.docStore.release(notebookDocId(nb.id));
    await heldAudio.dispose();
    await handleHeld.dispose();

    // The recording tab is gone: its lock is dropped, and the next boot recovers.
    releaseLock();
    await tick();
    expect(lockManager.isHeld(lockName)).toBe(false);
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
      locks: countingLocks(lockManager.locks, lockTries),
    });
    cleanups.push(() => audio2.dispose());

    for (let step = 0; step < 200 && (await countRecChunks(s2.store)) > 0; step++) {
      clock.advance(250);
      frames2.flushAll();
      await tick();
    }
    expect(await countRecChunks(s2.store)).toBe(0);
    expect(lockTries).toEqual([lockName, lockName]);
    expect(lockManager.isHeld(lockName)).toBe(false);

    const nbDoc2 = await s2.docStore.open(notebookDocId(nb.id));
    const recoveredRec = notebookOf(nbDoc2, s2.model).recordings.get(recId);
    expect(recoveredRec).not.toBeNull();
    expect(recoveredRec?.segments).toHaveLength(1);
    const seg = recoveredRec?.segments[0];
    if (seg === undefined) {
      throw new Error('B8: no recovered segment');
    }
    // PRD §7.2: a crash loses at most the last second; here every chunk reached `recChunks`, so nothing may go.
    // (Q3 §3's `complete: false` has no field to check: `RecordingSegment`, src/model/notebook.ts, has none.)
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

    const lockManager = createFakeLockManager();
    const chunkBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9, 9]);
    await seedRecChunk(services.store, [recId, 0, 0], {
      notebookId: nb.id,
      mime: 'audio/webm',
      startMs: 0,
      durationMs: 1_000,
      createdAtMs: clock.now(),
      data: chunkBytes,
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
      locks: lockManager.locks,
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
      locks: lockManager.locks,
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
    const segment = recovered?.segments[0];
    expect(segment?.durationMs).toBe(1_000);
    const blob = segment === undefined ? null : await services.blobStore.get(segment.blob);
    const bytes = new Uint8Array((await blob?.arrayBuffer()) ?? new ArrayBuffer(0));
    expect([...bytes]).toEqual([...chunkBytes]);
    expect(await sha256Hex(bytes)).toBe(segment?.blob);
    services.docStore.release(notebookDocId(nb.id));
  }, 30_000);
});

describe('Q3 .nenbackup interruption faults (B11v)', () => {
  /** Three notebooks of two pages each; stroke `s{j}` on page `p` of notebook `n` holds the bytes `[n, p, j]`. */
  const SOURCE_TITLES = ['Backup One', 'Backup Two', 'Backup Three'];
  const PAGES_PER_NOTEBOOK = 2;
  const STROKES_PER_PAGE = 2;
  /** Notebooks complete before the fault; the fault lands while notebook `K + 1` is written. */
  const K = 1;

  /** A notebook as the library shows it: its title, then each page in order as sorted `[strokeId, bytes]` pairs. */
  interface NotebookContent {
    readonly title: string;
    readonly pages: readonly (readonly (readonly [string, readonly number[]])[])[];
  }

  interface ImportRun {
    readonly result: ImportNenBackupResult | null;
    readonly error: unknown;
  }

  function sourceContent(title: string): NotebookContent {
    const n = SOURCE_TITLES.indexOf(title) + 1;
    return {
      title,
      pages: Array.from({ length: PAGES_PER_NOTEBOOK }, (_, p) =>
        Array.from(
          { length: STROKES_PER_PAGE },
          (_, j) =>
            [`n${String(n)}-p${String(p + 1)}-s${String(j + 1)}`, [n, p + 1, j + 1]] as const,
        ),
      ),
    };
  }

  function byTitle(a: NotebookContent, b: NotebookContent): number {
    return a.title.localeCompare(b.title);
  }

  /** Settles `promise` while the fake clock and frames advance, as the app's timers and frames would. */
  async function settleWith(
    clock: FakeClock,
    frames: ManualFrames,
    promise: Promise<unknown>,
    stepMs: number,
  ): Promise<void> {
    const state = { done: false };
    void promise.then(
      () => {
        state.done = true;
      },
      () => {
        state.done = true;
      },
    );
    while (!state.done) {
      clock.advance(stepMs);
      frames.step();
      await tick();
    }
  }

  /** Writes the source notebooks on a fresh device and returns its `.nenbackup` file. */
  async function exportSourceBackup(): Promise<Blob> {
    const idb = createIsolatedIdb('q3-b11v-src');
    const clock = createFakeClock(30_000_000, 0);
    const frames = createManualFrames();
    const bridge = createFakeBridge();
    const handle = await createTestServices({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      frames,
      bridge,
    });
    cleanups.push(() => handle.dispose());
    const { services } = handle;
    for (const title of SOURCE_TITLES) {
      const nb = services.library.accessor.notebooks.create({ title });
      const nbDoc = await services.docStore.open(notebookDocId(nb.id));
      const nbAcc = notebookOf(nbDoc, services.model);
      nbAcc.ensureMeta({ notebookId: nb.id });
      for (const strokes of sourceContent(title).pages) {
        const pg = nbAcc.pages.create();
        const pgDoc = await services.docStore.open(pageDocId(pg.id));
        const page = pageOf(pgDoc, services.model);
        page.ensureMeta({ notebookId: nb.id, pageId: pg.id });
        for (const [strokeId, bytes] of strokes) {
          page.setStroke(strokeId, new Uint8Array(bytes));
        }
        services.docStore.release(pageDocId(pg.id));
      }
      services.docStore.release(notebookDocId(nb.id));
    }
    await services.docStore.flush();
    await settleWith(
      clock,
      frames,
      writeNenBackup({
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        bridge,
        scheduler: services.scheduler,
        appVersion: '0.1.0-q3',
        now: () => clock.now(),
      }),
      50,
    );
    expect(bridge.savedFiles).toHaveLength(1);
    const saved = bridge.savedFiles[0];
    if (saved === undefined) {
      throw new Error('The source backup was not saved.');
    }
    return saved.blob;
  }

  async function createDestination(
    label: string,
    problems: StorageProblem[] = [],
  ): Promise<TestServicesHandle> {
    const idb = createIsolatedIdb(`q3-b11v-${label}`);
    const handle = await createTestServices({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock: createFakeClock(40_000_000, 0),
      frames: createManualFrames(),
      onProblem: (problem) => {
        problems.push(problem);
      },
    });
    cleanups.push(() => handle.dispose());
    return handle;
  }

  async function runImport(
    dst: TestServicesHandle,
    file: Blob,
    docStore: DocStore,
    onProgress: (progress: BackupProgress) => void,
  ): Promise<ImportRun> {
    let run: ImportRun = { result: null, error: null };
    const { services } = dst;
    const promise = importNenBackup(
      {
        store: services.store,
        docStore,
        blobStore: services.blobStore,
        model: services.model,
        scheduler: services.scheduler,
      },
      file,
      { onProgress },
    ).then(
      (result) => {
        run = { result, error: null };
      },
      (error: unknown) => {
        run = { result: null, error };
      },
    );
    await settleWith(dst.clock, dst.frames, promise, 5_000);
    return run;
  }

  /** Every notebook in the library (Trash included) with its pages' strokes, sorted by title. */
  async function libraryContents(services: TestServices): Promise<NotebookContent[]> {
    const contents: NotebookContent[] = [];
    for (const entry of services.library.accessor.notebooks.list({ includeTrashed: true })) {
      const nbDoc = await services.docStore.open(notebookDocId(entry.id));
      try {
        const pages: (readonly (readonly [string, readonly number[]])[])[] = [];
        for (const pageEntry of notebookOf(nbDoc, services.model).pages.list({
          includeTrashed: true,
        })) {
          const pgDoc = await services.docStore.open(pageDocId(pageEntry.id));
          try {
            const page = pageOf(pgDoc, services.model);
            pages.push(
              page
                .strokeIds()
                .sort()
                .map((strokeId) => [strokeId, [...(page.stroke(strokeId) ?? [])]] as const),
            );
          } finally {
            services.docStore.release(pageDocId(pageEntry.id));
          }
        }
        contents.push({ title: entry.title, pages });
      } finally {
        services.docStore.release(notebookDocId(entry.id));
      }
    }
    return contents.sort(byTitle);
  }

  /** The `nb:` and `pg:` doc ids of every notebook the library lists (Trash included). */
  async function libraryDocIds(services: TestServices): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const entry of services.library.accessor.notebooks.list({ includeTrashed: true })) {
      const nbDocId = notebookDocId(entry.id);
      ids.add(nbDocId);
      const nbDoc = await services.docStore.open(nbDocId);
      try {
        for (const page of notebookOf(nbDoc, services.model).pages.list({
          includeTrashed: true,
        })) {
          ids.add(pageDocId(page.id));
        }
      } finally {
        services.docStore.release(nbDocId);
      }
    }
    return ids;
  }

  /** Every doc id with a stored snapshot or a stored op. */
  async function storedDocIds(store: LocalStore): Promise<Set<string>> {
    return store.tx(['docs', 'ops'], 'readonly', async (tx) => {
      const ids = new Set<string>();
      for (const key of await tx.objectStore('docs').getAllKeys()) {
        ids.add(key);
      }
      for (const op of await tx.objectStore('ops').getAll()) {
        ids.add(op.docId);
      }
      return ids;
    });
  }

  it('B11v control: the backup imports every notebook once, intact, with no fault', async () => {
    const file = await exportSourceBackup();
    const dst = await createDestination('control');
    const run = await runImport(dst, file, dst.services.docStore, () => undefined);
    expect(run.error).toBeNull();
    expect(run.result).toMatchObject({
      imported: SOURCE_TITLES.length,
      total: SOURCE_TITLES.length,
      cancelled: false,
    });
    expect(await libraryContents(dst.services)).toEqual(
      SOURCE_TITLES.map(sourceContent).sort(byTitle),
    );
  }, 30_000);

  /** A `DocStore` whose chosen `open` fails its record read; see `failDocRead`. */
  interface DocReadFault {
    readonly docStore: DocStore;
    /** True once the chosen `open` was reached and every failure armed for it fired. */
    readonly fired: () => boolean;
  }

  /**
   * `target` whose first `open(id)` for which `choose(id)` returns true fails its read of the `docs` record `id`
   * `times` times in a row with `errorName`. Only that one read fails, whatever else runs at the same time (background
   * compaction opens `docs+ops` transactions too, so a fault on "the next transaction" can miss the copy).
   */
  function failDocRead(
    target: DocStore,
    faulty: FaultyIdbController,
    choose: (id: DocId) => boolean,
    errorName: string,
    times: number,
  ): DocReadFault {
    const state = { armed: false };
    const docStore = new Proxy(target, {
      get(t, prop, receiver): unknown {
        if (prop !== 'open') {
          return Reflect.get(t, prop, receiver) as unknown;
        }
        return (id: DocId): Promise<Y.Doc> => {
          if (!state.armed && choose(id)) {
            state.armed = true;
            for (let n = 0; n < times; n += 1) {
              faulty.failNextGet('docs', id, errorName);
            }
          }
          return t.open(id);
        };
      },
    });
    return { docStore, fired: () => state.armed && faulty.pendingTxFaultCount() === 0 };
  }

  /** A `choose` for `failDocRead` that picks the `nth` `open` made once `counting.on` is true. */
  function nthOpenWhile(counting: { on: boolean }, nth: number): () => boolean {
    let opens = 0;
    return () => {
      if (!counting.on) {
        return false;
      }
      opens += 1;
      return opens === nth;
    };
  }

  it.each(['AbortError', 'QuotaExceededError'])(
    'B11v: a transient %s while notebook k+1 is written is retried, and the import ends with every notebook once, intact',
    async (errorName) => {
      const file = await exportSourceBackup();
      const problems: StorageProblem[] = [];
      const dst = await createDestination(`transient-${errorName}`, problems);
      const counting = { on: false };
      // Three failures in a row on the read of notebook k+1's first page doc: LocalStore retries a plain AbortError,
      // and on QuotaExceededError clears the disposable stores, retries, and reports `storage.full` when it repeats.
      const faulted = failDocRead(
        dst.services.docStore,
        dst.faultyIdb,
        nthOpenWhile(counting, 1),
        errorName,
        3,
      );
      let firedWhenNextDone = false;
      const run = await runImport(dst, file, faulted.docStore, (progress) => {
        if (progress.phase !== 'write') {
          return;
        }
        if (progress.done === K) {
          counting.on = true;
        } else if (progress.done === K + 1) {
          firedWhenNextDone = faulted.fired();
        }
      });
      expect(run.error).toBeNull();
      expect(run.result).toMatchObject({
        imported: SOURCE_TITLES.length,
        total: SOURCE_TITLES.length,
        cancelled: false,
      });
      // Every injected failure fired while notebook k+1 was written, and LocalStore retried it.
      expect(firedWhenNextDone).toBe(true);
      const codes = problems.map((problem) => problem.code);
      if (errorName === 'QuotaExceededError') {
        expect(codes).toContain('storage.full');
      } else {
        expect(codes).not.toContain('storage.full');
      }
      expect(await libraryContents(dst.services)).toEqual(
        SOURCE_TITLES.map(sourceContent).sort(byTitle),
      );
    },
    30_000,
  );

  /** What an import stopped by a ConstraintError left behind. */
  interface HardFaultRun {
    readonly run: ImportRun;
    readonly faultFired: boolean;
    readonly services: TestServices;
    /** Doc ids stored afterwards that neither existed before the import nor belong to a listed notebook. */
    readonly residue: () => Promise<string[]>;
  }

  /**
   * Imports the source backup and fails, with a non-transient ConstraintError, the read of the `failAtOpen`-th
   * `docStore.open` call made after notebook k is complete (LocalStore retries AbortError and QuotaExceededError,
   * and DocStore retries every failed commit, so only a failed read stops an import part-way).
   */
  async function importWithHardFault(failAtOpen: number): Promise<HardFaultRun> {
    const file = await exportSourceBackup();
    const dst = await createDestination(`hard-${String(failAtOpen)}`);
    const faulty = dst.faultyIdb;
    const before = await storedDocIds(dst.services.store);
    const counting = { on: false };
    const faulted = failDocRead(
      dst.services.docStore,
      faulty,
      nthOpenWhile(counting, failAtOpen),
      'ConstraintError',
      1,
    );
    const run = await runImport(dst, file, faulted.docStore, (progress) => {
      if (progress.phase === 'write' && progress.done === K) {
        counting.on = true;
      }
    });
    return {
      run,
      faultFired: faulted.fired(),
      services: dst.services,
      residue: async () => {
        // Let every queued commit land first: DocStore never drops an op it was given.
        faulty.clearFaults();
        await settleWith(dst.clock, dst.frames, dst.services.docStore.flush(), 5_000);
        const kept = await libraryDocIds(dst.services);
        return [...(await storedDocIds(dst.services.store))].filter(
          (id) => id !== 'lib' && !before.has(id) && !kept.has(id),
        );
      },
    };
  }

  /** `importNenBackup` makes this many `docStore.open` calls for notebook k+1 before its `nb:` doc's. */
  const NB_DOC_OPEN = PAGES_PER_NOTEBOOK + 1;

  it.each([
    { where: 'the first page doc of notebook k+1', failAtOpen: 1 },
    {
      where: 'the nb: doc of notebook k+1, after both its page docs were written',
      failAtOpen: NB_DOC_OPEN,
    },
  ])(
    'B11v: a ConstraintError on reading $where stops the import with writeFailed, and the library lists notebooks 1..k intact and nothing else',
    async ({ failAtOpen }) => {
      const { run, faultFired, services } = await importWithHardFault(failAtOpen);
      expect(faultFired).toBe(true);
      expect(isBackupImportError(run.error)).toBe(true);
      const error = run.error as BackupImportError;
      expect(error.code).toBe('writeFailed');
      expect(error.detail).toBe('Injected ConstraintError');
      expect(error.imported).toBe(K);
      const contents = await libraryContents(services);
      expect(contents).toHaveLength(K);
      for (const notebook of contents) {
        expect(SOURCE_TITLES).toContain(notebook.title);
        expect(notebook).toEqual(sourceContent(notebook.title));
      }
    },
    30_000,
  );

  it('B11v: a ConstraintError on reading the first page doc of notebook k+1 leaves no doc of notebook k+1 stored', async () => {
    const { run, faultFired, residue } = await importWithHardFault(1);
    expect(faultFired).toBe(true);
    expect(isBackupImportError(run.error)).toBe(true);
    expect(await residue()).toEqual([]);
  }, 30_000);

  /**
   * Finding Q3-F5 (not a loss; Q3 §3 requires that notebook k+1 leave no half-written state). `copyNotebookFromScratch`
   * writes each page doc before it opens the `nb:` doc and writes the `lib` entry last, so a failure in between
   * leaves the page docs already written stored under fresh ids that no `nb:` doc or `lib` entry lists: invisible,
   * never collected (Repair's orphan scan only takes pages of a notebook with a purge tombstone), and, unverified,
   * uploaded by the next sync. Flip to `it` once an interrupted copy removes what it wrote.
   */
  it.fails(
    'Q3-F5: a ConstraintError on reading the nb: doc of notebook k+1 leaves its two written page docs stored',
    async () => {
      const { run, faultFired, residue } = await importWithHardFault(NB_DOC_OPEN);
      if (!faultFired || !isBackupImportError(run.error)) {
        // A broken setup must not pass as the finding: `it.fails` fails when the body does not throw.
        return;
      }
      expect(await residue()).toEqual([]);
    },
    30_000,
  );

  // --- "Restore as copy" of a local version (Q3 §3). It writes through the same `copyNotebookFromScratch`. ---

  const VERSIONED_TITLE = 'Versioned';
  const VERSION_ID = 'q3-version';

  /** The versioned notebook's content: stroke `v-p{p}-s{j}` holds `[9, p, j]`; `later` adds the stroke written after. */
  function versionedContent(title: string, later: boolean): NotebookContent {
    return {
      title,
      pages: Array.from({ length: PAGES_PER_NOTEBOOK }, (_, p) => {
        const strokes: (readonly [string, readonly number[]])[] = Array.from(
          { length: STROKES_PER_PAGE },
          (_, j) => [`v-p${String(p + 1)}-s${String(j + 1)}`, [9, p + 1, j + 1]] as const,
        );
        if (later && p === 0) {
          strokes.push(['v-z-later', [9, 9, 9]]);
        }
        return strokes;
      }),
    };
  }

  interface VersionedSetup {
    readonly dst: TestServicesHandle;
    readonly notebookId: string;
    /** Doc ids stored once the version row exists and the later stroke is written. */
    readonly before: Set<string>;
  }

  /**
   * A device with one notebook (two pages of two strokes), a `versions` row of it taken the way local versions take
   * one, and a stroke written after the version, so the copy (the version) and the original differ.
   */
  async function createVersionedNotebook(label: string): Promise<VersionedSetup> {
    const dst = await createDestination(`version-${label}`);
    const { services } = dst;
    const entry = services.library.accessor.notebooks.create({ title: VERSIONED_TITLE });
    const nbDocId = notebookDocId(entry.id);
    const nbDoc = await services.docStore.open(nbDocId);
    const nbAcc = notebookOf(nbDoc, services.model);
    nbAcc.ensureMeta({ notebookId: entry.id });
    const pageIds: string[] = [];
    for (const strokes of versionedContent(VERSIONED_TITLE, false).pages) {
      const pg = nbAcc.pages.create();
      pageIds.push(pg.id);
      const pgDoc = await services.docStore.open(pageDocId(pg.id));
      const page = pageOf(pgDoc, services.model);
      page.ensureMeta({ notebookId: entry.id, pageId: pg.id });
      for (const [strokeId, bytes] of strokes) {
        page.setStroke(strokeId, new Uint8Array(bytes));
      }
      services.docStore.release(pageDocId(pg.id));
    }
    await services.docStore.flush();
    const states: [DocId, Uint8Array][] = [[nbDocId, await services.docStore.exportState(nbDocId)]];
    for (const pageId of listKeptPageIds(nbDoc, services.model)) {
      states.push([pageDocId(pageId), await services.docStore.exportState(pageDocId(pageId))]);
    }
    services.docStore.release(nbDocId);
    const packed = await packLocalVersionDocs(states);
    await putLocalVersion(services.store, {
      notebookId: entry.id,
      versionId: VERSION_ID,
      createdAt: dst.clock.now(),
      deviceId: services.deviceId,
      deviceName: 'Q3 device',
      title: VERSIONED_TITLE,
      docIndex: packed.docIndex,
      docs: packed.docs,
      blobs: [],
      editedAt: null,
    });
    const firstPageId = pageIds[0];
    if (firstPageId === undefined) {
      throw new Error('The versioned notebook has no page.');
    }
    const laterDoc = await services.docStore.open(pageDocId(firstPageId));
    pageOf(laterDoc, services.model).setStroke('v-z-later', new Uint8Array([9, 9, 9]));
    services.docStore.release(pageDocId(firstPageId));
    await services.docStore.flush();
    return { dst, notebookId: entry.id, before: await storedDocIds(services.store) };
  }

  interface RestoreRun {
    readonly result: VersionRestoreResult | null;
    readonly error: unknown;
  }

  /** Runs `restoreLocalVersion` of the setup's version through the given `store` and `docStore`. */
  async function runRestore(
    setup: VersionedSetup,
    store: LocalStore,
    docStore: DocStore,
  ): Promise<RestoreRun> {
    const { services } = setup.dst;
    let run: RestoreRun = { result: null, error: null };
    const promise = restoreLocalVersion(
      {
        store,
        docStore,
        blobStore: services.blobStore,
        model: services.model,
        scheduler: services.scheduler,
        restoredTitle: (title) => `${title} (restored)`,
      },
      setup.notebookId,
      VERSION_ID,
    ).then(
      (result) => {
        run = { result, error: null };
      },
      (error: unknown) => {
        run = { result: null, error };
      },
    );
    await settleWith(setup.dst.clock, setup.dst.frames, promise, 5_000);
    return run;
  }

  /** A `choose` for `failDocRead`: the copy's first page doc (the restore opens no other `pg:` doc). */
  const isPageDoc = (id: DocId): boolean => id.startsWith('pg:');

  /** Doc ids stored now (after every queued commit landed) that were not stored before and no listed notebook has. */
  async function restoreResidue(setup: VersionedSetup): Promise<string[]> {
    const { dst } = setup;
    dst.faultyIdb.clearFaults();
    await settleWith(dst.clock, dst.frames, dst.services.docStore.flush(), 5_000);
    const kept = await libraryDocIds(dst.services);
    return [...(await storedDocIds(dst.services.store))].filter(
      (id) => id !== 'lib' && !setup.before.has(id) && !kept.has(id),
    );
  }

  it.each(['AbortError', 'QuotaExceededError'])(
    'B11v version restore: a transient %s while the copy is written is retried; the copy holds the version and the original is untouched',
    async (errorName) => {
      const setup = await createVersionedNotebook(`transient-${errorName}`);
      const { services, faultyIdb } = setup.dst;
      const faulted = failDocRead(services.docStore, faultyIdb, isPageDoc, errorName, 3);
      const run = await runRestore(setup, services.store, faulted.docStore);
      expect(run.error).toBeNull();
      expect(run.result?.title).toBe(`${VERSIONED_TITLE} (restored)`);
      expect(faulted.fired()).toBe(true);
      expect(await libraryContents(services)).toEqual([
        versionedContent(VERSIONED_TITLE, true),
        versionedContent(`${VERSIONED_TITLE} (restored)`, false),
      ]);
    },
    30_000,
  );

  it('B11v version restore: a ConstraintError on reading the version row writes nothing and leaves the original intact', async () => {
    const setup = await createVersionedNotebook('row-read');
    const { services, faultyIdb } = setup.dst;
    const armed = { fired: false };
    // Arms the failure when the restore opens its `versions` read, for a readonly `versions` transaction only.
    const store = new Proxy(services.store, {
      get(target, prop, receiver): unknown {
        const value = Reflect.get(target, prop, receiver) as unknown;
        if (prop !== 'tx' || typeof value !== 'function') {
          return value;
        }
        return (names: readonly string[], ...rest: unknown[]): unknown => {
          if (!armed.fired && names.includes('versions')) {
            armed.fired = true;
            faultyIdb.failNextTxOn(['versions'], 'readonly', 'ConstraintError', 1);
          }
          return (value as (...args: unknown[]) => unknown).call(target, names, ...rest);
        };
      },
    });
    const run = await runRestore(setup, store, services.docStore);
    expect(armed.fired).toBe(true);
    expect(faultyIdb.pendingTxFaultCount()).toBe(0);
    expect(run.error).toBeInstanceOf(DOMException);
    expect((run.error as DOMException).name).toBe('ConstraintError');
    expect(await libraryContents(services)).toEqual([versionedContent(VERSIONED_TITLE, true)]);
    expect(await restoreResidue(setup)).toEqual([]);
  }, 30_000);

  it('B11v version restore: a ConstraintError on reading the first page doc of the copy writes nothing and leaves the original intact', async () => {
    const setup = await createVersionedNotebook('page-read');
    const { services, faultyIdb } = setup.dst;
    const faulted = failDocRead(services.docStore, faultyIdb, isPageDoc, 'ConstraintError', 1);
    const run = await runRestore(setup, services.store, faulted.docStore);
    expect(faulted.fired()).toBe(true);
    expect(run.error).toBeInstanceOf(DOMException);
    expect((run.error as DOMException).name).toBe('ConstraintError');
    expect(await libraryContents(services)).toEqual([versionedContent(VERSIONED_TITLE, true)]);
    expect(await restoreResidue(setup)).toEqual([]);
  }, 30_000);

  /** Q3-F5 on the version-restore path: the copy's page docs stay stored when reading its `nb:` doc fails. */
  it.fails(
    'Q3-F5 (version restore): a ConstraintError on reading the nb: doc of the copy leaves its two written page docs stored',
    async () => {
      const setup = await createVersionedNotebook('nb-read');
      const { services, faultyIdb } = setup.dst;
      const original = notebookDocId(setup.notebookId);
      const faulted = failDocRead(
        services.docStore,
        faultyIdb,
        (id) => id.startsWith('nb:') && id !== original,
        'ConstraintError',
        1,
      );
      const run = await runRestore(setup, services.store, faulted.docStore);
      if (!faulted.fired() || run.error === null) {
        // A broken setup must not pass as the finding: `it.fails` fails when the body does not throw.
        return;
      }
      expect(await libraryContents(services)).toEqual([versionedContent(VERSIONED_TITLE, true)]);
      expect(await restoreResidue(setup)).toEqual([]);
    },
    30_000,
  );
});
