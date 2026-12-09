/**
 * B7 fix round 1 (docs/notes/B7-review.md #1, ruling c): the Q3-style fault test of the PDF import over the sync
 * simulator (two devices, FakeDrive). An import that fails, or whose tab goes, after part of its notebook doc reached
 * Drive and the second device leaves nothing behind once the devices converge: every Drive file of the notebook is
 * trashed, neither device holds its doc, its library entry is purged on both, two full reconciliations 24 h apart
 * re-link nothing as "Recovered notebook", and blob GC collects the PDF. `deleteForever` is a stand-in with the steps
 * of compose's `deleteFromTrash` (the discard trashes the entry; `purgeNotebook` marks it purged, flushes and purges
 * locally), because this layer may not import `src/app`: `compose.b7.pendingImports.test.ts` and the E2E row drive
 * the real one.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Task } from '@/lib/scheduler';
import { isPurgeValid, isTrashed, notebookDocId, type NotebookEntry } from '@/model';
import { runBlobGc } from '@/storage/blobGc';
import { installUnhandledRejectionGuard } from '@/test/data';
import { createNotebook, createSimHarness, editLibrary, purgeNotebook } from '@/test/sync/devices';
import { localDocIds } from '@/test/sync/oracle';
import { writePdfNotebook, type PdfLibraryDeps } from './import';
import { sweepPendingImports } from './importSweep';
import type { DeleteForever, PendingImportServices } from './pendingImports';
import type { Preflight } from './preflight';

installUnhandledRejectionGuard();

type Sim = Awaited<ReturnType<typeof createSimHarness>>['sim'];
type Device = ReturnType<Sim['device']>;
type Services = ReturnType<Device['services']>;
type DriveFile = ReturnType<Sim['drive']['files']>[number];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Past the orphan rule's 24 h between sightings (`ORPHAN_RELINK_AFTER_MS`, src/sync/config.ts). */
const RELINK_AFTER_MS = 25 * HOUR;
const FAULT = 'injected fault';
const FILENAME = 'Lecture 3.pdf';
const PAGES = 100;

/** `writePdfNotebook` reads only the bytes and the page sizes of a preflight. */
function preflight(): Preflight {
  return {
    filename: FILENAME,
    title: 'Lecture 3',
    bytes: new Uint8Array(new TextEncoder().encode('%PDF-1.7\n% B7 import fault test\n%%EOF\n')),
    blobHash: '',
    pages: Array.from({ length: PAGES }, () => ({ size: { w: 612, h: 792 }, rotation: 0 })),
    lease: { release: () => undefined } as unknown as Preflight['lease'],
  };
}

/** The device store's write of the journal key: the raw `prefs` row, deleted when empty. */
function prefsDevice(store: Services['store']): PendingImportServices['device'] {
  return {
    set: (key, value) =>
      store.tx(['prefs'], 'readwrite', async (tx) => {
        if (value.length === 0) await tx.objectStore('prefs').delete(key);
        else await tx.objectStore('prefs').put([...value], key);
      }),
  };
}

/** `pages`: after two batches of 25 pages. `entry`: after the pages' flush, before the library entry. */
type FaultStep = 'pages' | 'entry';
/** `throw`: the step fails. `reload`: the tab goes and the import never runs another step. */
type FaultOutcome = 'throw' | 'reload';

interface FaultRig {
  readonly deps: PdfLibraryDeps;
  readonly minted: string[];
  readonly blobs: string[];
  /** Resolves when the import reaches the fault, which waits for `release`. */
  readonly reached: Promise<void>;
  release(outcome: FaultOutcome): void;
}

