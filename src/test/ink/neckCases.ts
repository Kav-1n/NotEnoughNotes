/**
 * The HF4a stroke matrix: a steep stem, a 150° round turn and a second leg, written at a given
 * speed and sample rate with tremor, Gaussian noise and optionally whole CSS px coordinates
 * (rounded at the zoom, as a browser that reports integer client coordinates would), fed to the
 * real builder in 60 Hz batches, and measured with `neck.ts` at dpr 2.
 */
import { createOutlineBuilder, type FinishedStroke } from '@/ink/builder';
import { pointRadius } from '@/ink/core';
import { spineCore, strokeSpine, type Outline } from '@/ink/outline';
import { penProfile } from '@/ink/pens';
import type { PointerReading } from '@/ink/sample';
import { TOOL, type StrokeData, type ToolCode } from '@/ink/types';
import { HLC, style } from './fixtures';
import { CoverageField, crossSections, enclosedHoles, gaps, missingInk, rng } from './neck';
import { bodyOutline } from './raster';

/** Device pixels per CSS px on Kavin's iPad Air (and every current iPad). */
export const DPR = 2;
/** Altitude of a pen held at 50° (radians). */
export const ALT50 = (50 * Math.PI) / 180;

export interface NeckCase {
  readonly tool: ToolCode;
  readonly width: number;
  /** Page zoom (CSS px per pt). */
  readonly zoom: number;
  /** pt/s along the path. */
  readonly speed: number;
  /** Tremor amplitude (pt): A·sin(2π·9.3 Hz·t) in x, A·sin(2π·11.1 Hz·t) in y. */
  readonly amp: number;
  /** Whole CSS px coordinates (rounded at `zoom` against a random sub-pixel page origin). */
  readonly whole: boolean;
  /** Sample rate (Hz); readings arrive in 60 Hz batches. */
  readonly hz: number;
  readonly stabiliser: number;
  readonly seed: number;
  /** Gaussian position noise σ (pt) before any rounding; default 0.05. */
  readonly noise?: number;
}

interface Path {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly ds: number;
  readonly total: number;
}

/** Integrates pieces of (length, turn in degrees) from (x0, y0) at heading `deg0` (y down). */
function pathTable(
  pieces: readonly (readonly [number, number])[],
  x0: number,
  y0: number,
  deg0: number,
  ds = 0.005,
): Path {
  const xs: number[] = [x0];
  const ys: number[] = [y0];
  let x = x0;
  let y = y0;
  let th = (deg0 * Math.PI) / 180;
  for (const [len, turn] of pieces) {
    const steps = Math.round(len / ds);
    const dth = (turn * Math.PI) / 180 / steps;
    for (let k = 0; k < steps; k++) {
      const mid = th + dth / 2;
      x += Math.cos(mid) * ds;
      y += Math.sin(mid) * ds;
      th += dth;
      xs.push(x);
      ys.push(y);
    }
  }
  return { x: Float64Array.from(xs), y: Float64Array.from(ys), ds, total: (xs.length - 1) * ds };
}

/**
 * A K stem slanted 1:14 from vertical (so whole-pixel rounding steps every 14 px along it), a
 * 150° turn of radius 2.5 pt and an 8 pt leg: about 24.5 pt.
 */
export const NECK_PATH = pathTable(
  [
    [10, 0],
    [2.5 * ((150 * Math.PI) / 180), -150],
    [8, 0],
  ],
  20,
  12,
  (Math.atan2(14, 1) * 180) / Math.PI,
);

function pathAt(p: Path, s: number): [number, number] {
  const f = Math.min(p.x.length - 1, Math.max(0, s / p.ds));
  const i = Math.min(p.x.length - 2, Math.floor(f));
  const a = f - i;
  return [
    (p.x[i] ?? 0) + a * ((p.x[i + 1] ?? 0) - (p.x[i] ?? 0)),
    (p.y[i] ?? 0) + a * ((p.y[i + 1] ?? 0) - (p.y[i] ?? 0)),
  ];
}

/** One pen reading with Kavin's Pencil defaults (measured pressure, 50° altitude). */
export function penReading(x: number, y: number, t: number, pressure: number): PointerReading {
  return {
    x,
    y,
    t,
    pressure,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    altitudeAngle: ALT50,
    azimuthAngle: 0.6,
    buttons: 1,
    pointerType: 'pen',
  };
}

