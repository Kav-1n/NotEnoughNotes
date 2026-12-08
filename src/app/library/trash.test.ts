import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocInUseError, type LocalStore } from '@/storage';
import type * as PurgeModule from '@/storage/purge';
import {
  type DocId,
  isPurgeValid,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  TRASH_RETENTION_MS,
} from '@/model';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { createIsolatedIdb } from '@/test/data';
import { resetToasts, getActiveToast } from '../status/toasts';
import type { AppServices } from '../services';
import { createNotebook, duplicateNotebooks } from './operations';
import { restoreTrashedNotebook } from './restore';
import { deleteFromTrash, emptyTrash, runTrashExpirySweep, trashDaysLeft } from './trash';

// Counts `purgeLocal` calls and injects failures around them; the rest is the real module.
const purgeHooks = vi.hoisted(() => ({
  calls: 0,
  /** Thrown instead of purging. */
  fail: null as Error | null,
  /** Runs after the real `purgeLocal` rejects, before `trash.ts` sees the error. */
  onError: null as (() => void) | null,
}));

vi.mock('@/storage/purge', async (importOriginal) => {
  const original = await importOriginal<typeof PurgeModule>();
  return {
    ...original,
    purgeLocal: async (...args: Parameters<typeof original.purgeLocal>) => {
      purgeHooks.calls += 1;
      if (purgeHooks.fail !== null) throw purgeHooks.fail;
      try {
        await original.purgeLocal(...args);
      } catch (error) {
        purgeHooks.onError?.();
        throw error;
      }
    },
  };
});

const handles: TestServicesHandle[] = [];

async function setup(options: Parameters<typeof createTestServices>[0] = {}) {
  const handle = await createTestServices({ indexedDB: createIsolatedIdb().indexedDB, ...options });
  handles.push(handle);
  return { handle, services: handle.services };
}

async function docExists(store: LocalStore, id: string): Promise<boolean> {
  return store.tx(['docs', 'ops'], 'readonly', async (tx) => {
    if ((await tx.objectStore('docs').get(id)) !== undefined) return true;
    return (await tx.objectStore('ops').getAll()).some((op) => op.docId === id);
  });
}

async function addNotebook(services: AppServices, title: string, folder: string | null = null) {
  return createNotebook(
    services,
    {
      title,
      folder,
      cover: { kind: 'page1' },
      defaults: { size: { w: 595, h: 842 }, template: { kind: 'lined' }, paper: 'white' },
    },
    (write) => services.library.doc.transact(write, 'local'),
  );
}

/** A notebook whose first page holds a stroke, so the page has stored ops to purge. */
async function addInkedNotebook(services: AppServices, title: string) {
  const entry = await addNotebook(services, title);
  const nbId = notebookDocId(entry.id);
  const nbDoc = await services.docStore.open(nbId);
  const pageId = notebookOf(nbDoc, services.model).pages.list()[0]?.id;
  services.docStore.release(nbId);
  if (pageId === undefined) throw new Error(`Notebook ${entry.id} has no page.`);
  const pgId: DocId = pageDocId(pageId);
  const pgDoc = await services.docStore.open(pgId);
  pageOf(pgDoc, services.model).setStroke('s-ink', new Uint8Array([1, 2, 3, 4]), 'local');
  services.docStore.release(pgId);
  await services.docStore.flush();
  return { entry, nbId, pgId };
}

/** A trashed notebook whose first page is open, as while the thumbnail service renders its cover. */
async function trashedDuringCoverRender(services: AppServices, title: string) {
  const notebook = await addInkedNotebook(services, title);
  services.library.accessor.trash(notebook.entry.id, 'local');
  await services.docStore.flush();
  await services.docStore.open(notebook.pgId);
  return notebook;
}

async function waitUntilPurged(store: LocalStore, ...ids: string[]): Promise<void> {
  await vi.waitFor(
    async () => {
      for (const id of ids) expect(await docExists(store, id)).toBe(false);
    },
    { timeout: 5_000, interval: 20 },
  );
}

