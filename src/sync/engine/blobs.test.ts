import { describe, expect, it } from 'vitest';
import { notebookDocId, notebookOf } from '@/model';
import type { BlobSyncState } from '@/storage';
import type { FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import { addImage, createNotebook, createSimHarness, IMAGE_MIME } from '@/test/sync/devices';
import { blobProblems } from '@/test/sync/oracle';
import {
  createCanCollect,
  fullAssetScan,
  listBlobRows,
  maintainRemoteBlobs,
  scanAssets,
} from './blobs';
import type { Ctx } from './context';

installUnhandledRejectionGuard();

const DAY = 24 * 60 * 60_000;

/**
 * The engine context of a device with a live signal (outside a cycle `ctx.signal` is aborted), so
 * a test can call one engine step directly.
 */
function liveCtx(device: SimDevice): Ctx {
  const signal = new AbortController().signal;
  return new Proxy(device.engine().ctx, {
    get(target, prop, receiver): unknown {
      if (prop === 'signal') {
        return signal;
      }
      if (prop === 'alive') {
        return () => undefined;
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function blobFile(sim: Simulator, sha: string): FakeFileView | undefined {
  return sim.drive
    .files(sim.account.sub)
    .find((file) => file.appProperties.k === 'blob' && file.appProperties.sha === sha);
}

function imageBytes(seed: number): Uint8Array {
  return new Uint8Array(1_200).map((_, i) => (i * seed + 7) & 0xff);
}

describe('blobs: asset scan, canCollect, self-heal and remote GC (§9)', () => {
  it('an unrefAt mark keeps an image eager; only audio is lazy (SYNC-2 seed 20261207, path 21)', async () => {
    const { sim } = await createSimHarness({ devices: 1, seed: 31 });
    try {
      await sim.settle();
      const a = sim.device(0);
      const { notebookId } = await createNotebook(a, 'Assets');
      const imageSha = 'a'.repeat(64);
      const audioSha = 'b'.repeat(64);
      const pdfSha = 'c'.repeat(64);
      await a.edit(notebookDocId(notebookId), (doc, services) => {
        const notebook = notebookOf(doc, services.model);
        notebook.registerAsset({ sha256: imageSha, kind: 'image', mime: IMAGE_MIME, bytes: 10 });
        // B2's GC marks an asset whose page doc this device has not pulled yet.
        notebook.markUnref(imageSha, sim.clock.now());
        notebook.registerAsset({ sha256: audioSha, kind: 'audio', mime: 'audio/mp4', bytes: 10 });
        notebook.registerAsset({ sha256: pdfSha, kind: 'pdf', mime: 'application/pdf', bytes: 10 });
      });
      await sim.drain(scanAssets(liveCtx(a), [notebookId]), 'scan');
      const rows = new Map(await sim.drain(listBlobRows(a.services().store), 'rows'));
      expect(rows.get(imageSha)).toMatchObject({ lazy: false, owners: [notebookId] });
      expect(rows.get(pdfSha)).toMatchObject({ lazy: false, owners: [notebookId] });
      expect(rows.get(audioSha)).toMatchObject({ lazy: true, owners: [notebookId] });
      // Nobody uploaded these bytes: the rows wait for them on Drive.
      expect(rows.get(imageSha)?.state).toBe('remote');
    } finally {
      await sim.dispose();
    }
  }, 60_000);

  it('canCollect allows local GC only when nothing tracks the blob or Drive holds it', async () => {
    const { sim } = await createSimHarness({ devices: 1, seed: 32, autoStart: false });
    try {
      const store = sim.device(0).services().store;
      const states: readonly BlobSyncState[] = [
        'local',
        'uploading',
        'uploaded',
        'remote',
        'downloading',
        'present',
      ];
      await sim.drain(
        store.tx(['blobSync'], 'readwrite', async (t) => {
          for (const state of states) {
            await t
              .objectStore('blobSync')
              .put({ state, owners: ['n1'], lazy: false, attempts: 0 }, `sha-${state}`);
          }
        }),
        'rows',
      );
      const canCollect = createCanCollect(store);
      const verdicts: Record<string, boolean> = {};
      for (const state of states) {
        verdicts[state] = await sim.drain(canCollect(`sha-${state}`), 'canCollect');
      }
      expect(verdicts).toEqual({
        local: false,
        uploading: false,
        uploaded: true,
        remote: true,
        downloading: false,
        present: true,
      });
      expect(await sim.drain(canCollect('sha-untracked'), 'canCollect')).toBe(true);
    } finally {
      await sim.dispose();
    }
  }, 60_000);

  it('self-heal untrashes or re-uploads a live blob; GC trashes only purged or long-unreferenced ones', async () => {
    const { sim } = await createSimHarness({ devices: 1, seed: 33 });
    try {
      await sim.settle();
      const a = sim.device(0);
      const { notebookId, pageId } = await createNotebook(a, 'Heal');
      const sha = await addImage(sim, a, notebookId, pageId, imageBytes(3));
      await sim.converge();
      expect(blobProblems(sim, [sha])).toEqual([]);
      const ctx = liveCtx(a);
      const maintain = async (gcAllowed: boolean, purged: ReadonlySet<string> = new Set()) => {
        const registry = await sim.drain(fullAssetScan(ctx), 'scan');
        await sim.drain(maintainRemoteBlobs(ctx, { registry, purged, gcAllowed }), 'maintain');
      };

      // Trashed in the Drive UI: untrashed.
      const first = blobFile(sim, sha);
      expect(first).toBeDefined();
      sim.drive.adminTrash(sim.account.sub, first?.id ?? '', true);
      expect(blobProblems(sim, [sha])).toHaveLength(1);
      await maintain(true);
      expect(blobProblems(sim, [sha])).toEqual([]);
      expect(a.diagnostics.map((d) => d.code)).toContain('sync.blobUntrashed');

      // Deleted for good: this device still has the bytes, so the row goes back to `local` and the
      // next pass uploads it again.
      sim.drive.adminDelete(sim.account.sub, first?.id ?? '');
      await maintain(true);
      const rows = new Map(await sim.drain(listBlobRows(a.services().store), 'rows'));
      expect(rows.get(sha)?.state).toBe('local');
      await sim.sync(0);
      expect(blobProblems(sim, [sha])).toEqual([]);
      expect(blobFile(sim, sha)?.id).not.toBe(first?.id);

      // Unreferenced for 89 days: kept. For 91 days: trashed, but only when GC is allowed.
      await a.edit(notebookDocId(notebookId), (doc, services) => {
        notebookOf(doc, services.model).markUnref(sha, sim.clock.now() - 89 * DAY);
      });
      await maintain(true);
      expect(blobProblems(sim, [sha])).toEqual([]);
      await a.edit(notebookDocId(notebookId), (doc, services) => {
        const notebook = notebookOf(doc, services.model);
        notebook.clearUnref(sha);
        notebook.markUnref(sha, sim.clock.now() - 91 * DAY);
      });
      await maintain(false);
      expect(blobProblems(sim, [sha])).toEqual([]);
      await maintain(true);
      expect(blobFile(sim, sha)?.trashed).toBe(true);
      expect(a.diagnostics.map((d) => d.code)).toContain('sync.blobTrashed');

      // Referenced again (the page is back): untrashed. A purged notebook's blob: trashed.
      await a.edit(notebookDocId(notebookId), (doc, services) => {
        notebookOf(doc, services.model).clearUnref(sha);
      });
      await maintain(true);
      expect(blobProblems(sim, [sha])).toEqual([]);
      await maintain(true, new Set([notebookId]));
      expect(blobFile(sim, sha)?.trashed).toBe(true);
      // Never deleted: GC only trashes, so the bytes stay recoverable for 30 days.
      expect(
        sim.drive.files(sim.account.sub).filter((f) => f.appProperties.sha === sha),
      ).toHaveLength(1);
    } finally {
      await sim.dispose();
    }
  }, 120_000);
});