/** The case's readings; `clean` drops tremor, noise and rounding (the reference stroke). */
export function caseReadings(c: NeckCase, clean = false, path: Path = NECK_PATH): PointerReading[] {
  const R = rng(c.seed);
  const ph1 = R.u() * 2 * Math.PI;
  const ph2 = R.u() * 2 * Math.PI;
  const ph3 = R.u() * 2 * Math.PI;
  const ox = R.u();
  const oy = R.u();
  const sigma = c.noise ?? 0.05;
  const n = Math.floor((path.total / c.speed) * c.hz) + 1;
  const out: PointerReading[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / c.hz;
    const s = Math.min(path.total, (i * c.speed) / c.hz);
    let [x, y] = pathAt(path, s);
    const gx = R.g();
    const gy = R.g();
    if (!clean) {
      x += c.amp * Math.sin(2 * Math.PI * 9.3 * t + ph1) + sigma * gx;
      y += c.amp * Math.sin(2 * Math.PI * 11.1 * t + ph2) + sigma * gy;
      if (c.whole) {
        x = (Math.round(x * c.zoom + ox) - ox) / c.zoom;
        y = (Math.round(y * c.zoom + oy) - oy) / c.zoom;
      }
    }
    out.push(
      penReading(
        x,
        y,
        1000 + i * (1000 / c.hz),
        0.25 + 0.08 * Math.sin(2 * Math.PI * 1.7 * t + ph3),
      ),
    );
    if (s >= path.total) break;
  }
  return out;
}

/** Built stroke plus the wet outlines seen while writing (`peek` with the next batch predicted). */
export interface BuiltCase {
  readonly finished: FinishedStroke;
  readonly wet: Outline[];
}

/**
 * Feeds the readings in 60 Hz batches. At each fraction in `wetAt` it records the wet outline
 * the app would draw: `peek` with the next batch as the prediction.
 */
export function buildCase(
  c: NeckCase,
  readings: readonly PointerReading[],
  wetAt: readonly number[] = [],
): BuiltCase {
  const b = createOutlineBuilder({
    tool: c.tool,
    style: style({ width: c.width, stabiliser: c.stabiliser }),
    pointerType: 'pen',
    twistSeen: false,
  });
  const batch = Math.max(1, Math.round(c.hz / 60));
  const marks = wetAt.map((f) => Math.floor(f * readings.length));
  const wet: Outline[] = [];
  for (let i = 0; i < readings.length; i += batch) {
    b.push(readings.slice(i, i + batch));
    if (marks.some((m) => m >= i && m < i + batch)) {
      wet.push(b.peek(readings.slice(i + batch, i + 2 * batch)));
    }
  }
  return { finished: b.finish({ createdAt: HLC }), wet };
}

export interface NeckResult {
  /** Runs of cross-sections narrower than half the local nominal width. */
  readonly necks: number;
  /** The narrowest cross-section over its local nominal width. */
  readonly minRatio: number;
  /** Arc length (pt, along the clean spine) of the narrowest section. */
  readonly minAt: number;
  /** Edge-strict missing ink: within the half-width minus 0.75 device px of the kept spine. */
  readonly missingPixels: number;
  readonly missingRegions: number;
  readonly firstMissing: [number, number] | null;
  /** Core missing ink: within half the half-width of the kept spine (a cut must cross it). */
  readonly coreRegions: number;
  /** Cuts: core missing ink that also lies at least one device pixel inside the ideal edge. */
  readonly cutRegions: number;
  readonly cutPixels: number;
  readonly firstCut: [number, number] | null;
  /** Enclosed white islands inside the ink. */
  readonly holes: number;
  readonly firstHole: [number, number] | null;
}

/**
 * Reference spine of the clean stroke: the stabilised path without tremor, deduplicated; with
 * `count`, of its first `count` readings only (the reference of a wet prefix).
 */
export function cleanSpine(c: NeckCase, count?: number): { x: number[]; y: number[]; i: number[] } {
  const clean = buildCase(c, caseReadings(c, true).slice(0, count)).finished.stroke;
  const sp = strokeSpine(clean);
  const x: number[] = [];
  const y: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < sp.x.length; i++) {
    const px = sp.x[i] ?? 0;
    const py = sp.y[i] ?? 0;
    if (x.length > 0 && px === x[x.length - 1] && py === y[y.length - 1]) continue;
    x.push(px);
    y.push(py);
    idx.push(i);
  }
  return { x, y, i: idx };
}

/** Line segments per quadratic in `tracedSpine`. */
const SPINE_STEPS = 8;

/**
 * The kept spine traced the way the renderer traces an outline (`traceOutline`: from each
 * point's midpoint quadratic to the next), with the half-width carried along the same curve.
 * The drawn edges follow these quadratics, not the polygon: at coarse spacing on a tight curve
 * (160 pt/s at 60 Hz is 2.7 pt per sample) they sit up to a quarter of the sagitta inside the
 * kept points, so a polyline reference would report the ink it cuts away as missing.
 */
