/**
 * Source PDF pages in the export (B7 item 9, ADR-0005 §3): each source loads once with `PDFDocument.load(bytes,
 * { password })` (the session password; never stored), printable annotation appearances are flattened into their page,
 * and the pages are embedded as form XObjects over the visible box (CropBox ∩ MediaBox), so the original content and
 * text stay vector and selectable. The writer draws them with the stored absolute rotation into the page's base region.
 * Sources pdf-lib cannot open are reported, and the main thread rasterises their pages with pdf.js. Worker code.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  ParseSpeeds,
  type PDFEmbeddedPage,
  type PDFPage,
} from '@cantoo/pdf-lib';
import type { ExportPdfPlacement, ExportSource } from '../protocol';
import { applyMat, mulMat, num, type Mat } from './content';

/** Annotation flags (PDF 32000-1 §12.5.3). */
const FLAG_HIDDEN = 2;
const FLAG_PRINT = 4;

export interface ViewBox {
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly top: number;
}

export async function loadSource(source: ExportSource): Promise<PDFDocument | null> {
  try {
    return await PDFDocument.load(source.bytes, {
      password: source.password ?? '',
      parseSpeed: ParseSpeeds.Fastest,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
  } catch {
    return null;
  }
}

function normBox(box: { x: number; y: number; width: number; height: number }): ViewBox {
  const x2 = box.x + box.width;
  const y2 = box.y + box.height;
  return {
    left: Math.min(box.x, x2),
    bottom: Math.min(box.y, y2),
    right: Math.max(box.x, x2),
    top: Math.max(box.y, y2),
  };
}

/** The visible box: CropBox ∩ MediaBox, normalised, as pdf.js's `view` (the MediaBox when they do not overlap). */
export function viewBoxOf(page: PDFPage): ViewBox {
  const media = normBox(page.getMediaBox());
  const crop = normBox(page.getCropBox());
  const box = {
    left: Math.max(media.left, crop.left),
    bottom: Math.max(media.bottom, crop.bottom),
    right: Math.min(media.right, crop.right),
    top: Math.min(media.top, crop.top),
  };
  return box.right > box.left && box.top > box.bottom ? box : media;
}

function numbers(array: PDFArray | undefined, count: number): number[] | null {
  if (array === undefined || array.size() < count) return null;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const value = array.lookup(i);
    if (!(value instanceof PDFNumber)) return null;
    out.push(value.asNumber());
  }
  return out;
}

function lookupDict(dict: PDFDict, key: string): PDFDict | undefined {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFDict ? value : undefined;
}

/**
 * Draws the printable, visible annotation appearances (`/AP /N`, picked by `/AS` for state dictionaries) into the
 * page content, then removes `/Annots` so nothing interactive (or a widget's `/Parent` chain) follows the page.
 */
export function flattenAnnotations(doc: PDFDocument, page: PDFPage): number {
  const annots = page.node.Annots();
  if (annots === undefined) return 0;
  const ops: string[] = [];
  for (let i = 0; i < annots.size(); i++) {
    try {
      const annot = annots.lookup(i);
      if (!(annot instanceof PDFDict)) continue;
      const subtype = annot.lookup(PDFName.of('Subtype'));
      if (subtype instanceof PDFName && subtype.asString() === '/Popup') continue;
      const flags = annot.lookup(PDFName.of('F'));
      const f = flags instanceof PDFNumber ? flags.asNumber() : 0;
      if ((f & FLAG_HIDDEN) !== 0 || (f & FLAG_PRINT) === 0) continue;
      const ap = lookupDict(annot, 'AP');
      if (ap === undefined) continue;
      let ref = ap.get(PDFName.of('N'));
      const normal = ap.lookup(PDFName.of('N'));
      if (normal instanceof PDFDict && !(normal instanceof PDFStream)) {
        const state = annot.lookup(PDFName.of('AS'));
        if (!(state instanceof PDFName)) continue;
        ref = normal.get(state);
      }
      if (!(ref instanceof PDFRef)) continue;
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFStream)) continue;
      const rect = numbers(annot.lookupMaybe(PDFName.of('Rect'), PDFArray), 4);
      const bbox = numbers(stream.dict.lookupMaybe(PDFName.of('BBox'), PDFArray), 4);
      if (rect === null || bbox === null) continue;
      const m = numbers(stream.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray), 6) ?? [
        1, 0, 0, 1, 0, 0,
      ];
      const matrix = m as unknown as Mat;
      const corners = [
        applyMat(matrix, bbox[0] ?? 0, bbox[1] ?? 0),
        applyMat(matrix, bbox[2] ?? 0, bbox[1] ?? 0),
        applyMat(matrix, bbox[0] ?? 0, bbox[3] ?? 0),
        applyMat(matrix, bbox[2] ?? 0, bbox[3] ?? 0),
      ];
      const bx1 = Math.min(...corners.map((c) => c[0]));
      const by1 = Math.min(...corners.map((c) => c[1]));
      const bx2 = Math.max(...corners.map((c) => c[0]));
      const by2 = Math.max(...corners.map((c) => c[1]));
      const rx1 = Math.min(rect[0] ?? 0, rect[2] ?? 0);
      const ry1 = Math.min(rect[1] ?? 0, rect[3] ?? 0);
      const rx2 = Math.max(rect[0] ?? 0, rect[2] ?? 0);
      const ry2 = Math.max(rect[1] ?? 0, rect[3] ?? 0);
      if (bx2 - bx1 <= 0 || by2 - by1 <= 0) continue;
      const sx = (rx2 - rx1) / (bx2 - bx1);
      const sy = (ry2 - ry1) / (by2 - by1);
      const name = page.node.newXObject('NenAnnot', ref).asString();
      ops.push(
        `q ${num(sx, 5)} 0 0 ${num(sy, 5)} ${num(rx1 - sx * bx1, 3)} ${num(ry1 - sy * by1, 3)} cm ${name} Do Q`,
      );
    } catch {
      // A malformed annotation is left out.
    }
  }
  if (ops.length > 0) {
    // `newXObject` normalised the page, which wrapped its content in q … Q; the appearances draw after it.
    const stream = doc.context.flateStream(new TextEncoder().encode(ops.join('\n')), {});
    page.node.addContentStream(doc.context.register(stream));
  }
  page.node.delete(PDFName.of('Annots'));
  return ops.length;
}

