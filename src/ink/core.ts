/**
 * The outline core shared by the live builder, `outlineStroke` and `strokeSpine` (E1). It
 * takes samples already snapped to the codec grid, one at a time, and keeps:
 *
 * 1. the stabiliser (its output snapped to the 1/64 pt grid, its state unsnapped);
 * 2. the effective pressure (measured, simulated or a constant 0.5);
 * 3. the nib direction (explicit, automatic and smoothed, or a default plus twist);
 * 4. the kept points (exact duplicates of the last kept point are merged, the last wins);
 * 5. the committed outline: points further than the tail window from the end are final and
 *    are stepped once into a resumable cursor; the tail is re-stepped on every render.
 *
 * Short strokes (spine shorter than the pen's `shortRange`) blend toward the tap's shape with
 * the weight `shortWeight`; nothing commits until the stroke is past that range, because the
 * blend moves every point. End noise never skips the first point (`min(endNoise, total)`).
 * A tapering pen with only two kept points renders through `twoPointView` (upstream's
 * two-into-five lerp) and does not commit until a third point arrives. See README § Short
 * strokes.
 *
 * Rendering never depends on when commits happened, so streaming equals batch bit for bit.
 */
import { detCos, detSin } from './detmath';
import {
  assembleOutline,
  createCursor,
  createSideBuffers,
  drawDot,
  stepOutlinePoint,
  END_CAP_STEPS,
  type CapTables,
  type OutlineCursor,
  type SideBuffers,
} from './freehand/outline';
import {
  AUTO_NIB_MIN_WEIGHT,
  AUTO_NIB_TAU_MS,
  MIN_RADIUS,
  calligraphyToPageRadians,
  nibAngleFor,
  penHalfWidth,
  penProfile,
  tapHalfWidth,
  type PenProfile,
} from './pens';
import { HALF_PI, dequantPressure, quantPressure } from './quant';
import { snapPos } from './quant';
import {
  createGrain,
  dotGrain,
  renderGrain,
  reserveGrain,
  settleGrain,
  type PencilGrain,
} from './pencil';
import {
  MIN_DT_MS,
  createStabilizerState,
  stabilizerParams,
  stepStabilizer,
  type StabilizerParams,
  type StabilizerState,
} from './stabilizer';
import { TOOL, type PressureMode, type ToolCode } from './types';

/** Simulated pressure at rest and at the first sample. */
export const SIM_PRESSURE_START = 0.5;
/** Simulated pressure of a slow stroke. */
export const SIM_PRESSURE_SLOW = 0.65;
/** How much thinner the simulated pressure gets at full speed (0.65 → 0.35). */
export const SIM_PRESSURE_DROP = 0.3;
/** Speed at which the simulated pressure bottoms out (pt/ms, i.e. 500 pt/s). */
export const SIM_FULL_SPEED = 0.5;
/** Time constant of the simulated pressure's exponential smoothing (ms). */
export const SIM_TAU_MS = 20;

function turnTable(
  steps: number,
  divisions: number,
  scale: number,
): readonly (readonly number[])[] {
  const cos: number[] = [];
  const sin: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const a = (scale * Math.PI * k) / divisions;
    cos.push(detCos(a));
    sin.push(detSin(a));
  }
  return [Object.freeze(cos), Object.freeze(sin)];
}

const ARC = turnTable(13, 13, 1);
const END = turnTable(END_CAP_STEPS, 10, 1);
const DOT = turnTable(13, 13, 2);

/** Rotation tables for the vendored outline (deterministic sines of exact multiples of π). */
export const CAP_TABLES: CapTables = Object.freeze({
  arcCos: ARC[0] ?? [],
  arcSin: ARC[1] ?? [],
  endCos: END[0] ?? [],
  endSin: END[1] ?? [],
  dotCos: DOT[0] ?? [],
  dotSin: DOT[1] ?? [],
});

/** What the core needs to know about a stroke. */
export interface CoreConfig {
  readonly tool: ToolCode;
  /** Base width, already rounded to f32. */
  readonly width: number;
  readonly stabiliser: number;
  readonly nibAngle: number | 'auto';
  readonly pressureMode: PressureMode;
  /** True when samples carry altitude and azimuth. */
  readonly hasAngles: boolean;
  /** Record per-sample spine values (for `strokeSpine`). */
  readonly trackSamples: boolean;
  /**
   * False leaves a pencil core without its grain: it keeps the same spine but renders no
   * holes. `spineCore` (read by `strokeSpine`, and so by `strokeBounds`) passes false, because
   * the grain never changes the centreline and its hole work would be thrown away. Default true.
   */
  readonly grain?: boolean;
}

