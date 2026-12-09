import { describe, expect, it } from 'vitest';
import { isPurgeValid, notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import type { FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import {
  addPage,
  addStroke,
  allStrokes,
  createNotebook,
  createSimHarness,
  editLibrary,
  purgeNotebook,
  purgePage,
  readPages,
  readStrokes,
  restoreNotebook,
  restorePage,
  strokeBytes,
  trashNotebook,
  trashPage,
} from '@/test/sync/devices';
import {
  convergenceProblems,
  liveSyncFiles,
  localDocIds,
  reconstructionProblems,
} from '@/test/sync/oracle';
import { ORPHAN_RELINK_AFTER_MS, RECONCILE_INTERVAL_MS } from '../config';
import { metaGet } from './records';

installUnhandledRejectionGuard();

const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;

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

function pageEntryOf(device: SimDevice, notebookId: string, pageId: string) {
  return device.edit(notebookDocId(notebookId), (doc, services) =>
    notebookOf(doc, services.model)
      .pages.list({ includeTrashed: true, includePurged: true })
      .find((page) => page.id === pageId),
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

/** `getMedia` requests (downloads) of any of `ids` since request number `from`. */
function downloadsSince(sim: Simulator, from: number, ids: readonly string[]): number {
  return sim.drive.requests
    .slice(from)
    .filter(
      (entry) => entry.route === 'getMedia' && entry.fileId !== null && ids.includes(entry.fileId),
    ).length;
}

/** Drive's 30-day trash expiry (or "Empty trash"): the matching trashed files are gone for good. */
function expireDriveTrash(
  sim: Simulator,
  match: (props: Record<string, string>) => boolean,
): number {
  const expired = syncFiles(sim, match).filter((file) => file.effectiveTrashed);
  for (const file of expired) {
    sim.drive.adminDelete(sim.account.sub, file.id);
  }
  return expired.length;
}

/** When the device last finished a full reconciliation (its own clock). */
async function lastReconcileAt(sim: Simulator, device: SimDevice): Promise<unknown> {
  return sim.drain(
    device
      .services()
      .store.tx(['meta'], 'readonly', async (t) => metaGet(t, 'sync.lastReconcileAt')),
    'last reconcile',
  );
}

/** Syncs the devices in turn (`converge` would also bring back the devices kept offline). */
async function syncRounds(sim: Simulator, indexes: readonly number[], rounds = 3): Promise<void> {
  for (let round = 0; round < rounds; round++) {
    for (const index of indexes) {
      await sim.sync(index);
    }
  }
}

/**
 * The device pushes its local changes, then loses the network before its pull completes and stays
 * offline: the other devices see its changes before it sees theirs.
 */
async function pushThenDrop(sim: Simulator, index: number): Promise<void> {
  sim.drive.injectFault({ route: 'changes', fault: 'networkBefore', times: 50 });
  try {
    await sim.sync(index);
  } finally {
    sim.device(index).online.setOnline(false);
    sim.drive.clearFaults();
  }
}

/** Every device holds the restored notebook and every stroke, and Drive's live files rebuild it. */
async function expectRestored(
  sim: Simulator,
  devices: readonly SimDevice[],
  notebookId: string,
  pageId: string,
  strokeIds: readonly string[],
): Promise<void> {
  for (const device of devices) {
    const strokes = await readStrokes(device, pageId);
    for (const id of strokeIds) {
      expect(strokes.get(id), `${id} on device ${String(device.index)}`).toEqual(strokeBytes(id));
    }
    // The marker stays on the live entry as a harmless field (B11-fix ruling 1).
    const entry = await entryOf(device, notebookId);
    expect(entry?.deletedAt).toBeUndefined();
    expect(entry?.purgedAt).toBeDefined();
    expect(await reconstructionProblems(sim, device)).toEqual([]);
  }
  expect(await convergenceProblems(sim)).toEqual([]);
}

describe('purge reconciliation (ADR-0004 §10)', () => {
  it('re-links a notebook doc with no library entry as "Recovered notebook" after two full reconciliations 24 h apart', async () => {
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

      // B11-fix ruling 8: the first full reconciliation that finds the orphan only records it, and
      // so does another one within 24 h (Repair follows the same rule).
      const from = a.diagnostics.length;
      await sim.drain(a.engine().handle.resolve('repair'), 'repair');
      await sim.settle();
      expect(diagnosticsSince(a, from, 'sync.orphansSeen')).toEqual([{ count: 1 }]);
      expect(diagnosticsSince(a, from, 'sync.orphansRelinked')).toEqual([]);
      expect(await entryOf(a, notebookId)).toBeUndefined();
      await sim.advance(ORPHAN_RELINK_AFTER_MS - HOUR);
      await sim.drain(a.engine().handle.resolve('repair'), 'repair');
      await sim.settle();
      expect(diagnosticsSince(a, from, 'sync.orphansSeen')).toEqual([{ count: 1 }]);
      expect(diagnosticsSince(a, from, 'sync.orphansRelinked')).toEqual([]);
      expect(await entryOf(a, notebookId)).toBeUndefined();

      // A full reconciliation at least 24 h after the first sighting re-links it.
      await sim.advance(2 * HOUR);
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
      await sim.advance(ORPHAN_RELINK_AFTER_MS + HOUR);
      await sim.drain(a.engine().handle.resolve('repair'), 'repair');
      await sim.settle();
      expect(diagnosticsSince(a, again, 'sync.orphansRelinked')).toEqual([]);
      expect(diagnosticsSince(a, again, 'sync.orphansSeen')).toEqual([]);
      expect(diagnosticsSince(b, 0, 'sync.orphansRelinked')).toEqual([]);
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  });

  it('an orphan re-link never replaces an entry still on its way: title, folder, tags, star and cover survive (B11-fix ruling 8)', async () => {
    const { sim } = await createSimHarness({ devices: 2, seed: 4108, prefix: 'purge-orphan-race' });
    try {
      await sim.settle();
      const a = sim.device(0);
      const b = sim.device(1);
      const listed = await createNotebook(a, 'Listed');
      await sim.converge();
      // a writes a notebook doc before its library entry and a push runs between the two writes
      // (one of the windows in the B11 note's open issue 9): b holds the doc without any entry.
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
      await sim.sync(0);
      a.online.setOnline(false);
      await sim.sync(1);
      expect(await localDocIds(sim, b)).toContain(notebookDocId(notebookId));
      expect(await entryOf(b, notebookId)).toBeUndefined();

      // b's full reconciliation finds the orphan and only records it (at 2e01742 it re-linked it).
      await sim.drain(b.engine().handle.resolve('repair'), 'repair');
      await sim.settle();
      expect(diagnosticsSince(b, 0, 'sync.orphansSeen')).toEqual([{ count: 1 }]);
      expect(await entryOf(b, notebookId)).toBeUndefined();

      // Meanwhile a, offline, writes the real entry.
      const COVER = { kind: 'color', color: '#BCA5F2' };
      const real = await editLibrary(a, (library) => {
        const folder = library.folders.create({ name: 'Science' });
        const tag = library.tags.create({ name: 'Exam' });
        library.notebooks.create({
          id: notebookId,
          title: 'Biology',
          folder: folder.id,
          tags: [tag.id],
          starred: true,
          cover: COVER,
        });
        return { folder: folder.id, tag: tag.id };
      });
      a.online.setOnline(true);
      await sim.converge();

      // Two days on, both devices have run their daily full reconciliations: nothing is re-linked.
      await sim.advance(2 * ORPHAN_RELINK_AFTER_MS + HOUR);
      await sim.converge();
      for (const device of [a, b]) {
        expect(diagnosticsSince(device, 0, 'sync.orphansRelinked')).toEqual([]);
        expect(await entryOf(device, notebookId)).toMatchObject({
          title: 'Biology',
          folder: real.folder,
          tags: [real.tag],
          starred: true,
          cover: COVER,
        });
        expect(await readPages(device, notebookId)).toEqual([pageId]);
        expect((await readStrokes(device, pageId)).get('kept')).toEqual(strokeBytes('kept'));
        expect((await entryOf(device, listed.notebookId))?.title).toBe('Listed');
      }
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  });

  it('a page purge that raced with a restore is undone: files untrashed, page re-uploaded, marker kept', async () => {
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
      // Each device handles the marker once (ruling 1); b, the holder, re-uploads the page.
      for (const device of [a, b]) {
        expect(diagnosticsSince(device, 0, 'sync.voidMarkerHandled')).toEqual([
          expect.objectContaining({ kind: 'page' }),
        ]);
      }
      expect(diagnosticsSince(b, 0, 'sync.voidMarkerHandled')).toEqual([
        expect.objectContaining({ uploaded: 1 }),
      ]);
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
        // The marker stays as a harmless field: the page is live, not purged.
        const entry = await pageEntryOf(device, notebookId, pageId);
        expect(entry?.purgedAt).toBeDefined();
        expect(entry !== undefined && isPurgeValid(entry)).toBe(false);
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

  describe('late files of a validly purged page go back to the trash on pull (B11-fix ruling 11)', () => {
    /** One device with a notebook of two pages; the first one, with a stroke, is purged. */
    async function purgedPage(sim: Simulator) {
      await sim.settle();
      const a = sim.device(0);
      const { notebookId, pageId } = await createNotebook(a, 'Pages');
      const otherPage = await addPage(a, notebookId);
      await addStroke(a, pageId, 'p1');
      await sim.converge();
      await trashPage(a, notebookId, pageId);
      await purgePage(sim, a, notebookId, pageId);
      await sim.converge();
      const files = syncFiles(sim, (props) => props.doc === pageDocId(pageId));
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        expect(file.effectiveTrashed).toBe(true);
      }
      const [first] = files;
      if (first === undefined) {
        throw new Error('Expected a purged page file');
      }
      return { a, notebookId, pageId, otherPage, first };
    }

    /** The page stays purged on the device, its notebook and other page live on, no copy was made. */
    async function expectStillPurged(
      sim: Simulator,
      device: SimDevice,
      world: { notebookId: string; pageId: string; otherPage: string },
    ): Promise<void> {
      expect(await localDocIds(sim, device)).not.toContain(pageDocId(world.pageId));
      expect(await readPages(device, world.notebookId)).toEqual([world.otherPage]);
      const titles = await editLibrary(device, (library) =>
        library.notebooks.list({ includeTrashed: true }).map((entry) => entry.title),
      );
      expect(titles).toEqual(['Pages']);
    }

    it('P4: a purged page file restored from Drive trash is trashed again, never downloaded', async () => {
      const { sim } = await createSimHarness({ devices: 1, seed: 4111, prefix: 'purge-late-page' });
      try {
        const world = await purgedPage(sim);
        // Someone restores one of the page's files from Drive's trash by hand.
        sim.drive.adminTrash(sim.account.sub, world.first.id, false);
        expect(sim.drive.file(sim.account.sub, world.first.id)?.effectiveTrashed).toBe(false);
        const from = sim.drive.requests.length;
        await sim.converge();
        // The pull that sees it trashes it again without downloading it, as for notebooks.
        expect(sim.drive.file(sim.account.sub, world.first.id)?.effectiveTrashed).toBe(true);
        expect(downloadsSince(sim, from, [world.first.id])).toBe(0);
        await expectStillPurged(sim, world.a, world);
      } finally {
        await sim.dispose();
      }
    });

    it('a page file written offline after the purge is trashed by the pull that sees it; its writer keeps the stroke', async () => {
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 4112,
        prefix: 'purge-late-page-two',
      });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const { notebookId, pageId } = await createNotebook(a, 'Pages');
        const otherPage = await addPage(a, notebookId);
        await addStroke(a, pageId, 'v1');
        await sim.converge();

        // a deletes the page forever; b has not pulled since and keeps writing on it.
        await trashPage(a, notebookId, pageId);
        await purgePage(sim, a, notebookId, pageId);
        await sim.sync(0);
        const purgedIds = new Set(
          syncFiles(sim, (props) => props.doc === pageDocId(pageId)).map((file) => file.id),
        );
        expect(purgedIds.size).toBeGreaterThan(0);
        expect((await pageEntryOf(b, notebookId, pageId))?.deletedAt).toBeUndefined();
        await addStroke(b, pageId, 'b1');
        // b's late log lands, its pull does not.
        await pushThenDrop(sim, 1);
        const late = syncFiles(sim, (props) => props.doc === pageDocId(pageId)).filter(
          (file) => !purgedIds.has(file.id),
        );
        expect(late.length).toBeGreaterThan(0);
        for (const file of late) {
          expect(file.effectiveTrashed).toBe(false);
        }

        // a's pull trashes the late file without downloading it.
        const from = sim.drive.requests.length;
        await sim.sync(0);
        for (const file of late) {
          expect(sim.drive.file(sim.account.sub, file.id)?.effectiveTrashed).toBe(true);
        }
        expect(
          downloadsSince(
            sim,
            from,
            late.map((file) => file.id),
          ),
        ).toBe(0);
        expect(await localDocIds(sim, a)).not.toContain(pageDocId(pageId));

        // b comes back: the stroke it wrote after the purge is kept in a recovered copy everywhere.
        b.online.setOnline(true);
        await sim.converge();
        for (const device of [a, b]) {
          const strokes = await allStrokes(device);
          expect(strokes.get('b1') ?? [], `b1 on device ${String(device.index)}`).toContainEqual(
            strokeBytes('b1'),
          );
          expect(await readPages(device, notebookId)).toEqual([otherPage]);
          expect(await reconstructionProblems(sim, device)).toEqual([]);
        }
        for (const file of late) {
          expect(sim.drive.file(sim.account.sub, file.id)?.effectiveTrashed).toBe(true);
        }
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    }, 60_000);

    it('a purged page file that names no notebook reaches the doc; the sweep that purges it again trashes it', async () => {
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 4113,
        prefix: 'purge-late-page-relist',
      });
      try {
        const world = await purgedPage(sim);
        // Another client copies a page file back without its `nb` property: the pull cannot tell
        // which notebook it belongs to, so it applies it.
        const { nb: _nb, ...appProperties } = world.first.appProperties;
        const copyId = await sim.drain(
          sim.drive.plant(sim.account.sub, {
            name: world.first.name,
            parents: world.first.parents,
            appProperties,
            content: world.first.content,
          }),
          'plant copy',
        );
        const from = sim.drive.requests.length;
        await sim.converge();
        expect(downloadsSince(sim, from, [copyId])).toBeGreaterThan(0);
        // The sweep purged the page again, so it listed the page's files although it had handled
        // the marker before.
        expect(sim.drive.file(sim.account.sub, copyId)?.effectiveTrashed).toBe(true);
        await expectStillPurged(sim, world.a, world);
      } finally {
        await sim.dispose();
      }
    });
  });

  describe('void markers are handled once per device and never cleared (B11-fix ruling 1)', () => {
    it('P1a: the purging device learns of the restore first; both devices keep every stroke', async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 4104, prefix: 'purge-void-p1a' });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const { notebookId, pageId } = await createNotebook(a, 'Lecture Notes');
        await addStroke(a, pageId, 'v1');
        await sim.converge();
        await trashNotebook(a, notebookId);
        await sim.converge();

        // b restores the notebook and syncs while a is offline; a then deletes it forever.
        a.online.setOnline(false);
        await restoreNotebook(b, notebookId);
        await addStroke(b, pageId, 'b1');
        await sim.sync(1);
        await purgeNotebook(sim, a, notebookId);
        a.online.setOnline(true);
        await sim.converge();

        await expectRestored(sim, [a, b], notebookId, pageId, ['v1', 'b1']);
        // Each device handled the marker once; b, the holder, re-uploaded both docs.
        expect(diagnosticsSince(a, 0, 'sync.voidMarkerHandled')).toEqual([
          expect.objectContaining({ kind: 'notebook' }),
        ]);
        expect(diagnosticsSince(b, 0, 'sync.voidMarkerHandled')).toEqual([
          expect.objectContaining({ kind: 'notebook', uploaded: 2 }),
        ]);
      } finally {
        await sim.dispose();
      }
    }, 60_000);

    it('P1b: Drive trash expired and the purging device learns of the restore first; the holder re-uploads', async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 4105, prefix: 'purge-void-p1b' });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const { notebookId, pageId } = await createNotebook(a, 'Chem Midterm');
        await addStroke(a, pageId, 'v1');
        await sim.converge();
        await trashNotebook(a, notebookId);
        await sim.converge();

        // a deletes the notebook forever; its Drive files then leave Drive's trash for good.
        await purgeNotebook(sim, a, notebookId);
        await sim.sync(0);
        expect(expireDriveTrash(sim, (props) => props.nb === notebookId)).toBeGreaterThan(0);
        // b has not pulled since: it restores the notebook, its push lands, its pull does not.
        expect((await entryOf(b, notebookId))?.purgedAt).toBeUndefined();
        await restoreNotebook(b, notebookId);
        await addStroke(b, pageId, 'b1');
        await pushThenDrop(sim, 1);
        // a learns of the restore while b is away; it holds no doc of the notebook.
        await sim.sync(0);
        await sim.sync(0);
        expect((await entryOf(a, notebookId))?.deletedAt).toBeUndefined();
        b.online.setOnline(true);
        await sim.converge();
        await sim.advance(25 * HOUR);
        await sim.converge();

        expect(liveSyncFiles(sim).some((entry) => entry.doc === notebookDocId(notebookId))).toBe(
          true,
        );
        await expectRestored(sim, [a, b], notebookId, pageId, ['v1', 'b1']);
        expect(diagnosticsSince(a, 0, 'sync.voidMarkerHandled')).toHaveLength(1);
      } finally {
        await sim.dispose();
      }
    }, 60_000);

    it('3 devices, Drive trash expired: two holders, one with a stale view, keep every stroke everywhere', async () => {
      const { sim } = await createSimHarness({
        devices: 3,
        seed: 4106,
        prefix: 'purge-void-three',
      });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const c = sim.device(2);
        const { notebookId, pageId } = await createNotebook(a, 'Field Notes');
        await addStroke(a, pageId, 'v1');
        await sim.converge();

        // c keeps writing offline, so its view of the notebook goes stale.
        c.online.setOnline(false);
        await addStroke(c, pageId, 'c1');
        await trashNotebook(a, notebookId);
        await syncRounds(sim, [0, 1], 1);
        // a deletes the notebook forever; its Drive files then leave Drive's trash for good.
        await purgeNotebook(sim, a, notebookId);
        await sim.sync(0);
        expect(expireDriveTrash(sim, (props) => props.nb === notebookId)).toBeGreaterThan(0);
        // c comes back while the purge is still valid (nobody has restored the notebook yet).
        c.online.setOnline(true);
        await sim.sync(2);
        await sim.sync(2);
        // b, which has not pulled since the trash, restores it: its push lands, its pull does not.
        expect((await entryOf(b, notebookId))?.purgedAt).toBeUndefined();
        await restoreNotebook(b, notebookId);
        await addStroke(b, pageId, 'b1');
        await pushThenDrop(sim, 1);
        // a and c learn of the restore while b is away.
        await syncRounds(sim, [0, 2], 2);
        for (const device of [a, c]) {
          expect((await entryOf(device, notebookId))?.deletedAt).toBeUndefined();
        }
        b.online.setOnline(true);
        await sim.converge();
        await sim.advance(25 * HOUR);
        await sim.converge();

        for (const device of [a, b, c]) {
          const strokes = await allStrokes(device);
          for (const id of ['v1', 'b1', 'c1']) {
            expect(strokes.get(id) ?? [], `${id} on device ${String(device.index)}`).toContainEqual(
              strokeBytes(id),
            );
          }
          expect(await reconstructionProblems(sim, device)).toEqual([]);
        }
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    }, 120_000);

    it('a fresh device that joins later handles the marker once and untrashes no file of a purged page', async () => {
      const { sim } = await createSimHarness({
        devices: 3,
        seed: 4107,
        prefix: 'purge-void-fresh',
        autoStart: false,
      });
      try {
        const a = sim.device(0);
        const b = sim.device(1);
        const d = sim.device(2);
        // d has never synced; it joins at the end.
        d.online.setOnline(false);
        sim.start();
        await sim.settle();
        const { notebookId, pageId } = await createNotebook(a, 'Seminar');
        const goner = await addPage(a, notebookId);
        await addStroke(a, pageId, 'v1');
        await addStroke(a, goner, 'g1');
        await syncRounds(sim, [0, 1]);
        // One page is deleted forever: its files go to Drive's trash and must stay there.
        await trashPage(a, notebookId, goner);
        await purgePage(sim, a, notebookId, goner);
        await syncRounds(sim, [0, 1]);
        const gonerFiles = syncFiles(sim, (props) => props.doc === pageDocId(goner));
        expect(gonerFiles.length).toBeGreaterThan(0);
        for (const file of gonerFiles) {
          expect(file.effectiveTrashed).toBe(true);
        }

        // The notebook's delete forever races with b's restore, and a learns of the restore first.
        await trashNotebook(a, notebookId);
        await syncRounds(sim, [0, 1], 1);
        await purgeNotebook(sim, a, notebookId);
        await sim.sync(0);
        expect((await entryOf(b, notebookId))?.purgedAt).toBeUndefined();
        await restoreNotebook(b, notebookId);
        await addStroke(b, pageId, 'b1');
        await pushThenDrop(sim, 1);
        await sim.sync(0);
        await sim.sync(0);
        b.online.setOnline(true);
        await syncRounds(sim, [0, 1], 4);

        // d joins and converges with the others.
        await sim.converge();
        expect(diagnosticsSince(d, 0, 'sync.voidMarkerHandled')).toEqual([
          expect.objectContaining({ kind: 'notebook', untrashed: 0 }),
        ]);
        for (const file of gonerFiles) {
          const now = sim.drive.file(sim.account.sub, file.id);
          expect(now?.effectiveTrashed).toBe(true);
          // Never untrashed and trashed again: the file was not touched at all.
          expect(now?.version).toBe(file.version);
        }
        for (const device of [a, b, d]) {
          expect(await localDocIds(sim, device)).not.toContain(pageDocId(goner));
          expect(await readPages(device, notebookId)).toEqual([pageId]);
          const strokes = await readStrokes(device, pageId);
          expect(strokes.get('v1')).toEqual(strokeBytes('v1'));
          expect(strokes.get('b1')).toEqual(strokeBytes('b1'));
        }
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    }, 120_000);
  });

  describe('recovered copies are per device (B11-fix ruling 2)', () => {
    it('P11: two devices that wrote offline after a purge each keep their strokes in their own copy', async () => {
      const { sim } = await createSimHarness({ devices: 3, seed: 9111, prefix: 'purge-copy-p11' });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const c = sim.device(2);
        const { notebookId, pageId } = await createNotebook(a, 'Shared Lecture');
        await addStroke(a, pageId, 'v1');
        await sim.converge();

        // a and b go offline; c deletes the notebook forever and syncs.
        a.online.setOnline(false);
        b.online.setOnline(false);
        await trashNotebook(c, notebookId);
        await purgeNotebook(sim, c, notebookId);
        await sim.sync(2);
        // Later, a and b both write in the notebook while offline.
        await sim.advance(MINUTE);
        await addStroke(a, pageId, 'a1');
        await addStroke(b, pageId, 'b1');

        // a comes back first: its recovered copy reaches Drive before b is back.
        a.online.setOnline(true);
        await sim.sync(0);
        await sim.sync(0);
        b.online.setOnline(true);
        await sim.converge();

        for (const device of [a, b, c]) {
          const strokes = await allStrokes(device);
          for (const id of ['a1', 'b1']) {
            expect(strokes.get(id) ?? [], `${id} on device ${String(device.index)}`).toContainEqual(
              strokeBytes(id),
            );
          }
          // One copy per device that wrote after the purge (accepted duplicate, ruling 2).
          const copies = await editLibrary(device, (library) =>
            library.notebooks
              .list({ includeTrashed: true })
              .filter((entry) => entry.recoveredFrom === notebookId),
          );
          expect(copies, `copies on device ${String(device.index)}`).toHaveLength(2);
          expect(await reconstructionProblems(sim, device)).toEqual([]);
        }
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    }, 60_000);
  });

  describe('back online, the first cycle pulls before it pushes (B11-fix ruling 3)', () => {
    /** a deletes the notebook forever while b, offline, holds a stroke it made before that. */
    async function purgedWhileOffline(seed: number, prefix: string) {
      const { sim } = await createSimHarness({ devices: 2, seed, prefix });
      await sim.settle();
      const a = sim.device(0);
      const b = sim.device(1);
      const { notebookId, pageId } = await createNotebook(a, 'Field Notes');
      await addStroke(a, pageId, 'p3');
      await sim.converge();
      b.online.setOnline(false);
      await addStroke(b, pageId, 'older');
      await sim.advance(MINUTE);
      await trashNotebook(a, notebookId);
      await purgeNotebook(sim, a, notebookId);
      await sim.sync(0);
      const known = new Set(sim.drive.files(sim.account.sub).map((file) => file.id));
      /** Log or snapshot files of the purged notebook that reached Drive after the purge. */
      const lateFiles = () =>
        syncFiles(sim, (props) => props.nb === notebookId).filter((file) => !known.has(file.id));
      return { sim, b, notebookId, pageId, lateFiles };
    }

    async function expectSavedEverywhere(
      sim: Simulator,
      notebookId: string,
      pageId: string,
    ): Promise<void> {
      for (const device of sim.devices) {
        const copies = await editLibrary(device, (library) =>
          library.notebooks
            .list({ includeTrashed: true })
            .filter((entry) => entry.recoveredFrom === notebookId),
        );
        expect(copies.map((entry) => entry.title)).toEqual(['Recovered Field Notes']);
        const strokes = await allStrokes(device);
        expect(strokes.get('older')).toEqual([strokeBytes('older')]);
        expect(strokes.get('p3')).toEqual([strokeBytes('p3')]);
        const local = await localDocIds(sim, device);
        expect(local).not.toContain(notebookDocId(notebookId));
        expect(local).not.toContain(pageDocId(pageId));
        expect(await reconstructionProblems(sim, device)).toEqual([]);
      }
      expect(liveSyncFiles(sim).some((entry) => entry.file.appProperties.nb === notebookId)).toBe(
        false,
      );
      expect(await convergenceProblems(sim)).toEqual([]);
    }

    it('3c by the cycle: the offline strokes end in a recovered copy, none in the purged notebook', async () => {
      const { sim, b, notebookId, pageId, lateFiles } = await purgedWhileOffline(
        9131,
        'purge-pull-first-cycle',
      );
      try {
        b.online.setOnline(true);
        await sim.sync(1);
        expect(lateFiles()).toEqual([]);
        await sim.converge();
        expect(lateFiles()).toEqual([]);
        await expectSavedEverywhere(sim, notebookId, pageId);
      } finally {
        await sim.dispose();
      }
    }, 60_000);

    it('3c by pushOnHide right after the reconnect: nothing is pushed before that pull', async () => {
      const { sim, b, notebookId, pageId, lateFiles } = await purgedWhileOffline(
        9132,
        'purge-pull-first-hide',
      );
      try {
        b.online.setOnline(true);
        b.visibility.setVisible(false);
        expect(await sim.drain(b.engine().handle.pushOnHide(), 'hide push')).toBe('nothing');
        expect(lateFiles()).toEqual([]);
        await sim.converge();
        expect(lateFiles()).toEqual([]);
        await expectSavedEverywhere(sim, notebookId, pageId);
      } finally {
        await sim.dispose();
      }
    }, 60_000);
  });

  describe('"moved to Trash on another device" (B11-fix ruling 5)', () => {
    it('is announced when this device lately wrote only on a page of the notebook (P2)', async () => {
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9103,
        prefix: 'b11-trashed-page',
      });
      try {
        await sim.settle();
        const [a, b] = [sim.device(0), sim.device(1)];
        const { notebookId, pageId } = await createNotebook(a, 'Old Notebook');
        await sim.converge();
        // Ten days later b writes on the page; b never changed the notebook's `nb:` doc.
        await sim.advance(10 * DAY);
        await addStroke(b, pageId, 'today');
        await sim.converge();
        b.events.length = 0;
        await trashNotebook(a, notebookId);
        await sim.converge();
        expect(b.events).toEqual([{ type: 'trashedElsewhere', notebookId }]);
        // a moved it to Trash itself: nothing to announce there.
        expect(a.events).toEqual([]);
      } finally {
        await sim.dispose();
      }
    }, 60_000);

    it('is not announced for a notebook deleted forever while this device was offline (P2)', async () => {
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9153,
        prefix: 'b11-trashed-purged',
      });
      try {
        await sim.settle();
        const [a, b] = [sim.device(0), sim.device(1)];
        const { notebookId, pageId } = await createNotebook(b, 'Purged Elsewhere');
        await addStroke(b, pageId, 'before');
        await sim.converge();
        b.online.setOnline(false);
        await trashNotebook(a, notebookId);
        await purgeNotebook(sim, a, notebookId);
        await sim.sync(0);
        b.events.length = 0;
        b.online.setOnline(true);
        await sim.converge();
        // b pulled a purge tombstone (`deletedAt` set, valid marker), not a notebook in Trash.
        const entry = await entryOf(b, notebookId);
        expect(entry !== undefined && isPurgeValid(entry)).toBe(true);
        expect(b.events).toEqual([]);
        expect(await localDocIds(sim, b)).not.toContain(notebookDocId(notebookId));
      } finally {
        await sim.dispose();
      }
    }, 60_000);

    it("clears an orphan page of a purged notebook whose nb: doc never reached this device on resolve('repair') (Q3 R2)", async () => {
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9154,
        prefix: 'q3-r2-orphan-repair',
      });
      try {
        await sim.settle();
        const [a, b] = [sim.device(0), sim.device(1)];
        const { notebookId, pageId } = await createNotebook(a, 'Orphan Target');
        await addStroke(a, pageId, 's1');
        await sim.converge();

        // Purge on a, then simulate b receiving `lib` tombstone + `pg:` without `nb:` (e.g. local orphan `pg:` left behind).
        await trashNotebook(a, notebookId);
        await purgeNotebook(sim, a, notebookId);
        await sim.sync(0);
        await sim.sync(1);
        expect(await localDocIds(sim, b)).not.toContain(pageDocId(pageId));

        // Seed an orphan `pg:` doc on b whose `nb:` doc is absent (simulating partial delivery before purge).
        const orphanPageId = b.services().ids.newId();
        await b.edit(pageDocId(orphanPageId), (doc, services) => {
          const pg = pageOf(doc, services.model);
          pg.ensureMeta({ notebookId, pageId: orphanPageId });
          pg.setStroke('orphan-stroke', new Uint8Array([9, 8, 7]));
        });
        await b.services().docStore.flush();
        expect(await localDocIds(sim, b)).toContain(pageDocId(orphanPageId));

        // Normal sync does not scan orphan pages; `resolve('repair')` does, recovering unuploaded strokes first.
        await sim.drain(b.engine().handle.resolve('repair'), 'repair');
        await sim.settle();
        expect(await localDocIds(sim, b)).not.toContain(pageDocId(orphanPageId));

        // The unuploaded orphan stroke was recovered into a new notebook before purging the orphan `pg:` doc.
        const recovered = b
          .services()
          .library()
          .notebooks.list()
          .filter((n) => n.recoveredFrom === notebookId);
        expect(recovered).toHaveLength(1);
        // The copy holds the orphan's stroke, byte for byte (Q3 fix round 1, ruling 4).
        expect((await allStrokes(b)).get('orphan-stroke')).toEqual([new Uint8Array([9, 8, 7])]);
      } finally {
        await sim.dispose();
      }
    }, 60_000);

    it('a normal full reconciliation leaves that orphan page and its stroke alone and makes no copy (Q3 fix round 1, ruling 4)', async () => {
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9157,
        prefix: 'q3-r2-orphan-normal',
      });
      try {
        await sim.settle();
        const [a, b] = [sim.device(0), sim.device(1)];
        const { notebookId, pageId } = await createNotebook(a, 'Orphan Target');
        await addStroke(a, pageId, 's1');
        await sim.converge();
        await trashNotebook(a, notebookId);
        await purgeNotebook(sim, a, notebookId);
        await sim.sync(0);
        await sim.sync(1);
        expect(await localDocIds(sim, b)).not.toContain(notebookDocId(notebookId));

        const orphanPageId = b.services().ids.newId();
        await b.edit(pageDocId(orphanPageId), (doc, services) => {
          const pg = pageOf(doc, services.model);
          pg.ensureMeta({ notebookId, pageId: orphanPageId });
          pg.setStroke('orphan-stroke', new Uint8Array([9, 8, 7]));
        });
        await b.services().docStore.flush();

        // A full reconciliation falls due: it sweeps, but only Repair scans for orphan pages.
        const before = await lastReconcileAt(sim, b);
        await sim.advance(RECONCILE_INTERVAL_MS + MINUTE);
        await sim.sync(1);
        expect(await lastReconcileAt(sim, b)).not.toEqual(before);

        expect(await localDocIds(sim, b)).toContain(pageDocId(orphanPageId));
        expect((await readStrokes(b, orphanPageId)).get('orphan-stroke')).toEqual(
          new Uint8Array([9, 8, 7]),
        );
        const copies = await editLibrary(b, (library) =>
          library.notebooks
            .list({ includeTrashed: true })
            .filter((entry) => entry.recoveredFrom === notebookId),
        );
        expect(copies).toEqual([]);
      } finally {
        await sim.dispose();
      }
    }, 60_000);
  });

  describe("a purged page's own work survives its notebook's purge (Q3 fix round 1, ruling 3; D8)", () => {
    it('keeps strokes written on a page that is on screen here while another device deletes the page, then its notebook, forever', async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 9156, prefix: 'q3-f3-remote' });
      try {
        await sim.settle();
        const [a, b] = [sim.device(0), sim.device(1)];
        const { notebookId, pageId } = await createNotebook(a, 'Seminar');
        const keptPageId = await addPage(a, notebookId);
        await addStroke(a, pageId, 'p-shared');
        await addStroke(a, keptPageId, 'k-shared');
        await sim.converge();

        // The page is on screen on b: every sweep on b skips it while it is open.
        const services = b.services();
        await sim.drain(services.docStore.open(pageDocId(pageId)), 'hold the page open');
        try {
          await trashPage(a, notebookId, pageId);
          await purgePage(sim, a, notebookId, pageId);
          await sim.sync(0);
          await sim.sync(1);
          // b holds the page's purge marker, and the page's doc, which is still open.
          const marker = await pageEntryOf(b, notebookId, pageId);
          expect(marker !== undefined && isPurgeValid(marker)).toBe(true);
          expect(await localDocIds(sim, b)).toContain(pageDocId(pageId));

          // b keeps writing on the open page, then a deletes the notebook forever.
          await sim.advance(MINUTE);
          await addStroke(b, pageId, 'p-late');
          await sim.sync(1);
          await sim.advance(MINUTE);
          await trashNotebook(a, notebookId);
          await purgeNotebook(sim, a, notebookId);
          await sim.sync(0);
          await sim.sync(1);
          expect(await localDocIds(sim, b)).toContain(pageDocId(pageId));
        } finally {
          services.docStore.release(pageDocId(pageId));
        }

        // The page is closed; the next sweep (the daily reconciliation here) handles the notebook.
        await sim.advance(RECONCILE_INTERVAL_MS + MINUTE);
        await sim.sync(1);
        await sim.converge();

        for (const device of [a, b]) {
          const label = `device ${String(device.index)}`;
          const copies = await editLibrary(device, (library) =>
            library.notebooks
              .list({ includeTrashed: true })
              .filter((entry) => entry.recoveredFrom === notebookId),
          );
          expect(
            copies.map((entry) => entry.title),
            label,
          ).toEqual(['Recovered Seminar']);
          const [copy] = copies;
          expect(copy, label).toBeDefined();
          if (copy !== undefined) {
            // The purged page comes back as a visible page of the copy, next to the live one.
            expect(await readPages(device, copy.id), label).toHaveLength(2);
          }
          const strokes = await allStrokes(device);
          expect(strokes.get('p-late'), label).toEqual([strokeBytes('p-late')]);
          expect(strokes.get('k-shared'), label).toEqual([strokeBytes('k-shared')]);
          const local = await localDocIds(sim, device);
          expect(local, label).not.toContain(notebookDocId(notebookId));
          expect(local, label).not.toContain(pageDocId(pageId));
          expect(await reconstructionProblems(sim, device), label).toEqual([]);
        }
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    }, 60_000);
  });
});