export interface EmbeddedSourcePage {
  readonly page: PDFEmbeddedPage;
  /** Unrotated visible size in pt. */
  readonly width: number;
  readonly height: number;
}

/**
 * Embeds `pageIndices` (deduplicated) of a loaded source into `out` in one call (one shared object copier). A page
 * without content maps to `null` (it draws as blank paper). The form XObjects are built at once, so a content stream
 * pdf-lib cannot decode throws here, before anything is drawn; the caller then has the source rasterised and builds
 * a fresh document (a failed embed would also fail `save`).
 */
export async function embedSourcePages(
  out: PDFDocument,
  source: PDFDocument,
  pageIndices: readonly number[],
): Promise<Map<number, EmbeddedSourcePage | null>> {
  const unique = [...new Set(pageIndices)].filter(
    (i) => Number.isInteger(i) && i >= 0 && i < source.getPageCount(),
  );
  const result = new Map<number, EmbeddedSourcePage | null>();
  const indices: number[] = [];
  const pages: PDFPage[] = [];
  for (const index of unique) {
    const page = source.getPage(index);
    flattenAnnotations(source, page);
    if (page.node.Contents() === undefined) {
      result.set(index, null);
      continue;
    }
    indices.push(index);
    pages.push(page);
  }
  const boxes = pages.map(viewBoxOf);
  const embedded = await out.embedPages(pages, boxes);
  for (let k = 0; k < indices.length; k++) {
    const page = embedded[k];
    const box = boxes[k];
    const index = indices[k];
    if (page === undefined || box === undefined || index === undefined) continue;
    await page.embed();
    result.set(index, { page, width: box.right - box.left, height: box.top - box.bottom });
  }
  return result;
}

/** Normalises a rotation to 0, 90, 180 or 270. */
export function quarterTurns(rotation: number): 0 | 90 | 180 | 270 {
  const r = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  return r === 90 ? 90 : r === 180 ? 180 : r === 270 ? 270 : 0;
}

/**
 * The matrix that draws an embedded page (form space: its unrotated visible box, origin bottom-left, `w × h`) rotated
 * clockwise by `rotation` into `place` on a y-down page.
 */
export function sourcePageMatrix(
  w: number,
  h: number,
  rotation: number,
  place: Pick<ExportPdfPlacement, 'x' | 'y' | 'w' | 'h'>,
): Mat {
  const turns = quarterTurns(rotation);
  const rotate: Mat =
    turns === 90
      ? [0, -1, 1, 0, 0, w]
      : turns === 180
        ? [-1, 0, 0, -1, w, h]
        : turns === 270
          ? [0, 1, -1, 0, h, 0]
          : [1, 0, 0, 1, 0, 0];
  const rw = turns === 90 || turns === 270 ? h : w;
  const rh = turns === 90 || turns === 270 ? w : h;
  const scale: Mat = [place.w / Math.max(rw, 1e-6), 0, 0, place.h / Math.max(rh, 1e-6), 0, 0];
  // y-up region → y-down page.
  const flip: Mat = [1, 0, 0, -1, place.x, place.y + place.h];
  return mulMat(mulMat(rotate, scale), flip);
}
