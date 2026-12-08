/**
 * Late bindings shared by the library entry (`boot.ts`) and the lazy PDF chunks: pdf.js's worker factory and asset
 * base, B11w's late `requestBlob` and compose's host registrar. One plain object and no runtime imports: the library
 * entry grows at most +1.0 KB gz (P1), so the text job, the import pipeline and the host UI load by literal `import()`.
 */
import type { RequestBlob } from './docs';
import type { PdfHostUi } from './ui/PdfHostUi';

export interface PdfBindings {
  /** Creates pdf.js's module worker (`pdfjs-dist/build/pdf.worker.min.mjs`); set once as `workerPort`. */
  readonly createPdfWorker?: (() => Worker) | undefined;
  /** Base URL of the vendored `cmaps/`, `standard_fonts/`, `wasm/` and `iccs/` folders, ending in `/`. */
  readonly assetBase?: string | undefined;
  /** B11w's late blob download (`createLateRequestBlob(() => services.sync)`); absent without a sync engine. */
  readonly requestBlob?: RequestBlob | undefined;
  /**
   * Registers the PDF host UI (password dialog, import pills) as compose's `b7.pdfHost` `'app.overlay'` fill. The app's
   * host store calls it once per binding, the first time it has something to show; compose's dispose drops the fill.
   */
  readonly registerHost?: ((Host: typeof PdfHostUi) => void) | undefined;
}

let bindings: PdfBindings = {};

/** Binds the late values (the PDF boot at startup); the release forgets only its own binding. */
export function bindPdf(next: PdfBindings): () => void {
  bindings = next;
  return () => {
    if (bindings === next) bindings = {};
  };
}

export function pdfBindings(): PdfBindings {
  return bindings;
}

/** Test helper: forgets every late binding. */
export function resetPdfRuntimeForTests(): void {
  bindings = {};
}