/** Mutable core state. Treat as opaque outside `core.ts` and the builder. */
export interface InkCore {
  readonly cfg: CoreConfig;
  readonly profile: PenProfile;
  readonly params: StabilizerParams;
  /** perfect-freehand's `minDistance`: (width × smoothing)². */
  readonly minDistance: number;
  /** Tail window (pt of length): points at least this far from the end are final. */
  readonly window: number;
  readonly explicitNx: number;
  readonly explicitNy: number;
  filter: StabilizerState;
  n: number;
  lastT: number;
  lastRawX: number;
  lastRawY: number;
  sim: number;
  nibSx: number;
  nibSy: number;
  K: number;
  kx: Float64Array;
  ky: Float64Array;
  krun: Float64Array;
  kvx: Float64Array;
  kvy: Float64Array;
  kep: Float64Array;
  /** Altitude per kept point (radians; π/2 for samples without angle planes). */
  kalt: Float64Array;
  knx: Float64Array;
  kny: Float64Array;
  sx: Float64Array;
  sy: Float64Array;
  sep: Float64Array;
  sk: Float64Array;
  cursor: OutlineCursor;
  readonly bufs: SideBuffers;
  committedK: number;
  commitsEnabled: boolean;
  /**
   * The pencil's grain state (`pencil.ts`); null for every other tool, for `grain: false`, and
   * for a pencil wider than `PENCIL_GRAIN_MAX_WIDTH_PT` (a solid body, `createGrain`).
   */
  readonly grain: PencilGrain | null;
}

/** The tail window of a pen: max(end noise, end taper), in pt along the stroke. */
export function tailWindow(profile: PenProfile): number {
  return Math.max(profile.endNoise, profile.taperEnd);
}

const KEPT_INITIAL = 64;

/** A fresh core. `commitsEnabled` starts true. */
export function createCore(cfg: CoreConfig): InkCore {
  const profile = penProfile(cfg.tool, cfg.width);
  const explicit = cfg.nibAngle === 'auto' ? 0 : calligraphyToPageRadians(cfg.nibAngle);
  const cap = cfg.trackSamples ? KEPT_INITIAL : 0;
  return {
    cfg,
    profile,
    params: stabilizerParams(cfg.stabiliser),
    minDistance: (cfg.width * profile.smoothing) ** 2,
    window: tailWindow(profile),
    explicitNx: detCos(explicit),
    explicitNy: detSin(explicit),
    filter: createStabilizerState(),
    n: 0,
    lastT: 0,
    lastRawX: 0,
    lastRawY: 0,
    sim: SIM_PRESSURE_START,
    nibSx: 0,
    nibSy: 0,
    K: 0,
    kx: new Float64Array(KEPT_INITIAL),
    ky: new Float64Array(KEPT_INITIAL),
    krun: new Float64Array(KEPT_INITIAL),
    kvx: new Float64Array(KEPT_INITIAL),
    kvy: new Float64Array(KEPT_INITIAL),
    kep: new Float64Array(KEPT_INITIAL),
    kalt: new Float64Array(KEPT_INITIAL),
    knx: new Float64Array(KEPT_INITIAL),
    kny: new Float64Array(KEPT_INITIAL),
    sx: new Float64Array(cap),
    sy: new Float64Array(cap),
    sep: new Float64Array(cap),
    sk: new Float64Array(cap),
    cursor: createCursor(),
    bufs: createSideBuffers(),
    committedK: 0,
    commitsEnabled: true,
    grain:
      cfg.tool === TOOL.pencil && cfg.grain !== false
        ? createGrain(
            cfg.width,
            profile.smoothing,
            CAP_TABLES.arcCos,
            CAP_TABLES.arcSin,
            KEPT_INITIAL,
          )
        : null,
  };
}

function grow(a: Float64Array): Float64Array {
  const next = new Float64Array(Math.max(KEPT_INITIAL, a.length * 2));
  next.set(a);
  return next;
}

function reserveKept(core: InkCore): void {
  if (core.K < core.kx.length) {
    return;
  }
  core.kx = grow(core.kx);
  core.ky = grow(core.ky);
  core.krun = grow(core.krun);
  core.kvx = grow(core.kvx);
  core.kvy = grow(core.kvy);
  core.kep = grow(core.kep);
  core.kalt = grow(core.kalt);
  core.knx = grow(core.knx);
  core.kny = grow(core.kny);
  if (core.grain !== null) {
    reserveGrain(core.grain, core.kx.length);
  }
}

function reserveTracked(core: InkCore): void {
  if (core.n < core.sx.length) {
    return;
  }
  core.sx = grow(core.sx);
  core.sy = grow(core.sy);
  core.sep = grow(core.sep);
  core.sk = grow(core.sk);
}

