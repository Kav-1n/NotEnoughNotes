import { describe, expect, it } from 'vitest';
import { pageDocId, pageOf } from '@/model';
import { createDocStore, type DocBroadcast, type DocStore } from '@/storage';
import { UNLOAD_STASH_PREFIX, type UnloadStashStorage } from '@/storage/docStore';
import type { FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, SimServices, Simulator } from '@/sync/testing/simulator';
import { createManualFrames, installUnhandledRejectionGuard } from '@/test/data';
import {
  addStroke,
  createNotebook,
  createSimHarness,
  readStrokes,
  strokeBytes,
} from '@/test/sync/devices';
import { createTabHarness } from '@/test/sync/tabs';
import { DEVICE_FILE_INTERVAL_MS, POLL_IDLE_MS, SYNC_LOCK_NAME } from '../config';
import { BlobUnavailableError, type SyncStatus } from './types';

/**
 * B11-fix ruling 16: the engine runs nothing that reads or writes Drive state until the doc
 * store's boot recovery of the unload stash (`DocStore.recovered()`) settles `true`, and nothing
 * at all in a session where it settles `false`. Real engines run over FakeDrive in the
 * multi-device simulator; the device factory swaps `recovered()` before the engine is built, and
 * for a real stash adds a second doc store over the same IndexedDB that recovers it at boot. A
 * second tab on one device (`src/test/sync/tabs.ts`) covers the follower's status mirror.
 */

installUnhandledRejectionGuard();

const SECOND = 1_000;
const TEST_TIMEOUT = 180_000;
/** Past every push delay, poll interval, follower fallback and the device-file interval. */
const PAST_EVERY_INTERVAL_MS = DEVICE_FILE_INTERVAL_MS + 2 * POLL_IDLE_MS;

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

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

function requestsBy(log: readonly Traffic[], index: number): string[] {
  return log
    .filter((entry) => entry.index === index)
    .map((entry) => `${entry.method} ${entry.url.pathname}`);
}

/** Pulls (`changes.list`) of device `index`: every cycle pulls exactly once. */
function pullsBy(log: readonly Traffic[], index: number): number {
  return log.filter(
    (entry) =>
      entry.index === index && entry.method === 'GET' && entry.url.pathname === '/drive/v3/changes',
  ).length;
}

/** Log files of `docId` on Drive. */
function logsOf(sim: Simulator, docId: string): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter((file) => file.appProperties.k === 'log' && file.appProperties.doc === docId);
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

/** The device's services with `recovered()` answering `recovered`. */
function withRecovery(services: SimServices, recovered: Promise<boolean>): SimServices {
  return { ...services, docStore: { ...services.docStore, recovered: () => recovered } };
}

/** A `localStorage` stand-in for the unload stash. */
function createStashStorage(): UnloadStashStorage & { keys(): string[] } {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
    keys: () => [...items.keys()],
  };
}

const SILENT_BROADCAST: DocBroadcast = {
  post: () => undefined,
  subscribe: () => () => undefined,
  close: () => undefined,
};

/**
 * A second doc store (another page load) over the device's IndexedDB with the unload stash on.
 * Its frames never run, so its local edits stay uncommitted until `stashUncommitted()` copies them
 * to `storage`; at boot it recovers every stash key it finds there (ADR-0003 §11 invariant 11).
 */
function openStashTab(
  services: SimServices,
  storage: UnloadStashStorage,
  pageId: string,
): DocStore {
  return createDocStore({
    store: services.store,
    scheduler: services.scheduler,
    hlc: services.hlc,
    clock: services.model.clock,
    broadcast: SILENT_BROADCAST,
    origins: services.model.origins,
    frames: createManualFrames(),
    unloadStash: { storage, pageId },
  });
}

