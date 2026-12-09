/**
 * B7 fix round 1 (docs/notes/B7-review.md #1): the pending-import journal. A failed, cancelled or interrupted import
 * leaves nothing behind: no `nb:` doc without a library entry (what ADR-0003 §10's orphan rule re-links as "Recovered
 * notebook"), an entry that is purged, a journal that is empty and a PDF blob that blob GC collects. Faults are injected
 * at every step of `writePdfNotebook` (the journal write, the doc's open, each batch of 25 pages, both flushes, the
 * library entry, the journal's removal), as a thrown error and as a reload. `deleteForever` here is a stand-in with the
 * steps of compose's `deleteFromTrash` (this layer may not import `src/app`): `compose.b7.pendingImports.test.ts` and the
 * E2E row drive the real one, and `importFaults.test.ts` checks Drive and a second device.
 */
import * as pdfjsNode from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Task } from '@/lib/scheduler';
import {
  isPurgeValid,
  isTrashed,
  notebookDocId,
  notebookOf,
  type NotebookEntry,
  type TrashItem,
} from '@/model';
import type { LocalStore } from '@/storage';
import { runBlobGc } from '@/storage/blobGc';
import { purgeLocal } from '@/storage/purge';
import { createFakeLockManager } from '@/test/audio';
import { createFakeClock, createIsolatedIdb, type FakeClock } from '@/test/data';
import { getNodeFs, getNodePath } from '@/test/nodeFs';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { createPdfHostStore } from './hostStore';
import { importDefaults, importPdfFiles, writePdfNotebook, type PdfLibraryDeps } from './import';
import {
  interruptedImportsToast,
  sweepPendingImports,
  type PendingImportSweepDeps,
} from './importSweep';
import { pageOrders } from './orders';
import { closeAllDocsForTests, configurePdfjs, setPdfjsForTests } from './pdfjs';
import {
  discardPendingImport,
  IMPORT_LOCK_PREFIX,
  JOURNAL_LOCK,
  parsePendingImports,
  pendingImportJournal,
  PENDING_IMPORTS_KEY,
  type DeleteForever,
  type PdfLockManager,
  type PendingImportServices,
  type PendingPdfImport,
} from './pendingImports';
import { preflightPdf, type Preflight } from './preflight';

type Services = TestServicesHandle['services'];

const fs = getNodeFs() as unknown as { readFileSync(path: string): Uint8Array };
const path = getNodePath();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FAULT = 'injected fault';
const HUNDRED = 'Hundred pages.pdf';

function fixture(name: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(fs.readFileSync(path.resolve('e2e/fixtures/pdf', name)));
}

function fileOf(name: string, as = name): File {
  return new File([fixture(name)], as, { type: 'application/pdf' });
}

/**
 * The device store's write of the journal key (`src/app/services/device/store.ts`: the raw `prefs` row, deleted when
 * empty). `createTestServices`' device store keeps values in memory, so the journal gets this one.
 */
function prefsDevice(store: Pick<LocalStore, 'tx'>): PendingImportServices['device'] {
  return {
    set: (key, value) =>
      store.tx(['prefs'], 'readwrite', async (tx) => {
        if (value.length === 0) await tx.objectStore('prefs').delete(key);
        else await tx.objectStore('prefs').put([...value], key);
      }),
  };
}

function journalRow(services: Services): Promise<unknown> {
  return services.store.tx(['prefs'], 'readonly', (tx) =>
    tx.objectStore('prefs').get(PENDING_IMPORTS_KEY),
  );
}

async function hasDocRows(services: Services, notebookId: string): Promise<boolean> {
  const docId = notebookDocId(notebookId);
  return services.store.tx(['docs', 'ops'], 'readonly', async (tx) => {
    if ((await tx.objectStore('docs').get(docId)) !== undefined) return true;
    return (await tx.objectStore('ops').getAll()).some((op) => op.docId === docId);
  });
}

/** The stored notebook docs that no library entry (live, trashed or purged) knows: what the orphan rule re-links. */
async function unlistedNotebookDocs(services: Services): Promise<string[]> {
  const docIds = await services.store.tx(['docs', 'ops'], 'readonly', async (tx) => {
    const ids = new Set<string>();
    for (const key of await tx.objectStore('docs').getAllKeys()) ids.add(key);
    for (const op of await tx.objectStore('ops').getAll()) ids.add(op.docId);
    return [...ids];
  });
  return docIds.filter(
    (docId) =>
      docId.startsWith('nb:') && services.library.accessor.notebooks.get(docId.slice(3)) === null,
  );
}

