/**
 * Smooth stroked centrelines (B7f, coordinator decision B, 2026-12-09): the centre of a constant-width pen's stroke
 * fitted with cubic Béziers, so its curves and loops export round instead of faceted. `engineCentre` gives the centre
 * the engine draws (smooth between the kept points, with corners where it caps a turn), and `fitCentreline` writes a
 * polyline (the spine) as a path within `eps` of it:
 *
 * - Corners: a spine point where the chords to the points about `CORNER_REACH_PT` behind and ahead turn by more than
 *   60° is a corner (the sharpest point of each run of such points). Segments meet there without a shared tangent
 *   (C0) and the round join draws the corner, so a sharp V or a cusp stays sharp.
 * - Between corners the path is tangent-continuous: where two segments meet they share one tangent direction (G1, the
 *   geometric form of C1; the 0.1 pt rounding of the control points can tilt it by a few degrees). Each piece is
 *   fitted by least squares with fixed end tangents and Newton reparameterisation (P. J. Schneider, "An Algorithm for
 *   Automatically Fitting Digitized Curves", Graphics Gems, 1990) within `FIT_TOLERANCE_PT` (or the caller's
 *   `tolerance`); a piece that misses is split at its worst point, both halves taking the spine's direction there.
 *   The tangent at a corner or an end is the slope of the parabola through the spine's points about 0.5 pt and 1 pt
 *   along, so it is right to second order.
 * - Lines: a run between corners or ends that stays within the fit tolerance of its chord is one line, and a fitted
 *   cubic whose control points lie within `LINE_SLACK_PT` of its chord is written as one, so a straight stroke (a
 *   straight-mode highlighter swipe) stays straight segments.
 * - Every segment is checked as written, its end points rounded to their written coordinates, its control points to
 *   0.1 pt and the curve flattened within `FIT_FLATNESS_PT`: the flattened curve must lie within `eps` of the spine and
 *   the spine within `eps` of it, everywhere (both polylines, not only their points: exactly, from the interval of
 *   each segment that lies within `eps` of each segment of the other). A segment that misses is split again; a piece
 *   between two neighbouring spine points that still misses is written as their chord, which is the spine itself.
 * - Flat caps: the first and the last spine segment are written as lines with their points to 0.01 pt, and the curve
 *   between them leaves and joins them along their directions.
 * - Closed contours (B7g, `closed`: an outline's contour): the spine's last point joins its first and the path returns
 *   to where it starts. Corners are found around the contour and the path starts at the first of them; a contour
 *   without corners starts at its first point, where the first and the last segment share the spine's direction across
 *   it (G1), so a filled contour has no seam. A feature less than `CORNER_REACH_PT` across, such as the round cap of a
 *   thin stroke (radius 0.75 pt or less), lies below the scale at which corners and tangents are measured, and cubics
 *   there would cost bytes and draw nothing a line does not: a piece whose ends lie closer than that is written as a
 *   line when its points lie within the fit tolerance of its chord and the line passes the check (meeting its
 *   neighbours as a corner does, C0), and a line that follows a line becomes one line when that passes the check.
 * - Straight runs (closed contours): three or more spine points whose inner points lie within `RUN_SLACK_PT` of the
 *   chord between the outer two, at least `RUN_MIN_PT` apart, are one line, and the curves on either side leave and
 *   join it along its direction (G1); no other line merges with it. Without this the straight side of a thin stroke's
 *   outline took a cubic from inside the round cap, where the direction measured across the split is tens of degrees
 *   off, and that cubic bowed the side outward by up to the fit tolerance: a 0.8 pt dash read as a lens at 400 %.
 * - Deterministic: only +, −, ×, ÷, √ (all correctly rounded in IEEE 754), rounding and comparisons decide anything,
 *   so the same spine gives the same bytes in every JavaScript engine.
 *
 * Worker code.
 */
import { num } from './content';

/**
 * Tolerance (pt) of the least-squares fit at the spine's points: with the rounding to 0.1 pt (at most 0.071 pt) and
 * the flattening (`FIT_FLATNESS_PT`) a fitted segment usually passes the check against `eps` = 0.3 pt at once.
 */
export const FIT_TOLERANCE_PT = 0.2;

/** Flattening tolerance (pt) of the written curves: the check and the parity region use the flattened path. */
export const FIT_FLATNESS_PT = 0.02;

/** A corner turns by more than 60° (the cosine of the turn below 0.5). */
const CORNER_COS = 0.5;
/** Corners compare the chords to the points this far (pt) behind and ahead; shorter than half of it: no corner. */
const CORNER_REACH_PT = 1;
/** The tangent at a piece's end points to the first spine point this far (pt) along. */
const TANGENT_REACH_PT = 1;
/** The tangent at a split runs along the chord between the points about this far (pt) behind and ahead. */
const SPLIT_REACH_PT = 0.5;
/** A cubic whose control points lie within this (pt) of its chord, and not beyond its ends, is written as a line. */
const LINE_SLACK_PT = 0.05;
/**
 * Closed contours: the inner points of a straight run lie within this (pt) of its chord, a tenth of the fit tolerance.
 * A chord of `RUN_MIN_PT` strays this far from a circle of radius 56 pt, so tighter curves never make a run.
 */
const RUN_SLACK_PT = 0.02;
/** Closed contours: a straight run's chord is at least this long (pt), three times the corner reach. */
const RUN_MIN_PT = 3;
/** At most this many spine points are walked to find a chord's far end. */
const MAX_WALK = 64;
/** Newton reparameterisations per fit. */
const MAX_NEWTON = 4;
/** At most this many flattening steps per segment. */
const MAX_FLATTEN_STEPS = 128;
/** Segments `covered` tries on either side of its hint before it looks at runs and then at every segment. */
const NEAR_SEGMENTS = 4;
/** Spans (parameters along a segment) that leave a gap of at most this between them still cover it. */
const SPAN_SLACK = 1e-12;

/** What `fitCentreline` keeps to. */
export interface FitOptions {
  /** The bound (pt) between the written path (flattened) and the spine, both ways. */
  readonly eps: number;
  /** Flat caps: the first and the last spine segment stay whole, written as lines to 0.01 pt. Not with `closed`. */
  readonly flat?: boolean;
  /** The spine is a closed contour (its last point may repeat its first): the path returns to its start (B7g). */
  readonly closed?: boolean;
  /** The least-squares fit's tolerance (pt), kept at most `eps`: `FIT_TOLERANCE_PT` when absent. */
  readonly tolerance?: number;
}

/** A spine written as a path. */
export interface FittedPath {
  /** Path operators: `m`, then `l` and `c`, without a paint operator. */
  readonly parts: string[];
  /** The written path flattened within `FIT_FLATNESS_PT` (x, y pairs): what the PDF strokes. */
  readonly points: Float64Array;
}

/** A written segment from spine point `first` (the previous segment's end) to spine point `last`. */
interface Segment {
  readonly first: number;
  readonly last: number;
  /** The control points (x1, y1, x2, y2) before rounding, or null for a line. */
  readonly controls: Float64Array | null;
  /** The written segment flattened, without its first point: x, y pairs `from..to` of the fitter's `written`. */
  readonly from: number;
  readonly to: number;
  /** A straight run's line (closed contours, see the header): no line merges with it. */
  readonly run: boolean;
}

/** A piece of a stretch to fit: spine points first..last, tangent (t1x, t1y) at first (forward), (t2x, t2y) at last (backward). */
type Piece = readonly [number, number, number, number, number, number];

/** The squared distance from (px, py) to the segment (ax, ay)–(bx, by). */
function dist2ToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  let ex = px - ax;
  let ey = py - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 > 0) {
    const t = (ex * dx + ey * dy) / len2;
    const c = t < 0 ? 0 : t > 1 ? 1 : t;
    ex -= c * dx;
    ey -= c * dy;
  }
  return ex * ex + ey * ey;
}

