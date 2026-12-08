/**
 * Outlines: the public shape, the canonical path, and `outlineStroke` / `strokeSpine`, which
 * run the same core as the live builder (E1).
 */
import { span, type Rect } from '@/lib/pure/geometry';
import { invariant } from '@/lib/pure/assert';
import {
  coreAdd,
  coreRender,
  createCore,
  pointRadius,
  type CoreRender,
  type InkCore,
} from './core';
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
import { TOOL, type StrokeData, type ToolCode } from './types';

/** The outline algorithm this build writes. */
export const INK_ALGORITHM_VERSION = 1 as const;
/** Algorithm versions `outlineStroke` can draw (the codec rejects others). */
export const SUPPORTED_ALGORITHM_VERSIONS: readonly number[] = Object.freeze([1]);

/**
 * A filled outline: `points` holds x, y pairs (page pt); `contours` holds the vertex index
 * where each closed contour starts (empty for an empty outline). Fill with
 * `OUTLINE_FILL_RULE`. Treat every field as read-only.
 *
 * `bodyContours` absent: every contour is body (one contour for tools 1–4 and tape). Present
 * (the pencil): the first `bodyContours` contours are the body and every later contour is a
 * grain hole, a quad wound opposite to the body and lying strictly inside it, so the one
 * nonzero fill shows paper through it.
 */
export interface Outline {
  readonly points: Float64Array;
  readonly contours: Uint32Array;
  readonly bodyContours?: number;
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
 * A pencil outline: the body contour, then one 4-vertex contour per hole quad
 * (`bodyContours: 1`). An empty body gives the empty outline.
 */
export function pencilOutline(body: Float64Array, holes: Float64Array): Outline {
  if (body.length === 0) {
    return toOutline(body);
  }
  const bodyLen = body.length / 2;
  const count = holes.length / 8;
  const points = new Float64Array(body.length + holes.length);
  points.set(body, 0);
  points.set(holes, body.length);
  const contours = new Uint32Array(1 + count);
  for (let h = 0; h < count; h++) {
    contours[h + 1] = bodyLen + h * 4;
  }
  return { points, contours, bodyContours: 1 };
}

/** The outline of a core render of `tool`: the pencil's adds its grain holes. */
export function renderOutline(tool: ToolCode, render: CoreRender): Outline {
  return tool === TOOL.pencil
    ? pencilOutline(render.points, render.holes)
    : toOutline(render.points);
}

/** Options of `traceOutline`. */
export interface TraceOptions {
  /**
   * Trace only the body contours (the first `bodyContours`): a flat-opacity approximation of a
   * pencil stroke without its grain, for exports that cap path counts (B7). Default false: the
   * full outline, exact under nonzero fill.
   */
  readonly bodyOnly?: boolean;
}

/**
 * Emits the canonical path: for each contour, `moveTo` the midpoint of the last and first
 * vertex, then one `quadraticCurveTo(p_i, mid(p_i, p_i+1))` per vertex, then `closePath`
 * (perfect-freehand's SVG helper, closed). Contours under 3 vertices become straight lines.
 * `bodyOnly` skips the grain hole contours.
 */
export function traceOutline(outline: Outline, sink: PathSink, options?: TraceOptions): void {
  const { points, contours } = outline;
  const total = points.length / 2;
  const count =
    options?.bodyOnly === true && outline.bodyContours !== undefined
      ? Math.min(contours.length, outline.bodyContours)
      : contours.length;
  for (let c = 0; c < count; c++) {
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
 * quadratics) stays inside the vertices' convex hull, so this box contains it. Pencil holes lie
 * inside the body, so they never widen it.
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
 * same samples (E1). Tools 1–6 draw (the pencil with its grain holes); any other tool code gives
 * an empty outline. Throws on a malformed stroke or an unsupported `algorithmVersion`.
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
  return renderOutline(stroke.tool, coreRender(core));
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
 * The core `strokeSpine` reads: a valid stroke's samples fed to a core that records per-sample
 * values. A pencil's core is built without its grain: the holes never move the centreline, so
 * `strokeSpine` and `strokeBounds` do no hole work. Throws on a malformed stroke.
 */
export function spineCore(stroke: StrokeData): InkCore {
  assertValidStroke(stroke);
  const core = createCore({ ...coreConfigFor(stroke, true), grain: false });
  feedStroke(core, stroke);
  return core;
}

/**
 * The filtered centreline the outline is built on, one entry per sample (grid-snapped `t`),
 * with the effective pressure and the untapered half-width of the sample's kept point. A
 * pencil's spine skips the grain (`spineCore`).
 */
export function strokeSpine(stroke: StrokeData): StrokeSpine {
  const core = spineCore(stroke);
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
