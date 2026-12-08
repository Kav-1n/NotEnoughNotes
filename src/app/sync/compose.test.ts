import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notebookProblemSource } from '@/app/library/problems';
import { createFakeBridge, type FakeBridge } from '@/platform/testing';
import type { LocalStore } from '@/storage';
import type { AuthAccount } from '@/sync';
import { createFakeDrive, type FakeDrive } from '@/sync/testing/fakeDrive';
import { createFakeLockManager, createStatusChannelHub } from '@/sync/testing/fakes';
import { createIsolatedIdb, installUnhandledRejectionGuard } from '@/test/data';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import {
  createTestSyncPlatform,
  drainPromise,
  drainUntil,
  seedTestSignIn,
  TEST_SYNC_ORIGIN,
  type DrainOptions,
  type TestSyncPlatform,
} from '@/test/syncHandle';
import { AUTH_READY_WAIT_MS, composeSync, type ComposeSyncOptions } from './compose';
import type { SyncDiagnosticEntry } from './diagnostics';
import type { SyncComposition } from './lazy';
import { syncViewStore } from './store';

installUnhandledRejectionGuard();

const CLIENT_ID = 'b11w-compose-test.apps.googleusercontent.com';
const ACCOUNT: AuthAccount = { sub: 'sub-compose', email: 'compose@example.com' };
const SHA_LOCAL = 'a'.repeat(64);
const SHA_UNKNOWN = 'b'.repeat(64);

interface Harness {
  readonly handle: TestServicesHandle;
  readonly bridge: FakeBridge;
  readonly drive: FakeDrive;
  readonly platform: TestSyncPlatform;
  readonly drainOptions: DrainOptions;
}

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

async function setup(options: { readonly locks?: boolean } = {}): Promise<Harness> {
  const bridge = createFakeBridge();
  const idb = createIsolatedIdb('b11w-compose');
  const handle = await createTestServices({ indexedDB: idb.indexedDB, dbName: idb.name, bridge });
  cleanups.push(() => handle.dispose());
  const drive = createFakeDrive({ clock: handle.clock });
  const platform = createTestSyncPlatform({
    drive,
    clock: handle.clock,
    hub: createStatusChannelHub(),
    locks: options.locks === false ? null : createFakeLockManager().provider('tab-0'),
  });
  const drainOptions: DrainOptions = {
    clock: handle.clock,
    pump: () => {
      handle.frames.step();
    },
  };
  return { handle, bridge, drive, platform, drainOptions };
}

function composeOptions(h: Harness, overrides: ComposeSyncOptions): ComposeSyncOptions {
  return {
    platform: h.platform,
    clientId: CLIENT_ID,
    redirectUri: `${TEST_SYNC_ORIGIN}/`,
    redirectResult: undefined,
    appVersion: '9.9.9',
    ...overrides,
  };
}

function track(h: Harness, composition: SyncComposition): SyncComposition {
  cleanups.push(() => drainPromise(composition.dispose(), h.drainOptions));
  return composition;
}

async function compose(h: Harness, overrides: ComposeSyncOptions = {}): Promise<SyncComposition> {
  return track(h, await composeSync(h.handle.services, composeOptions(h, overrides)));
}

/** Pumps `turns` turns (frames, timers due now, IndexedDB), moving the clock after each quiet round. */
async function settle(h: Harness, turns = 200): Promise<void> {
  let seen = 0;
  await drainUntil(() => (seen += 1) > turns, h.drainOptions);
}

function codes(composition: SyncComposition): string[] {
  return composition.diagnostics.entries().map((entry) => entry.code);
}

function required<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`${label} is missing`);
  }
  return value;
}

async function putBlobSync(store: LocalStore, sha: string): Promise<void> {
  await store.tx(['blobSync'], 'readwrite', async (t) => {
    await t
      .objectStore('blobSync')
      .put({ state: 'local', owners: [], lazy: false, attempts: 0 }, sha);
  });
}

