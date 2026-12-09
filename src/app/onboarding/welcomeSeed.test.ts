import { describe, expect, it, vi } from 'vitest';
import { decodeStroke, SHAPE_KIND } from '@/ink';
import { isTrashed, notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import { isReservedClientId, WELCOME_NOTEBOOK_ID, WELCOME_SEED_CLIENT_ID } from '@/model/seed';
import { applySeed, loadDevice, openLocalStore } from '@/storage';
import { createFakeClock, createIsolatedIdb } from '@/test/data';
import { createTestServices } from '@/test/services';
import { t } from '@/ui/strings';
import { createBootLoadDeviceOptions } from '../services/boot';
import { shouldAutoOpenWelcome } from './firstRun';
import { reopenWelcome } from './reopen';
import { onboardingStrings } from './strings';
import { WELCOME_TYPO_STROKES } from './welcomeContent';
import {
  WELCOME_LAYOUT,
  WELCOME_PAGE_IDS,
  WELCOME_SEED_CREATED_AT,
  WELCOME_SEED_ID,
} from './welcomeLayout';
import loadSeed, { buildWelcomeSeedBundle } from './welcomeSeed';

// If this changes, bump WELCOME_SEED_ID in src/app/onboarding/welcomeLayout.ts.
const EXPECTED_WELCOME_SEED_SHA256 =
  '5cb56f5cea9fc7ebf68fb31ddb98e4ce751aeefcd1cc0a0ca4c60f869060ad44';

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
    expect(checksumA).toBe(EXPECTED_WELCOME_SEED_SHA256);
    expect(WELCOME_SEED_CREATED_AT.ms).toBe(1_796_688_000_000);
  });

  it('HF3 copy round / ADR-0003 §1: page 2 Exercise 4 keeps the frozen v1 wording; the card copy lives in en.ts', async () => {
    const v1Title = 'Draw a rough circle and pause briefly';
    const v1Hint =
      'Hold your tip still for half a second to snap clean lines, rectangles, and circles — or use the Shapes tool.';
    expect(onboardingStrings['onboarding.seedV1Ex4Title']).toBe(v1Title);
    expect(onboardingStrings['onboarding.seedV1Ex4Hint']).toBe(v1Hint);

    const bundle = buildWelcomeSeedBundle();
    const handle = await createTestServices();
    try {
      for (const item of bundle.updates) {
        await handle.services.docStore.applyRemote(item.docId, item.updateV2, (sync) => sync);
      }
      const p2Doc = await handle.services.docStore.open(pageDocId(WELCOME_PAGE_IDS[1]));
      try {
        const frag = pageOf(p2Doc, handle.services.model).textFragment(
          `${WELCOME_PAGE_IDS[1]}-ex4-prompt`,
        );
        expect(frag).not.toBeNull();
        const xml = frag?.toJSON() ?? '';
        expect(xml).toBe(`<paragraph>4. ${v1Title}</paragraph><paragraph>${v1Hint}</paragraph>`);
        expect(xml).not.toContain(t('onboarding.ex4Title'));
        expect(xml).not.toContain(t('onboarding.ex4Hint'));
      } finally {
        handle.services.docStore.release(pageDocId(WELCOME_PAGE_IDS[1]));
      }
    } finally {
      await handle.dispose();
    }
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

  it('R15: trash made on device A after seed wins merge on fresh device B', async () => {
    const bundle = buildWelcomeSeedBundle();
    const devA = await createTestServices();
    const devB = await createTestServices();
    try {
      const libUpdate = bundle.updates.find((u) => u.docId === 'lib')?.updateV2;
      expect(libUpdate).toBeDefined();
      if (!libUpdate) return;

      await devA.services.docStore.applyRemote('lib', libUpdate, (sync) => sync);
      await devB.services.docStore.applyRemote('lib', libUpdate, (sync) => sync);

      devA.services.library.accessor.trash({ kind: 'notebook', id: WELCOME_NOTEBOOK_ID });
      await devA.services.docStore.flush();
      const stateFromA = await devA.services.docStore.exportState('lib');

      await devB.services.docStore.applyRemote('lib', stateFromA, (sync) => sync);

      const entryB = devB.services.library.accessor.notebooks.get(WELCOME_NOTEBOOK_ID);
      expect(entryB).not.toBeNull();
      expect(entryB !== null && isTrashed(entryB)).toBe(true);
    } finally {
      await devA.dispose();
      await devB.dispose();
    }
  });

  it('R7 reopenWelcome covers all 4 paths and never re-creates WELCOME_NOTEBOOK_ID', async () => {
    const handle = await createTestServices();
    const navigate = vi.fn();
    const router = { navigate };
    try {
      const bundle = buildWelcomeSeedBundle();
      const libUpdate = bundle.updates.find((u) => u.docId === 'lib')?.updateV2;
      if (libUpdate) {
        await handle.services.docStore.applyRemote('lib', libUpdate, (sync) => sync);
      }

      // Path 1: live WELCOME_NOTEBOOK_ID -> opens directly
      const res1 = await reopenWelcome(handle.services, router);
      expect(res1).toEqual({ path: 'live', notebookId: WELCOME_NOTEBOOK_ID });
      expect(navigate).toHaveBeenLastCalledWith({
        kind: 'editor',
        notebookId: WELCOME_NOTEBOOK_ID,
      });

      // Path 2: trashed WELCOME_NOTEBOOK_ID -> restores and opens
      handle.services.library.accessor.trash({ kind: 'notebook', id: WELCOME_NOTEBOOK_ID });
      const res2 = await reopenWelcome(handle.services, router);
      expect(res2).toEqual({ path: 'restored', notebookId: WELCOME_NOTEBOOK_ID });
      const restoredEntry = handle.services.library.accessor.notebooks.get(WELCOME_NOTEBOOK_ID);
      expect(restoredEntry !== null && !isTrashed(restoredEntry)).toBe(true);

      // Purge WELCOME_NOTEBOOK_ID so paths 3 & 4 must never re-create it
      handle.services.library.accessor.trash({ kind: 'notebook', id: WELCOME_NOTEBOOK_ID });
      handle.services.library.accessor.markPurged({ kind: 'notebook', id: WELCOME_NOTEBOOK_ID });

      // Path 4: missing -> creates a fresh copy with new id and records it in onboarding.welcomeCopies
      const res4 = await reopenWelcome(handle.services, router);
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
      const res3 = await reopenWelcome(handle.services, router);
      expect(res3).toEqual({ path: 'existingCopy', notebookId: res4.notebookId });
      expect(handle.services.device.get('onboarding.welcomeCopies')).toEqual([res4.notebookId]);
    } finally {
      await handle.dispose();
    }
  });

  it('production clean-first-run path always seeds and auto-navigates on default Library URL only', async () => {
    const handle = await createTestServices();
    try {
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

      const bundle = buildWelcomeSeedBundle();
      const libUpdate = bundle.updates.find((u) => u.docId === 'lib')?.updateV2;
      if (libUpdate) {
        await handle.services.docStore.applyRemote('lib', libUpdate, (sync) => sync);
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

      // Deep link wins (M5: startHash '#/settings' and '#/n/x' never auto-navigate even if initialRoute is library)
      for (const startHash of ['#/settings', '#/settings/general', '#/n/x']) {
        expect(
          shouldAutoOpenWelcome({
            firstRun: true,
            startHash,
            initialRoute: { kind: 'library' },
            library: handle.services.library.accessor,
            device: handle.services.device,
          }),
        ).toBe(false);
      }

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

  it('Ruling 3: each zone border has a rectangle shape fit matching WELCOME_LAYOUT and every sample lies on its edges within 0.01 pt', async () => {
    const bundle = buildWelcomeSeedBundle();
    const handle = await createTestServices();
    try {
      for (const item of bundle.updates) {
        await handle.services.docStore.applyRemote(item.docId, item.updateV2, (sync) => sync);
      }

      const zones = [
        {
          pageId: WELCOME_PAGE_IDS[0],
          strokeId: `${WELCOME_PAGE_IDS[0]}-ex1-zone`,
          rect: WELCOME_LAYOUT.ex1Zone,
        },
        {
          pageId: WELCOME_PAGE_IDS[0],
          strokeId: `${WELCOME_PAGE_IDS[0]}-ex2-zone`,
          rect: WELCOME_LAYOUT.ex2Zone,
        },
        {
          pageId: WELCOME_PAGE_IDS[1],
          strokeId: `${WELCOME_PAGE_IDS[1]}-ex3-zone`,
          rect: WELCOME_LAYOUT.ex3Zone,
        },
        {
          pageId: WELCOME_PAGE_IDS[1],
          strokeId: `${WELCOME_PAGE_IDS[1]}-ex4-zone`,
          rect: WELCOME_LAYOUT.ex4Zone,
        },
        {
          pageId: WELCOME_PAGE_IDS[2],
          strokeId: `${WELCOME_PAGE_IDS[2]}-ex5-zone`,
          rect: WELCOME_LAYOUT.ex5Zone,
        },
      ] as const;

      for (const { pageId, strokeId, rect } of zones) {
        const doc = await handle.services.docStore.open(pageDocId(pageId));
        try {
          const bytes = pageOf(doc, handle.services.model).stroke(strokeId);
          expect(bytes).not.toBeNull();
          if (!bytes) continue;
          const decoded = decodeStroke(bytes);
          expect(decoded.ok).toBe(true);
          if (!decoded.ok) continue;
          const stroke = decoded.stroke;
          expect(stroke.style.color).toBe('#BCA5F2FF');
          expect(stroke.style.width).toBe(1.5);
          expect(stroke.style.dashed).toBe(true);
          expect(stroke.shape).toEqual({
            kind: SHAPE_KIND.rectangle,
            params: [rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w, rect.h, 0],
          });

          const xs = stroke.samples.x;
          const ys = stroke.samples.y;
          expect(xs.length).toBeGreaterThan(20);
          for (let i = 0; i < xs.length; i++) {
            const x = xs[i] ?? 0;
            const y = ys[i] ?? 0;
            const onVertical =
              (Math.abs(x - rect.x) <= 0.01 || Math.abs(x - (rect.x + rect.w)) <= 0.01) &&
              y >= rect.y - 0.01 &&
              y <= rect.y + rect.h + 0.01;
            const onHorizontal =
              (Math.abs(y - rect.y) <= 0.01 || Math.abs(y - (rect.y + rect.h)) <= 0.01) &&
              x >= rect.x - 0.01 &&
              x <= rect.x + rect.w + 0.01;
            expect(onVertical || onHorizontal).toBe(true);
            if (i > 0) {
              const dist = Math.hypot(x - (xs[i - 1] ?? 0), y - (ys[i - 1] ?? 0));
              expect(dist).toBeLessThanOrEqual(2.05);
            }
          }
        } finally {
          handle.services.docStore.release(pageDocId(pageId));
        }
      }

      // Ruling 3: ex4 circle guide uses ellipse fit via shapeSamples, and typo strokes come from WELCOME_TYPO_STROKES
      const p2Doc = await handle.services.docStore.open(pageDocId(WELCOME_PAGE_IDS[1]));
      try {
        const p2 = pageOf(p2Doc, handle.services.model);
        const guideBytes = p2.stroke(`${WELCOME_PAGE_IDS[1]}-ex4-guide`);
        expect(guideBytes).not.toBeNull();
        if (guideBytes) {
          const decoded = decodeStroke(guideBytes);
          expect(decoded.ok).toBe(true);
          if (decoded.ok) {
            const cx = WELCOME_LAYOUT.ex4Zone.x + WELCOME_LAYOUT.ex4Zone.w / 2;
            const cy = WELCOME_LAYOUT.ex4Zone.y + WELCOME_LAYOUT.ex4Zone.h / 2;
            expect(decoded.stroke.shape).toEqual({
              kind: SHAPE_KIND.ellipse,
              params: [cx, cy, 64, 64, 0],
            });
            expect(decoded.stroke.style.dashed).toBe(true);
            expect(decoded.stroke.style.color).toBe('#BCA5F2FF');
            expect(decoded.stroke.style.width).toBe(1.5);
          }
        }
        expect(WELCOME_TYPO_STROKES.length).toBeGreaterThan(0);
        for (let i = 0; i < WELCOME_TYPO_STROKES.length; i++) {
          expect(p2.stroke(`${WELCOME_PAGE_IDS[1]}-ex3-typo-${String(i)}`)).not.toBeNull();
        }
      } finally {
        handle.services.docStore.release(pageDocId(WELCOME_PAGE_IDS[1]));
      }

      // Ruling 20: masthead has two items (brand.name title + brand.subtitle muted secondary)
      const p1Doc = await handle.services.docStore.open(pageDocId(WELCOME_PAGE_IDS[0]));
      try {
        const p1 = pageOf(p1Doc, handle.services.model);
        const titleItem = p1.item(`${WELCOME_PAGE_IDS[0]}-masthead-title`);
        const bylineItem = p1.item(`${WELCOME_PAGE_IDS[0]}-masthead-byline`);
        expect(titleItem?.kind).toBe('text');
        expect(bylineItem?.kind).toBe('text');
        if (titleItem?.kind === 'text' && bylineItem?.kind === 'text') {
          const titleStyle = (titleItem as { style: { size: number; color: string } }).style;
          const bylineStyle = (bylineItem as { style: { size: number; color: string } }).style;
          expect(titleStyle.size).toBe(22);
          expect(titleStyle.color).toBe('#191820');
          expect(bylineStyle.size).toBeLessThan(titleStyle.size);
          expect(bylineStyle.color).toBe('#565169');
        }
      } finally {
        handle.services.docStore.release(pageDocId(WELCOME_PAGE_IDS[0]));
      }
    } finally {
      await handle.dispose();
    }
  });

  it('M3: path-4 copy writes local:true, userEdit:true ops with local origin so outbox pushes it', async () => {
    const handle = await createTestServices();
    const navigate = vi.fn();
    try {
      const res = await reopenWelcome(handle.services, { navigate });
      expect(res.path).toBe('createdCopy');
      await handle.services.docStore.flush();

      const ops = await handle.services.store.tx(['ops'], 'readonly', async (tx) =>
        tx.objectStore('ops').getAll(),
      );
      const copyOps = ops.filter(
        (op) => op.docId === notebookDocId(res.notebookId) || op.docId.startsWith('pg:'),
      );
      expect(copyOps.length).toBeGreaterThanOrEqual(4);
      for (const op of copyOps) {
        expect(op.local).toBe(true);
        expect(op.userEdit).toBe(true);
      }
      const syncRecs = await handle.services.store.tx(['sync'], 'readonly', async (tx) =>
        tx.objectStore('sync').getAll(),
      );
      const uploadedByDoc = new Map(syncRecs.map((rec) => [rec.docId, rec.uploadedOpId]));
      const unpushed = copyOps.filter(
        (op) => op.local && (op.id ?? 0) > (uploadedByDoc.get(op.docId) ?? 0),
      );
      expect(unpushed.length).toBe(copyOps.length);
    } finally {
      await handle.dispose();
    }
  });

  it('Ruling 7: two concurrent reopenWelcome calls after a purge leave exactly one tracked copy', async () => {
    const handle = await createTestServices();
    const navigate = vi.fn();
    try {
      const [r1, r2] = await Promise.all([
        reopenWelcome(handle.services, { navigate }),
        reopenWelcome(handle.services, { navigate }),
      ]);
      expect(r1.notebookId).toBe(r2.notebookId);
      const liveNotebooks = handle.services.library.accessor.notebooks
        .list()
        .filter((nb) => !isTrashed(nb));
      expect(liveNotebooks.length).toBe(1);
      expect(handle.services.device.get('onboarding.welcomeCopies')).toEqual([r1.notebookId]);
    } finally {
      await handle.dispose();
    }
  });

  it('Ruling 7: a throw mid-populate leaves the copy tracked in welcomeCopies (or absent)', async () => {
    const handle = await createTestServices();
    const navigate = vi.fn();
    const origFlush = handle.services.docStore.flush.bind(handle.services.docStore);
    const flushSpy = vi
      .spyOn(handle.services.docStore, 'flush')
      .mockRejectedValueOnce(new Error('disk full'));
    try {
      await expect(reopenWelcome(handle.services, { navigate })).rejects.toThrow('disk full');
      const liveNotebooks = handle.services.library.accessor.notebooks
        .list()
        .filter((nb) => !isTrashed(nb));
      const tracked = handle.services.device.get('onboarding.welcomeCopies');
      for (const nb of liveNotebooks) {
        expect(tracked).toContain(nb.id);
      }
      flushSpy.mockImplementation(origFlush);
    } finally {
      flushSpy.mockRestore();
      await handle.dispose();
    }
  });
});
