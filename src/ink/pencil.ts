/**
 * The pencil's shading and paper grain (B1p). `pencilCoverage` turns pressure and tilt into
 * how much of the lead's footprint is graphite; a page-anchored lattice of paper tooth turns
 * coverage into small reverse-wound hole quads inside the pencil body, so the renderer's one
 * nonzero fill shows paper through them at any zoom, in tiles, thumbnails and export.
 *
 * Ownership and finality (README § Pencil): a lattice cell is decided once, by the first kept
 * segment (in order) whose capsule contains its jittered centre. A candidate hole is kept only
 * where its clearance disc lies inside the traced body of the segment's local polygon (exact
 * test, `holeFits`). A segment whose local polygon is final ("settleable") is decided from
 * committed outline vertices only and never changes; the rest are decided fresh on every
 * render from the current outline. Both depend only on the kept points, so streaming equals
 * batch bit for bit (E1).
 *
 * Everything here is pure except the grain state the core keeps per pencil stroke.
 */
import { detCos, detSin } from './detmath';
import {
  PENCIL_PRESSURE_WIDTH_MIN,
  maxHalfWidth,
  pencilPressureWiden,
  pencilTilt,
  pencilTiltWiden,
} from './pens';
import { TOOL } from './types';

/** Coverage floor: a feather-light pencil line keeps 25 % graphite cover, so it never vanishes. */
export const PENCIL_MIN_COVERAGE = 0.25;
/** Coverage at full pressure and upright: nearly solid graphite, a few paper specks remain. */
export const PENCIL_MAX_COVERAGE = 0.95;
/** Effective pressure that reaches `PENCIL_MAX_COVERAGE` (1 = the pressure scale's top). */
export const PENCIL_FULL_PRESSURE = 1;
/**
 * How much a fully tilted pencil lightens its pressure-driven coverage: the lead's side lays
 * graphite on the tooth's peaks only, so at altitude 0 the pressure term halves.
 */
export const PENCIL_TILT_LIGHTEN = 0.5;
/** Smallest grain cell (pt): the tooth pitch of narrow pencils. */
export const PENCIL_GRAIN_CELL_PT = 0.6;
/**
 * Grain cell growth (pt): wide pencils use `sqrt(PENCIL_GRAIN_AREA_PT × maxHalfWidth)` so the
 * number of holes per 100 pt stays inside the vertex budget at every width (README).
 */
export const PENCIL_GRAIN_AREA_PT = 0.25;
/**
 * Hole side (pt) at the smallest cell; it scales with the cell (`grainHoleSide`), so a hole is
 * always half a cell wide and covers a quarter of its cell.
 */
export const PENCIL_GRAIN_HOLE_PT = 0.3;
/** Largest hole-centre offset from its cell centre, per axis, as a fraction of the cell. */
export const PENCIL_GRAIN_JITTER = 0.14;
/** Extra clearance around a hole (fraction of the cell) beyond its half-diagonal. */
export const PENCIL_GRAIN_MARGIN = 0.1;
/** Number of hole rotations: multiples of π/16 (a square repeats every π/2). */
export const PENCIL_GRAIN_TURNS = 8;
/**
 * Most lattice cells one stroke's grain decides, counted in segment order: it bounds the
 * decided set and the hole count of hostile records (a decoded stroke may hold segments
 * 10¹³ pt long). Past it the rest of the body is solid graphite.
 * Hand-drawn pencil decides at most about 800 cells per 100 pt at any width (README § Pencil),
 * so only one continuous stroke longer than about 30,000 pt reaches it.
 */
export const PENCIL_GRAIN_MAX_CELLS = 2 ** 18;
/**
 * Most lattice cells one stroke's grain visits, counted in segment order: the work bound for
 * hostile records. Consecutive capsules overlap, so a segment revisits most of its
 * neighbour's cells: held flat and pressed hard, hand-drawn pencil visits about 21 cells per
 * segment per point of width (about 330 at 16 pt), so a record of the most samples
 * (`MAX_SAMPLES`, 20,000) stays under this bound up to about 40 pt wide. Past it the rest of
 * the body is solid graphite.
 *
 * No lattice loop runs without spending budget: lattice columns a segment passes over without
 * visiting a cell (at most four per segment) count against a second bound of the same size,
 * and a segment whose column range, or one column's row range, is longer than this bound, or
 * whose lattice indices are not safe integers, spends the whole bound at once instead of
 * walking (it would have spent it walking).
 */
