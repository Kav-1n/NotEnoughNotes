/**
 * Library side of the export feature (B7 items 9 to 11), imported only by `src/app/**` (compose region B7 and the
 * editor installs). Its static imports stop at the late-bound runtime and the `ExportHost` latch: the sheet, the plan
 * builder, the worker client, pdf-lib and the backups runner load by literal `import()`, so the library entry grows
 * at most +1.0 KB gz (P1). `index.ts` stays B2w's `.nen` entry (`loadNenWriter` only).
 */
import { activateExportHost, exportDeps, openExport, setExportDeps } from './runtime';
import type { ExportRuntimeDeps } from './runtime';

export { ExportHost } from './ui/ExportHost';
export { openExport } from './runtime';
export type {
  ExportRequest,
  ExportRuntimeDeps,
  ExportServices,
  ExportIdleBlocker,
  WriteExport,
} from './runtime';

/** Installs compose's late dependencies (worker factory, services, editor installs); returns the uninstall. */
export function installExportBoot(deps: ExportRuntimeDeps): () => void {
  return setExportDeps(deps);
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
  const deps = exportDeps();
  if (deps === null) return;
  activateExportHost();
  try {
    const { runPdfBackups } = await import('./backupExporter');
    await runPdfBackups(deps);
  } catch (error) {
    console.warn('[b7.export] the PDF backups stopped', error);
  }
}
