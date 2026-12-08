import { showToast } from '@/app/status';
import {
  importNenBackup,
  isBackupExportError,
  isBackupImportError,
  writeNenBackup,
  type BackupProgress,
} from '@/features/export';
import { announce } from '@/ui/a11y';
import { openNotebook } from './navigate';
import {
  backupJob,
  closeVersionsOverlay,
  openBackupSheet,
  versionsOverlay,
  versionsRuntime,
  type BackupJob,
} from './state';
import { showVersionsToast, versionsText } from './strings'; // B3e (E6): showVersionsToast
import { t } from '@/ui/strings'; // B3e (E6)

/**
 * The one library backup job at a time (B11v Deliverable 3): export to a `.nenbackup` file, or import a `.nenbackup`
 * or `.nen` file. Both report progress through `backupJob`, keep the app from reloading for an update (the writer and
 * the importer register an idle blocker), can be cancelled, and end with one toast. Never rejects. A start and an
 * export cancel (which shows no toast) are announced to the polite live region.
 *
 * - `card`: started from the Settings card, which shows the progress itself.
 * - `sheet`: started from the sync popover's footer or the Library "+" menu; the backup sheet opens to show the
 *   progress and closes when the job ends.
 */
export type BackupOrigin = 'card' | 'sheet';

/** Each phase's share of the bar, so one job fills it once (export: scan, pack, save; import: verify, write). */
const PHASE_SPAN: Readonly<Record<BackupProgress['phase'], readonly [number, number]>> = {
  scan: [0, 15],
  pack: [15, 95],
  save: [95, 100],
  verify: [0, 40],
  write: [40, 100],
};

