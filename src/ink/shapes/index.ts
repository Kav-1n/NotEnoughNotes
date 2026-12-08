/**
 * Shape recognition and regeneration (B1a §5, ADR-0002 §7). `recognizeShape` finds corners
 * with ShortStraw (Wolin, Eoff, Hammond 2008) and fits lines, vertices and ellipses by least
 * squares. `shapeSamples` turns a fit back into a stroke B3 stores under the raw stroke's id.
 * Every constant lives in `config.ts`; hold timing and lock angles are the caller's parameters.
 */
import { SHAPE_CONFIG } from './config';
import { strokeSpine } from '../outline';
import { MAX_ABS_POSITION, clampPosition } from '../quant';
import { MAX_SAMPLES, isValidShape } from '../stroke';
import { SHAPE_KIND, type ShapeFit, type ShapeKind, type StrokeData } from '../types';

export { SHAPE_CONFIG } from './config';

/** The recogniser constants (`SHAPE_CONFIG`'s shape). */
export type ShapeConfig = { readonly [K in keyof typeof SHAPE_CONFIG]: number };

/** Options for `recognizeShape`. */
export interface RecognizeOptions {
  /** Kinds the caller accepts (default: all). A rejected rectangle falls back to a 4-gon. */
  readonly kinds?: readonly ShapeKind[];
  /** Overrides for `SHAPE_CONFIG` (tests and tuning). */
  readonly config?: Partial<ShapeConfig>;
}

/** Anything with x and y columns: `SampleColumns`, a spine, plain arrays. */
export interface PointColumns {
  readonly x: ArrayLike<number>;
  readonly y: ArrayLike<number>;
}

interface Path {
  readonly x: number[];
  readonly y: number[];
  /** Cumulative arc length. */
  readonly cum: number[];
}

interface Line {
  readonly mx: number;
  readonly my: number;
  readonly dx: number;
  readonly dy: number;
}

interface Vertex {
  readonly x: number;
  readonly y: number;
}

const at = (a: readonly number[], i: number): number => a[i] ?? 0;

function makePath(x: number[], y: number[]): Path {
  const cum = [0];
  for (let i = 1; i < x.length; i++) {
    cum.push(at(cum, i - 1) + Math.hypot(at(x, i) - at(x, i - 1), at(y, i) - at(y, i - 1)));
  }
  return { x, y, cum };
}

/** ShortStraw resampling: points every `spacing` along the polyline, keeping both ends. */
function resample(x: readonly number[], y: readonly number[], spacing: number): Path {
  const ox = [at(x, 0)];
  const oy = [at(y, 0)];
  let px = at(x, 0);
  let py = at(y, 0);
  let acc = 0;
  for (let i = 1; i < x.length; i++) {
    const qx = at(x, i);
    const qy = at(y, i);
    let d = Math.hypot(qx - px, qy - py);
    if (!Number.isFinite(d)) {
      // Unreachable for spans `recognizeShape` accepts; never loop on an infinite step.
      break;
    }
    while (d > 0 && acc + d >= spacing) {
      const u = (spacing - acc) / d;
      px += u * (qx - px);
      py += u * (qy - py);
      ox.push(px);
      oy.push(py);
      acc = 0;
      d = Math.hypot(qx - px, qy - py);
    }
    acc += d;
    px = qx;
    py = qy;
  }
  const lx = at(x, x.length - 1);
  const ly = at(y, y.length - 1);
  if (Math.hypot(lx - at(ox, ox.length - 1), ly - at(oy, oy.length - 1)) > spacing * 1e-6) {
    ox.push(lx);
    oy.push(ly);
  }
  return makePath(ox, oy);
}

/**
 * A moving average over `radius` points each side (the window shrinks at the ends so both
 * end points stay put). Removes sample jitter before corner finding.
 */
function smooth(p: Path, radius: number): Path {
  const n = p.x.length;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.min(radius, i, n - 1 - i);
    let sx = 0;
    let sy = 0;
    for (let j = i - r; j <= i + r; j++) {
      sx += at(p.x, j);
      sy += at(p.y, j);
    }
    x.push(sx / (2 * r + 1));
    y.push(sy / (2 * r + 1));
  }
  return makePath(x, y);
}

function dist(p: Path, i: number, j: number): number {
  return Math.hypot(at(p.x, i) - at(p.x, j), at(p.y, i) - at(p.y, j));
}

function isLine(p: Path, a: number, b: number, ratio: number): boolean {
  const len = at(p.cum, b) - at(p.cum, a);
  return len <= 0 || dist(p, a, b) / len > ratio;
}

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? at(s, m) : (at(s, m - 1) + at(s, m)) / 2;
}

function straws(p: Path, w: number): number[] {
  const n = p.x.length;
  const out = new Array<number>(n).fill(Infinity);
  for (let i = w; i < n - w; i++) {
    out[i] = dist(p, i - w, i + w);
  }
  return out;
}

