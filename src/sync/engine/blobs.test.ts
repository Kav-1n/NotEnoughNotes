import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import { type AssetEntry, notebookDocId, notebookOf, pageDocId } from '@/model';
import { type BlobGcReport, type BlobSyncState, emptySyncRecord, type SyncRecord } from '@/storage';
import { runBlobGc } from '@/storage/blobGc';
import type { FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import {
  addImage,
  addPage,
  addStroke,
  createNotebook,
  createSimHarness,
  IMAGE_MIME,
  purgeNotebook,
  purgePage,
  trashNotebook,
  trashPage,
} from '@/test/sync/devices';
import { blobProblems } from '@/test/sync/oracle';
import { QUARANTINE_RETRY_MS, RECONCILE_INTERVAL_MS } from '../config';
import { buildAppProperties } from '../format/appProperties';
import { blobName } from '../format/names';
import {
  createCanCollect,
  fullAssetScan,
  listBlobRows,
  maintainRemoteBlobs,
  scanAssets,
} from './blobs';
import type { Ctx } from './context';
import { BLOB_GONE_KEY, type BlobGoneRecord, metaGet, metaPut, readBlobGone } from './records';

installUnhandledRejectionGuard();

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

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

/** Every Drive copy of `sha`, trashed or not (GC only ever trashes). */
function copiesOf(sim: Simulator, sha: string): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter((file) => file.appProperties.k === 'blob' && file.appProperties.sha === sha);
}

/** The device's remote blob GC records (B11-fix ruling 6). */
async function goneRecords(
  sim: Simulator,
  device: SimDevice,
): Promise<Record<string, BlobGoneRecord>> {
  const raw = await sim.drain(
    device.services().store.tx(['meta'], 'readonly', async (t) => metaGet(t, BLOB_GONE_KEY)),
    'gone records',
  );
  return readBlobGone(raw);
}

/** Per sha, whether its record started at first sight (`clock`) or from a purge (`purged`). */
function recordKinds(records: Record<string, BlobGoneRecord>): Record<string, 'clock' | 'purged'> {
  return Object.fromEntries(
    Object.entries(records).map(([sha, rec]) => [
      sha,
      rec.purgedAt === undefined ? 'clock' : 'purged',
    ]),
  );
}

