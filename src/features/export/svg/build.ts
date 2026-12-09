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
  TEMPLATE_OP_SIZE,
  runRasterKey,
  sourceRasterKey,
  type ExportColor,
  type ExportFrame,
  type ExportPlan,
  type ExportRaster,
  type ExportRect,
  type ExportRunRef,
  type ExportSkipped,
  type ExportTemplateOps,
  type ExportTextRun,
} from '../protocol';
import { uncoveredRuns, validCrop } from '../pdf/build';
import { frameMat, num, type Mat } from '../pdf/content';
import { ExportFonts, drawableText, subsetSafeFontkit } from '../pdf/fonts';
import { decodePageStrokes, exportInk, highlighterBlend, strokePaint } from '../pdf/strokes';
import { SAFE_LINK, placeRun } from '../pdf/text';
import { dataUri, escapeXml } from './escape';
import { svgPathData } from './paths';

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

function matrix(m: Mat): string {
  return `matrix(${m
    .slice(0, 4)
    .map((v) => num(v, 5))
    .join(' ')} ${num(m[4], 2)} ${num(m[5], 2)})`;
}

/** The recorded template lines inside `box` (records outside it are left out of the file). */
function templateSvg(template: ExportTemplateOps, box: ExportRect): string {
  const { ops, colors } = template;
  let out = '';
  for (let i = 0; i < ops.length;) {
    const at = i;
    const code = ops[at] ?? 0;
    const size = TEMPLATE_OP_SIZE[code] ?? 0;
    if (size === 0 || at + size > ops.length) break;
    i += size;
    const a = (k: number): number => ops[at + 3 + k] ?? 0;
    const color = colors[ops[at + 1] ?? 0];
    const alpha = ops[at + 2] ?? 1;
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
      continue;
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
  }
  return out;
}

/** The font's MIME type and CSS format by its signature (the note fonts are WOFF). */
function fontType(bytes: Uint8Array): readonly [string, string] {
  const tag = String.fromCharCode(...bytes.subarray(0, 4));
  if (tag === 'wOFF') return ['font/woff', 'woff'];
  if (tag === 'wOF2') return ['font/woff2', 'woff2'];
  return tag === 'OTTO' ? ['font/otf', 'opentype'] : ['font/ttf', 'truetype'];
}

function textMat(frame: ExportFrame): Mat {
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

/** Underline (and link underline) and strike-through of one box, as in `pdf/text.ts`. */
function decorations(run: ExportTextRun, box: ExportRect, baseline: number): string {
  const thick = Math.max(0.5, run.sizePt * 0.06);
  const ys: number[] = [];
  if (run.underline || run.link !== null) ys.push(baseline + run.sizePt * 0.12);
  if (run.strike) ys.push(baseline - run.sizePt * 0.3);
  return ys
    .map(
      (y) =>
        `<line x1="${num(box.x)}" y1="${num(y, 2)}" x2="${num(box.x + box.w)}" y2="${num(y, 2)}"${paint('stroke', run.color.rgb, run.color.alpha)} stroke-width="${num(thick, 2)}"/>`,
    )
    .join('');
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
    const rotate =
      frame.rot !== 0 && Number.isFinite(frame.rot)
        ? ` transform="rotate(${num((frame.rot * 180) / Math.PI, 3)} ${num(frame.x + frame.w / 2, 2)} ${num(frame.y + frame.h / 2, 2)})"`
        : '';
    body +=
      `<clipPath id="nen-i${String(n)}"><rect ${rectAttrs(frame)}/></clipPath>` +
      `<g${rotate} clip-path="url(#nen-i${String(n)})">` +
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
  for (let t = 0; t < page.texts.length; t++) {
    const item = page.texts[t];
    if (item === undefined) continue;
    let out = '';
    for (let r = 0; r < item.runs.length; r++) {
      const run = item.runs[r];
      if (run === undefined || run.boxes.length === 0) continue;
      let svg = '';
      for (const b of run.boxes) {
        if (run.highlight !== null)
          svg += `<rect ${rectAttrs(b)}${paint('fill', run.highlight.rgb, run.highlight.alpha)}/>`;
      }
      const placed = await placeRun(run, { fonts });
      if (placed === null) {
        const ref: ExportRunRef = { page: 0, text: t, run: r };
        run.boxes.forEach((b, n) => {
          const raster = rasters.get(runRasterKey(ref, n));
          if (raster !== undefined)
            svg += image(png(raster), b) + decorations(run, b, b.y + b.h * 0.8);
        });
      } else {
        const { font } = placed;
        const ascent = font.heightAtSize(run.sizePt, { descender: false });
        const contentH = font.heightAtSize(run.sizePt);
        const text = (x: number, baseline: number, value: string): string =>
          `<text x="${num(x, 2)}" y="${num(baseline, 2)}" font-family="${family(placed.key)}" font-size="${num(run.sizePt, 2)}"${paint('fill', run.color.rgb, run.color.alpha)} xml:space="preserve">${escapeXml(value)}</text>`;
        run.boxes.forEach((b, n) => {
          const part = placed.parts[n] ?? '';
          const baseline = b.y + (b.h - contentH) / 2 + ascent;
          if (part.trim().length > 0) svg += text(b.x, baseline, part);
          svg += decorations(run, b, baseline);
        });
        const first = run.boxes[0];
        const marker = drawableText(run.markerText ?? '');
        if (first !== undefined && marker.trim().length > 0) {
          const width = font.widthOfTextAtSize(marker, run.sizePt) + run.sizePt * 0.4;
          svg += text(first.x - width, first.y + (first.h - contentH) / 2 + ascent, marker);
        }
      }
      out +=
        run.link !== null && SAFE_LINK.test(run.link)
          ? `<a href="${escapeXml(run.link)}">${svg}</a>`
          : svg;
    }
    if (out !== '') body += `<g transform="${matrix(textMat(item.frame))}">${out}</g>`;
  }

  let css = 'text{white-space:pre;font-kerning:none}';
  for (const [key, name] of families) {
    const bytes = fontBytes.get(key);
    if (bytes === undefined) continue;
    const [type, format] = fontType(bytes);
    css += `@font-face{font-family:"${name}";src:url("${dataUri(type, bytes)}") format("${format}")}`;
  }
  const b = `x="${num(box.x)}" y="${num(box.y)}" width="${num(box.w)}" height="${num(box.h)}"`;
  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(box.w)}pt" height="${num(box.h)}pt" viewBox="${num(box.x)} ${num(box.y)} ${num(box.w)} ${num(box.h)}" fill="none">` +
    `<defs><style>${css}</style><clipPath id="nen-crop"><rect ${b}/></clipPath></defs>` +
    `<g clip-path="url(#nen-crop)">${body}</g></svg>\n`;
  onProgress?.(1, 1);
  return {
    type: 'done',
    svg: new TextEncoder().encode(svg),
    skipped: { strokes: skipped, items },
  };
}
