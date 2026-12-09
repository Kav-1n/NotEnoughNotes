/**
 * Raster fallback for PDF export (B7 item 9): source pages pdf-lib cannot decrypt are drawn by pdf.js at 300 dpi and
 * embedded as images. Runs on the main thread (pdf.js renders through its own worker); never inverted or tinted.
 */
import { PdfError } from './errors';
import { openPdf, type OpenedPdf } from './pdfjs';
import { domRasterCanvas, toneFromLuminance } from './raster';

/** Export raster resolution (B7 item 9). */
export const EXPORT_RASTER_DPI = 300;
/** Longest side of the small render that decides a PDF page's paper tone for an "As shown" export. */
export const EXPORT_TONE_RENDER_PX = 64;
/** iPadOS Safari caps a canvas at 16,777,216 px; stay under it. */
const MAX_CANVAS_AREA_PX = 16_000_000;
const MAX_CANVAS_SIDE_PX = 8192;

export interface ExportRasterRequest {
  readonly pageIndex: number;
  /** Clockwise degrees (`PageEntry.pdf.rotation`). */
  readonly rotation: number;
}

export interface ExportRasterPage extends ExportRasterRequest {
  readonly png: Uint8Array<ArrayBuffer>;
  readonly widthPx: number;
  readonly heightPx: number;
}

export interface ExportRasterOptions {
  readonly password?: string | null;
  readonly dpi?: number;
  readonly signal?: AbortSignal;
}

/** The render scale for a page of `w × h` pt at `dpi`, capped so the canvas stays within iPad limits. */
export function exportRasterScale(w: number, h: number, dpi: number): number {
  const wanted = dpi / 72;
  const areaCap = Math.sqrt(MAX_CANVAS_AREA_PX / Math.max(1, w * h));
  const sideCap = MAX_CANVAS_SIDE_PX / Math.max(1, w, h);
  return Math.max(0.01, Math.min(wanted, areaCap, sideCap));
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new DOMException('Export cancelled', 'AbortError');
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) reject(new PdfError('invalid'));
      else resolve(blob);
    }, 'image/png');
  });
}

/** Renders `pages` of the PDF `bytes` to PNG in the displayed orientation. Rejects with a `PdfError` when locked. */
export async function renderPdfPagesForExport(
  bytes: Uint8Array,
  pages: readonly ExportRasterRequest[],
  options: ExportRasterOptions = {},
): Promise<ExportRasterPage[]> {
  const dpi = options.dpi ?? EXPORT_RASTER_DPI;
  throwIfAborted(options.signal);
  const opened = await openPdf(bytes, { password: options.password ?? null });
  const out: ExportRasterPage[] = [];
  try {
    for (const request of pages) {
      throwIfAborted(options.signal);
      const page = await opened.doc.getPage(request.pageIndex + 1);
      const canvas = document.createElement('canvas');
      try {
        const unit = page.getViewport({ scale: 1, rotation: request.rotation });
        const scale = exportRasterScale(unit.width, unit.height, dpi);
        const viewport = page.getViewport({ scale, rotation: request.rotation });
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        await page.render({ canvas, viewport, intent: 'print' }).promise;
        const png = new Uint8Array(await (await canvasToPng(canvas)).arrayBuffer());
        out.push({ ...request, png, widthPx: canvas.width, heightPx: canvas.height });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }
  } finally {
    void opened.task.destroy().catch(() => undefined);
  }
  return out;
}

/**
 * The paper tone of each requested page, as the editor decides it (mean luma of a small pdf.js render): ink on a dark
 * PDF page exports with its dark-paper colours, as shown on screen. A page that fails to render counts as `'light'`.
 */
export async function renderPdfPageTones(
  bytes: Uint8Array,
  pages: readonly ExportRasterRequest[],
  options: Omit<ExportRasterOptions, 'dpi'> = {},
): Promise<('light' | 'dark')[]> {
  throwIfAborted(options.signal);
  const opened = await openPdf(bytes, { password: options.password ?? null });
  const out: ('light' | 'dark')[] = [];
  try {
    for (const request of pages) {
      throwIfAborted(options.signal);
      out.push(await pageTone(opened.doc, request));
    }
  } finally {
    void opened.task.destroy().catch(() => undefined);
  }
  return out;
}

async function pageTone(
  doc: OpenedPdf['doc'],
  request: ExportRasterRequest,
): Promise<'light' | 'dark'> {
  const canvas = document.createElement('canvas');
  try {
    const page = await doc.getPage(request.pageIndex + 1);
    try {
      const unit = page.getViewport({ scale: 1, rotation: request.rotation });
      const scale = EXPORT_TONE_RENDER_PX / Math.max(1, unit.width, unit.height);
      const viewport = page.getViewport({ scale, rotation: request.rotation });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      await page.render({ canvas, viewport, intent: 'display' }).promise;
      const luminance = domRasterCanvas.luminance(canvas);
      return luminance === null ? 'light' : toneFromLuminance(luminance);
    } finally {
      page.cleanup();
    }
  } catch {
    return 'light';
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
