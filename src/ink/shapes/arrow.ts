/**
 * Ink-native arrows (C3, SHP-3; ADR-0003 §3 and ADR-0006 §5 as amended 2026-12-08).
 *
 * An arrow is a codec v1 polyline. Its end head is the last five vertices `[T, L, T, R, T]` and
 * its start head the first five `[S, R', S, L', S]`: every copy of a tip is bit-identical (f32)
 * and `L`, `R` are barb ends (`L` at +`headAngleDeg` from the reversed end segment, `R` at −).
 * Reversing an arrow's vertices swaps its heads' forms exactly. Builds without this module
 * decode, draw, hit, erase, transform, export and sync it as that polyline, so every build shows
 * the same open-V arrow (the outline core rounds every turn sharper than 90°, its
 * `CORNER_CAP_SEGMENTS` = 13, so barb ends and tips are round). `bakeTransform` maps equal
 * vertices to equal vertices, so the form survives every affine transform.
 *
 * Pure: imports `src/ink/**` only.
 */
import { MAX_ABS_POSITION } from '../quant';
import { isValidShape } from '../stroke';
import { SHAPE_KIND, type ShapeFit } from '../types';
import {
  SHAPE_CONFIG,
  recognizeShape,
  shapeVertices,
  snapAngle,
  type PointColumns,
  type RecognizeOptions,
} from './index';

/**
 * Arrow geometry and detector constants (C3 item 2, ruling 2). Head length is
 * `clamp(headBasePt + headPtPerWidth × width, headMinPt, headMaxPt)` pt, at most `headMaxShare`
 * of the adjacent shaft segment.
 */
export const ARROW_CONFIG = Object.freeze({
  /** Barbs sit this many degrees either side of the reversed end segment (ruling 2). */
  headAngleDeg: 30,
  /** Head length base, pt (ruling 2: 6 + 4 × width). */
  headBasePt: 6,
  /** Head length per pt of stroke width (ruling 2). */
  headPtPerWidth: 4,
  /** Shortest head, pt (ruling 2). */
  headMinPt: 10,
  /** Longest head, pt (ruling 2). */
  headMaxPt: 48,
  /** A head is at most this share of its adjacent shaft segment (ruling 2). */
  headMaxShare: 0.4,
  /** Shortest shaft (total length, pt) that takes heads (ruling 2). */
  minShaftPt: 20,
  /** Shortest drawn barb the detector accepts, pt (ruling 2). */
  minBarbPt: 6,
  /** Detector: the shaft is at least this many times the longer drawn barb (item 3). */
  shaftPerBarb: 1.5,
  /** Detector: the stroke comes back to the tip within max(returnPt, returnShare × barb) (item 3). */
  returnPt: 4,
  /** See `returnPt`. */
  returnShare: 0.35,
  /** Detector: each drawn barb sits at least this many degrees from the reversed end segment (item 3). */
  barbMinDeg: 15,
  /** Detector: ... and at most this many (item 3). */
  barbMaxDeg: 75,
  /** Detector: the longer drawn barb is at most this many times the shorter (0.5–2, item 3). */
  barbRatioMax: 2,
  /** Detector: head analysis resamples the stroke every this many pt (item 3: about 1 pt) ... */
  fineSpacingPt: 1,
  /** ... with at most this many points (a longer stroke gets a wider spacing). */
  fineMaxPoints: 4096,
  /** Detector: moving-average radius over the fine points (hand jitter, ±2 pt). */
  fineSmoothRadius: 2,
  /**
   * Detector: the raw samples are first averaged over this many samples each side per pt of
   * estimated jitter (the median second difference / 2.88, the median of its Gaussian norm) ...
   */
  rawSmoothPerJitter: 1.6,
  /** ... at most this many. */
  rawSmoothMax: 3,
  /** Detector: corner tolerance, pt (Douglas–Peucker; `SHAPE_CONFIG.lineDeviationAbs`) ... */
  cornerTolPt: 1.5,
  /** ... or this share of the stroke's bounding-box diagonal (wobble on big strokes). */
  cornerTolShare: 0.02,
  /** Detector: corners turning less than this many degrees merge (`SHAPE_CONFIG.minTurn`). */
  cornerMergeDeg: 25,
  /** Detector: corners closer than this many pt merge (half of `minBarbPt`: jitter, blunt turns). */
  cornerMinGapPt: 3,
});

/** Which ends of a shaft carry a head. */
export interface ArrowHeads {
  readonly start: boolean;
  readonly end: boolean;
}

