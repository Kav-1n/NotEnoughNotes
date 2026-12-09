/**
 * The export boot (B7 items 9 to 11): compose binds the late deps through `installExportBoot`, while `openExport`,
 * the Library's export action and B11w's PDF backups load the host chunk (`host.ts`) on first use.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  exportLibraryNotebooks,
  exportPdfBackups,
  installExportBoot,
  openExport,
  type ExportRequest,
  type ExportRuntimeDeps,
} from './boot';
import { exportDeps, resetExportRuntimeForTests } from './runtime';

const host = vi.hoisted(() => ({
  openExportRequest: vi.fn((_request: unknown) => undefined),
  runBackups: vi.fn(() => Promise.resolve()),
}));

vi.mock('./host', () => ({
  openExportRequest: host.openExportRequest,
  runBackups: host.runBackups,
}));

function fakeDeps(): ExportRuntimeDeps {
  return {
    createWorker: () => {
      throw new Error('no worker in this test');
    },
    services: () => {
      throw new ReferenceError('services before compose step 7');
    },
    loadEditorInstalls: () => Promise.resolve(() => undefined),
  };
}

afterEach(() => {
  resetExportRuntimeForTests();
  vi.clearAllMocks();
});

describe('the export boot', () => {
  it('binds the late deps and returns their uninstall', () => {
    const deps = fakeDeps();
    const uninstall = installExportBoot(deps);
    expect(exportDeps()).toBe(deps);
    uninstall();
    expect(exportDeps()).toBeNull();
  });

  it('hands an export request to the host chunk once it has loaded', async () => {
    const request: ExportRequest = {
      notebookIds: ['nb-1'],
      pageIds: ['p-2'],
      currentPageId: 'p-2',
      source: 'editor',
    };
    openExport(request);
    expect(host.openExportRequest).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(host.openExportRequest).toHaveBeenCalledWith(request);
    });
  });

  it('opens one Library request for the chosen notebooks, with every page and no current page', async () => {
    exportLibraryNotebooks(['nb-1', 'nb-2']);
    await vi.waitFor(() => {
      expect(host.openExportRequest).toHaveBeenCalledWith({
        notebookIds: ['nb-1', 'nb-2'],
        pageIds: null,
        currentPageId: null,
        source: 'library',
      });
    });
  });

  it('runs the PDF backups through the host chunk and never rejects', async () => {
    await exportPdfBackups();
    expect(host.runBackups).toHaveBeenCalledTimes(1);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failure = new Error('Drive went away');
    host.runBackups.mockRejectedValueOnce(failure);
    await expect(exportPdfBackups()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('[b7.export] the PDF backups stopped', failure);
  });
});
