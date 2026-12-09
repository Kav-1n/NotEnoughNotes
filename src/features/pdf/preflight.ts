/**
 * Import preflight (B7 items 2 and 3): everything that can fail runs before the first write. It reads the file, opens
 * it with pdf.js (asking for a password when needed), checks the page count and reads every page's size and rotation.
 * A failure leaves no blob, doc or library entry behind.
 */
import { sha256Hex } from '@/lib/sha256';
import type { PageSize } from '@/model';
import { PDF_MAX_PAGES } from './constants';
import { PdfError, toPdfError } from './errors';
import { acquireDoc, openPdf, type DocLease } from './pdfjs';
import { rememberPassword, requestPassword, sessionPassword } from './passwords';

export interface PreflightPage {
  /** Displayed size in pt (`getViewport({ scale: 1, rotation })`). */
  readonly size: PageSize;
  /** `PDFPageProxy.rotate`, normalised to 0, 90, 180 or 270. */
  readonly rotation: number;
}

export interface Preflight {
  readonly filename: string;
  /** File name without `.pdf`, trimmed; empty when the name was only an extension. */
  readonly title: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly blobHash: string;
  readonly pages: readonly PreflightPage[];
  /** Keeps the parsed document open so the editor's first paint reuses it. Release after the import. */
  readonly lease: DocLease;
}

/** Pages read from pdf.js at a time during preflight. */
const PAGE_READ_CONCURRENCY = 16;

export function titleFromFilename(filename: string): string {
  const base = filename.replace(/^.*[\\/]/u, '');
  return base.replace(/\.pdf$/iu, '').trim();
}

export function normalizeRotation(rotate: unknown): number {
  const n =
    typeof rotate === 'number' && Number.isFinite(rotate) ? Math.round(rotate / 90) * 90 : 0;
  return ((n % 360) + 360) % 360;
}

/** Cheap check before loading pdf.js: a PDF header within the first KB. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length - 4, 1024);
  for (let i = 0; i < limit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

async function readBytes(file: Blob): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new PdfError('read-failed');
  }
}

export interface PreflightOptions {
  readonly signal?: AbortSignal;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new PdfError('cancelled');
}

export async function preflightPdf(
  file: Blob,
  filename: string,
  options: PreflightOptions = {},
): Promise<Preflight> {
  const { signal } = options;
  const bytes = await readBytes(file);
  throwIfAborted(signal);
  if (!looksLikePdf(bytes)) throw new PdfError('invalid');
  const blobHash = await sha256Hex(bytes);
  throwIfAborted(signal);

  const lease = await acquireDoc(blobHash, async () => {
    const opened = await openPdf(bytes, {
      password: sessionPassword(blobHash),
      onPassword: (wrong) => requestPassword({ filename, wrong, ...(signal ? { signal } : {}) }),
    });
    if (opened.password !== null) rememberPassword(blobHash, opened.password);
    return opened;
  });

  try {
    throwIfAborted(signal);
    const { doc } = lease;
    const count = doc.numPages;
    if (!Number.isInteger(count) || count < 1 || count > PDF_MAX_PAGES) {
      throw new PdfError('too-many-pages');
    }
    const pages: PreflightPage[] = new Array<PreflightPage>(count);
    for (let start = 0; start < count; start += PAGE_READ_CONCURRENCY) {
      throwIfAborted(signal);
      const end = Math.min(count, start + PAGE_READ_CONCURRENCY);
      const chunk: Promise<void>[] = [];
      for (let index = start; index < end; index++) {
        chunk.push(
          doc.getPage(index + 1).then((page) => {
            const rotation = normalizeRotation(page.rotate);
            const viewport = page.getViewport({ scale: 1, rotation });
            const w = viewport.width;
            const h = viewport.height;
            if (!(Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0)) {
              throw new PdfError('invalid');
            }
            pages[index] = { size: { w, h }, rotation };
          }),
        );
      }
      await Promise.all(chunk);
    }
    return {
      filename,
      title: titleFromFilename(filename),
      bytes,
      blobHash,
      pages,
      lease,
    };
  } catch (error) {
    lease.release();
    throw toPdfError(error);
  }
}
