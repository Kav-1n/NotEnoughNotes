import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  SHAPE_CONFIG,
  recognizeShape,
  shapeSamples,
  shapeVertices,
  snapAngle,
  straightLine,
  type RecognizeOptions,
} from './index';
import { decodeStroke, encodeStroke } from '../codec';
import { strokeSpine } from '../outline';
import { MAX_ABS_POSITION } from '../quant';
import { MAX_SAMPLES, assertValidStroke, isValidShape } from '../stroke';
import { SHAPE_KIND, type ShapeFit, type ShapeKind, type StrokeData } from '../types';
import { HLC, makeStroke } from '@/test/ink/fixtures';
import {
  CORPUS_CATEGORIES,
  runShapeCorpus,
  type CorpusCategory,
  type CorpusReport,
} from '@/test/ink/shapeCorpus';

const DEG = Math.PI / 180;

interface P {
  readonly x: number;
  readonly y: number;
}

/** Densifies a polyline to points every `step` pt (closed: back to the first vertex). */
function draw(vs: readonly (readonly [number, number])[], closed = false, step = 1): P[] {
  const pts = vs.map(([x, y]) => ({ x, y }));
  const first = pts[0];
  if (closed && first !== undefined) {
    pts.push(first);
  }
  const out: P[] = first === undefined ? [] : [first];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] ?? { x: 0, y: 0 };
    const b = pts[i] ?? { x: 0, y: 0 };
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 1; k <= n; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
  }
  return out;
}

function cols(pts: readonly P[]): { x: Float64Array; y: Float64Array } {
  return { x: Float64Array.from(pts, (p) => p.x), y: Float64Array.from(pts, (p) => p.y) };
}

function rec(pts: readonly P[], options?: RecognizeOptions): ShapeFit | null {
  return recognizeShape(cols(pts), options);
}

/** `shapeSamples` for a fit the test knows is valid. */
function sampled(f: ShapeFit, raw: StrokeData): StrokeData {
  const s = shapeSamples(f, raw);
  if (s === null) {
    throw new Error(`shapeSamples refused a valid fit: ${JSON.stringify(f)}`);
  }
  return s;
}

function kindOf(pts: readonly P[], options?: RecognizeOptions): ShapeKind | 0 {
  return rec(pts, options)?.kind ?? 0;
}

/** An ellipse traced from angle `start`, `turns` times round, with radial wobble. */
function ellipsePts(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  theta = 0,
  { start = 0, turns = 1, wobble = 0, lobes = 5 } = {},
): P[] {
  const n = Math.ceil((2 * Math.PI * Math.max(rx, ry) * turns) / 1);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return Array.from({ length: n + 1 }, (_, i) => {
    const phi = start + (2 * Math.PI * turns * i) / n;
    const k = 1 + wobble * Math.sin(lobes * phi);
    const u = rx * k * Math.cos(phi);
    const v = ry * k * Math.sin(phi);
    return { x: cx + u * c - v * s, y: cy + u * s + v * c };
  });
}

/** A circular arc of chord `chord` and sagitta `sag`, along x from the origin. */
function arc(chord: number, sag: number): P[] {
  const r = (chord * chord) / (8 * sag) + sag / 2;
  const half = Math.asin(chord / 2 / r);
  const n = Math.ceil(chord * 2);
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = -half + (2 * half * i) / n;
    return { x: chord / 2 + r * Math.sin(a), y: r * Math.cos(a) - (r - sag) };
  });
}

function regular(k: number, r: number, phase = 0.3): [number, number][] {
  return Array.from({ length: k }, (_, i): [number, number] => {
    const a = phase + (2 * Math.PI * i) / k;
    return [200 + r * Math.cos(a), 200 + r * Math.sin(a)];
  });
}

/** A square of side 100 drawn from mid-bottom, stopping `gap` pt short of the start. */
function squareWithGap(gap: number): P[] {
  return draw([
    [50, 0],
    [100, 0],
    [100, 100],
    [0, 100],
    [0, 0],
    [50 - gap, 0],
  ]);
}

const SQUARE = squareWithGap(0);

describe('recognizeShape: kinds on clean input', () => {
  it('recognises a line with exact-ish end points', () => {
    const f = rec(
      draw([
        [10, 20],
        [110, 70],
      ]),
    );
    expect(f?.kind).toBe(SHAPE_KIND.line);
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = f?.params ?? [];
    expect(Math.hypot(x0 - 10, y0 - 20)).toBeLessThan(0.5);
    expect(Math.hypot(x1 - 110, y1 - 70)).toBeLessThan(0.5);
  });

  it('recognises an open polyline and its corner', () => {
    const f = rec(
      draw([
        [0, 0],
        [100, 0],
        [100, 80],
      ]),
    );
    expect(f?.kind).toBe(SHAPE_KIND.polyline);
    expect(f?.params).toHaveLength(6);
    expect(Math.hypot((f?.params[2] ?? 0) - 100, f?.params[3] ?? 0)).toBeLessThan(1);
  });

  it('recognises a triangle and puts its vertices on the corners', () => {
    const tri: [number, number][] = [
      [0, 0],
      [120, 10],
      [40, 90],
    ];
    const f = rec(draw(tri, true));
    expect(f?.kind).toBe(SHAPE_KIND.triangle);
    const vs = shapeVertices(f ?? { kind: 3, params: [] }).slice(0, 3);
    for (const [x, y] of tri) {
      expect(Math.min(...vs.map((v) => Math.hypot(v.x - x, v.y - y)))).toBeLessThan(1.5);
    }
  });

  it('recognises an axis-aligned square with w = h and θ = 0', () => {
    const f = rec(SQUARE);
    expect(f?.kind).toBe(SHAPE_KIND.rectangle);
    const [cx = 0, cy = 0, w = 0, h = 0, th = 1] = f?.params ?? [];
    expect(w).toBe(h);
    expect(th).toBe(0);
    expect(Math.abs(cx - 50) + Math.abs(cy - 50)).toBeLessThan(1);
    expect(Math.abs(w - 100)).toBeLessThan(1.5);
  });

  it('recognises a rotated rectangle and keeps its angle', () => {
    const th = 30 * DEG;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const corners = [
      [-80, -40],
      [80, -40],
      [80, 40],
      [-80, 40],
    ].map(([u = 0, v = 0]): [number, number] => [200 + u * c - v * s, 200 + u * s + v * c]);
    const f = rec(draw(corners, true));
    expect(f?.kind).toBe(SHAPE_KIND.rectangle);
    const [, , w = 0, h = 0, a = 0] = f?.params ?? [];
    expect(Math.abs(w - 160)).toBeLessThan(2);
    expect(Math.abs(h - 80)).toBeLessThan(2);
    // θ is the w axis direction modulo a quarter turn.
    const d = Math.abs(((a - th) / (Math.PI / 2)) % 1);
    expect(Math.min(d, 1 - d)).toBeLessThan(0.02);
  });

  it('recognises a circle with rx = ry and θ = 0', () => {
    const f = rec(ellipsePts(200, 150, 80, 80, 0, { start: 1 }));
    expect(f?.kind).toBe(SHAPE_KIND.ellipse);
    const [cx = 0, cy = 0, rx = 0, ry = 0, th = 1] = f?.params ?? [];
    expect(rx).toBe(ry);
    expect(th).toBe(0);
    expect(Math.abs(cx - 200) + Math.abs(cy - 150)).toBeLessThan(1);
    expect(Math.abs(rx - 80)).toBeLessThan(1.5);
  });

  it('recognises a rotated ellipse with rx ≥ ry and θ in (-π/2, π/2]', () => {
    const f = rec(ellipsePts(200, 150, 120, 50, 2.0, { start: 0.4 }));
    expect(f?.kind).toBe(SHAPE_KIND.ellipse);
    const [, , rx = 0, ry = 0, th = 0] = f?.params ?? [];
    expect(rx).toBeGreaterThanOrEqual(ry);
    expect(Math.abs(rx - 120)).toBeLessThan(2);
    expect(Math.abs(ry - 50)).toBeLessThan(2);
    expect(th).toBeGreaterThan(-Math.PI / 2);
    expect(th).toBeLessThanOrEqual(Math.PI / 2);
    expect(Math.abs(th - (2.0 - Math.PI))).toBeLessThan(0.02);
  });

  it.each([4, 5, 6, 7, 8])('recognises a regular %i-gon as a polygon', (k) => {
    const pts = draw(
      k === 4
        ? [
            [0, 0],
            [100, 20],
            [60, 90],
            [10, 70],
          ]
        : regular(k, 100),
      true,
    );
    const f = rec(pts);
    expect(f?.kind).toBe(SHAPE_KIND.polygon);
    expect(f?.params).toHaveLength(2 * k);
  });

  it('trims a closing overshoot', () => {
    const over = draw([
      [50, 0],
      [100, 0],
      [100, 100],
      [0, 100],
      [0, 0],
      [50, 0],
      [80, 0],
    ]);
    expect(rec(over)?.kind).toBe(SHAPE_KIND.rectangle);
  });

  it('returns f32-rounded parameters', () => {
    const f = rec(ellipsePts(200.3, 150.7, 120.1, 50.9, 0.7));
    for (const v of f?.params ?? []) {
      expect(Math.fround(v)).toBe(v);
    }
  });
});

