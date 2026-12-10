/**
 * The SVG writer (C2 deliverable 4): one selection page of an `ExportPlan` as a standalone UTF-8 SVG document in the
 * same note pt and the same order as the PDF (`pdf/build.ts`): paper surface → background (source PDF page raster,
 * custom template image or template lines, only with `includeLines`) → divider → images → highlighters (one group,
 * blended per tone) → other strokes in z order → typed text in its embedded WOFF faces (`@font-face`, OFL-1.1).
 *
 * Shared with the PDF so both match: strokes are `strokePaint`'s centrelines and outlines, text is placed with pdf-lib's
 * metrics of the same font files (a scratch document that is never saved), and runs no font covers or source pages
 * become the same `needs` rasters. Only allowlisted elements are written, never script, event attributes or external
 * references: notebook text goes through `escapeXml`, files through `dataUri`, links only when `SAFE_LINK` allows.
 * Worker code: no DOM.
 */
import { PDFDocument } from '@cantoo/pdf-lib';
import { TOOL } from '@/ink';
import {
  EXPORT_PLAN_VERSION,
  TEMPLATE_OP,
  forEachTemplateOp,
  sourceRasterKey,
  type ExportColor,
  type ExportPlan,
  type ExportRaster,
  type ExportRect,
  type ExportRunRef,
  type ExportSkipped,
  type ExportTemplateOps,
} from '../protocol';
import { uncoveredRuns, validCrop } from '../pdf/build';
import { IDENTITY_MAT, frameMat, num, type Mat } from '../pdf/content';
import { ExportFonts, subsetSafeFontkit } from '../pdf/fonts';
import { decodePageStrokes, exportInk, highlighterBlend, strokePaint } from '../pdf/strokes';
import { SAFE_LINK, drawRun, textItemMat } from '../pdf/text';
import { dataUri, escapeXml } from './escape';
import { svgPathData } from './paths';
// region C6
import { fillComposite, fillPolygon } from '@/ink';
// endregion C6

export type SvgBuildResult =
  | {
      readonly type: 'needs';
      readonly sources: readonly string[];
      readonly runs: readonly ExportRunRef[];
    }
  | {
      readonly type: 'done';
      readonly svg: Uint8Array<ArrayBuffer>;
      readonly skipped: ExportSkipped;
    };

const WHITE = '#FFFFFF';

/** A plan colour as written: `#RRGGBB` only (anything else would be markup), else black. */
function hex(value: string | undefined): string {
  return value !== undefined && /^#[0-9a-f]{6}$/i.test(value) ? value : '#000000';
}

/** `fill="…"` or `stroke="…"` with its opacity when below 1. */
function paint(kind: 'fill' | 'stroke', rgb: string | undefined, alpha = 1): string {
  return ` ${kind}="${hex(rgb)}"${alpha < 1 ? ` ${kind}-opacity="${num(alpha, 3)}"` : ''}`;
}

function rectAttrs(r: ExportRect): string {
  // A negative size draws nothing in SVG (PDF `re` flips it): normalise.
  const x = r.w < 0 ? r.x + r.w : r.x;
  const y = r.h < 0 ? r.y + r.h : r.y;
  return `x="${num(x, 2)}" y="${num(y, 2)}" width="${num(Math.abs(r.w), 2)}" height="${num(Math.abs(r.h), 2)}"`;
}

function image(href: string, r: ExportRect): string {
  return `<image href="${href}" ${rectAttrs(r)} preserveAspectRatio="none"/>`;
}

/** The 2 × 2 part to 5 decimals, the translation to 2. */
function matrix(m: Mat): string {
  return `matrix(${m.map((v, i) => num(v, i < 4 ? 5 : 2)).join(' ')})`;
}