export const PENCIL_GRAIN_MAX_VISITS = 2 ** 24;
/**
 * Widest pencil (pt, the f32 style width) that has grain; a wider stroke has none, decided once
 * per stroke: its body is solid graphite with zero holes, the hostile-record fallback. 2²⁰ pt
 * (about 370 m) is far above every preset and hand-drawn width. At it the smallest capsule
 * holds over four times `PENCIL_GRAIN_MAX_CELLS` cells and a dot's lattice box over four times
 * its visit bound, so every wider stroke spent its whole grain budget on its first segment or
 * its dot anyway. Up to it, with positions clamped to ±2⁴⁴ pt (`MAX_ABS_POSITION`), every
 * lattice index is a safe integer.
 */
export const PENCIL_GRAIN_MAX_WIDTH_PT = 2 ** 20;

/**
 * How much of the lead's footprint is graphite, in [`PENCIL_MIN_COVERAGE`,
 * `PENCIL_MAX_COVERAGE`]: `MIN + (MAX − MIN) · clamp(p / FULL) · (1 − LIGHTEN · τ(alt))`, with
 * τ the pencil tilt (`pencilTilt`). Non-decreasing in pressure and in altitude.
 */
export function pencilCoverage(p: number, altitude: number): number {
  const q = p / PENCIL_FULL_PRESSURE;
  const press = q > 0 ? (q < 1 ? q : 1) : 0;
  const tilt = 1 - PENCIL_TILT_LIGHTEN * pencilTilt(altitude);
  return PENCIL_MIN_COVERAGE + (PENCIL_MAX_COVERAGE - PENCIL_MIN_COVERAGE) * press * tilt;
}

const TOOTH_SEED = 0x1b873593;
const JITTER_SEED = 0x2c1b3c6d;
const TURN_SEED = 0x297a2d39;

