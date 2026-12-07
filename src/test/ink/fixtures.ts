/**
 * Shared ink test fixtures and seeded fast-check arbitraries (B1a). Pure: no DOM, no Node.
 */
import fc from 'fast-check';
import type { PointerReading, PointerType } from '@/ink/sample';
import type { ShapeFit, StrokeData, StrokeStyle, ToolCode } from '@/ink/types';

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

/** A random style (f32-exact width, 0.01° nib or auto). */
export const styleArb: fc.Arbitrary<StrokeStyle> = fc.record({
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
});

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
