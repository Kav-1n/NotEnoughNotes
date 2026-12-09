/**
 * Library side of B7 (B7 items 1, 2 and 5; B4-fix ruling 7), imported only by `src/app/**` (compose region B7). Its
 * only static import is the late-bound runtime: the text job, the Library import and the installs lease live in the
 * lazy `lateBoot.ts`, and pdf.js and the host UI load by literal `import()` on first use, so the library entry stays
 * within P1's +1.0 KB gz.
 */
import type { Scheduler } from '@/lib/scheduler';
import type { LibraryAccessor, ModelContext } from '@/model';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import type { PdfLibraryDeps } from './import';
import type { PendingImportToast } from './importSweep';
import type * as LateBoot from './lateBoot';
import type { DeleteForever, PdfLockManager, PendingImportServices } from './pendingImports';
import { bindPdf, type PdfBindings } from './runtime';

export type { PdfLibraryDeps } from './import';
export type { PendingImportToast } from './importSweep';

/** What the text job and the pending-import sweep read from `AppServices` (created at compose step 7). */
export interface PdfBootServices {
  readonly store: Pick<LocalStore, 'tx'>;
  readonly docStore: Pick<DocStore, 'open' | 'release' | 'recovered'>;
  readonly blobStore: Pick<BlobStore, 'get'>;
  readonly model: ModelContext;
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  readonly library: { readonly accessor: LibraryAccessor };
  /** The device store: `pdf.pendingImports` is the pending-import journal (fix round 1). */
  readonly device: PendingImportServices['device'] & {
    get(key: 'pdf.pendingImports'): readonly unknown[];
  };
}

/** The boot's deps; the `PdfBindings` (`assetBase`, `requestBlob`, `registerHost`) are bound as they are. */
export interface PdfBootDeps extends PdfBindings {
  /** pdf.js's module worker (`pdfjs-dist/build/pdf.worker.min.mjs`, ADR-0005 §2); created on the first PDF use. */
  readonly createPdfWorker: () => Worker;
  readonly idle: { whenIdle(signal?: AbortSignal): Promise<void> };
  /**
   * Late closure over compose's `services`. Compose calls `installPdfBoot` at step 4 and creates `services` at step 7,
   * so until then the closure throws a `ReferenceError` (the binding's temporal dead zone).
   */
  readonly services: () => PdfBootServices;
  /**
   * Compose's permanent delete (`deleteFromTrash`), which the launch sweep uses to remove an import that an earlier
   * session left unfinished (fix round 1).
   */
  readonly deleteForever: DeleteForever;
  /** Shows the sweep's one notice (compose's `showToast`). */
  readonly showToast: (toast: PendingImportToast) => void;
  /** Test seam: the Web Locks manager (default `navigator.locks`; null runs without locks). */
  readonly locks?: PdfLockManager | null;
  /** Test seam (default `TEXT_SCAN_DELAY_MS`). */
  readonly textScanDelayMs?: number;
}

const loadLate = (): Promise<typeof LateBoot> => import('./lateBoot');

/**
 * Installs the library side: binds pdf.js's worker factory and asset base, B11w's late `requestBlob` and compose's host
 * registrar at once (the editor may open a PDF before the first idle moment), then loads the lazy half after the first
 * idle moment, which sweeps the pending-import journal and starts the library-wide text job (item 5). Returns the
 * idempotent uninstall.
 */
export function installPdfBoot(deps: PdfBootDeps): () => void {
  const unbind = bindPdf(deps);
  const controller = new AbortController();
  const { signal } = controller;
  deps.idle
    .whenIdle(signal)
    .then(loadLate)
    .then((late) => late.startPdfLaunchJobs(deps, signal))
    .catch((error: unknown) => {
      if (!signal.aborted) console.warn('[b7.pdf] the PDF text job did not start', error);
    });
  return () => {
    controller.abort();
    unbind();
  };
}

export interface PdfLibraryImportRequest {
  readonly folderId: string | null;
  /** Opens the first imported notebook (`#/n/<id>`). */
  readonly open: (notebookId: string) => void;
  /** Compose's permanent delete, which removes a failed or cancelled import's notebook (fix round 1). */
  readonly deleteForever: DeleteForever;
}

/**
 * The Library's "Import PDF" action (item 2). The picker opens before any `await`, inside the tap's user activation
 * (Safari refuses a file picker after it); a failed or empty pick imports nothing, and the import pipeline loads once
 * files are chosen. Returns the new ids.
 */
export async function importPdfNotebooks(
  deps: PdfLibraryDeps,
  request: PdfLibraryImportRequest,
): Promise<readonly string[]> {
  // `PDF_MIME`, inlined: `constants.ts` stays out of the library entry.
  const picked = deps.bridge
    .pickFiles({ accept: ['application/pdf', '.pdf'], multiple: true })
    .catch((): File[] => []);
  return (await loadLate()).importPickedPdfs(deps, picked, request);
}

/**
 * B4's lingering hold of the editor installs for PDF thumbnails and covers (R5b, `installsLease.ts`): each hold loads
 * the lazy half, which keeps one lease per `load`. A failed load rejects that hold and the next hold tries the import
 * again.
 */
export function createInstallsLease(load: () => Promise<() => void>): () => Promise<() => void> {
  return async () => (await loadLate()).holdInstalls(load);
}
