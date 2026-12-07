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
  type PenProfile,
} from './pens';
import { HALF_PI, dequantPressure, quantPressure } from './quant';
import { snapPos } from './quant';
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
  core.knx = grow(core.knx);
  core.kny = grow(core.kny);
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
  core.lastT = t;
  core.lastRawX = x;
  core.lastRawY = y;

  const K = core.K;
  if (K > 0 && fx === core.kx[K - 1] && fy === core.ky[K - 1]) {
    core.kep[K - 1] = ep;
    core.knx[K - 1] = nx;
    core.kny[K - 1] = ny;
  } else {
    reserveKept(core);
    core.kx[K] = fx;
    core.ky[K] = fy;
    core.kep[K] = ep;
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
  if (core.K === 1) {
    return Math.max(MIN_RADIUS, penHalfWidth(tool, width, core.kep[k] ?? 0, -ny, nx, nx, ny));
  }
  return penHalfWidth(tool, width, core.kep[k] ?? 0, core.kvx[k] ?? 1, core.kvy[k] ?? 0, nx, ny);
}

function stepPoint(core: InkCore, cur: OutlineCursor, k: number, isLast: boolean): void {
  const total = core.krun[core.K - 1] ?? 0;
  stepOutlinePoint(
    cur,
    core.bufs,
    CAP_TABLES,
    k,
    core.kx[k] ?? 0,
    core.ky[k] ?? 0,
    core.kvx[k] ?? 1,
    core.kvy[k] ?? 0,
    isLast ? 0 : (core.kvx[k + 1] ?? 1),
    isLast ? 0 : (core.kvy[k + 1] ?? 0),
    isLast,
    pointRadius(core, k),
    core.krun[k] ?? 0,
    total,
    core.profile.taperStart,
    core.profile.taperEnd,
    core.profile.endNoise,
    core.minDistance,
  );
}

/** Steps every kept point that is now final into the committed cursor. */
export function coreCommit(core: InkCore): void {
  if (!core.commitsEnabled) {
    return;
  }
  const total = core.krun[core.K - 1] ?? 0;
  while (core.committedK + 1 < core.K && total - (core.krun[core.committedK] ?? 0) >= core.window) {
    stepPoint(core, core.cursor, core.committedK, false);
    core.committedK++;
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
  return { points, full: true, committedLeft: 0, committedRight: 0, left: 0, right: 0, endCap: 0 };
}

function dotRadius(core: InkCore): number {
  const nx = core.knx[0] ?? 1;
  const ny = core.kny[0] ?? 0;
  return Math.max(
    MIN_RADIUS,
    penHalfWidth(core.cfg.tool, core.cfg.width, core.kep[0] ?? 0, -ny, nx, nx, ny),
  );
}

/**
 * The outline of everything added so far. One kept point (or a stroke too short to keep two
 * offset points per side, like upstream's `isVeryShort`) is a dot: a 13-gon for round pens, a
 * chisel rectangle for the highlighter.
 */
export function coreRender(core: InkCore): CoreRender {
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
  const { taperStart, taperEnd, cap } = core.profile;
  const points = assembleOutline(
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
  const committedLeft = core.cursor.leftLen;
  const committedRight = core.cursor.rightLen;
  return {
    points,
    full: core.committedK < 1 || committedLeft < 1 || committedRight < 1,
    committedLeft,
    committedRight,
    left: cur.leftLen,
    right: cur.rightLen,
    endCap: taperEnd > 0 ? 1 : cap === 'round' ? END_CAP_STEPS : 4,
  };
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
    core.knx[s.K - 1] = s.lastNx;
    core.kny[s.K - 1] = s.lastNy;
  }
  core.cursor = { ...s.cursor };
  core.committedK = s.committedK;
  core.commitsEnabled = s.commitsEnabled;
}
