import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA, notebookDocId, pageDocId } from '@/model';
import type { SyncRecord } from '@/storage';
import type { FakeRequestInfo } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import {
  addStroke,
  createNotebook,
  createSimHarness,
  readStrokes,
  strokeBytes,
} from '@/test/sync/devices';
import { convergenceProblems } from '@/test/sync/oracle';
import { decodeContainer } from '../format/container';
import type { SyncStatus } from './types';

/**
 * Re-seeding a new sync folder (ADR-0004 §10, B11-fix ruling 13): a folder reset forgets the old
 * root's upload marks, so no local op counts as on Drive until the new root has it, and a doc this
 * build may not write yet (a newer schema) keeps its re-seed until an update lets it.
 */

installUnhandledRejectionGuard();

const SECOND = 1_000;
const TEST_TIMEOUT = 180_000;

async function statusOf(sim: Simulator, device: SimDevice): Promise<SyncStatus> {
  // Counts refresh at most once per STATUS_REFRESH_MS (1 s) after local commits.
  await sim.advance(2 * SECOND);
  return device.status();
}

async function syncRecord(
  sim: Simulator,
  device: SimDevice,
  docId: string,
): Promise<SyncRecord | undefined> {
  const { store } = device.services();
  return sim.drain(
    store.tx(['sync'], 'readonly', async (t) => t.objectStore('sync').get(docId)),
    'sync record',
  );
}

/** What pull records when it applied a file of a newer schema to `docId` (§7.5). */
async function recordNewerSchema(
  sim: Simulator,
  device: SimDevice,
  docId: string,
  newerSchema: number,
): Promise<void> {
  const { store } = device.services();
  await sim.drain(
    store.tx(['sync'], 'readwrite', async (t) => {
      const sync = t.objectStore('sync');
      const record = await sync.get(docId);
      if (record === undefined) {
        throw new Error(`no sync record for ${docId}`);
      }
      await sync.put({
        ...record,
        problem: { v: 1, quarantined: [], unsupported: [], newerSchema },
      });
    }),
    'record a newer schema',
  );
}

/** Docs of the live `forceApply` snapshots on the simulator account's Drive. */
async function forceAppliedDocs(sim: Simulator): Promise<string[]> {
  const docs: string[] = [];
  for (const file of sim.drive.files(sim.account.sub)) {
    if (file.appProperties.k !== 'snap' || file.effectiveTrashed) {
      continue;
    }
    const decoded = await decodeContainer(file.content);
    if (decoded.status === 'ok' && decoded.header.forceApply === true) {
      docs.push(decoded.header.doc);
    }
  }
  return docs.sort();
}

/** Fault filter: log and snapshot creates (the new root's folders and README are spared). */
function isDocFile(info: FakeRequestInfo): boolean {
  return info.appProperties?.k === 'log' || info.appProperties?.k === 'snap';
}

/** The whole sync folder deleted forever in Drive; device 0 syncs until it meets `folderDeleted`. */
async function deleteFolder(sim: Simulator): Promise<void> {
  for (const file of sim.drive.files(sim.account.sub)) {
    sim.drive.adminDelete(sim.account.sub, file.id);
  }
  await sim.sync(0);
  await sim.sync(0);
  expect((await statusOf(sim, sim.device(0))).problem?.code).toBe('sync.folderDeleted');
}