/** murmur3's 32-bit finaliser (imul, xor and shifts). */
function mix32(v: number): number {
  let h = v;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** An unsigned 32-bit hash of a lattice cell (integers taken modulo 2^32) and a seed. */
export function grainHash(ix: number, iy: number, seed: number): number {
  return mix32(Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ seed);
}

/** The paper tooth of lattice cell (ix, iy), in [0, 1). Page-anchored, no per-stroke seed. */
export function toothAt(ix: number, iy: number): number {
  return grainHash(ix, iy, TOOTH_SEED) / 4294967296;
}

/** The hole-centre offset of cell (ix, iy) as fractions of a cell, each in [−J, J). */
export function grainJitter(ix: number, iy: number): readonly [number, number] {
  const h = grainHash(ix, iy, JITTER_SEED);
  return [jitterX(h), jitterY(h)];
}

function jitterX(h: number): number {
  return PENCIL_GRAIN_JITTER * ((h >>> 16) / 32768 - 1);
}

function jitterY(h: number): number {
  return PENCIL_GRAIN_JITTER * ((h & 0xffff) / 32768 - 1);
}

/** The hole rotation of cell (ix, iy): 0 to `PENCIL_GRAIN_TURNS − 1`, in steps of π/16. */
export function grainTurn(ix: number, iy: number): number {
  return grainHash(ix, iy, TURN_SEED) >>> 29;
}

const TURN_COS: readonly number[] = Object.freeze(
  Array.from({ length: PENCIL_GRAIN_TURNS }, (_, k) => detCos((k * Math.PI) / 16)),
);
const TURN_SIN: readonly number[] = Object.freeze(
  Array.from({ length: PENCIL_GRAIN_TURNS }, (_, k) => detSin((k * Math.PI) / 16)),
);

/**
 * The grain cell (pt) of a pencil of style `width` (pt): `sqrt(PENCIL_GRAIN_AREA_PT ×
 * maxHalfWidth)` of the width rounded to f32 (as strokes store it), at least
 * `PENCIL_GRAIN_CELL_PT`; NaN, zero or negative input gives that floor cell.
 */
export function grainCell(width: number): number {
  const s = Math.sqrt(PENCIL_GRAIN_AREA_PT * maxHalfWidth(TOOL.pencil, Math.fround(width)));
  return s > PENCIL_GRAIN_CELL_PT ? s : PENCIL_GRAIN_CELL_PT;
}

/** The hole side (pt) for a grain cell: `PENCIL_GRAIN_HOLE_PT × cell / PENCIL_GRAIN_CELL_PT`. */
export function grainHoleSide(cell: number): number {
  return (PENCIL_GRAIN_HOLE_PT * cell) / PENCIL_GRAIN_CELL_PT;
}

/**
 * The clearance radius ρ of a hole (pt): its half-diagonal plus `PENCIL_GRAIN_MARGIN` cells.
 * A hole exists only where the disc of radius ρ around its centre lies inside the body.
 */
export function grainClearance(cell: number): number {
  return grainHoleSide(cell) * Math.SQRT1_2 + PENCIL_GRAIN_MARGIN * cell;
}

/**
 * Appends one hole quad (4 vertices, 8 numbers) centred at (cx, cy) with side `side`, turned by
 * `turn × π/16`, wound opposite to the pencil body: negative shoelace in page coordinates (the
 * body's is positive), which is clockwise in y-up terms and counter-clockwise on the y-down screen.
 */
export function writeHole(out: number[], cx: number, cy: number, side: number, turn: number): void {
  const h = side / 2;
  const c = (TURN_COS[turn] ?? 1) * h;
  const s = (TURN_SIN[turn] ?? 0) * h;
  // Corners (1, 1), (1, −1), (−1, −1), (−1, 1) of the unit square, rotated and scaled.
  out.push(
    cx + c - s,
    cy + s + c,
    cx + c + s,
    cy + s - c,
    cx - c + s,
    cy - s - c,
    cx - c - s,
    cy - s + c,
  );
}

function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = t > 0 ? (t < 1 ? t : 1) : 0;
  const ex = ax + dx * t - px;
  const ey = ay + dy * t - py;
  return ex * ex + ey * ey;
}

/**
 * True when the disc of radius `clear` around (cx, cy) lies inside the traced region of the
 * closed polygon `poly` (n vertices, x, y pairs): the centre has a nonzero winding number and the
 * disc meets none of the triangles (mid(p_{i−1}, p_i), p_i, mid(p_i, p_{i+1})). `traceOutline`'s
 * midpoint quadratics differ from the polygon only inside those triangles, so the disc is then
 * inside the traced fill with the same winding (README § Pencil, clearance test).
 */
export function holeFits(
  poly: Float64Array,
  n: number,
  cx: number,
  cy: number,
  clear: number,
): boolean {
  if (n < 3) {
    return false;
  }
  const c2 = clear * clear;
  let winding = 0;
  let ax = poly[(n - 1) * 2] ?? 0;
  let ay = poly[(n - 1) * 2 + 1] ?? 0;
  let bx = poly[0] ?? 0;
  let by = poly[1] ?? 0;
  for (let i = 0; i < n; i++) {
    const j = i + 1 < n ? i + 1 : 0;
    const qx = poly[j * 2] ?? 0;
    const qy = poly[j * 2 + 1] ?? 0;
    // Winding of edge b → q (nonzero rule, crossing-number form).
    if (by <= cy) {
      if (qy > cy && (qx - bx) * (cy - by) - (cx - bx) * (qy - by) > 0) winding++;
    } else if (qy <= cy && (qx - bx) * (cy - by) - (cx - bx) * (qy - by) < 0) {
      winding--;
    }
    // The traced triangle of vertex b.
    const m1x = (ax + bx) / 2;
    const m1y = (ay + by) / 2;
    const m2x = (bx + qx) / 2;
    const m2y = (by + qy) / 2;
    const minX = Math.min(m1x, bx, m2x);
    const maxX = Math.max(m1x, bx, m2x);
    const minY = Math.min(m1y, by, m2y);
    const maxY = Math.max(m1y, by, m2y);
    if (cx > minX - clear && cx < maxX + clear && cy > minY - clear && cy < maxY + clear) {
      const d1 = (bx - m1x) * (cy - m1y) - (by - m1y) * (cx - m1x);
      const d2 = (m2x - bx) * (cy - by) - (m2y - by) * (cx - bx);
      const d3 = (m1x - m2x) * (cy - m2y) - (m1y - m2y) * (cx - m2x);
      const inside = (d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0);
      if (
        inside ||
        segDist2(cx, cy, m1x, m1y, bx, by) < c2 ||
        segDist2(cx, cy, bx, by, m2x, m2y) < c2 ||
        segDist2(cx, cy, m2x, m2y, m1x, m1y) < c2
      ) {
        return false;
      }
    }
    ax = bx;
    ay = by;
    bx = qx;
    by = qy;
  }
  return winding !== 0;
}

