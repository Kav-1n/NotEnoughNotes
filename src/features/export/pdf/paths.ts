/**
 * Stroke paths as PDF path operators (B7 item 9, ADR-0005 §3, B7f). Outlines: each contour's control polygon is
 * simplified with ε = 0.3 pt (Ramer–Douglas–Peucker, closed), `traceOutline` emits the canonical quadratic path,
 * quadratics that stay within ε of their chord become lines and the rest become cubics, and coordinates are rounded to
 * 0.1 pt. Centrelines (B7f): an open polyline simplified with the same ε, written as `m` and `l`. Worker code.
 */
import { traceOutline, type Outline, type PathSink } from '@/ink';
import { num } from './content';

/**
 * Simplification tolerance of outlines and centrelines: 0.3 pt (owner decision PDF-2, B7f; ADR-0005 §3 had 0.15 pt).
 */
export const OUTLINE_EPSILON_PT = 0.3;

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Marks the points of the open polyline `from..to` (indices into the contour, wrapping) that RDP keeps. */
function rdp(
  pts: Float64Array,
  start: number,
  n: number,
  from: number,
  to: number,
  eps: number,
  keep: Uint8Array,
): void {
  const stack: number[] = [from, to];
  while (stack.length > 0) {
    const b = stack.pop() ?? 0;
    const a = stack.pop() ?? 0;
    if (b - a < 2) continue;
    const ia = start + (a % n);
    const ib = start + (b % n);
    const ax = pts[2 * ia] ?? 0;
    const ay = pts[2 * ia + 1] ?? 0;
    const bx = pts[2 * ib] ?? 0;
    const by = pts[2 * ib + 1] ?? 0;
    let worst = -1;
    let at = -1;
    for (let k = a + 1; k < b; k++) {
      const i = start + (k % n);
      const d = distToSegment(pts[2 * i] ?? 0, pts[2 * i + 1] ?? 0, ax, ay, bx, by);
      if (d > worst) {
        worst = d;
        at = k;
      }
    }
    if (worst > eps) {
      keep[at % n] = 1;
      stack.push(a, at, at, b);
    }
  }
}

/**
 * Simplifies each contour's control polygon within `eps`. Contours of four points or fewer (grain holes, dots) are
 * kept as they are, so no contour disappears and `bodyContours` keeps its meaning.
 */
export function simplifyOutline(outline: Outline, eps = OUTLINE_EPSILON_PT): Outline {
  const { points, contours } = outline;
  const total = points.length / 2;
  const out: number[] = [];
  const starts: number[] = [];
  for (let c = 0; c < contours.length; c++) {
    const start = contours[c] ?? 0;
    const end = c + 1 < contours.length ? (contours[c + 1] ?? total) : total;
    const n = end - start;
    starts.push(out.length / 2);
    if (n <= 4) {
      for (let i = start; i < end; i++) out.push(points[2 * i] ?? 0, points[2 * i + 1] ?? 0);
      continue;
    }
    // Anchor the closed contour at its first point and the point farthest from it.
    const x0 = points[2 * start] ?? 0;
    const y0 = points[2 * start + 1] ?? 0;
    let far = 1;
    let farD = -1;
    for (let k = 1; k < n; k++) {
      const i = start + k;
      const d = Math.hypot((points[2 * i] ?? 0) - x0, (points[2 * i + 1] ?? 0) - y0);
      if (d > farD) {
        farD = d;
        far = k;
      }
    }
    const keep = new Uint8Array(n);
    keep[0] = 1;
    keep[far] = 1;
    rdp(points, start, n, 0, far, eps, keep);
    rdp(points, start, n, far, n, eps, keep);
    let kept = 0;
    for (let k = 0; k < n; k++) if (keep[k] === 1) kept++;
    if (kept < 3) {
      // A sliver: keep the original points rather than collapse it.
      for (let i = start; i < end; i++) out.push(points[2 * i] ?? 0, points[2 * i + 1] ?? 0);
      continue;
    }
    for (let k = 0; k < n; k++) {
      if (keep[k] !== 1) continue;
      const i = start + k;
      out.push(points[2 * i] ?? 0, points[2 * i + 1] ?? 0);
    }
  }
  return {
    points: Float64Array.from(out),
    contours: Uint32Array.from(starts),
    ...(outline.bodyContours !== undefined ? { bodyContours: outline.bodyContours } : {}),
  };
}