/** The nib unit vector for one sample (y-down page coordinates). */
function nibVector(
  core: InkCore,
  dt: number,
  alt: number,
  az: number,
  tw: number,
): [number, number] {
  const { tool, nibAngle, hasAngles } = core.cfg;
  if (nibAngle !== 'auto') {
    return [core.explicitNx, core.explicitNy];
  }
  if (tool === TOOL.fountain && hasAngles) {
    const theta = az + HALF_PI + tw;
    const weight = detCos(alt);
    const lambda = core.n === 0 ? 0 : AUTO_NIB_TAU_MS / (AUTO_NIB_TAU_MS + dt);
    core.nibSx = lambda * core.nibSx + weight * detCos(2 * theta);
    core.nibSy = lambda * core.nibSy + weight * detSin(2 * theta);
    const m = Math.sqrt(core.nibSx * core.nibSx + core.nibSy * core.nibSy);
    if (!(m >= AUTO_NIB_MIN_WEIGHT)) {
      return [detCos(theta), detSin(theta)];
    }
    const c = core.nibSx / m;
    const s = core.nibSy / m;
    const nx = Math.sqrt(Math.max(0, (1 + c) / 2));
    const ny = Math.sqrt(Math.max(0, (1 - c) / 2));
    return [nx, s >= 0 ? ny : -ny];
  }
  if (tool === TOOL.fountain || tool === TOOL.highlighter) {
    const theta = nibAngleFor(tool, 'auto', undefined, tw);
    return [detCos(theta), detSin(theta)];
  }
  return [1, 0];
}

/**
 * Adds one grid-snapped sample: position (pt), time (ms from the first sample, non-decreasing),
 * pressure (ignored unless measured), altitude and azimuth (ignored without angle planes) and
 * twist (radians, 0 when absent).
 */
export function coreAdd(
  core: InkCore,
  x: number,
  y: number,
  t: number,
  pressure: number,
  altitude: number,
  azimuth: number,
  twist: number,
): void {
  const first = core.n === 0;
  const dt = first ? 0 : t - core.lastT > 0 ? t - core.lastT : MIN_DT_MS;
  stepStabilizer(core.filter, core.params, x, y, t);
  const fx = snapPos(core.filter.x);
  const fy = snapPos(core.filter.y);

  let ep: number;
  switch (core.cfg.pressureMode) {
    case 'measured':
      ep = pressure;
      break;
    case 'none':
      ep = 0.5;
      break;
    default: {
      if (!first) {
        const dx = x - core.lastRawX;
        const dy = y - core.lastRawY;
        const speed = Math.sqrt(dx * dx + dy * dy) / dt;
        const target = SIM_PRESSURE_SLOW - SIM_PRESSURE_DROP * Math.min(1, speed / SIM_FULL_SPEED);
        core.sim += (dt / (dt + SIM_TAU_MS)) * (target - core.sim);
      }
      ep = dequantPressure(quantPressure(core.sim));
    }
  }

  const [nx, ny] = nibVector(core, dt, altitude, azimuth, twist);
  // B1a Issue 3 rule: samples without angle planes are upright.
  const alt = core.cfg.hasAngles ? altitude : HALF_PI;
  core.lastT = t;
  core.lastRawX = x;
  core.lastRawY = y;

  const K = core.K;
  if (K > 0 && fx === core.kx[K - 1] && fy === core.ky[K - 1]) {
    core.kep[K - 1] = ep;
    core.kalt[K - 1] = alt;
    core.knx[K - 1] = nx;
    core.kny[K - 1] = ny;
  } else {
    reserveKept(core);
    core.kx[K] = fx;
    core.ky[K] = fy;
    core.kep[K] = ep;
    core.kalt[K] = alt;
    core.knx[K] = nx;
    core.kny[K] = ny;
    if (K === 0) {
      core.krun[0] = 0;
      core.kvx[0] = 1;
      core.kvy[0] = 0;
    } else {
      const dx = (core.kx[K - 1] ?? 0) - fx;
      const dy = (core.ky[K - 1] ?? 0) - fy;
      const len = Math.sqrt(dx * dx + dy * dy);
      core.krun[K] = (core.krun[K - 1] ?? 0) + len;
      core.kvx[K] = dx / len;
      core.kvy[K] = dy / len;
      if (K === 1) {
        core.kvx[0] = core.kvx[1] ?? 1;
        core.kvy[0] = core.kvy[1] ?? 0;
      }
    }
    core.K = K + 1;
  }

  if (core.cfg.trackSamples) {
    reserveTracked(core);
    core.sx[core.n] = fx;
    core.sy[core.n] = fy;
    core.sep[core.n] = ep;
    core.sk[core.n] = core.K - 1;
  }
  core.n++;
  coreCommit(core);
}