/** The bar's value, 0 to 100; `undefined` while the size of the work is not known yet (an indeterminate spinner). */
export function progressPercent(progress: BackupProgress | null): number | undefined {
  if (progress === null || progress.total <= 0) {
    return undefined;
  }
  const [from, to] = PHASE_SPAN[progress.phase];
  const done = Math.min(Math.max(progress.done, 0), progress.total);
  return from + ((to - from) * done) / progress.total;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

interface RunningJob {
  readonly signal: AbortSignal;
  readonly onProgress: (progress: BackupProgress) => void;
  readonly end: () => void;
}

/**
 * Starts the job, or returns `null` while another one runs (the cards show its progress instead of their buttons; a
 * start from the popover or the Library opens the backup sheet on the running job, so the tap is never silent).
 */
function begin(kind: BackupJob['kind'], origin: BackupOrigin): RunningJob | null {
  if (backupJob.get() !== null) {
    if (origin === 'sheet') {
      openBackupSheet();
    }
    return null;
  }
  const controller = new AbortController();
  let current: BackupJob = {
    kind,
    progress: null,
    cancel: () => {
      controller.abort();
    },
  };
  backupJob.set(current);
  if (origin === 'sheet') {
    openBackupSheet();
  }
  // The progress bar does not speak: say the job started (the end toast is announced as it shows).
  announce(
    versionsText(kind === 'export' ? 'settings.backupExporting' : 'settings.backupImporting'),
  );
  return {
    signal: controller.signal,
    onProgress: (progress) => {
      if (backupJob.get() !== current) {
        return;
      }
      const previous = current.progress;
      // One store update per whole percent (or phase), not one per entry.
      if (
        previous !== null &&
        previous.phase === progress.phase &&
        Math.floor(progressPercent(previous) ?? -1) === Math.floor(progressPercent(progress) ?? -1)
      ) {
        return;
      }
      current = { ...current, progress };
      backupJob.set(current);
    },
    end: () => {
      if (backupJob.get() === current) {
        backupJob.set(null);
      }
      if (origin === 'sheet' && versionsOverlay.get()?.kind === 'backup') {
        closeVersionsOverlay();
      }
    },
  };
}

/** Exports the whole library to `NotEnoughNotes-Backup-<yyyy-mm-dd>.nenbackup` (V7: nothing is saved over a limit). */
export async function runExport(origin: BackupOrigin): Promise<void> {
  const runtime = versionsRuntime.get();
  if (runtime === null) {
    return;
  }
  const job = begin('export', origin);
  if (job === null) {
    return;
  }
  const { services } = runtime;
  try {
    const result = await writeNenBackup(
      {
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        bridge: services.bridge,
        appVersion: runtime.appVersion,
        scheduler: services.scheduler,
        idle: services.idle,
        now: () => services.clock.now(),
      },
      { signal: job.signal, onProgress: job.onProgress },
    );
    showToast({
      key: 'settings.backupSaved',
      params: { filename: result.filename },
      tone: 'success',
    });
  } catch (error) {
    if (isAbortError(error)) {
      // Cancelled on request: nothing was saved. No toast, but a screen reader hears it.
      announce(versionsText('settings.backupExportCancelled'));
    } else if (isBackupExportError(error)) {
      if (error.code === 'tooLarge') {
        showToast({ key: 'settings.backupTooLarge', tone: 'warning' });
      } else {
        showToast({ key: 'settings.backupTooManyFiles', tone: 'warning' });
      }
    } else {
      showToast({ key: 'settings.backupExportFailed', tone: 'danger' });
    }
  } finally {
    job.end();
  }
}

export interface RunImportOptions {
  readonly origin: BackupOrigin;
  /** `.nen` only: the Library's current folder, when the import starts there. */
  readonly folderId?: string | null;
}

function announceImported(
  notebookIds: readonly string[],
  elements = 0, // B3e (E6)
  elementsSkipped = 0, // B3e (E6)
): void {
  const [only] = notebookIds;
  const openAction =
    notebookIds.length === 1 && only !== undefined
      ? {
          key: 'sync.openRestored' as const,
          run: () => {
            openNotebook(only);
          },
        }
      : undefined;

  // B3e (E6): mention element counts as whole sentences (one/many forms) when either count is above 0.
  if (elements > 0 || elementsSkipped > 0) {
    const oneNb = notebookIds.length === 1 && only !== undefined;
    const notebooks = notebookIds.length;
    const common = {
      tone: 'success' as const,
      ...(openAction !== undefined ? { action: openAction } : {}),
    };
    if (elements > 0 && elementsSkipped > 0) {
      if (oneNb) {
        if (elements === 1) {
          showVersionsToast({
            key: 'settings.backupImportedOneWithOneElementSkipped',
            params: { skipped: elementsSkipped },
            ...common,
          });
        } else {
          showVersionsToast({
            key: 'settings.backupImportedOneWithManyElementsSkipped',
            params: { elements, skipped: elementsSkipped },
            ...common,
          });
        }
      } else if (elements === 1) {
        showVersionsToast({
          key: 'settings.backupImportedManyWithOneElementSkipped',
          params: { notebooks, skipped: elementsSkipped },
          ...common,
        });
      } else {
        showVersionsToast({
          key: 'settings.backupImportedManyWithManyElementsSkipped',
          params: { notebooks, elements, skipped: elementsSkipped },
          ...common,
        });
      }
    } else if (elements > 0) {
      if (oneNb) {
        if (elements === 1) {
          showVersionsToast({ key: 'settings.backupImportedOneWithOneElement', ...common });
        } else {
          showVersionsToast({
            key: 'settings.backupImportedOneWithManyElements',
            params: { elements },
            ...common,
          });
        }
      } else if (elements === 1) {
        showVersionsToast({
          key: 'settings.backupImportedManyWithOneElement',
          params: { notebooks },
          ...common,
        });
      } else {
        showVersionsToast({
          key: 'settings.backupImportedManyWithManyElements',
          params: { notebooks, elements },
          ...common,
        });
      }
    } else if (oneNb) {
      if (elementsSkipped === 1) {
        showVersionsToast({
          key: 'settings.backupImportedOneWithOneElementSkippedOnly',
          ...common,
        });
      } else {
        showVersionsToast({
          key: 'settings.backupImportedOneWithManyElementsSkippedOnly',
          params: { skipped: elementsSkipped },
          ...common,
        });
      }
    } else if (elementsSkipped === 1) {
      showVersionsToast({
        key: 'settings.backupImportedManyWithOneElementSkippedOnly',
        params: { notebooks },
        ...common,
      });
    } else {
      showVersionsToast({
        key: 'settings.backupImportedManyWithManyElementsSkippedOnly',
        params: { notebooks, skipped: elementsSkipped },
        ...common,
      });
    }
    return;
  }
  // end B3e (E6)

  if (notebookIds.length === 1 && only !== undefined) {
    showToast({
      key: 'settings.backupImportedOne',
      tone: 'success',
      action: {
        key: 'sync.openRestored',
        run: () => {
          openNotebook(only);
        },
      },
    });
  } else {
    showToast({
      key: 'settings.backupImportedMany',
      params: { count: notebookIds.length },
      tone: 'success',
    });
  }
}

/**
 * Imports the picked file as new notebooks; existing notebooks are never changed. `files` is the picker's promise:
 * callers open the picker synchronously inside the tap (Safari needs the user gesture) and pass the promise here.
 */
export async function runImport(
  files: Promise<readonly File[]>,
  options: RunImportOptions,
): Promise<void> {
  let file: File | undefined;
  try {
    [file] = await files;
  } catch {
    // The picker failed to open: there is nothing to import.
    return;
  }
  const runtime = versionsRuntime.get();
  if (file === undefined || runtime === null) {
    return;
  }
  const job = begin('import', options.origin);
  if (job === null) {
    return;
  }
  const { services } = runtime;
  let total = 0;
  try {
    const result = await importNenBackup(
      {
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        scheduler: services.scheduler,
        idle: services.idle,
      },
      file,
      {
        signal: job.signal,
        folderId: options.folderId ?? null,
        onProgress: (progress) => {
          if (progress.phase === 'write') {
            total = progress.total;
          }
          job.onProgress(progress);
        },
      },
    );
    if (!result.cancelled) {
      announceImported(result.notebookIds, result.elements, result.elementsSkipped); // B3e (E6)
    } else if (result.imported === 0) {
      showToast({ key: 'settings.backupImportCancelled' });
    } else {
      showToast({
        key: 'settings.backupImportPartial',
        params: { count: result.imported, total: result.total },
        tone: 'warning',
      });
    }
  } catch (error) {
    if (isAbortError(error)) {
      showToast({ key: 'settings.backupImportCancelled' });
    } else if (
      isBackupImportError(error) &&
      error.code === 'writeFailed' &&
      Math.max(total, error.imported) > 0
    ) {
      // Writing stopped part-way (storage full, for example): the notebooks imported so far are complete.
      showToast({
        key: 'settings.backupImportPartial',
        params: { count: error.imported, total: Math.max(total, error.imported) },
        tone: 'danger',
      });
    } else {
      showToast({ key: 'state.importError', params: { filename: file.name }, tone: 'danger' });
    }
  } finally {
    job.end();
  }
}
