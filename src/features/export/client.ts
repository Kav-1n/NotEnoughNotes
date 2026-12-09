/**
 * The export worker client (B7 item 9, ARCH §7.8): sends a plan to a fresh `export` worker, answers its `needs` with
 * rasters made on the main thread (pdf.js renders of source pages pdf-lib cannot read, 300 dpi canvas renders of text
 * runs no embedded font covers) and resolves with the PDF bytes. One worker per export: it is terminated when the
 * export finishes, fails or is cancelled. Main thread.
 */
import { renderPdfPagesForExport } from '@/features/pdf';
import { cssFontOf } from './fontFiles';
import {
  EXPORT_BUILD_REQUEST,
  EXPORT_BUILD_SVG_REQUEST,
  planTransferables,
  runRasterKey,
  sourceRasterKey,
  type ExportPagePlan,
  type ExportPlan,
  type ExportRaster,
  type ExportRect,
  type ExportRunRef,
  type ExportSkipped,
  type ExportTextRun,
  type ExportWorkerResult,
} from './protocol';
import { splitRunText } from './textSplit';

/** Resolution of text runs no embedded font covers. */
export const EXPORT_TEXT_RASTER_DPI = 300;
/** Rounds of `needs` answers before the export gives up (one is enough unless a font embeds differently). */
export const MAX_NEEDS_ROUNDS = 3;
const MAX_RASTER_SIDE_PX = 8192;

/** The part of `Worker` the client uses (a test seam). */
export interface ExportWorkerPort {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
  terminate(): void;
}

export type RasterSources = typeof renderPdfPagesForExport;
/** Renders one box of a run (`part` is the text that falls in it); null when the canvas cannot. */
export type RasterRunBox = (
  run: ExportTextRun,
  box: ExportRect,
  part: string,
) => Promise<{
  readonly png: Uint8Array<ArrayBuffer>;
  readonly widthPx: number;
  readonly heightPx: number;
} | null>;
/** The advance width of `text` in pt for a run (`splitRunText`'s measure). */
export type MeasureRun = (run: ExportTextRun, text: string) => number;

export interface RunPdfExportOptions {
  readonly createWorker: () => ExportWorkerPort;
  readonly plan: ExportPlan;
  readonly signal?: AbortSignal | undefined;
  /** Pages written by the worker (restarts at 0 after a `needs` round). */
  readonly onProgress?: ((done: number, total: number) => void) | undefined;
  readonly rasterSources?: RasterSources | undefined;
  readonly rasterRunBox?: RasterRunBox | undefined;
  readonly measureRun?: MeasureRun | undefined;
}

export interface PdfExportResult {
  readonly pdf: Uint8Array<ArrayBuffer>;
  readonly skipped: ExportSkipped;
}

/** C2: a selection's SVG document (UTF-8). */
export interface SvgExportResult {
  readonly svg: Uint8Array<ArrayBuffer>;
  readonly skipped: ExportSkipped;
}

type Answer = Exclude<ExportWorkerResult, { readonly type: 'progress' }>;
type Done = Extract<Answer, { readonly type: 'done' }>;

