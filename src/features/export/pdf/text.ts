/**
 * Typed text in the export (B7 item 9, ADR-0005 §3): each measured run is written at its measured boxes as real,
 * selectable text in an embedded subset of its face, else of Inter; a run neither covers is placed as the 300 dpi
 * images the main thread rendered (`ExportNeeds.runs`). Underline, strike, highlight and link annotations follow the
 * boxes. Worker code.
 */
import { PDFName, PDFString, type PDFDocument, type PDFFont, type PDFPage } from '@cantoo/pdf-lib';
import {
  runRasterKey,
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

function hasAllRasters(ref: ExportRunRef, run: ExportTextRun, ctx: TextContext): boolean {
  return run.boxes.every((_, b) => ctx.rasters.has(runRasterKey(ref, b)));
}

function boxDecorations(
  w: ContentWriter,
  run: ExportTextRun,
  box: ExportRect,
  baseline: number,
  ctx: TextContext,
): void {
  const thick = Math.max(0.5, run.sizePt * 0.06);
  const lines: number[] = [];
  if (run.underline || run.link !== null) lines.push(baseline + run.sizePt * 0.12);
  if (run.strike) lines.push(baseline - run.sizePt * 0.3);
  if (lines.length === 0) return;
  w.gs(ctx.resources.alpha(run.color.alpha));
  w.fill(run.color.rgb);
  for (const y of lines)
    w.op(`${num(box.x)} ${num(y - thick / 2)} ${num(box.w)} ${num(thick, 2)} re f`);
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
  const rot = frameMat(item.frame);
  const local: Mat = [1, 0, 0, 1, item.frame.x, item.frame.y];
  // Frame-local point → page: translate to the frame, then rotate about its centre.
  const toPage: Mat = [
    rot[0],
    rot[1],
    rot[2],
    rot[3],
    rot[0] * local[4] + rot[2] * local[5] + rot[4],
    rot[1] * local[4] + rot[3] * local[5] + rot[5],
  ];
  w.save();
  w.op(matOp(toPage));
  for (let r = 0; r < item.runs.length; r++) {
    const run = item.runs[r];
    if (run === undefined || run.boxes.length === 0) continue;
    const ref: ExportRunRef = { page: pageNo, text: textNo, run: r };
    for (const box of run.boxes) {
      if (run.highlight === null) continue;
      w.gs(ctx.resources.alpha(run.highlight.alpha));
      w.fill(run.highlight.rgb);
      w.op(`${num(box.x)} ${num(box.y)} ${num(box.w)} ${num(box.h)} re f`);
    }
    const placed = await placeRun(run, ctx);
    if (placed === null) {
      if (!hasAllRasters(ref, run, ctx)) {
        ctx.needs.push(ref);
        continue;
      }
      run.boxes.forEach((box, b) => {
        const raster = ctx.rasters.get(runRasterKey(ref, b));
        if (raster === undefined) return;
        const name = ctx.resources.raster(raster);
        w.gs(ctx.resources.alpha(1));
        w.op(
          `q ${num(box.w, 2)} 0 0 ${num(-box.h, 2)} ${num(box.x, 2)} ${num(box.y + box.h, 2)} cm ${name} Do Q`,
        );
        boxDecorations(w, run, box, box.y + box.h * 0.8, ctx);
      });
    } else {
      const fontName = ctx.resources.font(placed.font);
      const ascent = placed.font.heightAtSize(run.sizePt, { descender: false });
      const contentH = placed.font.heightAtSize(run.sizePt);
      run.boxes.forEach((box, b) => {
        const part = placed.parts[b] ?? '';
        const baseline = box.y + (box.h - contentH) / 2 + ascent;
        if (part.trim().length > 0) {
          w.gs(ctx.resources.alpha(run.color.alpha));
          w.fill(run.color.rgb);
          const size = num(run.sizePt, 2);
          w.op(
            `BT ${fontName} ${size} Tf 1 0 0 -1 ${num(box.x, 2)} ${num(baseline, 2)} Tm ${placed.font
              .encodeText(part)
              .toString()} Tj ET`,
          );
        }
        boxDecorations(w, run, box, baseline, ctx);
      });
      if (run.markerText !== null && run.markerText.length > 0) {
        const first = run.boxes[0];
        const marker = drawableText(run.markerText);
        if (first !== undefined && marker.trim().length > 0) {
          const width = placed.font.widthOfTextAtSize(marker, run.sizePt) + run.sizePt * 0.4;
          const baseline = first.y + (first.h - contentH) / 2 + ascent;
          const size = num(run.sizePt, 2);
          w.op(
            `BT ${fontName} ${size} Tf 1 0 0 -1 ${num(first.x - width, 2)} ${num(baseline, 2)} Tm ${placed.font
              .encodeText(marker)
              .toString()} Tj ET`,
          );
        }
      }
    }
    if (run.link !== null) for (const box of run.boxes) addLink(run.link, box, toPage, ctx);
  }
  w.restore();
}
