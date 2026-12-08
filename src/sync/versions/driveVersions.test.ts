import { describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '@/lib/sha256';
import { CURRENT_SCHEMA, notebookDocId, notebookOf, pageDocId } from '@/model';
import type { FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { createFakeClock, installUnhandledRejectionGuard } from '@/test/data';
import {
  addImage,
  addPage,
  addStroke,
  createNotebook,
  createSimHarness,
  editLibrary,
  IMAGE_MIME,
  purgeNotebook,
  readPages,
  readStrokes,
  strokeBytes,
  trashNotebook,
} from '@/test/sync/devices';
import { liveSyncFiles, sameState } from '@/test/sync/oracle';
import { fullAssetScan, maintainRemoteBlobs } from '../engine/blobs';
import type { Ctx } from '../engine/context';
import { BLOB_GONE_KEY, type BlobGoneRecord, metaPut } from '../engine/records';
import { buildAppProperties } from '../format/appProperties';
import { type ContainerHeader, encodeContainer } from '../format/container';
import { blobName, verName } from '../format/names';
import { createClockTimers } from '../testing/fakes';
import { type DriveVersionManifest, encodeDriveManifest } from './driveManifest';
import { createDriveVersionsReader, type DriveVersionsReader } from './driveReader';
import { createPinsLoader } from './driveStep';
import {
  attachDriveVersionsHost,
  decodeManifestFile,
  type DriveVersionResult,
  requestDriveVersion,
} from './driveVersions';
import { restoreVersionAsCopy, type VersionRestoreDeps, VersionRestoreError } from './restore';

installUnhandledRejectionGuard();

/**
 * B11v V8 and V9 against the simulator (SYNC-4): manifests are written once their notebook's `.nensnap` heads are
 * confirmed, retention keeps the latest and the oldest of each day, a retained manifest pins its snapshots and blobs,
 * a notebook purge trashes its manifests, and "Restore as copy" rebuilds a notebook from one without touching the
 * original.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TEST_TIMEOUT = 300_000;

function imageBytes(seed: number): Uint8Array {
  return new Uint8Array(1_200).map((_, i) => (i * seed + 7) & 0xff);
}

function restoredTitle(title: string, createdAt: number): string {
  return `${title} (restored ${new Date(createdAt).toISOString()})`;
}

/** The engine context of a device with a live signal (outside a cycle `ctx.signal` is aborted). */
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

/** Asks for a manifest of `notebookId`, runs a Repair cycle (reconcile, then compaction) and waits for the result. */
async function requestVersion(
  sim: Simulator,
  device: SimDevice,
  notebookId: string,
): Promise<DriveVersionResult> {
  const request = requestDriveVersion(device.services().store, notebookId);
  await sim.drain(device.engine().handle.resolve('repair'), 'repair');
  return sim.drain(request.promise, 'version');
}

async function repair(sim: Simulator, device: SimDevice): Promise<void> {
  await sim.drain(device.engine().handle.resolve('repair'), 'repair');
  await sim.settle();
}

function createdId(result: DriveVersionResult): string {
  if (result.status !== 'created') {
    throw new Error(`Expected a manifest, got ${result.reason}`);
  }
  return result.fileId;
}

/** Live `k=ver` files of `notebookId`. */
function manifestFiles(sim: Simulator, notebookId: string): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter(
      (file) =>
        file.appProperties.k === 'ver' &&
        file.appProperties.nb === notebookId &&
        !file.effectiveTrashed,
    );
}

function isLive(sim: Simulator, fileId: string): boolean {
  const file = sim.drive.file(sim.account.sub, fileId);
  return file !== null && !file.effectiveTrashed;
}

/** The verified manifest in a Drive file (the same check the engine and the reader run). */
async function manifestIn(sim: Simulator, fileId: string): Promise<DriveVersionManifest> {
  const file = sim.drive.file(sim.account.sub, fileId);
  if (file === null) {
    throw new Error(`No file ${fileId}`);
  }
  const props = file.appProperties;
  const read = await decodeManifestFile(file.content, {
    notebookId: props.nb ?? '',
    deviceId: props.dev ?? '',
    sha: props.sha ?? '',
    sch: props.sch === undefined ? undefined : Number(props.sch),
    sha256Checksum: file.sha256Checksum,
  });
  if (read.status !== 'ok') {
    throw new Error(`Manifest ${fileId} is ${read.status}`);
  }
  return read.manifest;
}

/** Plants a manifest another device wrote: valid, corrupt (bytes do not match `sha`) or from a newer build. */
async function plantManifest(
  sim: Simulator,
  parent: string,
  notebookId: string,
  options: {
    readonly label: string;
    readonly blobs?: readonly string[];
    readonly mode?: 'ok' | 'corrupt' | 'unsupported';
  },
): Promise<string> {
  const deviceId = 'dev-planted';
  const at = sim.clock.now();
  const payload = encodeDriveManifest({
    versionId: `planted-${options.label}`,
    notebookId,
    title: 'Planted',
    createdAt: at,
    deviceId,
    deviceName: 'Another iPad',
    snapshots: {
      [notebookDocId(notebookId)]: { fileId: `snap-${options.label}`, sha256: 'a'.repeat(64) },
    },
    blobs: options.blobs ?? [],
  });
  const header: ContainerHeader = {
    doc: notebookDocId(notebookId),
    nb: notebookId,
    dev: deviceId,
    schema: CURRENT_SCHEMA.nb,
    at: { ms: at, counter: 0 },
    app: 'test',
  };
  const bytes = (
    await encodeContainer(header, payload, { kind: 'version', codec: 'none' })
  ).slice();
  if (options.mode === 'unsupported') {
    bytes[4] = (bytes[4] ?? 0) + 1;
  }
  const sha = await sha256Hex(bytes);
  return sim.drive.plant(sim.account.sub, {
    name: verName(notebookId, deviceId, 1),
    parents: [parent],
    mimeType: 'application/octet-stream',
    appProperties: buildAppProperties({
      k: 'ver',
      nb: notebookId,
      dev: deviceId,
      sha: options.mode === 'corrupt' ? 'b'.repeat(64) : sha,
      sch: CURRENT_SCHEMA.nb,
    }),
    content: bytes,
  });
}

function readerFor(sim: Simulator, device: SimDevice): DriveVersionsReader {
  return createDriveVersionsReader({
    fetch: sim.drive.fetch,
    getAccessToken: () => device.auth.getAccessToken(),
    clock: sim.clock,
    timers: createClockTimers(sim.clock),
    random: () => 0.5,
  });
}

function restoreDeps(device: SimDevice): VersionRestoreDeps {
  const services = device.services();
  return {
    store: services.store,
    docStore: services.docStore,
    blobStore: services.blobStore,
    model: services.model,
    scheduler: services.scheduler,
    restoredTitle,
  };
}

function entryOf(device: SimDevice, notebookId: string) {
  return editLibrary(device, (library) =>
    library.notebooks
      .list({ includeTrashed: true, includePurged: true })
      .find((entry) => entry.id === notebookId),
  );
}

function notebookCount(device: SimDevice): Promise<number> {
  return editLibrary(
    device,
    (library) => library.notebooks.list({ includeTrashed: true, includePurged: true }).length,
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

describe('Drive version manifests (B11v V8)', () => {
  it(
    'an explicit request confirms a .nensnap head per doc, then uploads a manifest naming them and every blob; Restore as copy rebuilds the notebook',
    async () => {
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 5201,
        prefix: 'ver-restore',
        clock: createFakeClock(Date.UTC(2026, 11, 7, 9, 0)),
      });
      try {
        await sim.settle();
        const a = sim.device(0);
        const detach = attachDriveVersionsHost(a.services().store, { isIdle: () => false });
        const { notebookId, pageId } = await createNotebook(a, 'Physics');
        await addStroke(a, pageId, 's-1');
        const sha = await addImage(sim, a, notebookId, pageId, imageBytes(5));
        const page2 = await addPage(a, notebookId);
        await addStroke(a, page2, 's-2');
        await a.edit(notebookDocId(notebookId), (doc, services) => {
          notebookOf(doc, services.model).createRecording({ id: 'rec-1', title: 'Lecture' });
        });
        await sim.sync(0);
        // No snapshot yet: a handful of logs is far below the compaction thresholds.
        expect(liveSyncFiles(sim).filter((file) => file.kind === 'snap')).toEqual([]);

        const result = await requestVersion(sim, a, notebookId);
        const fileId = createdId(result);
        const files = manifestFiles(sim, notebookId);
        expect(files.map((file) => file.id)).toEqual([fileId]);
        const [file] = files;
        expect(file?.name.endsWith('.nenver')).toBe(true);
        const folder = sim.drive.file(sim.account.sub, file?.parents[0] ?? '');
        expect(folder?.appProperties).toMatchObject({ k: 'dir', dir: 'versions' });
        expect(folder?.parents).toEqual([a.engine().ctx.folders.ids?.v1]);

        const manifest = await manifestIn(sim, fileId);
        expect(manifest.title).toBe('Physics');
        expect(manifest.deviceName).toBe('Simulated device 1');
        expect(Object.keys(manifest.snapshots).sort()).toEqual(
          [notebookDocId(notebookId), pageDocId(pageId), pageDocId(page2)].sort(),
        );
        for (const [docId, ref] of Object.entries(manifest.snapshots)) {
          const snap = sim.drive.file(sim.account.sub, ref.fileId);
          expect(snap?.effectiveTrashed, docId).toBe(false);
          expect(snap?.appProperties).toMatchObject({ k: 'snap', doc: docId, sha: ref.sha256 });
        }
        expect(manifest.blobs).toEqual([sha]);
        expect(a.diagnostics.map((d) => d.code)).toContain('sync.versionCreated');

        // The reader lists it (a corrupt manifest of the same notebook is left out).
        const v1 = a.engine().ctx.folders.ids?.v1 ?? '';
        await plantManifest(sim, v1, notebookId, { label: 'corrupt', mode: 'corrupt' });
        const reader = readerFor(sim, a);
        const entries = await sim.drain(reader.list(notebookId), 'list');
        expect(entries.map((entry) => entry.fileId)).toEqual([fileId]);
        const entry = entries[0];
        if (entry === undefined) {
          throw new Error('Expected a listed version');
        }

        // The live notebook moves on after the version.
        await addStroke(a, pageId, 's-later');
        const before = {
          nb: await a.state(notebookDocId(notebookId)),
          p1: await a.state(pageDocId(pageId)),
          p2: await a.state(pageDocId(page2)),
          entry: await entryOf(a, notebookId),
        };
        const count = await notebookCount(a);

        const deps = restoreDeps(a);
        const opened: string[] = [];
        const open = deps.docStore.open.bind(deps.docStore);
        vi.spyOn(deps.docStore, 'open').mockImplementation((docId) => {
          opened.push(docId);
          return open(docId);
        });
        const restored = await sim.drain(
          restoreVersionAsCopy(deps, {
            kind: 'drive',
            notebookId,
            title: entry.manifest.title,
            createdAt: entry.manifest.createdAt,
            loadStates: (signal) => reader.loadStates(entry.manifest, signal),
          }),
          'restore',
        );
        vi.restoreAllMocks();

        expect(restored.notebookId).not.toBe(notebookId);
        expect(restored.title).toBe(restoredTitle('Physics', entry.manifest.createdAt));
        expect((await entryOf(a, restored.notebookId))?.title).toBe(restored.title);
        expect(await notebookCount(a)).toBe(count + 1);
        const copyPages = await readPages(a, restored.notebookId);
        expect(copyPages).toHaveLength(2);
        expect(copyPages).not.toContain(pageId);
        expect(copyPages).not.toContain(page2);
        expect([...(await readStrokes(a, copyPages[0] ?? '')).entries()]).toEqual([
          ['s-1', strokeBytes('s-1')],
        ]);
        expect([...(await readStrokes(a, copyPages[1] ?? '')).entries()]).toEqual([
          ['s-2', strokeBytes('s-2')],
        ]);
        const copyMeta = await a.edit(notebookDocId(restored.notebookId), (doc, services) => {
          const notebook = notebookOf(doc, services.model);
          return {
            recordings: notebook.recordings.list({ includeTrashed: true }).map((r) => r.id),
            assets: notebook.assets().map((asset) => asset.sha256),
          };
        });
        expect(copyMeta).toEqual({ recordings: ['rec-1'], assets: [sha] });

        // Pages first, then the notebook, then the `lib` entry.
        const nbAt = opened.indexOf(notebookDocId(restored.notebookId));
        expect(nbAt).toBeGreaterThan(0);
        for (const id of copyPages) {
          const at = opened.indexOf(pageDocId(id));
          expect(at).toBeGreaterThanOrEqual(0);
          expect(at).toBeLessThan(nbAt);
        }
        expect(nbAt).toBeLessThan(opened.lastIndexOf('lib'));

        // The original is only read.
        expect(sameState(before.nb, await a.state(notebookDocId(notebookId)))).toBe(true);
        expect(sameState(before.p1, await a.state(pageDocId(pageId)))).toBe(true);
        expect(sameState(before.p2, await a.state(pageDocId(page2)))).toBe(true);
        expect(await entryOf(a, notebookId)).toEqual(before.entry);

        // A page the manifest does not list was never written: the copy shows it blank.
        const { [pageDocId(page2)]: _unlisted, ...listed } = entry.manifest.snapshots;
        const withoutPage: DriveVersionManifest = { ...entry.manifest, snapshots: listed };
        const partial = await sim.drain(
          restoreVersionAsCopy(deps, {
            kind: 'drive',
            notebookId,
            title: entry.manifest.title,
            createdAt: entry.manifest.createdAt,
            loadStates: (signal) => reader.loadStates(withoutPage, signal),
          }),
          'partial restore',
        );
        const partialPages = await readPages(a, partial.notebookId);
        expect(partialPages).toHaveLength(2);
        expect((await readStrokes(a, partialPages[0] ?? '')).has('s-1')).toBe(true);
        expect((await readStrokes(a, partialPages[1] ?? '')).size).toBe(0);

        // A notebook snapshot that fails its hash aborts before anything is written.
        const nbRef = entry.manifest.snapshots[notebookDocId(notebookId)];
        const badHash: DriveVersionManifest = {
          ...entry.manifest,
          snapshots: {
            ...entry.manifest.snapshots,
            [notebookDocId(notebookId)]: { fileId: nbRef?.fileId ?? '', sha256: 'f'.repeat(64) },
          },
        };
        const countBefore = await notebookCount(a);
        const failure = await sim.drain(
          restoreVersionAsCopy(deps, {
            kind: 'drive',
            notebookId,
            title: entry.manifest.title,
            createdAt: entry.manifest.createdAt,
            loadStates: (signal) => reader.loadStates(badHash, signal),
          }).then(
            () => null,
            (error: unknown) => error,
          ),
          'corrupt restore',
        );
        expect(failure).toBeInstanceOf(VersionRestoreError);
        expect(failure instanceof VersionRestoreError ? failure.code : null).toBe('corrupt');
        expect(await notebookCount(a)).toBe(countBefore);
        detach();
      } finally {
        vi.restoreAllMocks();
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'P3: a listed page snapshot deleted from Drive (404) aborts the restore as missing with zero writes (fix round 1)',
    async () => {
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 5207,
        prefix: 'ver-gone',
        clock: createFakeClock(Date.UTC(2026, 11, 7, 9, 0)),
      });
      try {
        await sim.settle();
        const a = sim.device(0);
        const detach = attachDriveVersionsHost(a.services().store, { isIdle: () => false });
        const { notebookId, pageId } = await createNotebook(a, 'Biology');
        await addStroke(a, pageId, 's-1');
        const page2 = await addPage(a, notebookId);
        await addStroke(a, page2, 's-2');
        await sim.sync(0);
        const manifest = await manifestIn(sim, createdId(await requestVersion(sim, a, notebookId)));
        const goneRef = manifest.snapshots[pageDocId(page2)];
        expect(goneRef).toBeDefined();
        sim.drive.adminDelete(sim.account.sub, goneRef?.fileId ?? '');

        const reader = readerFor(sim, a);
        const deps = restoreDeps(a);
        const count = await notebookCount(a);
        const opened: string[] = [];
        const open = deps.docStore.open.bind(deps.docStore);
        vi.spyOn(deps.docStore, 'open').mockImplementation((docId) => {
          opened.push(docId);
          return open(docId);
        });
        const failure = await sim.drain(
          restoreVersionAsCopy(deps, {
            kind: 'drive',
            notebookId,
            title: manifest.title,
            createdAt: manifest.createdAt,
            loadStates: (signal) => reader.loadStates(manifest, signal),
          }).then(
            () => null,
            (error: unknown) => error,
          ),
          'restore with a listed snapshot gone',
        );
        vi.restoreAllMocks();
        expect(failure).toBeInstanceOf(VersionRestoreError);
        expect(
          failure instanceof VersionRestoreError ? [failure.code, failure.detail] : null,
        ).toEqual(['missing', pageDocId(page2)]);
        // Only the purge check read `lib`; the copy writes pages first, so no copy doc was opened.
        expect(opened.filter((docId) => docId !== 'lib')).toEqual([]);
        expect(await notebookCount(a)).toBe(count);
        detach();
      } finally {
        vi.restoreAllMocks();
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'retention keeps the latest and the oldest manifest of the day; a retained manifest pins its snapshots until it goes',
    async () => {
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 5202,
        prefix: 'ver-retain',
        clock: createFakeClock(Date.UTC(2026, 11, 7, 9, 0)),
      });
      try {
        await sim.settle();
        const a = sim.device(0);
        attachDriveVersionsHost(a.services().store, { isIdle: () => false });
        const { notebookId, pageId } = await createNotebook(a, 'Chemistry');
        const pageDoc = pageDocId(pageId);
        await addStroke(a, pageId, 'r-1');
        await sim.sync(0);
        const v1 = createdId(await requestVersion(sim, a, notebookId));
        const p1 = (await manifestIn(sim, v1)).snapshots[pageDoc]?.fileId ?? '';

        await addStroke(a, pageId, 'r-2');
        await sim.sync(0);
        await sim.advance(MINUTE);
        const v2 = createdId(await requestVersion(sim, a, notebookId));
        const p2 = (await manifestIn(sim, v2)).snapshots[pageDoc]?.fileId ?? '';

        await addStroke(a, pageId, 'r-3');
        await sim.sync(0);
        await sim.advance(MINUTE);
        const v3 = createdId(await requestVersion(sim, a, notebookId));
        const m3 = await manifestIn(sim, v3);
        const p3 = m3.snapshots[pageDoc]?.fileId ?? '';
        expect(new Set([p1, p2, p3, ''])).toHaveProperty('size', 4);
        // The notebook doc did not change: every manifest names its first snapshot.
        expect(m3.snapshots[notebookDocId(notebookId)]).toEqual(
          (await manifestIn(sim, v1)).snapshots[notebookDocId(notebookId)],
        );

        // Same UTC day: the latest (v3) and the oldest (v1) stay; v2 went when v3 was written.
        expect(
          manifestFiles(sim, notebookId)
            .map((file) => file.id)
            .sort(),
        ).toEqual([v1, v3].sort());
        expect(isLive(sim, p2)).toBe(true);

        // A day later every snapshot is old enough to compact: p3 supersedes p1 and p2 and covers every log, so
        // the logs go and p2 is retired, but p1 stays while v1 names it.
        await sim.advance(25 * HOUR);
        await repair(sim, a);
        expect(isLive(sim, p1)).toBe(true);
        expect(isLive(sim, p2)).toBe(false);
        expect(isLive(sim, p3)).toBe(true);
        expect(
          liveSyncFiles(sim).filter((file) => file.doc === pageDoc && file.kind === 'log'),
        ).toEqual([]);

        // Once v1 is gone, p1 is retired at the next compaction pass.
        sim.drive.adminDelete(sim.account.sub, v1);
        await sim.advance(2 * HOUR);
        await repair(sim, a);
        expect(isLive(sim, p1)).toBe(false);
        expect(isLive(sim, p3)).toBe(true);
        expect((await readStrokes(a, pageId)).size).toBe(3);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'writes a daily manifest only for a notebook changed since its last one, once per UTC day, once the edits are quiet',
    async () => {
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 5204,
        prefix: 'ver-daily',
        clock: createFakeClock(Date.UTC(2026, 11, 7, 1, 0)),
      });
      try {
        await sim.settle();
        const a = sim.device(0);
        attachDriveVersionsHost(a.services().store, { isIdle: () => true });
        const { notebookId, pageId } = await createNotebook(a, 'Daily');
        await addStroke(a, pageId, 'd-1');
        await sim.sync(0);
        // Fresh edits are not quiet yet.
        await repair(sim, a);
        expect(manifestFiles(sim, notebookId)).toHaveLength(0);

        // The first manifest is the baseline.
        await sim.advance(2 * HOUR);
        await repair(sim, a);
        expect(manifestFiles(sim, notebookId)).toHaveLength(1);

        // More edits the same day: still one.
        await addStroke(a, pageId, 'd-2');
        await sim.sync(0);
        await sim.advance(3 * HOUR);
        await repair(sim, a);
        expect(manifestFiles(sim, notebookId)).toHaveLength(1);

        // The next UTC day: a second one.
        await sim.advance(20 * HOUR);
        await repair(sim, a);
        const files = manifestFiles(sim, notebookId);
        expect(files).toHaveLength(2);
        const newest = files.reduce((x, y) => (y.createdTime > x.createdTime ? y : x));
        expect(new Date(newest.createdTime).getUTCDate()).toBe(8);

        // A day without edits writes none.
        await sim.advance(DAY);
        await repair(sim, a);
        expect(manifestFiles(sim, notebookId)).toHaveLength(2);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'a notebook purge trashes its manifests (V9)',
    async () => {
      const { sim } = await createSimHarness({ devices: 1, seed: 5203, prefix: 'ver-purge' });
      try {
        await sim.settle();
        const a = sim.device(0);
        attachDriveVersionsHost(a.services().store, { isIdle: () => false });
        const { notebookId, pageId } = await createNotebook(a, 'Purged');
        const kept = await createNotebook(a, 'Kept');
        await addStroke(a, pageId, 'p-1');
        await addStroke(a, kept.pageId, 'k-1');
        await sim.sync(0);
        const purged = createdId(await requestVersion(sim, a, notebookId));
        const other = createdId(await requestVersion(sim, a, kept.notebookId));

        await trashNotebook(a, notebookId);
        await purgeNotebook(sim, a, notebookId);
        await sim.converge();
        expect(sim.drive.file(sim.account.sub, purged)?.trashed).toBe(true);
        expect(isLive(sim, other)).toBe(true);
        // A purged notebook gets no new manifest.
        expect(await requestVersion(sim, a, notebookId)).toEqual({
          status: 'notReady',
          reason: 'notInLibrary',
        });
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});

describe('Drive version pins (B11v V8, ADR-0004 §8 and §9)', () => {
  it(
    'remote blob GC keeps a blob a retained manifest names; a newer manifest stops GC; corrupt and purged manifests pin nothing',
    async () => {
      const { sim } = await createSimHarness({ devices: 1, seed: 5205, prefix: 'ver-pins' });
      try {
        await sim.settle();
        const a = sim.device(0);
        const { notebookId, pageId } = await createNotebook(a, 'Pins');
        await addImage(sim, a, notebookId, pageId, imageBytes(3));
        await sim.converge();
        const ctx = liveCtx(a);
        const ids = a.engine().ctx.folders.ids;
        const v1 = ids?.v1 ?? '';
        const ago = (ms: number): number => sim.clock.now() - ms;
        const maintain = async (purged: ReadonlySet<string> = new Set()): Promise<void> => {
          const registry = await sim.drain(fullAssetScan(ctx), 'scan');
          await sim.drain(
            maintainRemoteBlobs(ctx, { registry, purged, viewComplete: true }),
            'maintain',
          );
        };
        const pins = () => sim.drain(createPinsLoader(ctx)(), 'pins');

        // A blob no notebook references any more, uploaded two days ago and unreferenced for 61 days: due.
        const orphanBytes = imageBytes(9);
        const orphan = await sha256Hex(orphanBytes);
        const orphanId = await sim.drive.plant(sim.account.sub, {
          name: blobName(orphan, IMAGE_MIME),
          parents: [ids?.blobs ?? ''],
          mimeType: IMAGE_MIME,
          appProperties: buildAppProperties({ k: 'blob', sha: orphan }),
          content: orphanBytes,
          createdTime: ago(2 * DAY),
        });
        const orphanTrashed = (): boolean | undefined =>
          sim.drive.file(sim.account.sub, orphanId)?.trashed;

        // A retained manifest names it: kept (and its snapshot is pinned).
        const valid = await plantManifest(sim, v1, notebookId, { label: 'valid', blobs: [orphan] });
        await putGone(sim, a, { [orphan]: { at: ago(61 * DAY) } });
        await maintain();
        expect(orphanTrashed()).toBe(false);
        expect(await pins()).toEqual(new Set(['snap-valid']));

        // A manifest this build cannot read may name it: nothing is collected or retired.
        sim.drive.adminDelete(sim.account.sub, valid);
        const newer = await plantManifest(sim, v1, notebookId, {
          label: 'newer',
          mode: 'unsupported',
        });
        await putGone(sim, a, { [orphan]: { at: ago(61 * DAY) } });
        await maintain();
        expect(orphanTrashed()).toBe(false);
        expect(await pins()).toBe('all');

        // A corrupt manifest can never be restored, and a purged notebook's manifests go with it: neither pins.
        sim.drive.adminDelete(sim.account.sub, newer);
        await plantManifest(sim, v1, 'gone-notebook', { label: 'gone', blobs: [orphan] });
        await plantManifest(sim, v1, notebookId, {
          label: 'corrupt',
          blobs: [orphan],
          mode: 'corrupt',
        });
        await putGone(sim, a, { [orphan]: { at: ago(61 * DAY) } });
        await maintain(new Set(['gone-notebook']));
        expect(orphanTrashed()).toBe(true);
        // (The library does not list `gone-notebook` as purged, so compaction still honours its pins.)
        expect(await pins()).toEqual(new Set(['snap-gone']));
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});