async function settle(rounds = 10): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

afterEach(async () => {
  resetToasts();
  vi.restoreAllMocks();
  purgeHooks.calls = 0;
  purgeHooks.fail = null;
  purgeHooks.onError = null;
  while (handles.length > 0) await handles.pop()?.dispose();
});

describe('trashDaysLeft', () => {
  it('starts at 30 days and rounds up, never below 0', () => {
    const now = 1_700_000_000_000;
    expect(trashDaysLeft(now, now)).toBe(30);
    expect(trashDaysLeft(now, now + TRASH_RETENTION_MS - 60_000)).toBe(1);
    expect(trashDaysLeft(now, now + TRASH_RETENTION_MS + 1)).toBe(0);
  });
});

describe('LIB-4 trash expiry and purge (D8)', () => {
  it('keeps a notebook trashed for 29d 23h and purges it after 30d + 1m (markPurged → flush → purgeLocal)', async () => {
    const { handle, services } = await setup();
    const entry = await addNotebook(services, 'Old');
    services.library.accessor.trash(entry.id, 'local');
    await services.docStore.flush();
    const store = handle.services.store;

    handle.clock.advance(TRASH_RETENTION_MS - 60 * 60 * 1000);
    await runTrashExpirySweep(services);
    expect(services.library.accessor.notebooks.get(entry.id)?.purgedAt).toBeUndefined();
    expect(await docExists(store, notebookDocId(entry.id))).toBe(true);

    handle.clock.advance(60 * 60 * 1000 + 60_000);
    await runTrashExpirySweep(services);
    expect(services.library.accessor.listTrash()).toHaveLength(0);
    expect(services.library.accessor.notebooks.get(entry.id)?.purgedAt).toBeDefined();
    expect(await docExists(store, notebookDocId(entry.id))).toBe(false);
  });

  it('is idempotent and single-flight', async () => {
    const { services, handle } = await setup();
    const entry = await addNotebook(services, 'Twice');
    services.library.accessor.trash(entry.id, 'local');
    handle.clock.advance(TRASH_RETENTION_MS + 1000);
    const first = runTrashExpirySweep(services);
    expect(runTrashExpirySweep(services)).toBe(first);
    await first;
    await expect(runTrashExpirySweep(services)).resolves.toBeUndefined();
    expect(services.library.accessor.listTrash()).toHaveLength(0);
  });

  it('keeps an entry whose deletedAt lies in the future (clock skew)', async () => {
    const { services, handle } = await setup();
    const entry = await addNotebook(services, 'Skewed');
    handle.clock.advance(5 * 24 * 60 * 60 * 1000);
    services.library.accessor.trash(entry.id, 'local');
    handle.clock.setWall(handle.clock.now() - 40 * 24 * 60 * 60 * 1000);
    await runTrashExpirySweep(services);
    expect(services.library.accessor.listTrash().map((item) => item.id)).toEqual([entry.id]);
  });

  it('skips cleanly on DocInUseError and finishes on the next sweep', async () => {
    const { services, handle } = await setup();
    const entry = await addNotebook(services, 'Busy');
    services.library.accessor.trash(entry.id, 'local');
    handle.clock.advance(TRASH_RETENTION_MS + 1000);
    const docId = notebookDocId(entry.id);
    await services.docStore.open(docId);

    await expect(runTrashExpirySweep(services)).resolves.toBeUndefined();
    // The valid purge marker persisted; the data is not deleted yet.
    expect(await docExists(handle.services.store, docId)).toBe(true);
    expect(services.library.accessor.notebooks.get(entry.id)?.purgedAt).toBeDefined();

    services.docStore.release(docId);
    await runTrashExpirySweep(services);
    expect(await docExists(handle.services.store, docId)).toBe(false);
    expect(DocInUseError).toBeDefined();
  });

  it('deleteFromTrash ignores a stale confirmation for a notebook that was restored and re-trashed', async () => {
    const { services, handle } = await setup();
    const entry = await addNotebook(services, 'Stale');
    services.library.accessor.trash(entry.id, 'local');
    const stale = services.library.accessor.listTrash()[0];
    expect(stale).toBeDefined();
    handle.clock.advance(1000);
    services.library.accessor.restore(entry.id, 'local');
    handle.clock.advance(1000);
    services.library.accessor.trash(entry.id, 'local');
    if (stale !== undefined) await deleteFromTrash(services, stale);
    expect(services.library.accessor.listTrash()).toHaveLength(1);
    expect(await docExists(handle.services.store, notebookDocId(entry.id))).toBe(true);
  });

  it('Empty Trash purges notebooks and folders', async () => {
    const { services, handle } = await setup();
    const a = await addNotebook(services, 'A');
    const folder = services.library.accessor.folders.create({ name: 'F' }, 'local');
    services.library.accessor.trash(a.id, 'local');
    services.library.accessor.trash({ kind: 'folder', id: folder.id }, 'local');
    await emptyTrash(services);
    expect(services.library.accessor.listTrash()).toHaveLength(0);
    expect(await docExists(handle.services.store, notebookDocId(a.id))).toBe(false);
  });

  it('does nothing when lib is read-only', async () => {
    const { services, handle } = await setup();
    const entry = await addNotebook(services, 'RO');
    services.library.accessor.trash(entry.id, 'local');
    handle.clock.advance(TRASH_RETENTION_MS + 1000);
    vi.spyOn(services.model, 'isReadOnly').mockReturnValue(true);
    await runTrashExpirySweep(services);
    expect(services.library.accessor.notebooks.get(entry.id)?.purgedAt).toBeUndefined();
  });
});

