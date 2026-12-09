/**
 * The `export` worker's handler (B7 item 9, ARCH §7.8): builds the PDF for one `ExportPlan` and posts progress, a
 * `needs` answer (with the plan's buffers handed back) or the finished bytes. `src/workers/export.ts` is the thin
 * worker entry; this graph is DOM-free and loads `@cantoo/pdf-lib` and `@pdf-lib/fontkit` only inside the worker
 * chunk (ADR-0005 §3).
 */
import { buildPdf } from './pdf/build';
import { buildSvg } from './svg/build';
import {
  EXPORT_BUILD_REQUEST,
  EXPORT_BUILD_SVG_REQUEST,
  EXPORT_PLAN_VERSION,
  planTransferables,
  type ExportPlan,
  type ExportWorkerResult,
} from './protocol';

export { EXPORT_BUILD_REQUEST, EXPORT_BUILD_SVG_REQUEST };
export type { ExportPlan, ExportWorkerResult };

export type ExportPost = (result: ExportWorkerResult, transfer: Transferable[]) => void;

function isExportPlan(value: unknown): value is ExportPlan {
  if (typeof value !== 'object' || value === null) return false;
  const plan = value as Partial<Record<keyof ExportPlan, unknown>>;
  return (
    plan.v === EXPORT_PLAN_VERSION &&
    Array.isArray(plan.pages) &&
    Array.isArray(plan.sources) &&
    Array.isArray(plan.images) &&
    Array.isArray(plan.fonts) &&
    Array.isArray(plan.rasters) &&
    typeof plan.meta === 'object' &&
    typeof plan.options === 'object'
  );
}

/**
 * Runs one build: the PDF, or with `type` `EXPORT_BUILD_SVG_REQUEST` the SVG of a selection plan (C2). Throws on a
 * malformed plan or a writer failure (the entry posts it as an error).
 */
export async function handleExportRequest(
  payload: unknown,
  post: ExportPost,
  type: string = EXPORT_BUILD_REQUEST,
): Promise<void> {
  if (!isExportPlan(payload)) throw new Error('Malformed export plan');
  const plan = payload;
  const onProgress = (done: number, total: number): void => {
    post({ type: 'progress', done, total }, []);
  };
  if (type === EXPORT_BUILD_SVG_REQUEST) {
    const svg = await buildSvg(plan, onProgress);
    if (svg.type === 'done') {
      post({ type: 'done', svg: svg.svg, skipped: svg.skipped }, [svg.svg.buffer]);
      return;
    }
    post({ type: 'needs', sources: svg.sources, runs: svg.runs, plan }, planTransferables(plan));
    return;
  }
  const result = await buildPdf(plan, onProgress);
  if (result.type === 'needs') {
    post(
      { type: 'needs', sources: result.sources, runs: result.runs, plan },
      planTransferables(plan),
    );
    return;
  }
  post({ type: 'done', pdf: result.pdf, skipped: result.skipped }, [result.pdf.buffer]);
}
