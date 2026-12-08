/**
 * The pencil (tool 5, B1p): width and coverage formulas, the page-anchored grain lattice, hole
 * geometry and placement, and the seeded properties of spec B1p § Tests (E1 with holes, bounds,
 * tile and erase stability, monotonicity, prefix stability, ink fraction, vertex budget and
 * dirtyBounds). Seeds and run counts: `RUNS` below; times in `docs/notes/B1p.md`.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { union, type Point, type Rect } from '@/lib/pure/geometry';
import { createOutlineBuilder, type OutlineBuilderOptions } from './builder';
import { decodeStroke, encodeStroke } from './codec';
import { coreAdd, coreRender, createCore, tailWindow, type InkCore } from './core';
import { preciseErase } from './erase';
import { pointInPolygon, strokeBounds, strokeTouches } from './hit';
import * as ink from './index';
import {
  INK_ALGORITHM_VERSION,
  SUPPORTED_ALGORITHM_VERSIONS,
  coreConfigFor,
  feedStroke,
  outlineBounds,
  outlineStroke,
  renderOutline,
  strokeSpine,
  traceOutline,
  type Outline,
  type PathSink,
} from './outline';
import {
  PENCIL_GRAIN_AREA_PT,
  PENCIL_GRAIN_CELL_PT,
  PENCIL_GRAIN_HOLE_PT,
  PENCIL_GRAIN_JITTER,
  PENCIL_GRAIN_MARGIN,
  PENCIL_GRAIN_MAX_CELLS,
  PENCIL_GRAIN_MAX_VISITS,
  PENCIL_GRAIN_MAX_WIDTH_PT,
  PENCIL_GRAIN_TURNS,
  PENCIL_MAX_COVERAGE,
  PENCIL_MIN_COVERAGE,
  dotGrain,
  grainCell,
  grainClearance,
  grainHash,
  grainHoleSide,
  grainJitter,
  grainTurn,
  holeFits,
  pencilCoverage,
  renderGrain,
  toothAt,
  writeHole,
  type GrainPlanes,
} from './pencil';
import {
  MIN_RADIUS,
  PENCIL_MAX_TILT_WIDEN,
  PENCIL_PRESSURE_WIDTH_MIN,
  PENCIL_TILT_ONSET,
  canRender,
  maxFootprintRadius,
  maxHalfWidth,
  penHalfWidth,
  penProfile,
  pencilPressureWiden,
  pencilTilt,
  pencilTiltWiden,
  tapHalfWidth,
} from './pens';
import {
  HALF_PI,
  MAX_ABS_POSITION,
  clampPosition,
  dequantAltitude,
  dequantAngle,
  dequantPressure,
  dequantTime,
  quantAltitude,
  quantAngle,
  quantPressure,
  quantTime,
  snapPos,
} from './quant';
import type { PointerReading, PointerType } from './sample';
import { bakeTransform } from './transform';
import { TOOL, type PressureMode, type StrokeData, type ToolCode } from './types';
import {
  HLC,
  INK_SEED,
  boundaryHausdorff,
  equivarianceBound,
  goldenStrokes,
  makeStroke,
  mapPairs,
  pencilGoldenStrokes,
  reading,
  readingsArb,
  rigidMotionArb,
  style,
} from '@/test/ink/fixtures';
import { PENCIL_GOLDEN, goldenDigest } from '@/test/ink/pencilGolden';
import {
  bodyOutline,
  filledArea,
  gridAreas,
  holeQuads,
  rasterize,
  windingField,
} from '@/test/ink/raster';

/** Run counts per property (all seeded with `INK_SEED`). */
const RUNS = Object.freeze({
  ranges: 1000,
  lattice: 2000,
  e1: 200,
  turns: 300,
  dense: 40,
  stored: 300,
  built: 150,
  tiles: 60,
  erase: 100,
  monotone: 40,
  prefix: 400,
  fraction: 150,
  budget: 200,
  equivariance: 100,
});

/** Timeout of the seeded properties: CI runs them under load with coverage (about 6× idle). */
const SLOW = 300_000;

function seeded(numRuns: number): { seed: number; numRuns: number } {
  return { seed: INK_SEED, numRuns };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// ---------------------------------------------------------------------------------------------
// Outline helpers.

/** First index where two arrays differ bit for bit (`null` when identical). */
function bitDiff(a: ArrayLike<number>, b: ArrayLike<number>): string | null {
  if (a.length !== b.length) {
    return `length ${String(a.length)} vs ${String(b.length)}`;
  }
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) {
      return `index ${String(i)}: ${String(a[i])} vs ${String(b[i])}`;
    }
  }
  return null;
}

/** First difference between two outlines (layout, contours, then vertices), or `null`. */
function outlineDiff(a: Outline, b: Outline): string | null {
  if (a.bodyContours !== b.bodyContours) {
    return `bodyContours ${String(a.bodyContours)} vs ${String(b.bodyContours)}`;
  }
  const c = bitDiff(a.contours, b.contours);
  if (c !== null) {
    return `contours: ${c}`;
  }
  const p = bitDiff(a.points, b.points);
  return p === null ? null : `points: ${p}`;
}

function copyOutline(o: Outline): Outline {
  return {
    points: o.points.slice(),
    contours: o.contours.slice(),
    ...(o.bodyContours === undefined ? {} : { bodyContours: o.bodyContours }),
  };
}

/** Signed area of vertices [from, to) as a closed polygon (positive = counter-clockwise, y up). */
function shoelace(p: ArrayLike<number>, from: number, to: number): number {
  let a = 0;
  for (let i = from; i < to; i++) {
    const j = i + 1 < to ? i + 1 : from;
    a += (p[i * 2] ?? 0) * (p[j * 2 + 1] ?? 0) - (p[j * 2] ?? 0) * (p[i * 2 + 1] ?? 0);
  }
  return a / 2;
}

/** Centre of hole quad h (the mean of its 4 corners). */
function holeCentre(q: ArrayLike<number>, h: number): [number, number] {
  let x = 0;
  let y = 0;
  for (let v = 0; v < 4; v++) {
    x += q[h * 8 + v * 2] ?? 0;
    y += q[h * 8 + v * 2 + 1] ?? 0;
  }
  return [x / 4, y / 4];
}

/** Hole quad h as an exact string key (doubles print round-trip). */
function holeKey(q: Float64Array, h: number): string {
  return Array.from(q.subarray(h * 8, h * 8 + 8)).join(',');
}

/** The hole a pencil of style `width` puts in lattice cell (ix, iy), rebuilt from the exports. */
function latticeHole(ix: number, iy: number, width: number): number[] {
  const cell = grainCell(Math.fround(width));
  const [jx, jy] = grainJitter(ix, iy);
  const out: number[] = [];
  writeHole(
    out,
    (ix + 0.5 + jx) * cell,
    (iy + 0.5 + jy) * cell,
    grainHoleSide(cell),
    grainTurn(ix, iy),
  );
  return out;
}

function bodyPolygon(o: Outline): Point[] {
  const b = bodyOutline(o).points;
  const out: Point[] = [];
  for (let i = 0; i + 1 < b.length; i += 2) {
    out.push({ x: b[i] ?? 0, y: b[i + 1] ?? 0 });
  }
  return out;
}

/**
 * Why a pencil outline breaks the grain rules, or `null`: the layout (one body contour, then
 * one 4-vertex contour per hole); each hole in its own lattice cell, bit-identical to the
 * lattice's hole for that cell, with paper tooth at least the coverage floor; and the centre and
 * every corner of every hole inside the body (nonzero winding of the traced body, and inside
 * the body polygon).
 */
function grainProblem(o: Outline, width: number): string | null {
  const total = o.points.length / 2;
  if (total === 0) {
    return o.contours.length === 0 ? null : 'empty outline with contours';
  }
  if (o.bodyContours !== 1) {
    return `bodyContours ${String(o.bodyContours)}`;
  }
  const q = holeQuads(o);
  if (q.length % 8 !== 0) {
    return 'hole data is not quads';
  }
  const count = q.length / 8;
  const bodyLen = total - count * 4;
  if (o.contours.length !== 1 + count || o.contours[0] !== 0) {
    return `contours ${String(o.contours.length)} for ${String(count)} holes`;
  }
  for (let h = 0; h < count; h++) {
    if (o.contours[h + 1] !== bodyLen + 4 * h) {
      return `contour ${String(h + 1)} starts at ${String(o.contours[h + 1])}`;
    }
  }
  if (count === 0) {
    return null;
  }
  const cell = grainCell(Math.fround(width));
  const field = windingField(bodyOutline(o));
  const poly = bodyPolygon(o);
  const seen = new Set<string>();
  for (let h = 0; h < count; h++) {
    const [cx, cy] = holeCentre(q, h);
    const ix = Math.floor(cx / cell);
    const iy = Math.floor(cy / cell);
    const cellKey = `${String(ix)},${String(iy)}`;
    if (seen.has(cellKey)) {
      return `two holes in cell ${cellKey}`;
    }
    seen.add(cellKey);
    if (toothAt(ix, iy) < PENCIL_MIN_COVERAGE) {
      return `hole in cell ${cellKey} with tooth ${String(toothAt(ix, iy))}`;
    }
    const d = bitDiff(q.subarray(h * 8, h * 8 + 8), latticeHole(ix, iy, width));
    if (d !== null) {
      return `hole ${String(h)} is not the lattice hole of cell ${cellKey}: ${d}`;
    }
    if (field(cx, cy) === 0) {
      return `hole ${String(h)} centre (${String(cx)}, ${String(cy)}) outside the traced body`;
    }
    for (let v = 0; v < 4; v++) {
      const x = q[h * 8 + v * 2] ?? 0;
      const y = q[h * 8 + v * 2 + 1] ?? 0;
      if (field(x, y) === 0) {
        return `hole ${String(h)} corner (${String(x)}, ${String(y)}) outside the traced body`;
      }
      if (!pointInPolygon({ x, y }, poly)) {
        return `hole ${String(h)} corner (${String(x)}, ${String(y)}) outside the body polygon`;
      }
    }
  }
  return null;
}

/**
 * Why a stored pencil stroke breaks the stored-stroke invariants, or `null`: deterministic
 * outline, finite vertices, finite spine with monotone time, every vertex (holes included)
 * inside `strokeBounds`, and `grainProblem`. Counts outlines with holes in `seen.grained`.
 */
function storedProblem(s: StrokeData, seen?: { grained: number }): string | null {
  const o = outlineStroke(s);
  if (seen !== undefined && holeQuads(o).length > 0) {
    seen.grained++;
  }
  const d = outlineDiff(o, outlineStroke(s));
  if (d !== null) {
    return `not deterministic: ${d}`;
  }
  for (const v of o.points) {
    if (!Number.isFinite(v)) {
      return 'non-finite vertex';
    }
  }
  const sp = strokeSpine(s);
  for (let i = 0; i < sp.t.length; i++) {
    const vals = [sp.x[i], sp.y[i], sp.t[i], sp.pressure[i], sp.halfWidth[i]];
    if (!vals.every((v) => v !== undefined && Number.isFinite(v))) {
      return `non-finite spine value at ${String(i)}`;
    }
    if (i > 0 && (sp.t[i] ?? 0) < (sp.t[i - 1] ?? 0)) {
      return `time goes back at ${String(i)}`;
    }
  }
  const b = strokeBounds(s);
  const eps = 1e-9 * Math.max(1, Math.abs(b.x), Math.abs(b.y), b.w, b.h);
  for (let i = 0; i + 1 < o.points.length; i += 2) {
    const x = o.points[i] ?? 0;
    const y = o.points[i + 1] ?? 0;
    if (x < b.x - eps || x > b.x + b.w + eps || y < b.y - eps || y > b.y + b.h + eps) {
      return `vertex (${String(x)}, ${String(y)}) outside strokeBounds ${JSON.stringify(b)}`;
    }
  }
  return grainProblem(o, s.style.width);
}

/** Every segment of the traced path (all contours), as its points. */
function tracedSegments(o: Outline): number[][] {
  const segs: number[][] = [];
  let x0 = 0;
  let y0 = 0;
  let sx = 0;
  let sy = 0;
  traceOutline(o, {
    moveTo(x, y) {
      x0 = sx = x;
      y0 = sy = y;
    },
    lineTo(x, y) {
      segs.push([x0, y0, x, y]);
      x0 = x;
      y0 = y;
    },
    quadraticCurveTo(cx, cy, x, y) {
      segs.push([x0, y0, cx, cy, x, y]);
      x0 = x;
      y0 = y;
    },
    closePath() {
      segs.push([x0, y0, sx, sy]);
      x0 = sx;
      y0 = sy;
    },
  });
  return segs;
}