/** The interval `withinSpan` found: its first and last parameter (scratch). */
const SPAN = new Float64Array(2);

/**
 * Whether some parameters `t` in [0, 1] put (ax, ay) + t·(dx, dy) within `eps` of the segment (sx, sy)–(ex, ey); they
 * form one interval, left in `SPAN`, because what lies within `eps` of a segment is convex: the hull of the parameters
 * within `eps` of either end and of those in the band along the segment.
 */
function withinSpan(
  ax: number,
  ay: number,
  dx: number,
  dy: number,
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  eps: number,
): boolean {
  let t0 = Infinity;
  let t1 = -Infinity;
  const dd = dx * dx + dy * dy;
  for (let end = 0; end < 2; end++) {
    // Within eps of the end: |w + t·d|² ≤ eps².
    const wx = ax - (end === 0 ? sx : ex);
    const wy = ay - (end === 0 ? sy : ey);
    const b = wx * dx + wy * dy;
    const c = wx * wx + wy * wy - eps * eps;
    if (dd === 0) {
      if (c <= 0) {
        t0 = 0;
        t1 = 1;
      }
      continue;
    }
    const disc = b * b - dd * c;
    if (disc < 0) continue;
    const root = Math.sqrt(disc);
    t0 = Math.min(t0, (-b - root) / dd);
    t1 = Math.max(t1, (-b + root) / dd);
  }
  const fx = ex - sx;
  const fy = ey - sy;
  const ff = fx * fx + fy * fy;
  if (ff > 0) {
    // In the band: 0 ≤ (p − s)·f ≤ |f|² and |f × (p − s)| ≤ eps·|f|.
    const wx = ax - sx;
    const wy = ay - sy;
    const reach = eps * Math.sqrt(ff);
    // The parameters for which p + t·q lies in [min, max], along the segment (0 to |f|²) and across it (±reach).
    const p0 = wx * fx + wy * fy;
    const q0 = dx * fx + dy * fy;
    const p1 = fx * wy - fy * wx;
    const q1 = fx * dy - fy * dx;
    let alongLo = -Infinity;
    let alongHi = Infinity;
    let acrossLo = -Infinity;
    let acrossHi = Infinity;
    let any = true;
    if (q0 === 0) {
      any = p0 >= 0 && p0 <= ff;
    } else {
      const a = (0 - p0) / q0;
      const b = (ff - p0) / q0;
      alongLo = q0 > 0 ? a : b;
      alongHi = q0 > 0 ? b : a;
    }
    if (q1 === 0) {
      any &&= p1 >= -reach && p1 <= reach;
    } else {
      const a = (-reach - p1) / q1;
      const b = (reach - p1) / q1;
      acrossLo = q1 > 0 ? a : b;
      acrossHi = q1 > 0 ? b : a;
    }
    if (any) {
      const lo = Math.max(alongLo, acrossLo);
      const hi = Math.min(alongHi, acrossHi);
      if (lo <= hi) {
        t0 = Math.min(t0, lo);
        t1 = Math.max(t1, hi);
      }
    }
  }
  t0 = Math.max(t0, 0);
  t1 = Math.min(t1, 1);
  if (!(t0 <= t1)) return false;
  SPAN[0] = t0;
  SPAN[1] = t1;
  return true;
}

/** Where (x, y) lies against the box: 0 inside, else bits for left (1), right (2), below (4) and above (8). */
function boxSide(
  x: number,
  y: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): number {
  return (x < minX ? 1 : x > maxX ? 2 : 0) | (y < minY ? 4 : y > maxY ? 8 : 0);
}

/**
 * Whether the point (cx, cy), relative to a chord's start, lies within `LINE_SLACK_PT` of the chord (dx, dy) of length
 * `len` > 0, and not beyond its ends by more than that.
 */
function hugsChord(cx: number, cy: number, dx: number, dy: number, len: number): boolean {
  const across = cx * dy - cy * dx;
  const along = cx * dx + cy * dy;
  const slack = LINE_SLACK_PT * len;
  return across * across <= slack * slack && along >= -slack && along <= len * len + slack;
}

/** `a` copied into an array twice as long. */
function grown(a: Float64Array): Float64Array {
  const b = new Float64Array(2 * a.length);
  b.set(a);
  return b;
}

/** `v` rounded as written with `scale` = 10 (0.1 pt) or 100 (0.01 pt): the value `num` writes. */
function rounded(v: number, scale: number): number {
  return Math.round(v * scale) / scale;
}

/**
 * Scratch arrays every fit reuses, grown when one needs more: a fit runs to its end before the next one starts and
 * copies out what it returns, so they never hold two fits' data. An export fits thousands of contours, and fresh
 * arrays for each were a measurable part of its time.
 */
const scratch: Record<
  'written' | 'spanStarts' | 'spanEnds' | 'u' | 'xs' | 'ys' | 'ux' | 'uy' | 'cos',
  Float64Array
> = {
  written: new Float64Array(4096),
  spanStarts: new Float64Array(64),
  spanEnds: new Float64Array(64),
  u: new Float64Array(1024),
  xs: new Float64Array(1024),
  ys: new Float64Array(1024),
  ux: new Float64Array(1024),
  uy: new Float64Array(1024),
  cos: new Float64Array(1024),
};

/** A scratch array of at least `length` values: `current`, or a new one (zeros) when it is too short. */
function atLeast(current: Float64Array, length: number): Float64Array {
  return current.length >= length
    ? current
    : new Float64Array(Math.max(length, 2 * current.length));
}

class CentrelineFitter {
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  private readonly n: number;
  private readonly eps: number;
  private readonly eps2: number;
  private readonly tol: number;
  private readonly flat: boolean;
  private readonly closed: boolean;
  /** The parameters of the piece being fitted, from index 0 (scratch). */
  private readonly u: Float64Array;
  /** The fitted cubic, x0 y0 x1 y1 x2 y2 x3 y3 (scratch). */
  private readonly bez = new Float64Array(8);
  /** The written segment being checked, flattened (scratch). */
  private readonly fx = new Float64Array(MAX_FLATTEN_STEPS + 1);
  private readonly fy = new Float64Array(MAX_FLATTEN_STEPS + 1);
  private fn = 0;
  /** The last segment found to cover a point (`covered`). */
  private hint = 0;
  /** The spans `spansCover` gathers, in order (scratch). */
  private spanStarts: Float64Array = scratch.spanStarts;
  private spanEnds: Float64Array = scratch.spanEnds;
  private errMax = 0;
  private errAt = 0;
  readonly segments: Segment[] = [];
  /** The segments flattened (`Segment.from`, `Segment.to`): x, y pairs, the first `writtenLength` used. */
  written: Float64Array = scratch.written;
  writtenLength = 0;

  constructor(xs: Float64Array, ys: Float64Array, options: FitOptions) {
    this.xs = xs;
    this.ys = ys;
    this.n = xs.length;
    this.eps = options.eps;
    this.eps2 = options.eps * options.eps;
    this.tol = Math.min(options.tolerance ?? FIT_TOLERANCE_PT, options.eps);
    this.flat = options.flat === true && options.closed !== true;
    this.closed = options.closed === true;
    this.u = scratch.u = atLeast(scratch.u, this.n);
  }

  /** How spine point `i` is written: 100 (0.01 pt) for a flat cap's points, else 10 (0.1 pt). */
  scale(i: number): number {
    return this.flat && (i <= 1 || i >= this.n - 2) ? 100 : 10;
  }

