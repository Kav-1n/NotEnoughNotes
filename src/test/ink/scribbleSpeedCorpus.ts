/**
 * HF5 corpus for scribble-to-erase at slow speeds: deliberate scribbles timed pass by pass (the sweep), and the
 * strokes that must never erase at any speed (handwriting with zigzag letters, slow hatching and shading,
 * strike-throughs and underlines, circling and arrows), all as timed pen readings in page pt at zoom 1 (1 pt = 1 CSS
 * px) and ms, sampled at 240 Hz with the tremor model of HF3's corpus (9.3 Hz across, 11.1 Hz down).
 *
 * Handwriting uses HF3's glyph walker (`trace` in `handwritingCorpus.ts`, glyph units with an x-height of 8) and its
 * glyphs, plus the zigzag letters and words below. A scribble pass is one leg, tip to tip; its along-leg position
 * follows a half cosine (the pen slows into each tip and stops there, as a hand does), its sideways drift is linear
 * in time, so the tips are very slightly rounded at every speed and only the timing changes with the pass duration.
 */
import {
  arc,
  SAMPLE_HZ,
  trace,
  UNITS_PER_X_HEIGHT,
  type CorpusStroke,
  type Trace,
  type Vertex,
} from './handwritingCorpus';
import { mulberry32 } from './shapeCorpus';

/** One pen reading: page pt (zoom 1) and ms. */
export interface TimedPoint {
  readonly x: number;
  readonly y: number;
  readonly t: number;
  readonly pressure: number;
}

const D = Math.PI / 180;
const SAMPLE_MS = 1000 / SAMPLE_HZ;

function gauss(u: () => number): number {
  return Math.sqrt(-2 * Math.log(Math.max(1e-12, u()))) * Math.cos(2 * Math.PI * u());
}

// ---------------------------------------------------------------------------------------------------------------
// The sweep: deliberate scribbles over a written word.

/** Pass durations of the sweep, ms. */
export const SWEEP_PASS_MS = Object.freeze([150, 250, 350, 500, 700, 750, 900, 1200]);
/** Passes (legs) per scribble: the task's 3, 4 and 6, plus 5 and 8 to show the trend. */
export const SWEEP_PASSES = Object.freeze([3, 4, 5, 6, 8]);
/** Leg lengths, pt. */
export const SWEEP_LENGTHS_PT = Object.freeze([12, 24, 48]);
/** Leg directions: horizontal legs, vertical legs, legs slanted 60° (a right-hander's forearm swing). */
export const SWEEP_ORIENTATIONS = Object.freeze([
  { label: 'H', angleDeg: 0 },
  { label: 'V', angleDeg: 90 },
  { label: 'S', angleDeg: 60 },
] as const);
/** Sideways drift per pass as a share of the leg (a dense scribble: legs 6.8° off parallel). */
export const SWEEP_ADVANCE = 0.12;

export interface ScribbleSpec {
  /** Legs, tip to tip. */
  readonly passes: number;
  /** Nominal duration of one pass, ms; each pass varies by up to ±6 %. */
  readonly passMs: number;
  /** Leg length, pt. */
  readonly lengthPt: number;
  /** Leg direction, degrees from the page horizontal (y down). */
  readonly angleDeg: number;
  readonly seed: number;
  /** Centre, pt. */
  readonly cx: number;
  readonly cy: number;
  /** Sideways drift per pass as a share of the leg (default `SWEEP_ADVANCE`). */
  readonly advance?: number;
  /** Tremor amplitude, pt (default 0.15), plus 0.04 pt of sensor noise. */
  readonly tremorPt?: number;
}

/** Across-leg extent of a scribble, pt (its legs drift this far in all). */
export function scribbleExtent(s: ScribbleSpec): number {
  return s.passes * (s.advance ?? SWEEP_ADVANCE) * s.lengthPt;
}