/** Points a redraw must cover: every traced segment of either outline missing from the other. */
function mustCover(prev: Outline | null, next: Outline): [number, number][] {
  const key = (s: number[]): string =>
    s.map((v) => (Object.is(v, -0) ? '-0' : String(v))).join(',');
  const a = prev === null ? [] : tracedSegments(prev);
  const b = tracedSegments(next);
  const count = (segs: number[][]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const s of segs) m.set(key(s), (m.get(key(s)) ?? 0) + 1);
    return m;
  };
  const inA = count(a);
  const inB = count(b);
  const out: [number, number][] = [];
  const take = (segs: number[][], other: Map<string, number>): void => {
    const left = new Map(other);
    for (const s of segs) {
      const k = key(s);
      const n = left.get(k) ?? 0;
      if (n > 0) {
        left.set(k, n - 1);
        continue;
      }
      for (let i = 0; i + 1 < s.length; i += 2) out.push([s[i] ?? 0, s[i + 1] ?? 0]);
    }
  };
  take(a, inB);
  take(b, inA);
  return out;
}

function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function covers(r: Rect | null, pts: [number, number][]): string | null {
  if (pts.length === 0) return null;
  if (r === null) return `null bounds for ${String(pts.length)} changed vertices`;
  for (const [x, y] of pts) {
    if (!inRect(r, x, y)) {
      return `(${String(x)}, ${String(y)}) outside ${JSON.stringify(r)}`;
    }
  }
  return null;
}

/** A pixel window [i0, j0, cols, rows] covering `box` with a 1-pixel margin. */
function windowFor(box: Rect, step: number): [number, number, number, number] {
  const i0 = Math.floor(box.x / step) - 1;
  const j0 = Math.floor(box.y / step) - 1;
  const cols = Math.floor((box.x + box.w) / step) + 2 - i0;
  const rows = Math.floor((box.y + box.h) / step) + 2 - j0;
  return [i0, j0, cols, rows];
}

/**
 * Rasterises `prev` and `next` on one page-anchored grid over both and checks that every pixel
 * that changed has its centre inside `dirty`. Returns the changed pixel count.
 */
function rasterChange(
  prev: Outline | null,
  next: Outline,
  dirty: Rect | null,
): { changed: number; problem: string | null } {
  const a = prev === null ? null : outlineBounds(prev);
  const b = outlineBounds(next);
  const box = a === null ? b : b === null ? a : union(a, b);
  if (box === null) {
    return { changed: 0, problem: null };
  }
  const step = Math.max(0.05, Math.max(box.w, box.h) / 96);
  const [i0, j0, cols, rows] = windowFor(box, step);
  const ra =
    prev === null ? new Uint8Array(cols * rows) : rasterize(prev, i0, j0, cols, rows, step);
  const rb = rasterize(next, i0, j0, cols, rows, step);
  let changed = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      if (ra[k] === rb[k]) {
        continue;
      }
      changed++;
      const px = (i0 + i + 0.5) * step;
      const py = (j0 + j + 0.5) * step;
      if (dirty === null || !inRect(dirty, px, py)) {
        return {
          changed,
          problem: `changed pixel (${String(px)}, ${String(py)}) outside ${JSON.stringify(dirty)}`,
        };
      }
    }
  }
  return { changed, problem: null };
}

// ---------------------------------------------------------------------------------------------
// Gestures and strokes.

interface Gesture {
  readonly options: OutlineBuilderOptions;
  readonly readings: PointerReading[];
  readonly cuts: number[];
  readonly views: number[];
  readonly reports: boolean[];
}

/**
 * Handwriting-like readings: a heading walk (turns up to ±1 rad per reading) in steps of
 * 0.25–4 pt at 1–12 ms, pressure and altitude walking by up to ±0.15; a pen may report zero
 * pressure throughout (a USB-C Pencil, stored as simulated).
 */
function handReadingsArb(
  pointerType: PointerType,
  angles: boolean,
): fc.Arbitrary<PointerReading[]> {
  const step = fc.record({
    turn: fc.double({ min: -1, max: 1, noNaN: true }),
    len: fc.double({ min: 0.25, max: 4, noNaN: true }),
    dt: fc.double({ min: 1, max: 12, noNaN: true }),
    dp: fc.double({ min: -0.15, max: 0.15, noNaN: true }),
    da: fc.double({ min: -0.15, max: 0.15, noNaN: true }),
  });
  return fc
    .record({
      x0: fc.double({ min: -300, max: 300, noNaN: true }),
      y0: fc.double({ min: -300, max: 300, noNaN: true }),
      heading: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
      p0: fc.double({ min: 0.05, max: 1, noNaN: true }),
      a0: fc.double({ min: 0.05, max: HALF_PI, noNaN: true }),
      az: fc.double({ min: 0, max: 6.28, noNaN: true }),
      zero: fc.boolean(),
      steps: fc.array(step, { minLength: 1, maxLength: 120, size: 'medium' }),
    })
    .map((o) => {
      let x = o.x0;
      let y = o.y0;
      let h = o.heading;
      let p = o.p0;
      let a = o.a0;
      let t = 0;
      const out: PointerReading[] = [];
      const push = (): void => {
        out.push(
          reading(x, y, t, {
            pointerType,
            pressure: pointerType === 'pen' && o.zero ? 0 : p,
            ...(angles ? { altitudeAngle: a, azimuthAngle: o.az } : {}),
          }),
        );
      };
      push();
      for (const s of o.steps) {
        h += s.turn;
        x += s.len * Math.cos(h);
        y += s.len * Math.sin(h);
        t += s.dt;
        p = clamp(p + s.dp, 0.05, 1);
        a = clamp(a + s.da, 0.05, HALF_PI);
        push();
      }
      return out;
    });
}

const gestureArb: fc.Arbitrary<Gesture> = fc
  .record({
    tool: fc.constantFrom<ToolCode>(5, 5, 5, 6),
    color: fc.constantFrom('#191820FF', '#9373D14D', '#2E6FD9FF'),
    width: fc.integer({ min: 1, max: 96 }).map((v) => v / 4),
    stabiliser: fc.constantFrom(0, 0, 10, 30, 60, 100),
    nib: fc.constantFrom<number | 'auto'>('auto', 0.01),
    pointerType: fc.constantFrom<PointerType>('pen', 'pen', 'touch', 'mouse'),
    twistSeen: fc.boolean(),
    angles: fc.boolean(),
    dense: fc.boolean(),
    wild: fc.boolean(),
  })
  .chain((o) =>
    fc.record({
      options: fc.constant<OutlineBuilderOptions>({
        tool: o.tool,
        style: style({
          color: o.color,
          width: o.width,
          stabiliser: o.stabiliser,
          nibAngle: o.nib,
        }),
        pointerType: o.pointerType,
        twistSeen: o.twistSeen,
      }),
      readings: o.dense
        ? handReadingsArb(o.pointerType, o.angles)
        : readingsArb({
            pointerType: o.pointerType,
            angles: o.angles,
            twist: true,
            wild: o.wild,
            maxLength: 70,
          }),
      cuts: fc.array(fc.integer({ min: 1, max: 9 }), { minLength: 1, maxLength: 40 }),
      views: fc.array(fc.nat({ max: 3 }), { minLength: 1, maxLength: 40 }),
      reports: fc.array(fc.boolean(), { minLength: 1, maxLength: 40 }),
    }),
  );

/** Dense handwriting gestures only (for the raster check of `dirtyBounds`). */
const denseGestureArb: fc.Arbitrary<Gesture> = fc
  .record({
    width: fc.integer({ min: 2, max: 64 }).map((v) => v / 4),
    stabiliser: fc.constantFrom(0, 0, 30),
    pointerType: fc.constantFrom<PointerType>('pen', 'pen', 'touch'),
    angles: fc.boolean(),
  })
  .chain((o) =>
    fc.record({
      options: fc.constant<OutlineBuilderOptions>({
        tool: TOOL.pencil,
        style: style({ width: o.width, stabiliser: o.stabiliser }),
        pointerType: o.pointerType,
        twistSeen: false,
      }),
      readings: handReadingsArb(o.pointerType, o.angles),
      cuts: fc.array(fc.integer({ min: 1, max: 9 }), { minLength: 1, maxLength: 40 }),
      views: fc.array(fc.nat({ max: 3 }), { minLength: 1, maxLength: 40 }),
      reports: fc.array(fc.boolean(), { minLength: 1, maxLength: 40 }),
    }),
  );

/** Few readings with a sharp turn right after the first commit, with pressure and tilt per turn. */
const turnGestureArb: fc.Arbitrary<Gesture> = fc
  .record({
    tool: fc.constantFrom<ToolCode>(5, 5, 6),
    width: fc.integer({ min: 1, max: 96 }).map((v) => v / 4),
    stabiliser: fc.constantFrom(0, 0, 10),
    pointerType: fc.constantFrom<PointerType>('pen', 'touch'),
    angles: fc.boolean(),
    first: fc.integer({ min: 1, max: 4000 }).map((v) => v / 64),
    p0: fc.double({ min: 0.05, max: 1, noNaN: true }),
    a0: fc.double({ min: 0, max: HALF_PI, noNaN: true }),
    turns: fc.array(
      fc.record({
        angle: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        len: fc.integer({ min: 1, max: 2000 }).map((v) => v / 64),
        p: fc.double({ min: 0.05, max: 1, noNaN: true }),
        alt: fc.double({ min: 0, max: HALF_PI, noNaN: true }),
      }),
      { minLength: 1, maxLength: 3 },
    ),
    views: fc.array(fc.nat({ max: 2 }), { minLength: 1, maxLength: 4 }),
  })
  .map((o) => {
    const extra = (p: number, alt: number): Partial<PointerReading> => ({
      pointerType: o.pointerType,
      pressure: p,
      ...(o.angles ? { altitudeAngle: alt, azimuthAngle: 1 } : {}),
    });
    const readings: PointerReading[] = [
      reading(0, 0, 0, extra(o.p0, o.a0)),
      reading(o.first, 0, 8, extra(o.p0, o.a0)),
    ];
    let x = o.first;
    let y = 0;
    o.turns.forEach((tn, k) => {
      x += tn.len * Math.cos(tn.angle);
      y += tn.len * Math.sin(tn.angle);
      readings.push(reading(x, y, 16 + 8 * k, extra(tn.p, tn.alt)));
    });
    return {
      options: {
        tool: o.tool,
        style: style({ width: o.width, stabiliser: o.stabiliser }),
        pointerType: o.pointerType,
        twistSeen: false,
      },
      readings,
      cuts: [1],
      views: o.views,
      reports: [true],
    };
  });

/** A prediction like iPadOS's: the next real readings, nudged (or the last one, extrapolated). */
function predicted(
  readings: readonly PointerReading[],
  at: number,
  count: number,
): PointerReading[] {
  const out: PointerReading[] = [];
  for (let k = 0; k < count; k++) {
    const r = readings[Math.min(at + k, readings.length - 1)];
    if (r !== undefined) {
      out.push({ ...r, x: r.x + 3 * (k + 1), y: r.y - 2 * (k + 1), t: r.t + 8 * (k + 1) });
    }
  }
  return out;
}

/**
 * Drives a builder through a gesture, checking `peek` (stores and changes nothing) and that
 * `dirtyBounds` covers every changed traced segment, holes included; with `raster`, also every
 * changed pixel of a page-anchored raster of the previous and the new outline.
 */
function drive(
  g: Gesture,
  raster: boolean,
): { stroke: StrokeData; outline: Outline; problem: string | null; changed: number } {
  const b = createOutlineBuilder(g.options);
  let reported: Outline | null = null;
  let problem: string | null = null;
  let changed = 0;
  let i = 0;
  let step = 0;
  while (i < g.readings.length) {
    const n = g.cuts[step % g.cuts.length] ?? 1;
    b.push(g.readings.slice(i, i + n));
    i += n;
    const view = g.views[step % g.views.length] ?? 0;
    let latest: Outline;
    if (view === 0) {
      latest = copyOutline(b.current());
    } else {
      const before = copyOutline(b.current());
      const count = b.sampleCount;
      b.peek(predicted(g.readings, i, view));
      problem ??= b.sampleCount === count ? null : 'peek stored samples';
      const d = outlineDiff(before, b.current());
      problem ??= d === null ? null : `peek changed the outline: ${d}`;
      latest = copyOutline(b.peek(predicted(g.readings, i, view)));
    }
    if (g.reports[step % g.reports.length] ?? true) {
      const dirty = b.dirtyBounds();
      const c = covers(dirty, mustCover(reported, latest));
      problem ??= c === null ? null : `dirtyBounds at step ${String(step)}: ${c}`;
      if (raster && problem === null) {
        const r = rasterChange(reported, latest, dirty);
        changed += r.changed;
        problem ??= r.problem === null ? null : `raster at step ${String(step)}: ${r.problem}`;
      }
      reported = latest;
    }
    step++;
  }
  problem ??= b.sampleCount === g.readings.length ? null : 'predicted or lost samples';
  const done = b.finish({ createdAt: HLC });
  return { stroke: done.stroke, outline: copyOutline(done.outline), problem, changed };
}