  run(): void {
    const { xs, ys, n } = this;
    if (!this.flat) {
      this.fitBetweenCorners(0, n - 1, null, null);
      return;
    }
    this.appendChord(0, 1);
    if (n < 3) return;
    if (n > 3) {
      // The curve leaves the first segment and joins the last one along their directions.
      const start = this.unit((xs[1] ?? 0) - (xs[0] ?? 0), (ys[1] ?? 0) - (ys[0] ?? 0));
      const end = this.unit(
        (xs[n - 2] ?? 0) - (xs[n - 1] ?? 0),
        (ys[n - 2] ?? 0) - (ys[n - 1] ?? 0),
      );
      this.fitBetweenCorners(1, n - 2, start, end);
    }
    this.appendChord(n - 2, n - 1);
  }

  /**
   * Fits a closed contour unrolled at its first corner, or at its first point when it has none: spine points 0..n − 1,
   * the last one the first again. `corners`: the other corners (`cyclicCorners`), in the unrolled order; `atCorner`:
   * whether the start is a corner. Without one the first and the last segment share the spine's direction across the
   * start, unless the spine doubles back there.
   */
  runClosed(corners: readonly number[], atCorner: boolean): void {
    const last = this.n - 1;
    if (!atCorner) {
      const [cx, cy] = this.seamTangent();
      if (cx !== 0 || cy !== 0) {
        this.fitRuns(0, last, [-cx, -cy], [cx, cy]);
        return;
      }
    }
    this.fitBetweenCorners(0, last, null, null, corners);
  }

  /**
   * A closed contour's direction across its start (spine points 0 and n − 1 coincide), pointing back: as `splitTangent`
   * at a split, along the chord between the points about `SPLIT_REACH_PT` behind and ahead; [0, 0] where the spine
   * doubles back on itself there.
   */
  private seamTangent(): [number, number] {
    const { xs, ys } = this;
    let back = this.n - 2;
    let ahead = 1;
    const reach2 = 4 * SPLIT_REACH_PT * SPLIT_REACH_PT;
    let dx = (xs[back] ?? 0) - (xs[ahead] ?? 0);
    let dy = (ys[back] ?? 0) - (ys[ahead] ?? 0);
    for (let w = 0; dx * dx + dy * dy < reach2 && ahead + 1 < back && w < MAX_WALK; w++) {
      back--;
      ahead++;
      dx = (xs[back] ?? 0) - (xs[ahead] ?? 0);
      dy = (ys[back] ?? 0) - (ys[ahead] ?? 0);
    }
    if (dx * dx + dy * dy <= reach2 * 1e-6) return [0, 0];
    return this.unit(dx, dy);
  }

  private unit(dx: number, dy: number): [number, number] {
    const len = Math.sqrt(dx * dx + dy * dy);
    return len > 0 ? [dx / len, dy / len] : [0, 0];
  }

  /** The cosine of the turn at spine point `i` (within a..b), or 2 when a chord is shorter than half the reach. */
  private turnCos(i: number, a: number, b: number): number {
    const { xs, ys } = this;
    const x = xs[i] ?? 0;
    const y = ys[i] ?? 0;
    const reach2 = CORNER_REACH_PT * CORNER_REACH_PT;
    let ix = 0;
    let iy = 0;
    let i2 = 0;
    for (let j = i - 1, k = 0; j >= a && k < MAX_WALK; j--, k++) {
      ix = x - (xs[j] ?? 0);
      iy = y - (ys[j] ?? 0);
      i2 = ix * ix + iy * iy;
      if (i2 >= reach2) break;
    }
    if (i2 < reach2 / 4) return 2;
    let ox = 0;
    let oy = 0;
    let o2 = 0;
    for (let j = i + 1, k = 0; j <= b && k < MAX_WALK; j++, k++) {
      ox = (xs[j] ?? 0) - x;
      oy = (ys[j] ?? 0) - y;
      o2 = ox * ox + oy * oy;
      if (o2 >= reach2) break;
    }
    if (o2 < reach2 / 4) return 2;
    return (ix * ox + iy * oy) / Math.sqrt(i2 * o2);
  }

  /** The corners strictly between a and b: the sharpest point (the first of equals) of each run of sharp turns. */
  corners(a: number, b: number): number[] {
    const out: number[] = [];
    let best = -1;
    let bestCos = 2;
    for (let i = a + 1; i < b; i++) {
      const c = this.turnCos(i, a, b);
      if (c < CORNER_COS) {
        if (c < bestCos) {
          bestCos = c;
          best = i;
        }
      } else if (best >= 0) {
        out.push(best);
        best = -1;
        bestCos = 2;
      }
    }
    if (best >= 0) out.push(best);
    return out;
  }

  /**
   * Fits spine points a..b, broken at their corners (`inner`, strictly between them; found along the spine when
   * absent). `start` and `end`: the tangents a and b must keep (forward at a, backward at b), or null for the spine's
   * own.
   */
  private fitBetweenCorners(
    a: number,
    b: number,
    start: readonly [number, number] | null,
    end: readonly [number, number] | null,
    inner: readonly number[] = this.corners(a, b),
  ): void {
    const breaks = [a, ...inner, b];
    for (let k = 0; k + 1 < breaks.length; k++) {
      const s = breaks[k] ?? a;
      const e = breaks[k + 1] ?? b;
      const t1 = k === 0 && start !== null ? start : this.tangent(s, 1, e);
      const t2 = k + 2 === breaks.length && end !== null ? end : this.tangent(e, -1, s);
      if (this.closed) this.fitRuns(s, e, t1, t2);
      else this.fitStretch(s, e, t1, t2);
    }
  }

  /**
   * The unit tangent at spine point `i`, looking along the spine by `step` (±1) no further than `limit`: the slope at i
   * of the parabola through i and the first points at least half of `TANGENT_REACH_PT` and `TANGENT_REACH_PT` away
   * (their distances as its parameter), which a smooth curve's chords only approach to first order; the direction to
   * the farthest point walked when there are not two such points or the parabola turns away from the chord.
   */
  private tangent(i: number, step: 1 | -1, limit: number): [number, number] {
    const { xs, ys } = this;
    const x0 = xs[i] ?? 0;
    const y0 = ys[i] ?? 0;
    const reach2 = TANGENT_REACH_PT * TANGENT_REACH_PT;
    let near = -1;
    let far = -1;
    let bx = 0;
    let by = 0;
    let b2 = 0;
    for (
      let j = i + step, k = 0;
      (step > 0 ? j <= limit : j >= limit) && k < MAX_WALK;
      j += step, k++
    ) {
      const dx = (xs[j] ?? 0) - x0;
      const dy = (ys[j] ?? 0) - y0;
      const d2 = dx * dx + dy * dy;
      if (d2 > b2) {
        bx = dx;
        by = dy;
        b2 = d2;
      }
      if (near < 0 && 4 * d2 >= reach2) near = j;
      if (d2 >= reach2) {
        far = j;
        break;
      }
    }
    if (near >= 0 && far >= 0 && near !== far) {
      const ax = (xs[near] ?? 0) - x0;
      const ay = (ys[near] ?? 0) - y0;
      const sa = Math.sqrt(ax * ax + ay * ay);
      const sb = Math.sqrt(b2);
      // P(s) = P(i) + D·s + E·s² through both points: D = A·sb / (sa·(sb − sa)) − B·sa / (sb·(sb − sa)).
      if (4 * (sb - sa) >= TANGENT_REACH_PT) {
        const ka = sb / (sa * (sb - sa));
        const kb = sa / (sb * (sb - sa));
        const dx = ax * ka - bx * kb;
        const dy = ay * ka - by * kb;
        if (dx * bx + dy * by > 0) return this.unit(dx, dy);
      }
    }
    return this.unit(bx, by);
  }

