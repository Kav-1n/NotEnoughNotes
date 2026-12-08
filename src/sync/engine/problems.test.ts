import { describe, expect, it } from 'vitest';
import type { FakeFileView, FakeRequestInfo } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import {
  addImage,
  addStroke,
  allStrokes,
  createNotebook,
  createSimHarness,
  editLibrary,
  readStrokes,
  strokeBytes,
  yieldTurn,
} from '@/test/sync/devices';
import { blobProblems, convergenceProblems } from '@/test/sync/oracle';
import { FAILING_AFTER_MS, RECONCILE_INTERVAL_MS, STORAGE_FULL_RETRY_MS } from '../config';
import { FOLDER_MIME } from '../drive/client';
import { RetryableError, StorageFullError } from '../drive/errors';
import { buildAppProperties } from '../format/appProperties';
import { exportName } from '../format/names';
import { BlobUnavailableError, type SyncStatus } from './types';

/**
 * The global problems of ADR-0004 §14 (`driveFull`, `missingPermission`, `failing`,
 * `updateRequired`, `folderDeleted`), on-demand blobs (`requestBlob`, §8) and PDF exports
 * (`writeExport`, §11), through real engines over FakeDrive in the multi-device simulator.
 */

installUnhandledRejectionGuard();

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const TEST_TIMEOUT = 180_000;

interface Traffic {
  readonly index: number;
  readonly method: string;
  readonly url: URL;
}

/** A `beforeFetch` hook that records every Drive request with the device that sent it. */
function recorder(log: Traffic[]): (request: Request, index: number) => Promise<void> {
  return (request, index) => {
    log.push({ index, method: request.method.toUpperCase(), url: new URL(request.url) });
    return Promise.resolve();
  };
}

/** Requests of device `index` that could change Drive (anything but a GET). */
function writesBy(log: readonly Traffic[], index: number): string[] {
  return log
    .filter((entry) => entry.index === index && entry.method !== 'GET')
    .map((entry) => `${entry.method} ${entry.url.pathname}`);
}

async function statusOf(sim: Simulator, device: SimDevice): Promise<SyncStatus> {
  // Counts refresh at most once per STATUS_REFRESH_MS (1 s) after local commits.
  await sim.advance(2 * SECOND);
  return device.status();
}

/** Settles `promise` under the simulator; resolves with its rejection reason (`null` if it resolved). */
function rejection(sim: Simulator, promise: Promise<unknown>): Promise<unknown> {
  return sim.drain(
    promise.then(
      () => null,
      (error: unknown) => error,
    ),
    'rejection',
  );
}

function blobReason(error: unknown): string {
  return error instanceof BlobUnavailableError
    ? error.reason
    : `not a BlobUnavailableError: ${String(error)}`;
}

/** Macrotask turns that never move the fake clock (a held request must not time out). */
async function turns(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await yieldTurn();
  }
}

function pdfBytes(n: number): Uint8Array {
  return new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, n]);
}

function pdfOf(n: number): Blob {
  return new Blob([pdfBytes(n).slice().buffer], { type: 'application/pdf' });
}

/** Fault filter: only creates of log files (another device's snapshot or device file is spared). */
function isLog(info: FakeRequestInfo): boolean {
  return info.appProperties?.k === 'log';
}

function exportsOf(sim: Simulator, notebookId: string): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter((file) => file.appProperties.k === 'export' && file.appProperties.nb === notebookId);
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

/** Drive copies of blob `sha`; `live` keeps those not trashed (directly or through a folder). */
function blobCopies(sim: Simulator, sha: string, live = false): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter(
      (file) =>
        file.appProperties.k === 'blob' &&
        file.appProperties.sha === sha &&
        (!live || !file.effectiveTrashed),
    );
}

function rootsOf(sim: Simulator): FakeFileView[] {
  return sim.drive.files(sim.account.sub).filter((file) => file.appProperties.k === 'root');
}

/** Metadata changes (an untrash is one) of any of `files`, by any device. */
function patchesOf(log: readonly Traffic[], files: readonly FakeFileView[]): string[] {
  const ids = new Set(files.map((file) => file.id));
  return log
    .filter(
      (entry) => entry.method === 'PATCH' && ids.has(entry.url.pathname.split('/').pop() ?? ''),
    )
    .map((entry) => `device ${String(entry.index)}: PATCH ${entry.url.pathname}`);
}

/**
 * Starts both devices on one sync folder: b joins once a has set it up. Two devices that set up at
 * the same moment can each create a root, and each root then keeps its own copy of a blob.
 */
async function startOneRoot(sim: Simulator): Promise<void> {
  const b = sim.device(1);
  b.online.setOnline(false);
  sim.start();
  await sim.sync(0);
  b.online.setOnline(true);
  await sim.settle();
  expect(rootsOf(sim)).toHaveLength(1);
}