/**
 * The steps of compose's `deleteFromTrash` (`src/app/library/trash.ts`): only the deletion that was confirmed (the
 * entry is still trashed at the same time), marked purged and flushed, then the notebook's local data purged.
 */
function trashDelete(services: Services): { deleteForever: DeleteForever; calls: TrashItem[] } {
  const calls: TrashItem[] = [];
  const deleteForever: DeleteForever = async (item) => {
    calls.push(item);
    const current = services.library.accessor.notebooks.get(item.id);
    if (
      current === null ||
      !isTrashed(current) ||
      current.deletedAt?.ms !== item.entry.deletedAt?.ms ||
      current.deletedAt?.counter !== item.entry.deletedAt?.counter
    ) {
      return;
    }
    services.library.accessor.markPurged(item);
    await services.docStore.flush();
    await purgeLocal(
      { store: services.store, docStore: services.docStore, model: services.model },
      { kind: 'notebook', notebookId: item.id },
    );
  };
  return { deleteForever, calls };
}

const unusedDelete: DeleteForever = () =>
  Promise.reject(new Error('deleteForever was not expected'));

/** Blob GC past the 24 h touch grace and then the 30 days unreferenced: the hashes it deleted. */
async function collectBlobs(handle: TestServicesHandle): Promise<string[]> {
  const { services, clock, frames } = handle;
  const pump = setInterval(() => {
    frames.flushAll();
  }, 5);
  try {
    const run = () =>
      runBlobGc({
        store: services.store,
        docs: services.docStore,
        scheduler: services.scheduler,
        clock,
      });
    clock.advance(25 * HOUR);
    const first = await run();
    clock.advance(31 * DAY);
    const second = await run();
    return [...first.deletedHashes, ...second.deletedHashes];
  } finally {
    clearInterval(pump);
  }
}

type FaultPoint =
  | 'journal'
  | 'open'
  | 'slice:1'
  | 'slice:2'
  | 'slice:3'
  | 'slice:4'
  | 'flush'
  | 'create'
  | 'publish-flush'
  | 'journal-remove';

interface Fault {
  readonly at: FaultPoint;
  /** `throw`: the step fails. `hang`: the step never happens (the tab is gone). `pause`: it waits for `resume()`. */
  readonly mode: 'throw' | 'hang' | 'pause';
}

interface ImportRig {
  readonly deps: PdfLibraryDeps;
  /** The ids the import minted: the notebook's. */
  readonly minted: string[];
  /** Resolves when the import reaches the fault. */
  readonly reached: Promise<void>;
  resume(): void;
}

/** `writePdfNotebook`'s deps over real test services, with one fault at a named step. */
function importRig(
  handle: TestServicesHandle,
  options: {
    readonly fault?: Fault;
    readonly locks?: PdfLockManager | null;
    readonly onSlice?: (slice: number) => void;
  } = {},
): ImportRig {
  const { services } = handle;
  const { fault } = options;
  const minted: string[] = [];
  let markReached = (): void => undefined;
  const reached = new Promise<void>((resolve) => {
    markReached = resolve;
  });
  let resume = (): void => undefined;
  const resumed = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const at = <T>(point: FaultPoint | null, run: () => Promise<T>): Promise<T> => {
    if (point === null || fault?.at !== point) return run();
    markReached();
    if (fault.mode === 'throw') return Promise.reject(new Error(FAULT));
    if (fault.mode === 'hang') return new Promise<T>(() => undefined);
    return resumed.then(run);
  };
  const device = prefsDevice(services.store);
  let sets = 0;
  let flushes = 0;
  let creates = 0;
  const accessor = services.library.accessor;
  const deps: PdfLibraryDeps = {
    store: services.store,
    device: {
      set: (key, value) => {
        sets += 1;
        const point = sets === 1 ? 'journal' : sets === 2 ? 'journal-remove' : null;
        return at(point, () => device.set(key, value));
      },
    },
    locks: options.locks ?? null,
    bridge: services.bridge,
    blobStore: services.blobStore,
    docStore: {
      open: (id) => at('open', () => services.docStore.open(id)),
      release: (id) => {
        services.docStore.release(id);
      },
      flush: async () => {
        flushes += 1;
        if (flushes > 1) {
          await at(flushes === 2 ? 'publish-flush' : null, () => services.docStore.flush());
          return;
        }
        await at('flush', () => services.docStore.flush());
        // A reload (or a pause) between the pages' flush and the library entry; a thrown `create` is below.
        if (fault?.mode !== 'throw') await at('create', () => Promise.resolve());
      },
    },
    model: services.model,
    ids: {
      newId: () => {
        const id = services.ids.newId();
        minted.push(id);
        return id;
      },
    },
    scheduler: {
      async enqueue(task: Task, signal?: AbortSignal) {
        for (let slice = 1; ; slice += 1) {
          await Promise.resolve();
          if (signal?.aborted === true) {
            throw new DOMException('The operation was aborted.', 'AbortError');
          }
          await at(`slice:${String(slice)}` as FaultPoint, () => Promise.resolve());
          const more = task.run({ timeRemaining: () => 8 });
          options.onSlice?.(slice);
          if (!more) return;
        }
      },
    },
    idle: services.idle,
    library: {
      accessor: new Proxy(accessor, {
        get(target, key, receiver): unknown {
          if (key === 'create') {
            return (...args: Parameters<typeof accessor.create>) => {
              creates += 1;
              if (creates === 1 && fault?.at === 'create' && fault.mode === 'throw') {
                markReached();
                throw new Error(FAULT);
              }
              return target.create(...args);
            };
          }
          return Reflect.get(target, key, receiver) as unknown;
        },
      }),
    },
    prefs: services.prefs,
  };
  return { deps, minted, reached, resume };
}

