/**
 * Outlines: the public shape, the canonical path, and `outlineStroke` / `strokeSpine`, which
 * run the same core as the live builder (E1).
 */
import { span, type Rect } from '@/lib/pure/geometry';
import { invariant } from '@/lib/pure/assert';
import { coreAdd, coreRender, createCore, pointRadius, type InkCore } from './core';
import { canRender } from './pens';
import {
  clampPosition,
  dequantAltitude,
  dequantAngle,
  dequantPressure,
  dequantTime,
  quantAltitude,
  quantAngle,
  quantPressure,
  quantTime,
  snapNib,
  snapPos,
} from './quant';
import { assertValidStroke } from './stroke';
import type { StrokeData } from './types';

/** The outline algorithm this build writes. */
export const INK_ALGORITHM_VERSION = 1 as const;
/** Algorithm versions `outlineStroke` can draw (the codec rejects others). */
export const SUPPORTED_ALGORITHM_VERSIONS: readonly number[] = Object.freeze([1]);

/**
 * A filled outline: `points` holds x, y pairs (page pt); `contours` holds the vertex index
 * where each closed contour starts (one contour today; empty for an empty outline). Fill
 * with `OUTLINE_FILL_RULE`. Treat both arrays as read-only.
 */
export interface Outline {
  readonly points: Float64Array;
  readonly contours: Uint32Array;
}

/** Fill rule for outlines (and for the lasso). */
export const OUTLINE_FILL_RULE = 'nonzero' as const;

/** A path receiver; a `Path2D` or `CanvasRenderingContext2D` is one. */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  closePath(): void;
}

/** Wraps outline points (no copy). */
export function toOutline(points: Float64Array): Outline {
  return {
    points,
    contours: points.length > 0 ? Uint32Array.of(0) : new Uint32Array(0),
  };
}

/**
 * Emits the canonical path: for each contour, `moveTo` the midpoint of the last and first
 * vertex, then one `quadraticCurveTo(p_i, mid(p_i, p_i+1))` per vertex, then `closePath`
 * (perfect-freehand's SVG helper, closed). Contours under 3 vertices become straight lines.
 */
export function traceOutline(outline: Outline, sink: PathSink): void {
  const { points, contours } = outline;
  const total = points.length / 2;
  for (let c = 0; c < contours.length; c++) {
    const start = contours[c] ?? 0;
    const end = c + 1 < contours.length ? (contours[c + 1] ?? total) : total;
    const n = end - start;
    if (n <= 0) {
      continue;
    }
    const px = (i: number): number => points[(start + (i % n)) * 2] ?? 0;
    const py = (i: number): number => points[(start + (i % n)) * 2 + 1] ?? 0;
    if (n < 3) {
      sink.moveTo(px(0), py(0));
      for (let i = 1; i < n; i++) {
        sink.lineTo(px(i), py(i));
      }
      sink.closePath();
      continue;
    }
    sink.moveTo((px(n - 1) + px(0)) / 2, (py(n - 1) + py(0)) / 2);
    for (let i = 0; i < n; i++) {
      sink.quadraticCurveTo(px(i), py(i), (px(i) + px(i + 1)) / 2, (py(i) + py(i + 1)) / 2);
    }
    sink.closePath();
  }
}

/** Bounding box of vertices `from` (inclusive) to `to` (exclusive), or `null`. */
export function vertexBounds(points: Float64Array, from: number, to: number): Rect | null {
  const lo = Math.max(0, from);
  const hi = Math.min(points.length / 2, to);
  if (hi <= lo) {
    return null;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = lo; i < hi; i++) {
    const x = points[i * 2] ?? 0;
    const y = points[i * 2 + 1] ?? 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, w: span(minX, maxX), h: span(minY, maxY) };
}

/**
 * The bounding box of an outline's vertices, or `null` when empty. The traced path (midpoint
 * quadratics) stays inside the vertices' convex hull, so this box contains it.
 */
export function outlineBounds(outline: Outline): Rect | null {
  return vertexBounds(outline.points, 0, outline.points.length / 2);
}

