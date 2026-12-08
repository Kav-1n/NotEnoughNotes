import { describe, expect, it } from 'vitest';
import { sha256Hex } from '@/lib/sha256';
import type { BlobSyncRecord } from '@/storage';
import type { FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import { addImage, createNotebook, createSimHarness, editLibrary } from '@/test/sync/devices';
import { compareDownloads, downloadBlobs, listBlobRows } from './blobs';
import type { Ctx } from './context';
import { BlobUnavailableError } from './types';

installUnhandledRejectionGuard();

const MINUTE = 60_000;

/** The engine context of a device with a live signal, so a test can call one engine step. */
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

function remoteRow(...owners: string[]): BlobSyncRecord {
  return { state: 'remote', owners, lazy: false, attempts: 0 };
}

function imageBytes(seed: number): Uint8Array {
  return new Uint8Array(1_200).map((_, i) => (i * seed + 7) & 0xff);
}

/**
 * Image bytes per label whose shas descend in label order: listed in the order a pass should
 * download them, sha order (the order before ruling 10) is the exact reverse.
 */
async function descendingImages<K extends string>(
  labels: readonly K[],
): Promise<Record<K, Uint8Array>> {
  const pool = await Promise.all(
    labels.map(async (_, index) => {
      const bytes = imageBytes(index + 3);
      return { bytes, sha: await sha256Hex(bytes) };
    }),
  );
  pool.sort((p, q) => (p.sha < q.sha ? 1 : -1));
  return Object.fromEntries(
    labels.map((label, index) => [label, pool[index]?.bytes ?? new Uint8Array()]),
  ) as Record<K, Uint8Array>;
}

interface Placed {
  readonly notebookId: string;
  readonly sha: string;
}

/** A notebook on `device` whose one page shows `bytes`. */
async function notebookWithImage(
  sim: Simulator,
  device: SimDevice,
  title: string,
  bytes: Uint8Array,
): Promise<Placed> {
  const { notebookId, pageId } = await createNotebook(device, title);
  return { notebookId, sha: await addImage(sim, device, notebookId, pageId, bytes) };
}

/** The shas of the blob files downloaded since request `from`, in request order. */
function downloadsSince(sim: Simulator, from: number): string[] {
  const shaOf = new Map(
    sim.drive
      .files(sim.account.sub)
      .filter((file) => file.appProperties.k === 'blob')
      .map((file) => [file.id, file.appProperties.sha ?? '']),
  );
  return sim.drive.requests.slice(from).flatMap((request) => {
    const sha =
      request.route === 'getMedia' && request.fault === null && request.fileId !== null
        ? shaOf.get(request.fileId)
        : undefined;
    return sha === undefined ? [] : [sha];
  });
}

/** Why `requestBlob(sha, 'visible')` on `device` gave up (the test fails if the blob arrives). */
async function unavailable(
  sim: Simulator,
  device: SimDevice,
  sha: string,
): Promise<BlobUnavailableError> {
  try {
    await sim.drain(device.engine().handle.engine.requestBlob(sha, 'visible'), 'request blob');
  } catch (error) {
    if (error instanceof BlobUnavailableError) {
      return error;
    }
    throw error;
  }
  throw new Error(`blob ${sha} arrived`);
}

function deviceFiles(sim: Simulator, device: SimDevice): FakeFileView[] {
  const { deviceId } = device.services();
  return sim.drive
    .files(sim.account.sub)
    .filter((file) => file.appProperties.k === 'dev' && file.appProperties.dev === deviceId);
}

describe('eager download order (ADR-0004 §9, B11-fix ruling 10)', () => {
  it('ranks visible pages, the prioritized notebook, recent notebooks newest first, then the rest', () => {
    const rows: [string, BlobSyncRecord][] = [
      ['a-rest', remoteRow('nb-none')],
      ['b-old', remoteRow('nb-old')],
      ['c-new', remoteRow('nb-new')],
      ['d-open', remoteRow('nb-open')],
      ['e-visible', remoteRow('nb-none')],
      // A blob several notebooks hold ranks by the best of them.
      ['f-shared', remoteRow('nb-none', 'nb-new')],
      ['0-open', remoteRow('nb-old', 'nb-open')],
    ];
    const compare = compareDownloads({
      visible: new Set(['e-visible']),
      prioritized: 'nb-open',
      recency: new Map([
        ['nb-old', 1_000],
        ['nb-new', 2_000],
      ]),
    });
    expect(rows.toSorted(compare).map(([sha]) => sha)).toEqual([
      'e-visible',
      '0-open',
      'd-open',
      'c-new',
      'f-shared',
      'b-old',
      'a-rest',
    ]);
    // Knowing nothing, the order is the sha order.
    const none = compareDownloads({ visible: new Set(), prioritized: null, recency: new Map() });
    expect(rows.toSorted(none).map(([sha]) => sha)).toEqual([
      '0-open',
      'a-rest',
      'b-old',
      'c-new',
      'd-open',
      'e-visible',
      'f-shared',
    ]);
  });

  it('a sync downloads the open notebook first, then recently changed notebooks, then the rest (P5)', async () => {
    const { sim } = await createSimHarness({ devices: 2, seed: 9106, prefix: 'b11-r10-order' });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      await sim.converge();
      b.online.setOnline(false);
      const images = await descendingImages(['open', 'recent', 'older', 'untouched'] as const);
      const open = await notebookWithImage(sim, a, 'Open', images.open);
      const recent = await notebookWithImage(sim, a, 'Recent', images.recent);
      const older = await notebookWithImage(sim, a, 'Older', images.older);
      const untouched = await notebookWithImage(sim, a, 'Untouched', images.untouched);
      // The editor stamps a notebook's latest local change in the library (B6's touchModified).
      const now = sim.clock.now();
      await editLibrary(a, (library) => {
        library.touchModified(older.notebookId, now - 2 * MINUTE);
        library.touchModified(recent.notebookId, now - MINUTE);
      });
      await sim.sync(0);

      const from = sim.drive.requests.length;
      b.engine().handle.engine.prioritize(open.notebookId);
      b.online.setOnline(true);
      await sim.sync(1);
      expect(downloadsSince(sim, from)).toEqual([open.sha, recent.sha, older.sha, untouched.sha]);
    } finally {
      await sim.dispose();
    }
  }, 60_000);

  it('blobs visible pages wait for come first, and a new visible set re-sorts the rest of the pass', async () => {
    const { sim } = await createSimHarness({ devices: 2, seed: 9108, prefix: 'b11-r10-visible' });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      await sim.converge();
      const images = await descendingImages(['first', 'second', 'open', 'rest'] as const);
      const first = await notebookWithImage(sim, a, 'First', images.first);
      const second = await notebookWithImage(sim, a, 'Second', images.second);
      const open = await notebookWithImage(sim, a, 'Open', images.open);
      const rest = await notebookWithImage(sim, a, 'Rest', images.rest);
      await sim.sync(0);
      // B pulls the logs while every blob download fails, so its rows stay `remote`.
      sim.drive.injectFault({
        route: 'getMedia',
        fault: 'error500',
        times: 1_000,
        match: (info) => info.appProperties?.k === 'blob',
      });
      await sim.sync(1);
      sim.drive.clearFaults();
      const rows = new Map(await sim.drain(listBlobRows(b.services().store), 'rows'));
      expect([first, second, open, rest].map(({ sha }) => rows.get(sha)?.state)).toEqual([
        'remote',
        'remote',
        'remote',
        'remote',
      ]);

      b.engine().handle.engine.prioritize(open.notebookId);
      // A page shows `first`; once that download starts, a page that shows `second` comes up.
      const later: ReadonlySet<string> = new Set([second.sha]);
      let calls = 0;
      const visible = (): ReadonlySet<string> => (calls++ === 0 ? new Set([first.sha]) : later);
      const from = sim.drive.requests.length;
      const downloaded = await sim.drain(downloadBlobs(liveCtx(b), visible), 'eager downloads');
      expect(downloaded).toBe(4);
      expect(downloadsSince(sim, from)).toEqual([first.sha, second.sha, open.sha, rest.sha]);
    } finally {
      await sim.dispose();
    }
  }, 60_000);
});