function sweepServices(services: Services): PendingImportSweepDeps['services'] {
  return {
    store: services.store,
    device: prefsDevice(services.store),
    library: services.library,
    model: services.model,
  };
}

function entryOf(services: Services, id: string): NotebookEntry | null {
  return services.library.accessor.notebooks.get(id);
}

async function freshServices(clock?: FakeClock): Promise<TestServicesHandle> {
  const idb = createIsolatedIdb();
  return createTestServices({
    indexedDB: idb.indexedDB,
    dbName: idb.name,
    ...(clock === undefined ? {} : { clock }),
  });
}

/** A journalled notebook doc left by an earlier session (no handle open), optionally with a library entry. */
async function seedLeftover(
  services: Services,
  filename: string,
  extra: Partial<PendingPdfImport> = {},
): Promise<string> {
  const id = services.ids.newId();
  await pendingImportJournal(
    { store: services.store, device: prefsDevice(services.store) },
    null,
  ).put({ notebookId: id, filename, startedAt: services.clock.now(), ...extra });
  const docId = notebookDocId(id);
  const doc = await services.docStore.open(docId);
  const nb = notebookOf(doc, services.model);
  nb.ensureMeta(
    { notebookId: id, defaults: importDefaults({ get: () => undefined }, { w: 612, h: 792 }) },
    'local',
  );
  nb.pages.create({ order: pageOrders(null, null, 1)[0] ?? '', size: { w: 612, h: 792 } }, 'local');
  services.docStore.release(docId);
  await services.docStore.flush();
  return id;
}

let hundred: Preflight;
let links: Preflight;

beforeAll(async () => {
  setPdfjsForTests(pdfjsNode);
  configurePdfjs({ assetBase: `${path.resolve('node_modules/pdfjs-dist')}/` });
  hundred = await preflightPdf(fileOf('hundred.pdf', HUNDRED), HUNDRED);
  links = await preflightPdf(fileOf('links.pdf'), 'links.pdf');
});

afterAll(() => {
  hundred.lease.release();
  links.lease.release();
  closeAllDocsForTests();
  setPdfjsForTests(null);
});

function writeOptions(filename: string, deleteForever: DeleteForever, signal?: AbortSignal) {
  return {
    folderId: null,
    title: filename.replace(/\.pdf$/u, ''),
    filename,
    deleteForever,
    ...(signal === undefined ? {} : { signal }),
  };
}

/** Imports links.pdf completely: the notebook no fault may touch. */
async function importOther(handle: TestServicesHandle): Promise<string> {
  return writePdfNotebook(importRig(handle).deps, links, writeOptions('links.pdf', unusedDelete));
}

async function expectOtherIntact(services: Services, other: string): Promise<void> {
  const entry = entryOf(services, other);
  expect(entry).toMatchObject({ title: 'links', pageCount: 3 });
  expect(isTrashed(entry)).toBe(false);
  expect(await hasDocRows(services, other)).toBe(true);
}