  /** The spine's direction at point `k` (within a..b), pointing back; [0, 0] where it doubles back on itself. */
  private splitTangent(k: number, a: number, b: number): [number, number] {
    const { xs, ys } = this;
    let back = k - 1;
    let ahead = k + 1;
    const reach2 = 4 * SPLIT_REACH_PT * SPLIT_REACH_PT;
    let dx = (xs[back] ?? 0) - (xs[ahead] ?? 0);
    let dy = (ys[back] ?? 0) - (ys[ahead] ?? 0);
    for (let w = 0; dx * dx + dy * dy < reach2 && (back > a || ahead < b) && w < MAX_WALK; w++) {
      if (back > a) back--;
      if (ahead < b) ahead++;
      dx = (xs[back] ?? 0) - (xs[ahead] ?? 0);
      dy = (ys[back] ?? 0) - (ys[ahead] ?? 0);
    }
    // Shorter than a thousandth of the reach: the spine turns back here, so there is no direction to share.
    if (dx * dx + dy * dy <= reach2 * 1e-6) return [0, 0];
    return this.unit(dx, dy);
  }

  /** Whether spine points a and b lie closer than `CORNER_REACH_PT`. */
  private tiny(a: number, b: number): boolean {
    const dx = (this.xs[b] ?? 0) - (this.xs[a] ?? 0);
    const dy = (this.ys[b] ?? 0) - (this.ys[a] ?? 0);
    return dx * dx + dy * dy < CORNER_REACH_PT * CORNER_REACH_PT;
  }

  /**
   * Closed contours (see the header): when the last segment is a line that ends at spine point `first` and is not a
   * straight run's, replaces it with the line from its start to `last` and returns true if that line passes the check;
   * else returns false and changes nothing.
   */
  private mergeLine(first: number, last: number): boolean {
    if (!this.closed) return false;
    const prev = this.segments[this.segments.length - 1];
    if (prev?.controls !== null || prev.last !== first || prev.run) return false;
    if (this.check(prev.first, last, false) >= 0) return false;
    const { fx, fy, fn } = this;
    this.segments.pop();
    const from = prev.from;
    this.writtenLength = from;
    const written = this.reserve(2 * (fn - 1));
    for (let k = 1; k < fn; k++) {
      written[from + 2 * k - 2] = fx[k] ?? 0;
      written[from + 2 * k - 1] = fy[k] ?? 0;
    }
    this.writtenLength = from + 2 * (fn - 1);
    this.segments.push({
      first: prev.first,
      last,
      controls: null,
      from,
      to: this.writtenLength,
      run: false,
    });
    return true;
  }

  /** Whether every spine point strictly between a and b lies within `slack` (the fit tolerance) of the chord a–b. */
  private straight(a: number, b: number, slack = this.tol): boolean {
    const { xs, ys } = this;
    const tol2 = slack * slack;
    const ax = xs[a] ?? 0;
    const ay = ys[a] ?? 0;
    const bx = xs[b] ?? 0;
    const by = ys[b] ?? 0;
    for (let i = a + 1; i < b; i++) {
      if (dist2ToSegment(xs[i] ?? 0, ys[i] ?? 0, ax, ay, bx, by) > tol2) return false;
    }
    return true;
  }

  /**
   * Closed contours (see the header): fits spine points a..b (no corner between them; tangents as `fitStretch`) with
   * each straight run among them one line, which the curves on either side leave and join along its direction.
   */
  private fitRuns(
    a: number,
    b: number,
    t1: readonly [number, number],
    t2: readonly [number, number],
  ): void {
    const { xs, ys } = this;
    let s = a;
    let ts = t1;
    for (let p = a; p + 2 <= b;) {
      const q = this.runEnd(p, b);
      if (q < 0) {
        p++;
        continue;
      }
      const d = this.unit((xs[q] ?? 0) - (xs[p] ?? 0), (ys[q] ?? 0) - (ys[p] ?? 0));
      const back: [number, number] = [-d[0], -d[1]];
      if (p > s) this.fitStretch(s, p, ts, back);
      this.setLine(p, q);
      // The line keeps to the run within its slack and the rounding, so it passes; if it ever did not, the run would be
      // fitted as any stretch is, along its direction at both ends.
      if (this.tryAppend(p, q, false, true) >= 0) this.fitStretch(p, q, d, back);
      s = q;
      ts = d;
      p = q;
    }
    if (s < b) this.fitStretch(s, b, ts, t2);
  }

