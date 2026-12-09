/**
 * Shared ink test fixtures and seeded fast-check arbitraries (B1a). Pure: no DOM, no Node.
 */
import fc from 'fast-check';
import { maxFootprintRadius, penProfile } from '@/ink/pens';
import type { PointerReading, PointerType } from '@/ink/sample';
import type { ShapeFit, StrokeData, StrokeStyle, ToolCode } from '@/ink/types';
import type { Matrix } from '@/lib/pure/geometry';

/** The seed every ink property test uses. */
export const INK_SEED = 0xb1a;

export const HLC = Object.freeze({ ms: 1_765_000_000_000, counter: 7 });

/** A style with sensible defaults. */
export function style(overrides: Partial<StrokeStyle> = {}): StrokeStyle {
  return {
    color: '#191820FF',
    width: 2,
    stabiliser: 0,
    dashed: false,
    nibAngle: 'auto',
    ...overrides,
  };
}

export interface StrokeParts {
  readonly tool?: ToolCode;
  readonly style?: Partial<StrokeStyle>;
  readonly x: readonly number[];
  readonly y: readonly number[];
  readonly t?: readonly number[];
  readonly pressure?: readonly number[];
  readonly altitude?: readonly number[];
  readonly azimuth?: readonly number[];
  readonly twist?: readonly number[];
  readonly pressureMode?: StrokeData['pressureMode'];
  readonly shape?: ShapeFit;
  readonly audio?: StrokeData['audio'];
}

/** Builds a `StrokeData` from plain arrays (t defaults to 8 ms steps). */
export function makeStroke(p: StrokeParts): StrokeData {
  const n = p.x.length;
  const f = (a: readonly number[] | undefined): Float64Array | undefined =>
    a === undefined ? undefined : Float64Array.from(a);
  const pressureMode = p.pressureMode ?? (p.pressure !== undefined ? 'measured' : 'none');
  return {
    tool: p.tool ?? 1,
    style: style(p.style),
    algorithmVersion: 1,
    createdAt: HLC,
    ...(p.audio === undefined ? {} : { audio: p.audio }),
    ...(p.shape === undefined ? {} : { shape: p.shape }),
    pressureMode,
    samples: {
      x: Float64Array.from(p.x),
      y: Float64Array.from(p.y),
      t: Float64Array.from(p.t ?? Array.from({ length: n }, (_, i) => i * 8)),
      ...(p.pressure === undefined ? {} : { pressure: f(p.pressure) }),
      ...(p.altitude === undefined || p.azimuth === undefined
        ? {}
        : { altitude: f(p.altitude), azimuth: f(p.azimuth) }),
      ...(p.twist === undefined ? {} : { twist: f(p.twist) }),
    },
  } as StrokeData;
}

/** A reading with defaults (a pen at 0.5 pressure, no tilt). */
export function reading(
  x: number,
  y: number,
  t: number,
  extra: Partial<PointerReading> = {},
): PointerReading {
  return {
    x,
    y,
    t,
    pressure: 0.5,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    buttons: 1,
    pointerType: 'pen',
    ...extra,
  };
}

export interface ReadingsOptions {
  readonly pointerType?: PointerType;
  readonly minLength?: number;
  readonly maxLength?: number;
  /** Include tilt readings. */
  readonly angles?: boolean;
  /** Include twist readings. */
  readonly twist?: boolean;
  /** Allow zero pressure (USB-C Pencil probe) and duplicates. */
  readonly wild?: boolean;
}

/** A random-walk gesture as pointer readings. */
export function readingsArb(o: ReadingsOptions = {}): fc.Arbitrary<PointerReading[]> {
  const step = fc.record({
    dx: fc.double({ min: -24, max: 24, noNaN: true }),
    dy: fc.double({ min: -24, max: 24, noNaN: true }),
    dt:
      o.wild === true
        ? fc.double({ min: -2, max: 30, noNaN: true })
        : fc.double({ min: 0.5, max: 20, noNaN: true }),
    pressure:
      o.wild === true
        ? fc.oneof(fc.constant(0), fc.constant(1), fc.double({ min: 0, max: 1, noNaN: true }))
        : fc.double({ min: 0.05, max: 1, noNaN: true }),
    tiltX: fc.integer({ min: -80, max: 80 }),
    tiltY: fc.integer({ min: -80, max: 80 }),
    twist: fc.integer({ min: 0, max: 359 }),
    dup: fc.boolean(),
  });
  return fc
    .record({
      x0: fc.double({ min: -400, max: 400, noNaN: true }),
      y0: fc.double({ min: -400, max: 400, noNaN: true }),
      t0: fc.double({ min: 0, max: 1e6, noNaN: true }),
      steps: fc.array(step, { minLength: o.minLength ?? 1, maxLength: o.maxLength ?? 60 }),
    })
    .map(({ x0, y0, t0, steps }) => {
      const out: PointerReading[] = [];
      let x = x0;
      let y = y0;
      let t = t0;
      for (const s of steps) {
        if (!(o.wild === true && s.dup)) {
          x += s.dx;
          y += s.dy;
        }
        t += s.dt;
        out.push({
          x,
          y,
          t,
          pressure: s.pressure,
          tiltX: o.angles === true ? s.tiltX : 0,
          tiltY: o.angles === true ? s.tiltY : 0,
          twist: o.twist === true ? s.twist : 0,
          buttons: 1,
          pointerType: o.pointerType ?? 'pen',
        });
      }
      return out;
    });
}