describe('re-seeding a new sync folder (B11-fix ruling 13)', () => {
  it(
    'a new folder resets every upload mark to 0 until its re-seed snapshot is confirmed there',
    async () => {
      const { sim } = await createSimHarness({ devices: 1, seed: 4131, prefix: 'b11-r13-mark' });
      try {
        const a = sim.device(0);
        await sim.settle();
        const { notebookId, pageId } = await createNotebook(a, 'Marks');
        await addStroke(a, pageId, 'm1');
        await sim.converge();
        const docs = [notebookDocId(notebookId), pageDocId(pageId)];
        for (const docId of docs) {
          expect((await syncRecord(sim, a, docId))?.uploadedOpId).toBeGreaterThan(0);
        }
        await deleteFolder(sim);

        // Drive refuses every log and snapshot as full, so the new root holds no local op yet.
        for (const route of ['createMultipart', 'createResumable'] as const) {
          sim.drive.injectFault({
            route,
            fault: 'storageFull',
            times: Number.POSITIVE_INFINITY,
            match: isDocFile,
          });
        }
        await sim.drain(a.engine().handle.resolve('useNewFolder'), 'use a new folder');
        await sim.sync(0);
        expect((await statusOf(sim, a)).problem?.code).toBe('sync.driveFull');
        const reseed = a.engine().ctx.folders.reseed ?? [];
        for (const docId of docs) {
          expect(reseed).toContain(docId);
          // The old root's confirmations say nothing about the new one.
          expect((await syncRecord(sim, a, docId))?.uploadedOpId).toBe(0);
        }

        sim.drive.clearFaults();
        await sim.drain(a.engine().handle.resolve('retryNow'), 'retry now');
        await sim.converge();
        expect(a.engine().ctx.folders.reseed).toBeNull();
        expect(await forceAppliedDocs(sim)).toEqual(expect.arrayContaining(docs));
        for (const docId of docs) {
          expect((await syncRecord(sim, a, docId))?.uploadedOpId).toBeGreaterThan(0);
        }
        expect(await statusOf(sim, a)).toMatchObject({
          state: 'synced',
          problem: null,
          pendingChanges: 0,
        });
        expect((await readStrokes(a, pageId)).get('m1')).toEqual(strokeBytes('m1'));
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'a doc read-only for a newer schema keeps its re-seed until an update lets this build write it',
    async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 4132, prefix: 'b11-r13-newer' });
      try {
        const [a, b] = [sim.device(0), sim.device(1)];
        // b joins only at the end, from whatever the new folder holds then.
        b.online.setOnline(false);
        await sim.settle();
        const { notebookId, pageId } = await createNotebook(a, 'Newer');
        await addStroke(a, pageId, 'n1');
        await sim.sync(0);
        await sim.sync(0);
        expect((await statusOf(sim, a)).pendingChanges).toBe(0);
        const page = pageDocId(pageId);
        await recordNewerSchema(sim, a, page, CURRENT_SCHEMA.pg + 1);
        await sim.sync(0);
        expect((await statusOf(sim, a)).problems).toEqual([{ notebookId, code: 'readOnly' }]);

        await deleteFolder(sim);
        await sim.drain(a.engine().handle.resolve('useNewFolder'), 'use a new folder');
        await sim.sync(0);
        // Everything else is re-seeded; the page waits for an update, nothing of it is uploaded.
        expect(a.engine().ctx.folders.reseed).toEqual([page]);
        const seeded = await forceAppliedDocs(sim);
        expect(seeded).toContain(notebookDocId(notebookId));
        expect(seeded).not.toContain(page);
        expect(
          sim.drive.files(sim.account.sub).filter((f) => f.appProperties.doc === page),
        ).toEqual([]);
        const waiting = await statusOf(sim, a);
        expect(waiting.pendingChanges).toBe(1);
        expect(waiting.problems).toEqual([{ notebookId, code: 'readOnly' }]);

        // An app update: this build now reads the recorded schema, so it may write the page.
        await recordNewerSchema(sim, a, page, CURRENT_SCHEMA.pg);
        await sim.sync(0);
        expect(a.engine().ctx.folders.reseed).toBeNull();
        expect(await forceAppliedDocs(sim)).toContain(page);
        expect(await statusOf(sim, a)).toMatchObject({
          state: 'synced',
          problem: null,
          pendingChanges: 0,
          problems: [],
        });

        // A device that joins now gets the page from the new folder.
        b.online.setOnline(true);
        await sim.converge();
        expect((await readStrokes(b, pageId)).get('n1')).toEqual(strokeBytes('n1'));
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});