  /**
   * The far end of a straight run from spine point p (at most b, which is at least p + 2), or -1 when there is none at
   * least `RUN_MIN_PT` long. It doubles the run while it stays straight, then halves the step back to its last
   * straight end, so a long side costs O(n log n) and not O(n²); the run found is straight, whatever lies past it.
   */
  private runEnd(p: number, b: number): number {
    if (!this.straight(p, p + 2, RUN_SLACK_PT)) return -1;
    let lo = p + 2;
    let hi = -1;
    for (let span = 4; hi < 0 && lo < b; span *= 2) {
      const k = Math.min(p + span, b);
      if (this.straight(p, k, RUN_SLACK_PT)) lo = k;
      else hi = k;
    }
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.straight(p, mid, RUN_SLACK_PT)) lo = mid;
      else hi = mid;
    }
    const dx = (this.xs[lo] ?? 0) - (this.xs[p] ?? 0);
    const dy = (this.ys[lo] ?? 0) - (this.ys[p] ?? 0);
    return dx * dx + dy * dy >= RUN_MIN_PT * RUN_MIN_PT ? lo : -1;
  }

  /** Fits spine points a..b (no corner between them) with tangent t1 at a (forward) and t2 at b (backward). */
  private fitStretch(
    a: number,
    b: number,
    t1: readonly [number, number],
    t2: readonly [number, number],
  ): void {
    if (b - a === 1) {
      this.appendChord(a, b);
      return;
    }
    if (this.straight(a, b)) {
      this.setLine(a, b);
      if (this.tryAppend(a, b, false) < 0) return;
    }
    const stack: Piece[] = [[a, b, t1[0], t1[1], t2[0], t2[1]]];
    for (let piece = stack.pop(); piece !== undefined; piece = stack.pop()) {
      const [first, last, ax, ay, bx, by] = piece;
      const at = this.fitPiece(first, last, ax, ay, bx, by);
      if (at < 0) continue;
      const [cx, cy] = this.splitTangent(at, a, b);
      if (cx === 0 && cy === 0) {
        // The spine doubles back at the split: each side takes its own direction there.
        const [lx, ly] = this.tangent(at, -1, first);
        const [rx, ry] = this.tangent(at, 1, last);
        stack.push([at, last, rx, ry, bx, by], [first, at, ax, ay, lx, ly]);
      } else {
        stack.push([at, last, -cx, -cy, bx, by], [first, at, ax, ay, cx, cy]);
      }
    }
  }

  private setLine(first: number, last: number): void {
    const { xs, ys, bez } = this;
    bez[0] = xs[first] ?? 0;
    bez[1] = ys[first] ?? 0;
    bez[6] = xs[last] ?? 0;
    bez[7] = ys[last] ?? 0;
  }

  /**
   * Fits one piece and appends it when it passes, returning -1; else returns the spine point strictly between first
   * and last to split it at.
   */
  private fitPiece(
    first: number,
    last: number,
    t1x: number,
    t1y: number,
    t2x: number,
    t2y: number,
  ): number {
    const { bez, xs, ys } = this;
    if (this.closed && this.tiny(first, last)) {
      // A piece under the corner reach (see the header): its chord, or a line when one passes.
      if (last - first === 1) {
        this.appendChord(first, last);
        return -1;
      }
      if (this.straight(first, last)) {
        this.setLine(first, last);
        if (this.tryAppend(first, last, false) < 0) return -1;
      }
    }
    if (last - first === 1) {
      // Two points: control points a third of the chord along the tangents (Schneider's heuristic).
      const x0 = xs[first] ?? 0;
      const y0 = ys[first] ?? 0;
      const x3 = xs[last] ?? 0;
      const y3 = ys[last] ?? 0;
      const d = Math.sqrt((x3 - x0) * (x3 - x0) + (y3 - y0) * (y3 - y0)) / 3;
      bez[0] = x0;
      bez[1] = y0;
      bez[2] = x0 + t1x * d;
      bez[3] = y0 + t1y * d;
      bez[4] = x3 + t2x * d;
      bez[5] = y3 + t2y * d;
      bez[6] = x3;
      bez[7] = y3;
      if (this.tryAppend(first, last, true) < 0) return -1;
      this.appendChord(first, last);
      return -1;
    }
    this.parameterize(first, last);
    let previous = Infinity;
    let inOrder = true;
    for (let i = 0; i <= MAX_NEWTON; i++) {
      this.generate(first, last, t1x, t1y, t2x, t2y);
      this.maxError(first, last);
      if (this.errMax <= this.tol && inOrder) return this.tryAppend(first, last, true);
      if (this.errMax >= 4 * this.tol || this.errMax >= previous) break;
      previous = this.errMax;
      inOrder = this.reparameterize(first, last);
    }
    return this.errAt;
  }

  /** Chord-length parameters of spine points first..last into `u`. */
  private parameterize(first: number, last: number): void {
    const { xs, ys, u } = this;
    u[0] = 0;
    let total = 0;
    for (let i = first + 1; i <= last; i++) {
      const dx = (xs[i] ?? 0) - (xs[i - 1] ?? 0);
      const dy = (ys[i] ?? 0) - (ys[i - 1] ?? 0);
      total += Math.sqrt(dx * dx + dy * dy);
      u[i - first] = total;
    }
    if (total > 0) {
      for (let k = 1; k <= last - first; k++) u[k] = (u[k] ?? 0) / total;
    }
  }

  /** The least-squares cubic from first to last along the tangents, for the parameters in `u`, into `bez`. */
  private generate(
    first: number,
    last: number,
    t1x: number,
    t1y: number,
    t2x: number,
    t2y: number,
  ): void {
    const { u, bez, xs, ys } = this;
    const x0 = xs[first] ?? 0;
    const y0 = ys[first] ?? 0;
    const x3 = xs[last] ?? 0;
    const y3 = ys[last] ?? 0;
    let c00 = 0;
    let c01 = 0;
    let c11 = 0;
    let r0 = 0;
    let r1 = 0;
    for (let i = first; i <= last; i++) {
      const t = u[i - first] ?? 0;
      const s = 1 - t;
      const b0 = s * s * s;
      const b1 = 3 * t * s * s;
      const b2 = 3 * t * t * s;
      const b3 = t * t * t;
      const a1x = t1x * b1;
      const a1y = t1y * b1;
      const a2x = t2x * b2;
      const a2y = t2y * b2;
      c00 += a1x * a1x + a1y * a1y;
      c01 += a1x * a2x + a1y * a2y;
      c11 += a2x * a2x + a2y * a2y;
      const ex = (xs[i] ?? 0) - (x0 * (b0 + b1) + x3 * (b2 + b3));
      const ey = (ys[i] ?? 0) - (y0 * (b0 + b1) + y3 * (b2 + b3));
      r0 += a1x * ex + a1y * ey;
      r1 += a2x * ex + a2y * ey;
    }
    let alpha1 = 0;
    let alpha2 = 0;
    const det = c00 * c11 - c01 * c01;
    if (Math.abs(det) > 1e-12) {
      alpha1 = (r0 * c11 - r1 * c01) / det;
      alpha2 = (c00 * r1 - c01 * r0) / det;
    } else if (Math.abs(c00 + c01) > 1e-12) {
      alpha1 = alpha2 = r0 / (c00 + c01);
    } else if (Math.abs(c01 + c11) > 1e-12) {
      alpha1 = alpha2 = r1 / (c01 + c11);
    }
    const dx = x3 - x0;
    const dy = y3 - y0;
    const chord2 = dx * dx + dy * dy;
    const chord = Math.sqrt(chord2);
    // A negative arm, or arms that cross along the chord: a third of the chord each (Wu and Barsky).
    if (
      alpha1 < 1e-12 * chord ||
      alpha2 < 1e-12 * chord ||
      (t1x * dx + t1y * dy) * alpha1 - (t2x * dx + t2y * dy) * alpha2 > chord2
    ) {
      alpha1 = alpha2 = chord / 3;
    }
    bez[0] = x0;
    bez[1] = y0;
    bez[2] = x0 + t1x * alpha1;
    bez[3] = y0 + t1y * alpha1;
    bez[4] = x3 + t2x * alpha2;
    bez[5] = y3 + t2y * alpha2;
    bez[6] = x3;
    bez[7] = y3;
  }

  /** The largest distance from a spine point strictly between first and last to the cubic at its parameter. */
  private maxError(first: number, last: number): void {
    const { u, bez, xs, ys } = this;
    const x0 = bez[0] ?? 0;
    const y0 = bez[1] ?? 0;
    const x1 = bez[2] ?? 0;
    const y1 = bez[3] ?? 0;
    const x2 = bez[4] ?? 0;
    const y2 = bez[5] ?? 0;
    const x3 = bez[6] ?? 0;
    const y3 = bez[7] ?? 0;
    let worst = 0;
    let at = (first + last) >> 1;
    for (let i = first + 1; i < last; i++) {
      const t = u[i - first] ?? 0;
      const s = 1 - t;
      const b0 = s * s * s;
      const b1 = 3 * t * s * s;
      const b2 = 3 * t * t * s;
      const b3 = t * t * t;
      const ex = b0 * x0 + b1 * x1 + b2 * x2 + b3 * x3 - (xs[i] ?? 0);
      const ey = b0 * y0 + b1 * y1 + b2 * y2 + b3 * y3 - (ys[i] ?? 0);
      const d2 = ex * ex + ey * ey;
      if (d2 > worst) {
        worst = d2;
        at = i;
      }
    }
    this.errMax = Math.sqrt(worst);
    this.errAt = at;
  }

  /** One Newton step towards each point's nearest parameter; whether the parameters still increase. */
  private reparameterize(first: number, last: number): boolean {
    const { u, bez, xs, ys } = this;
    const x0 = bez[0] ?? 0;
    const y0 = bez[1] ?? 0;
    const x1 = bez[2] ?? 0;
    const y1 = bez[3] ?? 0;
    const x2 = bez[4] ?? 0;
    const y2 = bez[5] ?? 0;
    const x3 = bez[6] ?? 0;
    const y3 = bez[7] ?? 0;
    for (let i = first; i <= last; i++) {
      const t = u[i - first] ?? 0;
      const s = 1 - t;
      const px = s * s * s * x0 + 3 * s * s * t * x1 + 3 * s * t * t * x2 + t * t * t * x3;
      const py = s * s * s * y0 + 3 * s * s * t * y1 + 3 * s * t * t * y2 + t * t * t * y3;
      const d1x = 3 * (s * s * (x1 - x0) + 2 * s * t * (x2 - x1) + t * t * (x3 - x2));
      const d1y = 3 * (s * s * (y1 - y0) + 2 * s * t * (y2 - y1) + t * t * (y3 - y2));
      const d2x = 6 * (s * (x2 - 2 * x1 + x0) + t * (x3 - 2 * x2 + x1));
      const d2y = 6 * (s * (y2 - 2 * y1 + y0) + t * (y3 - 2 * y2 + y1));
      const ex = px - (xs[i] ?? 0);
      const ey = py - (ys[i] ?? 0);
      const den = d1x * d1x + d1y * d1y + ex * d2x + ey * d2y;
      if (Math.abs(den) > 1e-12) {
        const next = t - (ex * d1x + ey * d1y) / den;
        u[i - first] = next < 0 ? 0 : next > 1 ? 1 : next;
      }
    }
    for (let k = 1; k <= last - first; k++) {
      if ((u[k] ?? 0) <= (u[k - 1] ?? 0)) return false;
    }
    return true;
  }

  /** Whether the cubic in `bez` lies so close to its chord that it is written as a line. */
  private nearlyLine(): boolean {
    const { bez } = this;
    const x0 = bez[0] ?? 0;
    const y0 = bez[1] ?? 0;
    const x1 = bez[2] ?? 0;
    const y1 = bez[3] ?? 0;
    const x2 = bez[4] ?? 0;
    const y2 = bez[5] ?? 0;
    const x3 = bez[6] ?? 0;
    const y3 = bez[7] ?? 0;
    const dx = x3 - x0;
    const dy = y3 - y0;
    const len2 = dx * dx + dy * dy;
    if (!(len2 > 0)) return false;
    const len = Math.sqrt(len2);
    return hugsChord(x1 - x0, y1 - y0, dx, dy, len) && hugsChord(x2 - x0, y2 - y0, dx, dy, len);
  }

  /**
   * Appends the segment in `bez` (a line when `curve` is false or the cubic hugs its chord) if it passes the check,
   * returning -1; else returns the spine point strictly between first and last to split at, or `first` when there is
   * none. `run`: the line of a straight run, which neither merges with the line before it nor takes the next one.
   */
  private tryAppend(first: number, last: number, curve: boolean, run = false): number {
    const isCurve = curve && !this.nearlyLine();
    if (!isCurve && !run && this.mergeLine(first, last)) return -1;
    const at = this.check(first, last, isCurve);
    if (at >= 0) return at;
    const { bez, fx, fy, fn } = this;
    const from = this.writtenLength;
    const written = this.reserve(2 * (fn - 1));
    for (let k = 1; k < fn; k++) {
      written[from + 2 * k - 2] = fx[k] ?? 0;
      written[from + 2 * k - 1] = fy[k] ?? 0;
    }
    this.writtenLength = from + 2 * (fn - 1);
    this.segments.push({
      first,
      last,
      controls: isCurve
        ? Float64Array.of(bez[2] ?? 0, bez[3] ?? 0, bez[4] ?? 0, bez[5] ?? 0)
        : null,
      from,
      to: this.writtenLength,
      run,
    });
    return -1;
  }

  /** `written`, grown to take `count` more values. */
  private reserve(count: number): Float64Array {
    while (this.writtenLength + count > this.written.length) {
      this.written = scratch.written = grown(this.written);
    }
    return this.written;
  }

  /** Appends the line between neighbouring spine points: the spine itself, so it needs no check. */
  private appendChord(first: number, last: number): void {
    if (this.mergeLine(first, last)) return;
    const { xs, ys } = this;
    const s = this.scale(last);
    const from = this.writtenLength;
    const written = this.reserve(2);
    written[from] = rounded(xs[last] ?? 0, s);
    written[from + 1] = rounded(ys[last] ?? 0, s);
    this.writtenLength = from + 2;
    this.segments.push({ first, last, controls: null, from, to: from + 2, run: false });
  }

  /** Flattens the written segment in `bez` (a line unless `curve`) into fx, fy. */
  private flatten(first: number, last: number, curve: boolean): void {
    const { bez, fx, fy, xs, ys } = this;
    const s0 = this.scale(first);
    const s3 = this.scale(last);
    const x0 = rounded(xs[first] ?? 0, s0);
    const y0 = rounded(ys[first] ?? 0, s0);
    const x3 = rounded(xs[last] ?? 0, s3);
    const y3 = rounded(ys[last] ?? 0, s3);
    if (!curve) {
      fx[0] = x0;
      fy[0] = y0;
      fx[1] = x3;
      fy[1] = y3;
      this.fn = 2;
      return;
    }
    const x1 = rounded(bez[2] ?? 0, 10);
    const y1 = rounded(bez[3] ?? 0, 10);
    const x2 = rounded(bez[4] ?? 0, 10);
    const y2 = rounded(bez[5] ?? 0, 10);
    // The chord of a step h of t strays at most 3/4 · h² · max |second difference| from the curve.
    const ax = x0 - 2 * x1 + x2;
    const ay = y0 - 2 * y1 + y2;
    const bx = x1 - 2 * x2 + x3;
    const by = y1 - 2 * y2 + y3;
    const m = Math.sqrt(Math.max(ax * ax + ay * ay, bx * bx + by * by));
    const steps = Math.min(
      MAX_FLATTEN_STEPS,
      Math.max(1, Math.ceil(Math.sqrt((0.75 * m) / FIT_FLATNESS_PT))),
    );
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const s = 1 - t;
      const b0 = s * s * s;
      const b1 = 3 * t * s * s;
      const b2 = 3 * t * t * s;
      const b3 = t * t * t;
      fx[k] = b0 * x0 + b1 * x1 + b2 * x2 + b3 * x3;
      fy[k] = b0 * y0 + b1 * y1 + b2 * y2 + b3 * y3;
    }
    this.fn = steps + 1;
  }

  /**
   * Whether the segment (ax, ay)–(bx, by) lies within eps of the polyline (px, py)[lo..hi]: at once when one segment of
   * the polyline lies within eps of both its ends (the distance to a segment is convex along a segment), else when both
   * ends lie within eps of some segment and the segments cover it together (`spansCover`). The search starts at
   * `hint`, where the piece usually lies: the `NEAR_SEGMENTS` on either side, then (when both ends lie near those) the
   * run of segments around the hint that reach the piece's box, and only when neither settles it every segment. Spans
   * that cover the piece still cover it when more are added, so each early answer is the one the full search gives.
   */
  private covered(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    px: Float64Array,
    py: Float64Array,
    lo: number,
    hi: number,
  ): boolean {
    const { eps2 } = this;
    const h = Math.max(lo, Math.min(this.hint, hi - 1));
    let nearA = false;
    let nearB = false;
    // Whether the ends lie within eps of the segment last tried below h (`lowA`, `lowB`) and above it.
    let lowA = false;
    let lowB = false;
    let highA = false;
    let highB = false;
    let r = 0;
    for (let near = true; h + r < hi || h - r >= lo; r++) {
      if (near && r > NEAR_SEGMENTS) {
        near = false;
        if (nearA && nearB && this.runCovers(ax, ay, bx, by, px, py, lo, hi, h)) return true;
      }
      for (let side = r === 0 ? 1 : 0; side < 2; side++) {
        const k = side === 0 ? h - r : h + r;
        if (k < lo || k >= hi) continue;
        const sx = px[k] ?? 0;
        const sy = py[k] ?? 0;
        const ex = px[k + 1] ?? 0;
        const ey = py[k + 1] ?? 0;
        const inA = dist2ToSegment(ax, ay, sx, sy, ex, ey) <= eps2;
        const inB = dist2ToSegment(bx, by, sx, sy, ex, ey) <= eps2;
        if (inA && inB) {
          this.hint = k;
          return true;
        }
        if (r > 0) {
          // One end near this segment and the other near its neighbour towards h, and their shared point within eps
          // of the piece: the piece's point nearest the shared one splits it into two parts, each within eps of one
          // of the segments at both of its ends, so within eps of it everywhere.
          const otherA = side === 0 ? lowA : highA;
          const otherB = side === 0 ? lowB : highB;
          const v = side === 0 ? k + 1 : k;
          if (
            ((inA && otherB) || (inB && otherA)) &&
            dist2ToSegment(px[v] ?? 0, py[v] ?? 0, ax, ay, bx, by) <= eps2
          ) {
            this.hint = k;
            return true;
          }
        }
        if (side === 0 || r === 0) {
          lowA = inA;
          lowB = inB;
        }
        if (side === 1) {
          highA = inA;
          highB = inB;
        }
        nearA ||= inA;
        nearB ||= inB;
      }
    }
    // An end farther than eps from every segment fails whatever lies between.
    return nearA && nearB && this.spansCover(ax, ay, bx, by, px, py, lo, hi);
  }

  /**
   * Whether the run of segments of the polyline (px, py)[lo..hi] around segment h that reach the box of the segment
   * (ax, ay)–(bx, by), grown by eps, covers it together (`spansCover`); the hint moves to the run's last segment.
   */
  private runCovers(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    px: Float64Array,
    py: Float64Array,
    lo: number,
    hi: number,
    h: number,
  ): boolean {
    const { eps } = this;
    const minX = Math.min(ax, bx) - eps;
    const maxX = Math.max(ax, bx) + eps;
    const minY = Math.min(ay, by) - eps;
    const maxY = Math.max(ay, by) + eps;
    // A segment with both ends on one side of the box cannot reach it.
    const side = (k: number): number => boxSide(px[k] ?? 0, py[k] ?? 0, minX, maxX, minY, maxY);
    let from = h;
    while (from > lo && (side(from - 1) & side(from)) === 0) from--;
    let to = h + 1;
    while (to < hi && (side(to) & side(to + 1)) === 0) to++;
    if (!this.spansCover(ax, ay, bx, by, px, py, from, to)) return false;
    this.hint = to - 1;
    return true;
  }

  /**
   * Whether every point of the segment (ax, ay)–(bx, by) lies within eps of some segment of the polyline
   * (px, py)[from..to]: the parameters within eps of each segment form an interval (`withinSpan`), and the intervals
   * of the segments near it must cover [0, 1] together. Exact, whatever the lengths of the segments.
   */
  private spansCover(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    px: Float64Array,
    py: Float64Array,
    from: number,
    to: number,
  ): boolean {
    const { eps } = this;
    const minX = Math.min(ax, bx) - eps;
    const maxX = Math.max(ax, bx) + eps;
    const minY = Math.min(ay, by) - eps;
    const maxY = Math.max(ay, by) + eps;
    let starts = this.spanStarts;
    let ends = this.spanEnds;
    let m = 0;
    for (let k = from; k < to; k++) {
      const sx = px[k] ?? 0;
      const sy = py[k] ?? 0;
      const ex = px[k + 1] ?? 0;
      const ey = py[k + 1] ?? 0;
      if (sx < minX && ex < minX) continue;
      if (sx > maxX && ex > maxX) continue;
      if (sy < minY && ey < minY) continue;
      if (sy > maxY && ey > maxY) continue;
      if (!withinSpan(ax, ay, bx - ax, by - ay, sx, sy, ex, ey, eps)) continue;
      if (m === starts.length) {
        starts = this.spanStarts = scratch.spanStarts = grown(starts);
        ends = this.spanEnds = scratch.spanEnds = grown(ends);
      }
      // Insertion in order of start, then end: the spans mostly arrive in order.
      const t0 = SPAN[0] ?? 0;
      const t1 = SPAN[1] ?? 0;
      let i = m++;
      for (; i > 0; i--) {
        const s0 = starts[i - 1] ?? 0;
        if (s0 < t0 || (s0 === t0 && (ends[i - 1] ?? 0) <= t1)) break;
        starts[i] = s0;
        ends[i] = ends[i - 1] ?? 0;
      }
      starts[i] = t0;
      ends[i] = t1;
    }
    let reach = 0;
    for (let i = 0; i < m; i++) {
      if ((starts[i] ?? 0) > reach + SPAN_SLACK) return false;
      reach = Math.max(reach, ends[i] ?? 0);
    }
    return reach >= 1 - SPAN_SLACK;
  }

  /** The spine point strictly between first and last nearest (x, y) (the first of equals), or `first` when none. */
  private nearestInterior(first: number, last: number, x: number, y: number): number {
    const { xs, ys } = this;
    let at = first;
    let best = Infinity;
    for (let i = first + 1; i < last; i++) {
      const dx = (xs[i] ?? 0) - x;
      const dy = (ys[i] ?? 0) - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < best) {
        best = d2;
        at = i;
      }
    }
    return at;
  }

  /**
   * Flattens the written segment and checks it against spine points first..last: -1 when the two lie within eps of
   * each other everywhere, else the spine point strictly between first and last to split at, or `first` when none.
   */
  private check(first: number, last: number, curve: boolean): number {
    this.flatten(first, last, curve);
    const { fx, fy, fn, xs, ys } = this;
    this.hint = first;
    for (let k = 0; k + 1 < fn; k++) {
      const ax = fx[k] ?? 0;
      const ay = fy[k] ?? 0;
      const bx = fx[k + 1] ?? 0;
      const by = fy[k + 1] ?? 0;
      if (!this.covered(ax, ay, bx, by, xs, ys, first, last)) {
        return this.nearestInterior(first, last, (ax + bx) / 2, (ay + by) / 2);
      }
    }
    this.hint = 0;
    for (let j = first; j < last; j++) {
      if (
        !this.covered(xs[j] ?? 0, ys[j] ?? 0, xs[j + 1] ?? 0, ys[j + 1] ?? 0, fx, fy, 0, fn - 1)
      ) {
        return j > first ? j : j + 1 < last ? j + 1 : first;
      }
    }
    return -1;
  }
}

