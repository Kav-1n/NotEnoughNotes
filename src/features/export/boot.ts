/**
 * Library side of the export feature (B7 items 9 to 11), imported only by `src/app/**` (compose region B7 and the
 * editor installs). Its only static import is the late-bound runtime: the open request and the host registration
 * (`host.ts`), the sheet, the plan builder, the worker client, pdf-lib and the backups runner load by literal
 * `import()`, so the library entry grows at most +1.0 KB gz (P1). `index.ts` stays B2w's `.nen` entry.
 */
import type * as Host from './host';
import type { ExportRequest } from './runtime';

export type {
  ExportRequest,
  ExportRuntimeDeps,
  ExportServices,
  ExportIdleBlocker,
  WriteExport,
} from './runtime';

/** Installs compose's late dependencies (worker factory, services, editor installs); returns the uninstall. */
export { setExportDeps as installExportBoot } from './runtime';

const loadHost = (): Promise<typeof Host> => import('./host');

/** Opens the export sheet (the editor's actions, the Library); a second call replaces the open request. */
export function openExport(request: ExportRequest): void {
  loadHost().then(
    (host) => {
      host.openExportRequest(request);
    },
    (error: unknown) => {
      console.warn('[b7.export] the export sheet did not load', error);
    },
  );
}

/** The Library's export row and batch action: one sheet for the chosen notebooks (one PDF file each). */
export function exportLibraryNotebooks(notebookIds: readonly string[]): void {
  openExport({ notebookIds, pageIds: null, currentPageId: null, source: 'library' });
}

/**
 * B11w's `PdfBackupExporter` (R8): exports every notebook as a PDF, to the Drive `Exports/` folder while signed in
 * (`writeExport`), else through `bridge.saveFile`, with the backups pill. A second call while a run is going does
 * nothing. Never rejects: a failure is logged and the pill shows the partial count.
 */
export async function exportPdfBackups(): Promise<void> {
  try {
    await (await loadHost()).runBackups();
  } catch (error) {
    console.warn('[b7.export] the PDF backups stopped', error);
  }
}
