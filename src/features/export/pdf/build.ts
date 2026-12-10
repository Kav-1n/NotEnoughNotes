/**
 * The PDF writer (B7 item 9, ADR-0005 §3, `PDF-2`): turns an `ExportPlan` into PDF bytes with `@cantoo/pdf-lib`.
 *
 * Each page is one Flate content stream in y-down note space (one `1 0 0 -1 0 H cm`), drawn in this order: paper
 * surface → background (source PDF page as an embedded form, else the custom template image, else the recorded
 * template lines) → the extended margin's divider → images (crop as a clip) → highlighters (one isolated transparency
 * group, blended per tone) → other strokes in z order → typed text. Output is deterministic: no random ids, no
 * timestamps but the plan's, so the same plan gives the same bytes.
 *
 * Before any heavy work the writer checks what it cannot write itself: sources pdf-lib cannot open or decode and text
 * runs no embedded font covers. It then answers `needs`, the main thread renders those with pdf.js or a canvas and
 * sends the plan again with the rasters. Worker code: no DOM.
 */
import { PDFDocument } from '@cantoo/pdf-lib';
import {
  EXPORT_PLAN_VERSION,
  runRasterKey,
  sourceRasterKey,
  type ExportImageItem,
  type ExportPagePlan,
  type ExportPlan,
  type ExportRaster,
  type ExportRect,
  type ExportRunRef,
  type ExportSkipped,
} from '../protocol';
import { ContentWriter, IDENTITY_MAT, frameMat, matOp, num } from './content';
import { ExportFonts, drawableText, subsetSafeFontkit } from './fonts';
import { DocResources, PageResources } from './resources';
import { embedSourcePages, loadSource, sourcePageMatrix, type EmbeddedSourcePage } from './sources';
import { decodePageStrokes, highlighterBlend, highlighterGroupContent, writePens } from './strokes';
import { writeTemplate } from './template';
import { writeTextItem, type TextContext } from './text';
// region C6
import { writeFills } from './strokes';
// endregion C6

/** Creator and Producer of every export. */
export const EXPORT_PRODUCER = 'NotEnoughNotes';

const PAPER_WHITE = '#FFFFFF';

export type BuildResult =
  | {
      readonly type: 'needs';
      readonly sources: readonly string[];
      readonly runs: readonly ExportRunRef[];
    }
  | {
      readonly type: 'done';
      readonly pdf: Uint8Array<ArrayBuffer>;
      readonly skipped: ExportSkipped;
    };

type SourcePages = ReadonlyMap<string, ReadonlyMap<number, EmbeddedSourcePage | null>>;

function rect(r: ExportRect): string {
  return `${num(r.x)} ${num(r.y)} ${num(r.w)} ${num(r.h)}`;
}

/** Draws an image XObject (unit square, y-up) stretched over `r` on the y-down page. */
function imageOp(name: string, r: ExportRect): string {
  return `q ${num(r.w, 2)} 0 0 ${num(-r.h, 2)} ${num(r.x, 2)} ${num(r.y + r.h, 2)} cm ${name} Do Q`;
}

/** Loads and embeds every source page that has no raster; the hashes pdf-lib cannot write go to `failed`. */
async function embedSources(
  doc: PDFDocument,
  plan: ExportPlan,
  rasters: ReadonlyMap<string, ExportRaster>,
): Promise<{ readonly pages: SourcePages; readonly failed: readonly string[] }> {
  const wanted = new Map<string, number[]>();
  for (const page of plan.pages) {
    const p = page.pdf;
    if (p === null || rasters.has(sourceRasterKey(p.hash, p.pageIndex, p.rotation))) continue;
    const list = wanted.get(p.hash) ?? [];
    list.push(p.pageIndex);
    wanted.set(p.hash, list);
  }
  const pages = new Map<string, ReadonlyMap<number, EmbeddedSourcePage | null>>();
  const failed: string[] = [];
  for (const source of plan.sources) {
    const indices = wanted.get(source.hash);
    if (indices === undefined || pages.has(source.hash)) continue;
    const loaded = await loadSource(source);
    if (loaded === null) {
      failed.push(source.hash);
      continue;
    }
    try {
      pages.set(
        source.hash,
        await embedSourcePages(
          doc,
          loaded,
          indices.sort((a, b) => a - b),
        ),
      );
    } catch {
      failed.push(source.hash);
    }
  }
  return { pages, failed };
}