/** ShortStraw corners of an open path (indices, both ends included, ascending). */
function shortStraw(p: Path, cfg: ShapeConfig): number[] {
  const n = p.x.length;
  const w = cfg.strawWindow;
  if (n < 2 * w + 1) {
    return n > 1 ? [0, n - 1] : [0];
  }
  const st = straws(p, w);
  const threshold = median(st.slice(w, n - w)) * cfg.strawThreshold;
  const corners = [0];
  for (let i = w; i < n - w;) {
    if (at(st, i) < threshold) {
      let best = i;
      while (i < n - w && at(st, i) < threshold) {
        if (at(st, i) < at(st, best)) {
          best = i;
        }
        i++;
      }
      corners.push(best);
    } else {
      i++;
    }
  }
  corners.push(n - 1);
  // Halfway corners: split segments that are not lines at their smallest straw.
  for (let pass = 0; pass < cfg.maxRefinePasses; pass++) {
    let changed = false;
    for (let j = 1; j < corners.length; j++) {
      const a = at(corners, j - 1);
      const b = at(corners, j);
      if (
        b - a < 2 ||
        isLine(p, a, b, cfg.lineRatio) ||
        maxDeviation(p, a, b) <= Math.max(cfg.lineDeviation * dist(p, a, b), cfg.lineDeviationAbs)
      ) {
        continue;
      }
      const q = Math.floor((b - a) / 4);
      let best = (a + b) >> 1;
      for (let i = a + Math.max(1, q); i <= b - Math.max(1, q); i++) {
        if (at(st, i) < at(st, best)) {
          best = i;
        }
      }
      if (best > a && best < b) {
        corners.splice(j, 0, best);
        changed = true;
        j++;
      }
    }
    if (!changed) {
      break;
    }
  }
  // Collinear removal.
  for (let j = 1; j < corners.length - 1;) {
    if (isLine(p, at(corners, j - 1), at(corners, j + 1), cfg.lineRatio)) {
      corners.splice(j, 1);
    } else {
      j++;
    }
  }
  return corners;
}

/** The unsigned turn (0–π) at `b` going a → b → c. */
function turn(p: Path, a: number, b: number, c: number): number {
  const ux = at(p.x, b) - at(p.x, a);
  const uy = at(p.y, b) - at(p.y, a);
  const vx = at(p.x, c) - at(p.x, b);
  const vy = at(p.y, c) - at(p.y, b);
  return Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy);
}

/** Removes the gentlest corner while it turns less than `minTurn` (ends of open paths stay). */
function mergeGentle(p: Path, corners: number[], closed: boolean, minTurn: number): void {
  for (;;) {
    const k = corners.length;
    if (closed ? k <= 3 : k <= 2) {
      return;
    }
    let worst = -1;
    let worstTurn = minTurn;
    for (let j = closed ? 0 : 1; j < (closed ? k : k - 1); j++) {
      const t = turn(p, at(corners, (j - 1 + k) % k), at(corners, j), at(corners, (j + 1) % k));
      if (t < worstTurn) {
        worstTurn = t;
        worst = j;
      }
    }
    if (worst < 0) {
      return;
    }
    corners.splice(worst, 1);
  }
}

/**
 * Merges corners that bound a segment shorter than `minLength` of arc (a closing seam, a
 * doubled corner): of the two, the gentler goes; ends of open paths stay.
 */
function mergeShort(p: Path, corners: number[], closed: boolean, minLength: number): void {
  const total = at(p.cum, p.x.length - 1);
  for (;;) {
    const k = corners.length;
    if (closed ? k <= 3 : k <= 2) {
      return;
    }
    let shortest = -1;
    let shortestLen = minLength;
    const segments = closed ? k : k - 1;
    for (let j = 0; j < segments; j++) {
      const a = at(p.cum, at(corners, j));
      const b = j + 1 < k ? at(p.cum, at(corners, j + 1)) : total + at(p.cum, at(corners, 0));
      if (b - a < shortestLen) {
        shortestLen = b - a;
        shortest = j;
      }
    }
    if (shortest < 0) {
      return;
    }
    const j1 = shortest;
    const j2 = (shortest + 1) % k;
    const turnAt = (j: number): number =>
      turn(p, at(corners, (j - 1 + k) % k), at(corners, j), at(corners, (j + 1) % k));
    let drop: number;
    if (!closed && j1 === 0) {
      drop = j2;
    } else if (!closed && j2 === k - 1) {
      drop = j1;
    } else {
      drop = turnAt(j1) <= turnAt(j2) ? j1 : j2;
    }
    corners.splice(drop, 1);
  }
}