describe('parsePendingImports', () => {
  it('keeps one well-formed entry per notebook id, in stored order', () => {
    const id = 'nb00000000000001';
    const other = 'nb00000000000002';
    expect(parsePendingImports(undefined)).toEqual([]);
    expect(parsePendingImports({ notebookId: id })).toEqual([]);
    expect(
      parsePendingImports([
        { notebookId: id, filename: 'a.pdf', startedAt: 1 },
        { notebookId: id, filename: 'again.pdf', startedAt: 2 },
        { notebookId: 'not an id', filename: 'b.pdf', startedAt: 3 },
        { notebookId: other, filename: 7, startedAt: 4 },
        { notebookId: other, filename: 'c.pdf', startedAt: Number.NaN },
        null,
        'x',
        { notebookId: other, filename: 'x'.repeat(300), startedAt: 5, discarding: true },
      ]),
    ).toEqual([
      { notebookId: id, filename: 'a.pdf', startedAt: 1 },
      { notebookId: other, filename: 'x'.repeat(255), startedAt: 5, discarding: true },
    ]);
    expect(
      parsePendingImports([{ notebookId: id, filename: 'a.pdf', startedAt: 1, discarding: 'yes' }]),
    ).toEqual([{ notebookId: id, filename: 'a.pdf', startedAt: 1 }]);
  });
});

describe('pendingImportJournal', () => {
  it('adds, replaces and removes entries, and deletes the row once it is empty', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const journal = pendingImportJournal(
        { store: services.store, device: prefsDevice(services.store) },
        null,
      );
      const a = { notebookId: 'nb00000000000001', filename: 'a.pdf', startedAt: 1 };
      const b = { notebookId: 'nb00000000000002', filename: 'b.pdf', startedAt: 2 };
      await journal.put(a);
      await journal.put(b);
      await journal.put({ ...a, discarding: true });
      expect(await journal.read()).toEqual([b, { ...a, discarding: true }]);
      await journal.remove(b.notebookId);
      await journal.remove('nb00000000000009');
      expect(await journalRow(services)).toEqual([{ ...a, discarding: true }]);
      await journal.remove(a.notebookId);
      expect(await journalRow(services)).toBeUndefined();
    } finally {
      await handle.dispose();
    }
  });

  it('rejects with a storage error when a write does not read back (the device store only reports it)', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const real = prefsDevice(services.store);
      let drop = false;
      const journal = pendingImportJournal(
        {
          store: services.store,
          device: { set: (key, value) => (drop ? Promise.resolve() : real.set(key, value)) },
        },
        null,
      );
      const a = { notebookId: 'nb00000000000001', filename: 'a.pdf', startedAt: 1 };
      drop = true;
      await expect(journal.put(a)).rejects.toMatchObject({ code: 'storage' });
      drop = false;
      await journal.put(a);
      drop = true;
      await expect(journal.remove(a.notebookId)).rejects.toMatchObject({ code: 'storage' });
      expect(await journal.read()).toEqual([a]);
    } finally {
      await handle.dispose();
    }
  });

  it('serialises the read-modify-write under one Web Lock, so concurrent imports keep both entries', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const lockManager = createFakeLockManager();
      const real = prefsDevice(services.store);
      const heldDuringWrite: boolean[] = [];
      const journal = pendingImportJournal(
        {
          store: services.store,
          device: {
            set: async (key, value) => {
              heldDuringWrite.push(lockManager.isHeld(JOURNAL_LOCK));
              await new Promise((resolve) => setTimeout(resolve, 5));
              await real.set(key, value);
            },
          },
        },
        lockManager.locks,
      );
      const a = { notebookId: 'nb00000000000001', filename: 'a.pdf', startedAt: 1 };
      const b = { notebookId: 'nb00000000000002', filename: 'b.pdf', startedAt: 2 };
      await Promise.all([journal.put(a), journal.put(b)]);
      expect(await journal.read()).toEqual([a, b]);
      await Promise.all([journal.remove(a.notebookId), journal.remove(b.notebookId)]);
      expect(await journalRow(services)).toBeUndefined();
      expect(heldDuringWrite).toEqual([true, true, true, true]);
    } finally {
      await handle.dispose();
    }
  });
});

