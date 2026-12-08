/**
 * Late-bound PDF runtime shared by the library entry (`boot.ts`, `ui/PdfHost.tsx`) and the lazy PDF chunks. Plain
 * values and listener sets only, with no runtime imports: the library entry grows at most +1.0 KB gz (P1), so
 * everything heavier loads by literal `import()`.
 */
import type { RequestBlob } from './docs';

export interface PdfjsConfig {
  /** Creates pdf.js's module worker (`pdfjs-dist/build/pdf.worker.min.mjs`); set once as `workerPort`. */
  readonly createWorker?: (() => Worker) | undefined;
  /** Base URL of the vendored `cmaps/`, `standard_fonts/`, `wasm/` and `iccs/` folders, ending in `/`. */
  readonly assetBase?: string | undefined;
}

type ImportListener = (notebookId: string, blobHash: string) => void;

let pdfjs: PdfjsConfig = {};
let requestBlob: RequestBlob | undefined;
let hostActive = false;
const importListeners = new Set<ImportListener>();
const hostListeners = new Set<() => void>();

function subscribe<T>(set: Set<T>, listener: T): () => void {
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

export function setPdfjsConfig(next: PdfjsConfig): void {
  pdfjs = { ...pdfjs, ...next };
}

export function pdfjsConfig(): PdfjsConfig {
  return pdfjs;
}

/** B11w's late `requestBlob` (`createLateRequestBlob(() => services.sync)`); `undefined` without a sync engine. */
export function setPdfRequestBlob(next: RequestBlob | undefined): () => void {
  requestBlob = next;
  return () => {
    if (requestBlob === next) requestBlob = undefined;
  };
}

export function pdfRequestBlob(): RequestBlob | undefined {
  return requestBlob;
}

/** A PDF became a notebook or was inserted into one: its text is extracted before the rest. */
export function onPdfImported(listener: ImportListener): () => void {
  return subscribe(importListeners, listener);
}

export function notifyPdfImported(notebookId: string, blobHash: string): void {
  for (const listener of [...importListeners]) listener(notebookId, blobHash);
}

/**
 * The PDF host latch: false until the host store first has something to show (a password, progress or an error),
 * then true for the rest of the session, so the library entry never loads the host UI it does not need.
 */
export function activatePdfHost(): void {
  if (hostActive) return;
  hostActive = true;
  for (const listener of [...hostListeners]) listener();
}

export function isPdfHostActive(): boolean {
  return hostActive;
}

export function subscribePdfHostActive(listener: () => void): () => void {
  return subscribe(hostListeners, listener);
}

/** Test helper: forgets every late binding and listener. */
export function resetPdfRuntimeForTests(): void {
  pdfjs = {};
  requestBlob = undefined;
  hostActive = false;
  importListeners.clear();
  hostListeners.clear();
}