/** The untapered half-width of kept point `k` (point 0 uses point 1's direction). */
export function pointRadius(core: InkCore, k: number): number {
  const { tool, width } = core.cfg;
  const nx = core.knx[k] ?? 1;
  const ny = core.kny[k] ?? 0;
  const p = core.kep[k] ?? 0;
  const alt = core.kalt[k] ?? HALF_PI;
  if (core.K === 1) {
    return Math.max(MIN_RADIUS, penHalfWidth(tool, width, p, -ny, nx, nx, ny, alt));
  }
  return penHalfWidth(tool, width, p, core.kvx[k] ?? 1, core.kvy[k] ?? 0, nx, ny, alt);
}

/**
 * The short-stroke weight σ of a stroke whose kept spine is `total` pt long: `1 − total /
 * shortRange` below the pen's short range, 0 from there on (and for pens without one). At
 * σ = 1 (a vanishing stroke) the outline is the tap swept along the spine; at σ = 0 it is the
 * regular outline, unchanged.
 */
export function shortWeight(profile: PenProfile, total: number): number {
  return total < profile.shortRange ? 1 - total / profile.shortRange : 0;
}

/** Upstream's taper strength (the easings of `freehand/outline.ts`), min of start and end. */
function taperStrength(run: number, total: number, taperStart: number, taperEnd: number): number {
  let start = 1;
  if (run < taperStart) {
    const t = run / taperStart;
    start = t * (2 - t);
  }
  let end = 1;
  if (total - run < taperEnd) {
    const u = (total - run) / taperEnd - 1;
    end = u * u * u + 1;
  }
  return Math.min(start, end);
}

/**
 * Steps kept point `k`. While the stroke is short (σ > 0) the half-width moves toward the
 * tap's (`tapHalfWidth`) by σ and the taper strength is lifted to at least σ (the caller then
 * draws round caps instead of tapers); at σ = 0 this is upstream's step exactly.
 */
function stepPoint(core: InkCore, cur: OutlineCursor, k: number, isLast: boolean): void {
  const total = core.krun[core.K - 1] ?? 0;
  const run = core.krun[k] ?? 0;
  const { profile } = core;
  const sigma = shortWeight(profile, total);
  let radius = pointRadius(core, k);
  let taperStart = profile.taperStart;
  let taperEnd = profile.taperEnd;
  if (sigma > 0) {
    const tap = tapHalfWidth(
      core.cfg.tool,
      core.cfg.width,
      core.kep[k] ?? 0,
      core.kvx[k] ?? 1,
      core.kvy[k] ?? 0,
      core.knx[k] ?? 1,
      core.kny[k] ?? 0,
      core.kalt[k] ?? HALF_PI,
    );
    radius += sigma * (tap - radius);
    if (taperStart > 0 || taperEnd > 0) {
      radius *= sigma + (1 - sigma) * taperStrength(run, total, taperStart, taperEnd);
      taperStart = 0;
      taperEnd = 0;
    }
  }
  // Reference direction (HF4a): back to the latest point at least a radius behind, but not past
  // the last corner cap.
  const px = core.kx[k] ?? 0;
  const py = core.ky[k] ?? 0;
  let rvx = core.kvx[k] ?? 1;
  let rvy = core.kvy[k] ?? 0;
  if (k > 0) {
    const lo = Math.max(0, cur.capI);
    const krun = core.krun;
    // The latest j in [lo, k - 1] with run - krun[j] >= radius, else lo (krun strictly increases):
    // gallop back from k - 1, then bisect, so slow dense input costs O(log n), not O(n), per point.
    let j = k - 1;
    if (j > lo && run - (krun[j] ?? 0) < radius) {
      let hi = j;
      let step = 1;
      let a = hi - step;
      while (a > lo && run - (krun[a] ?? 0) < radius) {
        hi = a;
        step *= 2;
        a = hi - step;
      }
      if (a < lo) a = lo;
      while (hi - a > 1) {
        const m = (a + hi) >> 1;
        if (run - (krun[m] ?? 0) < radius) hi = m;
        else a = m;
      }
      j = a;
    }
    if (j >= lo) {
      const dx = (core.kx[j] ?? 0) - px;
      const dy = (core.ky[j] ?? 0) - py;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len > 0) {
        rvx = dx / len;
        rvy = dy / len;
      }
    }
  }
  stepOutlinePoint(
    cur,
    core.bufs,
    CAP_TABLES,
    k,
    px,
    py,
    core.kvx[k] ?? 1,
    core.kvy[k] ?? 0,
    isLast ? 0 : (core.kvx[k + 1] ?? 1),
    isLast ? 0 : (core.kvy[k + 1] ?? 0),
    rvx,
    rvy,
    isLast,
    radius,
    run,
    total,
    taperStart,
    taperEnd,
    // Never skips point 0: below the end-noise length the stroke keeps its two end points.
    Math.min(profile.endNoise, total),
    // Change 13 (HF4a, `freehand/outline.ts`): a side skips points closer than the radius at
    // most. Not on the fountain and the highlighter, whose radius follows the direction of each
    // dense, noisy kept point: upstream's wider spacing evens out those jumps.
    core.cfg.tool === TOOL.fountain || core.cfg.tool === TOOL.highlighter
      ? core.minDistance
      : Math.min(core.minDistance, radius * radius),
  );
  if (core.grain !== null) {
    core.grain.kl[k] = cur.leftLen;
    core.grain.kr[k] = cur.rightLen;
  }
}