/** The core configuration of a stored stroke (width rounded to f32, nib angle to 0.01°). */
export function coreConfigFor(
  stroke: StrokeData,
  trackSamples: boolean,
): Parameters<typeof createCore>[0] {
  return {
    tool: stroke.tool,
    width: Math.fround(stroke.style.width),
    stabiliser: stroke.style.stabiliser,
    nibAngle: snapNib(stroke.style.nibAngle),
    pressureMode: stroke.pressureMode,
    hasAngles: stroke.samples.altitude !== undefined && stroke.samples.azimuth !== undefined,
    trackSamples,
  };
}

/** Feeds a stroke's samples to a core, snapping each to the codec grid first (idempotent). */
export function feedStroke(core: InkCore, stroke: StrokeData): void {
  const s = stroke.samples;
  const n = s.x.length;
  const t0 = s.t[0] ?? 0;
  let tq = 0;
  for (let i = 0; i < n; i++) {
    tq = Math.max(tq, quantTime((s.t[i] ?? 0) - t0));
    coreAdd(
      core,
      snapPos(clampPosition(s.x[i] ?? 0)),
      snapPos(clampPosition(s.y[i] ?? 0)),
      dequantTime(tq),
      s.pressure ? dequantPressure(quantPressure(s.pressure[i] ?? 0)) : 0,
      s.altitude ? dequantAltitude(quantAltitude(s.altitude[i] ?? 0)) : 0,
      s.azimuth ? dequantAngle(quantAngle(s.azimuth[i] ?? 0)) : 0,
      s.twist ? dequantAngle(quantAngle(s.twist[i] ?? 0)) : 0,
    );
  }
}

const EMPTY_OUTLINE: Outline = Object.freeze({
  points: new Float64Array(0),
  contours: new Uint32Array(0),
});

/**
 * The outline of a stored stroke, bit-identical to the builder's `finish().outline` for the
 * same samples (E1). Tools that cannot render yet (pencil, tape) give an empty outline.
 * Throws on a malformed stroke or an unsupported `algorithmVersion`.
 */
export function outlineStroke(stroke: StrokeData): Outline {
  assertValidStroke(stroke);
  invariant(
    SUPPORTED_ALGORITHM_VERSIONS.includes(stroke.algorithmVersion),
    'unsupported algorithmVersion',
  );
  if (!canRender(stroke)) {
    return EMPTY_OUTLINE;
  }
  // algorithmVersion 1 is the only version; dispatch here when a second one exists.
  const core = createCore(coreConfigFor(stroke, false));
  feedStroke(core, stroke);
  return toOutline(coreRender(core).points);
}

/** Per-sample filtered centreline: position, time, effective pressure and untapered half-width. */
export interface StrokeSpine {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly t: Float64Array;
  readonly pressure: Float64Array;
  readonly halfWidth: Float64Array;
}

/**
 * The filtered centreline the outline is built on, one entry per sample (grid-snapped `t`),
 * with the effective pressure and the untapered half-width of the sample's kept point.
 */
export function strokeSpine(stroke: StrokeData): StrokeSpine {
  assertValidStroke(stroke);
  const core = createCore(coreConfigFor(stroke, true));
  feedStroke(core, stroke);
  const n = core.n;
  const t = new Float64Array(n);
  const s = stroke.samples;
  const t0 = s.t[0] ?? 0;
  let tq = 0;
  for (let i = 0; i < n; i++) {
    tq = Math.max(tq, quantTime((s.t[i] ?? 0) - t0));
    t[i] = dequantTime(tq);
  }
  const radii = new Float64Array(core.K);
  for (let k = 0; k < core.K; k++) {
    radii[k] = pointRadius(core, k);
  }
  const halfWidth = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    halfWidth[i] = radii[core.sk[i] ?? 0] ?? 0;
  }
  return {
    x: core.sx.slice(0, n),
    y: core.sy.slice(0, n),
    t,
    pressure: core.sep.slice(0, n),
    halfWidth,
  };
}