describe('LIB-4 a purge skipped on DocInUseError finishes once the doc is released', () => {
  const runs = [
    { name: 'the expiry sweep', run: (services: AppServices) => runTrashExpirySweep(services) },
    {
      name: 'Delete now',
      run: (services: AppServices) => {
        const [item] = services.library.accessor.listTrash();
        if (item === undefined) throw new Error('The trash is empty.');
        return deleteFromTrash(services, item);
      },
    },
    { name: 'Empty Trash', run: (services: AppServices) => emptyTrash(services) },
  ];

  it.each(runs)(
    '$name: completes after the cover render releases the page, with no second call',
    async ({ run }) => {
      const { services, handle } = await setup();
      const store = handle.services.store;
      const { entry, pgId, nbId } = await trashedDuringCoverRender(services, 'Cover render');
      handle.clock.advance(TRASH_RETENTION_MS + 60_000);
      expect(await docExists(store, pgId)).toBe(true);

      purgeHooks.calls = 0;
      await run(services);
      // The card is gone and the purge marker persisted; the held page is still on the device.
      expect(services.library.accessor.listTrash()).toHaveLength(0);
      expect(services.library.accessor.notebooks.get(entry.id)?.purgedAt).toBeDefined();
      expect(await docExists(store, pgId)).toBe(true);
      expect(purgeHooks.calls).toBe(1);

      services.docStore.release(pgId);
      await waitUntilPurged(store, pgId, nbId);
      expect(purgeHooks.calls).toBe(2);
    },
  );

  it('keeps one waiter and makes no further attempt while the page stays open', async () => {
    const { services, handle } = await setup();
    const store = handle.services.store;
    const { pgId, nbId } = await trashedDuringCoverRender(services, 'Open editor');
    const other = await addNotebook(services, 'Other');
    handle.clock.advance(TRASH_RETENTION_MS + 60_000);
    const whenReleased = vi.spyOn(services.docStore, 'whenReleased');

    purgeHooks.calls = 0;
    await runTrashExpirySweep(services);
    expect(purgeHooks.calls).toBe(1);
    expect(whenReleased).toHaveBeenCalledTimes(1);

    // Time passes and other docs come and go: nothing retries while the page stays open.
    const otherId = notebookDocId(other.id);
    await services.docStore.open(otherId);
    services.docStore.release(otherId);
    handle.clock.advance(10 * 60_000);
    await settle();
    expect(purgeHooks.calls).toBe(1);

    // A later sweep tries once more but adds no second waiter for the same page.
    await runTrashExpirySweep(services);
    expect(purgeHooks.calls).toBe(2);
    expect(whenReleased).toHaveBeenCalledTimes(1);

    // With a second holder, only the release of the last one retries.
    await services.docStore.open(pgId);
    services.docStore.release(pgId);
    await settle();
    expect(purgeHooks.calls).toBe(2);
    expect(await docExists(store, pgId)).toBe(true);

    services.docStore.release(pgId);
    await waitUntilPurged(store, pgId, nbId);
    expect(purgeHooks.calls).toBe(3);
  });

  it('tries once more at once when the holder let go before the error arrived', async () => {
    const { services, handle } = await setup();
    const { pgId, nbId } = await trashedDuringCoverRender(services, 'Race');
    const whenReleased = vi.spyOn(services.docStore, 'whenReleased');
    purgeHooks.onError = () => {
      purgeHooks.onError = null;
      services.docStore.release(pgId);
    };

    purgeHooks.calls = 0;
    await emptyTrash(services);
    expect(purgeHooks.calls).toBe(2);
    expect(whenReleased).not.toHaveBeenCalled();
    expect(await docExists(handle.services.store, pgId)).toBe(false);
    expect(await docExists(handle.services.store, nbId)).toBe(false);
  });

  it('stops after two attempts for a doc nobody holds, and the next sweep finishes', async () => {
    const { services, handle } = await setup();
    const store = handle.services.store;
    const { entry, pgId } = await addInkedNotebook(services, 'Busy elsewhere');
    services.library.accessor.trash(entry.id, 'local');
    handle.clock.advance(TRASH_RETENTION_MS + 60_000);
    const whenReleased = vi.spyOn(services.docStore, 'whenReleased');
    // Stands in for a doc that gains ops after every snapshot (another tab writing to it).
    purgeHooks.fail = new DocInUseError(pgId);

    purgeHooks.calls = 0;
    await emptyTrash(services);
    await settle();
    expect(purgeHooks.calls).toBe(2);
    expect(whenReleased).not.toHaveBeenCalled();
    expect(await docExists(store, pgId)).toBe(true);

    purgeHooks.fail = null;
    await runTrashExpirySweep(services);
    expect(purgeHooks.calls).toBe(3);
    expect(await docExists(store, pgId)).toBe(false);
  });

  it('runs no retry after the services are disposed', async () => {
    const { services, handle } = await setup();
    const { pgId } = await trashedDuringCoverRender(services, 'Dispose');

    purgeHooks.calls = 0;
    await emptyTrash(services);
    expect(purgeHooks.calls).toBe(1);

    await handle.dispose();
    services.docStore.release(pgId);
    await settle();
    expect(purgeHooks.calls).toBe(1);
  });

  const changes = [
    {
      name: 'restored',
      change: (services: AppServices, id: string) => {
        services.library.accessor.notebooks.restore(id, 'local');
      },
    },
    {
      name: 'gone from the library',
      change: (services: AppServices, id: string) => {
        services.library.doc.transact(() => {
          services.library.doc.getMap('notebooks').delete(id);
        }, 'local');
      },
    },
  ];

  it.each(changes)(
    'the retry reads the current library and deletes nothing when the entry is $name before the release',
    async ({ change }) => {
      const { services, handle } = await setup();
      const store = handle.services.store;
      const { entry, pgId, nbId } = await trashedDuringCoverRender(services, 'Changed');

      purgeHooks.calls = 0;
      await emptyTrash(services);
      expect(purgeHooks.calls).toBe(1);

      change(services, entry.id);
      expect(isPurgeValid(services.library.accessor.notebooks.get(entry.id))).toBe(false);
      const read = vi.spyOn(services.library.accessor.notebooks, 'get');
      services.docStore.release(pgId);
      // The retry ran: it looked the entry up again ...
      await vi.waitFor(
        () => {
          expect(read).toHaveBeenCalledWith(entry.id);
        },
        { timeout: 5_000, interval: 20 },
      );
      await settle();
      // ... and, finding it no longer validly purged, called no purge and deleted nothing.
      expect(purgeHooks.calls).toBe(1);
      expect(await docExists(store, pgId)).toBe(true);
      expect(await docExists(store, nbId)).toBe(true);
    },
  );
});

