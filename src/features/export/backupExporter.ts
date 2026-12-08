/**
 * PDF backups (B7 item 11, `SYNC-3`): every non-trashed notebook in turn, All pages and As shown, through the
 * `export` worker while the editor installs are held; each file goes to Drive's `Exports/<title>.pdf` through B11w's
 * late `writeExport` while signed in, else to a local file (`bridge.saveFile`, dated name). One run at a time, with
 * progress, cancel and the idle blocker `'b7.backups'`. A lazy chunk: export boot loads it when B11w's row is tapped.
 */
import { isAbortError } from './client';
import type { RequestBlob } from './plan';
import { finishBackupRun, isBackupRunning, reportBackup, startBackupRun } from './backupStore';
import type { ExportIdleBlocker, ExportServices, WriteExport } from './runtime';
import { exportNotebookPdf } from './session';

export const BACKUP_BLOCKER_ID = 'b7.backups';

export interface PdfBackupDeps {
  /** Late closure over compose's `services`. */
  readonly services: () => ExportServices;
  readonly createWorker: () => Worker;
  /** Loads and holds the editor installs (item kinds' `exportPart`); resolves to the release. */
  readonly loadEditorInstalls: () => Promise<() => void>;
  readonly requestBlob?: RequestBlob | undefined;
  /** B11w's Drive writer while signed in, else null. */
  readonly writeExport?: (() => WriteExport | null) | undefined;
  /** Test seam (default `exportNotebookPdf`). */
  readonly exportPdf?: typeof exportNotebookPdf | undefined;
}

export interface PdfBackupResult {
  readonly exported: number;
  readonly failed: number;
  readonly total: number;
  readonly cancelled: boolean;
}

function createBlocker(): ExportIdleBlocker & { end(): void } {
  let busy = true;
  const listeners = new Set<() => void>();
  return {
    id: BACKUP_BLOCKER_ID,
    isBusy: () => busy,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    end() {
      busy = false;
      for (const listener of [...listeners]) listener();
    },
  };
}

/** Runs the backups; resolves to null when a run is already going. Never rejects for one notebook's failure. */
export async function runPdfBackups(deps: PdfBackupDeps): Promise<PdfBackupResult | null> {
  if (isBackupRunning()) return null;
  const services = deps.services();
  const notebooks = services.library.accessor.notebooks.list();
  const signal = startBackupRun(notebooks.length);
  if (signal === null) return null;
  const blocker = createBlocker();
  const offBlocker = services.idle.registerBlocker(blocker);
  const exportPdf = deps.exportPdf ?? exportNotebookPdf;
  // A function, not the property: the abort lands during the awaits below.
  const stopped = (): boolean => signal.aborted;
  let release: (() => void) | null = null;
  let done = 0;
  let exported = 0;
  try {
    release = await deps.loadEditorInstalls();
    for (const notebook of notebooks) {
      if (stopped()) break;
      try {
        const pdf = await exportPdf(
          { services, createWorker: deps.createWorker, requestBlob: deps.requestBlob },
          {
            notebookId: notebook.id,
            pageIds: null,
            options: { style: 'asShown', includeLines: true },
            signal,
          },
        );
        if (stopped()) break;
        const writeExport = deps.writeExport?.() ?? null;
        if (writeExport !== null) {
          await writeExport(notebook.id, pdf.title, pdf.file.blob);
        } else {
          await services.bridge.saveFile(pdf.file.blob, pdf.file.name);
        }
        exported += 1;
      } catch (error) {
        if (stopped() || isAbortError(error)) break;
        // The notebook stays as it is; the pill reports the shortfall (`export.backupPartial`).
        console.warn('[b7.export] a PDF backup failed', error);
      }
      done += 1;
      reportBackup(done, exported);
    }
  } finally {
    blocker.end();
    offBlocker();
    release?.();
    finishBackupRun(
      signal.aborted ? 'cancelled' : exported === notebooks.length ? 'done' : 'partial',
    );
  }
  return {
    exported,
    failed: done - exported,
    total: notebooks.length,
    cancelled: signal.aborted,
  };
}
