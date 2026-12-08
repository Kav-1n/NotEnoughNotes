/**
 * The lazy half of the PDF boot (B7 items 2 and 5, R5b): the library-wide text job, the Library import once files are
 * chosen and the installs lease for B4's PDF thumbnails. `boot.ts` loads it after the first idle moment, on the first
 * import or on the first thumbnail hold.
 */
import { t } from '@/ui/strings';
import type { PdfBootDeps, PdfBootServices, PdfLibraryImportRequest } from './boot';
import type { PdfLibraryDeps } from './import';
import { notifyPdfImported, onPdfImported } from './importEvents';
import { createInstallsLease } from './installsLease';
import type { PdfTextJob } from './text';

/** After the first idle moment, the library text scan waits this long so first paint and first strokes come first. */
export const TEXT_SCAN_DELAY_MS = 5000;
/** How often the text job looks again while compose has not reached step 7 (`services` does not exist yet). */
export const SERVICES_RETRY_MS = 250;

function readServices(get: () => PdfBootServices): PdfBootServices | null {
  try {
    return get();
  } catch (error) {
    if (error instanceof ReferenceError) return null;
    throw error;
  }
}

/**
 * Starts the library-wide text job (item 5) once compose's `services` exist and `TEXT_SCAN_DELAY_MS` has passed, or
 * at once when a PDF was imported meanwhile (its text goes first). `signal` stops the wait (the promise may then reject
 * with an `AbortError`, which the boot ignores) and destroys a started job; any other failure rejects, and the boot logs
 * it.
 */
export async function startPdfTextJob(deps: PdfBootDeps, signal: AbortSignal): Promise<void> {
  // A function, not the property: the abort can land during any await below.
  const stopped = (): boolean => signal.aborted;
  if (stopped()) return;
  const imported = new Set<string>();
  let job: PdfTextJob | null = null;
  let wake: (() => void) | null = null;

  const offImported = onPdfImported((_notebookId, blobHash) => {
    if (job !== null) {
      job.prioritise(blobHash);
      return;
    }
    imported.add(blobHash);
    wake?.();
  });
  signal.addEventListener(
    'abort',
    () => {
      offImported();
      job?.destroy();
      job = null;
    },
    { once: true },
  );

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

  const readyServices = async (): Promise<PdfBootServices | null> => {
    for (;;) {
      await deps.idle.whenIdle(signal);
      const services = readServices(deps.services);
      if (services !== null) return services;
      await pause(SERVICES_RETRY_MS);
      if (stopped()) return null;
    }
  };

  try {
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
  } catch (error) {
    // Nothing starts the job after this (the boot logs the error), so the notices stop collecting here.
    offImported();
    throw error;
  }
}

/**
 * The Library's import (item 2) of the files the boot's picker resolves with (none when it failed or was dismissed):
 * the pipeline and the host store load once there are files.
 */
export async function importPickedPdfs(
  deps: PdfLibraryDeps,
  picked: Promise<readonly File[]>,
  request: PdfLibraryImportRequest,
): Promise<readonly string[]> {
  const files = await picked;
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

type LoadInstalls = () => Promise<() => void>;

const leases = new WeakMap<LoadInstalls, () => Promise<() => void>>();

/** B4's thumbnail hold (R5b): one lingering lease per compose `load` (`installsLease.ts`), made on its first hold. */
export function holdInstalls(load: LoadInstalls): Promise<() => void> {
  let hold = leases.get(load);
  if (hold === undefined) {
    hold = createInstallsLease(load);
    leases.set(load, hold);
  }
  return hold();
}