/** The kept-point planes the grain reads (an `InkCore` satisfies it). */
export interface GrainPlanes {
  readonly K: number;
  readonly kx: Float64Array;
  readonly ky: Float64Array;
  readonly krun: Float64Array;
  readonly kep: Float64Array;
  readonly kalt: Float64Array;
}

/** Per-stroke grain state (treat as opaque outside `pencil.ts` and `core.ts`). */
export interface PencilGrain {
  /** Half the style width. */
  readonly half: number;
  readonly cell: number;
  /** Hole side. */
  readonly side: number;
  /** Clearance radius ρ. */
  readonly clear: number;
  /** perfect-freehand's offset spacing, `width × smoothing`. */
  readonly spacing: number;
  /** Start-cap rotation tables (π·k/13), as `assembleOutline` uses them. */
  readonly arcCos: readonly number[];
  readonly arcSin: readonly number[];
  /** Left and right outline side lengths after stepping each kept point. */
  kl: Float64Array;
  kr: Float64Array;
  /** Segments decided for good (a prefix). */
  settled: number;
  /** Lattice cells visited so far (settled segments, plus the render in progress). */
  visits: number;
  /** Lattice cells decided so far (settled segments, plus the render in progress). */
  cells: number;
  /**
   * Lattice columns passed over without a visit so far (settled segments, plus the render in
   * progress): the capsule cannot reach them.
   */
  skips: number;
  /** Hole quads of the settled segments, 8 numbers each. */
  readonly holes: number[];
  /** Decided cells: ix → set of iy. */
  readonly decided: Map<number, Set<number>>;
  /** Cells decided by the render in progress (ix, iy pairs), removed when it ends. */
  readonly undo: number[];
  /** Scratch polygon. */
  poly: Float64Array;
}

/**
 * Fresh grain state for a pencil of f32 `width` and freehand `smoothing`, or null (no grain:
 * a solid body with zero holes) when the width exceeds `PENCIL_GRAIN_MAX_WIDTH_PT`.
 */
export function createGrain(
  width: number,
  smoothing: number,
  arcCos: readonly number[],
  arcSin: readonly number[],
  capacity: number,
): PencilGrain | null {
  if (!(Math.fround(width) <= PENCIL_GRAIN_MAX_WIDTH_PT)) {
    return null;
  }
  const cell = grainCell(width);
  return {
    half: width / 2,
    cell,
    side: grainHoleSide(cell),
    clear: grainClearance(cell),
    spacing: width * smoothing,
    arcCos,
    arcSin,
    kl: new Float64Array(capacity),
    kr: new Float64Array(capacity),
    settled: 0,
    visits: 0,
    cells: 0,
    skips: 0,
    holes: [],
    decided: new Map(),
    undo: [],
    poly: new Float64Array(256),
  };
}

/** Grows the per-point side-length planes to hold `capacity` points. */
export function reserveGrain(g: PencilGrain, capacity: number): void {
  if (g.kl.length >= capacity) {
    return;
  }
  const size = Math.max(capacity, g.kl.length * 2);
  const kl = new Float64Array(size);
  kl.set(g.kl);
  g.kl = kl;
  const kr = new Float64Array(size);
  kr.set(g.kr);
  g.kr = kr;
}

/**
 * The capsule radius at kept point k: `wP(p)·(half·wT(alt) − ρ / PENCIL_PRESSURE_WIDTH_MIN)`,
 * i.e. the point's half-width minus ρ scaled with the pressure factor (at least ρ). The share
 * of the body that can hold holes is then the same at every pressure, so pressure changes the
 * shading only through coverage (monotone mean coverage).
 */
