/**
 * One notebook's PDF export on the main thread (B7 items 9 to 11), shared by the sheet and the PDF backups: the plan,
 * the worker round trips and the named file. A lazy chunk: it reaches pdf.js (tones, rasters) through the pdf
 * feature's index, never pdf-lib or fontkit, which stay in the `export` worker.
 */
import { renderPdfPagesForExport } from '@/features/pdf';
import type { Clock } from '@/lib/clock';
import { t } from '@/ui/strings';
import { isAbortError, runPdfExport, runSvgExport, type ExportWorkerPort } from './client';
import { exportFileName } from './filename';
import { createFontFiles, type FontFiles } from './fontFiles';
import { buildExportPlan, type ExportPlanServices, type RequestBlob } from './plan';
import {
  SELECTION_EXPORT_TIMEOUT_MS,
  TEMPLATE_OP,
  TEMPLATE_OP_SIZE,
  type ExportOptions,
  type ExportPlan,
  type ExportSelection,
  type ExportTemplateOps,
} from './protocol';
import type { ReadyFile } from './state';
import { SVG_MIME_TYPE } from './svg/mimeType';

export const PDF_MIME_TYPE = 'application/pdf';
export const PNG_MIME_TYPE = 'image/png';
/** The engine's largest canvas side (`MAX_CANVAS_SIDE_PX`): the PNG drops to 1× when 2× would pass it. */
const MAX_CANVAS_SIDE_PX = 4096;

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

export type SelectionFormat = 'png' | 'svg' | 'pdf';
/** `SelectionApi.renderSelection`: the ids on a transparent page-sized canvas at `scale` px per pt, as PNG. */
export type RenderSelection = (ids: readonly string[], scale: number) => Promise<Blob>;

export interface SelectionExportDeps extends NotebookPdfDeps {
  /** Test seams. */
  readonly runSvg?: typeof runSvgExport | undefined;
  readonly rasterSources?: typeof renderPdfPagesForExport | undefined;
}

export interface SelectionExportRequest {
  readonly notebookId: string;
  readonly selection: ExportSelection;
  readonly format: SelectionFormat;
  /** PNG always takes the print look (white paper, light-paper ink); only its `includeLines` is used. */
  readonly options: ExportOptions;
  readonly renderSelection: RenderSelection;
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?: ((done: number, total: number) => void) | undefined;
  /** Test seam (default `SELECTION_EXPORT_TIMEOUT_MS`). */
  readonly timeoutMs?: number | undefined;
}

export interface SelectionExport {
  readonly title: string;
  readonly file: ReadyFile;
  /** Strokes and items left out (missing or unreadable). */
  readonly skipped: number;
}

function loadBitmap(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob);
}

