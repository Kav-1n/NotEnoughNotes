import { describe, expect, it } from 'vitest';
import { pageDocId } from '@/model';
import type { FakeFileView } from '@/sync/testing/fakeDrive';
import { createStatusChannelHub } from '@/sync/testing/fakes';
import type { Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import { addStroke, createNotebook, createSimHarness, yieldTurn } from '@/test/sync/devices';
import { createTabHarness } from '@/test/sync/tabs';
import {
  HIDDEN_PUSH_TIMEOUT_MS,
  POLL_IDLE_MS,
  REQUEST_MAX_ATTEMPTS,
  SYNC_LOCK_NAME,
} from '../config';
import { decodeDeviceFile } from '../format/deviceFile';
import type { SyncState } from './types';

/**
 * The engine factory end to end (B11 Tests: lifecycle and states, leadership, `pushOnHide`
 * ordering, follower mirroring over `nen-sync-status`, the device file and privacy). Real engines
 * run over FakeDrive in the multi-device simulator; a second engine on the same device stands in
 * for a second browser tab (`src/test/sync/tabs.ts`).
 */

installUnhandledRejectionGuard();

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const TEST_TIMEOUT = 180_000;
const STATES: readonly SyncState[] = ['off', 'syncing', 'synced', 'offline', 'reconnect', 'error'];
const WRITE_FAULT_ROUTES = [
  'createMultipart',
  'createResumable',
  'uploadChunk',
  'updateMedia',
  'create',
] as const;

function fileIds(sim: Simulator): Set<string> {
  return new Set(sim.drive.files(sim.account.sub).map((file) => file.id));
}

/** Log files of `docId` created since `known` was taken. */
function newLogs(sim: Simulator, known: ReadonlySet<string>, docId: string): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter(
      (file) =>
        !known.has(file.id) && file.appProperties.k === 'log' && file.appProperties.doc === docId,
    );
}

function postedStates(posted: readonly unknown[]): string[] {
  return posted.flatMap((message) =>
    typeof message === 'object' &&
    message !== null &&
    'type' in message &&
    message.type === 'status' &&
    'state' in message &&
    typeof message.state === 'string'
      ? [message.state]
      : [],
  );
}

function deviceFiles(sim: Simulator): FakeFileView[] {
  return sim.drive.files(sim.account.sub).filter((file) => file.appProperties.k === 'dev');
}