/** At most this many flattening steps per quadratic of the engine's centre. */
const MAX_CENTRE_STEPS = 64;

/**
 * The centre of the stroke the engine draws through the kept points `points` (x, y pairs), flattened within
 * `FIT_FLATNESS_PT`. The engine places its outline's vertices across the kept points (`stepOutlinePoint`) and fills
 * the outline's canonical path, quadratics through the midpoints of its vertices (`traceOutline`), so the drawn
 * stroke's centre leaves the first point along the first segment, runs from each segment's midpoint to the next one's
 * along a quadratic with the kept point between them as its control point, and ends along the last segment. Where the
 * stroke turns by more than 90° at a kept point (consecutive segments with a negative dot product) the engine caps the
 * point with a half-circle instead, so the centre runs through the point itself: a corner. Repeated points are merged,
 * as the engine merges them.
 */
export function engineCentre(points: Float64Array): Float64Array {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i] ?? 0;
    const y = points[i + 1] ?? 0;
    const k = xs.length;
    if (k > 0 && x === xs[k - 1] && y === ys[k - 1]) continue;
    xs.push(x);
    ys.push(y);
  }
  const n = xs.length;
  const out: number[] = [];
  let px = NaN;
  let py = NaN;
  const to = (x: number, y: number): void => {
    if (x === px && y === py) return;
    out.push(x, y);
    px = x;
    py = y;
  };
  if (n === 0) return new Float64Array(0);
  to(xs[0] ?? 0, ys[0] ?? 0);
  for (let i = 1; i + 1 < n; i++) {
    const ax = xs[i - 1] ?? 0;
    const ay = ys[i - 1] ?? 0;
    const bx = xs[i] ?? 0;
    const by = ys[i] ?? 0;
    const cx = xs[i + 1] ?? 0;
    const cy = ys[i + 1] ?? 0;
    if ((bx - ax) * (cx - bx) + (by - ay) * (cy - by) < 0) {
      to(bx, by);
      continue;
    }
    const m0x = (ax + bx) / 2;
    const m0y = (ay + by) / 2;
    const m1x = (bx + cx) / 2;
    const m1y = (by + cy) / 2;
    to(m0x, m0y);
    // A quadratic's chord over a step h of t strays at most h² · |m0 − 2b + m1| / 4 from it.
    const dx = m0x - 2 * bx + m1x;
    const dy = m0y - 2 * by + m1y;
    const steps = Math.min(
      MAX_CENTRE_STEPS,
      Math.max(1, Math.ceil(Math.sqrt(Math.sqrt(dx * dx + dy * dy) / (4 * FIT_FLATNESS_PT)))),
    );
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const s = 1 - t;
      to(s * s * m0x + 2 * s * t * bx + t * t * m1x, s * s * m0y + 2 * s * t * by + t * t * m1y);
    }
  }
  if (n > 1) to(xs[n - 1] ?? 0, ys[n - 1] ?? 0);
  return Float64Array.from(out);
}