/** `writePdfNotebook`'s deps over the device's services, with a fault that waits at `step`. */
function faultRig(services: Services, step: FaultStep): FaultRig {
  const minted: string[] = [];
  const blobs: string[] = [];
  let markReached = (): void => undefined;
  const reached = new Promise<void>((resolve) => {
    markReached = resolve;
  });
  let settle: ((outcome: FaultOutcome) => void) | undefined;
  const released = new Promise<FaultOutcome>((resolve) => {
    settle = resolve;
  });
  const fault = async (): Promise<void> => {
    markReached();
    if ((await released) === 'throw') throw new Error(FAULT);
    await new Promise<never>(() => undefined);
  };
  let flushes = 0;
  const deps: PdfLibraryDeps = {
    store: services.store,
    device: prefsDevice(services.store),
    locks: null,
    bridge: { pickFiles: () => Promise.resolve([]) },
    blobStore: {
      put: async (blob, mime) => {
        const hash = await services.blobStore.put(blob, mime);
        blobs.push(hash);
        return hash;
      },
    },
    docStore: {
      open: (id) => services.docStore.open(id),
      release: (id) => {
        services.docStore.release(id);
      },
      flush: async () => {
        flushes += 1;
        await services.docStore.flush();
        if (step === 'entry' && flushes === 1) await fault();
      },
    },
    model: services.model,
    ids: {
      // The simulator's seeded ids have 21 characters; the app's (the journal's `isId`) have 16.
      newId: () => {
        const id = services.ids.newId().slice(0, 16);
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
          if (step === 'pages' && slice === 3) await fault();
          if (!task.run({ timeRemaining: () => 8 })) return;
        }
      },
    },
    idle: { registerBlocker: () => () => undefined },
    library: { accessor: services.library() },
    prefs: { accessor: { get: () => undefined } },
  };
  return {
    deps,
    minted,
    blobs,
    reached,
    release: (outcome) => {
      settle?.(outcome);
    },
  };
}

/** The steps of compose's `deleteFromTrash` after the discard trashed the entry: mark purged, flush, purge locally. */
function trashDelete(
  sim: Sim,
  device: Device,
): { deleteForever: DeleteForever; trashed: boolean[] } {
  const trashed: boolean[] = [];
  return {
    trashed,
    deleteForever: async (item) => {
      trashed.push(isTrashed(item.entry));
      await purgeNotebook(sim, device, item.id);
    },
  };
}

/** The notebook's log and snapshot files on Drive, trashed ones included. */
function notebookFiles(sim: Sim, notebookId: string): DriveFile[] {
  return sim.drive
    .files(sim.account.sub)
    .filter(
      (file) =>
        (file.appProperties.k === 'log' || file.appProperties.k === 'snap') &&
        file.appProperties.nb === notebookId,
    );
}

function entries(device: Device): Promise<NotebookEntry[]> {
  return editLibrary(device, (library) =>
    library.notebooks.list({ includeTrashed: true, includePurged: true }),
  );
}

function diagnosticsSince(device: Device, from: number, code: string): unknown[] {
  return device.diagnostics
    .slice(from)
    .filter((entry) => entry.code === code)
    .map((entry) => entry.detail);
}

async function repairBoth(sim: Sim, devices: readonly Device[]): Promise<void> {
  for (const device of devices) {
    await sim.drain(device.engine().handle.resolve('repair'), 'repair');
  }
  await sim.settle();
}

const cases: readonly {
  readonly name: string;
  readonly step: FaultStep;
  readonly outcome: FaultOutcome;
  readonly seed: number;
}[] = [
  { name: 'fails after two batches of pages', step: 'pages', outcome: 'throw', seed: 7301 },
  {
    name: 'is reloaded away after two batches of pages',
    step: 'pages',
    outcome: 'reload',
    seed: 7302,
  },
  {
    name: 'is reloaded away after its pages are durable, before its library entry',
    step: 'entry',
    outcome: 'reload',
    seed: 7303,
  },
];