/** Total least squares line through path points a..b (inclusive), oriented a → b. */
function fitLine(p: Path, a: number, b: number): Line {
  let mx = 0;
  let my = 0;
  const n = b - a + 1;
  for (let i = a; i <= b; i++) {
    mx += at(p.x, i);
    my += at(p.y, i);
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = a; i <= b; i++) {
    const dx = at(p.x, i) - mx;
    const dy = at(p.y, i) - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  let dx = at(p.x, b) - at(p.x, a);
  let dy = at(p.y, b) - at(p.y, a);
  if (!Number.isFinite(sxx + syy + sxy)) {
    // Overflowed squares (unreachable for accepted spans): a NaN line, rejected at the end.
    return { mx, my, dx: NaN, dy: NaN };
  }
  if (sxx + syy > 0) {
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const cx = Math.cos(th);
    const cy = Math.sin(th);
    const s = cx * dx + cy * dy < 0 ? -1 : 1;
    dx = cx * s;
    dy = cy * s;
  } else {
    const len = Math.hypot(dx, dy);
    dx = len > 0 ? dx / len : 1;
    dy = len > 0 ? dy / len : 0;
  }
  return { mx, my, dx, dy };
}

/** The line fit of a segment's middle part (rounded corners skipped). */
function segmentLine(p: Path, a: number, b: number, trim: number): Line {
  const cut = Math.floor((b - a) * trim);
  const lo = a + cut;
  const hi = b - cut;
  return hi - lo >= 1 ? fitLine(p, lo, hi) : fitLine(p, a, b);
}

function project(l: Line, x: number, y: number): Vertex {
  const s = (x - l.mx) * l.dx + (y - l.my) * l.dy;
  return { x: l.mx + s * l.dx, y: l.my + s * l.dy };
}

/** Where two lines meet, or `fallback` when they are near-parallel or meet far away. */
function meet(l1: Line, l2: Line, fallback: Vertex, maxShift: number): Vertex {
  const cross = l1.dx * l2.dy - l1.dy * l2.dx;
  if (Math.abs(cross) < 1e-6) {
    return fallback;
  }
  const s = ((l2.mx - l1.mx) * l2.dy - (l2.my - l1.my) * l2.dx) / cross;
  const v = { x: l1.mx + s * l1.dx, y: l1.my + s * l1.dy };
  return Math.hypot(v.x - fallback.x, v.y - fallback.y) <= maxShift ? v : fallback;
}

function pointAt(p: Path, i: number): Vertex {
  return { x: at(p.x, i), y: at(p.y, i) };
}

function segDist(px: number, py: number, a: Vertex, b: Vertex): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const u = l2 > 0 ? Math.min(1, Math.max(0, ((px - a.x) * dx + (py - a.y) * dy) / l2)) : 0;
  return Math.hypot(px - a.x - u * dx, py - a.y - u * dy);
}

function maxDeviation(p: Path, a: number, b: number): number {
  const pa = pointAt(p, a);
  const pb = pointAt(p, b);
  let m = 0;
  for (let i = a; i <= b; i++) {
    m = Math.max(m, segDist(at(p.x, i), at(p.y, i), pa, pb));
  }
  return m;
}

function resolveConfig(options: RecognizeOptions | undefined): ShapeConfig {
  return { ...SHAPE_CONFIG, ...(options?.config ?? {}) };
}

function fit(kind: ShapeKind, params: readonly number[]): ShapeFit {
  return { kind, params: Object.freeze(params.map((v) => Math.fround(v))) };
}

function verticesParams(vs: readonly Vertex[]): number[] {
  const out: number[] = [];
  for (const v of vs) {
    out.push(v.x, v.y);
  }
  return out;
}