/**
 * Stored pencil strokes: width 0.25–24, any stabiliser and pressure mode, with or without angle
 * planes; a heading walk (±1.5 rad) of 0–79 steps of 0–8 pt (repeats included) at 0–16 ms, with
 * pressure and altitude walking by up to ±0.3 (taps when there are no steps).
 */
const pencilStrokeArb: fc.Arbitrary<StrokeData> = fc
  .record({
    width: fc.integer({ min: 1, max: 96 }).map((v) => v / 4),
    stabiliser: fc.constantFrom(0, 0, 25, 60, 100),
    mode: fc.constantFrom<PressureMode>('measured', 'measured', 'simulated', 'none'),
    angles: fc.boolean(),
    x0: fc.double({ min: -500, max: 500, noNaN: true }),
    y0: fc.double({ min: -500, max: 500, noNaN: true }),
    heading: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
    p0: fc.double({ min: 0, max: 1, noNaN: true }),
    a0: fc.double({ min: 0, max: HALF_PI, noNaN: true }),
    az: fc.double({ min: 0, max: 6.28, noNaN: true }),
    steps: fc.array(
      fc.record({
        turn: fc.double({ min: -1.5, max: 1.5, noNaN: true }),
        len: fc.oneof(fc.constant(0), fc.double({ min: 0, max: 8, noNaN: true })),
        dt: fc.double({ min: 0, max: 16, noNaN: true }),
        dp: fc.double({ min: -0.3, max: 0.3, noNaN: true }),
        da: fc.double({ min: -0.3, max: 0.3, noNaN: true }),
      }),
      { minLength: 0, maxLength: 79, size: 'medium' },
    ),
  })
  .map((o) => {
    const x = [o.x0];
    const y = [o.y0];
    const t = [0];
    const p = [o.p0];
    const a = [o.a0];
    let h = o.heading;
    for (const s of o.steps) {
      h += s.turn;
      x.push((x[x.length - 1] ?? 0) + s.len * Math.cos(h));
      y.push((y[y.length - 1] ?? 0) + s.len * Math.sin(h));
      t.push((t[t.length - 1] ?? 0) + s.dt);
      p.push(clamp((p[p.length - 1] ?? 0) + s.dp, 0, 1));
      a.push(clamp((a[a.length - 1] ?? 0) + s.da, 0, HALF_PI));
    }
    return makeStroke({
      tool: TOOL.pencil,
      style: { width: o.width, stabiliser: o.stabiliser },
      x,
      y,
      t,
      pressureMode: o.mode,
      ...(o.mode === 'measured' ? { pressure: p } : {}),
      ...(o.angles ? { altitude: a, azimuth: a.map(() => o.az) } : {}),
    });
  });

/**
 * Long pencil strokes, so that holes settle well before the last reading (fast-check's bias
 * makes most of `pencilStrokeArb`'s steps zero or tiny): 60–300 pt in steps of 0.5–4 pt at
 * 4–12 ms, the heading turning by up to ±0.3 rad and pressure and altitude walking by up to
 * ±0.1 per step (a seeded run, too long for an `fc.array`); any width, stabiliser and mode.
 */
const longPencilArb: fc.Arbitrary<StrokeData> = fc
  .record({
    width: fc.integer({ min: 1, max: 96 }).map((v) => v / 4),
    stabiliser: fc.constantFrom(0, 0, 25, 60, 100),
    mode: fc.constantFrom<PressureMode>('measured', 'measured', 'simulated', 'none'),
    angles: fc.boolean(),
    x0: fc.double({ min: -500, max: 500, noNaN: true }),
    y0: fc.double({ min: -500, max: 500, noNaN: true }),
    length: fc.double({ min: 60, max: 300, noNaN: true }),
    step: fc.double({ min: 0.5, max: 4, noNaN: true }),
    seed: fc.nat(),
  })
  .map((o) => {
    const rand = mulberry32(o.seed);
    const n = Math.ceil(o.length / o.step);
    const az = rand() * 6.28;
    let h = (rand() * 2 - 1) * Math.PI;
    const x = [o.x0];
    const y = [o.y0];
    const t = [0];
    const p = [rand()];
    const a = [rand() * HALF_PI];
    for (let i = 0; i < n; i++) {
      h += (rand() - 0.5) * 0.6;
      x.push((x[i] ?? 0) + o.step * Math.cos(h));
      y.push((y[i] ?? 0) + o.step * Math.sin(h));
      t.push((t[i] ?? 0) + 4 + rand() * 8);
      p.push(clamp((p[i] ?? 0) + (rand() - 0.5) * 0.2, 0, 1));
      a.push(clamp((a[i] ?? 0) + (rand() - 0.5) * 0.2, 0, HALF_PI));
    }
    return makeStroke({
      tool: TOOL.pencil,
      style: { width: o.width, stabiliser: o.stabiliser },
      x,
      y,
      t,
      pressureMode: o.mode,
      ...(o.mode === 'measured' ? { pressure: p } : {}),
      ...(o.angles ? { altitude: a, azimuth: a.map(() => az) } : {}),
    });
  });

/** Feeds sample i of a stored stroke to a core exactly as `feedStroke` does; returns the time code. */
function feedSample(core: InkCore, s: StrokeData, i: number, tq: number): number {
  const c = s.samples;
  const q = Math.max(tq, quantTime((c.t[i] ?? 0) - (c.t[0] ?? 0)));
  coreAdd(
    core,
    snapPos(clampPosition(c.x[i] ?? 0)),
    snapPos(clampPosition(c.y[i] ?? 0)),
    dequantTime(q),
    c.pressure ? dequantPressure(quantPressure(c.pressure[i] ?? 0)) : 0,
    c.altitude ? dequantAltitude(quantAltitude(c.altitude[i] ?? 0)) : 0,
    c.azimuth ? dequantAngle(quantAngle(c.azimuth[i] ?? 0)) : 0,
    c.twist ? dequantAngle(quantAngle(c.twist[i] ?? 0)) : 0,
  );
  return q;
}

function pathDistance(path: readonly Point[], px: number, py: number): number {
  let best = Infinity;
  for (let j = 0; j + 1 < path.length; j++) {
    const a = path[j] ?? { x: 0, y: 0 };
    const b = path[j + 1] ?? a;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const u = l2 > 0 ? clamp(((px - a.x) * dx + (py - a.y) * dy) / l2, 0, 1) : 0;
    best = Math.min(best, Math.hypot(a.x + u * dx - px, a.y + u * dy - py));
  }
  return best;
}

/** Raw polyline length of a stroke's samples (pt). */
function rawLength(s: StrokeData): number {
  const { x, y } = s.samples;
  let len = 0;
  for (let i = 1; i < x.length; i++) {
    len += Math.hypot((x[i] ?? 0) - (x[i - 1] ?? 0), (y[i] ?? 0) - (y[i - 1] ?? 0));
  }
  return len;
}

/** A small seeded generator (mulberry32) for sample runs too long for an `fc.array`. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth centreline for the monotonicity pairs (pressure and angle planes come per pair). */
interface Spine {
  readonly width: number;
  readonly x: number[];
  readonly y: number[];
  readonly az: number;
}

/**
 * Width 2–16 pt, 150–300 pt long in steps of 1–3 pt, turning by at most π/2 in all: the
 * curvature radius stays ≥ 95 pt, above the widest half-width (20 pt), so the body never folds.
 */
const spineArb: fc.Arbitrary<Spine> = fc
  .record({
    width: fc.integer({ min: 8, max: 64 }).map((v) => v / 4),
    x0: fc.double({ min: -300, max: 300, noNaN: true }),
    y0: fc.double({ min: -300, max: 300, noNaN: true }),
    heading: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
    turn: fc.double({ min: -HALF_PI, max: HALF_PI, noNaN: true }),
    step: fc.double({ min: 1, max: 3, noNaN: true }),
    length: fc.double({ min: 150, max: 300, noNaN: true }),
    az: fc.double({ min: 0, max: 6.28, noNaN: true }),
  })
  .map((o) => {
    const n = Math.ceil(o.length / o.step);
    const x = [o.x0];
    const y = [o.y0];
    let h = o.heading;
    for (let i = 0; i < n; i++) {
      h += o.turn / n;
      x.push((x[i] ?? 0) + o.step * Math.cos(h));
      y.push((y[i] ?? 0) + o.step * Math.sin(h));
    }
    return { width: o.width, x, y, az: o.az };
  });

/** A measured pencil stroke along a spine, moved by (dx, dy), at constant pressure (and altitude). */
function spineStroke(
  sp: Spine,
  pressure: number,
  altitude: number | null,
  dx = 0,
  dy = 0,
): StrokeData {
  return makeStroke({
    tool: TOOL.pencil,
    style: { width: sp.width, stabiliser: 0 },
    x: sp.x.map((v) => v + dx),
    y: sp.y.map((v) => v + dy),
    pressureMode: 'measured',
    pressure: sp.x.map(() => pressure),
    ...(altitude === null
      ? {}
      : { altitude: sp.x.map(() => altitude), azimuth: sp.x.map(() => sp.az) }),
  });
}

/** Scanline spacing (pt) of the coverage measurement: at least 6 lines across the smallest hole. */
const COVERAGE_DY = 0.05;

/** Placements per mean-coverage measurement. */
const PHASES = 8;

/**
 * Where a monotonicity stroke is placed: `PHASES` moves by whole cells to unrelated cells (7 and
 * 11 cells per step, so every placement meets other teeth) plus a fraction of a cell, with the
 * x and y fractions spread evenly over [0, 1) (k/8 and 3k mod 8 / 8). The grain is anchored to
 * the page, so the cells one stroke meets depend on where it lands; the coverage the pencil
 * promises is the mean over where it lands, and these placements sample it evenly.
 */
function placements(width: number): [number, number][] {
  const cell = grainCell(Math.fround(width));
  return Array.from({ length: PHASES }, (_, k) => [
    cell * (7 * k + k / PHASES),
    cell * (11 * k + ((3 * k) % PHASES) / PHASES),
  ]);
}

/**
 * Allowed drop of mean coverage within a monotonicity pair. Mean coverage over placements is
 * monotone by construction: pressure changes only which cells hold a hole (the hole size, the
 * lattice and the share of the body that can hold holes stay the same), and a more upright
 * pencil keeps more cells solid and also narrows the share that can hold holes. `PHASES`
 * placements sample that mean with a little noise: the worst drop measured on adversarial
 * lattice-aligned lines was 0.0001 (`docs/notes/B1p.md`), while a pressure step of 0.25 raises
 * the coverage formula by at least 0.0875. A single placement can drop by a few hundredths at
 * narrow widths (a lattice row enters the band that can hold holes), hence the mean.
 */
const MONOTONE_TOL = 1e-3;

/**
 * Mean coverage of a spine stroke over `placements` (total filled over total body area, rastered
 * under nonzero on page-anchored scanlines).
 */
function meanCoverage(sp: Spine, pressure: number, altitude: number | null): number {
  let full = 0;
  let body = 0;
  for (const [dx, dy] of placements(sp.width)) {
    const a = gridAreas(outlineStroke(spineStroke(sp, pressure, altitude, dx, dy)), COVERAGE_DY);
    full += a.full;
    body += a.body;
  }
  return full / body;
}

// ---------------------------------------------------------------------------------------------