/** A deliberate scribble: `passes` legs of `lengthPt`, each taking about `passMs`. */
export function scribbleStroke(s: ScribbleSpec): TimedPoint[] {
  const u = mulberry32(s.seed);
  const p1 = u() * 2 * Math.PI;
  const p2 = u() * 2 * Math.PI;
  const p3 = u() * 2 * Math.PI;
  const adv = (s.advance ?? SWEEP_ADVANCE) * s.lengthPt;
  const amp = s.tremorPt ?? 0.15;
  const half = s.lengthPt / 2;
  const extent = scribbleExtent(s);
  const cos = Math.cos(s.angleDeg * D);
  const sin = Math.sin(s.angleDeg * D);
  const ends: number[] = [];
  let total = 0;
  for (let i = 0; i < s.passes; i++) {
    total += s.passMs * (1 + 0.06 * (u() * 2 - 1));
    ends.push(total);
  }
  const out: TimedPoint[] = [];
  const count = Math.ceil(total / SAMPLE_MS);
  let pass = 0;
  for (let k = 0; k <= count; k++) {
    const t = Math.min(total, k * SAMPLE_MS);
    while (pass < s.passes - 1 && t > (ends[pass] ?? 0)) pass++;
    const start = pass === 0 ? 0 : (ends[pass - 1] ?? 0);
    const tau = Math.min(1, Math.max(0, (t - start) / ((ends[pass] ?? 0) - start)));
    const from = pass % 2 === 0 ? -half : half;
    const along = from - 2 * from * ((1 - Math.cos(Math.PI * tau)) / 2);
    const side = (pass + tau) * adv - extent / 2;
    const ts = t / 1000;
    const jx = amp * Math.sin(2 * Math.PI * 9.3 * ts + p1) + 0.04 * gauss(u);
    const jy = amp * Math.sin(2 * Math.PI * 11.1 * ts + p2) + 0.04 * gauss(u);
    out.push({
      x: s.cx + along * cos - side * sin + jx,
      y: s.cy + along * sin + side * cos + jy,
      t,
      pressure: (0.5 + 0.1 * Math.sin(2 * Math.PI * 0.8 * ts + p3)) * Math.min(1, (k + 1) / 3),
    });
  }
  return out;
}

/**
 * The written word a sweep scribble crosses: a gentle wave along the scribble's drift through the middle of its
 * legs, as long as the drift, written at 150 pt/s.
 */
export function sweepWord(s: ScribbleSpec, seed: number): TimedPoint[] {
  const extent = Math.max(4, scribbleExtent(s));
  const ampWave = 0.03 * s.lengthPt;
  const wave = Math.max(2, 0.2 * s.lengthPt);
  const cos = Math.cos(s.angleDeg * D);
  const sin = Math.sin(s.angleDeg * D);
  const pts: Vertex[] = [];
  const n = Math.max(8, Math.ceil(extent / 0.5));
  for (let i = 0; i <= n; i++) {
    const side = -extent / 2 + (extent * i) / n;
    const along = ampWave * Math.sin((2 * Math.PI * side) / wave);
    pts.push([s.cx + along * cos - side * sin, s.cy + along * sin + side * cos]);
  }
  return timed(trace(pts, { scale: 1, speed: 150, amp: 0.1, seed, holdAt: 'none', holdMs: 0 }));
}

// ---------------------------------------------------------------------------------------------------------------
// Handwriting: HF3's glyphs plus zigzag letters and words.

/** Cursive arches (n-shapes) from x0, `humps` of them `w` wide, each stem retraced from the baseline. */
function arches(x0: number, humps: number, w: number, pointed: boolean): Vertex[] {
  const out: Vertex[] = [[x0, 0]];
  out.push([x0, 8]);
  for (let h = 0; h < humps; h++) {
    const x = x0 + h * w;
    out.push([x, 2]);
    if (pointed) out.push([x + w / 2, 0], [x + w, 2]);
    else out.push(...arc(x + w / 2, 2, w / 2, Math.PI, 2 * Math.PI, 16).slice(1));
    out.push([x + w, 8]);
  }
  return out;
}

/** Joined `w`s (or `v`s with `inner` 0): `count` letters `w` wide. */
function joinedW(count: number, w: number, inner: number | null): Vertex[] {
  const out: Vertex[] = [[0, 0]];
  for (let i = 0; i < count; i++) {
    const x = i * w;
    if (inner === null) out.push([x + w / 2, 8], [x + w, 0]);
    else out.push([x + w / 4, 8], [x + w / 2, inner], [x + (3 * w) / 4, 8], [x + w, 0]);
  }
  return out;
}

/** Joined `z`s, each `w` wide, one stroke. */
function joinedZ(count: number, w: number, h: number): Vertex[] {
  const out: Vertex[] = [];
  for (let i = 0; i < count; i++) {
    const x = i * (w + 1);
    out.push([x, 0], [x + w, 0], [x, h], [x + w, h]);
  }
  return out;
}

