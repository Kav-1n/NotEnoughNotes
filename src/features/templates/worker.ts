import {
  OUTLINE_FILL_RULE,
  TOOL,
  canRender,
  decodeStroke,
  highlighterComposite,
  outlineStroke,
  resolveInkColor,
  traceOutline,
  type PaperMode,
  type PathSink,
  type StrokeData,
} from '@/ink';
import { paperTokensFor, paperTone } from './paper';
import { createCanvasPathSink, parseTemplateSpec, renderProceduralTemplate } from './procedural';
import { getPageMarginGeometry, renderMarginExtension, type PageSizePt } from './sizes';
// region C6
// The dash geometry is a lazy chunk reached only through the dash kit (C6 split). The editor's thumbnails chunk
// imports this module statically, so a static import of `@/ink/dash` here would put the geometry back in the editor.
// A dashed or dotted arrow draws its heads whole with the arrow kit (C6b T14m), whose loader is light too.
import {
  dashKit,
  fillComposite,
  fillPolygon,
  lineStyleOf,
  loadArrowKit,
  loadDashKit,
  needsArrowKit,
  splitInkHex,
} from '@/ink';
// endregion C6

export const THUMB_RENDERER_VERSION = 1;
export const THUMB_DEFAULT_WIDTH_PX = 280;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_TEXT_HEX = '#191820';

export interface ThumbWorkerFrame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rot: number;
}

export interface ThumbWorkerNormRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface ThumbWorkerImageItem {
  readonly frame: ThumbWorkerFrame;
  readonly crop: ThumbWorkerNormRect | null;
  readonly bitmap: ImageBitmap;
}

export interface ThumbWorkerDomItem {
  readonly frame: ThumbWorkerFrame;
  /** Optional `#rrggbb` hex colour from `item.style.color`; invalid/missing values fall back to `#191820`. */
  readonly color?: string | undefined;
}

export interface ThumbWorkerPageInput {
  readonly size: PageSizePt;
  readonly paper: string;
  readonly template: unknown;
}

export interface ThumbWorkerRequest {
  readonly page: ThumbWorkerPageInput;
  readonly thumbWidthPx?: number | undefined;
  readonly customTemplateBitmap?: ImageBitmap | null | undefined;
  readonly strokes: readonly Uint8Array[];
  readonly imageItems: readonly ThumbWorkerImageItem[];
  readonly domItems: readonly ThumbWorkerDomItem[];
}

export interface ThumbWorkerResult {
  readonly blob: Blob;
  readonly widthPx: number;
  readonly heightPx: number;
}

/**
 * Extracts a `#rrggbb` color from an arbitrary `item.style` object without importing B5 (N9).
 */
export function extractDomItemColor(style: unknown): string {
  if (typeof style === 'object' && style !== null && 'color' in style) {
    const raw = (style as { readonly color?: unknown }).color;
    if (typeof raw === 'string' && HEX_COLOR_RE.test(raw)) {
      return raw;
    }
  }
  return DEFAULT_TEXT_HEX;
}

function createPathSinkAdapter(ctx: OffscreenCanvasRenderingContext2D): PathSink {
  return {
    moveTo(x: number, y: number) {
      ctx.moveTo(x, y);
    },
    lineTo(x: number, y: number) {
      ctx.lineTo(x, y);
    },
    quadraticCurveTo(cpx: number, cpy: number, x: number, y: number) {
      ctx.quadraticCurveTo(cpx, cpy, x, y);
    },
    closePath() {
      ctx.closePath();
    },
  };
}

function drawDecodedStroke(
  ctx: OffscreenCanvasRenderingContext2D,
  stroke: StrokeData,
  paperMode: PaperMode,
  darkPaperHex: string,
  role: 'pen' | 'highlighter',
): void {
  // region C6
  // `renderThumbnailOffscreen` loads the kit (and the arrow kit, for a dashed or dotted arrow's solid heads) before
  // it draws a dashed or dotted stroke.
  const kit = lineStyleOf(stroke) === 'solid' ? null : dashKit();
  const outline = kit === null ? outlineStroke(stroke) : kit.styledOutline(stroke);
  // endregion C6
  const sink = createPathSinkAdapter(ctx);
  ctx.beginPath();
  traceOutline(outline, sink);
  ctx.fillStyle = resolveInkColor(stroke.style.color, paperMode, role, darkPaperHex);
  ctx.fill(OUTLINE_FILL_RULE);
}