/** A parsed arrow: its shaft (a line or a head-less polyline) and its heads. */
export interface ArrowParts {
  readonly shaft: ShapeFit;
  readonly heads: ArrowHeads;
}

/** A unit direction in page coordinates (y down). */
export interface ArrowDirection {
  readonly x: number;
  readonly y: number;
}

/** The outward directions of a shaft's two ends: where a head at that end points. */
export interface ArrowEndDirections {
  readonly start: ArrowDirection;
  readonly end: ArrowDirection;
}

interface Vec {
  readonly x: number;
  readonly y: number;
}

const DEG = Math.PI / 180;
/** Most vertices a codec v1 polyline holds (`isValidShapeCount`: 254 params). */
const MAX_POLYLINE_VERTICES = 127;
const NO_HEADS: ArrowHeads = Object.freeze({ start: false, end: false });
const SHAFT_OPTIONS: RecognizeOptions = Object.freeze({
  kinds: Object.freeze([SHAPE_KIND.line, SHAPE_KIND.polyline]),
});

function verticesOf(fit: ShapeFit): Vec[] {
  const p = fit.params;
  const out: Vec[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) {
    out.push({ x: p[i] ?? 0, y: p[i + 1] ?? 0 });
  }
  return out;
}

const vertex = (vs: readonly Vec[], i: number): Vec => vs[i] ?? { x: 0, y: 0 };

function f32(v: Vec): Vec {
  return { x: Math.fround(v.x), y: Math.fround(v.y) };
}

/** The same f32 bits (so `-0` and `0` differ): every copy of a tip. */
function sameBits(a: Vec, b: Vec): boolean {
  return Object.is(a.x, b.x) && Object.is(a.y, b.y);
}

/** The same point (value equality). */
function samePoint(a: Vec, b: Vec): boolean {
  return a.x === b.x && a.y === b.y;
}

function fitOf(vs: readonly Vec[]): ShapeFit {
  const params: number[] = [];
  for (const v of vs) {
    params.push(v.x, v.y);
  }
  return {
    kind: vs.length === 2 ? SHAPE_KIND.line : SHAPE_KIND.polyline,
    params: Object.freeze(params),
  };
}

