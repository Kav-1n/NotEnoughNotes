import { describe, expect, it } from 'vitest';
import { notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import type { FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import {
  addPage,
  addStroke,
  createNotebook,
  createSimHarness,
  editLibrary,
  purgeNotebook,
  purgePage,
  readPages,
  readStrokes,
  restorePage,
  strokeBytes,
  trashNotebook,
  trashPage,
} from '@/test/sync/devices';
import { convergenceProblems, liveSyncFiles, localDocIds } from '@/test/sync/oracle';

installUnhandledRejectionGuard();

/**
 * Purge reconciliation paths of ADR-0004 §10 that the invariant tests (D8) do not reach: orphaned
 * notebook docs re-linked after a full reconciliation, a page purge undone by a void marker, and
 * a purged notebook's file that comes back to life on Drive.
 */

function entryOf(device: SimDevice, notebookId: string) {
  return editLibrary(device, (library) =>
    library.notebooks
      .list({ includeTrashed: true, includePurged: true })
      .find((entry) => entry.id === notebookId),
  );
}

/** Log and snapshot files on Drive (trashed ones included) whose `appProperties` match. */
function syncFiles(
  sim: Simulator,
  match: (props: Record<string, string>) => boolean,
): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter(
      (file) =>
        (file.appProperties.k === 'log' || file.appProperties.k === 'snap') &&
        match(file.appProperties),
    );
}

function diagnosticsSince(device: SimDevice, from: number, code: string): unknown[] {
  return device.diagnostics
    .slice(from)
    .filter((entry) => entry.code === code)
    .map((entry) => entry.detail);
}

describe('purge reconciliation (ADR-0004 §10)', () => {
  it('re-links a notebook doc with no library entry as "Recovered notebook" after a full reconciliation', async () => {
    const { sim } = await createSimHarness({ devices: 2, seed: 4101, prefix: 'purge-orphan' });
    try {
      await sim.settle();
      const a = sim.device(0);
      const b = sim.device(1);
      const listed = await createNotebook(a, 'Listed');
      // A notebook doc and its page, written without a library entry (as if that entry was lost).
      const notebookId = a.services().ids.newId();
      const pageId = await a.edit(notebookDocId(notebookId), (doc, services) => {
        const notebook = notebookOf(doc, services.model);
        notebook.ensureMeta({ notebookId });
        return notebook.pages.create().id;
      });
      await a.edit(pageDocId(pageId), (doc, services) => {
        pageOf(doc, services.model).ensureMeta({ notebookId, pageId });
      });
      await addStroke(a, pageId, 'kept');
      await sim.converge();
      // Pushes and pulls carry the docs, but only a full reconciliation re-links them.
      for (const device of [a, b]) {
        expect(await entryOf(device, notebookId)).toBeUndefined();
        expect(await localDocIds(sim, device)).toContain(notebookDocId(notebookId));
      }

      const from = a.diagnostics.length;
      await sim.drain(a.engine().handle.resolve('repair'), 'repair');
      await sim.settle();
      expect(diagnosticsSince(a, from, 'sync.orphansRelinked')).toEqual([{ count: 1 }]);
      expect((await entryOf(a, notebookId))?.title).toBe('Recovered notebook');

      await sim.converge();
      for (const device of [a, b]) {
        expect((await entryOf(device, notebookId))?.title).toBe('Recovered notebook');
        expect((await entryOf(device, listed.notebookId))?.title).toBe('Listed');
        expect(await readPages(device, notebookId)).toEqual([pageId]);
        expect((await readStrokes(device, pageId)).get('kept')).toEqual(strokeBytes('kept'));
      }
      // A notebook that is already listed is never re-linked again.
      const again = a.diagnostics.length;
      await sim.drain(a.engine().handle.resolve('repair'), 'repair');
      await sim.settle();
      expect(diagnosticsSince(a, again, 'sync.orphansRelinked')).toEqual([]);
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  });

  it('a page purge that raced with a restore is undone: files untrashed, page re-uploaded, marker cleared', async () => {
    const { sim } = await createSimHarness({ devices: 2, seed: 4102, prefix: 'purge-void-page' });
    try {
      await sim.settle();
      const a = sim.device(0);
      const b = sim.device(1);
      const { notebookId, pageId } = await createNotebook(a, 'Pages');
      const otherPage = await addPage(a, notebookId);
      await addStroke(a, pageId, 'v1');
      await sim.converge();
      await trashPage(a, notebookId, pageId);
      await sim.converge();

      // b restores the page offline while a deletes it forever.
      b.online.setOnline(false);
      await restorePage(b, notebookId, pageId);
      await addStroke(b, pageId, 'v2');
      await purgePage(sim, a, notebookId, pageId);
      await sim.sync(0);
      const pageFiles = syncFiles(sim, (props) => props.doc === pageDocId(pageId));
      expect(pageFiles.length).toBeGreaterThan(0);
      for (const file of pageFiles) {
        expect(file.effectiveTrashed).toBe(true);
      }
      // Only that page's files went to Drive's trash.
      expect(liveSyncFiles(sim).some((entry) => entry.doc === pageDocId(otherPage))).toBe(true);

      b.online.setOnline(true);
      await sim.converge();
      const cleared = sim.devices.flatMap((device) =>
        diagnosticsSince(device, 0, 'sync.voidMarkerCleared'),
      );
      expect(cleared).toContainEqual({ kind: 'page' });
      for (const file of pageFiles) {
        expect(sim.drive.file(sim.account.sub, file.id)?.effectiveTrashed).toBe(false);
      }
      for (const device of [a, b]) {
        expect(await readPages(device, notebookId)).toEqual(
          expect.arrayContaining([pageId, otherPage]),
        );
        const strokes = await readStrokes(device, pageId);
        expect(strokes.get('v1')).toEqual(strokeBytes('v1'));
        expect(strokes.get('v2')).toEqual(strokeBytes('v2'));
      }
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  });

  it('a purged notebook file restored from Drive trash goes back to the trash on the next sync', async () => {
    const { sim } = await createSimHarness({ devices: 1, seed: 4103, prefix: 'purge-late' });
    try {
      await sim.settle();
      const a = sim.device(0);
      const { notebookId, pageId } = await createNotebook(a, 'Gone');
      await addStroke(a, pageId, 'g1');
      await sim.converge();
      await trashNotebook(a, notebookId);
      await purgeNotebook(sim, a, notebookId);
      await sim.converge();
      const files = syncFiles(sim, (props) => props.nb === notebookId);
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        expect(file.effectiveTrashed).toBe(true);
      }

      // Someone restores one of the files from Drive's trash by hand.
      const restored = files[0];
      if (restored === undefined) {
        throw new Error('Expected a purged file');
      }
      sim.drive.adminTrash(sim.account.sub, restored.id, false);
      expect(sim.drive.file(sim.account.sub, restored.id)?.effectiveTrashed).toBe(false);
      // The pull that sees it trashes it again without downloading it.
      await sim.converge();
      expect(sim.drive.file(sim.account.sub, restored.id)?.effectiveTrashed).toBe(true);
      for (const file of files) {
        expect(sim.drive.file(sim.account.sub, file.id)?.effectiveTrashed).toBe(true);
      }
      // Nothing of the purged notebook came back locally, and no recovered copy was made.
      const local = await localDocIds(sim, a);
      expect(local).not.toContain(notebookDocId(notebookId));
      expect(local).not.toContain(pageDocId(pageId));
      const titles = await editLibrary(a, (library) =>
        library.notebooks.list({ includeTrashed: true }).map((entry) => entry.title),
      );
      expect(titles).toEqual([]);
    } finally {
      await sim.dispose();
    }
  });
});