/** The recorded template lines inside `box` (records outside it are left out of the file). */
function templateSvg(template: ExportTemplateOps, box: ExportRect): string {
  let out = '';
  forEachTemplateOp(template, (code, color, alpha, a) => {
    const round = code === TEMPLATE_OP.circle;
    const line = code === TEMPLATE_OP.line || code === TEMPLATE_OP.dashLine;
    // Leave out records wholly outside the box (half the line width or the radius around their geometry).
    const pad = round ? a(2) : code === TEMPLATE_OP.rect ? 0 : a(4) / 2;
    const x2 = round ? a(0) : line ? a(2) : a(0) + a(2);
    const y2 = round ? a(1) : line ? a(3) : a(1) + a(3);
    if (
      Math.max(a(0), x2) + pad < box.x ||
      Math.min(a(0), x2) - pad > box.x + box.w ||
      Math.max(a(1), y2) + pad < box.y ||
      Math.min(a(1), y2) - pad > box.y + box.h
    ) {
      return;
    }
    const r = { x: a(0), y: a(1), w: a(2), h: a(3) };
    if (code === TEMPLATE_OP.rect) out += `<rect ${rectAttrs(r)}${paint('fill', color, alpha)}/>`;
    else if (code === TEMPLATE_OP.strokeRect)
      out += `<rect ${rectAttrs(r)}${paint('stroke', color, alpha)} stroke-width="${num(a(4), 2)}"/>`;
    else if (round)
      out += `<circle cx="${num(a(0))}" cy="${num(a(1))}" r="${num(Math.max(0.005, a(2)), 2)}"${paint('fill', color, alpha)}/>`;
    else if (line) {
      const dash =
        code === TEMPLATE_OP.dashLine ? ` stroke-dasharray="${num(a(5), 2)} ${num(a(6), 2)}"` : '';
      out += `<line x1="${num(a(0))}" y1="${num(a(1))}" x2="${num(a(2))}" y2="${num(a(3))}"${paint('stroke', color, alpha)} stroke-width="${num(a(4), 2)}"${dash}/>`;
    }
  });
  return out;
}

/**
 * Writes the plan's single page as SVG, or reports the rasters the main thread must make first (`needs`, as for the
 * PDF). Throws on a plan of another version or with other than one page.
 */
