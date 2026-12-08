import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocInUseError, type LocalStore } from '@/storage';
import { notebookDocId, notebookOf, pageDocId, pageOf, TRASH_RETENTION_MS } from '@/model';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { createIsolatedIdb } from '@/test/data';
import { resetToasts, getActiveToast } from '../status/toasts';
import type { AppServices } from '../services';
import { createNotebook, duplicateNotebooks } from './operations';
import { restoreTrashedNotebook } from './restore';
import { deleteFromTrash, emptyTrash, runTrashExpirySweep, trashDaysLeft } from './trash';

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

afterEach(async () => {
  resetToasts();
  vi.restoreAllMocks();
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