describe('recognizeShape: rejects', () => {
  it('returns null for fewer than 2 finite points, and ignores non-finite ones', () => {
    expect(recognizeShape({ x: [], y: [] })).toBeNull();
    expect(recognizeShape({ x: [1], y: [1] })).toBeNull();
    expect(recognizeShape({ x: [1, NaN, Infinity], y: [1, 2, 3] })).toBeNull();
    const pts = draw([
      [0, 0],
      [100, 0],
      [100, 80],
    ]);
    const x = pts.flatMap((p) => [p.x, NaN]);
    const y = pts.flatMap((p) => [p.y, Infinity]);
    expect(recognizeShape({ x, y })).toEqual(rec(pts));
    // Mismatched column lengths use the shorter.
    expect(recognizeShape({ x: [...cols(pts).x, 999], y: cols(pts).y })).toEqual(rec(pts));
  });

  it('returns null for a dot, a curve, a spiral and a scribble', () => {
    expect(
      rec(
        draw([
          [0, 0],
          [2, 1],
          [1, 3],
        ]),
      ),
    ).toBeNull();
    expect(rec(ellipsePts(0, 0, 100, 100, 0, { turns: 0.5 }))).toBeNull();
    const spiral = Array.from({ length: 800 }, (_, i) => {
      const a = i / 40;
      return { x: 200 + 4 * a * Math.cos(a), y: 200 + 4 * a * Math.sin(a) };
    });
    expect(rec(spiral)).toBeNull();
    const zig: [number, number][] = [];
    for (let i = 0; i < 12; i++) {
      zig.push([i * 7, i % 2 === 0 ? 0 : 60], [i * 7 + 3, i % 2 === 0 ? 60 : 0]);
    }
    expect(rec(draw(zig))).toBeNull();
  });

  it('returns null for an out-and-back retrace (no enclosed area)', () => {
    expect(
      rec(
        draw([
          [0, 0],
          [100, 0],
          [0, 1],
        ]),
      ),
    ).toBeNull();
  });

  it('does not read a doubled circle (drawn twice round) as a polygon', () => {
    const f = rec(ellipsePts(200, 200, 80, 80, 0, { turns: 1.08 }));
    expect(f?.kind).toBe(SHAPE_KIND.ellipse);
  });
});

