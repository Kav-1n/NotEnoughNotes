// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPurgeValid, isTrashed, notebookDocId, notebookOf } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { loadDevice, openLocalStore, type DocsMessage, type LocalStore } from '@/storage';
import { createFakeClock, createIsolatedIdb, createMemoryBroadcastHub } from '@/test/data';
import { compose } from './compose';
import type { AppServices } from './services';
import { createBootLoadDeviceOptions } from './services/boot';
import type { DeviceBroadcastMessage } from './services/device';
import { getActiveToast, resetToasts } from './status/toasts';

/**
 * Fix round 1 (docs/notes/B7-review.md #1, ruling (c)): the PDF boot's sweep of the pending-import journal, through
 * compose's real wiring. The launch's PDF boot (`installPdfBoot` → `startPdfLaunchJobs` → `sweepInterruptedImports`)
 * waits for the first idle moment, then deletes a journalled notebook doc that has no library entry through compose's
 * real `deleteFromTrash` (created, trashed, purge marker, local purge) and shows one toast with compose's `showToast`.
 * A notebook the user owns is never touched. One launch only: under Vitest's jsdom, a second compose on the same
 * fake-indexeddb database reads the stored `lib` back as corrupt ("Stored document record or op failed Yjs V2
 * decoding"), so the reload itself is `e2e/b7-pdf.spec.ts`'s row.
 */

// B13's first run (the Welcome notebook) is not this test's subject.
vi.mock(import('./onboarding/firstRun'), () => {
  throw new Error('no first run in this test');
});

const FILENAME = 'Lecture 3.pdf';
/** `PENDING_IMPORTS_KEY` (`src/features/pdf/pendingImports.ts`; the barrel keeps it out of the library entry). */
const PENDING_IMPORTS_KEY = 'pdf.pendingImports';

function journalRow(store: LocalStore): Promise<unknown> {
  return store.tx(['prefs'], 'readonly', (tx) => tx.objectStore('prefs').get(PENDING_IMPORTS_KEY));
}

async function hasDocRows(store: LocalStore, notebookId: string): Promise<boolean> {
  const docId = notebookDocId(notebookId);
  return store.tx(['docs', 'ops'], 'readonly', async (tx) => {
    if ((await tx.objectStore('docs').get(docId)) !== undefined) return true;
    return (await tx.objectStore('ops').getAll()).some((op) => op.docId === docId);
  });
}

/** Opens the app on the test's IndexedDB, as one launch does. */
async function launch(idb: ReturnType<typeof createIsolatedIdb>) {
  const clock = createFakeClock();
  const store = await openLocalStore({ name: idb.name, indexedDB: idb.indexedDB, clock });
  const device = await loadDevice(store, {
    clock,
    ids: createBootLoadDeviceOptions({ clock }).ids,
  });
  const comp = await compose({
    bridge: createFakeBridge(),
    store,
    device,
    clock,
    broadcast: createMemoryBroadcastHub<DocsMessage>().connect(),
    deviceBroadcast: createMemoryBroadcastHub<DeviceBroadcastMessage>().connect(),
    win: window,
  });
  return { store, comp };
}

/**
 * What a tab that closed mid-import leaves behind, written while the idle gate is held closed: a journalled notebook
 * doc whose pages reached the disk and that has no library entry, next to a notebook the user owns. Returns both ids.
 */
async function interruptedImport(services: AppServices): Promise<{
  readonly interrupted: string;
  readonly owned: string;
}> {
  const owned = services.ids.newId();
  services.library.accessor.create(
    { id: owned, title: 'Owned', folder: null, cover: { kind: 'page1' }, pageCount: 1 },
    'local',
  );
  const interrupted = services.ids.newId();
  await services.device.set(PENDING_IMPORTS_KEY, [
    { notebookId: interrupted, filename: FILENAME, startedAt: services.clock.now() },
  ]);
  for (const id of [owned, interrupted]) {
    const docId = notebookDocId(id);
    const nb = notebookOf(await services.docStore.open(docId), services.model);
    nb.ensureMeta({ notebookId: id }, 'local');
    nb.pages.create({}, 'local');
    services.docStore.release(docId);
  }
  await services.docStore.flush();
  return { interrupted, owned };
}

afterEach(() => {
  resetToasts();
  window.history.replaceState(null, '', '/#/');
  vi.restoreAllMocks();
});

describe('src/app/compose — region B7: the PDF boot sweeps interrupted imports (fix round 1)', () => {
  it('deletes the interrupted import through the real deleteFromTrash at the first idle moment, shows one toast and keeps the user’s notebook', async () => {
    // A focused text field holds the idle gate closed, so the boot's sweep waits while the test writes what an
    // earlier session left; the blur below is the launch's first idle moment.
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    const { comp } = await launch(createIsolatedIdb());
    try {
      const { services } = comp;
      const { interrupted, owned } = await interruptedImport(services);
      expect(services.device.get('pdf.pendingImports')).toHaveLength(1);
      expect(await hasDocRows(services.store, interrupted)).toBe(true);
      expect(getActiveToast()).toBeNull();

      field.blur();
      field.remove();
      await vi.waitFor(
        () => {
          expect(getActiveToast()?.message).toBe(
            '“Lecture 3.pdf” didn’t finish importing. Import it again.',
          );
        },
        { timeout: 15_000 },
      );
      // Deleted for good: the purge marker that reaches Drive and the other devices, and no local doc to re-link.
      const entry = services.library.accessor.notebooks.get(interrupted);
      expect(entry).toMatchObject({ id: interrupted, title: FILENAME });
      expect(isPurgeValid(entry)).toBe(true);
      await vi.waitFor(async () => {
        expect(await hasDocRows(services.store, interrupted)).toBe(false);
      });
      expect(await journalRow(services.store)).toBeUndefined();
      expect(services.device.get('pdf.pendingImports')).toEqual([]);
      // The user's notebook is untouched.
      const mine = services.library.accessor.notebooks.get(owned);
      expect(mine).toMatchObject({ title: 'Owned' });
      expect(isTrashed(mine)).toBe(false);
      expect(await hasDocRows(services.store, owned)).toBe(true);
    } finally {
      comp.dispose();
      field.remove();
    }
  });
});
