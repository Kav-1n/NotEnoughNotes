import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeBridge } from '@/platform/testing';
import { loadDevice, openLocalStore } from '@/storage';
import { createFakeClock, createIsolatedIdb, createManualFrames } from '@/test/data';
import { resetStatusStore } from '../status';
import { createAppServices, notifyServicesFirstRender } from './index';

/**
 * P1 slice B (a): `purge.ts` and `blobGc.ts` load with `import()` inside the startup GC block, so they stay out of
 * the library entry. These tests replace the two functions with spies to prove the order, the stop checks after
 * each import and the rejected-import case.
 */
import type * as BlobGcModule from '@/storage/blobGc';
import type * as PurgeModule from '@/storage/purge';

const calls = vi.hoisted(() => ({ log: [] as string[], failPurgeImport: false }));

vi.mock('@/storage/purge', async (importOriginal) => {
  const original = await importOriginal<typeof PurgeModule>();
  const reconcilePurges = vi.fn(() => {
    calls.log.push('reconcilePurges');
    return Promise.resolve();
  });
  // A getter that throws stands in for a chunk that failed to load: the destructuring after `await import()`
  // throws at the same statement a rejected import would.
  return {
    ...original,
    get reconcilePurges() {
      if (calls.failPurgeImport) throw new Error('chunk failed to load');
      return reconcilePurges;
    },
  };
});
vi.mock('@/storage/blobGc', async (importOriginal) => {
  const original = await importOriginal<typeof BlobGcModule>();
  return {
    ...original,
    runBlobGc: vi.fn(() => {
      calls.log.push('runBlobGc');
      return Promise.resolve();
    }),
  };
});

async function boot(): Promise<{
  services: Awaited<ReturnType<typeof createAppServices>>;
  clock: ReturnType<typeof createFakeClock>;
  frames: ReturnType<typeof createManualFrames>;
  store: Awaited<ReturnType<typeof openLocalStore>>;
}> {
  resetStatusStore();
  calls.log.length = 0;
  calls.failPurgeImport = false;
  const idb = createIsolatedIdb();
  const clock = createFakeClock(1_700_000_000_000);
  const frames = createManualFrames();
  const bridge = createFakeBridge({ persistResult: true });
  const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
  const device = await loadDevice(store, { clock, ids: { newId: () => 'dev_gc_00000001' } });
  const services = await createAppServices({ store, device, bridge, clock, frames });
  return { services, clock, frames, store };
}

/** Makes `store.closed` true from its `n`th read after `quiet()` resolved (reads: after quiet, recovered, purge import, gc import). */
function stopAtRead(
  services: Awaited<ReturnType<typeof createAppServices>>,
  store: object,
  n: number,
): void {
  let armed = false;
  let reads = 0;
  const quiet = services.scheduler.quiet.bind(services.scheduler);
  services.scheduler.quiet = async (...args: Parameters<typeof quiet>) => {
    await quiet(...args);
    armed = true;
  };
  Object.defineProperty(store, 'closed', {
    configurable: true,
    get: () => {
      if (!armed) return false;
      reads += 1;
      return reads >= n;
    },
  });
}

async function runStartup(
  services: Awaited<ReturnType<typeof createAppServices>>,
  clock: ReturnType<typeof createFakeClock>,
  frames: ReturnType<typeof createManualFrames>,
): Promise<void> {
  notifyServicesFirstRender(services);
  clock.advance(500);
  frames.flushAll();
  for (let i = 0; i < 40; i += 1) {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  }
}

describe('startup GC loads purge and blobGc lazily (P1 slice B)', () => {
  afterEach(() => {
    resetStatusStore();
  });

  it('runs reconcilePurges, then runBlobGc, once each and in that order', async () => {
    const { services, clock, frames } = await boot();
    try {
      await runStartup(services, clock, frames);
      await vi.waitFor(() => {
        expect(calls.log).toEqual(['reconcilePurges', 'runBlobGc']);
      });
    } finally {
      await services.dispose();
    }
  });

  it('stops after the purge import when the store closed meanwhile: nothing runs', async () => {
    const { services, clock, frames, store } = await boot();
    try {
      stopAtRead(services, store, 3);
      await runStartup(services, clock, frames);
      expect(calls.log).toEqual([]);
    } finally {
      Object.defineProperty(store, 'closed', { configurable: true, get: () => false });
      await services.dispose();
    }
  });

  it('stops after the blobGc import: reconcilePurges ran, runBlobGc did not', async () => {
    const { services, clock, frames, store } = await boot();
    try {
      stopAtRead(services, store, 4);
      await runStartup(services, clock, frames);
      expect(calls.log).toEqual(['reconcilePurges']);
    } finally {
      Object.defineProperty(store, 'closed', { configurable: true, get: () => false });
      await services.dispose();
    }
  });

  it('a failed purge chunk runs nothing, deletes nothing and logs no console.error', async () => {
    const { services, clock, frames } = await boot();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      calls.failPurgeImport = true;
      await runStartup(services, clock, frames);
      expect(calls.log).toEqual([]);
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
      await services.dispose();
    }
  });
});
