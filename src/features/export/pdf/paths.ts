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
  let ex = px - ax;
  let ey = py - ay;
  if (len2 > 0) {
    const t = Math.max(0, Math.min(1, (ex * dx + ey * dy) / len2));
    ex -= t * dx;
    ey -= t * dy;
  }
  // Math.sqrt, not Math.hypot: this runs for every point of every outline, and hypot is several times slower.
  return Math.sqrt(ex * ex + ey * ey);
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
 * Appends to `out` the piece of the canonical path that `traceOutline` draws around control point `b` between its
 * neighbours `a` and `c` (a quadratic from the middle of `ab` to the middle of `bc`) as `PdfPathSink` writes it: its
 * chord when it strays no more than `lineEps` from it, else the curve in steps that stray at most 0.02 pt from it. The
 * piece's first point is left out (it is the previous piece's last); x, y pairs.
 */
function pushPiece(
  out: number[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  lineEps: number,
): void {
  const m1x = (ax + bx) / 2;
  const m1y = (ay + by) / 2;
  const m2x = (bx + cx) / 2;
  const m2y = (by + cy) / 2;
  // A quadratic strays from its chord by half its control point's distance from the chord's midpoint, and n equal
  // steps stray at most that over n² from the curve.
  const ex = bx - (m1x + m2x) / 2;
  const ey = by - (m1y + m2y) / 2;
  const dev = Math.sqrt(ex * ex + ey * ey) / 2;
  if (dev <= lineEps) {
    out.push(m2x, m2y);
    return;
  }
  const steps = Math.ceil(Math.sqrt(dev / 0.02));
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    const u = 1 - t;
    out.push(
      u * u * m1x + 2 * u * t * bx + t * t * m2x,
      u * u * m1y + 2 * u * t * by + t * t * m2y,
    );
  }
}

/**
 * Keeps more of a closed contour's points (`keep`, indices from `start`, `n` of them) until the path `traceOutline`
 * draws through the kept points passes within `eps` of the engine's own path, the one through all the points, where
 * every piece of it starts and turns: the middle of each edge and the middle of each piece, three quarters of its
 * control point and an eighth of each neighbour (B7f). RDP keeps the control points within `eps`, but the canonical
 * path rounds each kept point off by an eighth of the sum of its two kept edges, so a corner whose kept neighbours lie
 * far along straight sides was cut by several points (the inner corner of a thin 90° turn by 5 pt, a flat cap's corner
 * by 0.9 pt), and a stroke thinner than `2 eps` could lose its round caps. Each pass keeps the worst point of every run
 * of points that stray, or its two neighbours when it is kept already: a point kept with both neighbours draws the
 * engine's own piece and cannot stray, so every pass keeps more points and this ends, at the latest with all kept.
 *
 * A point is measured against the written piece of the last kept point at or before it and the pieces on either side,
 * and a piece depends on its kept point and that point's two kept neighbours. So after a pass only the points from two
 * kept points before each newly kept point to three after it are measured again (every point while five or fewer are
 * kept), and only the pieces whose neighbours changed are built again: the result is the same as measuring every point
 * on every pass.
 */
