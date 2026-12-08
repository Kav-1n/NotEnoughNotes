// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportPdfBackups, type ExportRuntimeDeps } from '@/features/export/boot';
import type { PdfBootDeps } from '@/features/pdf/boot';
import { createFakeBridge } from '@/platform/testing';
import type { SyncHandle } from '@/sync';
import { compose } from './compose';
import { pdfBackupExporter } from './sync/extensions';

/**
 * Compose region B7 under R8 (B7.md R8 and item 11; B11w.md §7 and ruling 5): both PDF boots share one late
 * `requestBlob` over `services.sync`, the export boot gets B11w's Drive writer only while an account is signed in, and
 * the PDF backups stay registered with B11w's exporter registry (Settings → Sync `sync.exportPdfBackups`) until
 * dispose. The boots are wrapped, not replaced, so the test sees the deps compose hands them. Tests compose without a
 * Google client id, so `services.sync` starts absent, as in a local-only app.
 */

const bound = vi.hoisted(() => ({
  pdf: null as PdfBootDeps | null,
  exports: null as ExportRuntimeDeps | null,
}));

vi.mock(import('@/features/pdf/boot'), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    installPdfBoot: (deps: PdfBootDeps) => {
      bound.pdf = deps;
      const uninstall = actual.installPdfBoot(deps);
      return () => {
        if (bound.pdf === deps) bound.pdf = null;
        uninstall();
      };
    },
  };
});

vi.mock(import('@/features/export/boot'), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    installExportBoot: (deps: ExportRuntimeDeps) => {
      bound.exports = deps;
      const uninstall = actual.installExportBoot(deps);
      return () => {
        if (bound.exports === deps) bound.exports = null;
        uninstall();
      };
    },
  };
});

const SHA = 'c'.repeat(64);
const ACCOUNT = { email: 'kav1n@example.com' } as const;

function fakeSync(account: { readonly email: string } | null) {
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'application/pdf' });
  const requestBlob = vi.fn((_sha256: string, _priority: 'visible' | 'soon' | 'background') =>
    Promise.resolve(blob),
  );
  const writeExport = vi.fn((_notebookId: string, _title: string, _pdf: Blob) => Promise.resolve());
  const handle = {
    engine: { requestBlob, status: () => ({ account }) },
    writeExport,
    dispose: () => Promise.resolve(),
  } as unknown as SyncHandle;
  return { handle, blob, requestBlob, writeExport };
}

afterEach(() => {
  window.history.replaceState(null, '', '/#/');
  vi.restoreAllMocks();
});

describe('src/app/compose — region B7 wires B11w’s sync (R8)', () => {
  it('registers the PDF backups with B11w’s exporter registry until dispose', async () => {
    const comp = await compose({ bridge: createFakeBridge() });
    try {
      await vi.waitFor(() => {
        expect(pdfBackupExporter.get()).toBe(exportPdfBackups);
      });
    } finally {
      comp.dispose();
    }
    expect(pdfBackupExporter.get()).toBeNull();
  });

  it('passes one late requestBlob to both boots: signedOut without a sync engine, the engine once it exists', async () => {
    const comp = await compose({ bridge: createFakeBridge() });
    try {
      const requestBlob = bound.pdf?.requestBlob;
      expect(requestBlob).toBeTypeOf('function');
      expect(bound.exports?.requestBlob).toBe(requestBlob);
      expect(comp.services.sync).toBeUndefined();
      await expect(requestBlob?.(SHA, 'visible')).rejects.toMatchObject({
        name: 'BlobUnavailableError',
        reason: 'signedOut',
      });
      const sync = fakeSync(ACCOUNT);
      comp.services.sync = sync.handle;
      await expect(requestBlob?.(SHA, 'soon')).resolves.toBe(sync.blob);
      expect(sync.requestBlob).toHaveBeenCalledWith(SHA, 'soon');
    } finally {
      comp.dispose();
    }
    // Dispose ran both boots' uninstalls.
    expect(bound.pdf).toBeNull();
    expect(bound.exports).toBeNull();
  });

  it('hands the PDF backups B11w’s Drive writer only while an account is signed in', async () => {
    const comp = await compose({ bridge: createFakeBridge() });
    try {
      const writeExport = bound.exports?.writeExport;
      expect(writeExport).toBeTypeOf('function');
      // No sync engine (no client id): the backups save locally.
      expect(writeExport?.()).toBeNull();
      // An engine with no signed-in account: still local.
      comp.services.sync = fakeSync(null).handle;
      expect(writeExport?.()).toBeNull();
      // Signed in: each notebook goes to Drive's `Exports/` through `SyncHandle.writeExport`.
      const sync = fakeSync(ACCOUNT);
      comp.services.sync = sync.handle;
      const write = writeExport?.();
      expect(write).toBeTypeOf('function');
      const pdf = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
      await write?.('nb-1', 'Lecture notes', pdf);
      expect(sync.writeExport).toHaveBeenCalledWith('nb-1', 'Lecture notes', pdf);
      // The engine gone again (dispose, a failed chunk): the next notebook saves locally.
      delete comp.services.sync;
      expect(writeExport?.()).toBeNull();
    } finally {
      comp.dispose();
    }
  });
});
