/**
 * One notebook's PDF export on the main thread (B7 items 9 to 11), shared by the sheet and the PDF backups: the plan,
 * the worker round trips and the named file. A lazy chunk: it reaches pdf.js (tones, rasters) through the pdf
 * feature's index, never pdf-lib or fontkit, which stay in the `export` worker.
 */
import type { Clock } from '@/lib/clock';
import { t } from '@/ui/strings';
import { runPdfExport, type ExportWorkerPort } from './client';
import { exportFileName } from './filename';
import { createFontFiles, type FontFiles } from './fontFiles';
import { buildExportPlan, type ExportPlanServices, type RequestBlob } from './plan';
import type { ExportOptions } from './protocol';
import type { ReadyFile } from './state';

export const PDF_MIME_TYPE = 'application/pdf';

let sessionFonts: FontFiles | null = null;

/** One font cache per session: each of the 13 font files is fetched at most once (and only when a run uses it). */
export function exportFonts(): FontFiles {
  sessionFonts ??= createFontFiles();
  return sessionFonts;
}

export interface NotebookPdfDeps {
  readonly services: ExportPlanServices & { readonly clock: Pick<Clock, 'now'> };
  readonly createWorker: () => ExportWorkerPort;
  readonly requestBlob?: RequestBlob | undefined;
  /** Test seams. */
  readonly fonts?: FontFiles | undefined;
  readonly build?: typeof buildExportPlan | undefined;
  readonly run?: typeof runPdfExport | undefined;
}

export interface NotebookPdfRequest {
  readonly notebookId: string;
  /** Pages to export in notebook order; null exports all pages. */
  readonly pageIds: readonly string[] | null;
  readonly options: ExportOptions;
  readonly signal?: AbortSignal | undefined;
  /** `done` of `total` pages: half for drafting the plan, half for the worker writing it (09 §1). */
  readonly onProgress?: ((done: number, total: number) => void) | undefined;
}

export interface NotebookPdf {
  readonly notebookId: string;
  readonly title: string;
  readonly file: ReadyFile;
  /** Strokes and items left out (missing or unreadable), shown on the ready card. */
  readonly skipped: number;
  /** A source PDF is encrypted (`export.encryptedNote`). */
  readonly encrypted: boolean;
}

/** Exports one notebook as a PDF file named `<title> – <yyyy-mm-dd>.pdf`. Rejects with `AbortError` on `signal`. */
export async function exportNotebookPdf(
  deps: NotebookPdfDeps,
  request: NotebookPdfRequest,
): Promise<NotebookPdf> {
  const createdAtMs = deps.services.clock.now();
  let planDone = 0;
  let workerDone = 0;
  let total = 0;
  const report = (): void => {
    request.onProgress?.(Math.floor((planDone + workerDone) / 2), total);
  };
  const { plan, encrypted } = await (deps.build ?? buildExportPlan)(
    { services: deps.services, fonts: deps.fonts ?? exportFonts(), requestBlob: deps.requestBlob },
    {
      notebookId: request.notebookId,
      pageIds: request.pageIds,
      options: request.options,
      createdAtMs,
      signal: request.signal,
      onProgress: (done, pages) => {
        planDone = done;
        total = pages;
        report();
      },
    },
  );
  const title = plan.meta.title;
  total = plan.pages.length;
  const result = await (deps.run ?? runPdfExport)({
    createWorker: deps.createWorker,
    plan,
    signal: request.signal,
    onProgress: (done) => {
      workerDone = Math.min(done, total);
      report();
    },
  });
  return {
    notebookId: request.notebookId,
    title,
    file: {
      name: exportFileName(title, createdAtMs, t('library.untitled')),
      blob: new Blob([result.pdf], { type: PDF_MIME_TYPE }),
    },
    skipped: result.skipped.strokes + result.skipped.items,
    encrypted,
  };
}
