import { describe, expect, it, vi } from 'vitest';
import {
  createHlc,
  createOriginRegistry,
  isTrashed,
  libraryOf,
  LOAD_ORIGIN,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
} from '@/model';
import {
  isReservedClientId,
  WELCOME_NOTEBOOK_ID,
  WELCOME_SEED_CLIENT_ID,
  WELCOME_SEED_ID,
} from '@/model/seed';
import { applySeed, loadDevice, openLocalStore } from '@/storage';
import { createFakeClock, createIsolatedIdb } from '@/test/data';
import { createTestServices } from '@/test/services';
import * as Y from 'yjs';
import { createBootLoadDeviceOptions } from '../services/boot';
import { shouldAutoOpenWelcome } from './firstRun';
import { reopenWelcome } from './reopen';
import loadSeed, { buildWelcomeSeedBundle } from './welcomeSeed';

async function digestBundle(bundle: ReturnType<typeof buildWelcomeSeedBundle>): Promise<string> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [enc.encode(bundle.id), enc.encode(String(bundle.clientId))];
  for (const item of bundle.updates) {
    parts.push(enc.encode(item.docId), item.updateV2);
  }
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    combined.set(part, offset);
    offset += part.byteLength;
  }
  const digest = await crypto.subtle.digest('SHA-256', combined);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

