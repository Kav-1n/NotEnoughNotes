/**
 * Typed text in the export (B7 item 9, ADR-0005 §3): each measured run is written at its measured boxes as real,
 * selectable text in an embedded subset of its face, else of Inter; a run neither covers is placed as the 300 dpi
 * images the main thread rendered (`ExportNeeds.runs`). Underline, strike, highlight and link annotations follow the
 * boxes. Worker code.
 */
import { PDFName, PDFString, type PDFDocument, type PDFFont, type PDFPage } from '@cantoo/pdf-lib';
import {
  runRasterKey,
  type ExportColor,
  type ExportFrame,
  type ExportRaster,
  type ExportRect,
  type ExportRunRef,
  type ExportTextItem,
  type ExportTextRun,
} from '../protocol';
import { splitRunText } from '../textSplit';
import { applyMat, frameMat, matOp, num, type ContentWriter, type Mat } from './content';
import { drawableText, type ExportFonts } from './fonts';
import type { PageResources } from './resources';

export const SAFE_LINK = /^(https?:|mailto:|tel:)/i;

export interface RunPlacement {
  readonly font: PDFFont;
  /** The font file key the run is written in (its face, else Inter). */
  readonly key: string;
  readonly parts: readonly string[];
}

export interface TextContext {
  readonly doc: PDFDocument;
  readonly page: PDFPage;
  readonly pageHeight: number;
  /** C2: the crop box's left edge in note pt (link rectangles move with it); 0 for whole pages. */
  readonly cropOriginX?: number;
  readonly fonts: ExportFonts;
  readonly rasters: ReadonlyMap<string, ExportRaster>;
  readonly resources: PageResources;
  /** Runs no font covers and that have no rasters yet. */
  readonly needs: ExportRunRef[];
}

/** The run in its face, else Inter, split over its boxes; null when neither covers it. Shared with C2's SVG. */
export async function placeRun(
  run: ExportTextRun,
  ctx: Pick<TextContext, 'fonts'>,
): Promise<RunPlacement | null> {
  const text = drawableText(run.text);
  const coverage = text + drawableText(run.markerText ?? '');
  for (const key of [run.fontKey, run.fallbackKey]) {
    const font = ctx.fonts.get(key);
    if (!font?.covers(coverage)) continue;
    const pdfFont = await font.embed();
    const widths = run.boxes.map((b) => b.w);
    const parts = splitRunText(text, widths, (s) => pdfFont.widthOfTextAtSize(s, run.sizePt));
    return { font: pdfFont, key, parts };
  }
  return null;
}

/** The frame's local (y-down) text space → page: translate to the frame, then rotate about its centre. */
export function textItemMat(frame: ExportFrame): Mat {
  const r = frameMat(frame);
  return [
    r[0],
    r[1],
    r[2],
    r[3],
    r[0] * frame.x + r[2] * frame.y + r[4],
    r[1] * frame.x + r[3] * frame.y + r[5],
  ];
}

/** What one run draws, in its frame's local pt; the PDF and C2's SVG each write these calls in their own syntax. */
export interface TextDrawer {
  /** A highlight behind one box. */
  fill(box: ExportRect, color: ExportColor): void;
  /** An underline or strike-through across `box`, `thick` pt high and centred on `y`. */
  line(box: ExportRect, y: number, thick: number, color: ExportColor): void;
  /** The main thread's raster of one box of a run no font covers. */
  raster(box: ExportRect, raster: ExportRaster): void;
  /** `value` in the placed font from (`x`, `baseline`). */
  text(x: number, baseline: number, value: string, placed: RunPlacement, run: ExportTextRun): void;
}

function decorate(d: TextDrawer, run: ExportTextRun, box: ExportRect, baseline: number): void {
  const thick = Math.max(0.5, run.sizePt * 0.06);
  if (run.underline || run.link !== null)
    d.line(box, baseline + run.sizePt * 0.12, thick, run.color);
  if (run.strike) d.line(box, baseline - run.sizePt * 0.3, thick, run.color);
}

/**
 * Draws one run through `d`: its highlights, then per box its text part in the placed font (or its raster) and its
 * underline and strike-through, then the list marker left of the first box. False, drawing nothing, when no font
 * covers the run and a raster is missing. Shared by the PDF and C2's SVG, so both place text alike.
 */