export function capsuleRadius(g: PencilGrain, planes: GrainPlanes, k: number): number {
  const p = planes.kep[k] ?? 0;
  const alt = planes.kalt[k] ?? 0;
  return (
    pencilPressureWiden(p) * (g.half * pencilTiltWiden(alt) - g.clear / PENCIL_PRESSURE_WIDTH_MIN)
  );
}

/**
 * How far (pt of spine) a segment's local polygon reaches past each of its ends: the capsule
 * radius, twice the clearance and one offset spacing, so its closing edges stay off every
 * hole the segment can own on a straight run.
 */
function segmentReach(g: PencilGrain, radius: number): number {
  return Math.max(0, radius) + 2 * g.clear + g.spacing;
}

/** The last kept point at or before j at least `reach` before point j along the spine (or 0). */
function windowStart(planes: GrainPlanes, j: number, reach: number): number {
  const limit = (planes.krun[j] ?? 0) - reach;
  for (let k = j; k > 0; k--) {
    if ((planes.krun[k] ?? 0) <= limit) {
      return k;
    }
  }
  return 0;
}

/** The first kept point after j at least `reach` past point j + 1 along the spine, or −1. */
function windowEnd(planes: GrainPlanes, j: number, reach: number): number {
  const limit = (planes.krun[j + 1] ?? 0) + reach;
  for (let k = j + 1; k < planes.K; k++) {
    if ((planes.krun[k] ?? 0) >= limit) {
      return k;
    }
  }
  return -1;
}

function reservePoly(g: PencilGrain, vertices: number): void {
  if (g.poly.length < vertices * 2) {
    g.poly = new Float64Array(Math.max(vertices * 2, g.poly.length * 2));
  }
}

/** The round start cap of `assembleOutline`: (R[0] − P0) turned by π·k/13, k = 1..13. */
function writeStartCap(
  g: PencilGrain,
  at: number,
  fx: number,
  fy: number,
  rx: number,
  ry: number,
): number {
  const ax = rx - fx;
  const ay = ry - fy;
  let n = at;
  for (let k = 1; k < g.arcCos.length; k++) {
    const c = g.arcCos[k] ?? 1;
    const s = g.arcSin[k] ?? 0;
    g.poly[n * 2] = ax * c - ay * s + fx;
    g.poly[n * 2 + 1] = ax * s + ay * c + fy;
    n++;
  }
  return n;
}

/**
 * The local polygon of a settleable segment: left vertices from kept point lo to hi, the right
 * vertices back from hi to lo (a straight closing edge at each end), and the start cap when lo
 * is the first point. Every vertex comes from points lo..hi, which are final.
 */
function stripPolygon(
  g: PencilGrain,
  planes: GrainPlanes,
  left: Float64Array,
  right: Float64Array,
  lo: number,
  hi: number,
): number {
  const a = lo === 0 ? 0 : (g.kl[lo] ?? 1) - 1;
  const b = (g.kl[hi] ?? 1) - 1;
  const a2 = lo === 0 ? 0 : (g.kr[lo] ?? 1) - 1;
  const b2 = (g.kr[hi] ?? 1) - 1;
  reservePoly(g, b - a + 1 + (b2 - a2 + 1) + g.arcCos.length);
  let n = 0;
  for (let i = a; i <= b; i++) {
    g.poly[n * 2] = left[i * 2] ?? 0;
    g.poly[n * 2 + 1] = left[i * 2 + 1] ?? 0;
    n++;
  }
  for (let i = b2; i >= a2; i--) {
    g.poly[n * 2] = right[i * 2] ?? 0;
    g.poly[n * 2 + 1] = right[i * 2 + 1] ?? 0;
    n++;
  }
  if (lo === 0) {
    n = writeStartCap(g, n, planes.kx[0] ?? 0, planes.ky[0] ?? 0, right[0] ?? 0, right[1] ?? 0);
  }
  return n;
}