/** Joined capitals `M` (or `N` with `n` true), 16 units tall. */
function joinedCaps(count: number, kind: 'M' | 'N' | 'W'): Vertex[] {
  const out: Vertex[] = [];
  for (let i = 0; i < count; i++) {
    const x = i * 13;
    if (kind === 'M') out.push([x, 16], [x, 0], [x + 5.5, 10], [x + 11, 0], [x + 11, 16]);
    else if (kind === 'N') out.push([x, 16], [x, 0], [x + 10, 16], [x + 10, 0]);
    else out.push([x, 0], [x + 3, 16], [x + 6, 4], [x + 9, 16], [x + 12, 0]);
  }
  return out;
}

/** The HF5 zigzag letters and words, single strokes in glyph units (x-height 8, capitals 16, y down). */
export const ZIGZAG_WRITING: readonly CorpusStroke[] = Object.freeze([
  { name: 'm (print)', vs: arches(0, 2, 4, false) },
  { name: 'm (angular)', vs: arches(0, 2, 4, true) },
  { name: 'n (print)', vs: arches(0, 1, 5, false) },
  { name: 'n (angular)', vs: arches(0, 1, 5, true) },
  {
    name: 'k',
    vs: [
      [0, -8],
      [0, 8],
      [0, 4],
      [5, 0],
      [0.5, 4.5],
      [5, 8],
    ],
  },
  { name: 'mmm (joined)', vs: arches(0, 6, 3.5, false) },
  { name: 'mmm (angular, narrow)', vs: arches(0, 6, 2.5, true) },
  { name: 'nnnn (joined)', vs: arches(0, 4, 4, false) },
  { name: 'www (joined)', vs: joinedW(3, 7, 2) },
  { name: 'www (narrow)', vs: joinedW(3, 4.5, 1) },
  { name: 'vvvv (joined)', vs: joinedW(4, 5, null) },
  { name: 'vvvv (narrow)', vs: joinedW(4, 3, null) },
  { name: 'zzz (joined)', vs: joinedZ(3, 6, 8) },
  {
    name: 'zigzag (joined)',
    vs: [
      // z
      [0, 0],
      [6, 0],
      [0, 8],
      [6, 8],
      // i
      [8, 2],
      [8, 8],
      // g: bowl, descender, hook
      ...arc(12, 5, 3, -20 * D, -380 * D, 16),
      [15, 14],
      [11, 15],
      // z
      [16, 0],
      [22, 0],
      [16, 8],
      [22, 8],
      // a: bowl and stem
      ...arc(26, 5, 3, -20 * D, -380 * D, 16),
      [29, 8],
      // g
      ...arc(33, 5, 3, -20 * D, -380 * D, 16),
      [36, 14],
      [32, 15],
    ],
  },
  { name: 'MMM (joined)', vs: joinedCaps(3, 'M') },
  { name: 'NNN (joined)', vs: joinedCaps(3, 'N') },
  { name: 'WWW (joined)', vs: joinedCaps(3, 'W') },
  { name: 'ZZZ (joined)', vs: joinedZ(3, 11, 16) },
  {
    name: 'minimum (joined)',
    vs: [
      ...arches(0, 2, 3.5, false),
      [8, 2],
      [8.5, 8],
      ...arches(10, 1, 4, false).slice(1),
      [15.5, 2],
      [16, 8],
      ...arches(17.5, 2, 3.5, false).slice(1),
      ...arc(27, 5, 2.5, Math.PI, 0, 12).slice(1),
      [29.5, 2],
      [29.5, 8],
      ...arches(31, 2, 3.5, false).slice(1),
    ],
  },
  {
    name: '4444 (joined)',
    vs: [0, 1, 2, 3].flatMap((i): Vertex[] => [
      [i * 12 + 6, 16],
      [i * 12 + 6, 0],
      [i * 12, 11],
      [i * 12 + 10, 11],
    ]),
  },
  {
    name: '777 (joined)',
    vs: [0, 1, 2].flatMap((i): Vertex[] => [
      [i * 11, 0],
      [i * 11 + 10, 0],
      [i * 11 + 4, 16],
    ]),
  },
]);

