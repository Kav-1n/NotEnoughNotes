import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '@/app/services';
import { getActiveToast, getToastQueueLength, resetToasts } from '@/app/status';
import {
  importNenBackup,
  writeNenBackup,
  type BackupExportErrorCode,
  type BackupImportErrorCode,
  type BackupRunOptions,
  type ImportNenBackupResult,
  type WriteNenBackupResult,
} from '@/features/export';
import type { LocalVersionsManager } from '@/sync';
import { getLiveRegionSnapshot, resetLiveRegion, subscribeLiveRegion } from '@/ui/a11y';
import { t } from '@/ui/strings';
import { progressPercent, runExport, runImport } from './backupJobs';
import { openNotebook } from './navigate';
import { backupJob, resetVersionsState, versionsOverlay, versionsRuntime } from './state';
import { versionsText } from './strings';

vi.mock('@/features/export', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  writeNenBackup: vi.fn(),
  importNenBackup: vi.fn(),
}));
vi.mock('./navigate', () => ({ openNotebook: vi.fn() }));

/**
 * B11v Deliverable 3: one library backup job at a time, its progress, its cancel, and the one toast it ends with. The
 * writer and the importer are mocked here (backup.test.ts covers them); this file covers the job around them.
 */

const write = vi.mocked(writeNenBackup);
const importBackup = vi.mocked(importNenBackup);
const open = vi.mocked(openNotebook);

const FILENAME = 'NotEnoughNotes-Backup-2026-12-08.nenbackup';

/**
 * Errors shaped like the ones the backup writer and importer throw, as `isBackupExportError` and `isBackupImportError`
 * recognize them. The classes stay behind the export barrel (ADR-0002 §2), which exports their types only.
 */
function exportError(code: BackupExportErrorCode, totalBytes: number, entries: number): Error {
  return Object.assign(new Error(`backup export: ${code}`), {
    name: 'BackupExportError',
    code,
    totalBytes,
    entries,
  });
}

function importError(code: BackupImportErrorCode, detail: string, imported = 0): Error {
  return Object.assign(new Error(`backup import (${code}): ${detail}`), {
    name: 'BackupImportError',
    code,
    detail,
    imported,
  });
}

const unsubscribes: (() => void)[] = [];

afterEach(() => {
  while (unsubscribes.length > 0) {
    unsubscribes.pop()?.();
  }
  resetLiveRegion();
  resetVersionsState();
  resetToasts();
});

/** Every polite live-region announcement from now on (toasts announce when they render, which no test here does). */
function heard(): readonly string[] {
  const messages: string[] = [];
  unsubscribes.push(
    subscribeLiveRegion(() => {
      messages.push(getLiveRegionSnapshot().message);
    }),
  );
  return messages;
}

function install(): void {
  const services = {
    store: { name: 'store' },
    docStore: { name: 'docStore' },
    blobStore: { name: 'blobStore' },
    model: { name: 'model' },
    bridge: { name: 'bridge' },
    scheduler: { name: 'scheduler' },
    idle: { name: 'idle' },
    clock: { now: () => Date.UTC(2026, 11, 8) },
  } as unknown as AppServices;
  versionsRuntime.set({
    services,
    appVersion: '1.2.3',
    local: {} as LocalVersionsManager,
    drive: null,
  });
}

function saved(): WriteNenBackupResult {
  return { filename: FILENAME, bytes: 10, notebooks: 2, entries: 5, totalBytes: 20, omitted: [] };
}

function imported(notebookIds: readonly string[], extra: Partial<ImportNenBackupResult> = {}) {
  return {
    format: 'nenbackup',
    notebookIds,
    imported: notebookIds.length,
    total: notebookIds.length,
    skipped: 0,
    cancelled: false,
    ...extra,
  } satisfies ImportNenBackupResult;
}

function file(name = 'Library.nenbackup'): File {
  return new File([new Uint8Array([1, 2, 3])], name);
}