export async function buildSvg(
  plan: ExportPlan,
  onProgress?: (done: number, total: number) => void,
): Promise<SvgBuildResult> {
  if ((plan.v as number) !== EXPORT_PLAN_VERSION) {
    throw new Error(`Unsupported export plan version ${String(plan.v)}`);
  }
  const page = plan.pages[0];
  if (page === undefined || plan.pages.length !== 1)
    throw new Error('An SVG export holds one page');
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(subsetSafeFontkit);
  const fontBytes = new Map(plan.fonts.map((f) => [f.key, f.bytes] as const));
  const fonts = new ExportFonts(doc, fontBytes);
  const rasters = new Map<string, ExportRaster>(plan.rasters.map((r) => [r.key, r] as const));
  const pdf = page.pdf;
  const pdfRaster =
    pdf === null ? undefined : rasters.get(sourceRasterKey(pdf.hash, pdf.pageIndex, pdf.rotation));
  const runs = uncoveredRuns(plan, fonts, rasters);
  if (runs.length > 0 || (pdf !== null && pdfRaster === undefined)) {
    return {
      type: 'needs',
      sources: pdf !== null && pdfRaster === undefined ? [pdf.hash] : [],
      runs,
    };
  }

  const style = plan.options.style;
  const box = page.crop ?? { x: 0, y: 0, w: page.width, h: page.height };
  const images = new Map(plan.images.map((i) => [i.sha256, i] as const));
  const imageUri = (sha256: string): string | null => {
    const bytes = images.get(sha256);
    return bytes === undefined ? null : dataUri(bytes.mime, bytes.bytes);
  };
  const png = (raster: ExportRaster): string => dataUri('image/png', raster.png);
  let items = page.skippedItems;
  let body = `<rect ${rectAttrs(box)}${paint('fill', page.surface)}/>`;

  if (pdf !== null && pdfRaster !== undefined) {
    // Source pages print on white whatever the paper, as in the PDF.
    body += `<rect ${rectAttrs(pdf)}${paint('fill', WHITE)}/>${image(png(pdfRaster), pdf)}`;
  } else if (page.customImage !== null) {
    const href = imageUri(page.customImage.sha256);
    if (href === null) items++;
    else body += image(href, page.customImage);
  } else if (page.template !== null) {
    body += templateSvg(page.template, box);
  }
  if (page.divider !== null) body += templateSvg(page.divider, box);

  page.images.forEach((item, n) => {
    const href = imageUri(item.sha256);
    if (href === null) {
      items++;
      return;
    }
    const { frame } = item;
    if (!(frame.w > 0) || !(frame.h > 0)) return;
    const crop = validCrop(item.crop);
    const fullW = frame.w / crop.w;
    const fullH = frame.h / crop.h;
    // Turned about the frame centre, as in the PDF.
    const m = frameMat(frame);
    body +=
      `<clipPath id="nen-i${String(n)}"><rect ${rectAttrs(frame)}/></clipPath>` +
      `<g${m === IDENTITY_MAT ? '' : ` transform="${matrix(m)}"`} clip-path="url(#nen-i${String(n)})">` +
      image(href, {
        x: frame.x - crop.x * fullW,
        y: frame.y - crop.y * fullH,
        w: fullW,
        h: fullH,
      }) +
      '</g>';
  });

  const { strokes, skipped } = decodePageStrokes(page);
  const strokeSvg = (highlighter: boolean): string => {
    let out = '';
    for (const stroke of strokes) {
      if ((stroke.tool === TOOL.highlighter) !== highlighter) continue;
      // Pencil without its grain holes, as in the PDF (owner decision R9).
      const p = strokePaint(stroke, true);
      if (p === null) continue;
      const ink: ExportColor = exportInk(stroke, page.tone, page.darkPaperHex, style);
      out +=
        p.kind === 'line'
          ? `<path d="${svgPathData(p.line.parts)}"${paint('stroke', ink.rgb, ink.alpha)} stroke-width="${num(p.line.lineWidth, 2)}" stroke-linecap="${p.line.cap === 1 ? 'round' : 'butt'}" stroke-linejoin="round"/>`
          : `<path d="${svgPathData(p.parts)}"${paint('fill', ink.rgb, ink.alpha)}/>`;
    }
    return out;
  };
  // region C6
  // Shape fills (C6 item 3) before the highlighter group, each in a group with the fill's opacity and blend, so
  // overlapping fills stack as on screen. Dashes and dots are already filled paths from `strokePaint` (no dasharray).
  const fillSpec = fillComposite(style === 'print' ? 'light' : page.tone);
  for (const stroke of strokes) {
    const poly = fillPolygon(stroke);
    if (poly === null) continue;
    const ink = exportInk(stroke, page.tone, page.darkPaperHex, style);
    const d = `${poly.map((pt, i) => `${i === 0 ? 'M' : 'L'}${num(pt.x, 2)} ${num(pt.y, 2)}`).join('')}Z`;
    body += `<g opacity="${num(fillSpec.alpha * ink.alpha, 3)}" style="mix-blend-mode:${fillSpec.blend}"><path d="${d}"${paint('fill', ink.rgb)}/></g>`;
  }
  // endregion C6
  const highlights = strokeSvg(true);
  if (highlights !== '') {
    const blend = highlighterBlend(page.tone, style);
    body += `<g opacity="${num(blend.alpha, 2)}" style="isolation:isolate;mix-blend-mode:${blend.mode.toLowerCase()}">${highlights}</g>`;
  }
  body += strokeSvg(false);

  const families = new Map<string, string>();
  const family = (key: string): string => {
    let name = families.get(key);
    if (name === undefined) {
      name = `nen-f${String(families.size)}`;
      families.set(key, name);
    }
    return name;
  };
  for (const [t, item] of page.texts.entries()) {
    let out = '';
    for (const [r, run] of item.runs.entries()) {
      if (run.boxes.length === 0) continue;
      // The PDF's text layout (`drawRun`) written as SVG: every run is covered here (`needs` came first).
      let svg = '';
      await drawRun(
        run,
        { page: 0, text: t, run: r },
        { fonts, rasters },
        {
          fill(b, c) {
            svg += `<rect ${rectAttrs(b)}${paint('fill', c.rgb, c.alpha)}/>`;
          },
          line(b, y, thick, c) {
            svg += `<line x1="${num(b.x)}" y1="${num(y, 2)}" x2="${num(b.x + b.w)}" y2="${num(y, 2)}"${paint('stroke', c.rgb, c.alpha)} stroke-width="${num(thick, 2)}"/>`;
          },
          raster(b, raster) {
            svg += image(png(raster), b);
          },
          text(x, baseline, value, placed) {
            svg += `<text x="${num(x, 2)}" y="${num(baseline, 2)}" font-family="${family(placed.key)}" font-size="${num(run.sizePt, 2)}"${paint('fill', run.color.rgb, run.color.alpha)} xml:space="preserve">${escapeXml(value)}</text>`;
          },
        },
      );
      out +=
        run.link !== null && SAFE_LINK.test(run.link)
          ? `<a href="${escapeXml(run.link)}">${svg}</a>`
          : svg;
    }
    if (out !== '') body += `<g transform="${matrix(textItemMat(item.frame))}">${out}</g>`;
  }

  // The note fonts are WOFF (1.0) files (`fontFiles.ts`): one face per family, embedded whole.
  let css = 'text{white-space:pre;font-kerning:none}';
  for (const [key, name] of families) {
    const bytes = fontBytes.get(key);
    if (bytes !== undefined)
      css += `@font-face{font-family:"${name}";src:url("${dataUri('font/woff', bytes)}") format("woff")}`;
  }
  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(box.w)}pt" height="${num(box.h)}pt" viewBox="${num(box.x)} ${num(box.y)} ${num(box.w)} ${num(box.h)}" fill="none">` +
    `<defs><style>${css}</style><clipPath id="nen-crop"><rect ${rectAttrs(box)}/></clipPath></defs>` +
    `<g clip-path="url(#nen-crop)">${body}</g></svg>\n`;
  onProgress?.(1, 1);
  return {
    type: 'done',
    svg: new TextEncoder().encode(svg),
    skipped: { strokes: skipped, items },
  };
}