describe('sync engine: the unload-stash recovery gate (B11-fix ruling 16)', () => {
  it(
    'sends no Drive request before recovered() settles true, then syncs the edits made meanwhile',
    async () => {
      const recovered = deferred<boolean>();
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 2161,
        prefix: 'b11-rec-a',
        wrapServices: (services, input) =>
          input.generation === 0 ? withRecovery(services, recovered.promise) : services,
      });
      try {
        const a = sim.device(0);
        const { notebookId, pageId } = await createNotebook(a);
        await addStroke(a, pageId, 'before-recovery');
        const handle = a.engine().handle;
        let syncNowDone = false;
        const syncNow = handle.engine.syncNow().then(() => {
          syncNowDone = true;
        });
        let blobOutcome: unknown = 'pending';
        const blob = handle.engine.requestBlob('0'.repeat(64), 'visible').then(
          () => {
            blobOutcome = 'resolved';
          },
          (error: unknown) => {
            blobOutcome = error;
          },
        );
        let exportOutcome: unknown = 'pending';
        const exported = handle.writeExport(notebookId, 'Notebook', new Blob(['%PDF-1.7'])).then(
          () => {
            exportOutcome = 'resolved';
          },
          (error: unknown) => {
            exportOutcome = error;
          },
        );
        expect(await sim.drain(handle.pushOnHide(), 'pushOnHide')).toBe('nothing');
        await sim.advance(PAST_EVERY_INTERVAL_MS);

        expect(sim.drive.requests).toEqual([]);
        expect(syncNowDone).toBe(false);
        expect(blobOutcome).toBe('pending');
        expect(exportOutcome).toBe('pending');
        expect(a.engine().isLeader()).toBe(false);
        expect(a.status()).toMatchObject({ state: 'syncing', leader: false, problem: null });

        recovered.resolve(true);
        await sim.drain(recovered.promise, 'recovered');
        await sim.drain(syncNow, 'syncNow');
        await sim.drain(blob, 'requestBlob');
        expect(blobOutcome).toBeInstanceOf(BlobUnavailableError);
        await sim.drain(exported, 'writeExport');
        expect(exportOutcome).toBe('resolved');
        await sim.settle();

        expect(sim.drive.requests.length).toBeGreaterThan(0);
        expect(logsOf(sim, pageDocId(pageId)).length).toBeGreaterThan(0);
        expect(
          sim.drive
            .files(sim.account.sub)
            .filter(
              (file) => file.appProperties.k === 'export' && file.appProperties.nb === notebookId,
            ),
        ).toHaveLength(1);
        expect(await statusOf(sim, a)).toMatchObject({
          state: 'synced',
          leader: true,
          pendingChanges: 0,
          problem: null,
        });
        expect(a.diagnostics.map((entry) => entry.code)).not.toContain('sync.recoveryFailed');
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'sends no Drive request in a session whose recovery settles false; the next start syncs',
    async () => {
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 2162,
        prefix: 'b11-rec-b',
        wrapServices: (services, input) =>
          input.generation === 0 ? withRecovery(services, Promise.resolve(false)) : services,
      });
      try {
        const a = sim.device(0);
        const { notebookId, pageId } = await createNotebook(a);
        await addStroke(a, pageId, 'kept-locally');
        await sim.advance(PAST_EVERY_INTERVAL_MS);
        const handle = a.engine().handle;
        expect(await sim.drain(handle.pushOnHide(), 'pushOnHide')).toBe('nothing');
        await sim.sync(0);
        await sim.drain(handle.resolve('retryNow'), 'retryNow');
        const blobError = await rejection(
          sim,
          handle.engine.requestBlob('1'.repeat(64), 'visible'),
        );
        expect(blobError).toBeInstanceOf(BlobUnavailableError);
        expect(
          await rejection(sim, handle.writeExport(notebookId, 'Notebook', new Blob(['%PDF-1.7']))),
        ).toBeInstanceOf(Error);
        await sim.advance(PAST_EVERY_INTERVAL_MS);

        expect(sim.drive.requests).toEqual([]);
        expect(a.engine().isLeader()).toBe(false);
        expect(await statusOf(sim, a)).toMatchObject({
          state: 'error',
          leader: false,
          problem: { code: 'sync.failing' },
        });
        expect(a.diagnostics.map((entry) => entry.code)).toContain('sync.recoveryFailed');

        // A reload runs the recovery again (its keys stay); this one succeeds and the edits upload.
        await a.restart();
        await sim.settle();
        expect(logsOf(sim, pageDocId(pageId)).length).toBeGreaterThan(0);
        expect(await statusOf(sim, a)).toMatchObject({
          state: 'synced',
          pendingChanges: 0,
          problem: null,
        });
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'uploads the ops a stash recovery commits at start in the first cycle',
    async () => {
      const storage = createStashStorage();
      const hold = deferred<undefined>();
      const log: Traffic[] = [];
      // Set by the factory when device 0 boots again (generation 1).
      const boot: { tab: DocStore | null; recovered: Promise<boolean> | null } = {
        tab: null,
        recovered: null,
      };
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 2163,
        prefix: 'b11-rec-c',
        autoStart: false,
        beforeFetch: recorder(log),
        wrapServices: (services, input) => {
          if (input.index !== 0 || input.generation !== 1) {
            return services;
          }
          // The reloaded page: its doc store recovers the stash at boot, as the app's does.
          const tab = openStashTab(services, storage, 'reload');
          const settled = hold.promise.then(() => tab.recovered());
          boot.tab = tab;
          boot.recovered = settled;
          return {
            ...services,
            docStore: {
              ...services.docStore,
              recovered: () => settled,
              subscribeCommitted: (callback) => {
                const offMain = services.docStore.subscribeCommitted(callback);
                const offTab = tab.subscribeCommitted(callback);
                return () => {
                  offMain();
                  offTab();
                };
              },
            },
            dispose: async () => {
              tab.destroy();
              await services.dispose();
            },
          };
        },
      });
      try {
        const a = sim.device(0);
        const b = sim.device(1);
        // Device 1 joins once device 0 has made the root. Two engines that start together can each
        // make one, and the restart below would then switch roots and re-seed instead of pulling.
        b.online.setOnline(false);
        sim.start();
        await sim.sync(0);
        b.online.setOnline(true);
        await sim.settle();
        const { pageId } = await createNotebook(a);
        await sim.converge();

        // A page load that stashes a stroke on unload before its ops transaction commits.
        const unloading = openStashTab(a.services(), storage, 'unloaded');
        const doc = await sim.drain(unloading.open(pageDocId(pageId)), 'open');
        pageOf(doc, a.services().model).setStroke('stashed', strokeBytes('stashed'));
        unloading.stashUncommitted();
        expect(storage.keys()).toEqual([`${UNLOAD_STASH_PREFIX}unloaded`]);
        expect((await readStrokes(a, pageId)).has('stashed')).toBe(false);
        const logsBefore = logsOf(sim, pageDocId(pageId)).length;

        const mark = log.length;
        await a.restart();
        const { tab, recovered: engineRecovered } = boot;
        if (tab === null || engineRecovered === null) {
          throw new Error('the restart did not open the recovery doc store');
        }
        // The stash is committed and its key removed while the engine still waits.
        expect(await sim.drain(tab.recovered(), 'tab recovered')).toBe(true);
        expect(storage.keys()).toEqual([]);
        await sim.advance(PAST_EVERY_INTERVAL_MS);
        expect(requestsBy(log.slice(mark), 0)).toEqual([]);
        expect(a.engine().isLeader()).toBe(false);

        const released = log.length;
        hold.resolve(undefined);
        expect(await sim.drain(engineRecovered, 'engine recovered')).toBe(true);
        await sim.settle();

        // One cycle ran (one pull) and it uploaded the recovered stroke.
        const traffic = requestsBy(log.slice(released), 0).join(', ');
        expect(pullsBy(log.slice(released), 0), traffic).toBe(1);
        expect(logsOf(sim, pageDocId(pageId)).length, traffic).toBe(logsBefore + 1);
        expect(a.diagnostics.map((entry) => entry.code)).not.toContain('sync.rootSwitch');
        expect(a.status()).toMatchObject({ leader: true, pendingChanges: 0, problem: null });
        await sim.sync(1);
        expect((await readStrokes(b, pageId)).get('stashed')).toEqual(strokeBytes('stashed'));
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    "never mirrors the leader's synced status in a tab whose recovery is pending or failed",
    async () => {
      const harness = await createSimHarness({ devices: 1, seed: 2164, prefix: 'b11-rec-d' });
      const tabs = createTabHarness(harness, 2164);
      const device = harness.sim.device(0);
      try {
        await tabs.settle();
        const { pageId } = await createNotebook(device);
        await addStroke(device, pageId, 'leader-edit');
        await tabs.drain(device.engine().handle.engine.syncNow());
        await tabs.settle();

        const hold = deferred<boolean>();
        const tabRequests: string[] = [];
        const tab = await tabs.open(device, {
          name: 'tab-b',
          wrapDocStore: (docStore) => ({ ...docStore, recovered: () => hold.promise }),
          wrapFetch: (fetch) => (request) => {
            tabRequests.push(`${request.method} ${new URL(request.url).pathname}`);
            return fetch(request);
          },
        });
        const tabStatus = (): SyncStatus => tab.engine.handle.engine.status();
        await tabs.advance(2 * SECOND);
        // Its own counts are fresh (the leader just pulled), yet a pending recovery reads as syncing.
        expect(tabStatus()).toMatchObject({ state: 'syncing', leader: false, problem: null });
        await tabs.advance(PAST_EVERY_INTERVAL_MS);
        expect(device.status()).toMatchObject({ state: 'synced', leader: true });
        expect(tabStatus()).toMatchObject({ state: 'syncing', leader: false, problem: null });

        hold.resolve(false);
        await tabs.advance(PAST_EVERY_INTERVAL_MS);
        expect(device.status()).toMatchObject({ state: 'synced', leader: true });
        expect(tabStatus()).toMatchObject({
          state: 'error',
          leader: false,
          problem: { code: 'sync.failing' },
        });
        // The failed tab never queued for nen-sync and never sent a request of its own.
        expect(device.locks.queued(SYNC_LOCK_NAME)).toBe(0);
        expect(tabRequests).toEqual([]);
      } finally {
        await tabs.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});