export async function drawRun(
  run: ExportTextRun,
  ref: ExportRunRef,
  ctx: Pick<TextContext, 'fonts' | 'rasters'>,
  d: TextDrawer,
): Promise<boolean> {
  const placed = await placeRun(run, ctx);
  if (placed === null && !run.boxes.every((_, b) => ctx.rasters.has(runRasterKey(ref, b))))
    return false;
  if (run.highlight !== null) for (const box of run.boxes) d.fill(box, run.highlight);
  if (placed === null) {
    run.boxes.forEach((box, b) => {
      const raster = ctx.rasters.get(runRasterKey(ref, b));
      if (raster === undefined) return;
      d.raster(box, raster);
      decorate(d, run, box, box.y + box.h * 0.8);
    });
    return true;
  }
  const ascent = placed.font.heightAtSize(run.sizePt, { descender: false });
  const contentH = placed.font.heightAtSize(run.sizePt);
  const baseline = (box: ExportRect): number => box.y + (box.h - contentH) / 2 + ascent;
  run.boxes.forEach((box, b) => {
    const part = placed.parts[b] ?? '';
    if (part.trim().length > 0) d.text(box.x, baseline(box), part, placed, run);
    decorate(d, run, box, baseline(box));
  });
  const first = run.boxes[0];
  const marker = drawableText(run.markerText ?? '');
  if (first !== undefined && marker.trim().length > 0) {
    const width = placed.font.widthOfTextAtSize(marker, run.sizePt) + run.sizePt * 0.4;
    d.text(first.x - width, baseline(first), marker, placed, run);
  }
  return true;
}

function addLink(href: string, box: ExportRect, m: Mat, ctx: TextContext): void {
  if (!SAFE_LINK.test(href)) return;
  const corners = [
    applyMat(m, box.x, box.y),
    applyMat(m, box.x + box.w, box.y),
    applyMat(m, box.x, box.y + box.h),
    applyMat(m, box.x + box.w, box.y + box.h),
  ];
  const xs = corners.map((c) => c[0] - (ctx.cropOriginX ?? 0));
  const ys = corners.map((c) => ctx.pageHeight - c[1]);
  const context = ctx.doc.context;
  const annot = context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [
      Number(num(Math.min(...xs))),
      Number(num(Math.min(...ys))),
      Number(num(Math.max(...xs))),
      Number(num(Math.max(...ys))),
    ],
    Border: [0, 0, 0],
    F: 4,
  });
  annot.set(PDFName.of('A'), context.obj({ Type: 'Action', S: 'URI', URI: PDFString.of(href) }));
  ctx.page.node.addAnnot(context.register(annot));
}

/**
 * Writes one text item into `w` (y-down note space). A run that needs rasters that are missing is listed in
 * `ctx.needs` and not drawn.
 */
export async function writeTextItem(
  w: ContentWriter,
  item: ExportTextItem,
  pageNo: number,
  textNo: number,
  ctx: TextContext,
): Promise<void> {
  const toPage = textItemMat(item.frame);
  const paint = (color: ExportColor): void => {
    w.gs(ctx.resources.alpha(color.alpha));
    w.fill(color.rgb);
  };
  const drawer: TextDrawer = {
    fill(box, color) {
      paint(color);
      w.op(`${num(box.x)} ${num(box.y)} ${num(box.w)} ${num(box.h)} re f`);
    },
    line(box, y, thick, color) {
      paint(color);
      w.op(`${num(box.x)} ${num(y - thick / 2)} ${num(box.w)} ${num(thick, 2)} re f`);
    },
    raster(box, raster) {
      const name = ctx.resources.raster(raster);
      w.gs(ctx.resources.alpha(1));
      w.op(
        `q ${num(box.w, 2)} 0 0 ${num(-box.h, 2)} ${num(box.x, 2)} ${num(box.y + box.h, 2)} cm ${name} Do Q`,
      );
    },
    text(x, baseline, value, placed, run) {
      paint(run.color);
      w.op(
        `BT ${ctx.resources.font(placed.font)} ${num(run.sizePt, 2)} Tf 1 0 0 -1 ${num(x, 2)} ${num(baseline, 2)} Tm ${placed.font
          .encodeText(value)
          .toString()} Tj ET`,
      );
    },
  };
  w.save();
  w.op(matOp(toPage));
  for (let r = 0; r < item.runs.length; r++) {
    const run = item.runs[r];
    if (run === undefined || run.boxes.length === 0) continue;
    const ref: ExportRunRef = { page: pageNo, text: textNo, run: r };
    if (!(await drawRun(run, ref, ctx, drawer))) {
      ctx.needs.push(ref);
      continue;
    }
    if (run.link !== null) for (const box of run.boxes) addLink(run.link, box, toPage, ctx);
  }
  w.restore();
}