export function tracedSpine(
  kx: ArrayLike<number>,
  ky: ArrayLike<number>,
  hw: ArrayLike<number>,
): { x: number[]; y: number[]; hw: number[] } {
  const n = kx.length;
  const x: number[] = [kx[0] ?? 0];
  const y: number[] = [ky[0] ?? 0];
  const h: number[] = [hw[0] ?? 0];
  if (n < 3) {
    for (let k = 1; k < n; k++) {
      x.push(kx[k] ?? 0);
      y.push(ky[k] ?? 0);
      h.push(hw[k] ?? 0);
    }
    return { x, y, hw: h };
  }
  const mid = (a: ArrayLike<number>, k: number): number => ((a[k] ?? 0) + (a[k + 1] ?? 0)) / 2;
  for (let k = 1; k < n - 1; k++) {
    const sx = mid(kx, k - 1);
    const sy = mid(ky, k - 1);
    const sh = mid(hw, k - 1);
    const ex = mid(kx, k);
    const ey = mid(ky, k);
    const eh = mid(hw, k);
    if (k === 1) {
      x.push(sx);
      y.push(sy);
      h.push(sh);
    }
    for (let s = 1; s <= SPINE_STEPS; s++) {
      const t = s / SPINE_STEPS;
      const u = 1 - t;
      x.push(u * u * sx + 2 * u * t * (kx[k] ?? 0) + t * t * ex);
      y.push(u * u * sy + 2 * u * t * (ky[k] ?? 0) + t * t * ey);
      h.push(u * u * sh + 2 * u * t * (hw[k] ?? 0) + t * t * eh);
    }
  }
  x.push(kx[n - 1] ?? 0);
  y.push(ky[n - 1] ?? 0);
  h.push(hw[n - 1] ?? 0);
  return { x, y, hw: h };
}

/**
 * Necks along the clean spine (each section against twice the half-width of the kept point
 * its sample maps to) and missing ink against the stroke's own kept spine traced as the
 * renderer traces (`tracedSpine`), on the body outline for the pencil (its grain holes are
 * intended). Both skip the caps, end noise and tapers.
 */
export function measureCase(
  c: NeckCase,
  outline: Outline,
  stroke: StrokeData,
  ref: { x: number[]; y: number[]; i: number[] },
): NeckResult {
  const scale = c.zoom * DPR;
  const body = c.tool === TOOL.pencil ? bodyOutline(outline) : outline;
  const cv = new CoverageField(body, scale);
  const core = spineCore(stroke);
  const K = core.K;
  const kx = core.kx.slice(0, K);
  const ky = core.ky.slice(0, K);
  const hw = new Float64Array(K);
  let hwMax = 0;
  for (let k = 0; k < K; k++) {
    hw[k] = pointRadius(core, k);
    hwMax = Math.max(hwMax, hw[k] ?? 0);
  }
  const profile = penProfile(c.tool, c.width);
  const skip =
    Math.max(1.5, hwMax + 0.5) + profile.endNoise + Math.max(profile.taperStart, profile.taperEnd);
  const sp = tracedSpine(kx, ky, hw);
  const mi = missingInk(cv, sp.x, sp.y, sp.hw, skip);
  const mc = missingInk(cv, sp.x, sp.y, sp.hw, skip, 0.75, 0.5, 0.5);
  const mx = missingInk(cv, sp.x, sp.y, sp.hw, skip, 1, 0.5, 0.5);
  const ho = enclosedHoles(cv, sp.x, sp.y, sp.hw);
  const reach = hwMax + c.amp + (c.whole ? 0.5 / c.zoom : 0) + 0.3;
  const cs = crossSections(cv, ref.x, ref.y, reach, skip);
  let necks = 0;
  let inRun = false;
  let minRatio = Infinity;
  let minAt = 0;
  cs.width.forEach((w, n) => {
    const sample = ref.i[cs.seg[n] ?? 0] ?? 0;
    const k = core.sk[sample] ?? 0;
    const nominal = 2 * (hw[k] ?? 0) * scale;
    const ratio = w / nominal;
    if (ratio < minRatio) {
      minRatio = ratio;
      minAt = cs.at[n] ?? 0;
    }
    if (ratio < 0.5) {
      if (!inRun) necks++;
      inRun = true;
    } else inRun = false;
  });
  return {
    necks,
    minRatio,
    minAt,
    missingPixels: mi.pixels,
    missingRegions: mi.regions,
    firstMissing: mi.first,
    coreRegions: mc.regions,
    cutRegions: mx.regions,
    cutPixels: mx.pixels,
    firstCut: mx.first,
    holes: ho.regions,
    firstHole: ho.first,
  };
}

export { gaps };