describe('[Issue 5] extreme input', () => {
  it('returns null instead of throwing or fitting non-finite parameters (reviewer repros)', () => {
    expect(recognizeShape({ x: [0, 1e155, 2e155], y: [0, 1e155, 2e155] })).toBeNull();
    expect(recognizeShape({ x: [0, 0.5e39, 1e39], y: [0, 0, 0] })).toBeNull();
    expect(straightLine({ x: [0, 1e39], y: [0, 0] }, [0], 0.1)).toBeNull();
  });

  it('[R1] a 70,000-sample stroke runs through all five functions', () => {
    const n = 70_000;
    const circle = (cx: number, r: number): { x: number[]; y: number[] } => ({
      x: Array.from({ length: n }, (_, i) => cx + r * Math.cos((2 * Math.PI * i) / n)),
      y: Array.from({ length: n }, (_, i) => 100 + r * Math.sin((2 * Math.PI * i) / n)),
    });
    const inRange = circle(100, 80);
    const f = recognizeShape(inRange);
    expect(f?.kind).toBe(SHAPE_KIND.ellipse);
    expectUsable(f);
    const line = straightLine(inRange, [0, Math.PI / 2], 0.1);
    expectUsable(line);
    expectSnap(Math.atan2(inRange.y[1] ?? 0, inRange.x[1] ?? 0), [0, Math.PI / 2], 0.1);
    // The same stroke straddling +2^44 pt: no fit (b05e76b fitted it).
    const straddling = circle(MAX_ABS_POSITION - 40, 80);
    expect(recognizeShape(straddling)).toBeNull();
    expect(straightLine(straddling, [0], 0.1)).toBeNull();
  }, 60_000);

  it('[R1] all five functions are safe at any scale (property)', () => {
    expectStepCap();
    const magnitude = fc.constantFrom(1, 1e-300, 1e-30, 1e30, 1e150, 1e300);
    const coord = fc.oneof(
      fc.double({ min: -1, max: 1, noNaN: true }),
      fc.constantFrom(
        1e300,
        -1e300,
        1e-300,
        -1e-300,
        0,
        Number.MAX_VALUE,
        -Number.MAX_VALUE,
        Number.MIN_VALUE,
      ),
    );
    const scattered = fc
      .tuple(
        fc.array(fc.tuple(coord, coord, magnitude), { minLength: 0, maxLength: 60 }),
        magnitude,
      )
      .map(([pts, scale]) => ({
        x: pts.map(([px, , mag]) => px * mag * scale),
        y: pts.map(([, py, mag]) => py * mag * scale),
      }));
    // Recognisable figures at every size, centred anywhere up to and across the bound.
    const figures = fc
      .record({
        figure: fc.constantFrom('line', 'circle', 'square', 'triangle'),
        size: fc.constantFrom(1e-3, 1, 1e6, 1e12, MAX_ABS_POSITION / 4, 1e20, 1e300),
        cx: fc.constantFrom(0, ...STRADDLE),
        cy: fc.constantFrom(0, ...STRADDLE),
      })
      .map(({ figure, size, cx, cy }) => {
        const vs: [number, number][] =
          figure === 'line'
            ? [
                [-1, -0.5],
                [1, 0.5],
              ]
            : figure === 'square'
              ? [
                  [-1, -1],
                  [1, -1],
                  [1, 1],
                  [-1, 1],
                ]
              : figure === 'triangle'
                ? [
                    [-1, -1],
                    [1, -0.8],
                    [0, 1],
                  ]
                : Array.from({ length: 64 }, (_, i): [number, number] => [
                    Math.cos((2 * Math.PI * i) / 64),
                    Math.sin((2 * Math.PI * i) / 64),
                  ]);
        const pts = draw(
          vs.map(([u, v]) => [u * 50, v * 50]),
          figure !== 'line',
          2,
        );
        return {
          x: pts.map((p) => cx + (p.x / 50) * size),
          y: pts.map((p) => cy + (p.y / 50) * size),
        };
      });
    const extremeAngle = fc.oneof(
      fc.double({ noNaN: false }),
      fc.constantFrom(Number.MAX_VALUE, -Number.MAX_VALUE, 1e300, -1e-300, Infinity, NaN),
    );
    const finite = fc.oneof(
      fc.double({ noNaN: true, noDefaultInfinity: true }),
      fc.constantFrom(Number.MAX_VALUE, -Number.MAX_VALUE, 1e300, 1e-300, 0),
    );
    fc.assert(
      fc.property(
        fc.oneof(scattered, figures),
        fc.double({ min: 0, max: Math.PI, noNaN: true }),
        extremeAngle,
        fc.array(finite, { maxLength: 6 }),
        finite,
        (cols, tol, angle, targets, snapTol) => {
          expectUsable(recognizeShape(cols));
          expectUsable(straightLine(cols, [0, Math.PI / 4, Math.PI / 2], tol));
          expectUsable(straightLine(cols, targets, snapTol));
          expectSnap(angle, targets, snapTol);
        },
      ),
      { seed: 0x20261207, numRuns: 500 },
    );
  }, 60_000);
});

/** Values straddling ±2^44 pt, plus far beyond it. */
const STRADDLE = [1, -1].flatMap((sign) =>
  [
    MAX_ABS_POSITION / 2,
    MAX_ABS_POSITION - 1,
    MAX_ABS_POSITION - 1 / 64,
    MAX_ABS_POSITION,
    MAX_ABS_POSITION + 1 / 64,
    MAX_ABS_POSITION + 1,
    MAX_ABS_POSITION + 2 ** 21,
    1e20,
    1e39,
    Number.MAX_VALUE,
  ].map((v) => sign * v),
);

/** A raw stroke for `shapeSamples` (pressure, duration). */
const RAW = makeStroke({
  x: [0, 30, 60],
  y: [0, 10, 0],
  t: [0, 50, 100],
  pressure: [0.3, 0.6, 0.9],
});

/** Independent of `isValidShape`: every point the f32 fit draws is within ±2^44 pt (exact reach). */
function drawsInRange(f: ShapeFit): boolean {
  const p = f.params.map((v) => Math.fround(v));
  if (!p.every((v) => Number.isFinite(v))) {
    return false;
  }
  if (f.kind === SHAPE_KIND.rectangle || f.kind === SHAPE_KIND.ellipse) {
    const [cx = 0, cy = 0, a = 0, b = 0] = p;
    const reach = f.kind === SHAPE_KIND.rectangle ? Math.hypot(a, b) / 2 : Math.max(a, b);
    return (
      Math.abs(cx) + reach <= MAX_ABS_POSITION + 1e-9 * MAX_ABS_POSITION &&
      Math.abs(cy) + reach <= MAX_ABS_POSITION + 1e-9 * MAX_ABS_POSITION
    );
  }
  return p.every((v) => Math.abs(v) <= MAX_ABS_POSITION);
}

/**
 * Asserts that a non-null fit is valid, drawable, sampleable and encodable. The cheap range
 * checks come first, so code without the bound fails here before it can loop on a huge fit.
 */
function expectUsable(f: ShapeFit | null): void {
  if (f === null) {
    return;
  }
  expect(isValidShape(f)).toBe(true);
  expect(drawsInRange(f)).toBe(true);
  const vs = shapeVertices(f);
  expect(vs.length).toBeGreaterThan(0);
  expect(vs.length).toBeLessThanOrEqual(MAX_SAMPLES);
  expect(vs.every((v) => Number.isFinite(v.x) && Number.isFinite(v.y))).toBe(true);
  const s = shapeSamples(f, RAW);
  expect(s).not.toBeNull();
  if (s === null) {
    return;
  }
  expect(() => {
    assertValidStroke(s);
  }).not.toThrow();
  expect(s.samples.x.length).toBeLessThanOrEqual(MAX_SAMPLES);
  const back = decodeStroke(encodeStroke(s));
  expect(back.ok).toBe(true);
  if (back.ok) {
    expect(back.stroke.samples.x.length).toBe(s.samples.x.length);
  }
}

/** `snapAngle` returns the angle or one of the targets, and a non-finite angle unchanged. */
function expectSnap(angle: number, targets: readonly number[], tolerance: number): void {
  const r = snapAngle(angle, targets, tolerance);
  if (!Number.isFinite(angle)) {
    expect(Object.is(r, angle)).toBe(true);
  } else {
    expect(Object.is(r, angle) || targets.includes(r)).toBe(true);
  }
}

/**
 * The ellipse step cap, checked on a fit that needs 25,133 edges at 2 pt (b05e76b returns
 * 25,134 vertices here at once). Tests that call `shapeVertices` on arbitrary fits run this
 * first, so code without the cap fails fast instead of looping on a huge ellipse.
 */