describe('restore.ts (B11w seam)', () => {
  it('restores to the original folder with exactly one restoredToFolder toast', async () => {
    const { services } = await setup();
    const folder = services.library.accessor.folders.create({ name: 'Work' }, 'local');
    const entry = await addNotebook(services, 'In folder', folder.id);
    services.library.accessor.trash(entry.id, 'local');
    await restoreTrashedNotebook(services, entry.id);
    const restored = services.library.accessor.notebooks.get(entry.id);
    expect(restored?.deletedAt).toBeUndefined();
    expect(restored?.folder).toBe(folder.id);
    expect(getActiveToast()?.message).toBe('Restored to Work');
  });

  it('restores to the library root when the folder is trashed', async () => {
    const { services } = await setup();
    const folder = services.library.accessor.folders.create({ name: 'Gone' }, 'local');
    const entry = await addNotebook(services, 'Orphan', folder.id);
    services.library.accessor.trash(entry.id, 'local');
    services.library.accessor.trash({ kind: 'folder', id: folder.id }, 'local');
    await restoreTrashedNotebook(services, entry.id);
    expect(services.library.accessor.notebooks.get(entry.id)?.folder).toBeNull();
    expect(getActiveToast()?.message).toBe('Restored to Library because its folder was deleted');
  });
});