function recognizeOpen(p: Path, diag: number, cfg: ShapeConfig): ShapeFit | null {
  const n = p.x.length;
  const corners = shortStraw(p, cfg);
  mergeGentle(p, corners, false, cfg.minTurn);
  const total = at(p.cum, n - 1);
  // Hooks at either end (before short-segment merging, which keeps the ends).
  if (corners.length >= 3) {
    if (at(p.cum, at(corners, 1)) < cfg.hookFraction * total) {
      corners.shift();
    }
  }
  if (corners.length >= 3) {
    const k = corners.length;
    if (total - at(p.cum, at(corners, k - 2)) < cfg.hookFraction * total) {
      corners.pop();
    }
  }
  mergeShort(p, corners, false, cfg.minSegmentFraction * total);
  mergeGentle(p, corners, false, cfg.minTurn);
  const k = corners.length;
  if (k < 2) {
    return null;
  }
  for (let j = 1; j < k; j++) {
    const a = at(corners, j - 1);
    const b = at(corners, j);
    const chord = dist(p, a, b);
    if (maxDeviation(p, a, b) > Math.max(cfg.lineDeviation * chord, cfg.lineDeviationAbs)) {
      return null;
    }
    if (j < k - 1 && turn(p, a, b, at(corners, j + 1)) > cfg.maxTurn) {
      return null;
    }
  }
  if (k > cfg.maxPolylineVertices) {
    return null;
  }
  const lines: Line[] = [];
  for (let j = 1; j < k; j++) {
    lines.push(segmentLine(p, at(corners, j - 1), at(corners, j), cfg.segmentTrim));
  }
  const first = lines[0];
  const last = lines[lines.length - 1];
  if (first === undefined || last === undefined) {
    return null;
  }
  const vs: Vertex[] = [project(first, at(p.x, at(corners, 0)), at(p.y, at(corners, 0)))];
  for (let j = 1; j < k - 1; j++) {
    const l1 = lines[j - 1];
    const l2 = lines[j];
    const c = pointAt(p, at(corners, j));
    vs.push(l1 !== undefined && l2 !== undefined ? meet(l1, l2, c, 0.1 * diag) : c);
  }
  const end = at(corners, k - 1);
  vs.push(project(last, at(p.x, end), at(p.y, end)));
  return k === 2
    ? fit(SHAPE_KIND.line, verticesParams(vs))
    : fit(SHAPE_KIND.polyline, verticesParams(vs));
}

interface EllipseFit {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly theta: number;
  readonly error: number;
}

/** Least-squares ellipse of a closed path (its last point repeats the first and is skipped). */
function fitEllipse(p: Path, halfDiag: number): EllipseFit | null {
  const n = p.x.length - 1;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += at(p.x, i);
    cy += at(p.y, i);
  }
  cx /= n;
  cy /= n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = at(p.x, i) - cx;
    const dy = at(p.y, i) - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  let s40 = 0;
  let s22 = 0;
  let s04 = 0;
  let s20 = 0;
  let s02 = 0;
  const us: number[] = [];
  const vs: number[] = [];
  for (let i = 0; i < n; i++) {
    const dx = at(p.x, i) - cx;
    const dy = at(p.y, i) - cy;
    const u = dx * c + dy * s;
    const v = -dx * s + dy * c;
    us.push(u);
    vs.push(v);
    s40 += u ** 4;
    s22 += u * u * v * v;
    s04 += v ** 4;
    s20 += u * u;
    s02 += v * v;
  }
  const det = s40 * s04 - s22 * s22;
  if (!(det > 0)) {
    return null;
  }
  const A = (s20 * s04 - s02 * s22) / det;
  const B = (s40 * s02 - s22 * s20) / det;
  if (!(A > 0 && B > 0)) {
    return null;
  }
  let err = 0;
  for (let i = 0; i < n; i++) {
    const u = at(us, i);
    const v = at(vs, i);
    const rho = Math.hypot(u, v);
    const expected = rho > 0 ? rho / Math.sqrt(A * u * u + B * v * v) : 0;
    err += Math.abs(rho - expected);
  }
  return {
    cx,
    cy,
    rx: 1 / Math.sqrt(A),
    ry: 1 / Math.sqrt(B),
    theta,
    error: err / n / halfDiag,
  };
}

function polygonError(p: Path, vs: readonly Vertex[], halfDiag: number): number {
  const n = p.x.length;
  const k = vs.length;
  let err = 0;
  for (let i = 0; i < n; i++) {
    let m = Infinity;
    for (let j = 0; j < k; j++) {
      const a = vs[j];
      const b = vs[(j + 1) % k];
      if (a !== undefined && b !== undefined) {
        m = Math.min(m, segDist(at(p.x, i), at(p.y, i), a, b));
      }
    }
    err += m;
  }
  return err / n / halfDiag;
}

/** Whether a b and c d properly cross. */
function segmentsCross(a: Vertex, b: Vertex, c: Vertex, d: Vertex): boolean {
  const o = (p: Vertex, q: Vertex, r: Vertex): number =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/**
 * A drawable polygon: no vertex turns back more than `maxTurn` (a spike or retrace) and no
 * two non-adjacent edges cross (a closed zigzag is a scribble, not a polygon).
 */
function isSimplePolygon(vs: readonly Vertex[], maxTurn: number): boolean {
  const k = vs.length;
  const v = (i: number): Vertex => vs[((i % k) + k) % k] ?? { x: 0, y: 0 };
  for (let j = 0; j < k; j++) {
    const a = v(j - 1);
    const b = v(j);
    const c = v(j + 1);
    const t = Math.atan2(
      Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)),
      (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y),
    );
    if (t > maxTurn) {
      return false;
    }
  }
  for (let i = 0; i < k; i++) {
    for (let j = i + 2; j < k; j++) {
      if (i === 0 && j === k - 1) {
        continue;
      }
      if (segmentsCross(v(i), v(i + 1), v(j), v(j + 1))) {
        return false;
      }
    }
  }
  return true;
}