/** Replays recorded template lines on a canvas in note pt (the PNG's paper lines; the SVG and PDF write them). */
function drawTemplate(ctx: CanvasRenderingContext2D, template: ExportTemplateOps): void {
  const { ops, colors } = template;
  for (let i = 0; i < ops.length;) {
    const at = i;
    const code = ops[at] ?? 0;
    const size = TEMPLATE_OP_SIZE[code] ?? 0;
    if (size === 0 || at + size > ops.length) break;
    i += size;
    const a = (k: number): number => ops[at + 3 + k] ?? 0;
    const color = colors[ops[at + 1] ?? 0] ?? '#000000';
    ctx.globalAlpha = ops[at + 2] ?? 1;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = a(4);
    ctx.lineCap = 'butt';
    ctx.setLineDash(code === TEMPLATE_OP.dashLine ? [a(5), a(6)] : []);
    ctx.beginPath();
    if (code === TEMPLATE_OP.rect) ctx.fillRect(a(0), a(1), a(2), a(3));
    else if (code === TEMPLATE_OP.strokeRect) ctx.strokeRect(a(0), a(1), a(2), a(3));
    else if (code === TEMPLATE_OP.circle) {
      ctx.arc(a(0), a(1), a(2), 0, 2 * Math.PI);
      ctx.fill();
    } else {
      ctx.moveTo(a(0), a(1));
      ctx.lineTo(a(2), a(3));
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
}

/**
 * The selection's PNG (C2 deliverable 6): the engine's own render of the ids (`renderSelection`) at 2× (1× when 2×
 * would pass the canvas limit), cropped to the plan's box over white paper and, with `includeLines`, the page's
 * source PDF page, custom template image or template lines and the divider. The canvas is released when encoded.
 */
async function selectionPng(
  plan: ExportPlan,
  request: SelectionExportRequest,
  signal: AbortSignal,
  rasterSources: typeof renderPdfPagesForExport,
): Promise<Blob> {
  const page = plan.pages[0];
  if (page === undefined) throw new Error('The selection has no page');
  const box = page.crop ?? { x: 0, y: 0, w: page.width, h: page.height };
  const scale = Math.max(page.width, page.height) * 2 > MAX_CANVAS_SIDE_PX ? 1 : 2;
  const { selection } = request;
  const art = await loadBitmap(
    await request.renderSelection([...selection.strokeIds, ...selection.itemIds], scale),
  );
  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.max(1, Math.round(box.w * scale));
    canvas.height = Math.max(1, Math.round(box.h * scale));
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new Error('The PNG export needs a 2D canvas');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
    const drawBlob = async (blob: Blob, r: { x: number; y: number; w: number; h: number }) => {
      const bitmap = await loadBitmap(blob);
      ctx.drawImage(bitmap, r.x, r.y, r.w, r.h);
      bitmap.close();
    };
    const pdf = page.pdf;
    const source = pdf === null ? undefined : plan.sources.find((s) => s.hash === pdf.hash);
    if (pdf !== null && source !== undefined) {
      ctx.fillRect(pdf.x, pdf.y, pdf.w, pdf.h);
      try {
        const [raster] = await rasterSources(
          source.bytes,
          [{ pageIndex: pdf.pageIndex, rotation: pdf.rotation }],
          { password: source.password, signal, dpi: 72 * scale },
        );
        if (raster !== undefined)
          await drawBlob(new Blob([raster.png], { type: PNG_MIME_TYPE }), pdf);
      } catch (error) {
        // A source page that cannot be drawn leaves white paper, as the PDF's raster fallback does.
        if (isAbortError(error)) throw error;
      }
    } else if (page.customImage !== null) {
      const image = plan.images.find((i) => i.sha256 === page.customImage?.sha256);
      if (image !== undefined)
        await drawBlob(new Blob([image.bytes], { type: image.mime }), page.customImage);
    } else if (page.template !== null) {
      drawTemplate(ctx, page.template);
    }
    if (page.divider !== null) drawTemplate(ctx, page.divider);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const kx = art.width / page.width;
    const ky = art.height / page.height;
    ctx.drawImage(
      art,
      box.x * kx,
      box.y * ky,
      box.w * kx,
      box.h * ky,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob === null) reject(new Error('PNG encode failed'));
        else resolve(blob);
      }, PNG_MIME_TYPE);
    });
  } finally {
    art.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Exports a selection (C2) as one PNG, SVG or PDF file named `<title> – <yyyy-mm-dd>.<format>`, cropped to the
 * selection bounds plus the margin. Rejects with `ExportCapError` over a cap, with `AbortError` on `signal`, and with
 * an `Error` past `SELECTION_EXPORT_TIMEOUT_MS` (the plan stops and the worker is terminated).
 */
export async function exportSelection(
  deps: SelectionExportDeps,
  request: SelectionExportRequest,
): Promise<SelectionExport> {
  const createdAtMs = deps.services.clock.now();
  const { format } = request;
  const options: ExportOptions =
    format === 'png'
      ? { style: 'print', includeLines: request.options.includeLines }
      : request.options;
  const controller = new AbortController();
  const stop = (): void => {
    controller.abort();
  };
  request.signal?.addEventListener('abort', stop, { once: true });
  if (request.signal?.aborted === true) stop();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('The selection export ran out of time'));
      stop();
    }, request.timeoutMs ?? SELECTION_EXPORT_TIMEOUT_MS);
  });
  const signal = controller.signal;
  const work = async (): Promise<SelectionExport> => {
    const { plan } = await (deps.build ?? buildExportPlan)(
      {
        services: deps.services,
        fonts: deps.fonts ?? exportFonts(),
        requestBlob: deps.requestBlob,
      },
      {
        notebookId: request.notebookId,
        pageIds: null,
        selection: request.selection,
        options,
        createdAtMs,
        signal,
      },
    );
    const page = plan.pages[0];
    if (page === undefined) throw new Error('The selection’s page is not in the notebook');
    request.onProgress?.(0, 1);
    let blob: Blob;
    let skipped = page.skippedItems;
    if (format === 'png') {
      blob = await selectionPng(
        plan,
        request,
        signal,
        deps.rasterSources ?? renderPdfPagesForExport,
      );
    } else {
      const run = { createWorker: deps.createWorker, plan, signal };
      const result =
        format === 'svg'
          ? await (deps.runSvg ?? runSvgExport)(run)
          : await (deps.run ?? runPdfExport)(run);
      const bytes = 'svg' in result ? result.svg : result.pdf;
      blob = new Blob([bytes], { type: format === 'svg' ? SVG_MIME_TYPE : PDF_MIME_TYPE });
      skipped = result.skipped.strokes + result.skipped.items;
    }
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    request.onProgress?.(1, 1);
    const title = plan.meta.title;
    return {
      title,
      file: { name: exportFileName(title, createdAtMs, t('library.untitled'), format), blob },
      skipped,
    };
  };
  const job = work();
  // After the deadline (or a cancel) the job's own rejection has no reader.
  job.catch(() => undefined);
  try {
    return await Promise.race([job, deadline]);
  } finally {
    clearTimeout(timer);
    request.signal?.removeEventListener('abort', stop);
  }
}