function pathLength(vs: readonly Vec[]): number {
  let s = 0;
  for (let i = 1; i < vs.length; i++) {
    const a = vertex(vs, i - 1);
    const b = vertex(vs, i);
    s += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return s;
}

function rotate(v: Vec, angle: number): Vec {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

/**
 * From the tip at `tipIndex`, the nearest vertex inwards (`step` ±1) that is not the tip: the
 * other end of the end segment, skipping zero-length segments. `null` when every vertex is the tip.
 */
function inwardVertex(vs: readonly Vec[], tipIndex: number, step: 1 | -1): Vec | null {
  const tip = vertex(vs, tipIndex);
  for (let i = tipIndex + step; i >= 0 && i < vs.length; i += step) {
    const q = vertex(vs, i);
    if (!samePoint(q, tip)) {
      return q;
    }
  }
  return null;
}

/** Head length for a stroke width (before the 40 % cap): clamp(6 + 4 × width, 10, 48) pt. */
function headLength(width: number): number {
  const c = ARROW_CONFIG;
  return Math.min(
    c.headMaxPt,
    Math.max(c.headMinPt, c.headBasePt + c.headPtPerWidth * Math.fround(width)),
  );
}

/**
 * The two barb ends `[L, R]` (f32) of a head at `tip` whose end segment runs to `inward`:
 * `headMaxShare`-capped length `h0`, ±`headAngleDeg` from the reversed end segment. `null` when
 * the segment has no length or a barb rounds onto its tip.
 */
function barbs(tip: Vec, inward: Vec, h0: number): readonly [Vec, Vec] | null {
  const dx = inward.x - tip.x;
  const dy = inward.y - tip.y;
  const seg = Math.hypot(dx, dy);
  if (!(seg > 0) || !Number.isFinite(seg)) {
    return null;
  }
  const h = Math.min(h0, ARROW_CONFIG.headMaxShare * seg);
  const back = { x: dx / seg, y: dy / seg };
  const theta = ARROW_CONFIG.headAngleDeg * DEG;
  const l = rotate(back, theta);
  const r = rotate(back, -theta);
  const left = f32({ x: tip.x + h * l.x, y: tip.y + h * l.y });
  const right = f32({ x: tip.x + h * r.x, y: tip.y + h * r.y });
  return samePoint(left, tip) || samePoint(right, tip) ? null : [left, right];
}

/**
 * `[S, R', S, L']` + shaft + `[L, T, R, T]`, as a fit when it is a valid shape that parses back
 * to this shaft and these heads. (A shaft that returns to its first vertex would make a lone
 * start head read as an end head: such a form is refused, so every arrow parses unambiguously.)
 */
function assemble(
  shaft: readonly Vec[],
  start: readonly [Vec, Vec] | null,
  end: readonly [Vec, Vec] | null,
): ShapeFit | null {
  const vs = shaft.map(f32);
  const s = vertex(vs, 0);
  const t = vertex(vs, vs.length - 1);
  const out: Vec[] = [];
  if (start !== null) {
    out.push(s, start[1], s, start[0]);
  }
  out.push(...vs);
  if (end !== null) {
    out.push(end[0], t, end[1], t);
  }
  if (out.length > MAX_POLYLINE_VERTICES) {
    return null;
  }
  const fit = fitOf(out);
  if (!isValidShape(fit)) {
    return null;
  }
  const back = parseArrow(fit);
  const wantShaft = fitOf(vs).params;
  return back !== null &&
    back.heads.start === (start !== null) &&
    back.heads.end === (end !== null) &&
    back.shaft.params.length === wantShaft.length &&
    back.shaft.params.every((v, i) => v === wantShaft[i])
    ? fit
    : null;
}

/**
 * Parses the arrow form, purely structurally: an end head is `[T, L, T, R, T]` with every `T`
 * bit-identical and `L`, `R` not at `T`, a start head the same on the first five vertices, and at
 * least 2 shaft vertices stay (the end head is read first). No angle or length test, so heads
 * skewed by a non-similarity transform still parse. A line or head-less polyline gives both heads
 * false (and itself as the shaft); a shaft of 2 vertices is a line; other kinds give `null`.
 */
export function parseArrow(fit: ShapeFit): ArrowParts | null {
  if (fit.kind === SHAPE_KIND.line) {
    return { shaft: fit, heads: NO_HEADS };
  }
  if (fit.kind !== SHAPE_KIND.polyline) {
    return null;
  }
  let vs = verticesOf(fit);
  const isHead = (t: Vec, a: Vec, t2: Vec, b: Vec, t3: Vec): boolean =>
    sameBits(t, t2) && sameBits(t, t3) && !samePoint(a, t) && !samePoint(b, t);
  let end = false;
  let start = false;
  let n = vs.length;
  if (
    n >= 6 &&
    isHead(
      vertex(vs, n - 1),
      vertex(vs, n - 2),
      vertex(vs, n - 3),
      vertex(vs, n - 4),
      vertex(vs, n - 5),
    )
  ) {
    end = true;
    vs = vs.slice(0, n - 4);
  }
  n = vs.length;
  if (n >= 6 && isHead(vertex(vs, 0), vertex(vs, 1), vertex(vs, 2), vertex(vs, 3), vertex(vs, 4))) {
    start = true;
    vs = vs.slice(4);
  }
  if (!start && !end) {
    return { shaft: fit, heads: NO_HEADS };
  }
  return { shaft: fitOf(vs), heads: Object.freeze({ start, end }) };
}

/**
 * The arrow on `shaft` (a line or a head-less polyline; an arrow's heads are replaced) with
 * `heads`, head length `clamp(6 + 4 × width, 10, 48)` pt capped at 40 % of the adjacent shaft
 * segment, barbs at ±`headAngleDeg` from the reversed end segment; params are `Math.fround`
 * and finite. No heads: a line for a 2-vertex shaft, else the polyline. A shaft shorter than
 * `minShaftPt`, a result over 127 vertices or one that would not be a valid shape returns the
 * shaft; a head whose barbs round onto its tip (or whose end has no length) is left off.
 */
export function withArrowheads(shaft: ShapeFit, heads: ArrowHeads, width: number): ShapeFit {
  const parsed = parseArrow(shaft);
  if (parsed === null) {
    return shaft;
  }
  const bare = parsed.shaft;
  const vs = verticesOf(bare);
  const h0 = headLength(width);
  if (
    (!heads.start && !heads.end) ||
    vs.length < 2 ||
    !(pathLength(vs) >= ARROW_CONFIG.minShaftPt) ||
    !Number.isFinite(h0)
  ) {
    return bare;
  }
  const tips = vs.map(f32);
  const first = vertex(tips, 0);
  const last = vertex(tips, tips.length - 1);
  const startIn = heads.start ? inwardVertex(tips, 0, 1) : null;
  const endIn = heads.end ? inwardVertex(tips, tips.length - 1, -1) : null;
  const start = startIn === null ? null : barbs(first, startIn, h0);
  const end = endIn === null ? null : barbs(last, endIn, h0);
  if (start === null && end === null) {
    return bare;
  }
  return assemble(vs, start, end) ?? bare;
}

/**
 * Carries one head rigidly with its end segment: the barb vectors rotate by the segment's turn
 * and shrink (never grow) to `headMaxShare` of its new length. Unchanged tip and segment: the
 * barbs stay as they are. `null` when a barb would land on its tip.
 */
function carry(
  before: readonly Vec[],
  after: readonly Vec[],
  tipIndex: number,
  step: 1 | -1,
  oldBarbs: readonly [Vec, Vec],
): readonly [Vec, Vec] | null {
  const t0 = vertex(before, tipIndex);
  const t1 = vertex(after, tipIndex);
  const p0 = inwardVertex(before, tipIndex, step);
  const p1 = inwardVertex(after, tipIndex, step);
  if (samePoint(t0, t1) && p0 !== null && p1 !== null && samePoint(p0, p1)) {
    return oldBarbs;
  }
  let angle = 0;
  let scale = 1;
  if (p0 !== null && p1 !== null) {
    const d0 = { x: p0.x - t0.x, y: p0.y - t0.y };
    const d1 = { x: p1.x - t1.x, y: p1.y - t1.y };
    angle = Math.atan2(d0.x * d1.y - d0.y * d1.x, d0.x * d1.x + d0.y * d1.y);
    const longest = Math.max(
      Math.hypot(oldBarbs[0].x - t0.x, oldBarbs[0].y - t0.y),
      Math.hypot(oldBarbs[1].x - t0.x, oldBarbs[1].y - t0.y),
    );
    if (longest > 0) {
      scale = Math.min(1, (ARROW_CONFIG.headMaxShare * Math.hypot(d1.x, d1.y)) / longest);
    }
  }
  const place = (b: Vec, s: number): Vec => {
    const v = rotate({ x: b.x - t0.x, y: b.y - t0.y }, angle);
    return f32({ x: t1.x + s * v.x, y: t1.y + s * v.y });
  };
  for (const s of scale < 1 ? [scale, 1] : [1]) {
    const left = place(oldBarbs[0], s);
    const right = place(oldBarbs[1], s);
    if (!samePoint(left, t1) && !samePoint(right, t1)) {
      return [left, right];
    }
  }
  return null;
}

/**
 * Moves shaft vertex `shaftIndex` (of `parseArrow(fit).shaft`) to `to`: a tip moves every copy,
 * and each head rides rigidly with its end segment, keeping its barb vectors (length re-clamped
 * to 40 % of the segment). A line or head-less polyline just moves the vertex. An index out of
 * range, a fit that is not a line or polyline, or a result that is not a valid shape returns `fit`.
 */
export function moveArrowVertex(
  fit: ShapeFit,
  shaftIndex: number,
  to: { readonly x: number; readonly y: number },
): ShapeFit {
  const parsed = parseArrow(fit);
  if (parsed === null) {
    return fit;
  }
  const before = verticesOf(parsed.shaft).map(f32);
  if (!Number.isInteger(shaftIndex) || shaftIndex < 0 || shaftIndex >= before.length) {
    return fit;
  }
  const after = before.slice();
  after[shaftIndex] = f32(to);
  const all = verticesOf(fit);
  const m = all.length;
  const start = parsed.heads.start
    ? carry(before, after, 0, 1, [vertex(all, 3), vertex(all, 1)])
    : null;
  const end = parsed.heads.end
    ? carry(before, after, after.length - 1, -1, [vertex(all, m - 4), vertex(all, m - 2)])
    : null;
  const moved = assemble(after, start, end);
  return moved ?? fit;
}

/**
 * Arc-length intervals along `shapeVertices(fit)` that heads cover (C3 item 11, C6's
 * `dashOutline` `solid` option): `[0, s4]` for a start head and `[s(n−5), total]` for an end head.
 * Empty for a fit with no head.
 */
export function arrowHeadRanges(fit: ShapeFit): readonly (readonly [number, number])[] {
  const parsed = parseArrow(fit);
  if (parsed === null || (!parsed.heads.start && !parsed.heads.end)) {
    return [];
  }
  const vs = shapeVertices(fit);
  const cum = [0];
  for (let i = 1; i < vs.length; i++) {
    const a = vertex(vs, i - 1);
    const b = vertex(vs, i);
    cum.push((cum[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const n = cum.length;
  if (n < 6) {
    return [];
  }
  const out: (readonly [number, number])[] = [];
  if (parsed.heads.start) {
    out.push(Object.freeze([0, cum[4] ?? 0] as const));
  }
  if (parsed.heads.end) {
    out.push(Object.freeze([cum[n - 5] ?? 0, cum[n - 1] ?? 0] as const));
  }
  return Object.freeze(out);
}

/**
 * The outward unit directions of the shaft's first and last segments (zero-length segments
 * skipped): where a head at that end points (item 9's icons). `null` for a fit that is not a line
 * or polyline, or whose vertices all coincide.
 */
export function arrowEndDirections(fit: ShapeFit): ArrowEndDirections | null {
  const parsed = parseArrow(fit);
  if (parsed === null) {
    return null;
  }
  const vs = verticesOf(parsed.shaft);
  const outward = (tipIndex: number, step: 1 | -1): ArrowDirection | null => {
    const tip = vertex(vs, tipIndex);
    const q = inwardVertex(vs, tipIndex, step);
    if (q === null) {
      return null;
    }
    const dx = tip.x - q.x;
    const dy = tip.y - q.y;
    const len = Math.hypot(dx, dy);
    return len > 0 && Number.isFinite(len) ? { x: dx / len, y: dy / len } : null;
  };
  const start = outward(0, 1);
  const end = outward(vs.length - 1, -1);
  return start === null || end === null ? null : { start, end };
}

/**
 * The line angle lock for an arrow with a one-segment shaft (C3 items 4 and 5): the shaft's end
 * turns about its start onto the nearest of `targets` within `tolerance` (radians, as
 * `snapAngle`), and the heads are rebuilt for `width`. Any other fit, or an angle that does not
 * snap, returns `fit`.
 */
export function lockArrowShaft(
  fit: ShapeFit,
  targets: readonly number[],
  tolerance: number,
  width: number,
): ShapeFit {
  const parsed = parseArrow(fit);
  if (parsed?.shaft.kind !== SHAPE_KIND.line || (!parsed.heads.start && !parsed.heads.end)) {
    return fit;
  }
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = parsed.shaft.params;
  const len = Math.hypot(x1 - x0, y1 - y0);
  const angle = Math.atan2(y1 - y0, x1 - x0);
  const snapped = snapAngle(angle, targets, tolerance);
  if (!(len > 0) || snapped === angle) {
    return fit;
  }
  const shaft: ShapeFit = {
    kind: SHAPE_KIND.line,
    params: Object.freeze(
      [x0, y0, x0 + Math.cos(snapped) * len, y0 + Math.sin(snapped) * len].map(Math.fround),
    ),
  };
  return withArrowheads(shaft, parsed.heads, width);
}

// ---------------------------------------------------------------------------------------------
// One-stroke detection (item 3)
// ---------------------------------------------------------------------------------------------

interface Fine {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

interface Head {
  /** Fine-path index of the tip (where the shaft ends and the first barb starts). */
  readonly tip: number;
  /** The first barb (tip to its end) and the second (return point to its end). */
  readonly first: Vec;
  readonly second: Vec;
}

const pointOf = (p: Fine, i: number): Vec => ({ x: p.x[i] ?? 0, y: p.y[i] ?? 0 });

/** Resamples every `spacing` along the polyline, keeping both ends. */
function resample(x: readonly number[], y: readonly number[], spacing: number): Fine {
  const ox = [x[0] ?? 0];
  const oy = [y[0] ?? 0];
  let px = x[0] ?? 0;
  let py = y[0] ?? 0;
  let acc = 0;
  for (let i = 1; i < x.length; i++) {
    const qx = x[i] ?? 0;
    const qy = y[i] ?? 0;
    let d = Math.hypot(qx - px, qy - py);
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
  const lx = x[x.length - 1] ?? 0;
  const ly = y[y.length - 1] ?? 0;
  if (Math.hypot(lx - (ox[ox.length - 1] ?? 0), ly - (oy[oy.length - 1] ?? 0)) > spacing * 1e-6) {
    ox.push(lx);
    oy.push(ly);
  }
  return { x: ox, y: oy };
}

/** Moving average over `radius` points each side; the window shrinks so both ends stay put. */
function smooth(p: Fine, radius: number): Fine {
  const n = p.x.length;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.min(radius, i, n - 1 - i);
    let sx = 0;
    let sy = 0;
    for (let j = i - r; j <= i + r; j++) {
      sx += p.x[j] ?? 0;
      sy += p.y[j] ?? 0;
    }
    x.push(sx / (2 * r + 1));
    y.push(sy / (2 * r + 1));
  }
  return { x, y };
}

/**
 * The raw-sample smoothing radius for the stroke's jitter: the median second difference of the
 * samples, over 2.88 (the median norm of the second difference of 2D Gaussian noise of σ 1),
 * estimates σ in pt; a clean stroke keeps every sample, a jittery one is averaged more.
 */
function rawSmoothing(xs: readonly number[], ys: readonly number[]): number {
  const d: number[] = [];
  for (let i = 1; i + 1 < xs.length; i++) {
    d.push(
      Math.hypot(
        (xs[i + 1] ?? 0) - 2 * (xs[i] ?? 0) + (xs[i - 1] ?? 0),
        (ys[i + 1] ?? 0) - 2 * (ys[i] ?? 0) + (ys[i - 1] ?? 0),
      ),
    );
  }
  if (d.length === 0) {
    return 0;
  }
  d.sort((a, b) => a - b);
  const sigma = (d[d.length >> 1] ?? 0) / 2.88;
  const c = ARROW_CONFIG;
  return Math.min(c.rawSmoothMax, Math.round(sigma * c.rawSmoothPerJitter));
}

/** The finite samples, resampled about every 1 pt and smoothed; `null` when too short or out of range. */
function finePath(
  samples: PointColumns,
): { readonly path: Fine; readonly diagonal: number } | null {
  const xs: number[] = [];
  const ys: number[] = [];
  const n = Math.min(samples.x.length, samples.y.length);
  for (let i = 0; i < n; i++) {
    const x = samples.x[i] ?? NaN;
    const y = samples.y[i] ?? NaN;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      if (Math.abs(x) > MAX_ABS_POSITION || Math.abs(y) > MAX_ABS_POSITION) {
        return null;
      }
      xs.push(x);
      ys.push(y);
    }
  }
  let total = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i] ?? 0;
    const y = ys[i] ?? 0;
    if (i > 0) {
      total += Math.hypot(x - (xs[i - 1] ?? 0), y - (ys[i - 1] ?? 0));
    }
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const c = ARROW_CONFIG;
  // The shortest arrow: a shaft and two barbs (the barb's way back makes it longer still).
  if (!(total >= c.minShaftPt + 2 * c.minBarbPt) || !Number.isFinite(total)) {
    return null;
  }
  const spacing = Math.max(c.fineSpacingPt, total / c.fineMaxPoints);
  const pre = smooth({ x: xs, y: ys }, rawSmoothing(xs, ys));
  return {
    path: smooth(resample(pre.x, pre.y, spacing), c.fineSmoothRadius),
    diagonal: Math.hypot(maxX - minX, maxY - minY),
  };
}

/** Distance from point `i` to the segment from `a` to `b`. */
function segmentDistance(p: Fine, a: number, b: number, i: number): number {
  const ax = p.x[a] ?? 0;
  const ay = p.y[a] ?? 0;
  const dx = (p.x[b] ?? 0) - ax;
  const dy = (p.y[b] ?? 0) - ay;
  const px = (p.x[i] ?? 0) - ax;
  const py = (p.y[i] ?? 0) - ay;
  const len2 = dx * dx + dy * dy;
  const u = len2 > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / len2)) : 0;
  return Math.hypot(px - u * dx, py - u * dy);
}

/** Douglas–Peucker corner indices (both ends included), iterative. */
function corners(p: Fine, tolerance: number): number[] {
  const n = p.x.length;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [0, n - 1];
  while (stack.length >= 2) {
    const b = stack.pop() ?? 0;
    const a = stack.pop() ?? 0;
    let best = -1;
    let bestD = tolerance;
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance(p, a, b, i);
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push(a, best, best, b);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i] === 1) {
      out.push(i);
    }
  }
  return out;
}

/** The turn (radians, 0–π) from direction `u` to direction `v`; 0 when either has no length. */
function turnBetween(u: Vec, v: Vec): number {
  if ((u.x === 0 && u.y === 0) || (v.x === 0 && v.y === 0)) {
    return 0;
  }
  return Math.atan2(Math.abs(u.x * v.y - u.y * v.x), u.x * v.x + u.y * v.y);
}

function turnAt(p: Fine, idx: readonly number[], j: number): number {
  const a = pointOf(p, idx[j - 1] ?? 0);
  const b = pointOf(p, idx[j] ?? 0);
  const c = pointOf(p, idx[j + 1] ?? 0);
  return turnBetween({ x: b.x - a.x, y: b.y - a.y }, { x: c.x - b.x, y: c.y - b.y });
}

function mergeGentle(p: Fine, idx: number[], minTurn: number): void {
  for (;;) {
    let worst = -1;
    let worstTurn = minTurn;
    for (let j = 1; j < idx.length - 1; j++) {
      const t = turnAt(p, idx, j);
      if (t < worstTurn) {
        worstTurn = t;
        worst = j;
      }
    }
    if (worst < 0) {
      return;
    }
    idx.splice(worst, 1);
  }
}

/** Merges corners closer than `minGap` (jitter, blunt turns, tiny end hooks) and gentle ones. */
function mergeCorners(p: Fine, idx: number[]): void {
  const minTurn = ARROW_CONFIG.cornerMergeDeg * DEG;
  mergeGentle(p, idx, minTurn);
  while (idx.length > 2) {
    let shortest = -1;
    let gap: number = ARROW_CONFIG.cornerMinGapPt;
    for (let j = 1; j < idx.length; j++) {
      const a = pointOf(p, idx[j - 1] ?? 0);
      const b = pointOf(p, idx[j] ?? 0);
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d < gap) {
        gap = d;
        shortest = j;
      }
    }
    if (shortest < 0) {
      break;
    }
    let drop: number;
    if (shortest === 1) {
      drop = 1;
    } else if (shortest === idx.length - 1) {
      drop = idx.length - 2;
    } else {
      drop = turnAt(p, idx, shortest - 1) < turnAt(p, idx, shortest) ? shortest - 1 : shortest;
    }
    idx.splice(drop, 1);
  }
  mergeGentle(p, idx, minTurn);
  // A stroke's last segment shorter than a barb is an end hook (the pen leaving the paper).
  for (const ends of [true, false]) {
    const k = idx.length;
    if (k > 3) {
      const a = pointOf(p, idx[ends ? k - 2 : 0] ?? 0);
      const b = pointOf(p, idx[ends ? k - 1 : 1] ?? 0);
      if (Math.hypot(b.x - a.x, b.y - a.y) < ARROW_CONFIG.minBarbPt) {
        idx.splice(ends ? k - 2 : 1, 1);
      }
    }
  }
}