function shoelace(xs: readonly number[], ys: readonly number[]): number {
  let a = 0;
  const n = xs.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += at(xs, i) * at(ys, j) - at(xs, j) * at(ys, i);
  }
  return a / 2;
}

/** Closed-path corners: rotate to start at the smallest cyclic straw, then run ShortStraw. */
function closedCorners(p: Path, cfg: ShapeConfig): { path: Path; corners: number[] } {
  // p is closed: last point ≈ first point. Work on the cycle without the duplicate end.
  const m = p.x.length - 1;
  const w = cfg.strawWindow;
  let start = 0;
  if (m >= 2 * w + 1) {
    let best = Infinity;
    for (let i = 0; i < m; i++) {
      const a = (i - w + m) % m;
      const b = (i + w) % m;
      const d = Math.hypot(at(p.x, a) - at(p.x, b), at(p.y, a) - at(p.y, b));
      if (d < best) {
        best = d;
        start = i;
      }
    }
  }
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i <= m; i++) {
    x.push(at(p.x, (start + i) % m));
    y.push(at(p.y, (start + i) % m));
  }
  const path = makePath(x, y);
  const corners = shortStraw(path, cfg);
  corners.pop(); // the end repeats the start
  mergeGentle(path, corners, true, cfg.minTurn);
  mergeShort(path, corners, true, cfg.minSegmentFraction * at(path.cum, path.x.length - 1));
  // Merging a short segment changes its neighbours' turns.
  mergeGentle(path, corners, true, cfg.minTurn);
  return { path, corners };
}

function normaliseHalfTurn(a: number): number {
  let r = a % Math.PI;
  if (r <= -Math.PI / 2) r += Math.PI;
  if (r > Math.PI / 2) r -= Math.PI;
  return r;
}

function rectangleFit(vs: readonly Vertex[], cfg: ShapeConfig): ShapeFit {
  let c4 = 0;
  let s4 = 0;
  for (let j = 0; j < 4; j++) {
    const a = vs[j];
    const b = vs[(j + 1) % 4];
    if (a !== undefined && b !== undefined) {
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      c4 += len * Math.cos(4 * ang);
      s4 += len * Math.sin(4 * ang);
    }
  }
  let theta = Math.atan2(s4, c4) / 4;
  if (Math.abs(theta) <= cfg.rectAxisSnap) {
    theta = 0;
  }
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const us = vs.map((v) => v.x * c + v.y * s).sort((a, b) => a - b);
  const ws = vs.map((v) => -v.x * s + v.y * c).sort((a, b) => a - b);
  let w = (at(us, 2) + at(us, 3) - at(us, 0) - at(us, 1)) / 2;
  let h = (at(ws, 2) + at(ws, 3) - at(ws, 0) - at(ws, 1)) / 2;
  const cu = (at(us, 0) + at(us, 1) + at(us, 2) + at(us, 3)) / 4;
  const cv = (at(ws, 0) + at(ws, 1) + at(ws, 2) + at(ws, 3)) / 4;
  if (Math.min(w, h) > cfg.squareRatio * Math.max(w, h)) {
    w = h = (w + h) / 2;
  }
  return fit(SHAPE_KIND.rectangle, [cu * c - cv * s, cu * s + cv * c, w, h, theta]);
}

function ellipseShape(e: EllipseFit, cfg: ShapeConfig): ShapeFit {
  let { rx, ry, theta } = e;
  if (rx < ry) {
    [rx, ry] = [ry, rx];
    theta += Math.PI / 2;
  }
  if (ry > cfg.circleRatio * rx) {
    const r = (rx + ry) / 2;
    return fit(SHAPE_KIND.ellipse, [e.cx, e.cy, r, r, 0]);
  }
  return fit(SHAPE_KIND.ellipse, [e.cx, e.cy, rx, ry, normaliseHalfTurn(theta)]);
}

