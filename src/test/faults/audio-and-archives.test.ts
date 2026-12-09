import { afterEach, describe, expect, it } from 'vitest';
import type * as Y from 'yjs';
import { createAudioService } from '@/features/audio';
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
import { sha256Hex } from '@/lib/sha256';
import type { DocStore, LocalStore, StorageProblem } from '@/storage';
import {
  createFakeClock,
  createIsolatedIdb,
  createManualFrames,
  type FakeClock,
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

  it.each(['AbortError', 'QuotaExceededError'])(
    'B11v: a transient %s while notebook k+1 is written is retried, and the import ends with every notebook once, intact',
    async (errorName) => {
      const file = await exportSourceBackup();
      const problems: StorageProblem[] = [];
      const dst = await createDestination(`transient-${errorName}`, problems);
      const faulty = dst.faultyIdb;
      let pendingWhenNextDone: number | null = null;
      const run = await runImport(dst, file, dst.services.docStore, (progress) => {
        if (progress.phase !== 'write') {
          return;
        }
        if (progress.done === K) {
          faulty.failNextTx(errorName, 3);
        } else if (progress.done === K + 1) {
          pendingWhenNextDone = faulty.pendingTxFaultCount();
        }
      });
      expect(run.error).toBeNull();
      expect(run.result).toMatchObject({
        imported: SOURCE_TITLES.length,
        total: SOURCE_TITLES.length,
        cancelled: false,
      });
      // Every injected failure fired while notebook k+1 was written, and LocalStore retried it.
      expect(pendingWhenNextDone).toBe(0);
      if (errorName === 'QuotaExceededError') {
        expect(problems.map((problem) => problem.code)).toContain('storage.full');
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
    const opens = { counting: false, count: 0, pendingAfterFault: -1 };
    const docStore = new Proxy(dst.services.docStore, {
      get(target, prop, receiver): unknown {
        if (prop !== 'open') {
          return Reflect.get(target, prop, receiver) as unknown;
        }
        return async (id: DocId): Promise<Y.Doc> => {
          if (!opens.counting) {
            return target.open(id);
          }
          opens.count += 1;
          if (opens.count !== failAtOpen) {
            return target.open(id);
          }
          faulty.failNextTx('ConstraintError', 1);
          try {
            return await target.open(id);
          } finally {
            opens.pendingAfterFault = faulty.pendingTxFaultCount();
          }
        };
      },
    });
    const run = await runImport(dst, file, docStore, (progress) => {
      if (progress.phase === 'write' && progress.done === K) {
        opens.counting = true;
      }
    });
    return {
      run,
      faultFired: opens.pendingAfterFault === 0,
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
});