function keepTrace(
  pts: Float64Array,
  start: number,
  n: number,
  keep: Uint8Array,
  eps: number,
  lineEps: number,
): void {
  const xs = pts.subarray(2 * start, 2 * (start + n));
  const x = (k: number): number => xs[2 * k] ?? 0;
  const y = (k: number): number => xs[2 * k + 1] ?? 0;
  // Where the engine's path passes at each point v: the middle of the edge into v, and the middle of v's piece.
  const samples = new Float64Array(4 * n);
  for (let v = 0; v < n; v++) {
    const u = v === 0 ? n - 1 : v - 1;
    const w = v === n - 1 ? 0 : v + 1;
    samples[4 * v] = (x(u) + x(v)) / 2;
    samples[4 * v + 1] = (y(u) + y(v)) / 2;
    samples[4 * v + 2] = (x(u) + 6 * x(v) + x(w)) / 8;
    samples[4 * v + 3] = (y(u) + 6 * y(v) + y(w)) / 8;
  }
  const limit = eps + 1e-9;
  // The written piece around each kept point (x, y pairs from the middle of the edge into it), and the two
  // neighbours it was built with.
  const pieces: number[][] = [];
  const builtA = new Int32Array(n).fill(-1);
  const builtC = new Int32Array(n).fill(-1);
  const far = new Float64Array(n);
  const dirty = new Uint8Array(n).fill(1);
  const position = new Int32Array(n);
  let fresh: number[] = [];
  for (;;) {
    const kept: number[] = [];
    for (let k = 0; k < n; k++) if (keep[k] === 1) kept.push(k);
    const m = kept.length;
    for (let j = 0; j < m; j++) {
      const a = kept[(j + m - 1) % m] ?? 0;
      const b = kept[j] ?? 0;
      const c = kept[(j + 1) % m] ?? 0;
      position[b] = j;
      if (builtA[b] === a && builtC[b] === c) continue;
      const piece = [(x(a) + x(b)) / 2, (y(a) + y(b)) / 2];
      pushPiece(piece, x(a), y(a), x(b), y(b), x(c), y(c), lineEps);
      pieces[b] = piece;
      builtA[b] = a;
      builtC[b] = c;
    }
    if (m <= 5) {
      // The range below would wrap onto itself: every point uses a piece that changed.
      if (fresh.length > 0) dirty.fill(1);
    } else {
      for (const q of fresh) {
        const at = position[q] ?? 0;
        const to = kept[(at + 3) % m] ?? 0;
        let v = kept[(at + m - 2) % m] ?? 0;
        do {
          dirty[v] = 1;
          v = v + 1 === n ? 0 : v + 1;
        } while (v !== to);
      }
    }
    // How far the sample lies from piece j: exactly, or any value within the limit when it lies within it (all that
    // `stray` asks then).
    const pieceDistance = (j: number, px: number, py: number): number => {
      const piece = pieces[kept[(j + m) % m] ?? 0];
      let best = Infinity;
      if (piece === undefined) return best;
      for (let i = 2; i + 1 < piece.length; i += 2) {
        const d = distToSegment(
          px,
          py,
          piece[i - 2] ?? 0,
          piece[i - 1] ?? 0,
          piece[i] ?? 0,
          piece[i + 1] ?? 0,
        );
        if (d < best) {
          best = d;
          if (best <= limit) break;
        }
      }
      return best;
    };
    // How far the sample strays from the written path near piece j (0 when within eps).
    const stray = (j: number, px: number, py: number): number => {
      const d = pieceDistance(j, px, py);
      if (d <= limit) return 0;
      const e = Math.min(d, pieceDistance(j - 1, px, py), pieceDistance(j + 1, px, py));
      return e <= limit ? 0 : e;
    };
    // j: the last kept point at or before v (cyclic).
    let j = m - 1;
    let calm = -1;
    for (let v = 0; v < n; v++) {
      if (j + 1 < m && (kept[j + 1] ?? 0) <= v) j++;
      else if (j === m - 1 && v >= (kept[0] ?? 0) && v < (kept[m - 1] ?? 0)) j = 0;
      if (dirty[v] === 1) {
        dirty[v] = 0;
        far[v] = Math.max(
          stray(j, samples[4 * v] ?? 0, samples[4 * v + 1] ?? 0),
          stray(j, samples[4 * v + 2] ?? 0, samples[4 * v + 3] ?? 0),
        );
      }
      if (far[v] === 0) calm = v;
    }
    // Each run of straying points keeps its worst point, or that point's neighbours.
    const add: number[] = [];
    let worst = -1;
    for (let k = 1; k <= n; k++) {
      const v = (calm + k + n) % n;
      if ((far[v] ?? 0) > 0) {
        if (worst < 0 || (far[v] ?? 0) > (far[worst] ?? 0)) worst = v;
      }
      if (((far[v] ?? 0) === 0 || k === n) && worst >= 0) {
        if (keep[worst] === 1) add.push((worst + n - 1) % n, (worst + 1) % n);
        else add.push(worst);
        worst = -1;
      }
    }
    fresh = [];
    for (const k of add) {
      if (keep[k] !== 1) {
        keep[k] = 1;
        fresh.push(k);
      }
    }
    if (fresh.length === 0) return;
  }
}

/**
 * Simplifies each contour's control polygon within `eps` and keeps the points the canonical path needs to pass within
 * `eps` of the engine's (`keepTrace`; `lineEps` is the writer's chord tolerance). Contours of
 * four points or fewer (grain holes, dots) are kept as they are, so no contour disappears and `bodyContours` keeps its
 * meaning.
 */
export function simplifyOutline(
  outline: Outline,
  eps = OUTLINE_EPSILON_PT,
  lineEps = eps,
): Outline {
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
    keepTrace(points, start, n, keep, eps, lineEps);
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
 * Appends an open polyline's path operators to `parts`: `m`, then one `l` per point, the coordinates of point `i`
 * rounded to `digitsAt(i)` decimals (default 1, that is 0.1 pt), repeated rounded points left out. Returns the written
 * points (the rounded coordinates, x, y pairs), which is what the PDF strokes.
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
