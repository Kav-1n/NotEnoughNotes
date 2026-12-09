/**
 * Draw-and-hold snap gate (HF3; ADR-0002 §7 and ADR-0006 §4 as amended by HF3).
 *
 * The recogniser (`recognizeShape`, `SHAPE_CONFIG`) finds a shape in almost any stroke, down to a 6 pt diagonal, so a
 * pause inside a letter used to replace the letter with a line, polyline or ellipse. The hold path now snaps only clear
 * shapes that are bigger than handwriting. Sizes are measured on screen (page pt × camera zoom = CSS px; about
 * 0.19 mm per px on a 264 ppi iPad), because handwriting size is a property of the hand: the same letters must not
 * snap at any zoom. The Shapes tool snaps on lift with the recogniser alone and never reads this gate.
 *
 * Every number was tuned on the HF3 corpus (`src/test/ink/handwritingCorpus.ts`): single-stroke letters, digits and
 * capitals at on-screen x-heights of 12, 18 and 26 px (capitals and ascenders 2 × the x-height, so up to 52 px), with
 * and without tremor, at zooms 0.5–2.5; and deliberate lines (≥ 80 px), a 100 × 50 rectangle, a 70 × 70 square, a
 * 70 px circle, a 120 × 50 ellipse and an 80 px triangle, which must still snap.
 */
import { SHAPE_KIND, type PointColumns, type ShapeFit } from '@/ink';

export const HOLD_SNAP_GATE = Object.freeze({
  /**
   * Shortest snapped line, CSS px. The tallest single letter stroke in the corpus is a capital or ascender at
   * 2 × the largest x-height (26 px): 52 px, about 55 px with a 20° slant. 64 px clears that by 16 % and stays below
   * the 80 px a deliberate line must have.
   */
  lineMinPx: 64,
  /** Open polylines with more segments never snap on the hold path (W, M, w, z, s, cursive loops, scribbles). */
  polylineMaxSegments: 3,
  /**
   * Shortest segment of a snapped open polyline, CSS px: the line floor, so no letter part can count. A capital N
   * (52 px uprights, 63 px diagonal), Z (36 px bars), V or A (about 55 px strokes) and L (52 + 32 px) all stay as
   * written; an L-corner or a zigzag arrow with long arms still snaps.
   */
  polylineMinSegmentPx: 64,
  /**
   * Closed shapes (triangle, rectangle, polygon, ellipse): long side of the smallest enclosing rectangle, CSS px.
   * A capital O or D is 52 px tall; 60 px keeps them as written and lets a 70 px circle or square snap.
   */
  closedMinLongPx: 60,
  /**
   * ... and its short side, CSS px. Above the largest x-height (26 px), so a loop around letters of word height does
   * not snap, and below the 50 px of a box or ellipse drawn around a word (100 × 50, 120 × 50), which still snap.
   */
  closedMinShortPx: 34,
  /**
   * Highlighter straight mode (it always fits a first-to-last line): the stroke must already be nearly straight.
   * Chord / path length at least this; ShortStraw's line test uses 0.95 on a smoothed path, the raw path here
   * carries hand jitter, so 0.9.
   */
  straightMinChordRatio: 0.9,
  /**
   * The path length is measured between points at least this far apart (CSS px), so the jitter of the hold itself
   * (within `snapDriftPt`) and sub-pixel tremor do not count as path.
   */
  straightPathStepPx: 4,
  /** Largest distance of a raw point from the chord, CSS px: at most this ... */
  straightMaxDeviationPx: 4,
  /** ... or this share of the chord (the recogniser's `lineDeviation`), whichever is larger. */
  straightMaxDeviationRatio: 0.06,
});

export type HoldSnapMode = 'shape' | 'straight';

function finiteScale(zoom: number): number {
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

function pairs(params: readonly number[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i + 1 < params.length; i += 2) {
    out.push({ x: params[i] ?? 0, y: params[i + 1] ?? 0 });
  }
  return out;
}

/**
 * Long and short side, in page pt, of the smallest-area rectangle around `vs` (a closed polygon's vertices).
 * The smallest enclosing rectangle of a convex polygon has a side on one of its edges, so trying every edge
 * direction is exact for the convex hull and a safe bound for the at most 8 vertices the recogniser returns.
 */
function minAreaRect(vs: readonly { x: number; y: number }[]): { long: number; short: number } {
  let best: { long: number; short: number; area: number } | null = null;
  for (let i = 0; i < vs.length; i++) {
    const a = vs[i];
    const b = vs[(i + 1) % vs.length];
    if (a === undefined || b === undefined) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(len > 0)) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of vs) {
      const u = p.x * ux + p.y * uy;
      const v = -p.x * uy + p.y * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const w = maxU - minU;
    const h = maxV - minV;
    const area = w * h;
    if (best === null || area < best.area) {
      best = { long: Math.max(w, h), short: Math.min(w, h), area };
    }
  }
  return best === null ? { long: 0, short: 0 } : { long: best.long, short: best.short };
}

/** Long and short side of a closed fit in page pt, or `null` for an open kind. */
export function closedExtent(fit: ShapeFit): { long: number; short: number } | null {
  const p = fit.params;
  switch (fit.kind) {
    case SHAPE_KIND.rectangle: {
      const w = Math.abs(p[2] ?? 0);
      const h = Math.abs(p[3] ?? 0);
      return { long: Math.max(w, h), short: Math.min(w, h) };
    }
    case SHAPE_KIND.ellipse: {
      const dx = 2 * Math.abs(p[2] ?? 0);
      const dy = 2 * Math.abs(p[3] ?? 0);
      return { long: Math.max(dx, dy), short: Math.min(dx, dy) };
    }
    case SHAPE_KIND.triangle:
    case SHAPE_KIND.polygon:
      return minAreaRect(pairs(p));
    default:
      return null;
  }
}