describe('engine lifecycle', () => {
  it(
    'moves through off, synced, offline, reconnect and back as start, network, auth and stop change',
    async () => {
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 2101,
        prefix: 'b11-fa-life',
        autoStart: false,
      });
      const device = sim.device(0);
      const engine = device.engine().handle.engine;
      const seen: SyncState[] = [];
      const unsubscribe = engine.subscribe(() => {
        seen.push(engine.status().state);
      });
      try {
        const initial = engine.status();
        expect(initial).toMatchObject({ state: 'off', account: null, leader: false });
        expect(engine.status()).toBe(initial);

        sim.start();
        await sim.settle();
        const started = engine.status();
        expect(started).toMatchObject({
          state: 'synced',
          account: { email: sim.account.email },
          leader: true,
          problem: null,
        });
        expect(typeof started.lastSyncAt).toBe('number');
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBe('tab-0');
        expect(postedStates(device.channels.posted)).toContain('synced');

        const { pageId } = await createNotebook(device);
        await sim.sync(0);

        // The browser reports offline: no cycle runs and edits wait locally.
        device.online.setOnline(false);
        expect(engine.status().state).toBe('offline');
        await addStroke(device, pageId, 'life-1');
        await sim.advance(2 * SECOND);
        const waiting = engine.status();
        expect(waiting.state).toBe('offline');
        expect(waiting.pendingChanges).toBeGreaterThan(0);
        device.online.setOnline(true);
        await sim.settle();
        expect(engine.status()).toMatchObject({ state: 'synced', pendingChanges: 0 });

        // Network failures while the browser claims to be online also mean offline (deviation).
        sim.drive.injectFault({ fault: 'networkBefore', times: Number.POSITIVE_INFINITY });
        await sim.sync(0);
        expect(device.online.online()).toBe(true);
        expect(engine.status().state).toBe('offline');
        sim.drive.clearFaults();
        await sim.advance(10 * MINUTE);
        expect(engine.status().state).toBe('synced');

        // A 401 that silent renewal cannot fix: reconnect, leadership released, account kept.
        device.auth.setRenewResult('unavailable');
        sim.drive.expireTokens();
        await sim.sync(0);
        await sim.settle();
        expect(engine.status()).toMatchObject({
          state: 'reconnect',
          leader: false,
          account: { email: sim.account.email },
        });
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBeNull();
        device.auth.setRenewResult('renewed');
        device.auth.refreshToken();
        device.auth.setStatus('verified');
        await sim.settle();
        expect(engine.status()).toMatchObject({ state: 'synced', leader: true });

        await sim.drain(engine.signOut());
        await sim.settle();
        expect(engine.status()).toMatchObject({ state: 'off', account: null, leader: false });
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBeNull();
        expect(device.auth.calls.signOut).toBe(1);
        await sim.drain(engine.signIn());
        await sim.settle();
        expect(engine.status()).toMatchObject({ state: 'synced', leader: true });

        await sim.drain(engine.stop());
        expect(engine.status()).toMatchObject({ state: 'off', account: null, leader: false });
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBeNull();

        await yieldTurn();
        expect(seen.filter((state) => !STATES.includes(state))).toEqual([]);
        for (const state of ['off', 'synced', 'offline', 'reconnect'] as const) {
          expect(seen).toContain(state);
        }
      } finally {
        unsubscribe();
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});

describe('leadership', () => {
  it(
    'hands nen-sync to a visible tab 4 s after the leader hides, and never to a hidden tab',
    async () => {
      const harness = await createSimHarness({ devices: 1, seed: 2102, prefix: 'b11-fa-lead' });
      const tabs = createTabHarness(harness, 2102);
      const { sim, clock } = harness;
      const device = sim.device(0);
      try {
        await tabs.settle();
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBe('tab-0');
        const second = await tabs.open(device, { name: 'tab-b' });
        await tabs.settle();
        expect(second.engine.isLeader()).toBe(false);
        expect(device.locks.queued(SYNC_LOCK_NAME)).toBe(1);

        await tabs.drain(device.engine().handle.engine.syncNow());
        await tabs.settle();
        const leading = device.status();
        expect(second.engine.handle.engine.status()).toMatchObject({
          state: leading.state,
          lastSyncAt: leading.lastSyncAt,
          leader: false,
        });

        // A hidden leader keeps the lock for HIDDEN_PUSH_TIMEOUT_MS, then hands it over.
        const hiddenAt = clock.now();
        device.visibility.setVisible(false);
        await tabs.advance(2 * SECOND);
        expect(clock.now() - hiddenAt).toBeLessThan(HIDDEN_PUSH_TIMEOUT_MS);
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBe('tab-0');
        await tabs.advance(3 * SECOND);
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBe('tab-b');
        expect(second.engine.isLeader()).toBe(true);
        expect(device.engine().isLeader()).toBe(false);

        // The first tab comes back: it queues and mirrors the new leader.
        device.visibility.setVisible(true);
        await tabs.settle();
        expect(device.locks.queued(SYNC_LOCK_NAME)).toBe(1);
        await tabs.drain(second.engine.handle.engine.syncNow());
        await tabs.settle();
        expect(device.status()).toMatchObject({
          leader: false,
          lastSyncAt: second.engine.handle.engine.status().lastSyncAt,
        });

        // A hidden tab never asks for the lock.
        const hidden = await tabs.open(device, { name: 'tab-c', visible: false });
        await tabs.settle();
        expect(device.locks.queued(SYNC_LOCK_NAME)).toBe(1);

        second.visibility.setVisible(false);
        await tabs.advance(HIDDEN_PUSH_TIMEOUT_MS + SECOND);
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBe('tab-0');
        expect(device.locks.queued(SYNC_LOCK_NAME)).toBe(0);
        expect(hidden.engine.isLeader()).toBe(false);
        expect(second.engine.isLeader()).toBe(false);
      } finally {
        await tabs.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'pushOnHide flushes first, then pushes within 4 s or reports notLeader, nothing or timedOut',
    async () => {
      const harness = await createSimHarness({ devices: 1, seed: 2103, prefix: 'b11-fa-hide' });
      const tabs = createTabHarness(harness, 2103, { turnsPerRound: 200 });
      const { sim, clock } = harness;
      const device = sim.device(0);
      const log: string[] = [];
      try {
        const { pageId } = await createNotebook(device);
        const docId = pageDocId(pageId);
        await addStroke(device, pageId, 'hide-1');
        await tabs.drain(device.engine().handle.engine.syncNow());
        await tabs.settle();
        const tab = await tabs.open(device, {
          name: 'tab-b',
          visible: false,
          wrapDocStore: (docStore) => ({
            ...docStore,
            flush: () => {
              log.push('flush');
              return docStore.flush();
            },
          }),
          wrapFetch: (fetch) => (request) => {
            log.push('fetch');
            return fetch(request);
          },
        });
        await tabs.settle();
        expect(tab.engine.isLeader()).toBe(false);
        expect(device.locks.queued(SYNC_LOCK_NAME)).toBe(0);

        // The lock is held by the visible leader: flush, then `ifAvailable` says no.
        log.length = 0;
        expect(await tabs.drain(tab.engine.handle.pushOnHide())).toBe('notLeader');
        expect(log).toEqual(['flush']);

        device.visibility.setVisible(false);
        await tabs.advance(HIDDEN_PUSH_TIMEOUT_MS + SECOND);
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBeNull();

        // B11-fix ruling 3: a tab that has not pulled yet pushes nothing, even with the lock free.
        await addStroke(device, pageId, 'hide-2');
        let known = fileIds(sim);
        log.length = 0;
        expect(await tabs.drain(tab.engine.handle.pushOnHide(), { moveClock: false })).toBe(
          'nothing',
        );
        expect(log).toEqual(['flush']);
        expect(newLogs(sim, known, docId)).toHaveLength(0);
        await tabs.settle();
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBeNull();

        // Once it has led, its first cycle pulls and then pushes; hidden, it gives the lock up.
        tab.visibility.setVisible(true);
        await tabs.settle();
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBe('tab-b');
        expect(newLogs(sim, known, docId)).toHaveLength(1);
        tab.visibility.setVisible(false);
        await tabs.advance(HIDDEN_PUSH_TIMEOUT_MS + SECOND);
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBeNull();

        // Lock free: flush, then one push, well inside the bound, and the lock is released.
        await addStroke(device, pageId, 'hide-2b');
        known = fileIds(sim);
        log.length = 0;
        const pushedAt = clock.now();
        expect(await tabs.drain(tab.engine.handle.pushOnHide(), { moveClock: false })).toBe(
          'pushed',
        );
        expect(clock.now() - pushedAt).toBeLessThan(HIDDEN_PUSH_TIMEOUT_MS);
        expect(log[0]).toBe('flush');
        expect(log.indexOf('fetch')).toBeGreaterThan(0);
        expect(newLogs(sim, known, docId)).toHaveLength(1);
        await tabs.settle();
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBeNull();

        // Nothing pending; concurrent calls share one run.
        const again = tab.engine.handle.pushOnHide();
        expect(tab.engine.handle.pushOnHide()).toBe(again);
        expect(await tabs.drain(again, { moveClock: false })).toBe('nothing');

        // Writes hang: the bound ends the attempt.
        await addStroke(device, pageId, 'hide-3');
        sim.drive.injectFault({
          fault: 'timeoutBefore',
          route: WRITE_FAULT_ROUTES,
          times: Number.POSITIVE_INFINITY,
        });
        const timedAt = clock.now();
        expect(await tabs.drain(tab.engine.handle.pushOnHide())).toBe('timedOut');
        const waited = clock.now() - timedAt;
        expect(waited).toBeGreaterThanOrEqual(HIDDEN_PUSH_TIMEOUT_MS);
        expect(waited).toBeLessThan(HIDDEN_PUSH_TIMEOUT_MS + 3 * SECOND);
        sim.drive.clearFaults();
        await tabs.settle();

        // The leader's own pushOnHide preempts its cycle and releases the lock when hidden.
        device.visibility.setVisible(true);
        await tabs.settle();
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBe('tab-0');
        await addStroke(device, pageId, 'hide-4');
        device.visibility.setVisible(false);
        const knownBefore = fileIds(sim);
        expect(await tabs.drain(device.engine().handle.pushOnHide(), { moveClock: false })).toBe(
          'pushed',
        );
        expect(newLogs(sim, knownBefore, docId)).toHaveLength(1);
        await tabs.settle();
        expect(device.locks.holder(SYNC_LOCK_NAME)).toBeNull();

        // Every tab hidden: no Drive traffic at all.
        sim.drive.clearRequests();
        await tabs.advance(3 * MINUTE);
        expect(sim.drive.requests).toHaveLength(0);

        device.visibility.setVisible(true);
        await tabs.settle();
        await tabs.drain(device.engine().handle.engine.syncNow());
        await tabs.advance(2 * SECOND);
        expect(device.status()).toMatchObject({ pendingChanges: 0, leader: true });
      } finally {
        await tabs.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});

describe('followers', () => {
  it(
    'mirrors the leader over nen-sync-status, forwards actions and falls back to local status',
    async () => {
      const harness = await createSimHarness({ devices: 1, seed: 2104, prefix: 'b11-fa-follow' });
      const tabs = createTabHarness(harness, 2104);
      const { sim, clock } = harness;
      const device = sim.device(0);
      try {
        await tabs.settle();
        const follower = await tabs.open(device, { name: 'tab-b' });
        const view = follower.engine.handle.engine;
        await tabs.drain(device.engine().handle.engine.syncNow());
        await tabs.settle();
        expect(view.status()).toMatchObject({
          state: 'synced',
          lastSyncAt: device.status().lastSyncAt,
          leader: false,
          account: { email: sim.account.email },
        });

        // Sync now and problem actions in a follower are forwarded to the leader.
        sim.drive.clearRequests();
        await tabs.drain(view.syncNow());
        await tabs.settle();
        expect(device.channels.posted).toContainEqual({ type: 'syncNow', v: 1, action: 'sync' });
        expect(sim.drive.requests.some((entry) => entry.route === 'changes')).toBe(true);
        await tabs.drain(follower.engine.handle.resolve('retryNow'));
        await tabs.settle();
        expect(device.channels.posted).toContainEqual({
          type: 'syncNow',
          v: 1,
          action: 'retryNow',
        });

        // A malformed message changes nothing; a valid one is mirrored with the table's actions.
        const rogue = device.channels.channel();
        rogue.postMessage({ type: 'status', v: 2, state: 'error' });
        await yieldTurn();
        expect(view.status().state).toBe('synced');
        rogue.postMessage({
          type: 'status',
          v: 1,
          state: 'error',
          lastSyncAt: 123,
          pendingChanges: 7,
          pendingFiles: 1,
          activity: { kind: 'idle', done: 0, total: 0 },
          problem: { code: 'sync.driveFull', actions: ['bogus'], since: 5 },
          problems: [],
          at: clock.now(),
        });
        await yieldTurn();
        const mirrored = view.status();
        expect(mirrored).toMatchObject({
          state: 'error',
          lastSyncAt: 123,
          pendingChanges: 7,
          pendingFiles: 1,
          leader: false,
        });
        expect(mirrored.problem).toEqual({
          code: 'sync.driveFull',
          actions: ['retryNow'],
          since: 5,
        });
        // The leader never takes a status message as its own.
        expect(device.status()).toMatchObject({ state: 'synced', leader: true, problem: null });

        // A tab that hears no leader computes its status locally, and falls back to it once the
        // last message is older than two idle polls.
        const hub = createStatusChannelHub();
        const lone = await tabs.open(device, { name: 'tab-lone', channels: hub });
        const loneView = lone.engine.handle.engine;
        await tabs.settle();
        expect(loneView.status()).toMatchObject({ state: 'synced', leader: false });
        hub.channel().postMessage({
          type: 'status',
          v: 1,
          state: 'offline',
          lastSyncAt: 1,
          pendingChanges: 0,
          pendingFiles: 0,
          activity: { kind: 'idle', done: 0, total: 0 },
          problem: null,
          problems: [],
          at: clock.now(),
        });
        await yieldTurn();
        expect(loneView.status()).toMatchObject({ state: 'offline', lastSyncAt: 1 });
        await tabs.advance(2 * POLL_IDLE_MS + 5 * SECOND);
        const fallback = loneView.status();
        expect(fallback.state).toBe('synced');
        expect(fallback.lastSyncAt).not.toBe(1);
        expect(fallback.lastSyncAt).not.toBeNull();
      } finally {
        await tabs.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});

describe('device file', () => {
  it(
    'is written once, rewritten in place hourly and when another app version leads',
    async () => {
      const harness = await createSimHarness({ devices: 1, seed: 2105, prefix: 'b11-fa-dev' });
      const tabs = createTabHarness(harness, 2105);
      const { sim } = harness;
      const device = sim.device(0);
      try {
        await tabs.settle();
        const [file] = deviceFiles(sim);
        expect(deviceFiles(sim)).toHaveLength(1);
        expect(file?.contentWrites).toBe(1);
        expect(file?.mimeType).toBe('application/json');
        const body = file === undefined ? null : decodeDeviceFile(file.content);
        expect(body).toMatchObject({
          deviceId: device.services().deviceId,
          platform: 'simulator',
          appVersion: '0.0.0-sim',
        });

        await tabs.advance(30 * MINUTE);
        expect(deviceFiles(sim).map((entry) => entry.contentWrites)).toEqual([1]);
        await tabs.advance(31 * MINUTE);
        expect(deviceFiles(sim).map((entry) => entry.contentWrites)).toEqual([2]);

        const updated = await tabs.open(device, { name: 'tab-b', appVersion: '0.0.1' });
        device.visibility.setVisible(false);
        await tabs.advance(HIDDEN_PUSH_TIMEOUT_MS + SECOND);
        expect(updated.engine.isLeader()).toBe(true);
        await tabs.drain(updated.engine.handle.engine.syncNow());
        const rewritten = deviceFiles(sim);
        expect(rewritten.map((entry) => entry.id)).toEqual([file?.id]);
        expect(rewritten[0]?.contentWrites).toBe(3);
        const next = rewritten[0] === undefined ? null : decodeDeviceFile(rewritten[0].content);
        expect(next).toMatchObject({ appVersion: '0.0.1', createdAt: body?.createdAt });
      } finally {
        await tabs.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'takes a fresh id when a deleted device file held its reserved id (B11-fix ruling 14)',
    async () => {
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 2119,
        prefix: 'b11-fa-dev-burned',
        autoStart: false,
      });
      const device = sim.device(0);
      try {
        // The create reaches Drive but its answer is lost, and the rewrite after the retry's `409`
        // keeps failing: the cycle fails with the id still reserved (`at: 0`).
        sim.drive.injectFault({
          route: 'createMultipart',
          fault: 'networkAfter',
          match: (info) => info.appProperties?.k === 'dev',
        });
        sim.drive.injectFault({
          route: 'updateMedia',
          fault: 'error500',
          times: REQUEST_MAX_ATTEMPTS,
        });
        sim.start();
        await sim.settle();
        sim.drive.clearFaults();
        const reserved = device.engine().ctx.folders.device;
        expect(reserved).toMatchObject({ at: 0 });
        const burned = reserved?.fileId ?? '';
        expect(deviceFiles(sim).map((file) => file.id)).toEqual([burned]);
        expect(
          sim.drive.requests
            .filter((entry) => entry.fileId === burned)
            .map((entry) => [entry.route, entry.status]),
        ).toEqual([
          ['createMultipart', 'network'],
          ['createMultipart', 409],
          ...Array.from({ length: REQUEST_MAX_ATTEMPTS }, () => ['updateMedia', 500]),
        ]);

        // The file goes away before the retry; Drive never takes its id again.
        sim.drive.adminDelete(sim.account.sub, burned);
        sim.drive.clearRequests();
        await sim.advance(MINUTE);
        const [file] = deviceFiles(sim);
        expect(deviceFiles(sim)).toHaveLength(1);
        expect(file?.id).not.toBe(burned);
        expect(device.engine().ctx.folders.device).toMatchObject({ fileId: file?.id });
        expect(device.engine().ctx.folders.device?.at).toBeGreaterThan(0);
        expect(
          sim.drive.requests
            .filter((entry) => entry.fileId === burned)
            .map((entry) => [entry.route, entry.status]),
        ).toEqual([
          ['createMultipart', 409],
          ['updateMedia', 404],
        ]);
        expect(device.status()).toMatchObject({ state: 'synced', problem: null });
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});

describe('privacy', () => {
  it(
    'keeps tokens, headers, the email and titles out of diagnostics, errors and the channel',
    async () => {
      const account = { sub: 'private-sub', email: 'private.person@example.com' };
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 2106,
        prefix: 'b11-fa-priv',
        account,
      });
      const device = sim.device(0);
      const handle = device.engine().handle;
      const pdf = new Blob([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55])], {
        type: 'application/pdf',
      });
      const errors: string[] = [];
      const capture = async (promise: Promise<unknown>): Promise<void> => {
        try {
          await sim.drain(promise);
        } catch (error) {
          errors.push(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
        }
      };
      try {
        const { notebookId, pageId } = await createNotebook(device, 'Secret title 42');
        await addStroke(device, pageId, 'priv-1');
        await sim.sync(0);
        await sim.drain(handle.writeExport(notebookId, 'Secret title 42', pdf));

        // A 401 that cannot be renewed, then recovery.
        device.auth.setRenewResult('unavailable');
        sim.drive.expireTokens();
        await sim.sync(0);
        device.auth.setRenewResult('renewed');
        device.auth.refreshToken();
        device.auth.setStatus('verified');
        await sim.settle();

        // Server errors and network failures.
        sim.drive.injectFault({ fault: 'error500', times: 12 });
        await addStroke(device, pageId, 'priv-2');
        await sim.sync(0);
        sim.drive.injectFault({ fault: 'networkBefore', times: 2 });
        await sim.sync(0);
        sim.drive.clearFaults();
        await sim.advance(10 * MINUTE);

        // Drive full during a push and during an export.
        sim.drive.setQuota(account.sub, 0);
        await addStroke(device, pageId, 'priv-3');
        await sim.sync(0);
        await capture(handle.writeExport(notebookId, 'Secret export 42', pdf));
        sim.drive.setQuota(account.sub, null);
        await sim.drain(handle.resolve('retryNow'));

        // A blob nobody uploaded, then calls after stop.
        await capture(handle.engine.requestBlob('0'.repeat(64), 'visible'));
        await sim.drain(handle.engine.stop());
        await capture(handle.writeExport(notebookId, 'Secret export 42', pdf));
        await capture(handle.engine.requestBlob('1'.repeat(64), 'visible'));

        expect(errors).toHaveLength(4);
        expect(device.diagnostics.map((entry) => entry.code)).toContain('sync.cycleFailed');
        const surfaces = {
          channel: JSON.stringify(device.channels.posted),
          diagnostics: JSON.stringify(device.diagnostics),
          errors: JSON.stringify(errors),
          events: JSON.stringify(device.events),
        };
        const secrets = [
          'tok_',
          'Bearer',
          'uthorization',
          account.email,
          'Secret title 42',
          'Secret export 42',
        ];
        for (const [name, text] of Object.entries(surfaces)) {
          for (const secret of secrets) {
            expect(text.includes(secret), `${name} contains ${secret}`).toBe(false);
          }
        }
        expect(JSON.stringify(device.status())).not.toContain('tok_');
        for (const { detail } of device.diagnostics) {
          const values = Object.values((detail ?? {}) as Readonly<Record<string, unknown>>);
          expect(
            values.filter((value) => !['string', 'number', 'boolean'].includes(typeof value)),
          ).toEqual([]);
        }
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});
