/**
 * Bounds, stroke-eraser and lasso tests (B1a §4; ADR-0002 §8 and PRD SEL-1 as amended,
 * B1a review). Polygons use the nonzero rule, like outlines.
 */
import { inflate, type Point, type Rect } from '@/lib/pure/geometry';
import { strokeSpine, type Outline } from './outline';
import { maxFootprintRadius } from './pens';
import { clampPosition, snapPos } from './quant';
import type { StrokeData } from './types';

/** Share of a stroke's spine length that must lie inside the lasso (SEL-1). */
export const LASSO_LENGTH_FRACTION = 0.6;
/** Strokes with fewer samples are selected when any spine point is inside (SEL-1). */
export const LASSO_MIN_SAMPLES = 5;

/** The spine's bounding box inflated by `maxFootprintRadius`: contains the whole outline. */
export function strokeBounds(stroke: StrokeData): Rect {
  const spine = strokeSpine(stroke);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < spine.x.length; i++) {
    const x = spine.x[i] ?? 0;
    const y = spine.y[i] ?? 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return inflate({ x: minX, y: minY, w: maxX - minX, h: maxY - minY }, maxFootprintRadius(stroke));
}

/** Winding number of a closed polygon (flat x, y pairs, `n` vertices) around (px, py). */
function windingFlat(xs: ArrayLike<number>, n: number, px: number, py: number): number {
  let wn = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = xs[i * 2] ?? 0;
    const ay = xs[i * 2 + 1] ?? 0;
    const bx = xs[j * 2] ?? 0;
    const by = xs[j * 2 + 1] ?? 0;
    const cross = (bx - ax) * (py - ay) - (px - ax) * (by - ay);
    if (ay <= py) {
      if (by > py && cross > 0) wn++;
    } else if (by <= py && cross < 0) {
      wn--;
    }
  }
  return wn;
}

function flatten(polygon: readonly Point[]): Float64Array {
  const out = new Float64Array(polygon.length * 2);
  polygon.forEach((p, i) => {
    out[i * 2] = p.x;
    out[i * 2 + 1] = p.y;
  });
  return out;
}

/** True when `p` is inside `polygon` by the nonzero rule (a lasso drawn twice round still selects). */
export function pointInPolygon(p: Point, polygon: readonly Point[]): boolean {
  if (polygon.length < 3) {
    return false;
  }
  return windingFlat(flatten(polygon), polygon.length, p.x, p.y) !== 0;
}

function segPointDist2(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let u = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const qx = ax + u * dx - px;
  const qy = ay + u * dy - py;
  return qx * qx + qy * qy;
}

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/** Squared distance between segments AB and CD (0 when they cross). */
export function segSegDist2(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): number {
  const o1 = orient(ax, ay, bx, by, cx, cy);
  const o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay);
  const o4 = orient(cx, cy, dx, dy, bx, by);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return 0;
  }
  return Math.min(
    segPointDist2(ax, ay, bx, by, cx, cy),
    segPointDist2(ax, ay, bx, by, dx, dy),
    segPointDist2(cx, cy, dx, dy, ax, ay),
    segPointDist2(cx, cy, dx, dy, bx, by),
  );
}

/**
 * Stroke eraser: true when the capsule path (every point within `radius` of the polyline
 * `eraserPath`; one point is a disc) meets the filled outline polygon (nonzero). Only the body
 * contours count: a pencil's grain holes are paper specks inside its body, and erasing over
 * one still erases the stroke (B1p).
 */