/** Runs that neither their face nor Inter covers and that have no rasters yet. */
export function uncoveredRuns(
  plan: ExportPlan,
  fonts: ExportFonts,
  rasters: ReadonlyMap<string, ExportRaster>,
): ExportRunRef[] {
  const needs: ExportRunRef[] = [];
  plan.pages.forEach((page, p) => {
    page.texts.forEach((item, t) => {
      item.runs.forEach((run, r) => {
        if (run.boxes.length === 0) return;
        const text = drawableText(run.text) + drawableText(run.markerText ?? '');
        if ([run.fontKey, run.fallbackKey].some((key) => fonts.get(key)?.covers(text) === true))
          return;
        const ref: ExportRunRef = { page: p, text: t, run: r };
        if (run.boxes.every((_, b) => rasters.has(runRasterKey(ref, b)))) return;
        needs.push(ref);
      });
    });
  });
  return needs;
}

export function validCrop(crop: ExportRect | null): ExportRect {
  if (
    crop === null ||
    !(crop.w > 0) ||
    !(crop.h > 0) ||
    !Number.isFinite(crop.x) ||
    !Number.isFinite(crop.y)
  ) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }
  return crop;
}

/** One image item: the stored image scaled so its crop fills the frame, clipped to the frame. False when missing. */
function writeImageItem(w: ContentWriter, item: ExportImageItem, res: PageResources): boolean {
  const name = res.image(item.sha256);
  if (name === null) return false;
  const { frame } = item;
  if (!(frame.w > 0) || !(frame.h > 0)) return true;
  const crop = validCrop(item.crop);
  const fullW = frame.w / crop.w;
  const fullH = frame.h / crop.h;
  const m = frameMat(frame);
  w.save();
  if (m !== IDENTITY_MAT) w.op(matOp(m));
  w.op(`${rect(frame)} re W n`);
  w.op(
    imageOp(name, {
      x: frame.x - crop.x * fullW,
      y: frame.y - crop.y * fullH,
      w: fullW,
      h: fullH,
    }),
  );
  w.restore();
  return true;
}

/** The page background; returns the number of parts it could not draw (missing bytes). */
function writeBackground(
  w: ContentWriter,
  page: ExportPagePlan,
  res: PageResources,
  sources: SourcePages,
  rasters: ReadonlyMap<string, ExportRaster>,
): number {
  const p = page.pdf;
  if (p !== null) {
    // Source pages are printed on white whatever the paper (never inverted, like the editor).
    w.fill(PAPER_WHITE);
    w.op(`${rect(p)} re f`);
    const raster = rasters.get(sourceRasterKey(p.hash, p.pageIndex, p.rotation));
    if (raster !== undefined) {
      const name = res.raster(raster);
      if (name === '') return 1;
      w.op(imageOp(name, p));
      return 0;
    }
    const embedded = sources.get(p.hash)?.get(p.pageIndex);
    if (embedded === undefined) return 1;
    if (embedded === null) return 0;
    w.save();
    w.op(matOp(sourcePageMatrix(embedded.width, embedded.height, p.rotation, p)));
    w.op(`${res.xobject(embedded.page.ref, 'P')} Do`);
    w.restore();
    return 0;
  }
  if (page.customImage !== null) {
    const name = res.image(page.customImage.sha256);
    if (name === null) return 1;
    w.op(imageOp(name, page.customImage));
    return 0;
  }
  if (page.template !== null) writeTemplate(w, page.template, res);
  return 0;
}