async function putGone(
  sim: Simulator,
  device: SimDevice,
  records: Record<string, BlobGoneRecord>,
): Promise<void> {
  await sim.drain(
    device.services().store.tx(['meta'], 'readwrite', async (t) => {
      await metaPut(t, BLOB_GONE_KEY, records);
    }),
    'put gone records',
  );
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

/** Starts both devices on one sync folder: b joins once a has set it up (one blobs folder). */
async function startOneRoot(sim: Simulator): Promise<void> {
  const b = sim.device(1);
  b.online.setOnline(false);
  sim.start();
  await sim.sync(0);
  b.online.setOnline(true);
  await sim.settle();
  expect(
    sim.drive.files(sim.account.sub).filter((file) => file.appProperties.k === 'root'),
  ).toHaveLength(1);
}

/** B2's local blob GC, as the app runs it once per session. */
async function localGc(sim: Simulator, device: SimDevice): Promise<BlobGcReport> {
  const { store, docStore, scheduler, model } = device.services();
  return sim.drain(
    runBlobGc({
      store,
      docs: docStore,
      scheduler,
      clock: model.clock,
      canCollect: createCanCollect(store),
    }),
    'local blob gc',
  );
}

/** The device's registry entry for `sha` in a notebook (`null` when it has none). */
async function assetOf(
  device: SimDevice,
  notebookId: string,
  sha: string,
): Promise<AssetEntry | null> {
  const doc = new Y.Doc();
  try {
    Y.applyUpdateV2(doc, await device.state(notebookDocId(notebookId)));
    return notebookOf(doc, device.services().model).asset(sha);
  } finally {
    doc.destroy();
  }
}

async function syncRecordOf(
  sim: Simulator,
  device: SimDevice,
  docId: string,
): Promise<SyncRecord | undefined> {
  return sim.drain(
    device.services().store.tx(['sync'], 'readonly', async (t) => t.objectStore('sync').get(docId)),
    'sync record',
  );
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

  it('self-heal untrashes or re-uploads a live blob; GC trashes only old copies of due blobs (B11-fix ruling 6)', async () => {
    const { sim } = await createSimHarness({ devices: 1, seed: 33 });
    try {
      await sim.settle();
      const a = sim.device(0);
      const { notebookId, pageId } = await createNotebook(a, 'Heal');
      const sha = await addImage(sim, a, notebookId, pageId, imageBytes(3));
      await sim.converge();
      expect(blobProblems(sim, [sha])).toEqual([]);
      const ctx = liveCtx(a);
      const maintain = async (viewComplete: boolean, purged: ReadonlySet<string> = new Set()) => {
        const registry = await sim.drain(fullAssetScan(ctx), 'scan');
        await sim.drain(maintainRemoteBlobs(ctx, { registry, purged, viewComplete }), 'maintain');
      };
      const ago = (ms: number) => sim.clock.now() - ms;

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

      // A registry entry of a notebook that is not purged keeps the blob live, even one marked
      // unreferenced 91 days ago: B2 deletes the entry after its 30 days, and the remote clock
      // starts only then.
      await a.edit(notebookDocId(notebookId), (doc, services) => {
        notebookOf(doc, services.model).markUnref(sha, ago(91 * DAY));
      });
      await maintain(true);
      expect(blobFile(sim, sha)?.trashed).toBe(false);
      expect(await goneRecords(sim, a)).toEqual({});

      // In no live registry (its notebook purged): a clock starts only with a complete view, and
      // nothing is trashed at first sight.
      const purged = new Set([notebookId]);
      await maintain(false, purged);
      expect(await goneRecords(sim, a)).toEqual({});
      await maintain(true, purged);
      expect(recordKinds(await goneRecords(sim, a))).toEqual({ [sha]: 'clock' });
      expect(blobFile(sim, sha)?.trashed).toBe(false);

      // Due (the purge was seen two days ago), but the only copy was uploaded minutes ago: kept.
      const due = { at: ago(3 * DAY), purgedAt: ago(2 * DAY) };
      await putGone(sim, a, { [sha]: due });
      await maintain(true, purged);
      expect(blobFile(sim, sha)?.trashed).toBe(false);
      expect(await goneRecords(sim, a)).toEqual({ [sha]: due });
      // Live again: the record goes.
      await maintain(true);
      expect(await goneRecords(sim, a)).toEqual({});

      // A copy no registry names, uploaded two days ago.
      const orphanBytes = imageBytes(4);
      const orphan = await sha256Hex(orphanBytes);
      const orphanId = await sim.drive.plant(sim.account.sub, {
        name: blobName(orphan, IMAGE_MIME),
        parents: [a.engine().ctx.folders.ids?.blobs ?? ''],
        mimeType: IMAGE_MIME,
        appProperties: buildAppProperties({ k: 'blob', sha: orphan }),
        content: orphanBytes,
        createdTime: ago(2 * DAY),
      });
      const orphanTrashed = () =>
        sim.drive.files(sim.account.sub).find((file) => file.id === orphanId)?.trashed;
      // First sight starts the clock and trashes nothing.
      await maintain(true);
      expect(recordKinds(await goneRecords(sim, a))).toEqual({ [orphan]: 'clock' });
      expect(orphanTrashed()).toBe(false);
      // 59 days in no live registry: kept. Its notebook seen purged 23 hours ago: kept.
      await putGone(sim, a, { [orphan]: { at: ago(59 * DAY) } });
      await maintain(true);
      expect(orphanTrashed()).toBe(false);
      await putGone(sim, a, { [orphan]: { at: ago(HOUR), purgedAt: ago(23 * HOUR) } });
      await maintain(true);
      expect(orphanTrashed()).toBe(false);
      // Seen purged 25 hours ago: trashed, and the record goes with it.
      await putGone(sim, a, { [orphan]: { at: ago(HOUR), purgedAt: ago(25 * HOUR) } });
      await maintain(true);
      expect(orphanTrashed()).toBe(true);
      expect(await goneRecords(sim, a)).toEqual({});
      expect(a.diagnostics.map((d) => d.code)).toContain('sync.blobTrashed');
      // Untrashed in the Drive UI: a new clock starts. 61 days in no live registry: trashed again.
      sim.drive.adminTrash(sim.account.sub, orphanId, false);
      await maintain(true);
      expect(recordKinds(await goneRecords(sim, a))).toEqual({ [orphan]: 'clock' });
      expect(orphanTrashed()).toBe(false);
      await putGone(sim, a, { [orphan]: { at: ago(61 * DAY) } });
      await maintain(true);
      expect(orphanTrashed()).toBe(true);
      // Never deleted: GC only trashes, so the bytes stay recoverable for 30 days. The live blob
      // was never touched.
      expect(copiesOf(sim, orphan)).toHaveLength(1);
      expect(blobProblems(sim, [sha])).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 120_000);
});

describe('blobs: every blobs folder of the active root (B11-fix ruling 4)', () => {
  it('two devices that set up one root at once share their blobs folders: one copy per blob', async () => {
    let entered: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 9114,
      prefix: 'b11-blob-dirs',
      autoStart: false,
      // a is held just before it creates its `blobs` folder.
      beforeFetch: async (request, index) => {
        if (index === 0 && request.method === 'POST') {
          if ((await request.clone().text()).includes('"dir":"blobs"')) {
            entered();
            await released;
          }
        }
      },
    });
    try {
      const [a, b] = [sim.device(0), sim.device(1)];
      const rowState = async (device: SimDevice, sha: string) =>
        new Map(await sim.drain(listBlobRows(device.services().store), 'rows')).get(sha)?.state;
      const copies = (sha: string) =>
        sim.drive
          .files(sim.account.sub)
          .filter((f) => f.appProperties.sha === sha && !f.effectiveTrashed)
          .map((f) => f.parents);

      // a sets up the sync folder; b finds it half made and adds the folders still missing.
      b.online.setOnline(false);
      sim.start();
      await sim.drain(holding, 'a holds');
      b.online.setOnline(true);
      await sim.sync(1);
      release();
      await sim.converge();
      const blobsA = a.engine().ctx.folders.ids?.blobs ?? '';
      const blobsB = b.engine().ctx.folders.ids?.blobs ?? '';
      expect(a.engine().ctx.folders.rootId).toBe(b.engine().ctx.folders.rootId);
      expect(blobsA).not.toBe(blobsB);
      const live = sim.drive
        .files(sim.account.sub)
        .filter((f) => f.appProperties.dir === 'blobs' && !f.effectiveTrashed)
        .map((f) => f.id);
      expect(live.sort()).toEqual([blobsA, blobsB].sort());
      for (const device of [a, b]) {
        expect([...(device.engine().ctx.activeDirs?.blobs ?? [])].sort()).toEqual(live);
      }

      // Each device uploads into its own blobs folder; the other one adopts that copy.
      const fromA = await createNotebook(a, 'From A');
      const shaA = await addImage(sim, a, fromA.notebookId, fromA.pageId, imageBytes(5));
      await sim.converge();
      const fromB = await createNotebook(b, 'From B');
      const shaB = await addImage(sim, b, fromB.notebookId, fromB.pageId, imageBytes(6));
      await sim.converge();
      expect(copies(shaA)).toEqual([[blobsA]]);
      expect(copies(shaB)).toEqual([[blobsB]]);
      expect(await rowState(a, shaA)).toBe('uploaded');
      expect(await rowState(b, shaA)).toBe('present');
      expect(await rowState(b, shaB)).toBe('uploaded');
      expect(await rowState(a, shaB)).toBe('present');

      // A day later the self-heal of both full reconciliations finds both copies.
      await sim.advance(RECONCILE_INTERVAL_MS + MINUTE);
      await sim.converge();
      expect(copies(shaA)).toEqual([[blobsA]]);
      expect(copies(shaB)).toEqual([[blobsB]]);
      expect(blobProblems(sim, [shaA, shaB])).toEqual([]);
      for (const device of [a, b]) {
        expect(device.diagnostics.map((d) => d.code)).not.toContain('sync.blobOutsideRoot');
      }
    } finally {
      await sim.dispose();
    }
  }, 120_000);

  it('two devices that each set up a root at once: each root keeps its own copy of a blob', async () => {
    let held = 0;
    let releaseRoots: () => void = () => undefined;
    const bothHeld = new Promise<void>((resolve) => {
      releaseRoots = resolve;
    });
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 9115,
      prefix: 'b11-blob-roots',
      // Each device is held at its root create until both are there: two roots, made at once.
      beforeFetch: async (request) => {
        if (request.method === 'POST' && (await request.clone().text()).includes('"k":"root"')) {
          held++;
          if (held === 2) {
            releaseRoots();
          }
          await bothHeld;
        }
      },
    });
    try {
      const [a, b] = [sim.device(0), sim.device(1)];
      const copies = (sha: string) =>
        sim.drive
          .files(sim.account.sub)
          .filter((f) => f.appProperties.sha === sha && !f.effectiveTrashed)
          .map((f) => f.parents.join(','))
          .sort();
      await sim.settle();
      expect(
        sim.drive.files(sim.account.sub).filter((f) => f.appProperties.k === 'root'),
      ).toHaveLength(2);
      expect(a.engine().ctx.folders.rootId).not.toBe(b.engine().ctx.folders.rootId);
      const blobsA = a.engine().ctx.folders.ids?.blobs ?? '';
      const blobsB = b.engine().ctx.folders.ids?.blobs ?? '';

      // b reads a's copy from the other root, then puts the bytes into its own root.
      const nb = await createNotebook(a, 'Two Roots');
      const sha = await addImage(sim, a, nb.notebookId, nb.pageId, imageBytes(7));
      await sim.converge();
      expect(copies(sha)).toEqual([blobsA, blobsB].sort());
      expect(b.diagnostics.map((d) => d.code)).toContain('sync.blobOutsideRoot');
      const rowsB = new Map(await sim.drain(listBlobRows(b.services().store), 'rows'));
      expect(rowsB.get(sha)?.state).toBe('uploaded');
      expect(blobProblems(sim, [sha])).toEqual([]);

      // The self-heal of each device's full reconciliation keeps to its own root.
      await sim.advance(RECONCILE_INTERVAL_MS + MINUTE);
      await sim.converge();
      expect(copies(sha)).toEqual([blobsA, blobsB].sort());
      expect(blobProblems(sim, [sha])).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 120_000);
});