function expectStepCap(): void {
  expect(shapeVertices({ kind: 5, params: [0, 0, 8000, 8000, 0] })).toHaveLength(MAX_SAMPLES - 1);
}

describe('[R1] every exported shapes function is safe on any finite input', () => {
  const P = 2 ** 43;
  const U = 2 ** 20;
  const MAX = MAX_ABS_POSITION;

  it('the reviewer repros: the 1e20 circle, an f32-overflowing ellipse and line', () => {
    expectStepCap(); // shapeVertices below must never try 3e20 steps
    const circle1e20 = {
      x: Array.from({ length: 64 }, (_, i) => 1e20 * Math.cos((2 * Math.PI * i) / 64)),
      y: Array.from({ length: 64 }, (_, i) => 1e20 * Math.sin((2 * Math.PI * i) / 64)),
    };
    expect(recognizeShape(circle1e20)).toBeNull();
    // b05e76b's fit for it (3e20 steps there without the cap).
    const oldFit: ShapeFit = {
      kind: 5,
      params: [3.71e17, -7.06e15, 9.98e19, 9.98e19, 0].map((v) => Math.fround(v)),
    };
    expect(isValidShape(oldFit)).toBe(false);
    expect(shapeVertices(oldFit)).toEqual([]);
    expect(shapeSamples(oldFit, RAW)).toBeNull();
    const ellipse: ShapeFit = { kind: 5, params: [0, 0, 1e308, 1e308, 0] };
    expect(isValidShape(ellipse)).toBe(false);
    expect(shapeSamples(ellipse, RAW)).toBeNull();
    expect(shapeVertices(ellipse)).toEqual([]);
    const line: ShapeFit = { kind: 1, params: [-1e308, 0, 1e308, 0] };
    expect(isValidShape(line)).toBe(false);
    expect(shapeSamples(line, RAW)).toBeNull();
    expect(shapeVertices(line)).toEqual([]);
  });

  it('[P8] a raw duration that overflows gives null; times spread as (acc / perimeter) · duration', () => {
    // B1a review R2-2: t = [-1e308, 1e308] made the duration Infinity (NaN or ∞ times).
    const huge = makeStroke({ x: [0, 30, 60], y: [0, 10, 0], t: [-1e308, 0, 1e308] });
    const line: ShapeFit = { kind: SHAPE_KIND.line, params: [0, 0, 60, 0] };
    expect(isValidShape(line)).toBe(true);
    expect(shapeSamples(line, huge)).toBeNull();
    const twoPoint = makeStroke({ x: [0, 60], y: [0, 0], t: [-1e308, 1e308] });
    expect(shapeSamples(line, twoPoint)).toBeNull();
    // A large finite duration stays finite and monotone, ending exactly at the duration.
    const long = makeStroke({ x: [0, 60], y: [0, 0], t: [0, 1e308] });
    const s = shapeSamples(line, long);
    expect(s).not.toBeNull();
    const t = Array.from(s?.samples.t ?? []);
    expect(t.every((v) => Number.isFinite(v))).toBe(true);
    expect(t.every((v, i) => i === 0 || v >= (t[i - 1] ?? 0))).toBe(true);
    expect(t[t.length - 1]).toBe(1e308);
  });

  it('bound cases: f32 overflow, just past the bound, exactly at it', () => {
    expectStepCap(); // the at-bound ellipses below need the cap
    // f32 overflow.
    expect(isValidShape({ kind: 1, params: [0, 0, 1e39, 0] })).toBe(false);
    expect(isValidShape({ kind: 6, params: [0, 0, 1, 0, 1, 1, 0, -1e39] })).toBe(false);
    // An ellipse and a rectangle just past the bound (on x and on y), and at it.
    expect(isValidShape({ kind: 5, params: [P, 0, P + U, 0, 0] })).toBe(false);
    expect(isValidShape({ kind: 5, params: [0, -P, 1, P + U, 1] })).toBe(false);
    expect(isValidShape({ kind: 5, params: [P, 0, P, 0, 0] })).toBe(true);
    expect(isValidShape({ kind: 4, params: [P + U, 0, 2 * P, 0, 0] })).toBe(false);
    expect(isValidShape({ kind: 4, params: [0, -P - U, 0, 2 * P, 0] })).toBe(false);
    expect(isValidShape({ kind: 4, params: [P, 0, 2 * P, 0, 0] })).toBe(true);
    // Vertex kinds: one coordinate past the bound (the next f32 above 2^44 is 2^44 + 2^21).
    expect(isValidShape({ kind: 1, params: [-MAX, 0, MAX + 2 ** 21, 0] })).toBe(false);
    expect(isValidShape({ kind: 3, params: [0, 0, 1, 1, 0, -MAX - 2 ** 21] })).toBe(false);
    // A line exactly at ±2^44 pt is valid and encodes.
    const edge: ShapeFit = { kind: 1, params: [-MAX, -MAX, MAX, MAX] };
    expect(isValidShape(edge)).toBe(true);
    expectUsable(edge);
    // A valid circle touching the bound at its phi = 0 vertex: its samples reach 2^44 pt
    // exactly, stay in range and encode.
    const touch: ShapeFit = { kind: 5, params: [P, -P, P, P, 0] };
    expect(isValidShape(touch)).toBe(true);
    expectUsable(touch);
    const s = sampled(touch, RAW);
    let reach = 0;
    for (let i = 0; i < s.samples.x.length; i++) {
      reach = Math.max(reach, Math.abs(s.samples.x[i] ?? 0), Math.abs(s.samples.y[i] ?? 0));
    }
    expect(reach).toBe(MAX);
    // Rotated, its trigonometry may round past the bound; the clamp keeps it encodable.
    expectUsable({ kind: 5, params: [P, -P, P, P, 0.3] });
    // The recognisers: a sample or an endpoint past the bound gives null.
    expect(recognizeShape({ x: [0, MAX / 2, MAX + 1], y: [0, 1, 2] })).toBeNull();
    expect(straightLine({ x: [0, MAX + 1], y: [0, 0] }, [0], 0.1)).toBeNull();
    expect(straightLine({ x: [0, 5], y: [-MAX - 1, 0] }, [0], 0.1)).toBeNull();
    const atBound = straightLine({ x: [-MAX, MAX], y: [0, 0] }, [0], 0.1);
    expect(atBound?.params).toEqual([-MAX, 0, MAX, 0]);
    expectUsable(atBound);
  });

  it('shapeVertices: any spacing finishes; bad spacings become the default; steps are capped', () => {
    const ell: ShapeFit = { kind: 5, params: [0, 0, 10, 5, 0] };
    const byDefault = shapeVertices(ell);
    expect(byDefault.length).toBe(33);
    // NaN, Infinity and -1 come first: b05e76b returns other counts for them at once, so it
    // fails here before the 0 and 1e-300 calls, which would not finish there.
    expect(shapeVertices(ell, NaN)).toEqual(byDefault);
    expect(shapeVertices(ell, Infinity)).toEqual(byDefault);
    expect(shapeVertices(ell, -1)).toEqual(byDefault);
    expect(shapeVertices(ell, 0)).toEqual(byDefault);
    expect(shapeVertices(ell, 1e-300)).toHaveLength(MAX_SAMPLES - 1);
    expectStepCap();
    const fits: ShapeFit[] = [
      ell,
      { kind: 5, params: [0, 0, 8000, 8000, 0] },
      { kind: 5, params: [P, P, P, P, 1] },
      { kind: 4, params: [0, 0, 1e6, 1e6, 0.3] },
      { kind: 1, params: [-MAX, 0, MAX, 0] },
    ];
    for (const f of fits) {
      for (const spacing of [0, -1, NaN, Infinity, 1e-300, 2, 1e300]) {
        const vs = shapeVertices(f, spacing);
        expect(vs.length).toBeGreaterThan(0);
        expect(vs.length).toBeLessThanOrEqual(MAX_SAMPLES - 1);
        expect(vs.every((v) => Number.isFinite(v.x) && Number.isFinite(v.y))).toBe(true);
      }
    }
  });

  it('arbitrary fits: valid ones draw, sample and encode; invalid ones give [] and null (property)', () => {
    expectStepCap();
    const value = fc.oneof(
      fc.double({ min: -1000, max: 1000, noNaN: true }),
      fc.constantFrom(0, 1e-300, -1e-300, 1e6, 1e12, ...STRADDLE, NaN, Infinity, -Infinity),
    );
    const fits = fc
      .constantFrom<[ShapeKind, number]>(
        [1, 4],
        [2, 6],
        [2, 10],
        [3, 6],
        [4, 5],
        [5, 5],
        [6, 8],
        [6, 16],
      )
      .chain(([kind, n]) =>
        fc
          .array(value, { minLength: n, maxLength: n })
          .map((params): ShapeFit => ({ kind, params })),
      );
    fc.assert(
      fc.property(fits, (f) => {
        if (isValidShape(f)) {
          expectUsable(f);
        } else {
          expect(shapeVertices(f)).toEqual([]);
          expect(shapeSamples(f, RAW)).toBeNull();
        }
      }),
      { seed: 0x20261207, numRuns: 400 },
    );
  }, 60_000);
});