/** A tool among the four P0 pens. */
export const toolArb: fc.Arbitrary<ToolCode> = fc.constantFrom<ToolCode>(1, 2, 3, 4);

/** A random style (f32-exact width, 0.01° nib or auto; `filled` and `dotted` true or absent). */
export const styleArb: fc.Arbitrary<StrokeStyle> = fc.record(
  {
    color: fc
      .integer({ min: 0, max: 0xffffffff })
      .map((v) => `#${(v >>> 0).toString(16).toUpperCase().padStart(8, '0')}`),
    width: fc.double({ min: 0.25, max: 40, noNaN: true }).map((w) => Math.fround(w)),
    stabiliser: fc.integer({ min: 0, max: 100 }),
    dashed: fc.boolean(),
    nibAngle: fc.oneof(
      fc.constant('auto' as const),
      fc.integer({ min: 0, max: 17999 }).map((v) => v / 100),
    ),
    // region C6a
    filled: fc.constant(true as const),
    dotted: fc.constant(true as const),
    // endregion C6a
  },
  { requiredKeys: ['color', 'width', 'stabiliser', 'dashed', 'nibAngle'] },
);

/** A stroke with arbitrary planes (not grid-snapped; the codec quantises). */
export const strokeArb: fc.Arbitrary<StrokeData> = fc
  .record({
    tool: fc.constantFrom<ToolCode>(1, 2, 3, 4, 5, 6),
    style: styleArb,
    mode: fc.constantFrom<StrokeData['pressureMode']>('measured', 'simulated', 'none'),
    angles: fc.boolean(),
    twist: fc.boolean(),
    n: fc.integer({ min: 1, max: 40 }),
    seedXs: fc.array(fc.double({ min: -1e4, max: 1e4, noNaN: true }), {
      minLength: 40,
      maxLength: 40,
    }),
    seedYs: fc.array(fc.double({ min: -1e4, max: 1e4, noNaN: true }), {
      minLength: 40,
      maxLength: 40,
    }),
    dts: fc.array(fc.double({ min: 0, max: 50, noNaN: true }), { minLength: 40, maxLength: 40 }),
    vals: fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 40, maxLength: 40 }),
    audio: fc.option(
      fc.record({
        recordingId: fc
          .array(
            fc.constantFrom(
              ...Array.from({ length: 64 }, (_, i) =>
                'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.charAt(i),
              ),
            ),
            {
              minLength: 16,
              maxLength: 16,
            },
          )
          .map((a) => a.join('')),
        offsetMs: fc.integer({ min: 0, max: 2 ** 32 - 1 }),
      }),
      { nil: undefined },
    ),
    shape: fc.option(
      fc.oneof(
        fc
          .array(fc.double({ min: -1e3, max: 1e3, noNaN: true }), { minLength: 4, maxLength: 4 })
          .map((params): ShapeFit => ({ kind: 1, params })),
        fc
          .tuple(
            fc.double({ min: -1e3, max: 1e3, noNaN: true }),
            fc.double({ min: -1e3, max: 1e3, noNaN: true }),
            fc.double({ min: 0, max: 1e3, noNaN: true }),
            fc.double({ min: 0, max: 1e3, noNaN: true }),
            fc.double({ min: -3, max: 3, noNaN: true }),
          )
          .map((params): ShapeFit => ({ kind: 5, params })),
      ),
      { nil: undefined },
    ),
    ms: fc.integer({ min: 0, max: 2 ** 48 - 1 }),
    counter: fc.integer({ min: 0, max: 0xffff }),
  })
  .map((r): StrokeData => {
    const t: number[] = [];
    let acc = 0;
    for (let i = 0; i < r.n; i++) {
      t.push(acc);
      acc += r.dts[i] ?? 0;
    }
    const xs = r.seedXs.slice(0, r.n);
    const ys = r.seedYs.slice(0, r.n);
    const v = r.vals.slice(0, r.n);
    const s = makeStroke({
      tool: r.tool,
      style: r.style,
      x: xs,
      y: ys,
      t,
      pressureMode: r.mode,
      ...(r.mode === 'measured' ? { pressure: v } : {}),
      ...(r.angles
        ? { altitude: v.map((a) => a * (Math.PI / 2)), azimuth: v.map((a) => a * 2 * Math.PI) }
        : {}),
      ...(r.twist ? { twist: v.map((a) => a * 2 * Math.PI) } : {}),
      ...(r.audio === undefined ? {} : { audio: r.audio }),
      ...(r.shape === undefined ? {} : { shape: r.shape }),
    });
    return { ...s, createdAt: { ms: r.ms, counter: r.counter } };
  });