describe('remote blob GC from device-local records (B11-fix ruling 6)', () => {
  it("a purged notebook's blob is trashed once the device saw the purge 24 h ago (real purgeNotebook)", async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 9120,
      prefix: 'b11-gc-purged',
      autoStart: false,
    });
    try {
      const [a, b] = [sim.device(0), sim.device(1)];
      await startOneRoot(sim);
      const gone = await createNotebook(a, 'Purged');
      const goneSha = await addImage(sim, a, gone.notebookId, gone.pageId, imageBytes(11));
      const kept = await createNotebook(a, 'Kept');
      const keptSha = await addImage(sim, a, kept.notebookId, kept.pageId, imageBytes(12));
      await sim.converge();
      expect(blobProblems(sim, [goneSha, keptSha])).toEqual([]);

      // 30 hours later a deletes "Purged" forever. Both devices note its blob before their purge
      // sweeps delete the notebook (a from its blob rows, b from its registry).
      await sim.advance(30 * HOUR);
      await trashNotebook(a, gone.notebookId);
      await purgeNotebook(sim, a, gone.notebookId);
      await sim.converge();
      for (const device of [a, b]) {
        expect(recordKinds(await goneRecords(sim, device))).toEqual({ [goneSha]: 'purged' });
      }

      // The daily full reconciliation 18 h after the purge keeps the blob, although its copy is two
      // days old. The pass the GC wake starts 24 h after the purge trashes it, long before the next
      // daily one.
      const before = [await lastReconcileAt(sim, a), await lastReconcileAt(sim, b)];
      await sim.advance(20 * HOUR);
      await sim.converge();
      expect(await lastReconcileAt(sim, a)).not.toBe(before[0]);
      expect(await lastReconcileAt(sim, b)).not.toBe(before[1]);
      expect(blobFile(sim, goneSha)?.trashed).toBe(false);
      await sim.advance(6 * HOUR);
      await sim.converge();
      expect(blobFile(sim, goneSha)?.trashed).toBe(true);
      expect([...a.diagnostics, ...b.diagnostics].map((d) => d.code)).toContain('sync.blobTrashed');
      expect(blobProblems(sim, [keptSha])).toEqual([]);
      // Trashed, never deleted; and no record is left to act on it again.
      expect(copiesOf(sim, goneSha)).toHaveLength(1);
      for (const device of [a, b]) {
        expect((await goneRecords(sim, device))[goneSha]).toBeUndefined();
      }
    } finally {
      await sim.dispose();
    }
  }, 300_000);

  it('a blob B2 dropped from every registry is trashed 60 days later (90 days unreferenced in all)', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 9121,
      prefix: 'b11-gc-unref',
      autoStart: false,
    });
    try {
      const [a, b] = [sim.device(0), sim.device(1)];
      await startOneRoot(sim);
      const nb = await createNotebook(a, 'Pages');
      const pageId = await addPage(a, nb.notebookId);
      const sha = await addImage(sim, a, nb.notebookId, pageId, imageBytes(13));
      await sim.converge();
      expect(blobProblems(sim, [sha])).toEqual([]);

      // The only page showing the picture is deleted forever: B2 marks the asset unreferenced,
      // and its registry entry stays live for 30 days.
      await trashPage(a, nb.notebookId, pageId);
      await purgePage(sim, a, nb.notebookId, pageId);
      await localGc(sim, a);
      await sim.converge();
      await sim.advance(31 * DAY);
      await sim.converge();
      expect(blobProblems(sim, [sha])).toEqual([]);
      for (const device of [a, b]) {
        expect((await goneRecords(sim, device))[sha]).toBeUndefined();
      }

      // B2 then deletes a's bytes and the entry; from then on each device counts 60 more days.
      expect((await localGc(sim, a)).deletedHashes).toContain(sha);
      await sim.converge();
      await sim.advance(59 * DAY);
      await sim.converge();
      expect(blobFile(sim, sha)?.trashed).toBe(false);
      for (const device of [a, b]) {
        expect(recordKinds(await goneRecords(sim, device))).toEqual({ [sha]: 'clock' });
      }
      await sim.advance(4 * DAY);
      await sim.converge();
      expect(blobFile(sim, sha)?.trashed).toBe(true);
      expect(copiesOf(sim, sha)).toHaveLength(1);
    } finally {
      await sim.dispose();
    }
  }, 300_000);

  it('an upload whose notebook log has not reached Drive yet is not trashed (copies under 24 h)', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 9122,
      prefix: 'b11-gc-in-flight',
      autoStart: false,
    });
    try {
      const [a, b] = [sim.device(0), sim.device(1)];
      b.online.setOnline(false);
      sim.start();
      await sim.sync(0);
      const first = await createNotebook(a, 'Purged');
      const sha = await addImage(sim, a, first.notebookId, first.pageId, imageBytes(14));
      await sim.sync(0);
      await trashNotebook(a, first.notebookId);
      await purgeNotebook(sim, a, first.notebookId);
      await sim.sync(0);
      expect(recordKinds(await goneRecords(sim, a))).toEqual({ [sha]: 'purged' });
      const oldCopy = blobFile(sim, sha);
      expect(oldCopy).toBeDefined();

      // A day later, with a away, the old copy is gone for good, and b (new here) puts the same
      // picture into a new notebook: b uploads the bytes, but none of its doc logs gets through.
      a.online.setOnline(false);
      await sim.advance(25 * HOUR);
      sim.drive.adminDelete(sim.account.sub, oldCopy?.id ?? '');
      b.online.setOnline(true);
      await sim.sync(1);
      const deviceB = b.services().deviceId;
      sim.drive.injectFault({
        route: ['createMultipart', 'createResumable'],
        match: (info) =>
          info.appProperties?.dev === deviceB &&
          (info.appProperties.k === 'log' || info.appProperties.k === 'snap'),
        fault: 'networkBefore',
        times: Number.POSITIVE_INFINITY,
      });
      const again = await createNotebook(b, 'Again');
      expect(await addImage(sim, b, again.notebookId, again.pageId, imageBytes(14))).toBe(sha);
      await sim.sync(1);
      const fresh = blobFile(sim, sha);
      expect(fresh?.id).not.toBe(oldCopy?.id);
      expect(fresh?.trashed).toBe(false);
      expect(
        sim.drive
          .files(sim.account.sub)
          .filter((file) => file.appProperties.doc === notebookDocId(again.notebookId)),
      ).toEqual([]);

      // a is back: its record is due and its view complete (b's logs are not on Drive), but the
      // only copy is minutes old, so a keeps it.
      const before = await lastReconcileAt(sim, a);
      a.online.setOnline(true);
      await sim.sync(0);
      expect(await lastReconcileAt(sim, a)).not.toBe(before);
      expect(blobFile(sim, sha)?.trashed).toBe(false);
      expect((await goneRecords(sim, a))[sha]).toBeDefined();

      // Once b's logs arrive the blob is live again, and a drops its record at its next full
      // reconciliation.
      await sim.converge();
      await sim.advance(RECONCILE_INTERVAL_MS + HOUR);
      await sim.converge();
      expect(blobProblems(sim, [sha])).toEqual([]);
      expect((await goneRecords(sim, a))[sha]).toBeUndefined();
    } finally {
      await sim.dispose();
    }
  }, 300_000);

  it('a device with a quarantined page file trashes nothing until it applies the file', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 9123,
      prefix: 'b11-gc-quarantine',
      autoStart: false,
    });
    try {
      const [a, b] = [sim.device(0), sim.device(1)];
      await startOneRoot(sim);
      const gone = await createNotebook(a, 'Purged');
      const sha = await addImage(sim, a, gone.notebookId, gone.pageId, imageBytes(15));
      const other = await createNotebook(a, 'Other');
      await sim.converge();
      const pageDoc = pageDocId(other.pageId);
      const pageFiles = () =>
        sim.drive
          .files(sim.account.sub)
          .filter((file) => file.appProperties.doc === pageDoc)
          .map((file) => file.id);
      const earlier = new Set(pageFiles());

      // With b away, a writes on the other notebook's page and deletes "Purged" forever, then goes
      // away too. Every read of the new page file is corrupt for b, which quarantines it.
      b.online.setOnline(false);
      await addStroke(a, other.pageId, 'late-stroke');
      await trashNotebook(a, gone.notebookId);
      await purgeNotebook(sim, a, gone.notebookId);
      await sim.sync(0);
      a.online.setOnline(false);
      const late = pageFiles().filter((id) => !earlier.has(id));
      expect(late).not.toEqual([]);
      for (const fileId of late) {
        sim.drive.injectFault({
          route: 'getMedia',
          fileId,
          fault: 'alter',
          times: Number.POSITIVE_INFINITY,
        });
      }
      b.online.setOnline(true);
      await sim.sync(1);
      expect(b.diagnostics.map((d) => d.code)).toContain('sync.quarantined');
      expect(recordKinds(await goneRecords(sim, b))).toEqual({ [sha]: 'purged' });

      // Two months on b still cannot read the file: its view is not complete, nothing is trashed.
      await sim.advance(61 * DAY);
      expect(blobFile(sim, sha)?.trashed).toBe(false);

      // Once the file reads cleanly b applies it at its next full reconciliation and trashes the
      // blob.
      sim.drive.clearFaults();
      await sim.advance(QUARANTINE_RETRY_MS + RECONCILE_INTERVAL_MS + HOUR);
      expect(blobFile(sim, sha)?.trashed).toBe(true);
    } finally {
      await sim.dispose();
    }
  }, 300_000);

  it('a new device whose library lists a notebook it does not hold starts no clock and trashes nothing', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 9124,
      prefix: 'b11-gc-first-pull',
      autoStart: false,
    });
    try {
      const [a, b] = [sim.device(0), sim.device(1)];
      b.online.setOnline(false);
      sim.start();
      await sim.sync(0);
      // a's library lists the notebook and its picture reaches Drive, but the notebook's own doc
      // does not, and a is gone before it retries.
      const nb = await createNotebook(a, 'Unsent');
      const nbDoc = notebookDocId(nb.notebookId);
      sim.drive.injectFault({
        route: ['createMultipart', 'createResumable'],
        match: (info) => info.appProperties?.doc === nbDoc,
        fault: 'networkBefore',
        times: Number.POSITIVE_INFINITY,
      });
      const sha = await addImage(sim, a, nb.notebookId, nb.pageId, imageBytes(16));
      await sim.sync(0);
      a.online.setOnline(false);
      expect(blobFile(sim, sha)?.trashed).toBe(false);
      const docs = new Set(sim.drive.files(sim.account.sub).map((file) => file.appProperties.doc));
      expect(docs.has('lib')).toBe(true);
      expect(docs.has(nbDoc)).toBe(false);

      // b joins and pulls the library. It lists a notebook b does not hold, so b's view is not
      // complete, and the picture (in no registry b can see) gets no clock.
      b.online.setOnline(true);
      await sim.sync(1);
      await sim.advance(61 * DAY);
      expect(blobFile(sim, sha)?.trashed).toBe(false);
      expect(await goneRecords(sim, b)).toEqual({});

      // a comes back and finishes its upload: nothing was lost.
      await sim.converge();
      expect(blobProblems(sim, [sha])).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 300_000);
});