describe('a PDF import that fails or is interrupted, over two synced devices (review #1, Q3)', () => {
  it.each(cases)(
    'an import that $name leaves nothing on Drive or the second device',
    async ({ step, outcome, seed }) => {
      const { sim, clock } = await createSimHarness({
        devices: 2,
        seed,
        prefix: `pdf-import-faults-${String(seed)}`,
      });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const kept = await createNotebook(a, 'Kept');
        await sim.converge();
        const since = [a.diagnostics.length, b.diagnostics.length];

        const services = a.services();
        const rig = faultRig(services, step);
        const imported = trashDelete(sim, a);
        const running = writePdfNotebook(rig.deps, preflight(), {
          folderId: null,
          title: 'Lecture 3',
          filename: FILENAME,
          deleteForever: imported.deleteForever,
        });
        const failure = running.then(
          () => null,
          (error: unknown) => error,
        );
        await sim.drain(rig.reached, 'the import reaches its fault');
        const id = rig.minted[0] ?? '';
        const docId = notebookDocId(id);
        const blobHash = rig.blobs[0] ?? '';

        // Mid-import, the tab's autosave makes the written pages durable and a sync runs: pushDocs uploads the
        // unlisted notebook doc, and the second device pulls it.
        await sim.drain(services.docStore.flush(), 'autosave');
        await sim.sync(0);
        const pushed = notebookFiles(sim, id);
        expect(pushed.length).toBeGreaterThan(0);
        await sim.sync(1);
        expect(await localDocIds(sim, b)).toContain(docId);

        if (outcome === 'throw') {
          rig.release('throw');
          expect(await sim.drain(failure, 'the import fails')).toMatchObject({ message: FAULT });
          expect(imported.trashed).toEqual([true]);
        } else {
          // The tab goes: the import never runs another step, and the next launch's sweep removes it.
          await a.restart();
          const next = a.services();
          const swept = trashDelete(sim, a);
          const showToast = vi.fn();
          const removed = await sim.drain(
            sweepPendingImports({
              services: {
                store: next.store,
                device: prefsDevice(next.store),
                library: { accessor: next.library() },
                model: next.model,
              },
              locks: null,
              deleteForever: swept.deleteForever,
              showToast,
            }),
            'the boot sweep',
          );
          expect(removed).toEqual([FILENAME]);
          expect(showToast).toHaveBeenCalledTimes(1);
          expect(showToast).toHaveBeenCalledWith({
            key: 'state.pdfImportInterrupted',
            params: { name: FILENAME },
          });
          expect(swept.trashed).toEqual([true]);
          expect(imported.trashed).toEqual([]);
        }

        await sim.converge();
        // The purge marker trashed every file of the notebook on Drive, the ones pushed mid-import among them.
        const files = notebookFiles(sim, id);
        expect(files.map((file) => file.id)).toEqual(
          expect.arrayContaining(pushed.map((file) => file.id)),
        );
        for (const file of files) {
          expect(file.effectiveTrashed, file.name).toBe(true);
        }
        const keptDocId = notebookDocId(kept.notebookId);
        const expectNothingLeft = async (): Promise<void> => {
          for (const device of [a, b]) {
            const local = await localDocIds(sim, device);
            expect(local.filter((doc) => doc.startsWith('nb:'))).toEqual([keptDocId]);
            const listed = await entries(device);
            const entry = listed.find((candidate) => candidate.id === id);
            expect(entry !== undefined && isPurgeValid(entry)).toBe(true);
            const live = listed.filter(
              (candidate) => !isTrashed(candidate) && !isPurgeValid(candidate),
            );
            expect(live.map((candidate) => candidate.title)).toEqual(['Kept']);
          }
        };
        await expectNothingLeft();

        // Two full reconciliations 24 h apart on each device re-link nothing.
        await repairBoth(sim, [a, b]);
        await sim.advance(RELINK_AFTER_MS);
        await repairBoth(sim, [a, b]);
        await sim.converge();
        [a, b].forEach((device, index) => {
          expect(diagnosticsSince(device, since[index] ?? 0, 'sync.orphansSeen')).toEqual([]);
          expect(diagnosticsSince(device, since[index] ?? 0, 'sync.orphansRelinked')).toEqual([]);
        });
        await expectNothingLeft();

        // Nothing references the PDF any more: blob GC collects it after its 30 days unreferenced.
        const current = a.services();
        const collect = () =>
          sim.drain(
            runBlobGc({
              store: current.store,
              docs: current.docStore,
              scheduler: current.scheduler,
              clock,
            }),
            'blob GC',
          );
        const first = await collect();
        clock.advance(31 * DAY);
        const second = await collect();
        expect([...first.deletedHashes, ...second.deletedHashes]).toContain(blobHash);
        expect(await sim.drain(current.blobStore.has(blobHash), 'blob read')).toBe(false);
      } finally {
        await sim.dispose();
      }
    },
    120_000,
  );
});