/** A named fixed stroke for the golden-outline lock. */
export interface GoldenStroke {
  readonly name: string;
  readonly stroke: StrokeData;
}

/**
 * The fixed strokes whose outlines `src/test/ink/outlineGolden.ts` locks for
 * `algorithmVersion` 1: per pen, a 24-sample S-curve with every plane, the same curve with
 * simulated pressure, and a dot.
 */
export function goldenStrokes(): GoldenStroke[] {
  const out: GoldenStroke[] = [];
  const n = 24;
  const idx = Array.from({ length: n }, (_, i) => i);
  const x = idx.map((i) => 10 + 6 * i);
  const y = idx.map((i) => 50 + 20 * Math.sin(i / 4));
  const t = idx.map((i) => 8 * i);
  for (const tool of [1, 2, 3, 4] as const) {
    const width = tool === 4 ? 12 : 6;
    out.push({
      name: `tool ${String(tool)} measured`,
      stroke: makeStroke({
        tool,
        style: { width, stabiliser: 30 },
        x,
        y,
        t,
        pressure: idx.map((i) => 0.3 + (0.6 * i) / (n - 1)),
        altitude: idx.map(() => 0.9),
        azimuth: idx.map((i) => Math.PI / 4 + 0.02 * i),
        twist: idx.map((i) => 0.1 * i),
      }),
    });
    out.push({
      name: `tool ${String(tool)} simulated`,
      stroke: makeStroke({
        tool,
        style: { width, nibAngle: tool === 2 || tool === 4 ? 30 : 'auto' },
        x,
        y,
        t,
        pressureMode: 'simulated',
      }),
    });
    out.push({
      name: `tool ${String(tool)} dot`,
      stroke: makeStroke({ tool, style: { width }, x: [40], y: [40], pressure: [0.7] }),
    });
  }
  // region C6a
  // None: an entry here needs a new OUTLINE_GOLDEN entry. The bit-7/8 golden bytes live in
  // src/ink/codec/compat.test.ts.
  // endregion C6a
  return out;
}

/** The `goldenStrokes()` shapes (S-curve measured, simulated, dot) for one tool and width. */
function goldenShapes(tool: ToolCode, label: string, width: number): GoldenStroke[] {
  const n = 24;
  const idx = Array.from({ length: n }, (_, i) => i);
  const x = idx.map((i) => 10 + 6 * i);
  const y = idx.map((i) => 50 + 20 * Math.sin(i / 4));
  const t = idx.map((i) => 8 * i);
  return [
    {
      name: `${label} measured`,
      stroke: makeStroke({
        tool,
        style: { width, stabiliser: 30 },
        x,
        y,
        t,
        pressure: idx.map((i) => 0.3 + (0.6 * i) / (n - 1)),
        altitude: idx.map(() => 0.9),
        azimuth: idx.map((i) => Math.PI / 4 + 0.02 * i),
        twist: idx.map((i) => 0.1 * i),
      }),
    },
    {
      name: `${label} simulated`,
      stroke: makeStroke({ tool, style: { width }, x, y, t, pressureMode: 'simulated' }),
    },
    {
      name: `${label} dot`,
      stroke: makeStroke({ tool, style: { width }, x: [40], y: [40], pressure: [0.7] }),
    },
  ];
}

/**
 * The fixed pencil (tool 5) strokes whose outlines `src/test/ink/pencilGolden.ts` locks (B1p):
 * the `goldenStrokes()` shapes at width 6, then a 40-sample handwriting loop at width 3 as each
 * device stores it (measured pressure rising 0.1 → 1 without tilt; a USB-C Pencil, which
 * reports tilt but zero pressure, so the builder stores simulated pressure; a finger, simulated
 * and without angles; a strong tilt at altitude 0.3), and a three-sample tap at width 8.
 */
