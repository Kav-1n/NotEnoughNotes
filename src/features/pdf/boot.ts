/**
 * Library side of B7 (B7 items 1, 2 and 5; B4-fix ruling 7), imported only by `src/app/**` (compose region B7). Its
 * static imports stop at the late-bound runtime, the constants, the strings, types and the `PdfHost` latch: pdf.js,
 * the import pipeline, the text job and the host UI load by literal `import()`, so the library entry stays within
 * P1's +1.0 KB gz.
 */
import type { Scheduler } from '@/lib/scheduler';
import type { LibraryAccessor, ModelContext } from '@/model';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import { t } from '@/ui/strings';
import { PDF_MIME } from './constants';
import type { RequestBlob } from './docs';
import type { PdfLibraryDeps } from './import';
import { notifyPdfImported, onPdfImported, setPdfjsConfig, setPdfRequestBlob } from './runtime';
import type { PdfTextJob } from './text';

export { PdfHost } from './ui/PdfHost';
export type { PdfLibraryDeps } from './import';
export { createInstallsLease } from './installsLease';

/** After the first idle moment, the library text scan waits this long so first paint and first strokes come first. */
export const TEXT_SCAN_DELAY_MS = 5000;
/** How often the text job looks again while compose has not reached step 7 (`services` does not exist yet). */
export const SERVICES_RETRY_MS = 250;

/** What the text job reads from `AppServices` (created at compose step 7, after `installPdfBoot` runs). */
export interface PdfBootServices {
  readonly store: Pick<LocalStore, 'tx'>;
  readonly docStore: Pick<DocStore, 'open' | 'release' | 'recovered'>;
  readonly blobStore: Pick<BlobStore, 'get'>;
  readonly model: ModelContext;
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  readonly library: { readonly accessor: LibraryAccessor };
}

export interface PdfBootDeps {
  /** pdf.js's module worker (`pdfjs-dist/build/pdf.worker.min.mjs`, ADR-0005 §2); created on the first PDF use. */
  readonly createPdfWorker: () => Worker;
  /** Base URL of the vendored pdf.js assets, ending in `/` (default `${BASE_URL}pdfjs/`). */
  readonly assetBase?: string;
  /** B11w's late blob download (`createLateRequestBlob(() => services.sync)`); absent without a sync engine. */
  readonly requestBlob?: RequestBlob;
  readonly idle: { whenIdle(signal?: AbortSignal): Promise<void> };
  /**
   * Late closure over compose's `services`. Compose calls `installPdfBoot` at step 4 and creates `services` at step 7,
   * so until then the closure throws a `ReferenceError` (the binding's temporal dead zone).
   */
  readonly services: () => PdfBootServices;
  /** Test seam (default `TEXT_SCAN_DELAY_MS`). */
  readonly textScanDelayMs?: number;
}

function readServices(get: () => PdfBootServices): PdfBootServices | null {
  try {
    return get();
  } catch (error) {
    if (error instanceof ReferenceError) return null;
    throw error;
  }
}

/**
 * Installs the library side: pdf.js's worker factory and asset base, B11w's late `requestBlob` and the library-wide
 * text job (item 5), which starts after the first idle moment plus `TEXT_SCAN_DELAY_MS` (at once after an import).
 * Returns the uninstall.
 */
export function installPdfBoot(deps: PdfBootDeps): () => void {
  setPdfjsConfig({
    createWorker: deps.createPdfWorker,
    ...(deps.assetBase !== undefined ? { assetBase: deps.assetBase } : {}),
  });
  const offRequestBlob = setPdfRequestBlob(deps.requestBlob);
  const controller = new AbortController();
  const { signal } = controller;
  // A function, not the property: the abort can land during any await below.
  const stopped = (): boolean => signal.aborted;
  const imported = new Set<string>();
  let job: PdfTextJob | null = null;
  let wake: (() => void) | null = null;

  const pause = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        if (wake === done) wake = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal.addEventListener('abort', done, { once: true });
      wake = done;
    });

  async function readyServices(): Promise<PdfBootServices | null> {
    for (;;) {
      await deps.idle.whenIdle(signal);
      const services = readServices(deps.services);
      if (services !== null) return services;
      await pause(SERVICES_RETRY_MS);
      if (stopped()) return null;
    }
  }

  async function startTextJob(): Promise<void> {
    let services = await readyServices();
    if (services === null) return;
    if (imported.size === 0) {
      await pause(deps.textScanDelayMs ?? TEXT_SCAN_DELAY_MS);
      services = await readyServices();
      if (services === null) return;
    }
    const { createPdfTextJob } = await import('./text');
    if (stopped()) return;
    const current = services;
    const next = createPdfTextJob({
      store: current.store,
      docStore: current.docStore,
      blobStore: current.blobStore,
      model: current.model,
      scheduler: current.scheduler,
      library: () => current.library.accessor,
    });
    job = next;
    for (const hash of imported) next.prioritise(hash);
    imported.clear();
    next.start();
  }

  const offImported = onPdfImported((_notebookId, blobHash) => {
    if (job !== null) {
      job.prioritise(blobHash);
      return;
    }
    imported.add(blobHash);
    wake?.();
  });

  startTextJob().catch((error: unknown) => {
    if (!stopped()) console.warn('[b7.pdf] the PDF text job did not start', error);
  });

  let installed = true;
  return () => {
    if (!installed) return;
    installed = false;
    controller.abort();
    offImported();
    offRequestBlob();
    job?.destroy();
    job = null;
  };
}

export interface PdfLibraryImportRequest {
  readonly folderId: string | null;
  /** Opens the first imported notebook (`#/n/<id>`). */
  readonly open: (notebookId: string) => void;
}

/**
 * The Library's "Import PDF" action (item 2). The picker opens before any `await`, inside the tap's user activation
 * (Safari refuses a file picker after it); the import pipeline loads once files are chosen. Returns the new ids.
 */
export async function importPdfNotebooks(
  deps: PdfLibraryDeps,
  request: PdfLibraryImportRequest,
): Promise<readonly string[]> {
  let files: File[];
  try {
    files = await deps.bridge.pickFiles({ accept: [PDF_MIME, '.pdf'], multiple: true });
  } catch {
    return [];
  }
  if (files.length === 0) return [];
  const [{ importPdfFiles }, { pdfHostStore }] = await Promise.all([
    import('./import'),
    import('./hostStore'),
  ]);
  return importPdfFiles(
    deps,
    files,
    { ...request, host: pdfHostStore, onImported: notifyPdfImported },
    t('library.untitled'),
  );
}