export function strokeTouches(
  outline: Outline,
  eraserPath: readonly Point[],
  radius: number,
): boolean {
  const pts = outline.points;
  const total = pts.length / 2;
  const n =
    outline.bodyContours === undefined ? total : (outline.contours[outline.bodyContours] ?? total);
  if (n === 0 || eraserPath.length === 0) {
    return false;
  }
  const r2 = radius * radius;
  // Box test first.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2] ?? 0;
    const y = pts[i * 2 + 1] ?? 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const first = eraserPath[0] ?? { x: 0, y: 0 };
  const segs = Math.max(1, eraserPath.length - 1);
  for (let s = 0; s < segs; s++) {
    const a = eraserPath[s] ?? first;
    const b = eraserPath[Math.min(s + 1, eraserPath.length - 1)] ?? a;
    if (
      Math.max(a.x, b.x) + radius < minX ||
      Math.min(a.x, b.x) - radius > maxX ||
      Math.max(a.y, b.y) + radius < minY ||
      Math.min(a.y, b.y) - radius > maxY
    ) {
      continue;
    }
    if (n >= 3 && windingFlat(pts, n, a.x, a.y) !== 0) {
      return true;
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const d2 = segSegDist2(
        a.x,
        a.y,
        b.x,
        b.y,
        pts[i * 2] ?? 0,
        pts[i * 2 + 1] ?? 0,
        pts[j * 2] ?? 0,
        pts[j * 2 + 1] ?? 0,
      );
      if (d2 <= r2) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Exact quick reject for the lasso: every spine point lies in the bounding box of the
 * grid-snapped samples (the stabiliser output stays between its previous output and the new
 * input, and snapping a value between two grid points stays between them), and any point
 * inside the lasso lies in the lasso's bounding box. Disjoint boxes: nothing can be inside.
 */
function mayReach(lasso: readonly Point[], stroke: StrokeData): boolean {
  let lx0 = Infinity;
  let ly0 = Infinity;
  let lx1 = -Infinity;
  let ly1 = -Infinity;
  for (const p of lasso) {
    if (p.x < lx0) lx0 = p.x;
    if (p.x > lx1) lx1 = p.x;
    if (p.y < ly0) ly0 = p.y;
    if (p.y > ly1) ly1 = p.y;
  }
  const { x, y } = stroke.samples;
  let sx0 = Infinity;
  let sy0 = Infinity;
  let sx1 = -Infinity;
  let sy1 = -Infinity;
  for (let i = 0; i < x.length; i++) {
    const px = snapPos(clampPosition(x[i] ?? 0));
    const py = snapPos(clampPosition(y[i] ?? 0));
    if (px < sx0) sx0 = px;
    if (px > sx1) sx1 = px;
    if (py < sy0) sy0 = py;
    if (py > sy1) sy1 = py;
  }
  return sx0 <= lx1 && lx0 <= sx1 && sy0 <= ly1 && ly0 <= sy1;
}

/**
 * SEL-1 by length: each spine segment counts as inside when its midpoint is inside the lasso
 * (nonzero); the stroke is selected when at least 60% of its spine length is inside. A stroke
 * under 5 samples or of zero length is selected when any spine point is inside.
 */
export function lassoSelectsStroke(lasso: readonly Point[], stroke: StrokeData): boolean {
  if (lasso.length < 3) {
    return false;
  }
  if (!mayReach(lasso, stroke)) {
    return false;
  }
  const poly = flatten(lasso);
  const m = lasso.length;
  const { x, y } = strokeSpine(stroke);
  const n = x.length;
  let total = 0;
  let inside = 0;
  for (let i = 0; i + 1 < n; i++) {
    const ax = x[i] ?? 0;
    const ay = y[i] ?? 0;
    const bx = x[i + 1] ?? 0;
    const by = y[i + 1] ?? 0;
    const len = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
    total += len;
    if (len > 0 && windingFlat(poly, m, (ax + bx) / 2, (ay + by) / 2) !== 0) {
      inside += len;
    }
  }
  if (n < LASSO_MIN_SAMPLES || total === 0) {
    for (let i = 0; i < n; i++) {
      if (windingFlat(poly, m, x[i] ?? 0, y[i] ?? 0) !== 0) {
        return true;
      }
    }
    return false;
  }
  return inside >= LASSO_LENGTH_FRACTION * total;
}

function segmentIntersectionX(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): number | null {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (den === 0) {
    return null;
  }
  const u = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const v = ((cx - ax) * ry - (cy - ay) * rx) / den;
  if (u < 0 || u > 1 || v < 0 || v > 1) {
    return null;
  }
  return ax + u * rx;
}

interface Edge {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly lasso: boolean;
}

function edgesOf(poly: readonly Point[], lasso: boolean): Edge[] {
  const out: Edge[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] ?? { x: 0, y: 0 };
    const b = poly[(i + 1) % poly.length] ?? a;
    if (a.x !== b.x) {
      out.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, lasso });
    }
  }
  return out;
}