describe('LIB-2 duplicateNotebooks (recordingId preservation & edit isolation)', () => {
  it('preserves recordingId keys and keeps edits on the copy isolated from the original', async () => {
    const { services } = await setup();
    const original = await addNotebook(services, 'Orig');

    const origNbDoc = await services.docStore.open(notebookDocId(original.id));
    const origNb = notebookOf(origNbDoc, services.model);
    origNb.recordings.create({ id: 'rec-keep-1', title: 'Lecture 1' }, 'local');
    const origPageId = origNb.pages.list()[0]?.id ?? '';
    services.docStore.release(notebookDocId(original.id));
    await services.docStore.flush();

    await duplicateNotebooks(services, [original]);
    const copy = services.library.accessor.notebooks
      .list()
      .find((entry) => entry.id !== original.id);
    expect(copy?.title).toBe('Orig copy');
    expect(copy).toBeDefined();
    if (!copy) return;

    const copyNbDoc = await services.docStore.open(notebookDocId(copy.id));
    const copyNb = notebookOf(copyNbDoc, services.model);
    expect(copyNb.recordings.get('rec-keep-1')?.title).toBe('Lecture 1');
    const copyPageId = copyNb.pages.list()[0]?.id ?? '';
    expect(copyPageId).not.toBe(origPageId);

    const copyPgDoc = await services.docStore.open(pageDocId(copyPageId));
    pageOf(copyPgDoc, services.model).setStroke('s-copy', new Uint8Array([1, 2, 3, 4]), 'local');
    services.docStore.release(pageDocId(copyPageId));
    services.docStore.release(notebookDocId(copy.id));

    const origPgDoc = await services.docStore.open(pageDocId(origPageId));
    expect(pageOf(origPgDoc, services.model).strokeIds()).toEqual([]);
    services.docStore.release(pageDocId(origPageId));
  });
});