/**
 * a uploads a picture that b cannot download yet (every read of the copy fails), then a goes
 * away: b is the device without the bytes when the sync folder is trashed.
 */
async function pictureOnlyOnA(sim: Simulator, title: string): Promise<[string, FakeFileView[]]> {
  const [a, b] = [sim.device(0), sim.device(1)];
  const nb = await createNotebook(a, title);
  const sha = await addImage(sim, a, nb.notebookId, nb.pageId, strokeBytes(title, 512));
  await sim.sync(0);
  const oldCopies = blobCopies(sim, sha);
  expect(oldCopies).toHaveLength(1);
  sim.drive.injectFault({
    route: 'getMedia',
    fileId: oldCopies[0]?.id ?? '',
    fault: 'error503',
    times: Number.POSITIVE_INFINITY,
  });
  await sim.sync(1);
  expect(b.diagnostics.map((entry) => entry.code)).toContain('sync.blobDownloadFailed');
  expect(await sim.drain(b.services().blobStore.has(sha))).toBe(false);
  a.online.setOnline(false);
  return [sha, oldCopies];
}

/** Drive empties its trash 30 days later: each trashed root goes, with every file in it. */
async function emptyTrash(sim: Simulator, roots: readonly FakeFileView[]): Promise<void> {
  for (const root of roots) {
    const request = new Request(`https://www.googleapis.com/drive/v3/files/${root.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${sim.drive.issueToken(sim.account.sub)}` },
    });
    const response = await sim.drain(sim.drive.fetch(request), 'empty trash');
    expect(response.status).toBe(204);
  }
}

/** Holds requests at the `beforeFetch` hook while closed. */
interface RequestGate {
  close(): void;
  open(): void;
  wait(): Promise<void>;
}