/** A promise the test settles, and the run options the mocked writer or importer received. */
function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
} {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function lastToast(): { readonly message: string; readonly tone: string } | null {
  const toast = getActiveToast();
  return toast === null ? null : { message: toast.message, tone: toast.tone };
}

describe('progressPercent', () => {
  it('fills the bar once per job, phase by phase', () => {
    expect(progressPercent(null)).toBeUndefined();
    expect(progressPercent({ phase: 'scan', done: 0, total: 0 })).toBeUndefined();
    expect(progressPercent({ phase: 'scan', done: 0, total: 10 })).toBe(0);
    expect(progressPercent({ phase: 'pack', done: 5, total: 10 })).toBe(55);
    expect(progressPercent({ phase: 'save', done: 1, total: 1 })).toBe(100);
    expect(progressPercent({ phase: 'verify', done: 2, total: 4 })).toBe(20);
    expect(progressPercent({ phase: 'write', done: 1, total: 2 })).toBe(70);
    // Out-of-range counts are clamped to the phase.
    expect(progressPercent({ phase: 'write', done: 9, total: 2 })).toBe(100);
    expect(progressPercent({ phase: 'pack', done: -1, total: 2 })).toBe(15);
  });
});

describe('runExport', () => {
  it('saves the backup and names the file in a success toast', async () => {
    install();
    write.mockResolvedValue(saved());
    await runExport('card');

    expect(write).toHaveBeenCalledTimes(1);
    const [deps, options] = write.mock.calls[0] ?? [];
    expect(deps).toMatchObject({ appVersion: '1.2.3', docStore: { name: 'docStore' } });
    expect(deps?.now?.()).toBe(Date.UTC(2026, 11, 8));
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(lastToast()).toEqual({
      message: t('settings.backupSaved', { filename: FILENAME }),
      tone: 'success',
    });
    expect(backupJob.get()).toBeNull();
    // Started from the Settings card: the card shows the progress, no sheet opens.
    expect(versionsOverlay.get()).toBeNull();
  });

  it('shows a job started from the popover in the backup sheet, which closes when it ends', async () => {
    install();
    const pending = deferred<WriteNenBackupResult>();
    let options: BackupRunOptions | undefined;
    write.mockImplementation((_deps, runOptions) => {
      options = runOptions;
      return pending.promise;
    });
    const run = runExport('sheet');

    expect(versionsOverlay.get()).toEqual({ kind: 'backup' });
    expect(backupJob.get()).toMatchObject({ kind: 'export', progress: null });
    await vi.waitFor(() => {
      expect(options).toBeDefined();
    });
    options?.onProgress?.({ phase: 'pack', done: 1, total: 4 });
    expect(backupJob.get()?.progress).toEqual({ phase: 'pack', done: 1, total: 4 });
    // Within the same whole percent, the store does not update again.
    const job = backupJob.get();
    options?.onProgress?.({ phase: 'pack', done: 1, total: 4 });
    expect(backupJob.get()).toBe(job);

    pending.resolve(saved());
    await run;
    expect(backupJob.get()).toBeNull();
    expect(versionsOverlay.get()).toBeNull();
  });

  it('warns about the backup limits, and fails safe on anything else', async () => {
    install();
    const cases: readonly [
      unknown,
      'settings.backupTooLarge' | 'settings.backupTooManyFiles' | 'settings.backupExportFailed',
      string,
    ][] = [
      [exportError('tooLarge', 600 * 2 ** 20, 10), 'settings.backupTooLarge', 'warning'],
      [exportError('tooManyEntries', 10, 70_000), 'settings.backupTooManyFiles', 'warning'],
      [new Error('quota'), 'settings.backupExportFailed', 'danger'],
    ];
    for (const [error, key, tone] of cases) {
      resetToasts();
      write.mockRejectedValueOnce(error);
      await runExport('card');
      expect(lastToast()).toEqual({ message: t(key), tone });
      expect(backupJob.get()).toBeNull();
    }
  });

  it('cancels quietly: nothing is saved and no toast shows', async () => {
    install();
    write.mockImplementation(
      (_deps, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => {
            reject(abortError());
          });
        }),
    );
    const run = runExport('card');
    backupJob.get()?.cancel();
    await run;
    expect(getToastQueueLength()).toBe(0);
    expect(backupJob.get()).toBeNull();
  });

  it('announces the start, and a cancel that shows no toast, to the polite live region (fix round 1)', async () => {
    install();
    const messages = heard();
    write.mockImplementation(
      (_deps, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => {
            reject(abortError());
          });
        }),
    );
    const run = runExport('sheet');
    expect(messages).toEqual([versionsText('settings.backupExporting')]);
    // A second tap opens the sheet on the running job and says nothing new.
    await runExport('sheet');
    expect(messages).toHaveLength(1);
    backupJob.get()?.cancel();
    await run;
    expect(messages).toEqual([
      versionsText('settings.backupExporting'),
      versionsText('settings.backupExportCancelled'),
    ]);
    expect(getToastQueueLength()).toBe(0);
  });

  it('runs one job at a time; a second tap from the popover opens the sheet on the running job', async () => {
    install();
    const pending = deferred<WriteNenBackupResult>();
    write.mockReturnValue(pending.promise);
    const first = runExport('card');
    await runExport('card');
    expect(versionsOverlay.get()).toBeNull();
    await runExport('sheet');
    expect(versionsOverlay.get()).toEqual({ kind: 'backup' });
    expect(write).toHaveBeenCalledTimes(1);

    pending.resolve(saved());
    await first;
    expect(backupJob.get()).toBeNull();
  });

  it('does nothing before B11v is installed', async () => {
    await runExport('sheet');
    expect(write).not.toHaveBeenCalled();
    expect(versionsOverlay.get()).toBeNull();
  });
});

