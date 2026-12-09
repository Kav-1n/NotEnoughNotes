/**
 * Offscreen-cached 2D canvas thumbnail renderer for saved Elements (B3e §4).
 *
 * Fits `element.bounds` into the thumbnail canvas with 8 pt padding and draws every decodable
 * stroke via `outlineStroke` + `traceOutline` + `resolveInkColor`. Corrupt or unknown stroke
 * records are skipped without throwing (D3).
 */
import {
  canRender,
  decodeStroke,
  highlighterComposite,
  OUTLINE_FILL_RULE,
  outlineStroke,
  resolveInkColor,
  TOOL,
  traceOutline,
  type PaperMode,
} from '@/ink';
import type { ElementRecord } from '@/model';

const THUMB_PADDING_PT = 8;
const MAX_CACHE_ENTRIES = 256;

const thumbCache = new Map<string, HTMLCanvasElement>();

function cacheKey(
  el: ElementRecord,
  widthPx: number,
  heightPx: number,
  mode: PaperMode,
  colorOverride: string | null,
): string {
  return `${el.id}|${String(el.strokes.length)}|${String(el.bounds.w)}x${String(el.bounds.h)}|${String(widthPx)}x${String(heightPx)}|${mode}|${colorOverride ?? ''}`;
}

/**
 * Renders `element` into an offscreen `<canvas>` (or returns a cached canvas) at `widthPx × heightPx`.
 * Returns `null` if 2D canvas context creation is unavailable (e.g. headless jsdom without canvas).
 */
export function renderElementThumbnailCanvas(
  element: ElementRecord,
  widthPx: number,
  heightPx: number,
  mode: PaperMode,
  colorOverride: string | null = null,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || widthPx <= 0 || heightPx <= 0) {
    return null;
  }
  const key = cacheKey(element, widthPx, heightPx, mode, colorOverride);
  const cached = thumbCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return null;
  }

  const bw = Math.max(1, element.bounds.w);
  const bh = Math.max(1, element.bounds.h);
  const innerW = Math.max(1, widthPx - THUMB_PADDING_PT * 2);
  const innerH = Math.max(1, heightPx - THUMB_PADDING_PT * 2);
  const scale = Math.min(innerW / bw, innerH / bh);
  const offsetX = (widthPx - bw * scale) / 2;
  const offsetY = (heightPx - bh * scale) / 2;

  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);

  for (const raw of element.strokes) {
    const decoded = decodeStroke(raw);
    if (!decoded.ok || !canRender(decoded.stroke)) {
      continue;
    }
    const stroke = decoded.stroke;
    const outline = outlineStroke(stroke);
    if (outline.points.length === 0) {
      continue;
    }
    const baseHex =
      colorOverride !== null && stroke.tool !== TOOL.highlighter && stroke.tool !== TOOL.tape
        ? colorOverride
        : stroke.style.color;
    const isHl = stroke.tool === TOOL.highlighter;
    const fill = resolveInkColor(baseHex, mode, isHl ? 'highlighter' : 'pen');
    ctx.save();
    if (isHl) {
      const comp = highlighterComposite(mode);
      ctx.globalCompositeOperation = comp.blend;
      ctx.globalAlpha = comp.alpha;
    }
    ctx.fillStyle = fill;
    ctx.beginPath();
    traceOutline(outline, ctx);
    ctx.fill(OUTLINE_FILL_RULE);
    ctx.restore();
  }

  ctx.restore();

  if (thumbCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = thumbCache.keys().next().value;
    if (oldest !== undefined) {
      thumbCache.delete(oldest);
    }
  }
  thumbCache.set(key, canvas);
  return canvas;
}

export function clearElementThumbnailCache(): void {
  thumbCache.clear();
}