describe('local blob GC waits for remote state sync has not applied (B11-fix ruling 7)', () => {
  it('a device whose pull stopped before a page file stamps nothing in that notebook until it applies it', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 9125,
      prefix: 'b11-gc-hold',
      autoStart: false,
    });
    try {
      const [a, b] = [sim.device(0), sim.device(1)];
      await startOneRoot(sim);
      const trip = await createNotebook(a, 'Trip');
      await sim.converge();
      const pageDoc = pageDocId(trip.pageId);
      const pageFiles = (): string[] =>
        sim.drive
          .files(sim.account.sub)
          .filter((file) => file.appProperties.doc === pageDoc)
          .map((file) => file.id);
      const earlier = new Set(pageFiles());

      // With b away, a adds a picture: its registry entry goes up in the notebook's log and its
      // reference in the page's. b then reads the notebook log, but every read of the page log fails.
      b.online.setOnline(false);
      const sha = await addImage(sim, a, trip.notebookId, trip.pageId, imageBytes(17));
      await sim.sync(0);
      const late = pageFiles().filter((id) => !earlier.has(id));
      expect(late).not.toEqual([]);
      for (const fileId of late) {
        sim.drive.injectFault({
          route: 'getMedia',
          fileId,
          fault: 'networkBefore',
          times: Number.POSITIVE_INFINITY,
        });
      }
      b.online.setOnline(true);
      await sim.sync(1);
      expect(await assetOf(b, trip.notebookId, sha)).not.toBeNull();
      const record = await syncRecordOf(sim, b, pageDoc);
      expect([...(record?.unapplied ?? [])].sort()).toEqual([...late].sort());

      // The picture looks unreferenced on b, but b's GC holds the notebook.
      const held = await localGc(sim, b);
      expect(held.heldNotebooks).toEqual([trip.notebookId]);
      expect(held.markedUnref).toEqual([]);
      expect((await assetOf(b, trip.notebookId, sha))?.unrefAt).toBeUndefined();

      // Once the page log reads, b applies it and the hold ends; the picture is referenced.
      sim.drive.clearFaults();
      await sim.converge();
      expect((await syncRecordOf(sim, b, pageDoc))?.unapplied).toBeUndefined();
      const free = await localGc(sim, b);
      expect(free.heldNotebooks).toEqual([]);
      expect(free.markedUnref).toEqual([]);
      expect(blobProblems(sim, [sha])).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 300_000);

  it('a listed file that left Drive stops holding at the next full reconciliation', async () => {
    const { sim } = await createSimHarness({
      devices: 1,
      seed: 9126,
      prefix: 'b11-gc-unlisted',
      autoStart: false,
    });
    try {
      const a = sim.device(0);
      sim.start();
      await sim.sync(0);
      const notes = await createNotebook(a, 'Notes');
      await sim.sync(0);
      const pageDoc = pageDocId(notes.pageId);
      // A pass that threw left the id of a file that was deleted since.
      await sim.drain(
        a.services().store.tx(['sync'], 'readwrite', async (t) => {
          const rec = (await t.objectStore('sync').get(pageDoc)) ?? emptySyncRecord(pageDoc);
          await t.objectStore('sync').put({ ...rec, unapplied: ['file-gone'] });
        }),
        'put unapplied',
      );
      expect((await localGc(sim, a)).heldNotebooks).toEqual([notes.notebookId]);

      await sim.advance(RECONCILE_INTERVAL_MS + HOUR);
      expect((await syncRecordOf(sim, a, pageDoc))?.unapplied).toBeUndefined();
      expect((await localGc(sim, a)).heldNotebooks).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 300_000);
});