describe('writePdfNotebook when a step fails', () => {
  const removedCases: readonly FaultPoint[] = [
    'slice:1',
    'slice:2',
    'slice:3',
    'slice:4',
    'flush',
    'create',
  ];

  it.each(removedCases)(
    'deletes the notebook for good when %s fails, and touches no other notebook',
    async (point) => {
      const handle = await freshServices();
      try {
        const { services } = handle;
        const other = await importOther(handle);
        const rig = importRig(handle, { fault: { at: point, mode: 'throw' } });
        const { deleteForever, calls } = trashDelete(services);
        await expect(
          writePdfNotebook(rig.deps, hundred, writeOptions(HUNDRED, deleteForever)),
        ).rejects.toThrow(FAULT);
        const id = rig.minted[0] ?? '';
        expect(rig.minted).toHaveLength(1);
        // Deleted through the Trash's permanent delete: created, trashed, then purged.
        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatchObject({ kind: 'notebook', id, entry: { id, title: HUNDRED } });
        expect(isTrashed(calls[0]?.entry)).toBe(true);
        expect(isPurgeValid(entryOf(services, id))).toBe(true);
        expect(await hasDocRows(services, id)).toBe(false);
        expect(await unlistedNotebookDocs(services)).toEqual([]);
        expect(await journalRow(services)).toBeUndefined();
        expect(services.docStore.isOpen(notebookDocId(id))).toBe(false);
        await expectOtherIntact(services, other);
      } finally {
        await handle.dispose();
      }
    },
  );

  it.each(['journal', 'open'] as const)(
    'writes no doc and leaves an empty journal when the %s step fails',
    async (point) => {
      const handle = await freshServices();
      try {
        const { services } = handle;
        const rig = importRig(handle, { fault: { at: point, mode: 'throw' } });
        await expect(
          writePdfNotebook(rig.deps, hundred, writeOptions(HUNDRED, unusedDelete)),
        ).rejects.toThrow(FAULT);
        const id = rig.minted[0] ?? '';
        expect(entryOf(services, id)).toBeNull();
        expect(await hasDocRows(services, id)).toBe(false);
        expect(await journalRow(services)).toBeUndefined();
      } finally {
        await handle.dispose();
      }
    },
  );

  it('keeps the published notebook when only its second flush or the journal removal fails', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const flushRig = importRig(handle, { fault: { at: 'publish-flush', mode: 'throw' } });
      const flushed = await writePdfNotebook(
        flushRig.deps,
        hundred,
        writeOptions(HUNDRED, unusedDelete),
      );
      expect(entryOf(services, flushed)).toMatchObject({ pageCount: 100 });
      expect(await journalRow(services)).toBeUndefined();

      const removeRig = importRig(handle, { fault: { at: 'journal-remove', mode: 'throw' } });
      const kept = await writePdfNotebook(
        removeRig.deps,
        hundred,
        writeOptions(HUNDRED, unusedDelete),
      );
      expect(parsePendingImports(await journalRow(services))).toEqual([
        expect.objectContaining({ notebookId: kept }),
      ]);
      // The next launch only drops the journal entry: the Library lists the notebook.
      const showToast = vi.fn();
      await expect(
        sweepPendingImports({
          services: sweepServices(services),
          locks: null,
          deleteForever: unusedDelete,
          showToast,
        }),
      ).resolves.toEqual([]);
      expect(showToast).not.toHaveBeenCalled();
      expect(await journalRow(services)).toBeUndefined();
      expect(entryOf(services, kept)).toMatchObject({ pageCount: 100 });
      expect(isTrashed(entryOf(services, kept))).toBe(false);
    } finally {
      await handle.dispose();
    }
  });

  it('leaves the journal entry for the next launch when the delete fails, and that launch finishes it', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const rig = importRig(handle, { fault: { at: 'slice:2', mode: 'throw' } });
      const refused = vi.fn(() => Promise.reject(new Error('the delete failed')));
      await expect(
        writePdfNotebook(rig.deps, hundred, writeOptions(HUNDRED, refused)),
      ).rejects.toThrow(FAULT);
      const id = rig.minted[0] ?? '';
      expect(refused).toHaveBeenCalledTimes(1);
      expect(parsePendingImports(await journalRow(services))).toEqual([
        expect.objectContaining({ notebookId: id, discarding: true }),
      ]);
      expect(isTrashed(entryOf(services, id))).toBe(true);

      const { deleteForever } = trashDelete(services);
      const showToast = vi.fn();
      await expect(
        sweepPendingImports({
          services: sweepServices(services),
          locks: null,
          deleteForever,
          showToast,
        }),
      ).resolves.toEqual([HUNDRED]);
      expect(showToast).toHaveBeenCalledWith({
        key: 'state.pdfImportInterrupted',
        params: { name: HUNDRED },
      });
      expect(isPurgeValid(entryOf(services, id))).toBe(true);
      expect(await hasDocRows(services, id)).toBe(false);
      expect(await journalRow(services)).toBeUndefined();
    } finally {
      await handle.dispose();
    }
  });
});

