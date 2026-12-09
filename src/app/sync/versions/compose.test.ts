import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { libraryImportAction } from '@/app/library/extensions';
import { createFakeBridge } from '@/platform/testing';
import { createFakeDrive } from '@/sync/testing/fakeDrive';
import { createFakeLockManager, createStatusChannelHub } from '@/sync/testing/fakes';
import { createIsolatedIdb, installUnhandledRejectionGuard } from '@/test/data';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import {
  createTestSyncPlatform,
  drainPromise,
  TEST_SYNC_ORIGIN,
  type DrainOptions,
  type TestSyncPlatform,
} from '@/test/syncHandle';
import { composeSync, type ComposeSyncOptions } from '../compose';
import { backupExportEntry, versionHistoryEntry } from '../extensions';
import type { SyncComposition } from '../lazy';
import { versionsRuntime } from './state';

installUnhandledRejectionGuard();

/**
 * B11v in composition step 6: installed after B11w in every build, local-only ones too (D1); Drive attached only when
 * sync is composed; nothing for engine-only callers; removed first by a dispose that stays memoized.
 */

interface Harness {
  readonly handle: TestServicesHandle;
  readonly platform: TestSyncPlatform;
  readonly drainOptions: DrainOptions;
}

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

async function setup(): Promise<Harness> {
  const idb = createIsolatedIdb('b11v-compose');
  const handle = await createTestServices({
    indexedDB: idb.indexedDB,
    dbName: idb.name,
    bridge: createFakeBridge(),
  });
  cleanups.push(() => handle.dispose());
  const platform = createTestSyncPlatform({
    drive: createFakeDrive({ clock: handle.clock }),
    clock: handle.clock,
    hub: createStatusChannelHub(),
    locks: createFakeLockManager().provider('tab-0'),
  });
  const drainOptions: DrainOptions = {
    clock: handle.clock,
    pump: () => {
      handle.frames.step();
    },
  };
  return { handle, platform, drainOptions };
}

async function compose(h: Harness, overrides: ComposeSyncOptions = {}): Promise<SyncComposition> {
  const composition = await composeSync(h.handle.services, {
    platform: h.platform,
    clientId: 'b11v-compose-test.apps.googleusercontent.com',
    redirectUri: `${TEST_SYNC_ORIGIN}/`,
    redirectResult: undefined,
    appVersion: '9.9.9',
    ...overrides,
  });
  cleanups.push(() => drainPromise(composition.dispose(), h.drainOptions));
  return composition;
}

function codes(composition: SyncComposition): string[] {
  return composition.diagnostics.entries().map((entry) => entry.code);
}

describe('composeSync with B11v', () => {
  it('installs local versions and backups without a client id, and records nothing', async () => {
    const h = await setup();
    const composition = await compose(h, { clientId: null });

    expect(composition.sync).toBeNull();
    expect(versionsRuntime.get()).toMatchObject({ appVersion: '9.9.9', drive: null });
    expect(versionHistoryEntry.get()).toBeTypeOf('function');
    expect(backupExportEntry.get()).toBeTypeOf('function');
    // The import action registers after a dynamic import of the library chunk, which took 2.8 s cold at a load
    // average near 50 (train 9, 2026-12-09), so wait longer than vi.waitFor's 1 s default.
    await vi.waitFor(
      () => {
        expect(libraryImportAction.get().notebook).toBeTypeOf('function');
      },
      { timeout: 15_000 },
    );
    expect(codes(composition)).toEqual([]);

    const first = composition.dispose();
    expect(composition.dispose()).toBe(first);
    await drainPromise(first, h.drainOptions);
    expect(versionsRuntime.get()).toBeNull();
    expect(versionHistoryEntry.get()).toBeNull();
    expect(backupExportEntry.get()).toBeNull();
    expect(libraryImportAction.get().notebook).toBeUndefined();
  });

  it('attaches Drive versions once sync is composed', async () => {
    const h = await setup();
    const composition = await compose(h);

    expect(composition.sync).not.toBeNull();
    expect(versionsRuntime.get()?.drive?.reader).toBeDefined();
    expect(codes(composition)).not.toContain('app.versionsUnavailable');

    await drainPromise(composition.dispose(), h.drainOptions);
    expect(versionsRuntime.get()).toBeNull();
  });

  it('installs nothing for engine-only callers (installUi: false)', async () => {
    const h = await setup();
    await compose(h, { installUi: false });
    expect(versionsRuntime.get()).toBeNull();
    expect(versionHistoryEntry.get()).toBeNull();
  });
});