function abortError(): DOMException {
  return new DOMException('Export cancelled', 'AbortError');
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function isResponse(
  data: unknown,
): data is
  { id: string; ok: true; result: ExportWorkerResult } | { id: string; ok: false; error: string } {
  if (typeof data !== 'object' || data === null) return false;
  const r = data as Record<string, unknown>;
  return typeof r.id === 'string' && typeof r.ok === 'boolean';
}

/** One build request: resolves with the worker's `needs` or `done` answer. */
function buildOnce(
  worker: ExportWorkerPort,
  type: string,
  id: string,
  plan: ExportPlan,
  signal: AbortSignal | undefined,
  onProgress: ((done: number, total: number) => void) | undefined,
): Promise<Answer> {
  return new Promise<Answer>((resolve, reject) => {
    const onAbort = (): void => {
      done();
      reject(abortError());
    };
    function done(): void {
      worker.onmessage = null;
      worker.onerror = null;
      signal?.removeEventListener('abort', onAbort);
    }
    worker.onmessage = (event) => {
      const data = event.data;
      if (!isResponse(data) || data.id !== id) return;
      if (!data.ok) {
        done();
        reject(new Error(data.error));
        return;
      }
      if (data.result.type === 'progress') {
        onProgress?.(data.result.done, data.result.total);
        return;
      }
      done();
      resolve(data.result);
    };
    worker.onerror = (event) => {
      done();
      reject(new Error(event.message || 'export worker failed'));
    };
    if (signal?.aborted === true) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.postMessage({ id, type, payload: plan }, planTransferables(plan));
  });
}

function rgba(color: ExportTextRun['color']): string {
  const hex = color.rgb.replace('#', '');
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${String(r)}, ${String(g)}, ${String(b)}, ${String(color.alpha)})`;
}

let measureCanvas: HTMLCanvasElement | null = null;

function measureContext(): CanvasRenderingContext2D | null {
  measureCanvas ??= document.createElement('canvas');
  return measureCanvas.getContext('2d');
}

/** Canvas advance width in pt (a font of `sizePt` px measures in pt). */
export const canvasMeasureRun: MeasureRun = (run, text) => {
  const ctx = measureContext();
  if (ctx === null) return text.length * run.sizePt * 0.5;
  ctx.font = cssFontOf(run.fontKey, run.sizePt);
  return ctx.measureText(text).width;
};

function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(new Error('PNG encode failed'));
        return;
      }
      blob.arrayBuffer().then((buffer) => {
        resolve(new Uint8Array(buffer));
      }, reject);
    }, 'image/png');
  });
}

/** A 300 dpi canvas render of one box: the run's text in its colour on a transparent ground, baseline as in B5. */
export const canvasRasterRunBox: RasterRunBox = async (run, box, part) => {
  const scale = EXPORT_TEXT_RASTER_DPI / 72;
  const blank = part.trim().length === 0;
  const widthPx = blank ? 1 : Math.min(MAX_RASTER_SIDE_PX, Math.max(1, Math.ceil(box.w * scale)));
  const heightPx = blank ? 1 : Math.min(MAX_RASTER_SIDE_PX, Math.max(1, Math.ceil(box.h * scale)));
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  try {
    const ctx = canvas.getContext('2d');
    if (ctx === null) return null;
    if (!blank) {
      const font = cssFontOf(run.fontKey, run.sizePt);
      try {
        await document.fonts.load(font, part);
      } catch {
        // The system fallback draws what the face cannot.
      }
      ctx.scale(widthPx / Math.max(box.w, 1e-6), heightPx / Math.max(box.h, 1e-6));
      ctx.font = font;
      ctx.fillStyle = rgba(run.color);
      ctx.textBaseline = 'alphabetic';
      const metrics = ctx.measureText(part);
      const ascent = metrics.fontBoundingBoxAscent || run.sizePt * 0.8;
      const descent = metrics.fontBoundingBoxDescent || run.sizePt * 0.2;
      ctx.fillText(part, 0, (box.h - (ascent + descent)) / 2 + ascent);
    }
    return { png: await canvasPng(canvas), widthPx, heightPx };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
};

/** Leaves a source page out of the plan (its bytes are unreadable here too) and counts it. */
function dropPdf(page: ExportPagePlan): ExportPagePlan {
  return { ...page, pdf: null, skippedItems: page.skippedItems + 1 };
}

interface NeedsDeps {
  readonly rasterSources: RasterSources;
  readonly rasterRunBox: RasterRunBox;
  readonly measureRun: MeasureRun;
  readonly signal: AbortSignal | undefined;
}

async function rasterSource(
  plan: ExportPlan,
  hash: string,
  deps: NeedsDeps,
): Promise<{ readonly rasters: ExportRaster[]; readonly failed: ReadonlySet<string> }> {
  const source = plan.sources.find((s) => s.hash === hash);
  const requests = new Map<string, { pageIndex: number; rotation: number }>();
  for (const page of plan.pages) {
    const p = page.pdf;
    if (p?.hash !== hash) continue;
    requests.set(sourceRasterKey(hash, p.pageIndex, p.rotation), {
      pageIndex: p.pageIndex,
      rotation: p.rotation,
    });
  }
  const rasters: ExportRaster[] = [];
  const failed = new Set<string>();
  if (source === undefined) {
    for (const key of requests.keys()) failed.add(key);
    return { rasters, failed };
  }
  const options = {
    password: source.password,
    ...(deps.signal === undefined ? {} : { signal: deps.signal }),
  };
  const add = (pages: Awaited<ReturnType<RasterSources>>): void => {
    for (const r of pages) {
      rasters.push({
        key: sourceRasterKey(hash, r.pageIndex, r.rotation),
        png: r.png,
        widthPx: r.widthPx,
        heightPx: r.heightPx,
      });
    }
  };
  try {
    add(await deps.rasterSources(source.bytes, [...requests.values()], options));
  } catch (error) {
    if (isAbortError(error)) throw error;
    // One bad page must not cost the others: retry page by page.
    for (const [key, request] of requests) {
      try {
        add(await deps.rasterSources(source.bytes, [request], options));
      } catch (inner) {
        if (isAbortError(inner)) throw inner;
        failed.add(key);
      }
    }
  }
  return { rasters, failed };
}

async function rasterRun(
  plan: ExportPlan,
  ref: ExportRunRef,
  deps: NeedsDeps,
): Promise<ExportRaster[]> {
  const run = plan.pages[ref.page]?.texts[ref.text]?.runs[ref.run];
  if (run === undefined) return [];
  const parts = splitRunText(
    run.text,
    run.boxes.map((b) => b.w),
    (s) => deps.measureRun(run, s),
  );
  const out: ExportRaster[] = [];
  for (let b = 0; b < run.boxes.length; b++) {
    const box = run.boxes[b];
    if (box === undefined) continue;
    if (deps.signal?.aborted === true) throw abortError();
    const raster = await deps.rasterRunBox(run, box, parts[b] ?? '');
    // Without a canvas the box stays empty rather than blocking the export: a transparent 1 px image.
    out.push({ key: runRasterKey(ref, b), ...(raster ?? blankRaster()) });
  }
  return out;
}

/** A 1×1 transparent PNG. */
const BLANK_PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

function blankRaster(): Omit<ExportRaster, 'key'> {
  return { png: BLANK_PNG.slice(), widthPx: 1, heightPx: 1 };
}

/** Adds the rasters the worker asked for; source pages that cannot be rendered either are left out and counted. */
async function answerNeeds(
  plan: ExportPlan,
  sources: readonly string[],
  runs: readonly ExportRunRef[],
  deps: NeedsDeps,
): Promise<ExportPlan> {
  const rasters: ExportRaster[] = [];
  const failed = new Set<string>();
  for (const hash of new Set(sources)) {
    const result = await rasterSource(plan, hash, deps);
    rasters.push(...result.rasters);
    for (const key of result.failed) failed.add(key);
  }
  for (const ref of runs) rasters.push(...(await rasterRun(plan, ref, deps)));
  const pages =
    failed.size === 0
      ? plan.pages
      : plan.pages.map((page) => {
          const p = page.pdf;
          return p !== null && failed.has(sourceRasterKey(p.hash, p.pageIndex, p.rotation))
            ? dropPdf(page)
            : page;
        });
  return { ...plan, pages, rasters: [...plan.rasters, ...rasters] };
}

/** One export in a fresh worker: builds, answers `needs` and resolves with the worker's `done` answer. */
async function runExport(options: RunPdfExportOptions, type: string): Promise<Done> {
  const { signal } = options;
  if (signal?.aborted === true) throw abortError();
  const deps: NeedsDeps = {
    rasterSources: options.rasterSources ?? renderPdfPagesForExport,
    rasterRunBox: options.rasterRunBox ?? canvasRasterRunBox,
    measureRun: options.measureRun ?? canvasMeasureRun,
    signal,
  };
  const worker = options.createWorker();
  try {
    let plan = options.plan;
    for (let round = 0; ; round++) {
      const answer = await buildOnce(
        worker,
        type,
        `export-${String(round)}`,
        plan,
        signal,
        options.onProgress,
      );
      if (answer.type === 'done') return answer;
      if (round >= MAX_NEEDS_ROUNDS) throw new Error('The export worker kept asking for rasters');
      plan = await answerNeeds(answer.plan, answer.sources, answer.runs, deps);
    }
  } finally {
    worker.terminate();
  }
}

/**
 * Builds the PDF of `plan` in a fresh worker. Rejects with an `AbortError` when `signal` aborts and with an `Error`
 * when the worker fails; the worker is terminated either way.
 */
export async function runPdfExport(options: RunPdfExportOptions): Promise<PdfExportResult> {
  const answer = await runExport(options, EXPORT_BUILD_REQUEST);
  if (!('pdf' in answer)) throw new Error('The export worker did not answer with a PDF');
  return { pdf: answer.pdf, skipped: answer.skipped };
}

/** C2: builds the SVG of a one-page selection `plan` in a fresh worker, like `runPdfExport`. */
export async function runSvgExport(options: RunPdfExportOptions): Promise<SvgExportResult> {
  const answer = await runExport(options, EXPORT_BUILD_SVG_REQUEST);
  if (!('svg' in answer)) throw new Error('The export worker did not answer with an SVG');
  return { svg: answer.svg, skipped: answer.skipped };
}