/**
 * The cosine of the turn at point `i` of the closed polygon (xs, ys), measured as `turnCos` measures it along an open
 * spine but walking around the polygon (at most half of it each way), or 2 when a chord is shorter than half the reach.
 */
function cyclicTurnCos(xs: Float64Array, ys: Float64Array, i: number): number {
  const n = xs.length;
  const walk = Math.min(MAX_WALK, (n - 1) >> 1);
  const x = xs[i] ?? 0;
  const y = ys[i] ?? 0;
  const reach2 = CORNER_REACH_PT * CORNER_REACH_PT;
  let ix = 0;
  let iy = 0;
  let i2 = 0;
  for (let k = 0, j = i; k < walk; k++) {
    j = j === 0 ? n - 1 : j - 1;
    ix = x - (xs[j] ?? 0);
    iy = y - (ys[j] ?? 0);
    i2 = ix * ix + iy * iy;
    if (i2 >= reach2) break;
  }
  if (i2 < reach2 / 4) return 2;
  let ox = 0;
  let oy = 0;
  let o2 = 0;
  for (let k = 0, j = i; k < walk; k++) {
    j = j === n - 1 ? 0 : j + 1;
    ox = (xs[j] ?? 0) - x;
    oy = (ys[j] ?? 0) - y;
    o2 = ox * ox + oy * oy;
    if (o2 >= reach2) break;
  }
  if (o2 < reach2 / 4) return 2;
  return (ix * ox + iy * oy) / Math.sqrt(i2 * o2);
}