/**
 * Steps every kept point that is now final into the committed cursor. Nothing is final while
 * the stroke is shorter than the pen's short range. A pencil then settles the grain of every
 * segment whose local polygon is final (`settleGrain`).
 */
export function coreCommit(core: InkCore): void {
  const total = core.krun[core.K - 1] ?? 0;
  if (
    !core.commitsEnabled ||
    total < core.profile.shortRange ||
    (core.K < 3 && tapers(core.profile))
  ) {
    return;
  }
  while (core.committedK + 1 < core.K && total - (core.krun[core.committedK] ?? 0) >= core.window) {
    stepPoint(core, core.cursor, core.committedK, false);
    core.committedK++;
  }
  if (core.grain !== null) {
    settleGrain(core.grain, core, core.bufs.left, core.bufs.right, core.committedK, core.window);
  }
}

/** A rendered outline plus the bookkeeping `dirtyBounds` needs. */
export interface CoreRender {
  /** x, y pairs (empty for no samples). */
  readonly points: Float64Array;
  /** True when every vertex may still change (a dot, or the start is not final yet). */
  readonly full: boolean;
  /** Committed left and right side lengths (vertices). */
  readonly committedLeft: number;
  readonly committedRight: number;
  /** Final left and right side lengths and the end-cap vertex count. */
  readonly left: number;
  readonly right: number;
  readonly endCap: number;
  /** Pencil grain hole quads (4 vertices, 8 numbers each; empty for other tools). */
  readonly holes: Float64Array;
  /** How many leading hole quads are settled (never change as the stroke grows). */
  readonly finalHoles: number;
}

const EMPTY_POINTS = new Float64Array(0);

function chiselDot(core: InkCore, k: number): Float64Array {
  const x = core.kx[k] ?? 0;
  const y = core.ky[k] ?? 0;
  const nx = core.knx[k] ?? 1;
  const ny = core.kny[k] ?? 0;
  const w = core.cfg.width;
  const hx = (nx * w) / 2;
  const hy = (ny * w) / 2;
  const sx = (-ny * w) / 6;
  const sy = (nx * w) / 6;
  const corners = [
    x + hx + sx,
    y + hy + sy,
    x - hx + sx,
    y - hy + sy,
    x - hx - sx,
    y - hy - sy,
    x + hx - sx,
    y + hy - sy,
  ];
  const out = new Float64Array(24);
  for (let i = 0; i < 4; i++) {
    const ax = corners[i * 2] ?? 0;
    const ay = corners[i * 2 + 1] ?? 0;
    const bx = corners[((i + 1) % 4) * 2] ?? 0;
    const by = corners[((i + 1) % 4) * 2 + 1] ?? 0;
    out[i * 6] = ax;
    out[i * 6 + 1] = ay;
    out[i * 6 + 2] = ax + (bx - ax) * 0.01;
    out[i * 6 + 3] = ay + (by - ay) * 0.01;
    out[i * 6 + 4] = ax + (bx - ax) * 0.99;
    out[i * 6 + 5] = ay + (by - ay) * 0.99;
  }
  return out;
}

function dotRender(core: InkCore): CoreRender {
  const points =
    core.cfg.tool === TOOL.highlighter
      ? chiselDot(core, 0)
      : drawDot(CAP_TABLES, core.kx[0] ?? 0, core.ky[0] ?? 0, dotRadius(core));
  const grain = core.grain === null ? NO_GRAIN : dotGrain(core.grain, core, dotRadius(core));
  return {
    points,
    full: true,
    committedLeft: 0,
    committedRight: 0,
    left: 0,
    right: 0,
    endCap: 0,
    holes: grain.holes,
    finalHoles: grain.finalHoles,
  };
}

const NO_GRAIN = Object.freeze({ holes: EMPTY_POINTS, finalHoles: 0 });

function dotRadius(core: InkCore): number {
  const nx = core.knx[0] ?? 1;
  const ny = core.kny[0] ?? 0;
  return Math.max(
    MIN_RADIUS,
    penHalfWidth(
      core.cfg.tool,
      core.cfg.width,
      core.kep[0] ?? 0,
      -ny,
      nx,
      nx,
      ny,
      core.kalt[0] ?? HALF_PI,
    ),
  );
}