/**
 * The head at the end of `p` from its last four corners `[T, L, T', R]`: barb `T → L`, a retrace
 * of at least `SHAPE_CONFIG.maxTurn` at `L`, a return to within max(4 pt, 0.35 × barb) of `T`
 * (the stroke's closest point to `T` after `L`, which stands in for `T'`), then barb `T' → R`;
 * both barbs at least `minBarbPt`, lengths within the 0.5–2 ratio.
 */
function headAt(p: Fine, idx: readonly number[]): Head | null {
  const k = idx.length;
  if (k < 5) {
    return null;
  }
  const c = ARROW_CONFIG;
  const tipIndex = idx[k - 4] ?? 0;
  const barbEnd = idx[k - 3] ?? 0;
  const t = pointOf(p, tipIndex);
  const l = pointOf(p, barbEnd);
  const r = pointOf(p, idx[k - 1] ?? 0);
  // The return point: where the stroke, after the first barb, comes closest to the tip.
  let back = pointOf(p, idx[k - 2] ?? 0);
  let closest = Infinity;
  for (let i = barbEnd + 1; i < (idx[k - 1] ?? 0); i++) {
    const q = pointOf(p, i);
    const d = Math.hypot(q.x - t.x, q.y - t.y);
    if (d < closest) {
      closest = d;
      back = q;
    }
  }
  const first = { x: l.x - t.x, y: l.y - t.y };
  const second = { x: r.x - back.x, y: r.y - back.y };
  const b1 = Math.hypot(first.x, first.y);
  const b2 = Math.hypot(second.x, second.y);
  if (
    b1 < c.minBarbPt ||
    b2 < c.minBarbPt ||
    Math.max(b1, b2) > c.barbRatioMax * Math.min(b1, b2) ||
    turnBetween(first, { x: back.x - l.x, y: back.y - l.y }) < SHAPE_CONFIG.maxTurn ||
    Math.hypot(back.x - t.x, back.y - t.y) > Math.max(c.returnPt, c.returnShare * b1)
  ) {
    return null;
  }
  return { tip: tipIndex, first, second };
}