describe('composeSync without sync', () => {
  it('stays local-only without a client id but still guards blob GC with canCollect', async () => {
    const h = await setup();
    const { services } = h.handle;
    const composition = await compose(h, { clientId: null });

    expect(composition.auth).toBeNull();
    expect(composition.sync).toBeNull();
    expect(services.auth).toBeUndefined();
    expect(services.sync).toBeUndefined();
    expect(h.platform.channels.opened).toBe(0);

    await putBlobSync(services.store, SHA_LOCAL);
    const canCollect = required(services.canCollect, 'canCollect');
    expect(await canCollect(SHA_LOCAL)).toBe(false);
    expect(await canCollect(SHA_UNKNOWN)).toBe(true);

    composition.bindPushOnHide()();
    await expect(composition.dispose()).resolves.toBeUndefined();
  });

  it('stays local-only without Web Locks and records app.noWebLocks', async () => {
    const h = await setup({ locks: false });
    const onDiagnostic = vi.fn<(entry: SyncDiagnosticEntry) => void>();
    const composition = await compose(h, { onDiagnostic });

    expect(composition.sync).toBeNull();
    expect(h.handle.services.sync).toBeUndefined();
    expect(h.handle.services.canCollect).toBeTypeOf('function');
    expect(codes(composition)).toEqual(['app.noWebLocks']);
    expect(onDiagnostic).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'app', code: 'app.noWebLocks' }),
    );
    expect(h.platform.requested).toEqual([]);
    expect(h.platform.channels.opened).toBe(0);
  });
});

