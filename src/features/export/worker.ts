/**
 * The `export` worker's handler (B7 item 9, ARCH §7.8): builds the PDF for one `ExportPlan` and posts progress, a
 * `needs` answer (with the plan's buffers handed back) or the finished bytes. `src/workers/export.ts` is the thin
 * worker entry; this graph is DOM-free and loads `@cantoo/pdf-lib` and `@pdf-lib/fontkit` only inside the worker
 * chunk (ADR-0005 §3).
 */
import { buildPdf } from './pdf/build';
import { buildSvg } from './svg/build';
// region C6b
import { loadArrowKit, needsArrowKit } from '@/ink';
import { decodePageStrokes } from './pdf/strokes';
// endregion C6b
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
  // region C6b
  // A dashed or dotted arrow draws its heads whole with the arrow kit (T14m), a chunk precached with this worker. If
  // it cannot load, a plan holding a dashed or dotted polyline fails rather than ship dashed heads; others build.
  if (
    (await loadArrowKit()) === null &&
    plan.pages.some((page) => decodePageStrokes(page).strokes.some((s) => needsArrowKit(s)))
  ) {
    throw new Error('Arrow kit unavailable');
  }
  // endregion C6b
  const onProgress = (done: number, total: number): void => {
    post({ type: 'progress', done, total }, []);
  };
  const result = await (type === EXPORT_BUILD_SVG_REQUEST ? buildSvg : buildPdf)(plan, onProgress);
  if (result.type === 'needs') {
    post({ ...result, plan }, planTransferables(plan));
    return;
  }
  post(result, ['svg' in result ? result.svg.buffer : result.pdf.buffer]);
}
