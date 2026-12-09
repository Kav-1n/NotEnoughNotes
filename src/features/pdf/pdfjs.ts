/**
 * pdf.js loader and the per-blob document cache (B7 item 1, ADR-0005 §2). Loaded only by literal `import()` from the
 * library side; pdf.js itself loads on first use.
 */
import type * as PdfjsLib from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import { DOC_IDLE_GRACE_MS } from './constants';
import { PdfError, toPdfError } from './errors';
import { bindPdf, pdfBindings, type PdfBindings } from './runtime';

export type Pdfjs = typeof PdfjsLib;
/** pdf.js's worker factory and asset base, as the PDF boot binds them (`runtime.ts`). */
export type PdfjsConfig = Pick<PdfBindings, 'createPdfWorker' | 'assetBase'>;

let pdfjsPromise: Promise<Pdfjs> | null = null;
let workerPortSet = false;

/** Sets the worker factory and asset base on top of the current bindings (the PDF boot binds them at startup). */
export function configurePdfjs(next: PdfjsConfig): void {
  bindPdf({ ...pdfBindings(), ...next });
}

function assetBase(): string {
  return pdfBindings().assetBase ?? `${import.meta.env.BASE_URL}pdfjs/`;
}

/** Loads pdf.js once and installs the worker port from `createPdfWorker()`. */
export function getPdfjs(): Promise<Pdfjs> {
  if (pdfjsPromise === null) {
    const loading = import('pdfjs-dist').then((lib: Pdfjs) => {
      installWorker(lib);
      return lib;
    });
    pdfjsPromise = loading;
    loading.catch(() => {
      if (pdfjsPromise === loading) pdfjsPromise = null;
    });
  }
  return pdfjsPromise;
}

function installWorker(lib: Pdfjs): void {
  const create = pdfBindings().createPdfWorker;
  if (workerPortSet || create === undefined) return;
  lib.GlobalWorkerOptions.workerPort ??= create();
  workerPortSet = true;
}

/** Test seam: use a given pdf.js build (the legacy build in Node). `null` restores the default loader. */
export function setPdfjsForTests(lib: Pdfjs | null): void {
  pdfjsPromise = lib === null ? null : Promise.resolve(lib);
}

export interface OpenPdfOptions {
  /** A password already known for this session. */
  readonly password?: string | null;
  /**
   * Asked when pdf.js needs a password (`wrong` after an incorrect one); resolve `null` to cancel. Without it an
   * encrypted file fails with `locked`.
   */
  readonly onPassword?: (wrong: boolean) => Promise<string | null>;
}

export interface OpenedPdf {
  readonly doc: PDFDocumentProxy;
  readonly task: PDFDocumentLoadingTask;
  /** The password that opened the file, if any (kept by the caller in the session map only). */
  readonly password: string | null;
}

/** Opens PDF bytes with pdf.js (the bytes are copied: pdf.js transfers its buffer to the worker). */
export async function openPdf(bytes: Uint8Array, options: OpenPdfOptions = {}): Promise<OpenedPdf> {
  const lib = await getPdfjs();
  const base = assetBase();
  const task = lib.getDocument({
    data: bytes.slice(),
    enableXfa: false,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
    ...(options.password != null ? { password: options.password } : {}),
  });
  let used: string | null = options.password ?? null;
  // pdf.js rejects with its own PasswordException after a refused prompt, so remember that the user cancelled.
  const state = { cancelled: false };
  const ask = options.onPassword;
  if (ask !== undefined) {
    task.onPassword = (update: (password: string | Error) => void, reason: number): void => {
      const wrong = reason === lib.PasswordResponses.INCORRECT_PASSWORD;
      const cancel = (): void => {
        state.cancelled = true;
        update(new PdfError('password-cancelled'));
      };
      ask(wrong).then((password) => {
        if (password === null) {
          cancel();
        } else {
          used = password;
          update(password);
        }
      }, cancel);
    };
  }
  try {
    const doc = await task.promise;
    return { doc, task, password: used };
  } catch (error) {
    void task.destroy().catch(() => undefined);
    throw state.cancelled ? new PdfError('password-cancelled') : toPdfError(error);
  }
}

export interface DocLease {
  readonly doc: PDFDocumentProxy;
  /** Idempotent. The document closes `DOC_IDLE_GRACE_MS` after its last lease. */
  release(): void;
}

interface CacheEntry {
  readonly promise: Promise<PDFDocumentProxy>;
  task: PDFDocumentLoadingTask | null;
  refs: number;
  timer: ReturnType<typeof setTimeout> | null;
}

const cache = new Map<string, CacheEntry>();

function closeEntry(blobHash: string, entry: CacheEntry): void {
  if (cache.get(blobHash) === entry) cache.delete(blobHash);
  if (entry.timer !== null) clearTimeout(entry.timer);
  entry.timer = null;
  const task = entry.task;
  entry.task = null;
  if (task !== null) void task.destroy().catch(() => undefined);
}

function lease(blobHash: string, entry: CacheEntry, doc: PDFDocumentProxy): DocLease {
  let released = false;
  return {
    doc,
    release() {
      if (released) return;
      released = true;
      entry.refs -= 1;
      if (entry.refs > 0 || cache.get(blobHash) !== entry) return;
      entry.timer = setTimeout(() => {
        entry.timer = null;
        if (entry.refs <= 0) closeEntry(blobHash, entry);
      }, DOC_IDLE_GRACE_MS);
    },
  };
}

/**
 * One `PDFDocumentProxy` per blob hash, ref-counted. `load` runs only when the hash is not open; a failed load is
 * forgotten so the next call (for example after an unlock) tries again.
 */
export async function acquireDoc(
  blobHash: string,
  load: () => Promise<OpenedPdf>,
): Promise<DocLease> {
  let entry = cache.get(blobHash);
  if (entry === undefined) {
    const created: CacheEntry = {
      promise: load().then((opened) => {
        created.task = opened.task;
        return opened.doc;
      }),
      task: null,
      refs: 0,
      timer: null,
    };
    created.promise.catch(() => {
      if (cache.get(blobHash) === created) cache.delete(blobHash);
    });
    cache.set(blobHash, created);
    entry = created;
  }
  entry.refs += 1;
  if (entry.timer !== null) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  try {
    const doc = await entry.promise;
    return lease(blobHash, entry, doc);
  } catch (error) {
    entry.refs -= 1;
    throw toPdfError(error);
  }
}

/** True while a document for `blobHash` is open or opening. */
export function isDocOpen(blobHash: string): boolean {
  return cache.has(blobHash);
}

/** Test helper: closes every cached document now. */
export function closeAllDocsForTests(): void {
  for (const [blobHash, entry] of [...cache]) closeEntry(blobHash, entry);
}