/**
 * A head's barbs against the refit shaft: each 15°–75° from the reversed end segment, on
 * opposite sides of it, and the shaft at least 1.5 × the longer barb.
 */
function barbsFit(head: Head, shaft: readonly Vec[], tipIndex: number, step: 1 | -1): boolean {
  const c = ARROW_CONFIG;
  const tip = vertex(shaft, tipIndex);
  const inward = inwardVertex(shaft, tipIndex, step);
  if (inward === null) {
    return false;
  }
  const longest = Math.max(
    Math.hypot(head.first.x, head.first.y),
    Math.hypot(head.second.x, head.second.y),
  );
  if (pathLength(shaft) < c.shaftPerBarb * longest) {
    return false;
  }
  const back = { x: inward.x - tip.x, y: inward.y - tip.y };
  const inRange = (v: Vec): boolean => {
    const a = turnBetween(back, v);
    return a >= c.barbMinDeg * DEG && a <= c.barbMaxDeg * DEG;
  };
  const side = (v: Vec): number => back.x * v.y - back.y * v.x;
  return inRange(head.first) && inRange(head.second) && side(head.first) * side(head.second) < 0;
}

/**
 * Detects a one-stroke arrow (C3 item 3): a shaft (refit by `recognizeShape` as a line or
 * polyline, at least `minShaftPt` long), then at the end (or, on the reversed stroke, the start)
 * a barb, a retrace back to the tip and a second barb on the other side. Returns
 * `withArrowheads(shaft, heads, width)` (the clean head, sized from the stroke's `width`), or
 * `null`. Runs before `recognizeShape`, whose hook rule would drop short barbs.
 */