/** True for pens whose outline tapers (the fountain). */
function tapers(profile: PenProfile): boolean {
  return profile.taperStart > 0 || profile.taperEnd > 0;
}

/** Points of the two-point view: upstream's `getStrokePoints` lerps 2 points into 5. */
const TWO_POINT_VIEW = 5;

/**
 * A tapered two-point stroke as upstream draws it: `getStrokePoints` turns two input points
 * into five (lerps at i/4), so the middle of a quick flick keeps its width instead of both
 * tapers meeting at zero. Pressure is lerped as upstream does; the nib (our addition) is the
 * nearer end's. Only rendered (nothing commits while a tapered stroke has two kept points).
 */
function twoPointView(core: InkCore): InkCore {
  const n = TWO_POINT_VIEW;
  const kx = new Float64Array(n);
  const ky = new Float64Array(n);
  const krun = new Float64Array(n);
  const kvx = new Float64Array(n);
  const kvy = new Float64Array(n);
  const kep = new Float64Array(n);
  const kalt = new Float64Array(n);
  const knx = new Float64Array(n);
  const kny = new Float64Array(n);
  const x0 = core.kx[0] ?? 0;
  const y0 = core.ky[0] ?? 0;
  const x1 = core.kx[1] ?? 0;
  const y1 = core.ky[1] ?? 0;
  const p0 = core.kep[0] ?? 0;
  const p1 = core.kep[1] ?? 0;
  const total = core.krun[1] ?? 0;
  const last = n - 1;
  for (let i = 0; i < n; i++) {
    const f = i / last;
    kx[i] = i === last ? x1 : x0 + (x1 - x0) * f;
    ky[i] = i === last ? y1 : y0 + (y1 - y0) * f;
    krun[i] = i === last ? total : total * f;
    kvx[i] = core.kvx[1] ?? 1;
    kvy[i] = core.kvy[1] ?? 0;
    kep[i] = i === last ? p1 : p0 + (p1 - p0) * f;
    const end = i * 2 < last ? 0 : 1;
    kalt[i] = core.kalt[end] ?? HALF_PI;
    knx[i] = core.knx[end] ?? 1;
    kny[i] = core.kny[end] ?? 0;
  }
  return {
    ...core,
    K: n,
    kx,
    ky,
    krun,
    kvx,
    kvy,
    kep,
    kalt,
    knx,
    kny,
    cursor: createCursor(),
    committedK: 0,
  };
}

/**
 * The outline of everything added so far. One kept point (or a stroke too short to keep two
 * offset points per side, like upstream's `isVeryShort`) is a dot: a 13-gon for round pens, a
 * chisel rectangle for the highlighter. A tapered two-point stroke renders through
 * `twoPointView`.
 */
export function coreRender(core: InkCore): CoreRender {
  if (core.K === 2 && tapers(core.profile)) {
    return renderKept(twoPointView(core));
  }
  return renderKept(core);
}

function renderKept(core: InkCore): CoreRender {
  const K = core.K;
  if (K === 0) {
    return {
      points: EMPTY_POINTS,
      full: true,
      committedLeft: 0,
      committedRight: 0,
      left: 0,
      right: 0,
      endCap: 0,
      holes: EMPTY_POINTS,
      finalHoles: 0,
    };
  }
  if (K === 1) {
    return dotRender(core);
  }
  const cur: OutlineCursor = { ...core.cursor };
  for (let k = core.committedK; k < K; k++) {
    stepPoint(core, cur, k, k === K - 1);
  }
  if (cur.leftLen <= 1 || cur.rightLen <= 1) {
    return dotRender(core);
  }
  const { cap } = core.profile;
  const sigma = shortWeight(core.profile, core.krun[K - 1] ?? 0);
  // A short stroke has the tap's ends: round caps instead of tapers, chisel ends for flat caps.
  const taperStart = sigma > 0 ? 0 : core.profile.taperStart;
  const taperEnd = sigma > 0 ? 0 : core.profile.taperEnd;
  let points = assembleOutline(
    cur,
    core.bufs,
    CAP_TABLES,
    { roundCaps: cap === 'round', taperStart, taperEnd },
    core.kx[0] ?? 0,
    core.ky[0] ?? 0,
    core.kx[K - 1] ?? 0,
    core.ky[K - 1] ?? 0,
    core.kvx[K - 1] ?? 1,
    core.kvy[K - 1] ?? 0,
  );
  let endCap = taperEnd > 0 ? 1 : cap === 'round' ? END_CAP_STEPS : 4;
  if (sigma > 0 && cap === 'flat') {
    points = chiselEnds(core, cur, points, sigma);
    endCap = CHISEL_END_VERTICES;
  }
  const committedLeft = core.cursor.leftLen;
  const committedRight = core.cursor.rightLen;
  const grain =
    core.grain === null
      ? NO_GRAIN
      : renderGrain(
          core.grain,
          core,
          core.bufs.left,
          core.bufs.right,
          points,
          cur.leftLen,
          endCap,
          cur.rightLen,
          core.window,
        );
  return {
    points,
    // Two committed vertices per side keep every changed curve off the start cap.
    full: core.committedK < 1 || committedLeft < 2 || committedRight < 2,
    committedLeft,
    committedRight,
    left: cur.leftLen,
    right: cur.rightLen,
    endCap,
    holes: grain.holes,
    finalHoles: grain.finalHoles,
  };
}