/**
 * Draws schematic horizontal text lines inside a DOM item frame (`layer === 'dom'`, N9).
 */
export function drawSchematicDomItem(
  ctx: {
    save(): void;
    restore(): void;
    translate(x: number, y: number): void;
    rotate(angle: number): void;
    fillRect(x: number, y: number, w: number, h: number): void;
    fillStyle: string | CanvasGradient | CanvasPattern;
    globalAlpha: number;
  },
  item: ThumbWorkerDomItem,
  paperMode: PaperMode,
  darkPaperHex: string,
): void {
  const { x, y, w, h, rot } = item.frame;
  if (!(w > 0) || !(h > 0)) return;
  const hex =
    typeof item.color === 'string' && HEX_COLOR_RE.test(item.color) ? item.color : DEFAULT_TEXT_HEX;
  const resolved = resolveInkColor(hex, paperMode, 'pen', darkPaperHex);

  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  if (rot !== 0) {
    ctx.rotate(rot);
  }
  ctx.translate(-w / 2, -h / 2);
  ctx.fillStyle = resolved;
  ctx.globalAlpha = 0.65;

  const padX = Math.min(6, w * 0.08);
  const padY = Math.min(6, h * 0.12);
  const innerW = Math.max(0, w - padX * 2);
  const innerH = Math.max(0, h - padY * 2);
  const lineH = Math.max(2.5, Math.min(6, innerH * 0.16));
  const gap = lineH * 1.1;
  const maxLines = Math.max(1, Math.min(6, Math.floor((innerH + gap) / (lineH + gap))));

  for (let i = 0; i < maxLines; i++) {
    const ly = padY + i * (lineH + gap);
    const widthFactor = i === maxLines - 1 && maxLines > 1 ? 0.62 : 0.94;
    ctx.fillRect(padX, ly, innerW * widthFactor, lineH);
  }
  ctx.restore();
}

/**
 * Renders a complete page thumbnail onto an `OffscreenCanvas` inside the `thumbs` Web Worker (N9).
 * Compiled under `tsconfig.worker.json` (WebWorker lib only, zero DOM/React).
 */