/**
 * The corners of the closed polygon (xs, ys), ascending: as along an open spine, the sharpest point (the first of
 * equals) of each run of sharp turns, the runs found going round from a point that does not turn sharply; when every
 * point turns sharply, the sharpest of them all.
 */
function cyclicCorners(xs: Float64Array, ys: Float64Array): number[] {
  const n = xs.length;
  const cos = (scratch.cos = atLeast(scratch.cos, n));
  let calm = -1;
  for (let i = 0; i < n; i++) {
    const c = cyclicTurnCos(xs, ys, i);
    cos[i] = c;
    if (calm < 0 && c >= CORNER_COS) calm = i;
  }
  const out: number[] = [];
  let best = -1;
  let bestCos = 2;
  for (let k = 1; k <= n; k++) {
    const i = calm < 0 ? k - 1 : (calm + k) % n;
    const c = cos[i] ?? 2;
    if (c < CORNER_COS) {
      if (c < bestCos) {
        bestCos = c;
        best = i;
      }
    } else if (best >= 0) {
      out.push(best);
      best = -1;
      bestCos = 2;
    }
  }
  if (best >= 0) out.push(best);
  return out.sort((p, q) => p - q);
}

/** The fitter's segments as path operators, from spine point 0 (xs, ys), or null when they draw a single point. */
function writtenPath(
  fitter: CentrelineFitter,
  xs: Float64Array,
  ys: Float64Array,
): FittedPath | null {
  const digits = (i: number): number => (fitter.scale(i) === 100 ? 2 : 1);
  const d0 = digits(0);
  let lastKey = `${num(xs[0] ?? 0, d0)} ${num(ys[0] ?? 0, d0)}`;
  const parts = [`${lastKey} m`];
  const { written } = fitter;
  const points = new Float64Array(2 + fitter.writtenLength);
  points[0] = Number(num(xs[0] ?? 0, d0));
  points[1] = Number(num(ys[0] ?? 0, d0));
  let m = 2;
  for (const segment of fitter.segments) {
    const d = digits(segment.last);
    const key = `${num(xs[segment.last] ?? 0, d)} ${num(ys[segment.last] ?? 0, d)}`;
    const c = segment.controls;
    if (c === null) {
      if (key === lastKey) continue;
      parts.push(`${key} l`);
    } else {
      const c1 = `${num(c[0] ?? 0)} ${num(c[1] ?? 0)}`;
      const c2 = `${num(c[2] ?? 0)} ${num(c[3] ?? 0)}`;
      if (key === lastKey && c1 === lastKey && c2 === lastKey) continue;
      parts.push(`${c1} ${c2} ${key} c`);
    }
    for (let k = segment.from; k < segment.to; k++) points[m++] = written[k] ?? 0;
    lastKey = key;
  }
  if (parts.length < 2) return null;
  return { parts, points: points.slice(0, m) };
}

/**
 * The open polyline `spine` (x, y pairs) written as a smooth path within `options.eps` (see the header), or null when
 * it has fewer than two different points or its written path is a single point (a dot keeps its outline). With
 * `closed`, the closed polygon `spine` written as a path that ends where it starts (the caller closes it with `h`), or
 * null when it has fewer than three different points or its written path is a single point.
 */
export function fitCentreline(spine: Float64Array, options: FitOptions): FittedPath | null {
  // Repeated points carry nothing.
  const xs = (scratch.xs = atLeast(scratch.xs, spine.length >> 1));
  const ys = (scratch.ys = atLeast(scratch.ys, spine.length >> 1));
  let n = 0;
  for (let i = 0; i + 1 < spine.length; i += 2) {
    const x = spine[i] ?? 0;
    const y = spine[i + 1] ?? 0;
    if (n > 0 && x === xs[n - 1] && y === ys[n - 1]) continue;
    xs[n] = x;
    ys[n] = y;
    n++;
  }
  if (options.closed !== true) {
    if (n < 2) return null;
    const px = xs.subarray(0, n);
    const py = ys.subarray(0, n);
    const fitter = new CentrelineFitter(px, py, options);
    fitter.run();
    return writtenPath(fitter, px, py);
  }
  // A closed contour: a last point that repeats the first carries nothing either.
  while (n > 1 && xs[n - 1] === xs[0] && ys[n - 1] === ys[0]) n--;
  if (n < 3) return null;
  const corners = cyclicCorners(xs.subarray(0, n), ys.subarray(0, n));
  // Unrolled from the first corner (or the first point), back to it.
  const seam = corners[0] ?? 0;
  const ux = (scratch.ux = atLeast(scratch.ux, n + 1)).subarray(0, n + 1);
  const uy = (scratch.uy = atLeast(scratch.uy, n + 1)).subarray(0, n + 1);
  for (let k = 0; k <= n; k++) {
    const i = (seam + k) % n;
    ux[k] = xs[i] ?? 0;
    uy[k] = ys[i] ?? 0;
  }
  const fitter = new CentrelineFitter(ux, uy, options);
  fitter.runClosed(
    corners.slice(1).map((c) => c - seam),
    corners.length > 0,
  );
  return writtenPath(fitter, ux, uy);
}