describe('cancelling an import', () => {
  it.each(['the progress pill’s Cancel', 'the request’s signal'] as const)(
    '%s removes the notebook being written, skips the other files and opens nothing',
    async (how) => {
      const handle = await freshServices();
      try {
        const { services } = handle;
        const host = createPdfHostStore();
        const controller = new AbortController();
        const rig = importRig(handle, {
          onSlice: (slice) => {
            if (slice !== 2) return;
            if (how === 'the request’s signal') controller.abort();
            else host.get().progress?.cancel?.();
          },
        });
        const { deleteForever, calls } = trashDelete(services);
        const open = vi.fn();
        const ids = await importPdfFiles(
          rig.deps,
          [fileOf('hundred.pdf', HUNDRED), fileOf('links.pdf')],
          { folderId: null, open, host, deleteForever, signal: controller.signal },
          'Untitled',
        );
        expect(ids).toEqual([]);
        expect(open).not.toHaveBeenCalled();
        // No error notice for a cancel, and the progress pill is gone.
        expect(host.get()).toEqual({ password: null, progress: null, error: null });
        // links.pdf never started.
        expect(rig.minted).toHaveLength(1);
        const id = rig.minted[0] ?? '';
        expect(calls).toHaveLength(1);
        expect(isPurgeValid(entryOf(services, id))).toBe(true);
        expect(await hasDocRows(services, id)).toBe(false);
        expect(await unlistedNotebookDocs(services)).toEqual([]);
        expect(await journalRow(services)).toBeUndefined();
      } finally {
        await handle.dispose();
      }
    },
  );

  it('removes the notebook when the cancel lands after the pages are durable, before the library entry', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const controller = new AbortController();
      const rig = importRig(handle, { fault: { at: 'create', mode: 'pause' } });
      const { deleteForever } = trashDelete(services);
      const running = writePdfNotebook(
        rig.deps,
        hundred,
        writeOptions(HUNDRED, deleteForever, controller.signal),
      );
      await rig.reached;
      controller.abort();
      rig.resume();
      await expect(running).rejects.toMatchObject({ code: 'cancelled' });
      const id = rig.minted[0] ?? '';
      expect(isPurgeValid(entryOf(services, id))).toBe(true);
      expect(await hasDocRows(services, id)).toBe(false);
      expect(await journalRow(services)).toBeUndefined();
    } finally {
      await handle.dispose();
    }
  });
});

describe('a reload during an import', () => {
  const cases: readonly (readonly [FaultPoint, 'none' | 'removed' | 'listed'])[] = [
    ['journal', 'none'],
    ['open', 'removed'],
    ['slice:1', 'removed'],
    ['slice:2', 'removed'],
    ['slice:3', 'removed'],
    ['slice:4', 'removed'],
    ['create', 'removed'],
    ['publish-flush', 'listed'],
    ['journal-remove', 'listed'],
  ];

  it.each(cases)(
    'before the %s step: the next launch leaves nothing to re-link (%s)',
    async (point, outcome) => {
      const idb = createIsolatedIdb();
      const clock = createFakeClock();
      const open = () => createTestServices({ indexedDB: idb.indexedDB, dbName: idb.name, clock });
      const first = await open();
      let other: string;
      let id: string;
      try {
        other = await importOther(first);
        const rig = importRig(first, { fault: { at: point, mode: 'hang' } });
        void writePdfNotebook(rig.deps, hundred, writeOptions(HUNDRED, unusedDelete));
        await rig.reached;
        id = rig.minted[0] ?? '';
        // Whatever was written reaches the disk before the tab goes.
        await first.services.docStore.flush();
      } finally {
        await first.dispose();
      }

      const second = await open();
      try {
        const { services } = second;
        const { deleteForever, calls } = trashDelete(services);
        const showToast = vi.fn();
        const removed = await sweepPendingImports({
          services: sweepServices(services),
          locks: null,
          deleteForever,
          showToast,
        });
        expect(await journalRow(services)).toBeUndefined();
        expect(await unlistedNotebookDocs(services)).toEqual([]);
        await expectOtherIntact(services, other);
        if (outcome === 'removed') {
          expect(removed).toEqual([HUNDRED]);
          expect(showToast).toHaveBeenCalledTimes(1);
          expect(showToast).toHaveBeenCalledWith({
            key: 'state.pdfImportInterrupted',
            params: { name: HUNDRED },
          });
          expect(calls).toHaveLength(1);
          expect(isPurgeValid(entryOf(services, id))).toBe(true);
          expect(await hasDocRows(services, id)).toBe(false);
        } else {
          expect(removed).toEqual([]);
          expect(showToast).not.toHaveBeenCalled();
          expect(calls).toEqual([]);
        }
        if (outcome === 'none') {
          expect(entryOf(services, id)).toBeNull();
          expect(await hasDocRows(services, id)).toBe(false);
        }
        if (outcome === 'listed') {
          expect(entryOf(services, id)).toMatchObject({ pageCount: 100 });
          expect(isTrashed(entryOf(services, id))).toBe(false);
        }
        if (point === 'slice:3') {
          // The PDF's blob is no longer referenced: blob GC collects it, and keeps links.pdf's.
          const deleted = await collectBlobs(second);
          expect(deleted).toContain(hundred.blobHash);
          expect(deleted).not.toContain(links.blobHash);
          expect(await services.blobStore.has(hundred.blobHash)).toBe(false);
          expect(await services.blobStore.has(links.blobHash)).toBe(true);
        }
      } finally {
        await second.dispose();
      }
    },
  );
});