describe('recognizeShape: each tolerance on both sides', () => {
  const cfg = (config: NonNullable<RecognizeOptions['config']>): RecognizeOptions => ({ config });

  it('minDiagonal', () => {
    const line = draw(
      [
        [0, 0],
        [8, 0],
      ],
      false,
      0.25,
    );
    expect(kindOf(line)).toBe(SHAPE_KIND.line);
    expect(kindOf(line, cfg({ minDiagonal: 7.9 }))).toBe(SHAPE_KIND.line);
    expect(kindOf(line, cfg({ minDiagonal: 8.1 }))).toBe(0);
  });

  it('closeGap', () => {
    // Gap 15 pt over a diagonal of 141.4 pt: 0.106.
    const pts = squareWithGap(15);
    expect(kindOf(pts)).toBe(SHAPE_KIND.rectangle);
    expect(kindOf(pts, cfg({ closeGap: 0.12 }))).toBe(SHAPE_KIND.rectangle);
    expect(kindOf(pts, cfg({ closeGap: 0.09 }))).toBe(SHAPE_KIND.polyline);
  });

  it('closeMinLength', () => {
    // The square's perimeter is 2.83 diagonals.
    expect(kindOf(SQUARE, cfg({ closeMinLength: 2.7 }))).toBe(SHAPE_KIND.rectangle);
    expect(kindOf(SQUARE, cfg({ closeMinLength: 2.95 }))).not.toBe(SHAPE_KIND.rectangle);
  });

  it('closeSearch', () => {
    // The square returns to its start 60 pt (13 %) before the end (path 460 pt). Searching the
    // last 15 % finds it; the last 5 % starts 37 pt past it, beyond a 5.7 pt close gap.
    const over = draw([
      [30, 0],
      [100, 0],
      [100, 100],
      [0, 100],
      [0, 0],
      [30, 0],
      [90, 0],
    ]);
    expect(kindOf(over, cfg({ closeSearch: 0.15, closeGap: 0.04 }))).toBe(SHAPE_KIND.rectangle);
    expect(kindOf(over, cfg({ closeSearch: 0.05, closeGap: 0.04 }))).not.toBe(SHAPE_KIND.rectangle);
  });

  it('minClosedArea', () => {
    // The square encloses 0.5 diagonal².
    expect(kindOf(SQUARE, cfg({ minClosedArea: 0.45 }))).toBe(SHAPE_KIND.rectangle);
    expect(kindOf(SQUARE, cfg({ minClosedArea: 0.55 }))).toBe(0);
  });

  it('lineDeviation (relative)', () => {
    // A 100 pt arc bowing 4 pt: 0.04 of its chord.
    const bow = arc(100, 4);
    expect(kindOf(bow)).toBe(SHAPE_KIND.line);
    expect(kindOf(bow, cfg({ lineDeviation: 0.045 }))).toBe(SHAPE_KIND.line);
    expect(kindOf(bow, cfg({ lineDeviation: 0.035 }))).toBe(0);
  });

  it('lineDeviationAbs', () => {
    // A 20 pt arc bowing 1.4 pt: 0.07 of its chord, inside the 1.5 pt floor.
    const bow = arc(20, 1.4);
    expect(kindOf(bow)).toBe(SHAPE_KIND.line);
    expect(kindOf(bow, cfg({ lineDeviationAbs: 1.45 }))).toBe(SHAPE_KIND.line);
    expect(kindOf(bow, cfg({ lineDeviationAbs: 1.2 }))).toBe(0);
  });

  it('minTurn', () => {
    // Two 100 pt segments with a 50° bend (ShortStraw itself misses bends under about 36°).
    const a = 50 * DEG;
    const bend = draw([
      [0, 0],
      [100, 0],
      [100 + 100 * Math.cos(a), 100 * Math.sin(a)],
    ]);
    expect(kindOf(bend)).toBe(SHAPE_KIND.polyline);
    expect(kindOf(bend, cfg({ minTurn: 47 * DEG }))).toBe(SHAPE_KIND.polyline);
    expect(kindOf(bend, cfg({ minTurn: 53 * DEG }))).toBe(0);
  });

  it('maxTurn', () => {
    // A 168° turn back.
    const back = draw([
      [0, 0],
      [100, 0],
      [30, 15],
    ]);
    expect(kindOf(back)).toBe(0);
    expect(kindOf(back, cfg({ maxTurn: 165 * DEG }))).toBe(0);
    expect(kindOf(back, cfg({ maxTurn: 171 * DEG }))).toBe(SHAPE_KIND.polyline);
  });

  it('maxPolylineVertices', () => {
    const stairs = draw([
      [0, 0],
      [40, 0],
      [40, 40],
      [80, 40],
      [80, 80],
      [120, 80],
      [120, 120],
    ]);
    const f = rec(stairs);
    expect(f?.kind).toBe(SHAPE_KIND.polyline);
    expect(f?.params).toHaveLength(14);
    expect(kindOf(stairs, cfg({ maxPolylineVertices: 7 }))).toBe(SHAPE_KIND.polyline);
    expect(kindOf(stairs, cfg({ maxPolylineVertices: 6 }))).toBe(0);
  });

  it('minSegmentFraction', () => {
    // A 24 pt step between two 100 pt runs: 0.107 of the path.
    const step = draw([
      [0, 0],
      [100, 0],
      [100, 24],
      [200, 24],
    ]);
    expect(rec(step)?.params).toHaveLength(8);
    expect(rec(step, cfg({ minSegmentFraction: 0.09 }))?.params).toHaveLength(8);
    expect(rec(step, cfg({ minSegmentFraction: 0.12 }))?.params ?? []).not.toHaveLength(8);
  });

  it('hookFraction', () => {
    // A 15 pt hook at the start of a 150 pt line: 0.091 of the path.
    const hooked = draw([
      [0, 15],
      [0, 0],
      [150, 0],
    ]);
    expect(kindOf(hooked)).toBe(SHAPE_KIND.polyline);
    expect(kindOf(hooked, cfg({ hookFraction: 0.085 }))).toBe(SHAPE_KIND.polyline);
    const f = rec(hooked, cfg({ hookFraction: 0.095 }));
    expect(f?.kind).toBe(SHAPE_KIND.line);
    // The hook is cut off, not averaged in.
    expect(Math.abs(f?.params[1] ?? 1)).toBeLessThan(0.5);
    expect(Math.abs(f?.params[3] ?? 1)).toBeLessThan(0.5);
  });

  it('rectAngleTolerance', () => {
    // A parallelogram 15° off square.
    const sk = 15 * DEG;
    const ox = 60 * Math.sin(sk);
    const oy = 60 * Math.cos(sk);
    const para = draw(
      [
        [0, 0],
        [100, 0],
        [100 + ox, oy],
        [ox, oy],
      ],
      true,
    );
    expect(kindOf(para)).toBe(SHAPE_KIND.rectangle);
    expect(kindOf(para, cfg({ rectAngleTolerance: 17 * DEG }))).toBe(SHAPE_KIND.rectangle);
    expect(kindOf(para, cfg({ rectAngleTolerance: 12 * DEG }))).toBe(SHAPE_KIND.polygon);
  });

  it('rectAxisSnap', () => {
    const th = 8 * DEG;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const corners = [
      [-80, -40],
      [80, -40],
      [80, 40],
      [-80, 40],
    ].map(([u = 0, v = 0]): [number, number] => [200 + u * c - v * s, 200 + u * s + v * c]);
    const pts = draw(corners, true);
    expect(rec(pts)?.params[4]).toBe(0);
    expect(rec(pts, cfg({ rectAxisSnap: 9 * DEG }))?.params[4]).toBe(0);
    const free = rec(pts, cfg({ rectAxisSnap: 7 * DEG }))?.params[4] ?? 0;
    expect(Math.abs(free - th)).toBeLessThan(0.5 * DEG);
  });

  it('squareRatio', () => {
    const r = draw(
      [
        [0, 0],
        [100, 0],
        [100, 93],
        [0, 93],
      ],
      true,
    );
    const sq = rec(r)?.params ?? [];
    expect(sq[2]).toBe(sq[3]);
    expect(Math.abs((sq[2] ?? 0) - 96.5)).toBeLessThan(1.5);
    const near = rec(r, cfg({ squareRatio: 0.92 }))?.params ?? [];
    expect(near[2]).toBe(near[3]);
    const free = rec(r, cfg({ squareRatio: 0.94 }))?.params ?? [];
    expect(free[2]).not.toBe(free[3]);
  });

  it('circleRatio', () => {
    const e = ellipsePts(200, 200, 100, 93, 0, { start: 0.5 });
    const ci = rec(e)?.params ?? [];
    expect(ci[2]).toBe(ci[3]);
    expect(ci[4]).toBe(0);
    const near = rec(e, cfg({ circleRatio: 0.92 }))?.params ?? [];
    expect(near[2]).toBe(near[3]);
    const free = rec(e, cfg({ circleRatio: 0.94 }))?.params ?? [];
    expect(free[2]).not.toBe(free[3]);
  });

  it('ellipseError', () => {
    // A circle with a 3% five-lobed radial wobble.
    const wob = ellipsePts(200, 200, 100, 100, 0, { wobble: 0.03, start: 0.2 });
    expect(kindOf(wob)).toBe(SHAPE_KIND.ellipse);
    expect(kindOf(wob, cfg({ ellipseError: 0.03 }))).toBe(SHAPE_KIND.ellipse);
    expect(kindOf(wob, cfg({ ellipseError: 0.01, polygonError: 0 }))).toBe(0);
  });

  it('polygonError', () => {
    // A hexagon whose edges bow out by 4% of the radius.
    const bowed: P[] = [];
    const vs = regular(6, 100);
    for (let i = 0; i < 6; i++) {
      const [ax = 0, ay = 0] = vs[i] ?? [];
      const [bx = 0, by = 0] = vs[(i + 1) % 6] ?? [];
      const mx = (ax + bx) / 2 - 200;
      const my = (ay + by) / 2 - 200;
      const ml = Math.hypot(mx, my);
      for (let k = 0; k < 100; k++) {
        const u = k / 100;
        const bulge = 4 * 4 * u * (1 - u);
        bowed.push({
          x: ax + u * (bx - ax) + (bulge * mx) / ml,
          y: ay + u * (by - ay) + (bulge * my) / ml,
        });
      }
    }
    bowed.push(bowed[0] ?? { x: 0, y: 0 });
    const opts = { ellipseError: 0 };
    expect(kindOf(bowed, cfg({ ...opts }))).toBe(SHAPE_KIND.polygon);
    expect(kindOf(bowed, cfg({ ...opts, polygonError: 0.03 }))).toBe(SHAPE_KIND.polygon);
    expect(kindOf(bowed, cfg({ ...opts, polygonError: 0.005 }))).toBe(0);
  });

  it('ellipseTieFactor', () => {
    // A regular octagon: its polygon error is far below its ellipse error.
    const oct = draw(regular(8, 100), true);
    expect(kindOf(oct)).toBe(SHAPE_KIND.polygon);
    expect(kindOf(oct, cfg({ ellipseTieFactor: 0.3 }))).toBe(SHAPE_KIND.polygon);
    expect(kindOf(oct, cfg({ ellipseTieFactor: 0.02 }))).toBe(SHAPE_KIND.ellipse);
  });

  it('minPolygonCorners and maxPolygonCorners', () => {
    const pent = draw(regular(5, 100), true);
    expect(kindOf(pent, cfg({ minPolygonCorners: 5 }))).toBe(SHAPE_KIND.polygon);
    expect(kindOf(pent, cfg({ minPolygonCorners: 6 }))).not.toBe(SHAPE_KIND.polygon);
    const oct = draw(regular(8, 100), true);
    expect(kindOf(oct, cfg({ maxPolygonCorners: 8 }))).toBe(SHAPE_KIND.polygon);
    expect(kindOf(oct, cfg({ maxPolygonCorners: 7 }))).not.toBe(SHAPE_KIND.polygon);
  });
});