/** Key points of one chisel end: side, half-chisel (crossing, 2 corners, crossing), side. */
const CHISEL_END_KEYS = 6;
/** Vertices of one chisel end: the key points, each edge with near-corner points (sharp). */
const CHISEL_END_VERTICES = CHISEL_END_KEYS + (CHISEL_END_KEYS - 1) * 2;

/**
 * Writes one chisel end at `o`: the chain from P + d·r to P − d·r (d unit) around the half of
 * the highlighter tap's chisel parallelogram on the outward side `u` (corners with a positive
 * reach along u, and the two points where its boundary crosses the cap line), each pushed out
 * along u by σ × its reach. At σ = 1 the two ends of a stroke of length → 0 together are the
 * tap's whole parallelogram; at σ = 0 the chain lies on the flat cap's line.
 */
function chiselEnd(
  out: Float64Array,
  o: number,
  core: InkCore,
  k: number,
  px: number,
  py: number,
  ux: number,
  uy: number,
  dx: number,
  dy: number,
  r: number,
  sigma: number,
): void {
  const w = core.cfg.width;
  const nx = core.knx[k] ?? 1;
  const ny = core.kny[k] ?? 0;
  // The chisel's corners in cycle order, as in `chiselDot`: ±(w/2)·nib ± (w/6)·perp(nib),
  // as (reach along u, offset along d).
  const hx = (nx * w) / 2;
  const hy = (ny * w) / 2;
  const sx = (-ny * w) / 6;
  const sy = (nx * w) / 6;
  const qa: number[] = [];
  const qb: number[] = [];
  for (const [cx, cy] of [
    [hx + sx, hy + sy],
    [-hx + sx, -hy + sy],
    [-hx - sx, -hy - sy],
    [hx - sx, hy - sy],
  ] as const) {
    qa.push(cx * ux + cy * uy);
    qb.push(cx * dx + cy * dy);
  }
  const a = (i: number): number => qa[(i + 4) % 4] ?? 0;
  const b = (i: number): number => qb[(i + 4) % 4] ?? 0;
  // The run of corners with a > 0 (1 or 2, contiguous: the parallelogram is convex and
  // centred on P). Start it right after a corner with a <= 0.
  let first = -1;
  for (let i = 0; i < 4; i++) {
    if (a(i) > 0 && !(a(i - 1) > 0)) {
      first = i;
    }
  }
  const keys: number[] = [];
  if (first < 0) {
    // u is degenerate: no reach, the end stays on the cap line.
    for (let i = 0; i < 4; i++) keys.push(0, 0);
  } else {
    const last = a(first + 1) > 0 ? first + 1 : first;
    const cross = (i: number, j: number): void => {
      // The point on edge i → j where a = 0 (a(i) <= 0 < a(j) or the reverse).
      const t = a(i) === a(j) ? 0 : a(i) / (a(i) - a(j));
      keys.push(0, b(i) + (b(j) - b(i)) * t);
    };
    cross(first - 1, first);
    keys.push(a(first), b(first), a(last), b(last));
    cross(last, last + 1);
    if ((keys[1] ?? 0) < (keys[7] ?? 0)) {
      // Walk from the +d side to the −d side.
      for (let i = 0; i < 2; i++) {
        const j = 3 - i;
        const ta = keys[i * 2] ?? 0;
        const tb = keys[i * 2 + 1] ?? 0;
        keys[i * 2] = keys[j * 2] ?? 0;
        keys[i * 2 + 1] = keys[j * 2 + 1] ?? 0;
        keys[j * 2] = ta;
        keys[j * 2 + 1] = tb;
      }
    }
  }
  const chain: number[] = [px + dx * r, py + dy * r];
  for (let i = 0; i < 4; i++) {
    const reach = sigma * (keys[i * 2] ?? 0);
    const across = Math.max(-r, Math.min(r, keys[i * 2 + 1] ?? 0));
    chain.push(px + dx * across + ux * reach, py + dy * across + uy * reach);
  }
  chain.push(px - dx * r, py - dy * r);
  let at = o;
  for (let i = 0; i < CHISEL_END_KEYS; i++) {
    const ax = chain[i * 2] ?? 0;
    const ay = chain[i * 2 + 1] ?? 0;
    out[at++] = ax;
    out[at++] = ay;
    if (i + 1 < CHISEL_END_KEYS) {
      const bx = chain[i * 2 + 2] ?? 0;
      const by = chain[i * 2 + 3] ?? 0;
      out[at++] = ax + (bx - ax) * 0.01;
      out[at++] = ay + (by - ay) * 0.01;
      out[at++] = ax + (bx - ax) * 0.99;
      out[at++] = ay + (by - ay) * 0.99;
    }
  }
}