describe('composeSync with a client id', () => {
  it('leaves a signed-out device off: no request, one status channel, services filled', async () => {
    const h = await setup();
    const composition = await compose(h);
    const sync = required(composition.sync, 'sync');

    expect(composition.auth?.state()).toEqual({ status: 'signedOut', account: null });
    expect(h.handle.services.auth).toBe(composition.auth);
    expect(h.handle.services.sync).toBe(sync);
    expect(h.platform.channels.opened).toBe(1);

    h.handle.clock.advance(10 * 60_000);
    await settle(h);
    expect(sync.engine.status().state).toBe('off');
    expect(h.platform.requested).toEqual([]);
    expect(h.platform.assigned).toEqual([]);
  });

  it('reads the stored sign-in before the first render, then verifies it and syncs this device', async () => {
    const h = await setup();
    await seedTestSignIn(h.handle.services.store, h.drive, ACCOUNT, { now: h.handle.clock.now() });
    const composition = await compose(h);
    const auth = required(composition.auth, 'auth');
    const { engine } = required(composition.sync, 'sync');

    // Boot waited for the stored record: never "signed out" (Turn on sync) for a signed-in device.
    expect(auth.state().status).not.toBe('signedOut');

    await drainUntil(() => engine.status().state === 'synced', {
      ...h.drainOptions,
      label: 'synced',
    });
    expect(auth.state()).toEqual({ status: 'verified', account: ACCOUNT });
    expect(engine.status().account).toEqual({ email: ACCOUNT.email });
    expect(engine.status().leader).toBe(true);

    const deviceFile = h.drive.files(ACCOUNT.sub).find((file) => file.appProperties.k === 'dev');
    const device = JSON.parse(
      new TextDecoder().decode(required(deviceFile, 'device file').content),
    ) as Record<string, unknown>;
    expect(device).toMatchObject({ name: 'iPad', platform: 'ipados', appVersion: '9.9.9' });
    expect(device.deviceId).toBe(h.handle.services.deviceId);
  });

  it('waits at most readyWaitMs for the stored sign-in state', async () => {
    const h = await setup();
    const { store } = h.handle.services;
    // The provider's first read is its meta read; it never settles here.
    vi.spyOn(store, 'tx').mockImplementationOnce(() => new Promise<never>(() => undefined));
    const started = h.handle.clock.now();
    const composition = track(
      h,
      await drainPromise(
        composeSync(h.handle.services, composeOptions(h, { readyWaitMs: 2_000 })),
        h.drainOptions,
      ),
    );

    const waited = h.handle.clock.now() - started;
    expect(waited).toBeGreaterThanOrEqual(2_000);
    expect(waited).toBeLessThan(2_000 + 1_000);
    expect(composition.auth?.state().status).toBe('signedOut');
    expect(AUTH_READY_WAIT_MS).toBe(1_000);
  });

  it('pushes on hide through runInBackground and records the result as a diagnostic', async () => {
    const h = await setup();
    const composition = await compose(h);
    const run = vi.spyOn(h.bridge, 'runInBackground');

    composition.bindPushOnHide();
    const unbind = composition.bindPushOnHide(); // rebinding replaces the listener
    h.bridge.emitVisibility('hidden');
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith('sync.pushOnHide', expect.any(Function));

    await drainUntil(() => codes(composition).some((code) => code.startsWith('app.pushOnHide.')), {
      ...h.drainOptions,
      label: 'push on hide',
    });
    // Signed out: nothing to push, and "nothing" is only a diagnostic, never "saved".
    expect(codes(composition)).toContain('app.pushOnHide.nothing');

    unbind();
    h.bridge.emitVisibility('visible');
    h.bridge.emitVisibility('hidden');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('installs the sync UI after the ready wait and removes it on dispose', async () => {
    const h = await setup();
    const composition = await compose(h);

    expect(syncViewStore.getState().controls).not.toBeNull();
    expect(syncViewStore.getState().auth.status).toBe('signedOut');
    // B9's feed, through the library chunk's own exports (`import('@/app/library')`).
    expect(notebookProblemSource.get()).not.toBeNull();

    await drainPromise(composition.dispose(), h.drainOptions);
    expect(syncViewStore.getState().controls).toBeNull();
    expect(notebookProblemSource.get()).toBeNull();
  });

  it('installs the sync UI without B9 feeds when the library chunk fails to load', async () => {
    const h = await setup();
    const composition = await compose(h, {
      librarySeams: () => Promise.reject(new Error('library chunk failed')),
    });

    expect(syncViewStore.getState().controls).not.toBeNull();
    expect(notebookProblemSource.get()).toBeNull();
    expect(codes(composition)).toContain('app.libraryUnavailable');
  });

  it('installs no sync UI for engine-only callers (installUi: false)', async () => {
    const h = await setup();
    const librarySeams = vi.fn(() => Promise.reject(new Error('not loaded')));
    const composition = await compose(h, { installUi: false, librarySeams });

    expect(composition.sync).not.toBeNull();
    expect(syncViewStore.getState().controls).toBeNull();
    expect(librarySeams).not.toHaveBeenCalled();
  });

  it('disposes once: stops the engine, closes the channel and clears the services fields', async () => {
    const h = await setup();
    await seedTestSignIn(h.handle.services.store, h.drive, ACCOUNT, { now: h.handle.clock.now() });
    const composition = await compose(h);
    const { engine } = required(composition.sync, 'sync');
    await drainUntil(() => engine.status().state === 'synced', {
      ...h.drainOptions,
      label: 'synced',
    });
    composition.bindPushOnHide();

    const first = composition.dispose();
    expect(composition.dispose()).toBe(first);
    await drainPromise(first, h.drainOptions);

    expect(h.platform.channels).toEqual({ opened: 1, closed: 1 });
    expect(h.handle.services.sync).toBeUndefined();
    expect(h.handle.services.auth).toBeUndefined();
    expect(codes(composition)).not.toContain('app.stopFailed');
    expect(codes(composition)).not.toContain('app.disposeFailed');

    const run = vi.spyOn(h.bridge, 'runInBackground');
    composition.bindPushOnHide();
    h.bridge.emitVisibility('hidden');
    expect(run).not.toHaveBeenCalled();
  });
});