describe('pencil and tape pens (B1p)', () => {
  it('canRender is true for the integer tools 1–6 only; the algorithm version stays 1', () => {
    for (const tool of [1, 2, 3, 4, 5, 6]) {
      expect(canRender({ tool: tool as ToolCode })).toBe(true);
    }
    for (const tool of [0, 7, 8, 255, -1, 2.5, NaN, Infinity]) {
      expect(canRender({ tool: tool as ToolCode })).toBe(false);
    }
    expect(INK_ALGORITHM_VERSION).toBe(1);
    expect(SUPPORTED_ALGORITHM_VERSIONS).toEqual([1]);
  });

  it('profiles: the pencil is round and untapered, the tape flat and untapered', () => {
    for (const w of [0.25, 0.5, 2, 15, 16, 40]) {
      const endNoise = Math.min(3, 0.2 * w);
      const common = { smoothing: 0.5, taperStart: 0, taperEnd: 0, endNoise, shortRange: 0 };
      expect(penProfile(TOOL.pencil, w)).toEqual({ ...common, cap: 'round' });
      expect(penProfile(TOOL.tape, w)).toEqual({ ...common, cap: 'flat' });
    }
  });

  it('pencil width factors: pressure 0.65–1, tilt 1–2.5 below the 60° onset', () => {
    expect(pencilTilt(HALF_PI)).toBe(0);
    expect(pencilTilt(PENCIL_TILT_ONSET)).toBe(0);
    expect(pencilTilt(PENCIL_TILT_ONSET / 2)).toBeCloseTo(0.5, 12);
    expect(pencilTilt(0)).toBe(1);
    expect(pencilTilt(-1)).toBe(1);
    expect(pencilTilt(NaN)).toBe(0);
    expect(pencilPressureWiden(0)).toBe(PENCIL_PRESSURE_WIDTH_MIN);
    expect(pencilPressureWiden(0.5)).toBeCloseTo(0.825, 12);
    expect(pencilPressureWiden(1)).toBe(1);
    expect(pencilPressureWiden(2)).toBe(1);
    expect(pencilPressureWiden(-1)).toBe(PENCIL_PRESSURE_WIDTH_MIN);
    expect(pencilPressureWiden(NaN)).toBe(PENCIL_PRESSURE_WIDTH_MIN);
    expect(pencilTiltWiden(HALF_PI)).toBe(1);
    expect(pencilTiltWiden(PENCIL_TILT_ONSET / 2)).toBeCloseTo(1.375, 12);
    expect(pencilTiltWiden(0)).toBe(PENCIL_MAX_TILT_WIDEN);
    // Half-widths: upright at full pressure, upright at zero pressure, flat at full pressure.
    expect(penHalfWidth(TOOL.pencil, 6, 1, 1, 0, 1, 0)).toBe(3);
    expect(penHalfWidth(TOOL.pencil, 6, 0, 1, 0, 1, 0)).toBeCloseTo(1.95, 12);
    expect(penHalfWidth(TOOL.pencil, 6, 1, 1, 0, 1, 0, 0)).toBe(7.5);
    // The tape ignores pressure and tilt.
    for (const [p, alt] of [
      [0, 0],
      [1, HALF_PI],
      [0.3, 0.2],
    ] as const) {
      expect(penHalfWidth(TOOL.tape, 12, p, 0.6, 0.8, 1, 0, alt)).toBe(6);
    }
    // A pencil tap's extent is its width across any direction.
    expect(tapHalfWidth(TOOL.pencil, 6, 0.3, 0.6, 0.8, 0, 1, 0.4)).toBe(
      penHalfWidth(TOOL.pencil, 6, 0.3, -1, 0, 0, 1, 0.4),
    );
    expect(maxHalfWidth(TOOL.pencil, 6)).toBe(7.5);
    expect(maxHalfWidth(TOOL.tape, 12)).toBe(6);
    expect(maxFootprintRadius({ tool: TOOL.pencil, style: style({ width: 6 }) })).toBeCloseTo(
      7.65,
      12,
    );
    expect(maxFootprintRadius({ tool: TOOL.pencil, style: style({ width: 1e-6 }) })).toBe(
      MIN_RADIUS,
    );
  });

  it('the pencil half-width is non-decreasing in pressure, non-increasing in altitude and bounded', () => {
    const unit = fc.double({ min: -0.5, max: 1.5, noNaN: true });
    const angle = fc.double({ min: -0.5, max: 2, noNaN: true });
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 400 }).map((v) => v / 8),
        unit,
        unit,
        angle,
        angle,
        (w, p1, p2, a1, a2) => {
          const [plo, phi] = p1 <= p2 ? [p1, p2] : [p2, p1];
          const [alo, ahi] = a1 <= a2 ? [a1, a2] : [a2, a1];
          const hw = (p: number, a: number): number =>
            penHalfWidth(TOOL.pencil, w, p, 1, 0, 1, 0, a);
          expect(hw(plo, alo)).toBeLessThanOrEqual(hw(phi, alo));
          expect(hw(plo, alo)).toBeGreaterThanOrEqual(hw(plo, ahi));
          expect(hw(plo, ahi)).toBeGreaterThanOrEqual((w / 2) * PENCIL_PRESSURE_WIDTH_MIN);
          expect(hw(phi, alo)).toBeLessThanOrEqual(maxHalfWidth(TOOL.pencil, w));
        },
      ),
      seeded(RUNS.ranges),
    );
  });

  it('coverage: 0.25 floor, 0.95 at full pressure upright, non-decreasing in pressure and altitude', () => {
    expect(pencilCoverage(0, HALF_PI)).toBe(PENCIL_MIN_COVERAGE);
    expect(pencilCoverage(0, 0)).toBe(PENCIL_MIN_COVERAGE);
    expect(pencilCoverage(NaN, 1)).toBe(PENCIL_MIN_COVERAGE);
    expect(pencilCoverage(1, HALF_PI)).toBeCloseTo(PENCIL_MAX_COVERAGE, 12);
    expect(pencilCoverage(1, 0)).toBeCloseTo(0.6, 12);
    expect(pencilCoverage(0.5, HALF_PI)).toBeCloseTo(0.6, 12);
    expect(pencilCoverage(2, HALF_PI)).toBe(pencilCoverage(1, HALF_PI));
    const unit = fc.double({ min: -0.5, max: 1.5, noNaN: true });
    const angle = fc.double({ min: -0.5, max: 2, noNaN: true });
    fc.assert(
      fc.property(unit, unit, angle, angle, (p1, p2, a1, a2) => {
        const [plo, phi] = p1 <= p2 ? [p1, p2] : [p2, p1];
        const [alo, ahi] = a1 <= a2 ? [a1, a2] : [a2, a1];
        const c = pencilCoverage(plo, alo);
        expect(c).toBeGreaterThanOrEqual(PENCIL_MIN_COVERAGE);
        expect(c).toBeLessThanOrEqual(PENCIL_MAX_COVERAGE);
        expect(c).toBeLessThanOrEqual(pencilCoverage(phi, alo));
        expect(c).toBeLessThanOrEqual(pencilCoverage(plo, ahi));
      }),
      seeded(RUNS.ranges),
    );
  });
});

/** [ix, iy, toothAt × 2^32, jitter x, jitter y, turn] of fixed cells (frozen for version 1). */
const FROZEN: readonly (readonly [number, number, number, number, number, number])[] = [
  [0, 0, 1738713326, 0.0203924560546875, -0.09674560546875001, 3],
  [1, 0, 3414553488, 0.0383880615234375, -0.06757324218750001, 3],
  [0, 1, 275405377, -0.11096435546875001, -0.05438842773437501, 1],
  [-1, -1, 639912312, 0.04511291503906251, 0.0756524658203125, 7],
  [123, -456, 4275819668, -0.06714599609375001, -0.0021319580078125004, 7],
  [2147483647, -2147483648, 1246410550, -0.04080200195312501, -0.1297930908203125, 5],
  [1000000, 7, 1833750469, 0.057225341796875, 0.12682373046875, 4],
  [-37, 4096, 1093424418, -0.019439697265625003, -0.061566162109375, 4],
];

const EXPECTED_CONSTANTS = [
  'PENCIL_FULL_PRESSURE',
  'PENCIL_GRAIN_AREA_PT',
  'PENCIL_GRAIN_CELL_PT',
  'PENCIL_GRAIN_HOLE_PT',
  'PENCIL_GRAIN_JITTER',
  'PENCIL_GRAIN_MARGIN',
  'PENCIL_GRAIN_MAX_CELLS',
  'PENCIL_GRAIN_MAX_VISITS',
  'PENCIL_GRAIN_MAX_WIDTH_PT',
  'PENCIL_GRAIN_TURNS',
  'PENCIL_MAX_COVERAGE',
  'PENCIL_MAX_TILT_WIDEN',
  'PENCIL_MIN_COVERAGE',
  'PENCIL_PRESSURE_WIDTH_MIN',
  'PENCIL_SMOOTHING',
  'PENCIL_TILT_LIGHTEN',
  'PENCIL_TILT_ONSET',
  'TAPE_REVEALED_ALPHA',
  'TAPE_SMOOTHING',
];

describe('pencil grain lattice (B1p)', () => {
  it('the tooth, jitter and turn of fixed cells are frozen; cells wrap modulo 2^32', () => {
    for (const [ix, iy, h, jx, jy, turn] of FROZEN) {
      expect(toothAt(ix, iy)).toBe(h / 4294967296);
      expect(grainJitter(ix, iy)).toEqual([jx, jy]);
      expect(grainTurn(ix, iy)).toBe(turn);
    }
    expect(grainHash(2 ** 32, 5, 9)).toBe(grainHash(0, 5, 9));
    expect(grainHash(-1, 0, 0)).toBe(grainHash(4294967295, 0, 0));
  });

  it('tooth in [0, 1), jitter in [−J, J), turn in 0..TURNS−1 for any int32 cell', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (ix, iy) => {
        const t = toothAt(ix, iy);
        expect(t >= 0 && t < 1).toBe(true);
        for (const j of grainJitter(ix, iy)) {
          expect(j >= -PENCIL_GRAIN_JITTER && j < PENCIL_GRAIN_JITTER).toBe(true);
        }
        const turn = grainTurn(ix, iy);
        expect(Number.isInteger(turn) && turn >= 0 && turn < PENCIL_GRAIN_TURNS).toBe(true);
      }),
      seeded(RUNS.lattice),
    );
  });

  it('every pencil and tape constant is exported from index.ts, finite and positive', () => {
    const exported: Record<string, unknown> = { ...ink };
    const names = Object.keys(exported)
      .filter((k) => /^(PENCIL|TAPE)_/.test(k))
      .sort();
    expect(names).toEqual([...EXPECTED_CONSTANTS].sort());
    for (const k of names) {
      const v = exported[k];
      if (k === 'TAPE_REVEALED_ALPHA') {
        expect(v).toMatch(/^[0-9A-F]{2}$/);
        const alpha = Number.parseInt(String(v), 16);
        expect(alpha >= 0x40 && alpha <= 0x66).toBe(true);
        continue;
      }
      expect(typeof v).toBe('number');
      expect(Number.isFinite(v)).toBe(true);
      expect(v as number).toBeGreaterThan(0);
    }
  });

  it('grain geometry: holes never overlap, 8 turns cover a quarter turn, the cell grows with the width', () => {
    for (const w of [0.25, 0.5, 1, 2, 4, 8, 16, 24, 1e6]) {
      const cell = grainCell(Math.fround(w));
      expect(cell).toBeGreaterThanOrEqual(PENCIL_GRAIN_CELL_PT);
      const side = grainHoleSide(cell);
      expect(side / cell).toBeCloseTo(PENCIL_GRAIN_HOLE_PT / PENCIL_GRAIN_CELL_PT, 12);
      // Neighbouring hole centres are at least (1 − 2J)·cell apart, more than two half-diagonals.
      expect((1 - 2 * PENCIL_GRAIN_JITTER) * cell).toBeGreaterThan(2 * side * Math.SQRT1_2);
      expect(grainClearance(cell)).toBeCloseTo(
        side * Math.SQRT1_2 + PENCIL_GRAIN_MARGIN * cell,
        12,
      );
    }
    expect(grainCell(1)).toBe(PENCIL_GRAIN_CELL_PT);
    expect(grainCell(16)).toBe(Math.sqrt(5));
    expect((PENCIL_GRAIN_TURNS * Math.PI) / 16).toBeCloseTo(HALF_PI, 15);
  });

  it('grainCell rounds the width to f32 like stored strokes; NaN, zero or negative give the floor cell', () => {
    // The cell outlineStroke and the builder use, whatever the caller passes.
    for (const w of [0.3, 2.4, 16.1, 1000.7, 123456.789]) {
      expect(Math.fround(w)).not.toBe(w);
      expect(grainCell(w)).toBe(grainCell(Math.fround(w)));
    }
    expect(grainCell(2.4)).not.toBe(
      Math.sqrt(PENCIL_GRAIN_AREA_PT * maxHalfWidth(TOOL.pencil, 2.4)),
    );
    // Idempotent for stored (f32) widths: the formula of B1p, so no golden moves.
    for (const w of [0.25, 0.5, 1, 1.5, 2.4, 4, 8, 16, 24, 1000.7, PENCIL_GRAIN_MAX_WIDTH_PT]) {
      const f = Math.fround(w);
      const before = Math.max(
        PENCIL_GRAIN_CELL_PT,
        Math.sqrt(PENCIL_GRAIN_AREA_PT * maxHalfWidth(TOOL.pencil, f)),
      );
      expect(grainCell(f)).toBe(before);
    }
    for (const w of [NaN, 0, -0, -1, -1e30, -Infinity, 1e-50]) {
      expect(grainCell(w)).toBe(PENCIL_GRAIN_CELL_PT);
    }
  });

  it('writeHole: a clockwise square of the given side, centred, turned by k·π/16', () => {
    const side = 0.4;
    for (let turn = 0; turn < PENCIL_GRAIN_TURNS; turn++) {
      const q: number[] = [];
      writeHole(q, 3.5, -2.25, side, turn);
      expect(q).toHaveLength(8);
      expect(shoelace(q, 0, 4)).toBeCloseTo(-side * side, 12);
      const [cx, cy] = holeCentre(q, 0);
      expect(cx).toBeCloseTo(3.5, 12);
      expect(cy).toBeCloseTo(-2.25, 12);
      for (let v = 0; v < 4; v++) {
        const dx = (q[v * 2] ?? 0) - 3.5;
        const dy = (q[v * 2 + 1] ?? 0) + 2.25;
        expect(Math.hypot(dx, dy)).toBeCloseTo(side * Math.SQRT1_2, 12);
      }
      // The first corner sits at π/4 + turn·π/16 from the centre.
      const a = Math.atan2((q[1] ?? 0) + 2.25, (q[0] ?? 0) - 3.5);
      expect(a).toBeCloseTo(Math.PI / 4 + (turn * Math.PI) / 16, 12);
    }
  });

  it('holeFits: the clearance disc must miss every traced corner triangle, either winding', () => {
    const square = Float64Array.of(0, 0, 10, 0, 10, 10, 0, 10);
    const reversed = Float64Array.of(0, 10, 10, 10, 10, 0, 0, 0);
    for (const poly of [square, reversed]) {
      expect(holeFits(poly, 4, 5, 5, 1)).toBe(true);
      // The corner triangles' long sides are 5/√2 ≈ 3.536 from the centre.
      expect(holeFits(poly, 4, 5, 5, 3.5)).toBe(true);
      expect(holeFits(poly, 4, 5, 5, 3.6)).toBe(false);
      expect(holeFits(poly, 4, 1, 1, 0.1)).toBe(false);
      expect(holeFits(poly, 4, 15, 5, 1)).toBe(false);
      expect(holeFits(poly, 2, 5, 5, 1)).toBe(false);
    }
  });
});