/** Pressure for a trace: a smooth 0.4–0.6 with a short ramp at the start. */
export function timed(tr: Trace, seed = 1): TimedPoint[] {
  const phase = mulberry32(seed)() * 2 * Math.PI;
  return tr.x.map((x, i) => ({
    x,
    y: tr.y[i] ?? 0,
    t: tr.t[i] ?? 0,
    pressure: (0.5 + 0.1 * Math.sin(phase + i * 0.05)) * Math.min(1, (i + 1) / 3),
  }));
}

/** A glyph written at `xh` pt x-height from (ox, oy) (its glyph origin), at `speed` units/s with tremor `amp`. */
export function writeGlyph(
  glyph: CorpusStroke,
  ox: number,
  oy: number,
  xh: number,
  speed: number,
  amp: number,
  seed: number,
  jitter = 0,
): TimedPoint[] {
  const tr = trace(glyph.vs, {
    scale: xh / UNITS_PER_X_HEIGHT,
    speed,
    amp,
    seed,
    holdAt: 'none',
    holdMs: 0,
    jitter,
  });
  return timed(tr, seed).map((p) => ({ ...p, x: p.x + ox, y: p.y + oy }));
}

/** The glyph's box in glyph units. */
export function glyphBox(glyph: CorpusStroke): { x: number; y: number; w: number; h: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of glyph.vs) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

// ---------------------------------------------------------------------------------------------------------------
// Plain timed paths (lines, loops, hatching) at a constant speed with tremor.

/** Walks `vs` (pt) at `speed` pt/s with tremor `amp` pt and uniform sensor jitter `jitter` pt. */
export function walk(
  vs: readonly Vertex[],
  speed: number,
  amp: number,
  seed: number,
  jitter = 0,
): TimedPoint[] {
  return timed(trace(vs, { scale: 1, speed, amp, seed, holdAt: 'none', holdMs: 0, jitter }), seed);
}

/** A written word: a smooth wave `xh` tall from x0 to x1 about the line y, written at 120 pt/s. */
export function waveWord(
  x0: number,
  x1: number,
  y: number,
  xh: number,
  seed: number,
): TimedPoint[] {
  const pts: Vertex[] = [];
  const n = Math.max(8, Math.ceil(Math.abs(x1 - x0) / 0.5));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    pts.push([x, y + 0.35 * xh * Math.sin((2 * Math.PI * (x - x0)) / (0.9 * xh))]);
  }
  return walk(pts, 120, 0.1, seed, 0.1);
}

/** A dot: a 0.6 pt circle, 1.1 turns, at 15 pt/s. */
export function dot(x: number, y: number, seed: number): TimedPoint[] {
  return walk(circlePath(x, y, 0.6, 0, 400), 15, 0.05, seed, 0.05);
}

/** A straight stroke from a to b at `speed` pt/s. */
export function line(
  a: Vertex,
  b: Vertex,
  speed: number,
  seed: number,
  jitter = 0.1,
): TimedPoint[] {
  return walk([a, b], speed, 0.1, seed, jitter);
}

/**
 * A hatching zigzag: legs from `top(x)` to `bottom(x)` over x0 … x1 at `pitch`, overshooting each boundary by `over`
 * pt, rotated by `angleDeg` about (cx, cy). The legs follow the region's edges, so the tips land on them.
 */
export function hatchZigzag(
  top: (x: number) => number,
  bottom: (x: number) => number,
  x0: number,
  x1: number,
  pitch: number,
  over: number,
  angleDeg: number,
  cx: number,
  cy: number,
): Vertex[] {
  const n = Math.max(3, Math.round((x1 - x0) / pitch));
  const cos = Math.cos(angleDeg * D);
  const sin = Math.sin(angleDeg * D);
  const out: Vertex[] = [];
  for (let k = 0; k <= n; k++) {
    const x = x0 + ((x1 - x0) * k) / n;
    const y = k % 2 === 0 ? top(x) - over : bottom(x) + over;
    out.push([cx + x * cos - y * sin, cy + x * sin + y * cos]);
  }
  return out;
}

/** An arc of a circle (pt), `sweepDeg` long from `startDeg`: a full turn and more closes it, less leaves a gap. */
export function circlePath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  sweepDeg: number,
): Vertex[] {
  const n = Math.max(24, Math.ceil(Math.abs(sweepDeg) * r * D));
  return arc(cx, cy, r, startDeg * D, (startDeg + sweepDeg) * D, n);
}