describe('the device a missing blob waits for (ADR-0004 §9, B11-fix ruling 10)', () => {
  it('names the other device that last changed its notebook, from its device file (P5)', async () => {
    const { sim } = await createSimHarness({ devices: 2, seed: 9106, prefix: 'b11-r10-device' });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      await sim.converge();
      expect(deviceFiles(sim, a)).toHaveLength(1);

      // A's blob uploads fail, so after the blob gate's attempts its notebook logs go up without
      // them; then A goes offline holding the only bytes.
      sim.drive.injectFault({
        route: 'createMultipart',
        fault: 'error500',
        times: 1_000,
        match: (info) => info.appProperties?.k === 'blob',
      });
      const stamped = await notebookWithImage(sim, a, 'Field Sketches', imageBytes(11));
      const other = await notebookWithImage(sim, a, 'Shared Plans', imageBytes(13));
      await editLibrary(a, (library) => {
        library.touchModified(stamped.notebookId);
      });
      for (let attempt = 0; attempt < 4; attempt++) {
        await sim.sync(0);
      }
      sim.drive.clearFaults();
      a.online.setOnline(false);
      await sim.sync(1);
      const rows = new Map(await sim.drain(listBlobRows(b.services().store), 'rows'));
      expect([rows.get(stamped.sha)?.state, rows.get(other.sha)?.state]).toEqual([
        'remote',
        'remote',
      ]);
      // B's own change does not make B the device the blob waits for.
      await editLibrary(b, (library) => {
        library.touchModified(other.notebookId);
      });

      // Without a readable device file the name is unknown, and a later lookup tries again.
      const [file] = deviceFiles(sim, a);
      sim.drive.adminTrash(sim.account.sub, file?.id ?? '', true);
      const hidden = await unavailable(sim, b, stamped.sha);
      expect([hidden.reason, hidden.device]).toEqual(['notUploadedYet', undefined]);
      sim.drive.adminTrash(sim.account.sub, file?.id ?? '', false);
      const named = await unavailable(sim, b, stamped.sha);
      expect([named.reason, named.device]).toEqual(['notUploadedYet', 'Simulated device 1']);

      // No other device stamped this notebook: no name.
      const unnamed = await unavailable(sim, b, other.sha);
      expect([unnamed.reason, unnamed.device]).toEqual(['notUploadedYet', undefined]);

      // Once A uploads, the same request returns the bytes.
      a.online.setOnline(true);
      await sim.sync(0);
      const blob = await sim.drain(
        b.engine().handle.engine.requestBlob(stamped.sha, 'visible'),
        'request blob',
      );
      expect(blob.size).toBe(1_200);
    } finally {
      await sim.dispose();
    }
  }, 90_000);
});