export function pencilGoldenStrokes(): GoldenStroke[] {
  const out = goldenShapes(5, 'pencil', 6);
  const n = 40;
  const idx = Array.from({ length: n }, (_, i) => i);
  const x = idx.map((i) => 20 + 2.5 * i + 5 * Math.cos(i * 0.35));
  const y = idx.map((i) => 60 + 7 * Math.sin(i * 0.35));
  const t = idx.map((i) => 4 * i);
  const base = { tool: 5 as const, style: { width: 3 }, x, y, t };
  out.push(
    {
      name: 'pencil measured pressure',
      stroke: makeStroke({ ...base, pressure: idx.map((i) => 0.1 + (0.9 * i) / (n - 1)) }),
    },
    {
      name: 'pencil USB-C zero pressure',
      stroke: makeStroke({
        ...base,
        pressureMode: 'simulated',
        altitude: idx.map(() => 0.8),
        azimuth: idx.map(() => 2.2),
      }),
    },
    { name: 'pencil finger', stroke: makeStroke({ ...base, pressureMode: 'simulated' }) },
    {
      name: 'pencil strong tilt',
      stroke: makeStroke({
        ...base,
        pressure: idx.map(() => 0.5),
        altitude: idx.map(() => 0.3),
        azimuth: idx.map((i) => 1 + 0.01 * i),
      }),
    },
    {
      name: 'pencil tap',
      stroke: makeStroke({
        tool: 5,
        style: { width: 8 },
        x: [60, 60, 60],
        y: [60, 60, 60],
        pressure: [0.4, 0.6, 0.5],
        altitude: [1, 1, 1],
        azimuth: [0.5, 0.5, 0.5],
      }),
    },
  );
  return out;
}

/**
 * The fixed tape (tool 6) strokes whose outlines `src/test/ink/tapeGolden.ts` locks (B1p): the
 * `goldenStrokes()` shapes at width 12 and a straight 3-sample strip at width 24.
 */
export function tapeGoldenStrokes(): GoldenStroke[] {
  const out = goldenShapes(6, 'tape', 12);
  out.push({
    name: 'tape strip',
    stroke: makeStroke({
      tool: 6,
      style: { width: 24, color: '#9373D14D' },
      x: [20, 90, 160],
      y: [200, 201, 203],
      pressure: [0.2, 1, 0.6],
    }),
  });
  return out;
}

/**
 * The dense pencil fixture (B1p spec item 12): a 300 × 300 pt square shaded with 8 pt pencil
 * strokes at 50 % overlap. 74 horizontal strokes with spines 4 pt apart (y = 4 … 296), each from
 * x = 4 to x = 296 so the round caps reach the square's edges, sampled every 2 pt at 4 ms
 * (500 pt/s) with constant measured `pressure` (default 0.3, light shading) and a shading
 * tilt (altitude π/4, azimuth π/2).
 */
export function pencilShadingFixture(pressure = 0.3): StrokeData[] {
  const out: StrokeData[] = [];
  const n = 147;
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let row = 1; row <= 74; row++) {
    out.push(
      makeStroke({
        tool: 5,
        style: { width: 8 },
        x: idx.map((i) => 4 + 2 * i),
        y: idx.map(() => 4 * row),
        t: idx.map((i) => 4 * i),
        pressure: idx.map(() => pressure),
        altitude: idx.map(() => Math.PI / 4),
        azimuth: idx.map(() => Math.PI / 2),
      }),
    );
  }
  return out;
}

/** Max |a − b| over two equal-length arrays (Infinity on a length mismatch). */
export function maxAbsDiff(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return Infinity;
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    m = Math.max(m, Math.abs((a[i] ?? 0) - (b[i] ?? 0)));
  }
  return m;
}

/** Symmetric Hausdorff distance between two point sets given as x, y pairs. */
export function hausdorff(a: Float64Array, b: Float64Array): number {
  const one = (p: Float64Array, q: Float64Array): number => {
    let worst = 0;
    for (let i = 0; i < p.length; i += 2) {
      let best = Infinity;
      for (let j = 0; j < q.length; j += 2) {
        best = Math.min(
          best,
          Math.hypot((p[i] ?? 0) - (q[j] ?? 0), (p[i + 1] ?? 0) - (q[j + 1] ?? 0)),
        );
      }
      worst = Math.max(worst, best);
    }
    return worst;
  };
  return Math.max(one(a, b), one(b, a));
}

function segPointDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let u = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  return Math.hypot(ax + u * dx - px, ay + u * dy - py);
}

/** Distance from (px, py) to the closed polygon `b` (x, y pairs) as a curve. */
export function distanceToBoundary(px: number, py: number, b: Float64Array): number {
  const m = b.length / 2;
  let best = Infinity;
  for (let j = 0; j < m; j++) {
    const q = (j + 1) % m;
    best = Math.min(
      best,
      segPointDistance(px, py, b[j * 2] ?? 0, b[j * 2 + 1] ?? 0, b[q * 2] ?? 0, b[q * 2 + 1] ?? 0),
    );
  }
  return best;
}

/** Distance from (px, py) to the nearest vertex of `b` (x, y pairs). */
export function distanceToVertex(px: number, py: number, b: Float64Array): number {
  let best = Infinity;
  for (let j = 0; j + 1 < b.length; j += 2) {
    best = Math.min(best, Math.hypot(px - (b[j] ?? 0), py - (b[j + 1] ?? 0)));
  }
  return best;
}

/**
 * Hausdorff distance between two closed polygons as curves (x, y pairs): every edge is
 * sampled at most `step` apart, so the result is within `step` / 2 of the exact value.
 */
export function boundaryHausdorff(a: Float64Array, b: Float64Array, step = 0.01): number {
  const one = (p: Float64Array, q: Float64Array): number => {
    const n = p.length / 2;
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[i * 2] ?? 0;
      const ay = p[i * 2 + 1] ?? 0;
      const bx = p[j * 2] ?? 0;
      const by = p[j * 2 + 1] ?? 0;
      const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
      for (let s = 0; s < k; s++) {
        const d = distanceToBoundary(ax + ((bx - ax) * s) / k, ay + ((by - ay) * s) / k, q);
        if (d > worst) worst = d;
      }
    }
    return worst;
  };
  return Math.max(one(a, b), one(b, a));
}

/** A random rigid motion of the page: rotation, optional reflection and translation. */
export const rigidMotionArb: fc.Arbitrary<Matrix> = fc
  .record({
    angle: fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
    reflect: fc.boolean(),
    tx: fc.double({ min: -1000, max: 1000, noNaN: true }),
    ty: fc.double({ min: -1000, max: 1000, noNaN: true }),
  })
  .map(({ angle, reflect, tx, ty }): Matrix => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return reflect ? [c, s, s, -c, tx, ty] : [c, s, -s, c, tx, ty];
  });

/** Applies `m` to x, y pairs. */
export function mapPairs(m: Matrix, points: ArrayLike<number>): Float64Array {
  const out = new Float64Array(points.length);
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i] ?? 0;
    const y = points[i + 1] ?? 0;
    out[i] = m[0] * x + m[2] * y + m[4];
    out[i + 1] = m[1] * x + m[3] * y + m[5];
  }
  return out;
}

/**
 * The documented equivariance bound for a stroke with footprint radius R (pt):
 * - position: the input snap differs by ≤ 2 × √2/128 (both sides within √2/128 of the exact
 *   point); the One Euro filter is a convex combination, so the filtered spines differ by
 *   at most that, and the output snap adds another 2 × √2/128: √2/32 in all;
 * - width: angles snap to 2π/256, so a nib (azimuth or twist) is off by ≤ π/256 rad, which
 *   moves an outline point by ≤ R × π/256 (the chisel corner and the fountain's
 *   0.65·|sin| term are both 1-Lipschitz in the angle, scaled by ≤ R);
 * - polygon chords: dots are fixed 13-gons and caps are 13-step arcs, so rotating a round end
 *   moves the polygon by up to its chord sagitta R × (1 − cos(π/13));
 * - decimation: the vendored outline skips an offset vertex when
 *   `dlx² + dly² <= minDistance` against the last kept vertex, with
 *   `minDistance = (width × smoothing)²` (core.ts). A rotated copy can keep a vertex the original
 *   skips (or the reverse), and each skipped vertex lies within √minDistance = width × smoothing
 *   of a kept one, so the polygons differ by at most width × smoothing.
 */
export function equivarianceBound(stroke: StrokeData): number {
  const r = maxFootprintRadius(stroke);
  const width = Math.fround(stroke.style.width);
  const decimation = width * penProfile(stroke.tool, width).smoothing;
  return Math.SQRT2 / 32 + r * (Math.PI / 256) + r * (1 - Math.cos(Math.PI / 13)) + decimation;
}
