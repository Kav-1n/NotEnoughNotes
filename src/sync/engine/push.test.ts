import { describe, expect, it } from 'vitest';
import { notebookDocId, notebookOf } from '@/model';
import { installUnhandledRejectionGuard } from '@/test/data';
import {
  addPage,
  createNotebook,
  createSimHarness,
  editLibrary,
  IMAGE_MIME,
} from '@/test/sync/devices';
import { blobProblems, convergenceProblems, driveProblems } from '@/test/sync/oracle';
import { listBlobRows } from './blobs';

installUnhandledRejectionGuard();

const UPLOAD = '/upload/drive/v3/files';

/** True for a create request whose metadata names `docId` (multipart or resumable start). */
async function createsFileOf(request: Request, docId: string): Promise<boolean> {
  if (request.method !== 'POST' || !request.url.includes(UPLOAD)) {
    return false;
  }
  return (await request.clone().text()).includes(`"doc":"${docId}"`);
}

describe('push: owned blobs first (§6.6)', () => {
  it('an asset registered while a pass runs reaches Drive before the notebook log that lists it', async () => {
    let duringPass: (() => Promise<void>) | null = null;
    let watchedDoc: string | null = null;
    const blobOnDriveAtLog: boolean[] = [];
    let sha = '';
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 11,
      autoStart: false,
      beforeFetch: async (request) => {
        if (duringPass !== null && request.method === 'POST' && request.url.includes(UPLOAD)) {
          const run = duringPass;
          duringPass = null;
          await run();
          return;
        }
        if (watchedDoc !== null && (await createsFileOf(request, watchedDoc))) {
          blobOnDriveAtLog.push(
            sim.drive
              .files(sim.account.sub)
              .some((file) => file.appProperties.sha === sha && file.appProperties.k === 'blob'),
          );
        }
      },
    });
    try {
      // One sync folder: device 1 joins once device 0 has set it up. Two roots of a setup race
      // each keep their own copy of a blob (B11-fix ruling 4); device 1 adopts this one.
      sim.device(1).online.setOnline(false);
      sim.start();
      await sim.sync(0);
      sim.device(1).online.setOnline(true);
      await sim.settle();
      const a = sim.device(0);
      const { notebookId } = await createNotebook(a, 'Race');
      await sim.converge();
      // lib, the notebook and a new page are dirty: the pass uploads lib's log first, and the
      // asset is registered while that upload is in flight (after the pass scanned its assets).
      await editLibrary(a, (library) => library.notebooks.update(notebookId, { title: 'Race 2' }));
      await addPage(a, notebookId);
      const bytes = new Uint8Array(1_500).map((_, i) => (i * 31) & 0xff);
      duringPass = async () => {
        const services = a.services();
        sha = await services.blobStore.put(new Blob([bytes], { type: IMAGE_MIME }), IMAGE_MIME);
        await a.edit(notebookDocId(notebookId), (doc, current) => {
          notebookOf(doc, current.model).registerAsset({
            sha256: sha,
            kind: 'image',
            mime: IMAGE_MIME,
            bytes: bytes.byteLength,
          });
        });
        watchedDoc = notebookDocId(notebookId);
      };
      await sim.sync(0);
      expect(duringPass).toBeNull();
      expect(blobOnDriveAtLog).toEqual([true]);
      const rows = new Map(await listBlobRows(a.services().store));
      expect(rows.get(sha)?.state).toBe('uploaded');
      expect(rows.get(sha)?.owners).toEqual([notebookId]);
      expect(blobProblems(sim, [sha])).toEqual([]);
      await sim.converge();
      expect(a.status()).toMatchObject({ state: 'synced', pendingChanges: 0, pendingFiles: 0 });
      expect(await convergenceProblems(sim)).toEqual([]);
      expect(await driveProblems(sim)).toEqual([]);
      const other = new Map(await listBlobRows(sim.device(1).services().store));
      expect(other.get(sha)?.state).toBe('present');
    } finally {
      await sim.dispose();
    }
  }, 120_000);
});