/** Segment lengths of a line or polyline fit, page pt. */
function segmentLengths(fit: ShapeFit): number[] {
  const vs = pairs(fit.params);
  const out: number[] = [];
  for (let i = 1; i < vs.length; i++) {
    const a = vs[i - 1];
    const b = vs[i];
    if (a !== undefined && b !== undefined) out.push(Math.hypot(b.x - a.x, b.y - a.y));
  }
  return out;
}

export interface Straightness {
  /** First-to-last distance, CSS px. */
  readonly chordPx: number;
  /** Path length between points at least `straightPathStepPx` apart, CSS px. */
  readonly pathPx: number;
  /** Largest distance of a point from the chord's line, CSS px. */
  readonly maxDeviationPx: number;
}

/** How straight the raw stroke `points` (page pt) is on screen at `zoom`. Non-finite points are skipped. */
export function strokeStraightness(points: PointColumns, zoom: number): Straightness {
  const z = finiteScale(zoom);
  const n = Math.min(points.x.length, points.y.length);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = points.x[i];
    const y = points.y[i];
    if (x !== undefined && y !== undefined && Number.isFinite(x) && Number.isFinite(y)) {
      xs.push(x * z);
      ys.push(y * z);
    }
  }
  const m = xs.length;
  if (m < 2) return { chordPx: 0, pathPx: 0, maxDeviationPx: 0 };
  const x0 = xs[0] ?? 0;
  const y0 = ys[0] ?? 0;
  const x1 = xs[m - 1] ?? 0;
  const y1 = ys[m - 1] ?? 0;
  const chordPx = Math.hypot(x1 - x0, y1 - y0);
  const step = HOLD_SNAP_GATE.straightPathStepPx;
  let pathPx = 0;
  let kx = x0;
  let ky = y0;
  for (let i = 1; i < m; i++) {
    const x = xs[i] ?? kx;
    const y = ys[i] ?? ky;
    const d = Math.hypot(x - kx, y - ky);
    if (d >= step || i === m - 1) {
      pathPx += d;
      kx = x;
      ky = y;
    }
  }
  let maxDeviationPx = 0;
  if (chordPx > 0) {
    const ux = (x1 - x0) / chordPx;
    const uy = (y1 - y0) / chordPx;
    for (let i = 0; i < m; i++) {
      const dx = (xs[i] ?? x0) - x0;
      const dy = (ys[i] ?? y0) - y0;
      maxDeviationPx = Math.max(maxDeviationPx, Math.abs(dx * uy - dy * ux));
    }
  } else {
    for (let i = 0; i < m; i++) {
      maxDeviationPx = Math.max(maxDeviationPx, Math.hypot((xs[i] ?? x0) - x0, (ys[i] ?? y0) - y0));
    }
  }
  return { chordPx, pathPx: Math.max(pathPx, chordPx), maxDeviationPx };
}

/** True when a raw stroke is already nearly straight and long on screen (highlighter straight mode). */
export function nearlyStraight(points: PointColumns, zoom: number): boolean {
  const g = HOLD_SNAP_GATE;
  const s = strokeStraightness(points, zoom);
  if (!(s.chordPx >= g.lineMinPx)) return false;
  if (!(s.chordPx >= g.straightMinChordRatio * s.pathPx)) return false;
  return (
    s.maxDeviationPx <= Math.max(g.straightMaxDeviationPx, g.straightMaxDeviationRatio * s.chordPx)
  );
}

/**
 * Whether the hold path may replace the stroke with `fit` (HF3). `points` are the raw stroke's page-pt positions so
 * far, `zoom` the camera zoom (CSS px per pt) and `mode` the hold's mode: `'straight'` (highlighter: `fit` is always
 * a first-to-last line, so the raw stroke itself must be nearly straight and long) or `'shape'` (pens: lines need
 * `lineMinPx`, open polylines at most `polylineMaxSegments` segments of `polylineMinSegmentPx` each, closed shapes
 * `closedMinLongPx` by `closedMinShortPx`).
 */
export function holdSnapAllowed(
  fit: ShapeFit,
  points: PointColumns,
  zoom: number,
  mode: HoldSnapMode,
): boolean {
  const g = HOLD_SNAP_GATE;
  const z = finiteScale(zoom);
  if (mode === 'straight') {
    if (fit.kind !== SHAPE_KIND.line) return false;
    const [len = 0] = segmentLengths(fit);
    return len * z >= g.lineMinPx && nearlyStraight(points, z);
  }
  switch (fit.kind) {
    case SHAPE_KIND.line: {
      const [len = 0] = segmentLengths(fit);
      return len * z >= g.lineMinPx;
    }
    case SHAPE_KIND.polyline: {
      const segments = segmentLengths(fit);
      if (segments.length === 0 || segments.length > g.polylineMaxSegments) return false;
      return segments.every((len) => len * z >= g.polylineMinSegmentPx);
    }
    default: {
      const extent = closedExtent(fit);
      if (extent === null) return false;
      return extent.long * z >= g.closedMinLongPx && extent.short * z >= g.closedMinShortPx;
    }
  }
}