function recognizeClosed(p: Path, diag: number, cfg: ShapeConfig): ShapeFit | null {
  const halfDiag = diag / 2;
  if (Math.abs(shoelace(p.x, p.y)) < cfg.minClosedArea * diag * diag) {
    return null;
  }
  const ellipse = fitEllipse(p, halfDiag);
  const { path, corners } = closedCorners(p, cfg);
  const k = corners.length;
  let poly: { vs: Vertex[]; error: number } | null = null;
  if (k >= 3 && k <= cfg.maxPolygonCorners) {
    const lines: Line[] = [];
    const m = path.x.length - 1;
    for (let j = 0; j < k; j++) {
      const a = at(corners, j);
      const b = j + 1 < k ? at(corners, j + 1) : m;
      lines.push(segmentLine(path, a, b, cfg.segmentTrim));
    }
    const vs: Vertex[] = [];
    for (let j = 0; j < k; j++) {
      const l1 = lines[(j - 1 + k) % k];
      const l2 = lines[j];
      const c = pointAt(path, at(corners, j));
      vs.push(l1 !== undefined && l2 !== undefined ? meet(l1, l2, c, 0.1 * diag) : c);
    }
    const error = polygonError(path, vs, halfDiag);
    poly = isSimplePolygon(vs, cfg.maxTurn) ? { vs, error } : null;
  }
  const ellipseOk = ellipse !== null && ellipse.error <= cfg.ellipseError;
  const polyOk =
    poly !== null &&
    poly.error <= cfg.polygonError &&
    (!ellipseOk || poly.error < cfg.ellipseTieFactor * ellipse.error);
  if (polyOk && poly !== null) {
    const vs = poly.vs;
    if (vs.length === 3) {
      return fit(SHAPE_KIND.triangle, verticesParams(vs));
    }
    if (vs.length === 4) {
      let right = true;
      for (let j = 0; j < 4; j++) {
        const a = vs[(j + 3) % 4];
        const b = vs[j];
        const c = vs[(j + 1) % 4];
        if (a !== undefined && b !== undefined && c !== undefined) {
          const t = Math.atan2(
            Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)),
            (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y),
          );
          if (Math.abs(t - Math.PI / 2) > cfg.rectAngleTolerance) {
            right = false;
          }
        }
      }
      if (right) {
        return rectangleFit(vs, cfg);
      }
    }
    if (vs.length >= cfg.minPolygonCorners) {
      return fit(SHAPE_KIND.polygon, verticesParams(vs));
    }
  }
  return ellipseOk ? ellipseShape(ellipse, cfg) : null;
}

/** Applies the caller's kind filter; a rectangle falls back to its 4-gon when only polygons are allowed. */
function allow(f: ShapeFit | null, kinds: readonly ShapeKind[] | undefined): ShapeFit | null {
  if (f === null || kinds === undefined || kinds.includes(f.kind)) {
    return f;
  }
  if (f.kind === SHAPE_KIND.rectangle && kinds.includes(SHAPE_KIND.polygon)) {
    const [cx = 0, cy = 0, w = 0, h = 0, th = 0] = f.params;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const corners = [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ].flatMap(([u = 0, v = 0]) => [cx + u * c - v * s, cy + u * s + v * c]);
    return fit(SHAPE_KIND.polygon, corners);
  }
  return null;
}

/**
 * Recognises a line, polyline, triangle, rectangle (or square), ellipse (or circle) or
 * polygon (4–8 corners, not a rectangle) in raw samples, or returns `null` (a scribble, a
 * curve, a dot). Closed strokes have their overshoot trimmed. Near ties between an ellipse
 * and a polygon go to the ellipse. Parameters are rounded to f32 so they round-trip the codec.
 * Non-finite samples are skipped; any finite sample with |x| or |y| above `MAX_ABS_POSITION`
 * gives `null`. A non-null result always passes `isValidShape`.
 */
export function recognizeShape(samples: PointColumns, options?: RecognizeOptions): ShapeFit | null {
  const cfg = resolveConfig(options);
  const xs: number[] = [];
  const ys: number[] = [];
  const n = Math.min(samples.x.length, samples.y.length);
  for (let i = 0; i < n; i++) {
    const x = samples.x[i] ?? NaN;
    const y = samples.y[i] ?? NaN;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      if (Math.abs(x) > MAX_ABS_POSITION || Math.abs(y) > MAX_ABS_POSITION) {
        // Beyond the codec's position range: no fit could be stored or drawn.
        return null;
      }
      xs.push(x);
      ys.push(y);
    }
  }
  if (xs.length < 2) {
    return null;
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < xs.length; i++) {
    const x = at(xs, i);
    const y = at(ys, i);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  // Squared distances summed over every sample must stay finite (least squares, ShortStraw).
  if (!(diag >= cfg.minDiagonal) || !Number.isFinite(diag * diag * xs.length)) {
    return null;
  }
  const fine = smooth(
    resample(xs, ys, diag / (cfg.resampleDivisions * cfg.smoothOversample)),
    cfg.smoothRadius,
  );
  const p = resample(fine.x, fine.y, diag / cfg.resampleDivisions);
  const m = p.x.length;
  const total = at(p.cum, m - 1);
  // Closed: a point in the last part of the path comes back near the start.
  let closeAt = -1;
  let closeDist = Infinity;
  for (let i = m - 1; i > 0 && at(p.cum, i) >= (1 - cfg.closeSearch) * total; i--) {
    const d = dist(p, 0, i);
    if (d < closeDist) {
      closeDist = d;
      closeAt = i;
    }
  }
  if (closeAt > 0 && closeDist <= cfg.closeGap * diag && total > cfg.closeMinLength * diag) {
    const cx = p.x.slice(0, closeAt + 1);
    const cy = p.y.slice(0, closeAt + 1);
    cx.push(at(p.x, 0));
    cy.push(at(p.y, 0));
    // Resampled again so the closing seam is spaced like the rest (no doubled points).
    const cycle = resample(cx, cy, diag / cfg.resampleDivisions);
    return valid(allow(recognizeClosed(cycle, diag, cfg), options?.kinds));
  }
  return valid(allow(recognizeOpen(p, diag, cfg), options?.kinds));
}

