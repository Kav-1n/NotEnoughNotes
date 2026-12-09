/**
 * Line rasterising and preprocessing for TrOCR (B10 item 10). The worker decodes a line's codec bytes, draws the
 * outlines black on white (`outlineStroke` / `traceOutline`, the pencil without its grain holes) straight into the
 * model's 384×384 input, and turns the pixels into a normalised NCHW float32 tensor. Drawing through one affine
 * transform equals rendering the line image and resizing it to a square, as TrOCR's image processor does, without
 * the second canvas. Layout and preprocessing are pure, so node tests cover them; the drawing takes any 2D context.
 */
import { OUTLINE_FILL_RULE, outlineBounds, outlineStroke, traceOutline, type Outline } from '@/ink';
import type { PathSink, Rect, StrokeData } from '@/ink';
import { MODEL_INPUT_SIZE, RASTER_PADDING_RATIO } from './constants';

/** `preprocessor_config.json`: input size, rescale factor and per-channel mean and std. */
export interface PreprocessSpec {
  readonly width: number;
  readonly height: number;
  readonly rescale: number;
  readonly mean: readonly [number, number, number];
  readonly std: readonly [number, number, number];
}

/** TrOCR's preprocessing: 384×384, `x / 255`, mean 0.5, std 0.5 (so `x / 127.5 - 1`). */
export const DEFAULT_PREPROCESS: PreprocessSpec = {
  width: MODEL_INPUT_SIZE,
  height: MODEL_INPUT_SIZE,
  rescale: 1 / 255,
  mean: [0.5, 0.5, 0.5],
  std: [0.5, 0.5, 0.5],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function triple(value: unknown, fallback: readonly [number, number, number]) {
  if (!Array.isArray(value) || value.length !== 3) return fallback;
  const [a, b, c] = value as unknown[];
  return typeof a === 'number' && typeof b === 'number' && typeof c === 'number'
    ? ([a, b, c] as const)
    : fallback;
}

/**
 * Reads `preprocessor_config.json` (`size` as `{ height, width }` or one number, `rescale_factor`, `image_mean`,
 * `image_std`, `do_rescale`, `do_normalize`). Missing values take TrOCR's defaults; `null` when it is not an object
 * or a std is zero.
 */
export function preprocessSpecOf(json: unknown): PreprocessSpec | null {
  if (!isRecord(json)) return null;
  const size = json.size;
  const side = positive(size);
  const width = side ?? (isRecord(size) ? positive(size.width) : undefined) ?? MODEL_INPUT_SIZE;
  const height = side ?? (isRecord(size) ? positive(size.height) : undefined) ?? MODEL_INPUT_SIZE;
  const rescale = json.do_rescale === false ? 1 : (positive(json.rescale_factor) ?? 1 / 255);
  const normalize = json.do_normalize !== false;
  const mean = normalize ? triple(json.image_mean, DEFAULT_PREPROCESS.mean) : ([0, 0, 0] as const);
  const std = normalize ? triple(json.image_std, DEFAULT_PREPROCESS.std) : ([1, 1, 1] as const);
  if (std.some((s) => s === 0)) return null;
  return { width: Math.round(width), height: Math.round(height), rescale, mean, std };
}

/** Page-to-pixel transform: `px = x * sx + tx`, `py = y * sy + ty`. */
export interface LineTransform {
  readonly sx: number;
  readonly sy: number;
  readonly tx: number;
  readonly ty: number;
}

/**
 * Maps the line's ink box, plus a margin of `RASTER_PADDING_RATIO` of its height on every side, onto a
 * `width`×`height` image (stretched like TrOCR's resize). A box without height (a dash) gets one of a tenth of its
 * width, at least 1 pt.
 */
export function lineTransform(box: Rect, width: number, height: number): LineTransform {
  const inkHeight = Math.max(box.h, box.w / 10, 1);
  const pad = inkHeight * RASTER_PADDING_RATIO;
  const fullWidth = Math.max(box.w, 1) + 2 * pad;
  const fullHeight = inkHeight + 2 * pad;
  const sx = width / fullWidth;
  const sy = height / fullHeight;
  // Centre the ink in both directions (the box can be thinner than the minimum height).
  const left = box.x - (fullWidth - box.w) / 2;
  const top = box.y - (fullHeight - box.h) / 2;
  return { sx, sy, tx: -left * sx, ty: -top * sy };
}

/** The union of rectangles, or `null` when there are none. */
export function unionRect(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * RGBA pixels to a float32 NCHW tensor body ([1, 3, height, width]): `(value * rescale - mean) / std` per channel.
 */
export function toPixelTensor(
  rgba: ArrayLike<number>,
  spec: PreprocessSpec = DEFAULT_PREPROCESS,
): Float32Array {
  const plane = spec.width * spec.height;
  const out = new Float32Array(plane * 3);
  for (let c = 0; c < 3; c++) {
    const mean = spec.mean[c] ?? 0;
    const std = spec.std[c] ?? 1;
    const base = c * plane;
    for (let i = 0; i < plane; i++) {
      out[base + i] = ((rgba[i * 4 + c] ?? 255) * spec.rescale - mean) / std;
    }
  }
  return out;
}

/** The part of a 2D context the line drawing uses (`OffscreenCanvasRenderingContext2D` in the worker). */
export interface RasterContext extends PathSink {
  fillStyle: unknown;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  fill(fillRule?: 'nonzero' | 'evenodd'): void;
}

/** Outlines of the line's strokes; strokes that fail to outline (malformed, unsupported) are skipped. */
export function lineOutlines(strokes: readonly StrokeData[]): Outline[] {
  const outlines: Outline[] = [];
  for (const stroke of strokes) {
    try {
      const outline = outlineStroke(stroke);
      if (outline.points.length > 0) outlines.push(outline);
    } catch {
      // A stroke the renderer rejects draws nothing here either.
    }
  }
  return outlines;
}

/**
 * Draws the outlines black on white into `ctx` (`width`×`height` pixels, the transform reset after). Returns the
 * ink box in page pt, or `null` (nothing drawn but the white) when there is no ink.
 */
export function drawLine(
  ctx: RasterContext,
  outlines: readonly Outline[],
  width: number,
  height: number,
): Rect | null {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const boxes: Rect[] = [];
  for (const outline of outlines) {
    const box = outlineBounds(outline);
    if (box !== null) boxes.push(box);
  }
  const box = unionRect(boxes);
  if (box === null) return null;
  const t = lineTransform(box, width, height);
  ctx.setTransform(t.sx, 0, 0, t.sy, t.tx, t.ty);
  ctx.fillStyle = '#000000';
  // One fill per stroke, as the page draws them: strokes wound opposite ways would cancel in one nonzero path.
  // Pencil grain holes would read as gaps in the letters: the body alone (`bodyOnly`) draws solid.
  for (const outline of outlines) {
    ctx.beginPath();
    traceOutline(outline, ctx, { bodyOnly: true });
    ctx.fill(OUTLINE_FILL_RULE);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return box;
}