describe('runImport', () => {
  it('imports one notebook into the current folder, and the toast opens it', async () => {
    install();
    importBackup.mockResolvedValue(imported(['nb-1'], { format: 'nen' }));
    await runImport(Promise.resolve([file('Mechanics.nen')]), {
      origin: 'sheet',
      folderId: 'f-1',
    });

    const [deps, picked, options] = importBackup.mock.calls[0] ?? [];
    expect(deps).toMatchObject({ store: { name: 'store' } });
    expect((picked as File | undefined)?.name).toBe('Mechanics.nen');
    expect(options?.folderId).toBe('f-1');
    const toast = getActiveToast();
    expect(toast?.message).toBe(t('settings.backupImportedOne'));
    expect(toast?.tone).toBe('success');
    expect(toast?.action?.label).toBe(t('sync.openRestored'));
    toast?.action?.onAction();
    expect(open).toHaveBeenCalledWith('nb-1');
    expect(backupJob.get()).toBeNull();
    expect(versionsOverlay.get()).toBeNull();
  });

  it('announces the start to the polite live region (fix round 1)', async () => {
    install();
    const messages = heard();
    const pending = deferred<ImportNenBackupResult>();
    importBackup.mockReturnValue(pending.promise);
    const run = runImport(Promise.resolve([file()]), { origin: 'card' });
    await vi.waitFor(() => {
      expect(importBackup).toHaveBeenCalledTimes(1);
    });
    expect(messages).toEqual([versionsText('settings.backupImporting')]);
    pending.resolve(imported(['nb-1', 'nb-2']));
    await run;
    expect(messages).toEqual([versionsText('settings.backupImporting')]);
  });

  it('counts a library import', async () => {
    install();
    importBackup.mockResolvedValue(imported(['nb-1', 'nb-2', 'nb-3']));
    await runImport(Promise.resolve([file()]), { origin: 'card' });
    expect(importBackup.mock.calls[0]?.[2]?.folderId).toBeNull();
    expect(lastToast()).toEqual({
      message: t('settings.backupImportedMany', { count: 3 }),
      tone: 'success',
    });
    expect(getActiveToast()?.action).toBeUndefined();
  });

  // B3e (E6): R3 / RC2-2 import summary includes whole-sentence singular/plural element counts when present
  it('formats singular and plural element counts as whole sentences without spliced punctuation (B3e R3, RC2-2)', async () => {
    install();
    importBackup.mockResolvedValueOnce(
      imported(['nb-1', 'nb-2'], { elements: 1, elementsSkipped: 1 }),
    );
    await runImport(Promise.resolve([file()]), { origin: 'card' });
    expect(getActiveToast()?.message).toBe('Imported 2 notebooks and 1 element (1\u00A0skipped).');

    resetToasts();
    importBackup.mockResolvedValueOnce(imported(['nb-1'], { elements: 1, elementsSkipped: 0 }));
    await runImport(Promise.resolve([file()]), { origin: 'card' });
    expect(getActiveToast()?.message).toBe('Imported 1 notebook and 1 element.');
    expect(getActiveToast()?.action?.label).toBe(t('sync.openRestored'));

    resetToasts();
    importBackup.mockResolvedValueOnce(
      imported(['nb-1', 'nb-2'], { elements: 0, elementsSkipped: 1 }),
    );
    await runImport(Promise.resolve([file()]), { origin: 'card' });
    expect(getActiveToast()?.message).toBe('Imported 2 notebooks. 1 element skipped.');

    resetToasts();
    importBackup.mockResolvedValueOnce(
      imported(['nb-1', 'nb-2'], { elements: 3, elementsSkipped: 2 }),
    );
    await runImport(Promise.resolve([file()]), { origin: 'card' });
    expect(getActiveToast()?.message).toBe('Imported 2 notebooks and 3 elements (2\u00A0skipped).');

    resetToasts();
    importBackup.mockResolvedValueOnce(
      imported(['nb-1', 'nb-2'], { elements: 0, elementsSkipped: 2 }),
    );
    await runImport(Promise.resolve([file()]), { origin: 'card' });
    expect(getActiveToast()?.message).toBe('Imported 2 notebooks. 2 elements skipped.');
  });

  it('reports a cancelled import, with what it finished first', async () => {
    install();
    importBackup.mockResolvedValueOnce(imported([], { cancelled: true, total: 4 }));
    await runImport(Promise.resolve([file()]), { origin: 'card' });
    expect(lastToast()).toEqual({ message: t('settings.backupImportCancelled'), tone: 'neutral' });

    resetToasts();
    importBackup.mockResolvedValueOnce(imported(['nb-1', 'nb-2'], { cancelled: true, total: 5 }));
    await runImport(Promise.resolve([file()]), { origin: 'card' });
    expect(lastToast()).toEqual({
      message: t('settings.backupImportPartial', { count: 2, total: 5 }),
      tone: 'warning',
    });

    resetToasts();
    importBackup.mockRejectedValueOnce(abortError());
    await runImport(Promise.resolve([file()]), { origin: 'card' });
    expect(lastToast()?.message).toBe(t('settings.backupImportCancelled'));
  });

  it('says how far a failed write got; any other failure names the file', async () => {
    install();
    importBackup.mockImplementationOnce((_deps, _file, options) => {
      options?.onProgress?.({ phase: 'write', done: 1, total: 3 });
      return Promise.reject(importError('writeFailed', 'QuotaExceededError', 1));
    });
    await runImport(Promise.resolve([file()]), { origin: 'card' });
    expect(lastToast()).toEqual({
      message: t('settings.backupImportPartial', { count: 1, total: 3 }),
      tone: 'danger',
    });

    for (const error of [
      importError('writeFailed', 'QuotaExceededError', 0),
      importError('checksum', 'docs/a.ybin'),
      new Error('unexpected'),
    ]) {
      resetToasts();
      importBackup.mockRejectedValueOnce(error);
      await runImport(Promise.resolve([file('Old.nenbackup')]), { origin: 'card' });
      expect(lastToast()).toEqual({
        message: t('state.importError', { filename: 'Old.nenbackup' }),
        tone: 'danger',
      });
    }
    expect(backupJob.get()).toBeNull();
  });

  it('starts nothing when the picker fails or no file is picked', async () => {
    install();
    await runImport(Promise.reject(new Error('NotAllowedError')), { origin: 'sheet' });
    await runImport(Promise.resolve([]), { origin: 'sheet' });
    expect(importBackup).not.toHaveBeenCalled();
    expect(versionsOverlay.get()).toBeNull();
    expect(getToastQueueLength()).toBe(0);
  });

  it('shows the running job instead of starting a second one', async () => {
    install();
    const pending = deferred<WriteNenBackupResult>();
    write.mockReturnValue(pending.promise);
    const exporting = runExport('card');
    await runImport(Promise.resolve([file()]), { origin: 'sheet' });
    expect(importBackup).not.toHaveBeenCalled();
    expect(versionsOverlay.get()).toEqual({ kind: 'backup' });
    expect(backupJob.get()?.kind).toBe('export');
    pending.resolve(saved());
    await exporting;
  });
});