describe('pencil outlines (B1p)', () => {
  it('golden fixtures: one body contour, then reverse-wound hole quads on the lattice inside it', () => {
    for (const { name, stroke } of pencilGoldenStrokes()) {
      const o = outlineStroke(stroke);
      expect(grainProblem(o, stroke.style.width), name).toBeNull();
      const body = bodyOutline(o).points;
      expect(shoelace(body, 0, body.length / 2), name).toBeGreaterThan(0);
      const q = holeQuads(o);
      for (let h = 0; h < q.length / 8; h++) {
        expect(shoelace(q, h * 4, h * 4 + 4), name).toBeLessThan(0);
      }
      if (!name.endsWith('dot') && !name.endsWith('tap')) {
        expect(q.length, name).toBeGreaterThan(0);
      }
    }
  });

  it('golden outlines (algorithmVersion 1): body within 1e-9 pt, hole cells exact, holes by digest', () => {
    expect(INK_ALGORITHM_VERSION).toBe(1);
    const strokes = pencilGoldenStrokes();
    expect(Object.keys(PENCIL_GOLDEN)).toEqual(strokes.map((g) => g.name));
    for (const { name, stroke } of strokes) {
      const want = PENCIL_GOLDEN[name] ?? { body: [], cells: [], holes: '' };
      const o = outlineStroke(stroke);
      const body = bodyOutline(o).points;
      expect(body.length, name).toBe(want.body.length);
      let worst = 0;
      for (let i = 0; i < body.length; i++) {
        worst = Math.max(worst, Math.abs((body[i] ?? 0) - (want.body[i] ?? 0)));
      }
      expect(worst, name).toBeLessThanOrEqual(1e-9);
      const q = holeQuads(o);
      const cell = grainCell(Math.fround(stroke.style.width));
      const cells: number[] = [];
      for (let h = 0; h < q.length / 8; h++) {
        const [cx, cy] = holeCentre(q, h);
        cells.push(Math.floor(cx / cell), Math.floor(cy / cell));
      }
      expect(cells, name).toEqual(want.cells);
      expect(goldenDigest(q), name).toBe(want.holes);
    }
  });

  it('traceOutline: bodyOnly traces the body alone; tape and tools 1–4 trace the same either way', () => {
    const calls = (o: Outline, bodyOnly: boolean): string[] => {
      const log: string[] = [];
      const sink: PathSink = {
        moveTo: (x, y) => log.push(`M${String(x)},${String(y)}`),
        lineTo: (x, y) => log.push(`L${String(x)},${String(y)}`),
        quadraticCurveTo: (cx, cy, x, y) =>
          log.push(`Q${String(cx)},${String(cy)},${String(x)},${String(y)}`),
        closePath: () => log.push('Z'),
      };
      traceOutline(o, sink, { bodyOnly });
      return log;
    };
    const moves = (log: string[]): number => log.filter((c) => c.startsWith('M')).length;
    const pencil = pencilGoldenStrokes().find((g) => g.name === 'pencil measured');
    expect(pencil).toBeDefined();
    if (pencil === undefined) return;
    const o = outlineStroke(pencil.stroke);
    const holes = holeQuads(o).length / 8;
    expect(holes).toBeGreaterThan(0);
    expect(moves(calls(o, true))).toBe(1);
    expect(moves(calls(o, false))).toBe(1 + holes);
    expect(calls(o, true)).toEqual(calls(bodyOutline(o), false));
    const tape = outlineStroke(
      makeStroke({ tool: TOOL.tape, style: { width: 12 }, x: [0, 20, 40], y: [0, 5, 0] }),
    );
    expect(calls(tape, true)).toEqual(calls(tape, false));
    for (const { stroke } of goldenStrokes()) {
      const other = outlineStroke(stroke);
      expect(calls(other, true)).toEqual(calls(other, false));
    }
  });

  it('strokeTouches counts the body only: erasing over a grain hole still erases the stroke', () => {
    const pencil = pencilGoldenStrokes().find((g) => g.name === 'pencil measured');
    expect(pencil).toBeDefined();
    if (pencil === undefined) return;
    const o = outlineStroke(pencil.stroke);
    const [cx, cy] = holeCentre(holeQuads(o), 0);
    // Paper shows at the hole centre (winding 0), inside the body (winding ≠ 0).
    expect(windingField(o)(cx, cy)).toBe(0);
    expect(windingField(bodyOutline(o))(cx, cy)).not.toBe(0);
    expect(strokeTouches(o, [{ x: cx, y: cy }], 0.05)).toBe(true);
    expect(strokeTouches(o, [{ x: cx + 1000, y: cy }], 0.05)).toBe(false);
  });

  it('self-overlap: a hole under another pass of the same stroke stays graphite; elsewhere paper shows', () => {
    // A hairpin out along y = 0.21 and back along y = 2.21 at 8 pt and measured pressure 0
    // (half-width 2.6 pt, coverage 0.25): the passes overlap in a 3.2 pt band where the traced
    // body winds twice. A reverse-wound hole there leaves winding 1 (filled: darker graphite,
    // spec item 5); where the body winds once, the hole leaves 0 and the paper shows.
    const x: number[] = [];
    const y: number[] = [];
    for (let i = 0; i <= 100; i++) {
      x.push(i + 0.37);
      y.push(0.21);
    }
    for (let i = 100; i >= 0; i--) {
      x.push(i + 0.37);
      y.push(2.21);
    }
    const o = outlineStroke(
      makeStroke({
        tool: TOOL.pencil,
        style: { width: 8 },
        x,
        y,
        pressureMode: 'measured',
        pressure: x.map(() => 0),
      }),
    );
    expect(grainProblem(o, 8)).toBeNull();
    const body = windingField(bodyOutline(o));
    const full = windingField(o);
    const q = holeQuads(o);
    let hidden = 0;
    let shown = 0;
    for (let h = 0; h < q.length / 8; h++) {
      const [cx, cy] = holeCentre(q, h);
      const wb = Math.abs(body(cx, cy));
      expect(wb).toBeGreaterThan(0);
      expect(Math.abs(full(cx, cy))).toBe(wb - 1);
      if (wb >= 2) hidden++;
      else shown++;
    }
    expect(hidden).toBeGreaterThan(0);
    expect(shown).toBeGreaterThan(0);
  });

  it(
    'hostile records give finite outlines with a bounded hole count',
    () => {
      const cases = [
        makeStroke({
          tool: TOOL.pencil,
          style: { width: 16 },
          x: [0, 1e6],
          y: [0, 0],
          pressure: [0.1, 0.1],
        }),
        makeStroke({ tool: TOOL.pencil, style: { width: 1e30 }, x: [0, 10], y: [0, 0] }),
        makeStroke({ tool: TOOL.pencil, style: { width: 1e30 }, x: [5], y: [5] }),
        makeStroke({ tool: TOOL.pencil, style: { width: 1e-6 }, x: [0, 10, 20], y: [0, 5, 0] }),
      ];
      for (const s of cases) {
        const o = outlineStroke(s);
        expect(o.points.length).toBeGreaterThan(0);
        expect(o.points.every((v) => Number.isFinite(v))).toBe(true);
        expect(holeQuads(o).length / 8).toBeLessThanOrEqual(PENCIL_GRAIN_MAX_CELLS);
      }

      // Records the codec accepts, batch and streaming (E1). Wider than PENCIL_GRAIN_MAX_WIDTH_PT
      // there is no grain: before B1p-fix these widths hung (lattice indices past 2^53, so
      // `ix++` stood still). At 16 pt across the codec's whole range one segment spans more
      // lattice columns (rows) than the visit budget, so it spends the budget at once.
      const shapes: [string, number[], number[]][] = [
        ['horizontal', [10, 20], [0, 0]],
        ['vertical', [10, 10], [0, 20]],
        ['tap', [5], [5]],
      ];
      const stored: [string, number, number[], number[]][] = [
        ...[1e36, 3.4e38].flatMap((w) =>
          shapes.map(([name, x, y]): [string, number, number[], number[]] => [
            `${name} at width ${String(w)}`,
            w,
            x,
            y,
          ]),
        ),
        ['codec-wide horizontal', 16, [-MAX_ABS_POSITION, MAX_ABS_POSITION], [0, 0]],
        ['codec-wide vertical', 16, [0, 0], [-MAX_ABS_POSITION, MAX_ABS_POSITION]],
      ];
      const solid = (name: string, o: Outline): void => {
        expect(o.points.length, name).toBeGreaterThan(0);
        expect(
          o.points.every((v) => Number.isFinite(v)),
          name,
        ).toBe(true);
        expect(holeQuads(o), name).toHaveLength(0);
      };
      const streamed = (name: string, s: StrokeData): Outline => {
        const live = drive(
          {
            options: { tool: TOOL.pencil, style: s.style, pointerType: 'pen', twistSeen: false },
            readings: Array.from(s.samples.x, (x, i) => reading(x, s.samples.y[i] ?? 0, i * 8)),
            cuts: [1],
            views: [0, 1],
            reports: [true],
          },
          false,
        );
        expect(live.problem, name).toBeNull();
        expect(outlineDiff(outlineStroke(live.stroke), live.outline), name).toBeNull();
        return live.outline;
      };
      for (const [name, width, x, y] of stored) {
        const back = decodeStroke(
          encodeStroke(makeStroke({ tool: TOOL.pencil, style: { width }, x, y })),
        );
        expect(back.ok, name).toBe(true);
        if (!back.ok) continue;
        solid(name, outlineStroke(back.stroke));
        solid(name, streamed(name, back.stroke));
      }
      // In memory a stroke may hold any finite coordinate: the core clamps it to ±2^44 pt.
      const far = makeStroke({
        tool: TOOL.pencil,
        style: { width: 16 },
        x: [-1e300, 1e300],
        y: [1e300, 1e300],
      });
      solid('far', outlineStroke(far));
      solid('far', streamed('far', far));
      // A short stroke of normal width in the far corner of the codec's range keeps its grain,
      // batch and streaming alike: only spans the budget cannot walk lose it.
      const corner = decodeStroke(
        encodeStroke(
          makeStroke({
            tool: TOOL.pencil,
            style: { width: 16 },
            x: [MAX_ABS_POSITION - 20, MAX_ABS_POSITION - 10],
            y: [MAX_ABS_POSITION, MAX_ABS_POSITION],
          }),
        ),
      );
      expect(corner.ok).toBe(true);
      if (corner.ok) {
        for (const o of [outlineStroke(corner.stroke), streamed('corner', corner.stroke)]) {
          expect(o.points.every((v) => Number.isFinite(v))).toBe(true);
          expect(holeQuads(o).length).toBeGreaterThan(0);
        }
      }
    },
    SLOW,
  );

  it('a width that is not finite and > 0 as f32 is rejected everywhere, as the codec and builder did', () => {
    for (const width of [1e40, 1e-50]) {
      const s = makeStroke({ tool: TOOL.pencil, style: { width }, x: [0, 10], y: [0, 0] });
      expect(() => outlineStroke(s)).toThrow(/width/);
      expect(() => strokeSpine(s)).toThrow(/width/);
      expect(() => strokeBounds(s)).toThrow(/width/);
      expect(() => encodeStroke(s)).toThrow(/width/);
      expect(() =>
        createOutlineBuilder({
          tool: TOOL.pencil,
          style: s.style,
          pointerType: 'pen',
          twistSeen: false,
        }),
      ).toThrow(/width/);
    }
    // The widest and narrowest f32 widths still outline (solid past PENCIL_GRAIN_MAX_WIDTH_PT).
    for (const width of [3.4e38, 1e-45]) {
      const o = outlineStroke(
        makeStroke({ tool: TOOL.pencil, style: { width }, x: [0, 10], y: [0, 0] }),
      );
      expect(o.points.every((v) => Number.isFinite(v))).toBe(true);
      expect(holeQuads(o)).toHaveLength(0);
    }
  });

  it(
    'the grain reaches the end of long, dense shading; only hostile records reach its bounds',
    () => {
      // Held flat and pressed hard, the widest capsules overlap most: each segment visits about
      // 330 cells at 16 pt. Before the visit bound was split from the cell bound, the grain of
      // this line stopped at x = 424 and that of the zig-zag after 6 of its 20 passes.
      const flat = (width: number, p: number, x: number[], y: number[]): StrokeData =>
        makeStroke({
          tool: TOOL.pencil,
          style: { width },
          x,
          y,
          t: x.map((_, i) => i * 4),
          pressure: x.map(() => p),
          altitude: x.map(() => 0),
          azimuth: x.map(() => 1),
        });
      const grained = (
        s: StrokeData,
      ): {
        visits: number;
        cells: number;
        skips: number;
        settled: number;
        centres: [number, number][];
      } => {
        const core = createCore(coreConfigFor(s, false));
        feedStroke(core, s);
        const g = core.grain;
        if (g === null) throw new Error('a pencil core has grain state');
        const { visits, cells, skips, settled } = g;
        const o = renderOutline(TOOL.pencil, coreRender(core));
        expect(o.points.every((v) => Number.isFinite(v))).toBe(true);
        const q = holeQuads(o);
        const centres = Array.from({ length: q.length / 8 }, (_, h) => holeCentre(q, h));
        return { visits, cells, skips, settled, centres };
      };
      const xs = (n: number, step: number): number[] =>
        Array.from({ length: n }, (_, i) => 0.37 + i * step);
      const lastX = (centres: readonly [number, number][]): number =>
        centres.reduce((m, [x]) => Math.max(m, x), -Infinity);

      // A straight 3,000 pt line, samples 0.5 pt apart: holes in every 500 pt of it.
      const lineX = xs(6001, 0.5);
      const line = grained(
        flat(
          16,
          1,
          lineX,
          lineX.map(() => 5.11),
        ),
      );
      expect(line.visits / line.settled).toBeLessThan(400);
      expect(line.visits).toBeLessThan(PENCIL_GRAIN_MAX_VISITS / 4);
      expect(line.cells).toBeLessThan(PENCIL_GRAIN_MAX_CELLS / 8);
      // Columns a segment's capsule cannot reach are counted too: at most four per segment.
      expect(line.skips).toBeGreaterThan(0);
      expect(line.skips).toBeLessThanOrEqual(4 * line.settled);
      for (let band = 0; band < 6; band++) {
        const inBand = line.centres.filter(([x]) => x >= band * 500 && x < (band + 1) * 500);
        expect(inBand.length, `holes in band ${String(band)} (500 pt each)`).toBeGreaterThan(1000);
      }

      // Zig-zag shading: 20 passes of 200 pt, 0.6 × width apart, samples every 1 pt.
      const zx: number[] = [];
      const zy: number[] = [];
      for (let pass = 0; pass < 20; pass++) {
        for (let i = 0; i <= 200; i++) {
          zx.push(pass % 2 === 0 ? i : 200 - i);
          zy.push((pass + i / 200) * 9.6);
        }
      }
      const zig = grained(flat(16, 0.7, zx, zy));
      for (let pass = 0; pass < 20; pass++) {
        const inPass = zig.centres.filter(([, y]) => y >= pass * 9.6 && y < (pass + 1) * 9.6);
        expect(inPass.length, `holes in pass ${String(pass)}`).toBeGreaterThan(50);
      }

      // Hostile: 1,000 pt wide, so every segment revisits about 900 cells; the visit bound
      // stops the grain about 2,000 pt in and the rest of the 20,000 pt body is solid graphite.
      const wideX = xs(20001, 1);
      const wide = grained(
        flat(
          1000,
          1,
          wideX,
          wideX.map(() => 5.11),
        ),
      );
      expect(wide.visits).toBe(PENCIL_GRAIN_MAX_VISITS);
      expect(wide.cells).toBeLessThan(PENCIL_GRAIN_MAX_CELLS);
      expect(lastX(wide.centres)).toBeLessThan(5000);

      // Hostile: segments 10⁶ pt long; the cell bound stops the grain first.
      const far = grained(
        makeStroke({
          tool: TOOL.pencil,
          style: { width: 16 },
          x: [0, 1e6, 2e6, 3e6],
          y: [0, 0, 0, 0],
          pressure: [0.1, 0.1, 0.1, 0.1],
        }),
      );
      expect(far.cells).toBe(PENCIL_GRAIN_MAX_CELLS);
      expect(far.visits).toBeLessThan(PENCIL_GRAIN_MAX_VISITS);
      expect(far.centres.length).toBeLessThanOrEqual(PENCIL_GRAIN_MAX_CELLS);
      expect(lastX(far.centres)).toBeLessThan(1e6);

      // Hostile: segments 4 × 10⁷ pt long span more lattice columns (or, upright, one column
      // more rows) than the visit bound, so the first one spends it at once: no cell decided.
      const span = [0, 4e7, 8e7, 1.2e8];
      const rest = span.map(() => 0);
      for (const [name, x, y] of [
        ['columns', span, rest],
        ['rows', rest, span],
      ] as const) {
        const long = grained(makeStroke({ tool: TOOL.pencil, style: { width: 16 }, x, y }));
        expect(long.settled, name).toBeGreaterThan(0);
        expect(long.visits, name).toBe(PENCIL_GRAIN_MAX_VISITS);
        expect(long.cells, name).toBe(0);
        expect(long.centres, name).toHaveLength(0);
      }

      // Up to PENCIL_GRAIN_MAX_WIDTH_PT a pencil has grain; the next f32 width has none.
      const atCap = makeStroke({
        tool: TOOL.pencil,
        style: { width: PENCIL_GRAIN_MAX_WIDTH_PT },
        x: [0, 10],
        y: [0, 0],
      });
      const pastCap: StrokeData = {
        ...atCap,
        style: { ...atCap.style, width: PENCIL_GRAIN_MAX_WIDTH_PT + 0.125 },
      };
      expect(Math.fround(pastCap.style.width)).toBe(PENCIL_GRAIN_MAX_WIDTH_PT + 0.125);
      expect(createCore(coreConfigFor(atCap, false)).grain).not.toBeNull();
      expect(createCore(coreConfigFor(pastCap, false)).grain).toBeNull();
      expect(holeQuads(outlineStroke(pastCap))).toHaveLength(0);
      // At the cap the narrowest capsule (no pressure, upright) of the first segment already
      // decides every cell the bound allows, so before B1p-fix every wider stroke that did not
      // hang spent its grain budget on its first segment (or its dot): no other output changes.
      const capLine = grained(
        makeStroke({
          tool: TOOL.pencil,
          style: { width: PENCIL_GRAIN_MAX_WIDTH_PT },
          x: [0, 1, 2, 3, 4].map((i) => i * 2 ** 23),
          y: [0, 0, 0, 0, 0],
          pressure: [0, 0, 0, 0, 0],
        }),
      );
      expect(capLine.settled).toBeGreaterThan(0);
      expect(capLine.cells).toBe(PENCIL_GRAIN_MAX_CELLS);
      expect(capLine.visits).toBeLessThan(PENCIL_GRAIN_MAX_VISITS);
      expect(capLine.centres.length).toBeGreaterThan(0);
      expect(lastX(capLine.centres)).toBeLessThan(2 ** 23);
      // The narrowest dot at the cap (no pressure, upright) has a lattice box of about 1,125^2
      // cells, 4.8 times the dot's 2^18 visits, so its walk stops in the box's left part.
      const tapQuads = holeQuads(
        outlineStroke(
          makeStroke({
            tool: TOOL.pencil,
            style: { width: PENCIL_GRAIN_MAX_WIDTH_PT },
            x: [0],
            y: [0],
            pressure: [0],
            altitude: [HALF_PI],
            azimuth: [0],
          }),
        ),
      );
      const tapCentres = Array.from({ length: tapQuads.length / 8 }, (_, h) =>
        holeCentre(tapQuads, h),
      );
      expect(tapCentres.length).toBeGreaterThan(0);
      expect(tapCentres.length).toBeLessThanOrEqual(PENCIL_GRAIN_MAX_CELLS);
      expect(lastX(tapCentres)).toBeLessThan(0);
    },
    SLOW,
  );

  it('lattice loops that cannot finish within the budget spend it at once, without walking', () => {
    // Through outlineStroke and the builder, positions are clamped to ±2^44 pt and the grain
    // stops at PENCIL_GRAIN_MAX_WIDTH_PT, so lattice indices stay safe integers. These synthetic
    // planes check the guards anyway: past 2^53 `ix++` would stand still.
    const core = createCore(
      coreConfigFor(makeStroke({ tool: TOOL.pencil, style: { width: 16 }, x: [0], y: [0] }), false),
    );
    const g = core.grain;
    if (g === null) throw new Error('a pencil core has grain state');
    const planes = (kx: number[], ky: number[]): GrainPlanes => ({
      K: kx.length,
      kx: Float64Array.from(kx),
      ky: Float64Array.from(ky),
      krun: Float64Array.from(kx, (x, k) =>
        k === 0 ? 0 : Math.hypot(x - (kx[0] ?? 0), (ky[k] ?? 0) - (ky[0] ?? 0)),
      ),
      kep: Float64Array.from(kx, () => 0.5),
      kalt: Float64Array.from(kx, () => HALF_PI),
    });
    const none = new Float64Array(0);
    const render = (p: GrainPlanes): number =>
      renderGrain(g, p, none, none, none, 0, 0, 0, 0).holes.length;
    expect(render(planes([1e20, 1e20 + 1e6], [0, 0]))).toBe(0);
    expect(render(planes([0, 0], [1e20, 1e20 + 1e6]))).toBe(0);
    expect(render(planes([0, 1e8], [0, 0]))).toBe(0);
    expect(render(planes([0, 0], [0, 1e8]))).toBe(0);
    // A render restores the budget it spent.
    expect([g.visits, g.cells, g.skips]).toEqual([0, 0, 0]);
    expect(dotGrain(g, planes([1e20], [1e20]), 8).holes).toHaveLength(0);
    expect(dotGrain(g, planes([0], [0]), 1e7).holes).toHaveLength(0);
    expect(dotGrain(g, planes([0], [0]), 8).holes.length).toBeGreaterThan(0);

    // Spent skipped columns stop the grain like spent visits or cells.
    const line = makeStroke({
      tool: TOOL.pencil,
      style: { width: 16 },
      x: [0, 50, 100],
      y: [0, 0, 0],
    });
    const holesWith = (skips: number): number => {
      const c = createCore(coreConfigFor(line, false));
      if (c.grain === null) throw new Error('a pencil core has grain state');
      c.grain.skips = skips;
      feedStroke(c, line);
      return holeQuads(renderOutline(TOOL.pencil, coreRender(c))).length;
    };
    expect(holesWith(0)).toBeGreaterThan(0);
    expect(holesWith(PENCIL_GRAIN_MAX_VISITS)).toBe(0);
    // A 1 pt vertical line exactly on a cell border (x = 0) reaches no lattice column: each
    // settled segment skips its four columns and visits none, so only the skip bound limits it.
    const border = makeStroke({
      tool: TOOL.pencil,
      style: { width: 1 },
      x: Array.from({ length: 101 }, () => 0),
      y: Array.from({ length: 101 }, (_, i) => i * 2),
    });
    const counts = (skips: number): { visits: number; skips: number } => {
      const c = createCore(coreConfigFor(border, false));
      if (c.grain === null) throw new Error('a pencil core has grain state');
      c.grain.skips = skips;
      feedStroke(c, border);
      return { visits: c.grain.visits, skips: c.grain.skips };
    };
    const free = counts(0);
    expect(free.visits).toBe(0);
    expect(free.skips).toBeGreaterThan(0);
    expect(free.skips % 4).toBe(0);
    // With one skip left, the walk stops at the bound inside the first segment, not after it.
    expect(counts(PENCIL_GRAIN_MAX_VISITS - 1)).toEqual({
      visits: 0,
      skips: PENCIL_GRAIN_MAX_VISITS,
    });
  });

  it('[D3] decode failures and unknown tools still give no outline and never throw', () => {
    const first = pencilGoldenStrokes()[0];
    expect(first).toBeDefined();
    if (first === undefined) return;
    const bytes = encodeStroke(first.stroke);
    for (const tool of [0, 7, 8, 255]) {
      const patched = bytes.slice();
      patched[1] = tool;
      const before = patched.slice();
      const r = decodeStroke(patched);
      expect(r).toEqual({ ok: false, reason: 'unknown-tool' });
      expect(patched).toEqual(before);
    }
    const stride = Math.max(1, Math.floor(bytes.length / 40));
    for (let len = 0; len < bytes.length; len += stride) {
      const cut = bytes.slice(0, len);
      expect(() => decodeStroke(cut)).not.toThrow();
      expect(decodeStroke(cut).ok).toBe(false);
    }
    // Pencil and tape records round-trip to the same outline bit for bit.
    for (const { name, stroke } of [...pencilGoldenStrokes(), ...goldenStrokes()]) {
      const back = decodeStroke(encodeStroke(stroke));
      expect(back.ok, name).toBe(true);
      if (!back.ok) continue;
      expect(outlineDiff(outlineStroke(back.stroke), outlineStroke(stroke)), name).toBeNull();
    }
  });
});