/**
 * Replaces a short highlighter outline's flat caps (4 vertices each, as `assembleOutline`
 * draws them) with chisel ends, so a short flick keeps the chisel tap's extent.
 */
function chiselEnds(
  core: InkCore,
  cur: OutlineCursor,
  flat: Float64Array,
  sigma: number,
): Float64Array {
  const L = cur.leftLen;
  const R = cur.rightLen;
  const E = CHISEL_END_VERTICES;
  const out = new Float64Array((L + E + R + E) * 2);
  out.set(flat.subarray(0, L * 2), 0);
  out.set(flat.subarray((L + 4) * 2, (L + 4 + R) * 2), (L + E) * 2);
  const K = core.K;
  // End: from the left side (+d) to the right side (−d), pushed out along −lastVector.
  const lvx = core.kvx[K - 1] ?? 1;
  const lvy = core.kvy[K - 1] ?? 0;
  chiselEnd(
    out,
    L * 2,
    core,
    K - 1,
    core.kx[K - 1] ?? 0,
    core.ky[K - 1] ?? 0,
    -lvx,
    -lvy,
    -lvy,
    lvx,
    cur.radius,
    sigma,
  );
  // Start: from the right side to the left side (as the flat start cap), pushed out along
  // the first vector.
  const cx = (core.bufs.left[0] ?? 0) - (core.bufs.right[0] ?? 0);
  const cy = (core.bufs.left[1] ?? 0) - (core.bufs.right[1] ?? 0);
  const c = Math.sqrt(cx * cx + cy * cy);
  chiselEnd(
    out,
    (L + E + R) * 2,
    core,
    0,
    core.kx[0] ?? 0,
    core.ky[0] ?? 0,
    core.kvx[0] ?? 1,
    core.kvy[0] ?? 0,
    c > 0 ? -cx / c : 0,
    c > 0 ? -cy / c : 0,
    c / 2,
    sigma,
  );
  return out;
}

/** The scalar state `peek` must restore (buffers beyond the committed lengths may be overwritten). */
export interface CoreSnapshot {
  readonly filter: StabilizerState;
  readonly n: number;
  readonly lastT: number;
  readonly lastRawX: number;
  readonly lastRawY: number;
  readonly sim: number;
  readonly nibSx: number;
  readonly nibSy: number;
  readonly K: number;
  readonly lastEp: number;
  readonly lastAlt: number;
  readonly lastNx: number;
  readonly lastNy: number;
  readonly cursor: OutlineCursor;
  readonly committedK: number;
  readonly commitsEnabled: boolean;
}

/** Captures the state `coreRestore` puts back. */
export function coreSnapshot(core: InkCore): CoreSnapshot {
  const last = core.K - 1;
  return {
    filter: { ...core.filter },
    n: core.n,
    lastT: core.lastT,
    lastRawX: core.lastRawX,
    lastRawY: core.lastRawY,
    sim: core.sim,
    nibSx: core.nibSx,
    nibSy: core.nibSy,
    K: core.K,
    lastEp: core.kep[last] ?? 0,
    lastAlt: core.kalt[last] ?? HALF_PI,
    lastNx: core.knx[last] ?? 0,
    lastNy: core.kny[last] ?? 0,
    cursor: { ...core.cursor },
    committedK: core.committedK,
    commitsEnabled: core.commitsEnabled,
  };
}

/** Restores a snapshot taken on the same core (tracking must be off). */
export function coreRestore(core: InkCore, s: CoreSnapshot): void {
  core.filter = { ...s.filter };
  core.n = s.n;
  core.lastT = s.lastT;
  core.lastRawX = s.lastRawX;
  core.lastRawY = s.lastRawY;
  core.sim = s.sim;
  core.nibSx = s.nibSx;
  core.nibSy = s.nibSy;
  core.K = s.K;
  if (s.K > 0) {
    core.kep[s.K - 1] = s.lastEp;
    core.kalt[s.K - 1] = s.lastAlt;
    core.knx[s.K - 1] = s.lastNx;
    core.kny[s.K - 1] = s.lastNy;
  }
  core.cursor = { ...s.cursor };
  core.committedK = s.committedK;
  core.commitsEnabled = s.commitsEnabled;
}
