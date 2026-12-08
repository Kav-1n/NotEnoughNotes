import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '@/app/services';
import { importNenBackup, writeNenBackup } from '@/features/export';
import type { LocalVersionsManager } from '@/sync';
import type { NenSyncHook } from '../e2eHooks';
import { installVersionsE2e } from './e2e';

vi.mock('@/features/export', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  writeNenBackup: vi.fn(),
  importNenBackup: vi.fn(),
}));

/**
 * B11v Deliverable 4: the E2E `exportBackup` and `importBackup` members run the backup with the same scheduler and
 * idle tracker as the app's `runExport` and `runImport` (the `'backup'` idle blocker and the compaction-lane yields).
 */

const writeBackup = vi.mocked(writeNenBackup);
const importBackup = vi.mocked(importNenBackup);
const uninstalls: (() => void)[] = [];

afterEach(() => {
  while (uninstalls.length > 0) {
    uninstalls.pop()?.();
  }
  vi.clearAllMocks();
});

function install(): { readonly services: AppServices; readonly hook: Partial<NenSyncHook> } {
  const services = {
    store: { name: 'store' },
    docStore: { name: 'docStore' },
    blobStore: { name: 'blobStore' },
    model: { name: 'model' },
    scheduler: { name: 'scheduler' },
    idle: { name: 'idle' },
    clock: { now: () => Date.parse('2026-12-08T12:00:00Z') },
  } as unknown as AppServices;
  const hook: Partial<NenSyncHook> = {};
  uninstalls.push(
    installVersionsE2e({
      services,
      local: {} as unknown as LocalVersionsManager,
      sync: { resolve: vi.fn() },
      target: { __nen: { sync: hook } } as unknown as { __nen?: NenTestHooks },
    }),
  );
  return { services, hook };
}

describe('installVersionsE2e', () => {
  it('exportBackup passes the scheduler and the idle tracker, as the app export does (fix round 1)', async () => {
    writeBackup.mockImplementation(async (deps) => {
      await deps.bridge.saveFile(new Blob([new Uint8Array([1, 2, 3])]), 'b.nenbackup');
      return {
        filename: 'b.nenbackup',
        bytes: 3,
        notebooks: 1,
        entries: 2,
        totalBytes: 3,
        omitted: [],
      };
    });
    const { services, hook } = install();
    const info = await hook.exportBackup?.();
    expect(writeBackup).toHaveBeenCalledTimes(1);
    const [deps] = writeBackup.mock.calls[0] ?? [];
    expect(deps?.scheduler).toBe(services.scheduler);
    expect(deps?.idle).toBe(services.idle);
    expect(deps?.now?.()).toBe(Date.parse('2026-12-08T12:00:00Z'));
    expect(info).toEqual({
      filename: 'b.nenbackup',
      bytes: 3,
      notebooks: 1,
      entries: 2,
      base64: 'AQID',
    });
  });

  it('importBackup passes them too', async () => {
    importBackup.mockResolvedValue({
      format: 'nenbackup',
      notebookIds: ['nb-1'],
      imported: 1,
      total: 1,
      skipped: 0,
      cancelled: false,
    } as unknown as Awaited<ReturnType<typeof importNenBackup>>);
    const { services, hook } = install();
    const info = await hook.importBackup?.('AQID');
    expect(importBackup).toHaveBeenCalledTimes(1);
    const [deps, file] = importBackup.mock.calls[0] ?? [];
    expect(deps?.scheduler).toBe(services.scheduler);
    expect(deps?.idle).toBe(services.idle);
    expect(file instanceof File ? file.name : null).toBe('e2e.nenbackup');
    expect(info).toMatchObject({ format: 'nenbackup', notebookIds: ['nb-1'], imported: 1 });
  });
});