describe('recognizeShape: kinds filter', () => {
  it('passes allowed kinds, drops others, and turns a rejected rectangle into a 4-gon', () => {
    expect(rec(SQUARE, { kinds: [SHAPE_KIND.rectangle] })?.kind).toBe(SHAPE_KIND.rectangle);
    expect(rec(SQUARE, { kinds: [SHAPE_KIND.ellipse] })).toBeNull();
    const poly = rec(SQUARE, { kinds: [SHAPE_KIND.polygon] });
    expect(poly?.kind).toBe(SHAPE_KIND.polygon);
    expect(poly?.params).toHaveLength(8);
    const rect = rec(SQUARE);
    const a = shapeVertices(rect ?? { kind: 4, params: [] });
    const b = shapeVertices(poly ?? { kind: 6, params: [] });
    a.forEach((v, i) => {
      expect(Math.hypot(v.x - (b[i]?.x ?? 0), v.y - (b[i]?.y ?? 0))).toBeLessThan(1e-3);
    });
    expect(
      rec(
        draw([
          [0, 0],
          [100, 0],
        ]),
        { kinds: [SHAPE_KIND.polyline] },
      ),
    ).toBeNull();
  });
});

describe('recognizeShape: seeded noisy corpus (SHP-1/2)', () => {
  const summary = (r: CorpusReport): Record<CorpusCategory, number> =>
    Object.fromEntries(CORPUS_CATEGORIES.map((c) => [c, r.categories[c].correct])) as Record<
      CorpusCategory,
      number
    >;

  // 50 hand-like strokes per category, seed 0xb1a. Default noise: jitter σ 0.4 % and wobble 1 %
  // of the diagonal; noisy: 0.8 % and 2 %. The note's table comes from these runs; the numbers
  // are exact so they reproduce.
  it('meets the per-kind accuracy and never reads a round shape as a polygon', () => {
    const r = runShapeCorpus(0xb1a, 50);
    expect(summary(r)).toEqual(EXPECTED_DEFAULT);
    expect(r.polygonFalsePositiveRate).toBe(0);
    expect(r.squareRule.equal).toBe(r.squareRule.of);
    expect(r.circleRule.equal).toBe(r.circleRule.of);
    for (const c of CORPUS_CATEGORIES) {
      const min = c === 'polygon-8' ? 0.6 : 0.85;
      expect(r.categories[c].correct / r.categories[c].total).toBeGreaterThanOrEqual(min);
      expect(r.categories[c].fitted).toBeGreaterThanOrEqual(r.categories[c].correct - 3);
    }
  }, 120_000);

  it('degrades gracefully on noisy input', () => {
    const r = runShapeCorpus(0xb1a, 50, NOISY);
    expect(summary(r)).toEqual(EXPECTED_NOISY);
    expect(r.polygonFalsePositiveRate).toBeLessThanOrEqual(0.02);
    // Two noisy squares fall outside the 1 : 1 snap; two of 49 drawn circles stretch past it.
    expect([r.squareRule.equal, r.squareRule.of]).toEqual([47, 49]);
    expect([r.circleRule.equal, r.circleRule.of]).toEqual([48, 49]);
  }, 120_000);
});