/**
 * The local polygon of a segment near the end: the assembled body from kept point lo's left
 * vertex, through the end cap, back to lo's right vertex (plus the start cap when lo is the
 * first point, which makes it the whole body).
 */
function tailPolygon(
  g: PencilGrain,
  body: Float64Array,
  leftLen: number,
  endCap: number,
  rightLen: number,
  lo: number,
): number {
  const a = lo === 0 ? 0 : (g.kl[lo] ?? 1) - 1;
  const a2 = lo === 0 ? 0 : (g.kr[lo] ?? 1) - 1;
  const last = leftLen + endCap + rightLen - 1 - a2;
  const total = body.length / 2;
  const capEnd = lo === 0 ? total : last + 1;
  reservePoly(g, capEnd - a);
  let n = 0;
  for (let i = a; i < capEnd; i++) {
    g.poly[n * 2] = body[i * 2] ?? 0;
    g.poly[n * 2 + 1] = body[i * 2 + 1] ?? 0;
    n++;
  }
  return n;
}

function decide(g: PencilGrain, ix: number, iy: number, rendering: boolean): boolean {
  let column = g.decided.get(ix);
  if (column === undefined) {
    column = new Set();
    g.decided.set(ix, column);
  }
  if (column.has(iy)) {
    return false;
  }
  column.add(iy);
  if (rendering) {
    g.undo.push(ix, iy);
  }
  return true;
}

/** True once the stroke's grain has used up its visits, its skipped columns or its cells. */
function spent(g: PencilGrain): boolean {
  return (
    g.visits >= PENCIL_GRAIN_MAX_VISITS ||
    g.skips >= PENCIL_GRAIN_MAX_VISITS ||
    g.cells >= PENCIL_GRAIN_MAX_CELLS
  );
}

/**
 * True when lattice indices `first` to `last` can be walked within `budget` steps: both are
 * safe integers (so `++` advances) and the range is at most `budget` long.
 */
function walkable(first: number, last: number, budget: number): boolean {
  return Number.isSafeInteger(first) && Number.isSafeInteger(last) && last - first <= budget;
}

function rollback(g: PencilGrain): void {
  for (let i = 0; i < g.undo.length; i += 2) {
    const column = g.decided.get(g.undo[i] ?? 0);
    column?.delete(g.undo[i + 1] ?? 0);
    if (column?.size === 0) {
      g.decided.delete(g.undo[i] ?? 0);
    }
  }
  g.undo.length = 0;
}

/**
 * Decides every undecided cell whose jittered centre lies in segment j's capsule, in column
 * then row order, appending the holes to `out`. `polygon` writes the segment's local polygon
 * into `g.poly` (called at most once, for the first candidate hole) and returns its size.
 * A column or row range that cannot be walked within the visit bound (`walkable`) spends the
 * whole bound instead: walking it would have, so the rest of the body is solid graphite.
 */