/** Writes one page; returns the strokes and items it skipped. */
async function writePage(
  doc: PDFDocument,
  plan: ExportPlan,
  pageNo: number,
  shared: DocResources,
  fonts: ExportFonts,
  sources: SourcePages,
  rasters: ReadonlyMap<string, ExportRaster>,
  needs: ExportRunRef[],
): Promise<ExportSkipped> {
  const page = plan.pages[pageNo];
  if (page === undefined) return { strokes: 0, items: 0 };
  const style = plan.options.style;
  // C2: a selection page is its crop box: the page size, the transform, a clip and the surface follow the box.
  const box: ExportRect = page.crop ?? { x: 0, y: 0, w: page.width, h: page.height };
  const pdfPage = doc.addPage([box.w, box.h]);
  const res = new PageResources(pdfPage, shared);
  const w = new ContentWriter();
  let items = page.skippedItems;

  w.save();
  w.op(`1 0 0 -1 ${num(-box.x, 2)} ${num(box.y + box.h, 2)} cm`);
  if (page.crop != null) w.op(`${rect(box)} re W n`);
  // Everything before the pens draws at full opacity: every ExtGState change until then sits inside q … Q.
  w.fill(page.surface);
  w.op(`${rect(box)} re f`);
  items += writeBackground(w, page, res, sources, rasters);
  if (page.divider !== null) writeTemplate(w, page.divider, res);
  for (const image of page.images) if (!writeImageItem(w, image, res)) items++;

  const { strokes, skipped } = decodePageStrokes(page);
  // region C6
  writeFills(w, strokes, page, style, res);
  // endregion C6
  const highlighters = highlighterGroupContent(strokes, page, style);
  if (highlighters !== null) {
    const group = doc.context.flateStream(highlighters, {
      Type: 'XObject',
      Subtype: 'Form',
      FormType: 1,
      BBox: [box.x, box.y, box.x + box.w, box.y + box.h],
      Group: { Type: 'Group', S: 'Transparency', I: true, K: false },
      Resources: {},
    });
    const name = res.xobject(doc.context.register(group), 'Hl');
    const blend = highlighterBlend(page.tone, style);
    w.save();
    w.gs(res.blend(blend.mode, blend.alpha));
    w.op(`${name} Do`);
    w.restore();
  }
  writePens(w, strokes, page, style, res);

  const ctx: TextContext = {
    doc,
    page: pdfPage,
    pageHeight: box.y + box.h,
    cropOriginX: box.x,
    fonts,
    rasters,
    resources: res,
    needs,
  };
  for (let t = 0; t < page.texts.length; t++) {
    const item = page.texts[t];
    if (item !== undefined) await writeTextItem(w, item, pageNo, t, ctx);
  }
  w.restore();

  const content = doc.context.flateStream(w.bytes(), {});
  pdfPage.node.addContentStream(doc.context.register(content));
  return { strokes: skipped, items };
}

/** The bytes as a view of their own whole buffer (transferable without copying anything else). */
function ownBuffer(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (
    bytes.byteOffset === 0 &&
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes as Uint8Array<ArrayBuffer>;
  }
  return bytes.slice();
}

/**
 * Builds the PDF for `plan`, or reports what the main thread must rasterise first. `onProgress` reports pages
 * written; saving (font subsets, compression) follows the last page.
 */
export async function buildPdf(
  plan: ExportPlan,
  onProgress?: (done: number, total: number) => void,
): Promise<BuildResult> {
  if ((plan.v as number) !== EXPORT_PLAN_VERSION) {
    throw new Error(`Unsupported export plan version ${String(plan.v)}`);
  }
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(subsetSafeFontkit);
  const rasters = new Map(plan.rasters.map((r) => [r.key, r] as const));
  const fonts = new ExportFonts(doc, new Map(plan.fonts.map((f) => [f.key, f.bytes] as const)));

  const sources = await embedSources(doc, plan, rasters);
  const runs = uncoveredRuns(plan, fonts, rasters);
  if (sources.failed.length > 0 || runs.length > 0) {
    return { type: 'needs', sources: sources.failed, runs };
  }

  const created = new Date(plan.meta.createdAtMs);
  doc.setTitle(plan.meta.title, { showInWindowTitleBar: true });
  doc.setCreator(EXPORT_PRODUCER);
  doc.setProducer(EXPORT_PRODUCER);
  doc.setCreationDate(created);
  doc.setModificationDate(created);

  const shared = new DocResources(doc);
  for (const image of plan.images) {
    if (shared.images.has(image.sha256)) continue;
    try {
      shared.images.set(
        image.sha256,
        image.mime === 'image/jpeg'
          ? await doc.embedJpg(image.bytes)
          : await doc.embedPng(image.bytes),
      );
    } catch {
      // Unreadable bytes: the items that show this image are skipped and counted.
    }
  }
  for (const raster of plan.rasters) {
    try {
      shared.rasters.set(raster.key, await doc.embedPng(raster.png));
    } catch {
      // A broken raster leaves its part out (counted where it is drawn).
    }
  }

  let strokes = 0;
  let items = 0;
  const late: ExportRunRef[] = [];
  for (let p = 0; p < plan.pages.length; p++) {
    const skipped = await writePage(doc, plan, p, shared, fonts, sources.pages, rasters, late);
    strokes += skipped.strokes;
    items += skipped.items;
    onProgress?.(p + 1, plan.pages.length);
  }
  // Coverage was checked up front; this only guards against a font that embeds differently than it parsed.
  if (late.length > 0) return { type: 'needs', sources: [], runs: late };

  const pdf = await doc.save({
    useObjectStreams: true,
    addDefaultPage: false,
    objectsPerTick: Infinity,
  });
  return { type: 'done', pdf: ownBuffer(pdf), skipped: { strokes, items } };
}