export async function renderThumbnailOffscreen(
  req: ThumbWorkerRequest,
): Promise<ThumbWorkerResult> {
  const pageW = Math.max(1, req.page.size.w);
  const pageH = Math.max(1, req.page.size.h);
  const widthPx = Math.max(1, Math.round(req.thumbWidthPx ?? THUMB_DEFAULT_WIDTH_PX));
  const heightPx = Math.max(1, Math.round(widthPx * (pageH / pageW)));
  const scale = widthPx / pageW;

  const canvas = new OffscreenCanvas(widthPx, heightPx);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('OffscreenCanvas 2D context unavailable');
  }

  const tokens = paperTokensFor(req.page.paper);
  const mode: PaperMode = paperTone(req.page.paper);
  const darkPaperHex = tokens.surface;

  ctx.save();
  ctx.scale(scale, scale);

  // (a) Paper surface, procedural template or custom template ImageBitmap, and PAGE-5 divider.
  const spec = parseTemplateSpec(req.page.template);
  if (spec.kind === 'custom') {
    ctx.fillStyle = tokens.surface;
    ctx.fillRect(0, 0, pageW, pageH);
    if (req.customTemplateBitmap) {
      const geom = getPageMarginGeometry(req.page);
      ctx.drawImage(req.customTemplateBitmap, 0, 0, geom.baseWidthPt, geom.heightPt);
    }
  } else {
    const sink = createCanvasPathSink(ctx, scale > 0 ? 1 / scale : 0);
    renderProceduralTemplate(sink, req.page, spec);
  }
  renderMarginExtension(ctx, req.page, {
    rect: { x: 0, y: 0, w: pageW, h: pageH },
    scale,
  });

  // (b) Image items (`kind === 'image'`) with frame & crop.
  for (const img of req.imageItems) {
    const { x, y, w, h, rot } = img.frame;
    if (!(w > 0) || !(h > 0)) continue;
    const bw = img.bitmap.width;
    const bh = img.bitmap.height;
    if (!(bw > 0) || !(bh > 0)) continue;
    const sx = img.crop ? img.crop.x * bw : 0;
    const sy = img.crop ? img.crop.y * bh : 0;
    const sw = img.crop ? img.crop.w * bw : bw;
    const sh = img.crop ? img.crop.h * bh : bh;

    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    if (rot !== 0) ctx.rotate(rot);
    ctx.drawImage(img.bitmap, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  // (c) Highlighter strokes (scratch OffscreenCanvas with highlighterComposite) and pen strokes.
  const highlighters: StrokeData[] = [];
  const pens: StrokeData[] = [];
  for (const bytes of req.strokes) {
    const decoded = decodeStroke(bytes);
    if (!decoded.ok || !canRender(decoded.stroke)) continue;
    if (decoded.stroke.tool === TOOL.highlighter) {
      highlighters.push(decoded.stroke);
    } else {
      pens.push(decoded.stroke);
    }
  }

  // region C6
  // The dash kit loads only for a page with a dashed or dotted stroke. If it cannot load, the job fails rather than
  // caching a solid cover: thumbnails.ts retries it, then renders on the main thread, which caches nothing without
  // the kit.
  if (pens.some((s) => lineStyleOf(s) !== 'solid') && (await loadDashKit()) === null) {
    throw new Error('Dash kit unavailable');
  }
  // region C6b
  // Likewise the arrow kit for a dashed or dotted polyline, whose heads draw dashed without it (C6b T14m).
  if (pens.some((s) => needsArrowKit(s)) && (await loadArrowKit()) === null) {
    throw new Error('Arrow kit unavailable');
  }
  // endregion C6b
  // Shape fills (C6 item 3): after images and before the highlighter, in stroke order, under `fillComposite`.
  for (const stroke of pens) {
    const poly = fillPolygon(stroke);
    if (poly === null) continue;
    const fillColor = resolveInkColor(stroke.style.color, mode, 'pen', darkPaperHex);
    const spec = fillComposite(mode, fillColor);
    ctx.save();
    ctx.globalCompositeOperation = spec.blend;
    ctx.globalAlpha = spec.alpha;
    ctx.beginPath();
    poly.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.fillStyle = splitInkHex(fillColor).rgb;
    ctx.fill(OUTLINE_FILL_RULE);
    ctx.restore();
  }
  // endregion C6
  if (highlighters.length > 0) {
    const scratch = new OffscreenCanvas(widthPx, heightPx);
    const sctx = scratch.getContext('2d');
    if (sctx) {
      sctx.save();
      sctx.scale(scale, scale);
      for (const stroke of highlighters) {
        drawDecodedStroke(sctx, stroke, mode, darkPaperHex, 'highlighter');
      }
      sctx.restore();

      const comp = highlighterComposite(mode);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = comp.blend;
      ctx.globalAlpha = comp.alpha;
      ctx.drawImage(scratch, 0, 0);
      ctx.restore();
    }
  }

  for (const stroke of pens) {
    drawDecodedStroke(ctx, stroke, mode, darkPaperHex, 'pen');
  }

  // (d) DOM items (`layer === 'dom'`, e.g. B5 text boxes) drawn as schematic lines (N9).
  for (const domItem of req.domItems) {
    drawSchematicDomItem(ctx, domItem, mode, darkPaperHex);
  }

  ctx.restore();

  let blob: Blob;
  try {
    blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
  } catch {
    blob = await canvas.convertToBlob({ type: 'image/png' });
  }

  return { blob, widthPx, heightPx };
}

export async function handleThumbWorkerRequest(
  req: ThumbWorkerRequest,
): Promise<ThumbWorkerResult> {
  try {
    return await renderThumbnailOffscreen(req);
  } finally {
    req.customTemplateBitmap?.close();
    for (const img of req.imageItems) {
      img.bitmap.close();
    }
  }
}