const NOISY = { jitter: 0.008, wobble: 0.02 };

const EXPECTED_DEFAULT: Record<CorpusCategory, number> = {
  line: 50,
  polyline: 50,
  triangle: 50,
  rectangle: 50,
  square: 50,
  ellipse: 50,
  circle: 50,
  'polygon-quad': 49,
  'polygon-5': 50,
  'polygon-6': 50,
  'polygon-7': 50,
  'polygon-8': 32,
  scribble: 50,
  curve: 50,
};

const EXPECTED_NOISY: Record<CorpusCategory, number> = {
  line: 49,
  polyline: 26,
  triangle: 50,
  rectangle: 49,
  square: 49,
  ellipse: 50,
  circle: 49,
  'polygon-quad': 49,
  'polygon-5': 50,
  'polygon-6': 49,
  'polygon-7': 47,
  'polygon-8': 42,
  scribble: 50,
  curve: 50,
};

describe('snapAngle', () => {
  it('snaps within the inclusive tolerance, modulo 2π, to the nearest target', () => {
    expect(snapAngle(0.25, [0], 0.25)).toBe(0);
    expect(snapAngle(0.2500001, [0], 0.25)).toBe(0.2500001);
    expect(snapAngle(2 * Math.PI - 0.05, [0], 0.1)).toBe(0);
    expect(snapAngle(-Math.PI + 0.01, [Math.PI], 0.05)).toBe(Math.PI);
    expect(snapAngle(0.3, [0, 0.4], 0.5)).toBe(0.4);
    expect(snapAngle(0.3, [], 1)).toBe(0.3);
  });
});