describe('pencil properties (B1p)', () => {
  it(
    '[E1] any push split plus peeks: finish().outline equals outlineStroke(finish().stroke) bit for bit, holes included',
    () => {
      let grained = 0;
      fc.assert(
        fc.property(gestureArb, (g) => {
          const live = drive(g, false);
          expect(live.problem).toBeNull();
          const batch = createOutlineBuilder(g.options);
          batch.push(g.readings);
          const once = batch.finish({ createdAt: HLC });
          expect(outlineDiff(once.outline, live.outline)).toBeNull();
          const bytes = encodeStroke(live.stroke);
          expect(encodeStroke(once.stroke)).toEqual(bytes);
          const back = decodeStroke(bytes);
          expect(back.ok).toBe(true);
          if (!back.ok) return;
          expect(outlineDiff(outlineStroke(back.stroke), live.outline)).toBeNull();
          expect(outlineDiff(outlineStroke(live.stroke), live.outline)).toBeNull();
          expect(encodeStroke(back.stroke)).toEqual(bytes);
          if (holeQuads(live.outline).length > 0) grained++;
        }),
        seeded(RUNS.e1),
      );
      expect(grained).toBeGreaterThan(RUNS.e1 / 4);
    },
    SLOW,
  );

  it(
    '[E1] dirtyBounds covers every changed segment and pixel after a sharp turn, holes included',
    () => {
      let changed = 0;
      fc.assert(
        fc.property(turnGestureArb, (g) => {
          const r = drive(g, true);
          expect(r.problem).toBeNull();
          changed += r.changed;
        }),
        seeded(RUNS.turns),
      );
      expect(changed).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    '[E1] dirtyBounds covers every changed pixel of dense handwriting, holes included',
    () => {
      let changed = 0;
      fc.assert(
        fc.property(denseGestureArb, (g) => {
          const r = drive(g, true);
          expect(r.problem).toBeNull();
          changed += r.changed;
        }),
        seeded(RUNS.dense),
      );
      expect(changed).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    'stored strokes: deterministic, finite, monotone time, inside strokeBounds, holes on the lattice inside the body',
    () => {
      const seen = { grained: 0 };
      fc.assert(
        fc.property(pencilStrokeArb, (s) => {
          expect(storedProblem(s, seen)).toBeNull();
        }),
        seeded(RUNS.stored),
      );
      expect(seen.grained).toBeGreaterThan(RUNS.stored / 4);
    },
    SLOW,
  );

  it(
    'builder-made strokes keep the stored-stroke invariants',
    () => {
      const seen = { grained: 0 };
      fc.assert(
        fc.property(
          fc.oneof(
            handReadingsArb('pen', true),
            handReadingsArb('touch', false),
            readingsArb({ angles: true, twist: true, wild: true, maxLength: 80 }),
          ),
          fc.integer({ min: 1, max: 96 }).map((v) => v / 4),
          fc.constantFrom(0, 0, 30, 100),
          (readings, width, stabiliser) => {
            const pointerType = readings[0]?.pointerType ?? 'pen';
            const b = createOutlineBuilder({
              tool: TOOL.pencil,
              style: style({ width, stabiliser }),
              pointerType,
              twistSeen: true,
            });
            b.push(readings);
            const { stroke } = b.finish({ createdAt: HLC });
            expect(storedProblem(stroke, seen)).toBeNull();
          },
        ),
        seeded(RUNS.built),
      );
      expect(seen.grained).toBeGreaterThan(RUNS.built / 4);
    },
    SLOW,
  );

  it(
    '[grain] page-anchored: the raster of the whole stroke equals the union of tile rasters',
    () => {
      let holePixels = 0;
      fc.assert(
        fc.property(
          pencilStrokeArb,
          fc.nat({ max: 3 }),
          fc.double({ min: 0.2, max: 0.8, noNaN: true }),
          fc.double({ min: 0.2, max: 0.8, noNaN: true }),
          (s, kind, fa, fb) => {
            const whole = outlineStroke(s);
            const box = outlineBounds(whole);
            if (box === null) return;
            const back = decodeStroke(encodeStroke(s));
            expect(back.ok).toBe(true);
            if (!back.ok) return;
            const again = outlineStroke(back.stroke);
            const step = Math.max(0.25, Math.max(box.w, box.h) / 200);
            const [i0, j0, cols, rows] = windowFor(box, step);
            const full = rasterize(whole, i0, j0, cols, rows, step);
            const body = rasterize(bodyOutline(whole), i0, j0, cols, rows, step);
            for (let k = 0; k < full.length; k++) {
              if (body[k] === 1 && full[k] === 0) holePixels++;
            }
            const ca = Math.max(1, Math.min(cols - 1, Math.floor(cols * fa)));
            const cb = Math.max(ca + 1, Math.min(cols - 1, Math.floor(cols * fb)));
            const ra = Math.max(1, Math.min(rows - 1, Math.floor(rows * fb)));
            const tiles: [number, number, number, number][] =
              kind === 0
                ? [
                    [0, 0, ca, rows],
                    [ca, 0, cols - ca, rows],
                  ]
                : kind === 1
                  ? [
                      [0, 0, cols, ra],
                      [0, ra, cols, rows - ra],
                    ]
                  : kind === 2
                    ? [
                        [0, 0, ca, ra],
                        [ca, 0, cols - ca, ra],
                        [0, ra, ca, rows - ra],
                        [ca, ra, cols - ca, rows - ra],
                      ]
                    : [
                        [0, 0, ca, rows],
                        [ca, 0, cb - ca, rows],
                        [cb, 0, cols - cb, rows],
                      ];
            let covered = 0;
            for (const [ti, tj, tc, tr] of tiles) {
              if (tc <= 0 || tr <= 0) continue;
              const tile = rasterize(again, i0 + ti, j0 + tj, tc, tr, step);
              for (let j = 0; j < tr; j++) {
                for (let i = 0; i < tc; i++) {
                  const want = full[(tj + j) * cols + ti + i];
                  if (tile[j * tc + i] !== want) {
                    throw new Error(`tile pixel (${String(ti + i)}, ${String(tj + j)}) differs`);
                  }
                  covered++;
                }
              }
            }
            expect(covered).toBe(cols * rows);
          },
        ),
        seeded(RUNS.tiles),
      );
      expect(holePixels).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    '[grain] precise erase: holes farther than D from every cut are identical in the pieces',
    () => {
      let kept = 0;
      let carried = 0;
      const caseArb = fc
        .record({
          width: fc.integer({ min: 2, max: 48 }).map((v) => v / 4),
          mode: fc.constantFrom<PressureMode>('measured', 'none', 'simulated'),
          stabiliser: fc.constantFrom(0, 0, 25),
          angles: fc.boolean(),
          x0: fc.double({ min: -200, max: 200, noNaN: true }),
          y0: fc.double({ min: -200, max: 200, noNaN: true }),
          slope: fc.double({ min: -1, max: 1, noNaN: true }),
          p0: fc.double({ min: 0, max: 1, noNaN: true }),
          a0: fc.double({ min: 0, max: HALF_PI, noNaN: true }),
          az: fc.double({ min: 0, max: 6.28, noNaN: true }),
          steps: fc.array(
            fc.record({
              dx: fc.double({ min: 1, max: 2, noNaN: true }),
              ds: fc.double({ min: -0.2, max: 0.2, noNaN: true }),
              dp: fc.double({ min: -0.1, max: 0.1, noNaN: true }),
              da: fc.double({ min: -0.1, max: 0.1, noNaN: true }),
            }),
            { minLength: 29, maxLength: 79, size: 'medium' },
          ),
          at: fc.double({ min: 0.15, max: 0.85, noNaN: true }),
          radius: fc.double({ min: 0.25, max: 4, noNaN: true }),
        })
        .map((o) => {
          const x = [o.x0];
          const y = [o.y0];
          const p = [o.p0];
          const a = [o.a0];
          let slope = o.slope;
          let gap = 0;
          for (const st of o.steps) {
            slope = clamp(slope + st.ds, -1, 1);
            const dx = st.dx * o.width;
            gap = Math.max(gap, Math.hypot(dx, slope * dx));
            x.push((x[x.length - 1] ?? 0) + dx);
            y.push((y[y.length - 1] ?? 0) + slope * dx);
            p.push(clamp((p[p.length - 1] ?? 0) + st.dp, 0, 1));
            a.push(clamp((a[a.length - 1] ?? 0) + st.da, 0, HALF_PI));
          }
          const stroke = makeStroke({
            tool: TOOL.pencil,
            style: { width: o.width, stabiliser: o.stabiliser },
            x,
            y,
            pressureMode: o.mode,
            ...(o.mode === 'measured' ? { pressure: p } : {}),
            ...(o.angles ? { altitude: a, azimuth: a.map(() => o.az) } : {}),
          });
          const k = Math.round(o.at * (x.length - 1));
          const r3 = 3 * maxFootprintRadius(stroke);
          const cx = x[k] ?? 0;
          const cy = y[k] ?? 0;
          const path: Point[] = [
            { x: cx, y: cy - r3 },
            { x: cx, y: cy + r3 },
          ];
          return { stroke, path, radius: o.radius, gap };
        });
      fc.assert(
        fc.property(caseArb, ({ stroke, path, radius, gap }) => {
          const pieces = preciseErase(stroke, path, radius);
          if (pieces === null) return;
          const w = Math.fround(stroke.style.width);
          const R = maxFootprintRadius(stroke);
          const D =
            tailWindow(penProfile(TOOL.pencil, w)) +
            4 * R +
            2 * grainClearance(grainCell(w)) +
            0.5 * w +
            2 * gap;
          const cuts: Point[] = [];
          for (const piece of pieces) {
            const { x, y } = piece.samples;
            cuts.push({ x: x[0] ?? 0, y: y[0] ?? 0 });
            cuts.push({ x: x[x.length - 1] ?? 0, y: y[y.length - 1] ?? 0 });
          }
          const far = (cx: number, cy: number): boolean =>
            cuts.every((c) => Math.hypot(c.x - cx, c.y - cy) > D);
          const oq = holeQuads(outlineStroke(stroke));
          const originalKeys = new Set<string>();
          for (let h = 0; h < oq.length / 8; h++) originalKeys.add(holeKey(oq, h));
          const pieceKeys = new Set<string>();
          for (const piece of pieces) {
            const pq = holeQuads(outlineStroke(piece));
            for (let h = 0; h < pq.length / 8; h++) {
              const key = holeKey(pq, h);
              pieceKeys.add(key);
              const [cx, cy] = holeCentre(pq, h);
              if (far(cx, cy)) {
                expect(originalKeys.has(key), `piece hole at (${String(cx)}, ${String(cy)})`).toBe(
                  true,
                );
                kept++;
              }
            }
          }
          for (let h = 0; h < oq.length / 8; h++) {
            const [cx, cy] = holeCentre(oq, h);
            if (far(cx, cy) && pathDistance(path, cx, cy) > radius + 2 * R) {
              expect(pieceKeys.has(holeKey(oq, h)), `hole at (${String(cx)}, ${String(cy)})`).toBe(
                true,
              );
              carried++;
            }
          }
        }),
        seeded(RUNS.erase),
      );
      expect(kept).toBeGreaterThan(0);
      expect(carried).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    '[monotone] mean coverage (filled over body area, rastered) rises with pressure and altitude; the half-width follows',
    () => {
      let worst = Infinity;
      let rose = 0;
      fc.assert(
        fc.property(
          spineArb,
          fc.double({ min: 0, max: 0.75, noNaN: true }),
          fc.double({ min: 0, max: 1, noNaN: true }),
          fc.option(fc.double({ min: 0, max: HALF_PI, noNaN: true }), { nil: null }),
          fc.double({ min: 0.3, max: 1, noNaN: true }),
          fc.double({ min: 0, max: HALF_PI - 0.26, noNaN: true }),
          fc.double({ min: 0, max: 1, noNaN: true }),
          (sp, pLo, u, alt, p, aLo, v) => {
            const pHi = Math.min(1, pLo + 0.25 + u * (0.75 - pLo));
            const aHi = Math.min(HALF_PI, aLo + 0.26 + v * (HALF_PI - 0.26 - aLo));
            const pairs: [number, number | null, number, number | null, number][] = [
              // More pressure: at least as wide and at least as dark.
              [pLo, alt, pHi, alt, 1],
              // More upright: at most as wide and at least as dark.
              [p, aLo, p, aHi, -1],
            ];
            for (const [p0, a0, p1, a1, widen] of pairs) {
              const margin = meanCoverage(sp, p1, a1) - meanCoverage(sp, p0, a0);
              worst = Math.min(worst, margin);
              if (margin > 0) rose++;
              expect(margin).toBeGreaterThanOrEqual(-MONOTONE_TOL);
              const a = strokeSpine(spineStroke(sp, p0, a0)).halfWidth;
              const b = strokeSpine(spineStroke(sp, p1, a1)).halfWidth;
              expect(b.length).toBe(a.length);
              expect(a.findIndex((h, k) => widen * ((b[k] ?? 0) - h) < 0)).toBe(-1);
            }
          },
        ),
        seeded(RUNS.monotone),
      );
      expect(rose).toBeGreaterThan(RUNS.monotone);
    },
    SLOW,
  );

  it(
    '[prefix] settled holes never change as the stroke grows; the last render equals outlineStroke',
    () => {
      // Runs in which holes settled before the last sample (the prefix check is not vacuous).
      let settledEarly = 0;
      fc.assert(
        fc.property(
          fc.oneof(pencilStrokeArb, longPencilArb),
          fc.array(fc.integer({ min: 1, max: 12 }), { minLength: 1, maxLength: 20 }),
          (s, batches) => {
            const core = createCore(coreConfigFor(s, false));
            const n = s.samples.x.length;
            let prev = new Float64Array(0);
            let prevFinal = 0;
            let tq = 0;
            let i = 0;
            let step = 0;
            let early = false;
            while (i < n) {
              const end = Math.min(n, i + (batches[step % batches.length] ?? 1));
              for (; i < end; i++) tq = feedSample(core, s, i, tq);
              step++;
              const r = coreRender(core);
              expect(r.finalHoles).toBeGreaterThanOrEqual(prevFinal);
              expect(r.finalHoles * 8).toBeLessThanOrEqual(r.holes.length);
              const keep = prevFinal * 8;
              expect(bitDiff(r.holes.subarray(0, keep), prev.subarray(0, keep))).toBeNull();
              if (i < n && r.finalHoles > 0) early = true;
              prev = r.holes.slice();
              prevFinal = r.finalHoles;
            }
            const last = renderOutline(TOOL.pencil, coreRender(core));
            expect(outlineDiff(last, outlineStroke(s))).toBeNull();
            const keep = prevFinal * 8;
            expect(bitDiff(holeQuads(last).subarray(0, keep), prev.subarray(0, keep))).toBeNull();
            if (early) settledEarly++;
          },
        ),
        seeded(RUNS.prefix),
      );
      expect(settledEarly).toBeGreaterThan(RUNS.prefix / 4);
    },
    SLOW,
  );

  it(
    '[fraction] holes take at most half of the body raster area: taps and strokes, widths 0.5–16, any coverage',
    () => {
      let worst = 0;
      let grained = 0;
      const check = (s: StrokeData): void => {
        const o = outlineStroke(s);
        const box = outlineBounds(o);
        expect(box).not.toBeNull();
        if (box === null) return;
        const lines = Math.min(2000, Math.max(50, Math.ceil(box.h / 0.02)));
        const body = filledArea(bodyOutline(o), lines);
        const full = filledArea(o, lines);
        const holes = holeQuads(o).length / 8;
        const side = grainHoleSide(grainCell(Math.fround(s.style.width)));
        expect(body).toBeGreaterThan(0);
        // Holes add no ink, take at most half of the body, and so do their exact areas.
        expect(full).toBeLessThanOrEqual(body * (1 + 1e-9));
        expect(full).toBeGreaterThanOrEqual(0.5 * body);
        expect(holes * side * side).toBeLessThanOrEqual(0.5 * body);
        worst = Math.max(worst, 1 - full / body);
        if (holes > 0) grained++;
      };
      const fractionArb = fc
        .record({
          width: fc.integer({ min: 2, max: 64 }).map((v) => v / 4),
          p: fc.oneof(fc.constant(0), fc.double({ min: 0, max: 1, noNaN: true })),
          alt: fc.oneof(fc.constant(0), fc.double({ min: 0, max: HALF_PI, noNaN: true })),
          az: fc.double({ min: 0, max: 6.28, noNaN: true }),
          kind: fc.constantFrom('tap', 'short', 'long'),
          u: fc.double({ min: 0, max: 1, noNaN: true }),
          n: fc.integer({ min: 1, max: 40 }),
          turn: fc.double({ min: -0.5, max: 0.5, noNaN: true }),
          x0: fc.double({ min: -300, max: 300, noNaN: true }),
          y0: fc.double({ min: -300, max: 300, noNaN: true }),
          heading: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
          stabiliser: fc.constantFrom(0, 0, 30),
        })
        .map((o) => {
          const len = o.kind === 'tap' ? 0 : o.kind === 'short' ? 3 * o.u : 3 + 57 * o.u;
          const n = o.kind === 'tap' ? Math.min(o.n, 3) : Math.max(2, o.n);
          const x = [o.x0];
          const y = [o.y0];
          let h = o.heading;
          for (let i = 1; i < n; i++) {
            h += o.turn;
            x.push((x[i - 1] ?? 0) + (len / (n - 1)) * Math.cos(h));
            y.push((y[i - 1] ?? 0) + (len / (n - 1)) * Math.sin(h));
          }
          return makeStroke({
            tool: TOOL.pencil,
            style: { width: o.width, stabiliser: o.stabiliser },
            x,
            y,
            pressureMode: 'measured',
            pressure: x.map(() => o.p),
            altitude: x.map(() => o.alt),
            azimuth: x.map(() => o.az),
          });
        });
      fc.assert(fc.property(fractionArb, check), seeded(RUNS.fraction));
      // Every tap: 7 widths × 3 pressures × 3 tilts × 3 lattice positions × 1 or 3 samples.
      const spots: readonly (readonly [number, number])[] = [
        [0, 0],
        [123.456, -78.9],
        [-310.27, 250.13],
      ];
      for (const width of [0.5, 1, 2, 4, 8, 12, 16]) {
        for (const p of [0, 0.5, 1]) {
          for (const alt of [0, Math.PI / 4, HALF_PI]) {
            for (const [x0, y0] of spots) {
              for (const n of [1, 3]) {
                const x = Array.from({ length: n }, () => x0);
                check(
                  makeStroke({
                    tool: TOOL.pencil,
                    style: { width },
                    x,
                    y: x.map(() => y0),
                    pressureMode: 'measured',
                    pressure: x.map(() => p),
                    altitude: x.map(() => alt),
                    azimuth: x.map(() => 0.7),
                  }),
                );
              }
            }
          }
        }
      }
      expect(grained).toBeGreaterThan(RUNS.fraction / 4);
    },
    SLOW,
  );

  it(
    '[budget] at most 2,000 vertices per 100 pt at the lowest coverage, widths 0.5–16',
    () => {
      let worst = 0;
      let grained = 0;
      const per100 = (s: StrokeData): number => {
        const o = outlineStroke(s);
        if (holeQuads(o).length > 0) grained++;
        return ((o.points.length / 2) * 100) / rawLength(s);
      };
      const budgetArb = fc
        .record({
          width: fc.integer({ min: 2, max: 64 }).map((v) => v / 4),
          spacing: fc.double({ min: 0.05, max: 4, noNaN: true }),
          length: fc.double({ min: 100, max: 300, noNaN: true }),
          alt: fc.oneof(
            fc.constant(0),
            fc.constant(Math.PI / 4),
            fc.constant(HALF_PI),
            fc.double({ min: 0, max: HALF_PI, noNaN: true }),
          ),
          p: fc.oneof(
            fc.constant(0),
            fc.constant(0),
            fc.constant(0),
            fc.double({ min: 0, max: 1, noNaN: true }),
          ),
          az: fc.double({ min: 0, max: 6.28, noNaN: true }),
          x0: fc.double({ min: -300, max: 300, noNaN: true }),
          y0: fc.double({ min: -300, max: 300, noNaN: true }),
          heading: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
          seed: fc.integer(),
        })
        .map((o) => {
          // Turns of up to ±0.05 rad per pt: handwriting-like curves at any sample spacing.
          const random = mulberry32(o.seed);
          const n = Math.ceil(o.length / o.spacing);
          const x = [o.x0];
          const y = [o.y0];
          let h = o.heading;
          for (let i = 0; i < n; i++) {
            h += (random() * 2 - 1) * 0.05 * o.spacing;
            x.push((x[i] ?? 0) + o.spacing * Math.cos(h));
            y.push((y[i] ?? 0) + o.spacing * Math.sin(h));
          }
          return makeStroke({
            tool: TOOL.pencil,
            style: { width: o.width },
            x,
            y,
            pressureMode: 'measured',
            pressure: x.map(() => o.p),
            altitude: x.map(() => o.alt),
            azimuth: x.map(() => o.az),
          });
        });
      fc.assert(
        fc.property(budgetArb, (s) => {
          const v = per100(s);
          worst = Math.max(worst, v);
          expect(v).toBeLessThanOrEqual(2000);
        }),
        seeded(RUNS.budget),
      );
      // Straight 100 and 200 pt lines at pressure 0 for the six widths of the note's table.
      for (const width of [0.5, 1, 2, 4, 8, 16]) {
        for (const alt of [0, Math.PI / 4, HALF_PI]) {
          for (const length of [100, 200]) {
            const x = Array.from({ length: length + 1 }, (_, i) => 0.37 + i);
            const v = per100(
              makeStroke({
                tool: TOOL.pencil,
                style: { width },
                x,
                y: x.map(() => 5.11),
                pressureMode: 'measured',
                pressure: x.map(() => 0),
                altitude: x.map(() => alt),
                azimuth: x.map(() => 0.3),
              }),
            );
            worst = Math.max(worst, v);
            expect(v).toBeLessThanOrEqual(2000);
          }
        }
      }
      expect(grained).toBeGreaterThan(RUNS.budget / 2);
    },
    SLOW,
  );

  it(
    '[equivariance] the body moves with the stroke within the B1a bound; holes are re-sampled on the lattice',
    () => {
      // The page-anchored grain is the one exception to ADR-0002 equivariance (spec item 13):
      // body contours (pencil and tape) stay within `equivarianceBound`, and the moved pencil's
      // holes are the lattice holes of the cells it lands on (`grainProblem`). Short and long
      // strokes (`pencilStrokeArb`, `longPencilArb`), half of them retooled as tape. The distance
      // is sampled every 0.05 pt (B1a: 0.01), so a pass proves the bound to within 0.025 pt.
      let grained = 0;
      fc.assert(
        fc.property(
          fc.oneof(pencilStrokeArb, longPencilArb),
          fc.boolean(),
          rigidMotionArb,
          (pencil, tape, m) => {
            const s: StrokeData = tape ? { ...pencil, tool: TOOL.tape } : pencil;
            const moved = bakeTransform(s, m);
            const after = outlineStroke(moved);
            const baked = bodyOutline(after).points;
            const expected = mapPairs(m, bodyOutline(outlineStroke(s)).points);
            expect(baked.length > 0).toBe(expected.length > 0);
            expect(boundaryHausdorff(baked, expected, 0.05)).toBeLessThanOrEqual(
              equivarianceBound(s),
            );
            if (!tape) {
              if (holeQuads(after).length > 0) grained++;
              expect(grainProblem(after, moved.style.width)).toBeNull();
            }
          },
        ),
        seeded(RUNS.equivariance),
      );
      expect(grained).toBeGreaterThan(RUNS.equivariance / 4);
    },
    SLOW,
  );
});
