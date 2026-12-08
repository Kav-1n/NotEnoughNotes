import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '@/app/services';
import { createFakeClock } from '@/test/data';
import { createSyncDiagnostics } from './diagnostics';
import type { SyncComposition } from './lazy';

function stubServices(): AppServices {
  return { clock: createFakeClock(5_000) } as Partial<AppServices> as AppServices;
}

async function expectLocalOnly(composition: SyncComposition, services: AppServices): Promise<void> {
  expect(composition.auth).toBeNull();
  expect(composition.sync).toBeNull();
  expect(composition.diagnostics.entries()).toEqual([
    { at: 5_000, source: 'app', code: 'app.syncUnavailable' },
  ]);
  composition.bindPushOnHide()();
  await expect(composition.dispose()).resolves.toBeUndefined();
  // Fail closed: without the engine nothing can tell which blobs Drive still needs.
  expect(await services.canCollect?.('a'.repeat(64))).toBe(false);
}

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.doUnmock('./compose');
});

describe('composeSyncLazily', () => {
  it('returns the composition from the lazily loaded sync chunk', async () => {
    const composition: SyncComposition = {
      auth: null,
      sync: null,
      diagnostics: createSyncDiagnostics({ now: () => 0 }),
      bindPushOnHide: () => () => undefined,
      dispose: () => Promise.resolve(),
    };
    const composeSync = vi.fn((_services: AppServices) => Promise.resolve(composition));
    vi.doMock('./compose', () => ({ composeSync }));
    const { composeSyncLazily } = await import('./lazy');
    const services = stubServices();

    await expect(composeSyncLazily(services)).resolves.toBe(composition);
    expect(composeSync).toHaveBeenCalledWith(services);
  });

  it('stays local-only with GC failing closed when the sync chunk cannot load', async () => {
    vi.doMock('./compose', () => {
      throw new Error('Failed to fetch dynamically imported module');
    });
    const { composeSyncLazily } = await import('./lazy');
    const services = stubServices();

    await expectLocalOnly(await composeSyncLazily(services), services);
  });

  it('stays local-only with GC failing closed when composition throws', async () => {
    vi.doMock('./compose', () => ({
      composeSync: () => Promise.reject(new Error('IndexedDB is closing')),
    }));
    const { composeSyncLazily } = await import('./lazy');
    const services = stubServices();

    await expectLocalOnly(await composeSyncLazily(services), services);
  });
});