describe('straightLine', () => {
  const locks = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4];
  const tol = 5 * DEG;

  it('returns null for fewer than 2 samples or a zero-length or non-finite line', () => {
    expect(straightLine({ x: [1], y: [1] }, locks, tol)).toBeNull();
    expect(straightLine({ x: [1, 5, 1], y: [1, 9, 1] }, locks, tol)).toBeNull();
    expect(straightLine({ x: [1, NaN], y: [1, 1] }, locks, tol)).toBeNull();
  });

  it('snaps the direction modulo π and projects the last sample', () => {
    const a = 3 * DEG;
    const f = straightLine(
      { x: [10, 50, 10 + 100 * Math.cos(a)], y: [20, 90, 20 + 100 * Math.sin(a)] },
      locks,
      tol,
    );
    expect(f?.kind).toBe(SHAPE_KIND.line);
    expect(f?.params[0]).toBe(10);
    expect(f?.params[1]).toBe(20);
    expect(f?.params[3]).toBe(20);
    expect(f?.params[2]).toBeCloseTo(10 + 100 * Math.cos(a), 4);
    // Pointing left: snaps to π and ends left of the start.
    const g = straightLine(
      { x: [10, 10 - 100 * Math.cos(a)], y: [20, 20 + 100 * Math.sin(a)] },
      locks,
      tol,
    );
    expect(g?.params[3]).toBe(20);
    expect(g?.params[2]).toBeCloseTo(10 - 100 * Math.cos(a), 4);
  });

  it('keeps an unsnapped direction and the exact end', () => {
    const f = straightLine({ x: [0, 100], y: [0, 30] }, locks, tol);
    expect(f?.params[2]).toBeCloseTo(100, 4);
    expect(f?.params[3]).toBeCloseTo(30, 4);
  });
});

describe('shapeVertices', () => {
  it('returns open vertices for lines and polylines, closed for the rest', () => {
    expect(shapeVertices({ kind: 1, params: [0, 0, 3, 4] })).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: 4 },
    ]);
    expect(shapeVertices({ kind: 2, params: [0, 0, 3, 4, 5, 6] })).toHaveLength(3);
    const tri = shapeVertices({ kind: 3, params: [0, 0, 3, 0, 0, 4] });
    expect(tri).toHaveLength(4);
    expect(tri[3]).toEqual(tri[0]);
    expect(shapeVertices({ kind: 6, params: [0, 0, 1, 0, 1, 1, 0, 1] })).toHaveLength(5);
    const rect = shapeVertices({ kind: 4, params: [10, 20, 4, 2, Math.PI / 2] });
    expect(rect).toHaveLength(5);
    expect(rect[0]?.x).toBeCloseTo(11, 12);
    expect(rect[0]?.y).toBeCloseTo(18, 12);
    expect(rect[4]).toEqual(rect[0]);
    const ell = shapeVertices({ kind: 5, params: [0, 0, 10, 5, 0] });
    expect(ell[0]).toEqual({ x: 10, y: 0 });
    expect(ell[ell.length - 1]).toEqual(ell[0]);
    for (let i = 1; i < ell.length; i++) {
      const a = ell[i - 1] ?? { x: 0, y: 0 };
      const b = ell[i] ?? { x: 0, y: 0 };
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThanOrEqual(SHAPE_CONFIG.sampleSpacing);
    }
    expect(shapeVertices({ kind: 5, params: [0, 0, 0.1, 0.1, 0] }).length).toBe(9);
  });
});

describe('shapeSamples', () => {
  const raw = makeStroke({
    tool: 2,
    style: { color: '#9373D1FF', width: 3, stabiliser: 60, nibAngle: 30 },
    x: [0, 30, 60, 90, 120],
    y: [0, 10, 0, 10, 0],
    t: [100, 140, 200, 260, 900],
    pressure: [0.2, 0.9, 0.4, 0.6, 0.3],
    altitude: [1, 1, 1, 1, 1],
    azimuth: [0, 0, 0, 0, 0],
    audio: { recordingId: 'AAAAAAAAAAAAAAAA', offsetMs: 1234 },
  });
  const fits: ShapeFit[] = [
    { kind: 1, params: [0, 0, 100, 37] },
    { kind: 2, params: [0, 0, 50, 0, 50, 50, 120, 60] },
    { kind: 3, params: [0, 0, 100, 0, 30, 80] },
    { kind: 4, params: [50, 50, 80, 40, 0.3] },
    { kind: 5, params: [50, 50, 80, 40, 0.3] },
    { kind: 6, params: [0, 0, 60, 0, 80, 40, 30, 70, -10, 40] },
  ];

  it.each(fits)(
    'regenerates kind $kind with exact corners, ≤ 2 pt spacing and kept fields',
    (f) => {
      const s = sampled(f, raw);
      const { x, y, t } = s.samples;
      const n = x.length;
      expect(n).toBeGreaterThan(1);
      for (let i = 1; i < n; i++) {
        expect(
          Math.hypot((x[i] ?? 0) - (x[i - 1] ?? 0), (y[i] ?? 0) - (y[i - 1] ?? 0)),
        ).toBeLessThanOrEqual(SHAPE_CONFIG.sampleSpacing + 1e-9);
        expect(t[i] ?? 0).toBeGreaterThanOrEqual(t[i - 1] ?? 0);
      }
      expect(t[0]).toBe(0);
      expect(t[n - 1]).toBeCloseTo(800, 9);
      for (const v of shapeVertices(f)) {
        let hit = false;
        for (let i = 0; i < n; i++) {
          if (x[i] === v.x && y[i] === v.y) {
            hit = true;
            break;
          }
        }
        expect(hit).toBe(true);
      }
      const median = [...strokeSpine(raw).pressure].sort((a, b) => a - b)[2];
      expect(Array.from(s.samples.pressure ?? []).every((p) => p === median)).toBe(true);
      expect(s.samples.altitude).toBeUndefined();
      expect(s.samples.azimuth).toBeUndefined();
      expect(s.samples.twist).toBeUndefined();
      expect(s.pressureMode).toBe('measured');
      expect(s.style).toEqual({ ...raw.style, stabiliser: 0 });
      expect(s.tool).toBe(raw.tool);
      expect(s.createdAt).toEqual(HLC);
      expect(s.audio).toEqual(raw.audio);
      expect(s.algorithmVersion).toBe(raw.algorithmVersion);
      expect(s.shape).toBe(f);
      const back = decodeStroke(encodeStroke(s));
      expect(back.ok).toBe(true);
      if (back.ok) {
        expect(back.stroke.shape?.kind).toBe(f.kind);
        expect(back.stroke.shape?.params).toEqual(f.params.map((v) => Math.fround(v)));
        expect(back.stroke.samples.x.length).toBe(n);
      }
    },
  );

  it('omits audio when the raw stroke has none and handles a zero duration', () => {
    const flat = makeStroke({ x: [0, 1], y: [0, 0], t: [0, 0] });
    const s = sampled({ kind: 1, params: [0, 0, 10, 0] }, flat);
    expect('audio' in s).toBe(false);
    expect(Array.from(s.samples.t).every((v) => v === 0)).toBe(true);
    expect(s.samples.x).toHaveLength(6);
  });

  it('widens the spacing rather than exceed MAX_SAMPLES', () => {
    const s = sampled({ kind: 5, params: [0, 0, 8000, 8000, 0] }, raw);
    expect(s.samples.x.length).toBeLessThanOrEqual(MAX_SAMPLES);
    expect(encodeStroke(s).length).toBeGreaterThan(0);
  });
});