describe('[ONB-1] Welcome seed determinism, ARCH §5 step 4 / D9 / ADR-0003 §4, R15, R7, and first-run production path', () => {
  it('builds byte-identically twice and reserves WELCOME_SEED_CLIENT_ID', async () => {
    expect(isReservedClientId(WELCOME_SEED_CLIENT_ID)).toBe(true);

    const a = buildWelcomeSeedBundle();
    const b = await loadSeed();

    expect(a.id).toBe(WELCOME_SEED_ID);
    expect(a.clientId).toBe(WELCOME_SEED_CLIENT_ID);
    expect(a.updates.length).toBe(5); // lib + nb + 3 pages
    expect(b.updates.length).toBe(a.updates.length);

    for (let i = 0; i < a.updates.length; i++) {
      expect(b.updates[i]?.docId).toBe(a.updates[i]?.docId);
      expect(Array.from(b.updates[i]?.updateV2 ?? [])).toEqual(
        Array.from(a.updates[i]?.updateV2 ?? []),
      );
    }

    const checksumA = await digestBundle(a);
    const checksumB = await digestBundle(b);
    expect(checksumA).toBe(checksumB);
    expect(checksumA).toMatch(/^[0-9a-f]{64}$/);
  });

  it('ARCH §5 step 4 / D9 / ADR-0003 §4: loadDevice applies seed idempotently with local:false and userEdit:false', async () => {
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });

    try {
      const info1 = await loadDevice(store, createBootLoadDeviceOptions({ clock }));
      expect(info1.firstRun).toBe(true);

      const ops1 = await store.tx(['ops'], 'readonly', async (tx) =>
        tx.objectStore('ops').getAll(),
      );
      expect(ops1.length).toBe(5);
      for (const op of ops1) {
        expect(op.local).toBe(false);
        expect(op.userEdit).toBe(false);
      }

      // Second applySeed is idempotent (applied: false) and adds no new ops
      const second = await applySeed(store, {
        bundle: buildWelcomeSeedBundle(),
        hlc: info1.hlc,
        clock,
      });
      expect(second.applied).toBe(false);

      const ops2 = await store.tx(['ops'], 'readonly', async (tx) =>
        tx.objectStore('ops').getAll(),
      );
      expect(ops2.length).toBe(5);

      // Returning boot never re-seeds
      const info2 = await loadDevice(store, createBootLoadDeviceOptions({ clock }));
      expect(info2.firstRun).toBe(false);
    } finally {
      store.close();
    }
  });

  it('R15: trash made on device A after seed wins merge on fresh device B', () => {
    const bundle = buildWelcomeSeedBundle();
    const libUpdate = bundle.updates.find((u) => u.docId === 'lib')?.updateV2;
    expect(libUpdate).toBeDefined();
    if (!libUpdate) return;

    const clock = createFakeClock();
    const docA = new Y.Doc({ guid: 'lib', gc: true });
    const docB = new Y.Doc({ guid: 'lib', gc: true });
    try {
      Y.applyUpdateV2(docA, libUpdate, LOAD_ORIGIN);
      Y.applyUpdateV2(docB, libUpdate, LOAD_ORIGIN);

      const modelA = {
        origins: createOriginRegistry(),
        hlc: createHlc({
          clock,
          initial: { ms: clock.now() + 10_000, counter: 1 },
        }),
        clock,
        ids: { newId: () => 'id00000000000001' },
        deviceId: 'deviceA000000001',
        isReadOnly: () => false,
      };
      const libA = libraryOf(docA, modelA);
      libA.trash({ kind: 'notebook', id: WELCOME_NOTEBOOK_ID });

      const deltaFromA = Y.encodeStateAsUpdateV2(docA);
      Y.applyUpdateV2(docB, deltaFromA, 'remote');

      const libB = libraryOf(docB, modelA);
      const entryB = libB.notebooks.get(WELCOME_NOTEBOOK_ID);
      expect(entryB).not.toBeNull();
      expect(entryB !== null && isTrashed(entryB)).toBe(true);
    } finally {
      docA.destroy();
      docB.destroy();
    }
  });

  it('R7 reopenWelcome covers all 4 paths and never re-creates WELCOME_NOTEBOOK_ID', async () => {
    const handle = await createTestServices();
    const navigate = vi.fn();
    const router = { navigate };
    try {
      // Seed WELCOME_NOTEBOOK_ID directly via applySeed into the test store & open lib
      const bundle = buildWelcomeSeedBundle();
      const libUpdate = bundle.updates.find((u) => u.docId === 'lib')?.updateV2;
      if (libUpdate) {
        Y.applyUpdateV2(handle.services.library.doc, libUpdate, LOAD_ORIGIN);
      }

      // Path 1: live WELCOME_NOTEBOOK_ID -> opens directly
      const res1 = await reopenWelcome(
        handle.services as unknown as Parameters<typeof reopenWelcome>[0],
        router,
      );
      expect(res1).toEqual({ path: 'live', notebookId: WELCOME_NOTEBOOK_ID });
      expect(navigate).toHaveBeenLastCalledWith({
        kind: 'editor',
        notebookId: WELCOME_NOTEBOOK_ID,
      });

      // Path 2: trashed WELCOME_NOTEBOOK_ID -> restores and opens
      handle.services.library.accessor.trash({ kind: 'notebook', id: WELCOME_NOTEBOOK_ID });
      const res2 = await reopenWelcome(
        handle.services as unknown as Parameters<typeof reopenWelcome>[0],
        router,
      );
      expect(res2).toEqual({ path: 'restored', notebookId: WELCOME_NOTEBOOK_ID });
      const restoredEntry = handle.services.library.accessor.notebooks.get(WELCOME_NOTEBOOK_ID);
      expect(restoredEntry !== null && !isTrashed(restoredEntry)).toBe(true);

      // Purge WELCOME_NOTEBOOK_ID so paths 3 & 4 must never re-create it
      handle.services.library.accessor.trash({ kind: 'notebook', id: WELCOME_NOTEBOOK_ID });
      handle.services.library.accessor.markPurged({ kind: 'notebook', id: WELCOME_NOTEBOOK_ID });

      // Path 4: missing -> creates a fresh copy with new id and records it in onboarding.welcomeCopies
      const res4 = await reopenWelcome(
        handle.services as unknown as Parameters<typeof reopenWelcome>[0],
        router,
      );
      expect(res4.path).toBe('createdCopy');
      expect(res4.notebookId).not.toBe(WELCOME_NOTEBOOK_ID);
      expect(handle.services.device.get('onboarding.welcomeCopies')).toEqual([res4.notebookId]);

      // Verify the fresh copy has 3 populated pages
      const nbDoc = await handle.services.docStore.open(notebookDocId(res4.notebookId));
      const pages = notebookOf(nbDoc, handle.services.model).pages.list();
      expect(pages.length).toBe(3);
      const p1Doc = await handle.services.docStore.open(pageDocId(pages[0]?.id ?? ''));
      expect(pageOf(p1Doc, handle.services.model).strokeIds().length).toBeGreaterThan(0);
      handle.services.docStore.release(pageDocId(pages[0]?.id ?? ''));
      handle.services.docStore.release(notebookDocId(res4.notebookId));

      // Path 3: existing copy in onboarding.welcomeCopies -> opens newest and drops dead ids
      await handle.services.device.set('onboarding.welcomeCopies', ['dead-id', res4.notebookId]);
      const res3 = await reopenWelcome(
        handle.services as unknown as Parameters<typeof reopenWelcome>[0],
        router,
      );
      expect(res3).toEqual({ path: 'existingCopy', notebookId: res4.notebookId });
      expect(handle.services.device.get('onboarding.welcomeCopies')).toEqual([res4.notebookId]);
    } finally {
      await handle.dispose();
    }
  });

  it('production clean-first-run path always seeds and auto-navigates on default Library URL only', async () => {
    const handle = await createTestServices();
    try {
      // Production boot options always include loadSeed
      const bootOpts = createBootLoadDeviceOptions({ clock: handle.clock });
      expect(typeof bootOpts.loadSeed).toBe('function');

      // Seed failed / absent -> stay on Library
      expect(
        shouldAutoOpenWelcome({
          firstRun: true,
          startHash: '',
          initialRoute: { kind: 'library' },
          library: handle.services.library.accessor,
          device: handle.services.device,
        }),
      ).toBe(false);

      // Apply Welcome seed
      const bundle = buildWelcomeSeedBundle();
      const libUpdate = bundle.updates.find((u) => u.docId === 'lib')?.updateV2;
      if (libUpdate) {
        Y.applyUpdateV2(handle.services.library.doc, libUpdate, LOAD_ORIGIN);
      }

      // Clean first run on default Library URL ('', '#', '#/') -> auto-navigate
      for (const startHash of ['', '#', '#/']) {
        expect(
          shouldAutoOpenWelcome({
            firstRun: true,
            startHash,
            initialRoute: { kind: 'library' },
            library: handle.services.library.accessor,
            device: handle.services.device,
          }),
        ).toBe(true);
      }

      // Deep link wins
      expect(
        shouldAutoOpenWelcome({
          firstRun: true,
          startHash: '#/settings/general',
          initialRoute: { kind: 'settings', section: 'general' },
          library: handle.services.library.accessor,
          device: handle.services.device,
        }),
      ).toBe(false);

      // Returning device stays on Library
      expect(
        shouldAutoOpenWelcome({
          firstRun: false,
          startHash: '',
          initialRoute: { kind: 'library' },
          library: handle.services.library.accessor,
          device: handle.services.device,
        }),
      ).toBe(false);

      // Completed onboarding stays on Library
      await handle.services.device.set('onboarding.completed', true);
      expect(
        shouldAutoOpenWelcome({
          firstRun: true,
          startHash: '',
          initialRoute: { kind: 'library' },
          library: handle.services.library.accessor,
          device: handle.services.device,
        }),
      ).toBe(false);
    } finally {
      await handle.dispose();
    }
  });
});