export function detectArrow(samples: PointColumns, width: number): ShapeFit | null {
  const fine = finePath(samples);
  if (fine === null) {
    return null;
  }
  const path = fine.path;
  const n = path.x.length;
  const idx = corners(
    path,
    Math.max(ARROW_CONFIG.cornerTolPt, ARROW_CONFIG.cornerTolShare * fine.diagonal),
  );
  mergeCorners(path, idx);
  const end = headAt(path, idx);
  const reversed: Fine = { x: path.x.slice().reverse(), y: path.y.slice().reverse() };
  const start = headAt(reversed, idx.map((i) => n - 1 - i).reverse());
  // Both heads need their own four corners and a shaft between them; a short one-headed arrow
  // can read as a head at either end, so each head alone is tried too.
  const tries: readonly (readonly [Head | null, Head | null])[] = [
    [idx.length >= 8 ? start : null, idx.length >= 8 ? end : null],
    [null, end],
    [start, null],
  ];
  for (const [s, e] of tries) {
    if (s === null && e === null) {
      continue;
    }
    const arrow = arrowFrom(path, s, e, width);
    if (arrow !== null) {
      return arrow;
    }
  }
  return null;
}

/** The arrow whose heads are `start` (on the reversed path) and `end`, when its shaft fits. */
function arrowFrom(
  path: Fine,
  start: Head | null,
  end: Head | null,
  width: number,
): ShapeFit | null {
  const n = path.x.length;
  const from = start === null ? 0 : n - 1 - start.tip;
  const to = end === null ? n - 1 : end.tip;
  if (to - from < 2) {
    return null;
  }
  const shaft = recognizeShape(
    { x: path.x.slice(from, to + 1), y: path.y.slice(from, to + 1) },
    SHAFT_OPTIONS,
  );
  if (shaft === null) {
    return null;
  }
  const vs = verticesOf(shaft);
  if (
    pathLength(vs) < ARROW_CONFIG.minShaftPt ||
    (end !== null && !barbsFit(end, vs, vs.length - 1, -1)) ||
    (start !== null && !barbsFit(start, vs, 0, 1))
  ) {
    return null;
  }
  const heads = { start: start !== null, end: end !== null };
  const arrow = withArrowheads(shaft, heads, width);
  const parsed = parseArrow(arrow);
  return parsed !== null && parsed.heads.start === heads.start && parsed.heads.end === heads.end
    ? arrow
    : null;
}

/**
 * `detectArrow(samples, width) ?? recognizeShape(samples, options)`; `options.kinds` without
 * `polyline` skips `detectArrow`.
 */
export function recognizeWithArrows(
  samples: PointColumns,
  width: number,
  options?: RecognizeOptions,
): ShapeFit | null {
  const kinds = options?.kinds;
  if (kinds === undefined || kinds.includes(SHAPE_KIND.polyline)) {
    const arrow = detectArrow(samples, width);
    if (arrow !== null) {
      return arrow;
    }
  }
  return recognizeShape(samples, options);
}