/** `f` when it is a valid shape (`isValidShape`: finite f32 parameters, sizes ≥ 0, in range), else `null`. */
function valid(f: ShapeFit | null): ShapeFit | null {
  return f !== null && isValidShape(f) ? f : null;
}

function wrapPi(a: number): number {
  const r = (((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return r - Math.PI;
}

/**
 * The nearest target within `tolerance` (radians, inclusive, compared modulo 2π), else
 * `angle` unchanged. A snapped result is the target itself.
 */
export function snapAngle(angle: number, targets: readonly number[], tolerance: number): number {
  let best = angle;
  let bestDiff = Infinity;
  for (const target of targets) {
    const d = Math.abs(wrapPi(angle - target));
    if (d <= tolerance && d < bestDiff) {
      bestDiff = d;
      best = target;
    }
  }
  return best;
}

/**
 * The highlighter hold (ADR-0006): a line from the first sample towards the last, its angle
 * snapped to the nearest lock angle within `tolerance` (lines are undirected, so targets
 * count modulo π). The end is the last sample projected on the snapped direction. `null` for
 * no samples, a zero-length line, or an endpoint with |x| or |y| above `MAX_ABS_POSITION`.
 * A non-null result always passes `isValidShape`.
 */
export function straightLine(
  samples: PointColumns,
  lockAngles: readonly number[],
  tolerance: number,
): ShapeFit | null {
  const n = Math.min(samples.x.length, samples.y.length);
  if (n < 2) {
    return null;
  }
  const x0 = samples.x[0] ?? NaN;
  const y0 = samples.y[0] ?? NaN;
  const x1 = samples.x[n - 1] ?? NaN;
  const y1 = samples.y[n - 1] ?? NaN;
  if (
    Math.abs(x0) > MAX_ABS_POSITION ||
    Math.abs(y0) > MAX_ABS_POSITION ||
    Math.abs(x1) > MAX_ABS_POSITION ||
    Math.abs(y1) > MAX_ABS_POSITION
  ) {
    return null;
  }
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (!(len > 0) || !Number.isFinite(len)) {
    return null;
  }
  const angle = Math.atan2(y1 - y0, x1 - x0);
  const targets = lockAngles.flatMap((a) => [a, a + Math.PI]);
  const snapped = snapAngle(angle, targets, tolerance);
  const c = Math.cos(snapped);
  const s = Math.sin(snapped);
  const reach = (x1 - x0) * c + (y1 - y0) * s;
  return valid(fit(SHAPE_KIND.line, [x0, y0, x0 + reach * c, y0 + reach * s]));
}

/**
 * The outline a fit draws, as vertices (closed kinds repeat the first vertex at the end).
 * Ellipses are polygons with edges of at most `spacing` pt and at least 8 edges, capped at
 * `MAX_SAMPLES - 2` edges (so at most `MAX_SAMPLES - 1` vertices; edges grow past `spacing`
 * only for an ellipse that would need more). A `spacing` that is not finite and above 0
 * becomes `SHAPE_CONFIG.sampleSpacing`. Returns `[]` for a fit that fails `isValidShape`.
 */
export function shapeVertices(f: ShapeFit, spacing: number = SHAPE_CONFIG.sampleSpacing): Vertex[] {
  if (!isValidShape(f)) {
    return [];
  }
  const step = Number.isFinite(spacing) && spacing > 0 ? spacing : SHAPE_CONFIG.sampleSpacing;
  const p = f.params;
  const pairs = (closed: boolean): Vertex[] => {
    const vs: Vertex[] = [];
    for (let i = 0; i + 1 < p.length; i += 2) {
      vs.push({ x: at(p, i), y: at(p, i + 1) });
    }
    const first = vs[0];
    if (closed && first !== undefined) {
      vs.push(first);
    }
    return vs;
  };
  switch (f.kind) {
    case SHAPE_KIND.line:
    case SHAPE_KIND.polyline:
      return pairs(false);
    case SHAPE_KIND.triangle:
    case SHAPE_KIND.polygon:
      return pairs(true);
    case SHAPE_KIND.rectangle: {
      const [cx = 0, cy = 0, w = 0, h = 0, th = 0] = p;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const corner = (u: number, v: number): Vertex => ({
        x: cx + u * c - v * s,
        y: cy + u * s + v * c,
      });
      const a = corner(-w / 2, -h / 2);
      return [a, corner(w / 2, -h / 2), corner(w / 2, h / 2), corner(-w / 2, h / 2), a];
    }
    case SHAPE_KIND.ellipse: {
      const [cx = 0, cy = 0, rx = 0, ry = 0, th = 0] = p;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const steps = Math.min(
        MAX_SAMPLES - 2,
        Math.max(8, Math.ceil((2 * Math.PI * Math.max(rx, ry)) / step)),
      );
      const vs: Vertex[] = [];
      for (let i = 0; i <= steps; i++) {
        const phi = i === steps ? 0 : (2 * Math.PI * i) / steps;
        const u = rx * Math.cos(phi);
        const v = ry * Math.sin(phi);
        vs.push({ x: cx + u * c - v * s, y: cy + u * s + v * c });
      }
      return vs;
    }
  }
}

/**
 * Regenerates a stroke from a fit (B1a §5): exact corners, spacing ≤ 2 pt (wider only when
 * the shape would exceed `MAX_SAMPLES`), `t` spread by arc length over the raw duration, the
 * raw median effective pressure as a constant measured plane, no angle planes, `stabiliser`
 * 0, and the raw tool, style, `createdAt`, audio and `algorithmVersion`; `shape` is the fit.
 * Every sample position goes through `clampPosition` (a no-op for an in-range fit; it absorbs
 * trigonometric rounding at ±`MAX_ABS_POSITION`), so the result always encodes. Returns
 * `null` for a fit that fails `isValidShape`, whose perimeter is not finite, or whose raw
 * duration (last `t` minus first) is not finite; the caller then keeps the raw (or previous)
 * stroke.
 */
export function shapeSamples(f: ShapeFit, raw: StrokeData): StrokeData | null {
  if (!isValidShape(f)) {
    return null;
  }
  // An ellipse's vertices are already its samples: keep their count under MAX_SAMPLES.
  const round =
    f.kind === SHAPE_KIND.ellipse
      ? (2 * Math.PI * Math.max(f.params[2] ?? 0, f.params[3] ?? 0)) / (MAX_SAMPLES - 2)
      : 0;
  const vs = shapeVertices(f, Math.max(SHAPE_CONFIG.sampleSpacing, round));
  let perimeter = 0;
  for (let i = 1; i < vs.length; i++) {
    const a = vs[i - 1];
    const b = vs[i];
    if (a !== undefined && b !== undefined) {
      perimeter += Math.hypot(b.x - a.x, b.y - a.y);
    }
  }
  if (!Number.isFinite(perimeter)) {
    // Unreachable for a fit within ±MAX_ABS_POSITION; kept so no step count is ever NaN.
    return null;
  }
  const spacing = Math.max(
    SHAPE_CONFIG.sampleSpacing,
    perimeter / Math.max(1, MAX_SAMPLES - vs.length - 1),
  );
  const xs: number[] = [];
  const ys: number[] = [];
  const first = vs[0];
  if (first !== undefined) {
    xs.push(clampPosition(first.x));
    ys.push(clampPosition(first.y));
  }
  for (let i = 1; i < vs.length; i++) {
    const a = vs[i - 1];
    const b = vs[i];
    if (a === undefined || b === undefined) {
      continue;
    }
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(len / spacing));
    for (let k = 1; k <= steps; k++) {
      const u = k / steps;
      xs.push(clampPosition(k === steps ? b.x : a.x + u * (b.x - a.x)));
      ys.push(clampPosition(k === steps ? b.y : a.y + u * (b.y - a.y)));
    }
  }
  const n = xs.length;
  const rt = raw.samples.t;
  const duration = Math.max(0, (rt[rt.length - 1] ?? 0) - (rt[0] ?? 0));
  if (!Number.isFinite(duration)) {
    // A synthetic raw stroke whose time span overflows (B1a review R2-2); real strokes start
    // at t = 0 and stay far below this.
    return null;
  }
  const t = new Float64Array(n);
  let acc = 0;
  for (let i = 1; i < n; i++) {
    acc += Math.hypot(at(xs, i) - at(xs, i - 1), at(ys, i) - at(ys, i - 1));
    t[i] = perimeter > 0 ? Math.min(duration, (acc / perimeter) * duration) : 0;
  }
  const ep = median(Array.from(strokeSpine(raw).pressure));
  return {
    tool: raw.tool,
    style: { ...raw.style, stabiliser: 0 },
    algorithmVersion: raw.algorithmVersion,
    createdAt: raw.createdAt,
    ...(raw.audio === undefined ? {} : { audio: raw.audio }),
    shape: f,
    pressureMode: 'measured',
    samples: {
      x: Float64Array.from(xs),
      y: Float64Array.from(ys),
      t,
      pressure: new Float64Array(n).fill(ep),
    },
  };
}