function polygonArea(poly: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] ?? { x: 0, y: 0 };
    const b = poly[(i + 1) % poly.length] ?? a;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/**
 * The fraction (0–1) of the item's quad (any simple polygon) that lies inside the lasso by
 * the nonzero rule. Exact up to rounding: within each vertical slab between event x values
 * (vertices and edge crossings) the inside cross-section is linear in x, so its area is the
 * slab width × the cross-section at mid-slab. B3 applies the 50% rule. A zero-area quad
 * counts as 1 when its first vertex is inside, else 0.
 */
export function lassoAreaFraction(lasso: readonly Point[], quad: readonly Point[]): number {
  if (lasso.length < 3 || quad.length === 0) {
    return 0;
  }
  const area = polygonArea(quad);
  if (!(area > 0)) {
    return pointInPolygon(quad[0] ?? { x: 0, y: 0 }, lasso) ? 1 : 0;
  }
  let qMinX = Infinity;
  let qMaxX = -Infinity;
  for (const p of quad) {
    qMinX = Math.min(qMinX, p.x);
    qMaxX = Math.max(qMaxX, p.x);
  }
  const lassoEdges = edgesOf(lasso, true).filter(
    (e) => Math.max(e.ax, e.bx) >= qMinX && Math.min(e.ax, e.bx) <= qMaxX,
  );
  const quadEdges = edgesOf(quad, false);
  const edges = [...lassoEdges, ...quadEdges];
  const xs: number[] = [qMinX, qMaxX];
  for (const e of edges) {
    for (const x of [e.ax, e.bx]) {
      if (x > qMinX && x < qMaxX) xs.push(x);
    }
  }
  // Event x values from crossings: lasso × lasso and lasso × quad (quad edges do not cross).
  for (let i = 0; i < lassoEdges.length; i++) {
    const e = lassoEdges[i];
    if (e === undefined) continue;
    for (let j = i + 1; j < edges.length; j++) {
      const f = edges[j];
      if (f === undefined) continue;
      const x = segmentIntersectionX(e.ax, e.ay, e.bx, e.by, f.ax, f.ay, f.bx, f.by);
      if (x !== null && x > qMinX && x < qMaxX) xs.push(x);
    }
  }
  xs.sort((a, b) => a - b);
  let inside = 0;
  const hits: { y: number; dw: number; dq: number }[] = [];
  for (let k = 0; k + 1 < xs.length; k++) {
    const x0 = xs[k] ?? 0;
    const x1 = xs[k + 1] ?? 0;
    if (!(x1 > x0)) continue;
    const xm = (x0 + x1) / 2;
    hits.length = 0;
    for (const e of edges) {
      const lo = Math.min(e.ax, e.bx);
      const hi = Math.max(e.ax, e.bx);
      if (xm <= lo || xm >= hi) continue;
      const y = e.ay + ((xm - e.ax) * (e.by - e.ay)) / (e.bx - e.ax);
      const dir = e.bx > e.ax ? 1 : -1;
      hits.push({ y, dw: e.lasso ? dir : 0, dq: e.lasso ? 0 : dir });
    }
    hits.sort((a, b) => a.y - b.y);
    let w = 0;
    let q = 0;
    let len = 0;
    for (let h = 0; h < hits.length; h++) {
      const hit = hits[h];
      if (hit === undefined) continue;
      w += hit.dw;
      q += hit.dq;
      const next = hits[h + 1];
      if (next !== undefined && w !== 0 && q !== 0) {
        len += next.y - hit.y;
      }
    }
    inside += (x1 - x0) * len;
  }
  return Math.min(1, Math.max(0, inside / area));
}