/** Receives `traceOutline`'s path and writes PDF operators: `m`, `l`, `c`, `h`, 0.1 pt coordinates. */
export class PdfPathSink implements PathSink {
  private readonly parts: string[];
  private readonly lineEps: number;
  private x = 0;
  private y = 0;
  /** The last written point, rounded, to drop zero-length segments. */
  private lastKey = '';

  constructor(parts: string[], lineEps = OUTLINE_EPSILON_PT) {
    this.parts = parts;
    this.lineEps = lineEps;
  }

  moveTo(x: number, y: number): void {
    const key = `${num(x)} ${num(y)}`;
    this.parts.push(`${key} m`);
    this.lastKey = key;
    this.x = x;
    this.y = y;
  }

  lineTo(x: number, y: number): void {
    const key = `${num(x)} ${num(y)}`;
    if (key !== this.lastKey) this.parts.push(`${key} l`);
    this.lastKey = key;
    this.x = x;
    this.y = y;
  }

  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    // A quadratic strays from its chord by half its control point's distance from the chord's midpoint.
    const dev = Math.hypot(cpx - (this.x + x) / 2, cpy - (this.y + y) / 2) / 2;
    if (dev <= this.lineEps) {
      this.lineTo(x, y);
      return;
    }
    const c1x = this.x + (2 / 3) * (cpx - this.x);
    const c1y = this.y + (2 / 3) * (cpy - this.y);
    const c2x = x + (2 / 3) * (cpx - x);
    const c2y = y + (2 / 3) * (cpy - y);
    const key = `${num(x)} ${num(y)}`;
    this.parts.push(`${num(c1x)} ${num(c1y)} ${num(c2x)} ${num(c2y)} ${key} c`);
    this.lastKey = key;
    this.x = x;
    this.y = y;
  }

  closePath(): void {
    this.parts.push('h');
  }
}

/** Appends the simplified outline's path operators (no paint operator) to `parts`. */
export function writeOutlinePath(
  outline: Outline,
  parts: string[],
  options: { readonly bodyOnly?: boolean } = {},
): void {
  traceOutline(simplifyOutline(outline), new PdfPathSink(parts), {
    bodyOnly: options.bodyOnly === true,
  });
}

/**
 * The open polyline `points` (x, y pairs) simplified within `eps` (Ramer–Douglas–Peucker): the first and last points,
 * the indices in `pinned`, and every point RDP needs. Every dropped point lies within `eps` of the kept polyline.
 */
export function simplifyPolyline(
  points: Float64Array,
  eps = OUTLINE_EPSILON_PT,
  pinned: readonly number[] = [],
): Float64Array {
  const n = points.length / 2;
  if (n <= 2) return points.slice();
  const keep = new Uint8Array(n);
  const anchors = [0, n - 1, ...pinned.filter((i) => i > 0 && i < n - 1)].sort((a, b) => a - b);
  for (const i of anchors) keep[i] = 1;
  for (let k = 0; k + 1 < anchors.length; k++) {
    rdp(points, 0, n, anchors[k] ?? 0, anchors[k + 1] ?? 0, eps, keep);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i] === 1) out.push(points[2 * i] ?? 0, points[2 * i + 1] ?? 0);
  }
  return Float64Array.from(out);
}

/**
 * Appends an open polyline's path operators to `parts`: `m`, then one `l` per point, coordinates rounded to `digits`
 * decimals (point `i` to `digitsAt(i)` when given), repeated rounded points left out. Returns the written points (the
 * rounded coordinates, x, y pairs), which is what the PDF strokes.
 */
export function writePolylinePath(
  points: Float64Array,
  parts: string[],
  digitsAt: (i: number) => number = () => 1,
): Float64Array {
  const written: number[] = [];
  let lastKey = '';
  const n = points.length / 2;
  for (let i = 0; i < n; i++) {
    const d = digitsAt(i);
    const xs = num(points[2 * i] ?? 0, d);
    const ys = num(points[2 * i + 1] ?? 0, d);
    const key = `${xs} ${ys}`;
    if (key === lastKey) continue;
    parts.push(`${key} ${written.length === 0 ? 'm' : 'l'}`);
    written.push(Number(xs), Number(ys));
    lastKey = key;
  }
  return Float64Array.from(written);
}