function createRequestGate(): RequestGate {
  let current: Promise<void> = Promise.resolve();
  let release: () => void = () => undefined;
  return {
    close() {
      current = new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    open() {
      release();
    },
    wait: () => current,
  };
}

describe('global problems (§14)', () => {
  it(
    'driveFull: pushes stop for 30 minutes while pulls continue; retryNow retries at once',
    async () => {
      const traffic: Traffic[] = [];
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 2111,
        prefix: 'b11-pr-full',
        beforeFetch: recorder(traffic),
      });
      try {
        const [a, b] = [sim.device(0), sim.device(1)];
        await sim.settle();
        const { pageId } = await createNotebook(a, 'Full');
        await addStroke(a, pageId, 'f0');
        await sim.converge();

        // Drive refuses the next log upload as full.
        sim.drive.injectFault({ route: 'createMultipart', fault: 'storageFull', match: isLog });
        const failedAt = sim.clock.now();
        await addStroke(a, pageId, 'f1');
        await sim.sync(0);
        const full = await statusOf(sim, a);
        expect(full).toMatchObject({
          state: 'error',
          problem: { code: 'sync.driveFull', actions: ['retryNow'] },
        });
        expect(full.problem?.since).toBeGreaterThanOrEqual(failedAt);
        expect(full.pendingChanges).toBeGreaterThan(0);

        // Pulls continue (another device's stroke arrives) and nothing is written.
        traffic.length = 0;
        await addStroke(b, pageId, 'f2');
        await sim.sync(1);
        await sim.sync(0);
        await sim.advance(5 * MINUTE);
        expect((await readStrokes(a, pageId)).get('f2')).toEqual(strokeBytes('f2'));
        expect(
          traffic.some((entry) => entry.index === 0 && entry.url.pathname.endsWith('/changes')),
        ).toBe(true);
        expect(writesBy(traffic, 0)).toEqual([]);
        expect(a.status().problem).toEqual(full.problem);

        await sim.advance(STORAGE_FULL_RETRY_MS - 10 * MINUTE);
        expect(writesBy(traffic, 0)).toEqual([]);
        expect(a.status().problem?.code).toBe('sync.driveFull');

        // STORAGE_FULL_RETRY_MS after the refusal the engine tries again by itself.
        await sim.advance(10 * MINUTE);
        const retried = await statusOf(sim, a);
        expect(retried.problem).toBeNull();
        expect(retried.pendingChanges).toBe(0);
        expect(writesBy(traffic, 0).length).toBeGreaterThan(0);
        await sim.sync(1);
        expect((await readStrokes(b, pageId)).get('f1')).toEqual(strokeBytes('f1'));

        // Retry now: at once, not after the 30 minutes.
        sim.drive.injectFault({ route: 'createMultipart', fault: 'storageFull', match: isLog });
        await addStroke(a, pageId, 'f3');
        await sim.sync(0);
        expect((await statusOf(sim, a)).problem?.code).toBe('sync.driveFull');
        const before = sim.clock.now();
        await sim.drain(a.engine().handle.resolve('retryNow'), 'retry now');
        expect(sim.clock.now() - before).toBeLessThan(MINUTE);
        expect(await statusOf(sim, a)).toMatchObject({
          state: 'synced',
          problem: null,
          pendingChanges: 0,
        });

        await sim.converge();
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'missingPermission: no Drive request at all until the user signs in again',
    async () => {
      const { sim } = await createSimHarness({ devices: 1, seed: 2112, prefix: 'b11-pr-scope' });
      try {
        const a = sim.device(0);
        await sim.settle();
        const { pageId } = await createNotebook(a, 'Scope');
        await sim.converge();

        a.auth.setInsufficientScope(true);
        await addStroke(a, pageId, 's1');
        await sim.sync(0);
        const denied = await statusOf(sim, a);
        expect(denied).toMatchObject({
          state: 'error',
          account: { email: sim.account.email },
          problem: { code: 'sync.missingPermission', actions: ['signIn'] },
        });
        expect(denied.pendingChanges).toBeGreaterThan(0);

        sim.drive.clearRequests();
        await addStroke(a, pageId, 's2');
        await sim.sync(0);
        await sim.advance(10 * MINUTE);
        expect(sim.drive.requests).toEqual([]);
        expect(a.status().problem?.code).toBe('sync.missingPermission');

        // The problem's action: sign in again (with the scope granted this time).
        a.auth.setInsufficientScope(false);
        const signIns = a.auth.calls.signIn;
        await sim.drain(a.engine().handle.engine.signIn(), 'sign in');
        await sim.settle();
        expect(a.auth.calls.signIn).toBe(signIns + 1);
        expect(await statusOf(sim, a)).toMatchObject({
          state: 'synced',
          problem: null,
          pendingChanges: 0,
        });
        expect(sim.drive.requests.length).toBeGreaterThan(0);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'failing: shown once cycles have failed for 30 minutes; retryNow clears it',
    async () => {
      const { sim } = await createSimHarness({ devices: 1, seed: 2113, prefix: 'b11-pr-failing' });
      try {
        const a = sim.device(0);
        await sim.settle();
        const { pageId } = await createNotebook(a, 'Failing');
        await sim.converge();

        sim.drive.injectFault({ fault: 'error500', times: Number.POSITIVE_INFINITY });
        const firstAt = sim.clock.now();
        await addStroke(a, pageId, 'x1');
        await sim.sync(0);
        const early = await statusOf(sim, a);
        expect(early.problem).toBeNull();
        expect(early.state).not.toBe('error');
        expect(a.diagnostics.map((entry) => entry.code)).toContain('sync.cycleFailed');

        await sim.advance(FAILING_AFTER_MS + MINUTE);
        const failing = await statusOf(sim, a);
        expect(failing).toMatchObject({
          state: 'error',
          problem: { code: 'sync.failing', actions: ['retryNow'] },
        });
        const since = failing.problem?.since ?? Number.NaN;
        expect(since).toBeGreaterThanOrEqual(firstAt);
        expect(since).toBeLessThanOrEqual(sim.clock.now() - FAILING_AFTER_MS);

        sim.drive.clearFaults();
        await sim.drain(a.engine().handle.resolve('retryNow'), 'retry now');
        expect(await statusOf(sim, a)).toMatchObject({
          state: 'synced',
          problem: null,
          pendingChanges: 0,
        });
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'updateRequired: a newer sync/vN stops pushes while v1 pulls continue',
    async () => {
      const traffic: Traffic[] = [];
      const { sim } = await createSimHarness({
        devices: 3,
        seed: 2114,
        prefix: 'b11-pr-update',
        beforeFetch: recorder(traffic),
      });
      try {
        const [a, b, c] = [sim.device(0), sim.device(1), sim.device(2)];
        await sim.settle();
        await createNotebook(a, 'Before');
        await sim.converge();

        // A v1 device keeps working offline meanwhile.
        b.online.setOnline(false);
        const fromB = await createNotebook(b, 'From B');
        await addStroke(b, fromB.pageId, 'offline-stroke');

        // A newer app version starts the v2 format next to v1.
        const syncId = a.engine().ctx.folders.ids?.sync;
        if (syncId === undefined) {
          throw new Error('no sync folder');
        }
        await sim.drain(
          sim.drive.plant(sim.account.sub, {
            name: 'v2',
            mimeType: FOLDER_MIME,
            parents: [syncId],
            appProperties: buildAppProperties({ k: 'dir', dir: 'v2' }),
          }),
          'plant v2',
        );
        await sim.sync(0);
        expect(await statusOf(sim, a)).toMatchObject({
          state: 'error',
          problem: { code: 'sync.updateRequired', actions: [] },
        });

        // A v1 device that has not met v2 yet pushes before it pulls (every cycle but the first
        // after start or a reconnect does), then meets v2 and stops as well.
        const fromC = await createNotebook(c, 'From C');
        await addStroke(c, fromC.pageId, 'v1-stroke');
        await sim.sync(2);
        expect((await statusOf(sim, c)).problem?.code).toBe('sync.updateRequired');
        expect(
          sim.drive.files(sim.account.sub).some((f) => f.appProperties.nb === fromC.notebookId),
        ).toBe(true);

        // Pushes stop: local work stays local (and pending).
        traffic.length = 0;
        const fromA = await createNotebook(a, 'From A');
        await addStroke(a, fromA.pageId, 'local-only');
        await sim.sync(0);
        await sim.advance(10 * MINUTE);
        expect(writesBy(traffic, 0)).toEqual([]);
        expect((await statusOf(sim, a)).pendingChanges).toBeGreaterThan(0);

        // Back online, the offline v1 device pulls before it pushes (B11-fix ruling 3): it meets
        // v2 first, so its offline work stays local and pending as well.
        b.online.setOnline(true);
        await sim.sync(1);
        const offline = await statusOf(sim, b);
        expect(offline.problem?.code).toBe('sync.updateRequired');
        expect(offline.pendingChanges).toBeGreaterThan(0);
        expect(writesBy(traffic, 1)).toEqual([]);
        expect(
          sim.drive.files(sim.account.sub).filter((f) => f.appProperties.nb === fromB.notebookId),
        ).toEqual([]);
        expect((await allStrokes(b)).get('offline-stroke')).toEqual([
          strokeBytes('offline-stroke'),
        ]);

        // Pulls continue: the v1 device's work arrives.
        const before = sim.clock.now();
        await sim.sync(0);
        expect((await allStrokes(a)).get('v1-stroke')).toEqual([strokeBytes('v1-stroke')]);
        const notebooks = await editLibrary(a, (library) =>
          library.notebooks.list().map((entry) => entry.id),
        );
        expect(notebooks).toContain(fromC.notebookId);
        expect(notebooks).toContain(fromA.notebookId);
        expect(notebooks).not.toContain(fromB.notebookId);
        const status = await statusOf(sim, a);
        expect(status.lastSyncAt).toBeGreaterThanOrEqual(before);
        expect(status.problem?.code).toBe('sync.updateRequired');
        expect(writesBy(traffic, 0)).toEqual([]);
        expect(
          sim.drive.files(sim.account.sub).filter((f) => f.appProperties.nb === fromA.notebookId),
        ).toEqual([]);
        expect((await statusOf(sim, b)).problem?.code).toBe('sync.updateRequired');
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'folderDeleted: a device with unpushed work learns of it too; useNewFolder keeps everything',
    async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 2115, prefix: 'b11-pr-deleted' });
      try {
        const [a, b] = [sim.device(0), sim.device(1)];
        await sim.settle();
        const { notebookId, pageId } = await createNotebook(a, 'Gone');
        await addStroke(a, pageId, 'g1');
        await sim.converge();
        const oldRoot = a.engine().ctx.folders.rootId;
        expect(oldRoot).not.toBeNull();

        // The whole folder deleted forever in Drive while b has work that never reached it.
        b.online.setOnline(false);
        await addStroke(b, pageId, 'g2');
        for (const file of sim.drive.files(sim.account.sub)) {
          sim.drive.adminDelete(sim.account.sub, file.id);
        }
        b.online.setOnline(true);
        for (let round = 0; round < 2; round++) {
          await sim.sync(0);
          await sim.sync(1);
        }
        for (const device of [a, b]) {
          expect(await statusOf(sim, device)).toMatchObject({
            state: 'error',
            problem: { code: 'sync.folderDeleted', actions: ['useNewFolder'] },
          });
        }
        expect((await readStrokes(a, pageId)).get('g1')).toEqual(strokeBytes('g1'));
        const local = await readStrokes(b, pageId);
        expect(local.get('g1')).toEqual(strokeBytes('g1'));
        expect(local.get('g2')).toEqual(strokeBytes('g2'));
        const exported = await rejection(
          sim,
          a.engine().handle.writeExport(notebookId, 'Gone', pdfOf(1)),
        );
        expect(exported).toBeInstanceOf(Error);
        expect((exported as Error).message).toBe('Sync folder unavailable');

        await sim.drain(a.engine().handle.resolve('useNewFolder'), 'use a new folder');
        await sim.converge();
        expect(a.status().problem).toBeNull();
        expect(b.status().problem).toBeNull();
        const roots = sim.drive
          .files(sim.account.sub)
          .filter((file) => file.appProperties.k === 'root' && !file.trashed);
        expect(roots).toHaveLength(1);
        expect(roots[0]?.id).not.toBe(oldRoot);
        for (const device of [a, b]) {
          const strokes = await readStrokes(device, pageId);
          expect(strokes.get('g1')).toEqual(strokeBytes('g1'));
          expect(strokes.get('g2')).toEqual(strokeBytes('g2'));
        }
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'folderTrashed: useNewFolder puts every blob in the new root, never revives the old root (B11-fix ruling 4, P10)',
    async () => {
      const traffic: Traffic[] = [];
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9110,
        prefix: 'b11-pr-newroot',
        beforeFetch: recorder(traffic),
        autoStart: false,
      });
      try {
        const [a, b] = [sim.device(0), sim.device(1)];
        await startOneRoot(sim);
        const nb = await createNotebook(a, 'Illustrated Notes');
        const sha = await addImage(sim, a, nb.notebookId, nb.pageId, strokeBytes('diagram', 512));
        await sim.converge();
        const oldCopies = blobCopies(sim, sha);
        expect(oldCopies).toHaveLength(1);
        expect(await sim.drain(b.services().blobStore.has(sha))).toBe(true);

        // The user trashes the sync folder in Drive, then picks Use a new folder.
        const oldRoots = rootsOf(sim);
        for (const root of oldRoots) {
          sim.drive.adminTrash(sim.account.sub, root.id, true);
        }
        for (let round = 0; round < 2; round++) {
          await sim.sync(0);
          await sim.sync(1);
        }
        expect((await statusOf(sim, a)).problem?.code).toBe('sync.folderTrashed');
        traffic.length = 0;
        await sim.drain(a.engine().handle.resolve('useNewFolder'), 'use a new folder');
        await sim.converge();
        const newBlobs = a.engine().ctx.folders.ids?.blobs;
        expect(newBlobs).toBeDefined();
        expect(b.engine().ctx.folders.ids?.blobs).toBe(newBlobs);
        expect(blobProblems(sim, [sha])).toEqual([]);
        const [copy, ...others] = blobCopies(sim, sha, true);
        expect(others).toEqual([]);
        expect(copy?.parents).toEqual([newBlobs]);
        // The old root's copy is never adopted or untrashed: it stays trashed with its folder.
        expect(patchesOf(traffic, oldCopies)).toEqual([]);

        // Drive loses the new copy while the old root is still in the trash: the self-heal of the
        // next full reconciliation uploads the bytes again instead of untrashing the old copy.
        sim.drive.adminDelete(sim.account.sub, copy?.id ?? '');
        await sim.advance(RECONCILE_INTERVAL_MS + MINUTE);
        await sim.converge();
        expect(blobProblems(sim, [sha])).toEqual([]);
        // Both devices hold the bytes and can re-upload at the same moment: a duplicate is harmless
        // (blobs are found by sha), but every live copy is in the new root.
        const healed = blobCopies(sim, sha, true);
        expect(healed.length).toBeGreaterThan(0);
        expect(healed.map((file) => file.parents)).toEqual(healed.map(() => [newBlobs]));
        expect(patchesOf(traffic, oldCopies)).toEqual([]);

        // Drive empties its trash: the old root goes with everything in it; nothing is lost.
        await emptyTrash(sim, oldRoots);
        expect(blobProblems(sim, [sha])).toEqual([]);
        await sim.converge();
        for (const device of [a, b]) {
          expect(await sim.drain(device.services().blobStore.has(sha))).toBe(true);
        }
        expect(blobProblems(sim, [sha])).toEqual([]);
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'folderTrashed: a device without the bytes reads the old root copy, then uploads it to the new root (B11-fix ruling 4)',
    async () => {
      const traffic: Traffic[] = [];
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9112,
        prefix: 'b11-pr-newroot-read',
        beforeFetch: recorder(traffic),
        autoStart: false,
      });
      try {
        const [a, b] = [sim.device(0), sim.device(1)];
        await startOneRoot(sim);
        const [sha, oldCopies] = await pictureOnlyOnA(sim, 'Field Notes');

        // The user trashes the sync folder while a is away; b moves to a new one, and only then
        // can the old copy be read again.
        traffic.length = 0;
        const oldRoots = rootsOf(sim);
        for (const root of oldRoots) {
          sim.drive.adminTrash(sim.account.sub, root.id, true);
        }
        for (let round = 0; round < 2; round++) {
          await sim.sync(1);
        }
        expect((await statusOf(sim, b)).problem?.code).toBe('sync.folderTrashed');
        await sim.drain(b.engine().handle.resolve('useNewFolder'), 'use a new folder');
        sim.drive.clearFaults();
        for (let round = 0; round < 3; round++) {
          await sim.sync(1);
        }

        // b read the old root's copy (without touching it) and uploaded the bytes to the new root.
        expect(await sim.drain(b.services().blobStore.has(sha))).toBe(true);
        expect(b.diagnostics.map((entry) => entry.code)).toContain('sync.blobOutsideRoot');
        expect(patchesOf(traffic, oldCopies)).toEqual([]);
        const newBlobs = b.engine().ctx.folders.ids?.blobs;
        expect(newBlobs).toBeDefined();
        expect(blobProblems(sim, [sha])).toEqual([]);
        expect(blobCopies(sim, sha, true).map((file) => file.parents)).toEqual([[newBlobs]]);

        // Drive empties its trash, then a comes back: one copy, in the new root, on every device.
        await emptyTrash(sim, oldRoots);
        expect(blobProblems(sim, [sha])).toEqual([]);
        await sim.converge();
        for (const device of [a, b]) {
          expect(await sim.drain(device.services().blobStore.has(sha))).toBe(true);
        }
        expect(blobCopies(sim, sha, true).map((file) => file.parents)).toEqual([[newBlobs]]);
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'folderTrashed: until discovery has seen it, nothing in the trashed root is untrashed (B11-fix ruling 4)',
    async () => {
      const traffic: Traffic[] = [];
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9113,
        prefix: 'b11-pr-trashed-window',
        beforeFetch: recorder(traffic),
        autoStart: false,
      });
      try {
        const b = sim.device(1);
        await startOneRoot(sim);
        const [sha, oldCopies] = await pictureOnlyOnA(sim, 'Window Notes');

        // A day later a full reconciliation is due when the user trashes the sync folder, and the
        // change reaches the change feed late: b reconciles and downloads in a tree that is gone.
        b.online.setOnline(false);
        await sim.advance(RECONCILE_INTERVAL_MS + MINUTE);
        sim.drive.clearFaults();
        sim.drive.setChangeDelayMs(HOUR);
        traffic.length = 0;
        const oldRoots = rootsOf(sim);
        for (const root of oldRoots) {
          sim.drive.adminTrash(sim.account.sub, root.id, true);
        }
        b.online.setOnline(true);
        await sim.sync(1);
        expect((await statusOf(sim, b)).problem?.code).toBe('sync.folderTrashed');
        // b has the bytes now, but neither its download nor its self-heal untrashed the copy.
        expect(await sim.drain(b.services().blobStore.has(sha))).toBe(true);
        expect(patchesOf(traffic, oldCopies)).toEqual([]);

        sim.drive.setChangeDelayMs(0);
        await sim.drain(b.engine().handle.resolve('useNewFolder'), 'use a new folder');
        for (let round = 0; round < 3; round++) {
          await sim.sync(1);
        }
        const newBlobs = b.engine().ctx.folders.ids?.blobs;
        expect(newBlobs).toBeDefined();
        expect(blobCopies(sim, sha, true).map((file) => file.parents)).toEqual([[newBlobs]]);
        await sim.converge();
        expect(patchesOf(traffic, oldCopies)).toEqual([]);
        expect(blobProblems(sim, [sha])).toEqual([]);
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});

describe('requestBlob (§8)', () => {
  it(
    'local first, then Drive; reasons; visible before soon before background, one at a time; stop aborts',
    async () => {
      const gate = createRequestGate();
      const held = { entered: 0, media: [] as string[] };
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 2116,
        prefix: 'b11-pr-blob',
        beforeFetch: async (request, index) => {
          if (index !== 1) {
            return;
          }
          held.entered++;
          await gate.wait();
          const url = new URL(request.url);
          if (url.searchParams.get('alt') === 'media') {
            held.media.push(decodeURIComponent(url.pathname.split('/').at(-1) ?? ''));
          }
        },
      });
      try {
        const [a, b] = [sim.device(0), sim.device(1)];
        await sim.settle();
        await sim.converge();
        // b stays hidden (a follower that never cycles), so only requestBlob downloads blobs there.
        b.visibility.setVisible(false);
        await sim.advance(5 * SECOND);
        expect(b.status().leader).toBe(false);

        const { notebookId, pageId } = await createNotebook(a, 'Images');
        const bytes = new Map<string, Uint8Array>();
        const shas: string[] = [];
        for (const letter of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) {
          const content = strokeBytes(`img-${letter}`, 64);
          const sha = await addImage(sim, a, notebookId, pageId, content);
          bytes.set(sha, content);
          shas.push(sha);
        }
        await sim.sync(0);
        const blobFiles = sim.drive
          .files(sim.account.sub)
          .filter((file) => file.appProperties.k === 'blob');
        const shaOfFile = new Map(blobFiles.map((file) => [file.id, file.appProperties.sha]));
        expect([...shaOfFile.values()].sort()).toEqual([...shas].sort());
        const [shaA, shaB, shaC, shaD, shaE, shaF, shaG] = shas as [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
        ];
        const engineA = a.engine().handle.engine;
        const engineB = b.engine().handle.engine;
        const mediaShas = (): (string | undefined)[] =>
          held.media.map((fileId) => shaOfFile.get(fileId));

        // A local blob resolves at once, offline too.
        a.online.setOnline(false);
        const own = await sim.drain(engineA.requestBlob(shaA, 'visible'), 'local blob');
        expect(await bytesOf(own)).toEqual(bytes.get(shaA));
        a.online.setOnline(true);

        // Drive: downloaded, stored, then local.
        const fetched = await sim.drain(engineB.requestBlob(shaA, 'visible'), 'remote blob');
        expect(await bytesOf(fetched)).toEqual(bytes.get(shaA));
        expect(await sim.drain(b.services().blobStore.has(shaA), 'has')).toBe(true);
        expect(mediaShas()).toEqual([shaA]);
        await sim.drain(engineB.requestBlob(shaA, 'soon'), 'stored blob');
        expect(mediaShas()).toEqual([shaA]);

        // Reasons for the placeholder.
        const missing = engineB.requestBlob('f'.repeat(64), 'visible');
        expect(blobReason(await rejection(sim, missing))).toBe('notUploadedYet');
        b.online.setOnline(false);
        expect(blobReason(await rejection(sim, engineB.requestBlob(shaB, 'visible')))).toBe(
          'offline',
        );
        b.online.setOnline(true);
        sim.drive.injectFault({
          route: 'getMedia',
          fault: 'networkBefore',
          times: Number.POSITIVE_INFINITY,
        });
        expect(blobReason(await rejection(sim, engineB.requestBlob(shaB, 'visible')))).toBe(
          'offline',
        );
        sim.drive.clearFaults();
        held.media.length = 0;

        // Priority: one download at a time; visible, then soon, then background, then request order.
        // (The clock must not move while a request is held, or its timeout would fire.)
        gate.close();
        const enteredBefore = held.entered;
        const pending: Promise<Blob>[] = [engineB.requestBlob(shaB, 'background')];
        for (let i = 0; i < 5_000 && held.entered === enteredBefore; i++) {
          await yieldTurn();
        }
        expect(held.entered).toBe(enteredBefore + 1);
        for (const [sha, priority] of [
          [shaC, 'background'],
          [shaD, 'visible'],
          [shaE, 'soon'],
          [shaC, 'visible'],
        ] as const) {
          await turns(200);
          pending.push(engineB.requestBlob(sha, priority));
        }
        await turns(200);
        expect(held.media).toEqual([]);
        expect(held.entered).toBe(enteredBefore + 1);
        gate.open();
        const results = await sim.drain(Promise.all(pending), 'queued blobs');
        expect(results).toHaveLength(5);
        expect(mediaShas()).toEqual([shaB, shaC, shaD, shaE]);

        // Stop: the running download is aborted, the queued one rejected; both say signedOut.
        gate.close();
        const enteredStop = held.entered;
        const running = engineB.requestBlob(shaF, 'visible').then(() => 'resolved', blobReason);
        for (let i = 0; i < 5_000 && held.entered === enteredStop; i++) {
          await yieldTurn();
        }
        expect(held.entered).toBe(enteredStop + 1);
        const queued = engineB.requestBlob(shaG, 'visible').then(() => 'resolved', blobReason);
        await turns(200);
        const stopped = engineB.stop();
        await turns(200);
        gate.open();
        const [runningReason, queuedReason] = await sim.drain(
          Promise.all([running, queued, stopped]),
          'stop',
        );
        expect(runningReason).toBe('signedOut');
        expect(queuedReason).toBe('signedOut');
        expect(blobReason(await rejection(sim, engineB.requestBlob(shaF, 'visible')))).toBe(
          'signedOut',
        );
        expect(await sim.drain(b.services().blobStore.has(shaF), 'has')).toBe(false);

        // prioritize() names the notebook the next pass handles first.
        engineA.prioritize(notebookId);
        expect(a.engine().ctx.prioritized).toBe(notebookId);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});

describe('writeExport (§11)', () => {
  it(
    'creates then rewrites one export per notebook; Drive full rejects; off rejects',
    async () => {
      const { sim } = await createSimHarness({ devices: 1, seed: 2117, prefix: 'b11-pr-export' });
      try {
        const a = sim.device(0);
        await sim.settle();
        const exported = await createNotebook(a, 'Exported');
        const other = await createNotebook(a, 'Other');
        await sim.converge();
        const { handle } = a.engine();
        const exportsFolder = a.engine().ctx.folders.ids?.exports;
        expect(exportsFolder).toBeDefined();

        await sim.drain(handle.writeExport(exported.notebookId, 'Exported', pdfOf(1)), 'export');
        const [first, ...extra] = exportsOf(sim, exported.notebookId);
        expect(extra).toEqual([]);
        expect(first).toMatchObject({
          name: exportName('Exported'),
          parents: [exportsFolder],
          mimeType: 'application/pdf',
          contentWrites: 1,
        });
        expect(first?.content).toEqual(pdfBytes(1));

        // A later export of the same notebook rewrites the same file (and follows a rename).
        await sim.drain(
          handle.writeExport(exported.notebookId, 'Renamed / v2', pdfOf(2)),
          'export again',
        );
        const [second, ...more] = exportsOf(sim, exported.notebookId);
        expect(more).toEqual([]);
        expect(second).toMatchObject({
          id: first?.id,
          name: exportName('Renamed / v2'),
          contentWrites: 2,
        });
        expect(second?.content).toEqual(pdfBytes(2));

        // Drive full: the export rejects and the problem shows.
        sim.drive.setQuota(sim.account.sub, 0);
        const full = await rejection(sim, handle.writeExport(other.notebookId, 'Other', pdfOf(3)));
        expect(full).toBeInstanceOf(StorageFullError);
        expect((await statusOf(sim, a)).problem?.code).toBe('sync.driveFull');
        expect(exportsOf(sim, other.notebookId)).toEqual([]);
        sim.drive.setQuota(sim.account.sub, null);
        await sim.drain(handle.resolve('retryNow'), 'retry now');
        expect((await statusOf(sim, a)).problem).toBeNull();
        await sim.drain(handle.writeExport(other.notebookId, 'Other', pdfOf(3)), 'export other');
        expect(exportsOf(sim, other.notebookId).map((file) => file.content)).toEqual([pdfBytes(3)]);

        // Sync off: nothing is written.
        await sim.drain(handle.engine.stop(), 'stop');
        const off = await rejection(
          sim,
          handle.writeExport(exported.notebookId, 'Exported', pdfOf(4)),
        );
        expect(off).toBeInstanceOf(Error);
        expect((off as Error).message).toBe('Sync is off');
        expect(exportsOf(sim, exported.notebookId).map((file) => file.contentWrites)).toEqual([2]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    "checks Drive's checksum after a rewrite: one mismatch is sent again, a second rejects (B11-fix ruling 14)",
    async () => {
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 2118,
        prefix: 'b11-pr-export-sha',
      });
      try {
        const a = sim.device(0);
        await sim.settle();
        const exported = await createNotebook(a, 'Exported');
        await sim.converge();
        const { handle } = a.engine();
        await sim.drain(handle.writeExport(exported.notebookId, 'Exported', pdfOf(1)), 'export');
        const exportId = exportsOf(sim, exported.notebookId)[0]?.id ?? '';
        expect(exportId).not.toBe('');
        const mismatches = (): number =>
          a.diagnostics.filter((entry) => entry.code === 'sync.checksumMismatch').length;
        const stored = (): FakeFileView | undefined => exportsOf(sim, exported.notebookId)[0];

        // The bytes change on the way once: the rewrite goes again and Drive ends up with them.
        sim.drive.injectFault({ route: 'updateMedia', fileId: exportId, fault: 'alter' });
        await sim.drain(handle.writeExport(exported.notebookId, 'Exported', pdfOf(2)), 'rewrite');
        expect(mismatches()).toBe(1);
        expect(stored()).toMatchObject({ id: exportId, contentWrites: 3 });
        expect(stored()?.content).toEqual(pdfBytes(2));

        // They change on both writes: the export rejects instead of reporting success.
        sim.drive.injectFault({ route: 'updateMedia', fileId: exportId, fault: 'alter', times: 2 });
        const error = await rejection(
          sim,
          handle.writeExport(exported.notebookId, 'Exported', pdfOf(3)),
        );
        expect(error).toBeInstanceOf(RetryableError);
        expect(error).toMatchObject({ reason: 'exportChecksum' });
        expect(mismatches()).toBe(3);
        expect(stored()?.contentWrites).toBe(5);
        expect(stored()?.content).not.toEqual(pdfBytes(3));
        expect(exportsOf(sim, exported.notebookId)).toHaveLength(1);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});