describe('sweepPendingImports', () => {
  it('removes every interrupted import and shows one notice with the count', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const a = await seedLeftover(services, 'Lecture 1.pdf');
      const b = await seedLeftover(services, 'Lecture 2.pdf');
      const { deleteForever } = trashDelete(services);
      const showToast = vi.fn();
      await expect(
        sweepPendingImports({
          services: sweepServices(services),
          locks: null,
          deleteForever,
          showToast,
        }),
      ).resolves.toEqual(['Lecture 1.pdf', 'Lecture 2.pdf']);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith({
        key: 'state.pdfImportsInterrupted',
        params: { count: 2 },
      });
      for (const id of [a, b]) {
        expect(isPurgeValid(entryOf(services, id))).toBe(true);
        expect(await hasDocRows(services, id)).toBe(false);
      }
      expect(await journalRow(services)).toBeUndefined();
    } finally {
      await handle.dispose();
    }
  });

  it('skips an import whose lock another tab holds, and removes it once the lock is free', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const lockManager = createFakeLockManager();
      const id = await seedLeftover(services, 'Busy.pdf');
      const release = lockManager.holdManually(IMPORT_LOCK_PREFIX + id);
      const { deleteForever, calls } = trashDelete(services);
      const showToast = vi.fn();
      const sweep = () =>
        sweepPendingImports({
          services: sweepServices(services),
          locks: lockManager.locks,
          deleteForever,
          showToast,
        });
      await expect(sweep()).resolves.toEqual([]);
      expect(calls).toEqual([]);
      expect(showToast).not.toHaveBeenCalled();
      expect(entryOf(services, id)).toBeNull();
      expect(await hasDocRows(services, id)).toBe(true);
      expect(parsePendingImports(await journalRow(services))).toHaveLength(1);

      release();
      await vi.waitFor(() => {
        expect(lockManager.isHeld(IMPORT_LOCK_PREFIX + id)).toBe(false);
      });
      await expect(sweep()).resolves.toEqual(['Busy.pdf']);
      expect(isPurgeValid(entryOf(services, id))).toBe(true);
    } finally {
      await handle.dispose();
    }
  });

  it('never touches a running import: it finishes and is listed', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const lockManager = createFakeLockManager();
      const rig = importRig(handle, {
        fault: { at: 'slice:2', mode: 'pause' },
        locks: lockManager.locks,
      });
      const running = writePdfNotebook(rig.deps, hundred, writeOptions(HUNDRED, unusedDelete));
      await rig.reached;
      const showToast = vi.fn();
      await expect(
        sweepPendingImports({
          services: sweepServices(services),
          locks: lockManager.locks,
          deleteForever: unusedDelete,
          showToast,
        }),
      ).resolves.toEqual([]);
      rig.resume();
      const id = await running;
      expect(showToast).not.toHaveBeenCalled();
      expect(entryOf(services, id)).toMatchObject({ pageCount: 100 });
      expect(await journalRow(services)).toBeUndefined();
      await vi.waitFor(() => {
        expect(lockManager.isHeld(IMPORT_LOCK_PREFIX + id)).toBe(false);
      });
    } finally {
      await handle.dispose();
    }
  });

  it('only drops the journal entry of a notebook the library lists, live or trashed by the user', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const { accessor } = services.library;
      const live = await seedLeftover(services, 'Live.pdf');
      accessor.create(
        { id: live, title: 'Live', folder: null, cover: { kind: 'page1' }, pageCount: 1 },
        'local',
      );
      const trashed = await seedLeftover(services, 'Trashed.pdf');
      accessor.create(
        { id: trashed, title: 'Trashed', folder: null, cover: { kind: 'page1' }, pageCount: 1 },
        'local',
      );
      accessor.notebooks.trash(trashed, 'local');
      const showToast = vi.fn();
      await expect(
        sweepPendingImports({
          services: sweepServices(services),
          locks: null,
          deleteForever: unusedDelete,
          showToast,
        }),
      ).resolves.toEqual([]);
      expect(showToast).not.toHaveBeenCalled();
      expect(await journalRow(services)).toBeUndefined();
      expect(isTrashed(entryOf(services, live))).toBe(false);
      expect(isTrashed(entryOf(services, trashed))).toBe(true);
      expect(isPurgeValid(entryOf(services, trashed))).toBe(false);
      expect(await hasDocRows(services, live)).toBe(true);
      expect(await hasDocRows(services, trashed)).toBe(true);
    } finally {
      await handle.dispose();
    }
  });

  it('keeps the entry while the library is read-only, and when the delete fails or is deferred', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const id = await seedLeftover(services, 'Later.pdf');
      const showToast = vi.fn();
      const readOnly = await sweepPendingImports({
        services: { ...sweepServices(services), model: { isReadOnly: () => true } },
        locks: null,
        deleteForever: unusedDelete,
        showToast,
      });
      expect(readOnly).toEqual([]);
      expect(entryOf(services, id)).toBeNull();

      const failure = new Error('the delete failed');
      const failed = await sweepPendingImports({
        services: sweepServices(services),
        locks: null,
        deleteForever: () => Promise.reject(failure),
        showToast,
      });
      expect(failed).toEqual([]);
      expect(warn).toHaveBeenCalledWith('[b7.pdf] an interrupted import was not removed', failure);

      // A delete that resolves without purging (a doc in use defers it): still waiting.
      const deferred = await sweepPendingImports({
        services: sweepServices(services),
        locks: null,
        deleteForever: () => Promise.resolve(),
        showToast,
      });
      expect(deferred).toEqual([]);
      expect(showToast).not.toHaveBeenCalled();
      expect(parsePendingImports(await journalRow(services))).toEqual([
        expect.objectContaining({ notebookId: id, discarding: true }),
      ]);
      expect(isTrashed(entryOf(services, id))).toBe(true);
      expect(await hasDocRows(services, id)).toBe(true);

      const { deleteForever } = trashDelete(services);
      await expect(
        sweepPendingImports({
          services: sweepServices(services),
          locks: null,
          deleteForever,
          showToast,
        }),
      ).resolves.toEqual(['Later.pdf']);
      expect(isPurgeValid(entryOf(services, id))).toBe(true);
      expect(await journalRow(services)).toBeUndefined();
    } finally {
      await handle.dispose();
    }
  });

  it('keeps a live entry that its own removal created (a reload between create and trash)', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      const id = await seedLeftover(services, 'Half.pdf', { discarding: true });
      services.library.accessor.create(
        { id, title: 'Half.pdf', folder: null, cover: { kind: 'page1' }, pageCount: 0 },
        'local',
      );
      const outcome = await discardPendingImport(
        {
          journal: pendingImportJournal(
            { store: services.store, device: prefsDevice(services.store) },
            null,
          ),
          library: services.library.accessor,
          model: services.model,
          deleteForever: unusedDelete,
        },
        { notebookId: id, filename: 'Half.pdf', startedAt: 1, discarding: true },
      );
      expect(outcome).toBe('listed');
      expect(isTrashed(entryOf(services, id))).toBe(false);
      expect(await journalRow(services)).toBeUndefined();
    } finally {
      await handle.dispose();
    }
  });

  it('stops before the first entry once its signal is aborted', async () => {
    const handle = await freshServices();
    try {
      const { services } = handle;
      await seedLeftover(services, 'Stopped.pdf');
      const controller = new AbortController();
      controller.abort();
      await expect(
        sweepPendingImports({
          services: sweepServices(services),
          locks: null,
          deleteForever: unusedDelete,
          showToast: vi.fn(),
          signal: controller.signal,
        }),
      ).resolves.toEqual([]);
      expect(parsePendingImports(await journalRow(services))).toHaveLength(1);
    } finally {
      await handle.dispose();
    }
  });

  it('names one removed import and counts several', () => {
    expect(interruptedImportsToast([])).toBeNull();
    expect(interruptedImportsToast(['a.pdf'])).toEqual({
      key: 'state.pdfImportInterrupted',
      params: { name: 'a.pdf' },
    });
    expect(interruptedImportsToast(['a.pdf', 'b.pdf', 'c.pdf'])).toEqual({
      key: 'state.pdfImportsInterrupted',
      params: { count: 3 },
    });
  });
});