function decideSegment(
  g: PencilGrain,
  planes: GrainPlanes,
  j: number,
  radius: number,
  out: number[],
  polygon: () => number,
  rendering: boolean,
): void {
  if (!(radius > 0) || spent(g)) {
    return;
  }
  const x0 = planes.kx[j] ?? 0;
  const y0 = planes.ky[j] ?? 0;
  const x1 = planes.kx[j + 1] ?? 0;
  const y1 = planes.ky[j + 1] ?? 0;
  const p0 = planes.kep[j] ?? 0;
  const p1 = planes.kep[j + 1] ?? 0;
  const t0 = planes.kalt[j] ?? 0;
  const t1 = planes.kalt[j + 1] ?? 0;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  const r2 = radius * radius;
  const { cell } = g;
  let size = -1;
  const ixFirst = Math.floor((Math.min(x0, x1) - radius) / cell) - 1;
  const ixLast = Math.floor((Math.max(x0, x1) + radius) / cell) + 1;
  if (!walkable(ixFirst, ixLast, PENCIL_GRAIN_MAX_VISITS)) {
    g.visits = PENCIL_GRAIN_MAX_VISITS;
    return;
  }
  for (let ix = ixFirst; ix <= ixLast; ix++) {
    // The spine points whose capsule disc can reach this column's centres, and their y-range.
    const colLo = (ix + 0.5 - PENCIL_GRAIN_JITTER) * cell - radius;
    const colHi = (ix + 0.5 + PENCIL_GRAIN_JITTER) * cell + radius;
    let ta = 0;
    let tb = 1;
    if (dx !== 0) {
      const u = (colLo - x0) / dx;
      const v = (colHi - x0) / dx;
      ta = Math.max(0, Math.min(u, v));
      tb = Math.min(1, Math.max(u, v));
    }
    if (dx !== 0 ? ta > tb : x0 < colLo || x0 > colHi) {
      // The capsule cannot reach this column; passing it over still spends budget.
      g.skips++;
      if (spent(g)) {
        return;
      }
      continue;
    }
    const ya = y0 + dy * ta;
    const yb = y0 + dy * tb;
    const iyFirst = Math.floor((Math.min(ya, yb) - radius) / cell) - 1;
    const iyLast = Math.floor((Math.max(ya, yb) + radius) / cell) + 1;
    if (!walkable(iyFirst, iyLast, PENCIL_GRAIN_MAX_VISITS)) {
      g.visits = PENCIL_GRAIN_MAX_VISITS;
      return;
    }
    for (let iy = iyFirst; iy <= iyLast; iy++) {
      if (spent(g)) {
        return;
      }
      g.visits++;
      const h = grainHash(ix, iy, JITTER_SEED);
      const cx = (ix + 0.5 + jitterX(h)) * cell;
      const cy = (iy + 0.5 + jitterY(h)) * cell;
      let t = len2 > 0 ? ((cx - x0) * dx + (cy - y0) * dy) / len2 : 0;
      t = t > 0 ? (t < 1 ? t : 1) : 0;
      const ex = x0 + dx * t - cx;
      const ey = y0 + dy * t - cy;
      if (ex * ex + ey * ey > r2 || !decide(g, ix, iy, rendering)) {
        continue;
      }
      g.cells++;
      if (toothAt(ix, iy) < pencilCoverage(p0 + (p1 - p0) * t, t0 + (t1 - t0) * t)) {
        continue;
      }
      if (size < 0) {
        size = polygon();
      }
      if (holeFits(g.poly, size, cx, cy, g.clear)) {
        writeHole(out, cx, cy, g.side, grainTurn(ix, iy));
      }
    }
  }
}

/** Segment j's capsule radius: the smaller of its two end points'. */
function segmentRadius(g: PencilGrain, planes: GrainPlanes, j: number): number {
  return Math.min(capsuleRadius(g, planes, j), capsuleRadius(g, planes, j + 1));
}

/**
 * True when segment j's local polygon is final: its window end `hi` exists, is not the last
 * point and is at least the tail `window` from the end (so point hi is committable). This only
 * becomes true as the stroke grows, never false again.
 */
function settleable(planes: GrainPlanes, hi: number, window: number): boolean {
  const K = planes.K;
  return hi >= 0 && hi <= K - 2 && (planes.krun[K - 1] ?? 0) - (planes.krun[hi] ?? 0) >= window;
}

/**
 * Settles segments in order while their local polygon is final and committed (`committedK`
 * points are stepped into `left`/`right` with `g.kl`/`g.kr` recorded). Called after each commit.
 */
export function settleGrain(
  g: PencilGrain,
  planes: GrainPlanes,
  left: Float64Array,
  right: Float64Array,
  committedK: number,
  window: number,
): void {
  while (g.settled + 1 < planes.K) {
    const j = g.settled;
    const radius = segmentRadius(g, planes, j);
    const reach = segmentReach(g, radius);
    const hi = windowEnd(planes, j, reach);
    if (!settleable(planes, hi, window) || hi >= committedK) {
      return;
    }
    const lo = windowStart(planes, j, reach);
    decideSegment(
      g,
      planes,
      j,
      radius,
      g.holes,
      () => stripPolygon(g, planes, left, right, lo, hi),
      false,
    );
    g.settled++;
  }
}

/** Holes of a render: the settled ones, then the tail's (fresh), and how many are settled. */
export interface GrainRender {
  readonly holes: Float64Array;
  readonly finalHoles: number;
}

function joinHoles(g: PencilGrain, tail: readonly number[]): GrainRender {
  const holes = new Float64Array(g.holes.length + tail.length);
  holes.set(g.holes, 0);
  holes.set(tail, g.holes.length);
  return { holes, finalHoles: g.holes.length / 8 };
}

/**
 * The holes of a rendered body with K ≥ 2: segments from `g.settled` on are decided fresh
 * (settleable ones from the render's side buffers, the rest from the assembled `body`), then
 * their decisions are undone so the next render starts from the settled state.
 */
export function renderGrain(
  g: PencilGrain,
  planes: GrainPlanes,
  left: Float64Array,
  right: Float64Array,
  body: Float64Array,
  leftLen: number,
  endCap: number,
  rightLen: number,
  window: number,
): GrainRender {
  const tail: number[] = [];
  const { visits, cells, skips } = g;
  for (let j = g.settled; j + 1 < planes.K; j++) {
    const radius = segmentRadius(g, planes, j);
    const reach = segmentReach(g, radius);
    const hi = windowEnd(planes, j, reach);
    const lo = windowStart(planes, j, reach);
    const polygon = settleable(planes, hi, window)
      ? () => stripPolygon(g, planes, left, right, lo, hi)
      : () => tailPolygon(g, body, leftLen, endCap, rightLen, lo);
    decideSegment(g, planes, j, radius, tail, polygon, true);
  }
  rollback(g);
  g.visits = visits;
  g.cells = cells;
  g.skips = skips;
  return joinHoles(g, tail);
}

/**
 * The holes of a dot (one kept point) of radius `r` drawn as a 13-gon: cells within
 * `r·cos²(π/13) − ρ·wP(p)/PENCIL_PRESSURE_WIDTH_MIN` of the centre (the 13-gon's traced fill
 * contains the disc of radius r·cos²(π/13), the in-circle of its edge midpoints), decided at
 * the point's pressure and altitude. A dot visits at most `PENCIL_GRAIN_MAX_CELLS` cells (a
 * hand-drawn one visits under a thousand), so it decides at most that many; past that its body
 * is solid graphite. A dot whose lattice box is wider or taller than that, or whose indices are
 * not safe integers (`walkable`), is solid graphite at once: walking it would spend the bound.
 */
export function dotGrain(g: PencilGrain, planes: GrainPlanes, r: number): GrainRender {
  const tail: number[] = [];
  const x = planes.kx[0] ?? 0;
  const y = planes.ky[0] ?? 0;
  const p = planes.kep[0] ?? 0;
  const alt = planes.kalt[0] ?? 0;
  const cos = g.arcCos[1] ?? 1;
  const radius = r * cos * cos - (g.clear * pencilPressureWiden(p)) / PENCIL_PRESSURE_WIDTH_MIN;
  if (radius > 0) {
    const { cell } = g;
    const ixFirst = Math.floor((x - radius) / cell) - 1;
    const ixLast = Math.floor((x + radius) / cell) + 1;
    const iyFirst = Math.floor((y - radius) / cell) - 1;
    const iyLast = Math.floor((y + radius) / cell) + 1;
    if (
      !walkable(ixFirst, ixLast, PENCIL_GRAIN_MAX_CELLS) ||
      !walkable(iyFirst, iyLast, PENCIL_GRAIN_MAX_CELLS)
    ) {
      return joinHoles(g, tail);
    }
    const coverage = pencilCoverage(p, alt);
    const r2 = radius * radius;
    let visits = 0;
    for (let ix = ixFirst; ix <= ixLast; ix++) {
      for (let iy = iyFirst; iy <= iyLast; iy++) {
        if (visits >= PENCIL_GRAIN_MAX_CELLS) {
          return joinHoles(g, tail);
        }
        visits++;
        const h = grainHash(ix, iy, JITTER_SEED);
        const cx = (ix + 0.5 + jitterX(h)) * cell;
        const cy = (iy + 0.5 + jitterY(h)) * cell;
        const ex = cx - x;
        const ey = cy - y;
        if (ex * ex + ey * ey <= r2 && toothAt(ix, iy) >= coverage) {
          writeHole(tail, cx, cy, g.side, grainTurn(ix, iy));
        }
      }
    }
  }
  return joinHoles(g, tail);
}
