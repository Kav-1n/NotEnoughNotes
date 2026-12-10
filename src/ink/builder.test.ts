import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Rect } from '@/lib/pure/geometry';
import { createOutlineBuilder, type OutlineBuilderOptions } from './builder';
import { decodeStroke, encodeStroke } from './codec';
import { styledOutline } from './dash';
import { loadDashKit } from './dashKit';
import { coreAdd, coreRender, createCore } from './core';
import { coreConfigFor, outlineStroke, toOutline, traceOutline } from './outline';
import { createSamplePool, type PointerReading, type PointerType } from './sample';
import type { StrokeData } from './types';
import { HLC, INK_SEED, reading, readingsArb, style, styleArb, toolArb } from '@/test/ink/fixtures';

const RUNS = { seed: INK_SEED, numRuns: 200 };

// A dashed or dotted stroke streams its pattern once the dash kit is in (C6 split): install it, as the editor does.
beforeAll(async () => {
  expect(await loadDashKit()).not.toBeNull();
});

/** First index where two outlines differ bit for bit (`null` when identical). */
function bitDiff(a: Float64Array, b: Float64Array): string | null {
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

/**
 * The traced path's segments (`traceOutline`), each as its points: a quadratic is (start,
 * control, end) and lies in their convex hull; a line or the closing segment is (start, end).
 */
function tracedSegments(points: Float64Array): number[][] {
  const segs: number[][] = [];
  let x0 = 0;
  let y0 = 0;
  let sx = 0;
  let sy = 0;
  traceOutline(toOutline(points), {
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

/**
 * The points a redraw must cover when the displayed outline changes from `prev` to `next`:
 * every traced segment of either path that is not present bit for bit in the other (as a
 * multiset). Covering a segment's points covers the curve. No padding.
 */
function mustCover(prev: Float64Array | null, next: Float64Array): [number, number][] {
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

function covers(r: Rect | null, pts: [number, number][]): string | null {
  if (pts.length === 0) return null;
  if (r === null) return `null bounds for ${String(pts.length)} changed vertices`;
  const eps = 0;
  for (const [x, y] of pts) {
    if (x < r.x - eps || x > r.x + r.w + eps || y < r.y - eps || y > r.y + r.h + eps) {
      return `(${String(x)}, ${String(y)}) outside ${JSON.stringify(r)}`;
    }
  }
  return null;
}

interface Gesture {
  readonly options: OutlineBuilderOptions;
  readonly readings: PointerReading[];
  readonly cuts: number[];
  readonly views: number[];
  readonly reports: boolean[];
  readonly audio: boolean;
}

const gestureArb: fc.Arbitrary<Gesture> = fc
  .record({
    tool: toolArb,
    style: styleArb,
    pointerType: fc.constantFrom<PointerType>('pen', 'pen', 'touch', 'mouse'),
    twistSeen: fc.boolean(),
    angles: fc.boolean(),
    twist: fc.boolean(),
    wild: fc.boolean(),
  })
  .chain((o) =>
    fc.record({
      options: fc.constant({
        tool: o.tool,
        style: o.style,
        pointerType: o.pointerType,
        twistSeen: o.twistSeen,
      }),
      readings: readingsArb({
        pointerType: o.pointerType,
        angles: o.angles,
        twist: o.twist,
        wild: o.wild,
        maxLength: 70,
      }),
      cuts: fc.array(fc.integer({ min: 1, max: 9 }), { minLength: 1, maxLength: 40 }),
      views: fc.array(fc.nat({ max: 3 }), { minLength: 1, maxLength: 40 }),
      reports: fc.array(fc.boolean(), { minLength: 1, maxLength: 40 }),
      audio: fc.boolean(),
    }),
  );

/** Few readings with a sharp turn right after the first commit (dirtyBounds' hard case). */
const turnGestureArb: fc.Arbitrary<Gesture> = fc
  .record({
    tool: toolArb,
    width: fc.integer({ min: 1, max: 96 }).map((v) => v / 4),
    stabiliser: fc.constantFrom(0, 0, 10),
    pointerType: fc.constantFrom<PointerType>('pen', 'touch'),
    first: fc.integer({ min: 1, max: 4000 }).map((v) => v / 64),
    turns: fc.array(
      fc.record({
        angle: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        len: fc.integer({ min: 1, max: 2000 }).map((v) => v / 64),
      }),
      { minLength: 1, maxLength: 3 },
    ),
    views: fc.array(fc.nat({ max: 2 }), { minLength: 1, maxLength: 4 }),
  })
  .map((o) => {
    const readings: PointerReading[] = [
      reading(0, 0, 0, { pointerType: o.pointerType }),
      reading(o.first, 0, 8, { pointerType: o.pointerType }),
    ];
    let x = o.first;
    let y = 0;
    o.turns.forEach((tn, k) => {
      x += tn.len * Math.cos(tn.angle);
      y += tn.len * Math.sin(tn.angle);
      readings.push(reading(x, y, 16 + 8 * k, { pointerType: o.pointerType }));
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
      audio: false,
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

const AUDIO = { recordingId: 'AbCdEfGhIjKlMnOp', offsetMs: 4321 };

/** Drives a builder through a gesture, checking `peek` and `dirtyBounds` on the way. */
function drive(g: Gesture): { stroke: StrokeData; outline: Float64Array; problem: string | null } {
  const b = createOutlineBuilder(g.options);
  let latest: Float64Array;
  let reported: Float64Array | null = null;
  let problem: string | null = null;
  let i = 0;
  let step = 0;
  while (i < g.readings.length) {
    const n = g.cuts[step % g.cuts.length] ?? 1;
    b.push(g.readings.slice(i, i + n));
    i += n;
    const view = g.views[step % g.views.length] ?? 0;
    if (view === 0) {
      latest = b.current().points.slice();
    } else {
      const before = b.current().points.slice();
      const count = b.sampleCount;
      b.peek(predicted(g.readings, i, view));
      // peek stores nothing and changes nothing (INK-2).
      problem ??= b.sampleCount === count ? null : 'peek stored samples';
      const after = b.current().points;
      const d = bitDiff(before, after);
      problem ??= d === null ? null : `peek changed the outline: ${d}`;
      // Show the predicted outline again so it is the latest one returned.
      latest = b.peek(predicted(g.readings, i, view)).points.slice();
    }
    if (g.reports[step % g.reports.length] ?? true) {
      const c = covers(b.dirtyBounds(), mustCover(reported, latest));
      problem ??= c === null ? null : `dirtyBounds at step ${String(step)}: ${c}`;
      reported = latest;
    }
    step++;
  }
  problem ??= b.sampleCount === g.readings.length ? null : 'predicted or lost samples';
  const { stroke, outline } = b.finish({ createdAt: HLC, ...(g.audio ? { audio: AUDIO } : {}) });
  return { stroke, outline: outline.points, problem };
}

describe('createOutlineBuilder', () => {
  it('[E1] streaming equals batch, and finish() equals styledOutline(decode(encode(stroke))) bit for bit', () => {
    fc.assert(
      fc.property(gestureArb, (g) => {
        const live = drive(g);
        expect(live.problem).toBeNull();
        // One push, no peeks.
        const batch = createOutlineBuilder(g.options);
        batch.push(g.readings);
        const once = batch.finish({ createdAt: HLC, ...(g.audio ? { audio: AUDIO } : {}) });
        expect(bitDiff(once.outline.points, live.outline)).toBeNull();
        const bytes = encodeStroke(live.stroke);
        expect(encodeStroke(once.stroke)).toEqual(bytes);
        const back = decodeStroke(bytes);
        expect(back.ok).toBe(true);
        if (!back.ok) return;
        expect(bitDiff(styledOutline(back.stroke).points, live.outline)).toBeNull();
        expect(bitDiff(styledOutline(live.stroke).points, live.outline)).toBeNull();
        // The stored samples are already on the codec grid.
        expect(encodeStroke(back.stroke)).toEqual(bytes);
        expect(live.stroke.samples.x).toEqual(back.stroke.samples.x);
        expect(live.stroke.samples.t).toEqual(back.stroke.samples.t);
      }),
      RUNS,
    );
  });

  it('[E1] prefix stability: geometry older than the tail window never changes', () => {
    fc.assert(
      fc.property(
        toolArb,
        styleArb,
        readingsArb({ angles: true, twist: true, minLength: 2, maxLength: 80 }),
        (tool, st, readings) => {
          const b = createOutlineBuilder({ tool, style: st, pointerType: 'pen', twistSeen: true });
          b.push(readings);
          const { stroke } = b.finish({ createdAt: HLC });
          const s = stroke.samples;
          const core = createCore(coreConfigFor(stroke, false));
          const stages: { points: Float64Array; head: number; tail: number }[] = [];
          for (let i = 0; i < s.x.length; i++) {
            coreAdd(
              core,
              s.x[i] ?? 0,
              s.y[i] ?? 0,
              s.t[i] ?? 0,
              s.pressure?.[i] ?? 0,
              s.altitude?.[i] ?? 0,
              s.azimuth?.[i] ?? 0,
              s.twist?.[i] ?? 0,
            );
            // Every kept point at least a tail window from the end is committed, once the stroke
            // is past the pen's short range (and, for the tapered fountain, has 3 kept points).
            const total = core.krun[core.K - 1] ?? 0;
            const tapered = core.profile.taperStart > 0 || core.profile.taperEnd > 0;
            const settled = total >= core.profile.shortRange && (core.K >= 3 || !tapered);
            for (let k = 0; settled && k + 1 < core.K; k++) {
              if (total - (core.krun[k] ?? 0) >= core.window) {
                expect(k).toBeLessThan(core.committedK);
              }
            }
            const r = coreRender(core);
            if (!r.full) {
              const n = r.points.length / 2;
              const startCap = n - (r.left + r.endCap + r.right);
              stages.push({
                points: r.points,
                head: r.committedLeft,
                tail: r.committedRight + startCap,
              });
            }
          }
          const final = coreRender(core).points;
          expect(bitDiff(final, outlineStroke(stroke).points)).toBeNull();
          const m = final.length;
          for (const { points, head, tail } of stages) {
            expect(bitDiff(points.subarray(0, head * 2), final.subarray(0, head * 2))).toBeNull();
            expect(
              bitDiff(points.subarray(points.length - tail * 2), final.subarray(m - tail * 2)),
            ).toBeNull();
          }
        },
      ),
      { seed: INK_SEED, numRuns: 150 },
    );
  });

  it('[E1] dirtyBounds is null when nothing changed and covers a pressure-source rebuild', () => {
    const b = createOutlineBuilder({
      tool: 1,
      style: style({ width: 4 }),
      pointerType: 'pen',
      twistSeen: false,
    });
    expect(b.dirtyBounds()).toBeNull();
    // A USB-C Pencil probe: zero pressure with a button down keeps the source pending.
    b.push([reading(0, 0, 0, { pressure: 0 }), reading(10, 0, 8, { pressure: 0 })]);
    expect(b.pressureSource).toBe('pending');
    const first = b.current().points.slice();
    expect(b.dirtyBounds()).not.toBeNull();
    expect(b.dirtyBounds()).toBeNull();
    // A real pressure reading switches to measured and rebuilds the core.
    b.push([reading(20, 0, 16, { pressure: 0.9 })]);
    expect(b.pressureSource).toBe('measured');
    const next = b.current().points.slice();
    expect(covers(b.dirtyBounds(), mustCover(first, next))).toBeNull();
    const { stroke } = b.finish({ createdAt: HLC });
    expect(stroke.pressureMode).toBe('measured');
    expect(Array.from(stroke.samples.pressure ?? [])).toEqual([0, 0, 230 / 255]);
  });

  it('[Issue 2] dirtyBounds covers every changed traced segment when a stroke turns right after its first commit', () => {
    fc.assert(
      fc.property(turnGestureArb, (g) => {
        expect(drive(g).problem).toBeNull();
      }),
      { seed: INK_SEED, numRuns: 1500 },
    );
    // Seeded and deterministic; the generous timeout only absorbs coverage and shared-machine load.
  }, 30_000);

  it("[Issue 2] the reviewer's repro: a changed curve next to the start cap is covered", () => {
    const b = createOutlineBuilder({
      tool: 3,
      style: style({ width: 4, stabiliser: 0 }),
      pointerType: 'pen',
      twistSeen: false,
    });
    b.push([reading(0, 0, 0), reading(5, 0, 8)]);
    const first = b.current().points.slice();
    expect(covers(b.dirtyBounds(), mustCover(null, first))).toBeNull();
    b.push([reading(10, 4, 16)]);
    const next = b.current().points.slice();
    const changed = mustCover(first, next);
    // The curve that moved sits just left of the start point (x ≈ −0.059).
    expect(changed.some(([x]) => x < 0)).toBe(true);
    expect(covers(b.dirtyBounds(), changed)).toBeNull();
  });

  it("[Issue 3] the reviewer's repro: angles that start at the second sample keep both planes", () => {
    const b = createOutlineBuilder({
      tool: 2,
      style: style({ width: 8, nibAngle: 'auto' }),
      pointerType: 'pen',
      twistSeen: false,
    });
    b.push([
      reading(0, 0, 0, { tiltX: 0, tiltY: 0 }),
      reading(4, -4, 8, { tiltX: 35, tiltY: 35 }),
      reading(8, -8, 16, { tiltX: 35, tiltY: 35 }),
    ]);
    const { stroke, outline } = b.finish({ createdAt: HLC });
    expect(stroke.samples.altitude).toBeDefined();
    expect(stroke.samples.azimuth).toBeDefined();
    expect(stroke.samples.altitude?.[0]).toBeCloseTo(Math.PI / 2, 2);
    expect(stroke.samples.azimuth?.[0]).toBe(0);
    expect(bitDiff(outlineStroke(stroke).points, outline.points)).toBeNull();
  });

  it('[Issue 3] angles absent for the first k samples, then present: streaming = batch, both planes, early samples vertical', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 6 }),
        fc.boolean(),
        styleArb,
        readingsArb({ angles: true, minLength: 2, maxLength: 30 }),
        fc.array(fc.integer({ min: 1, max: 5 }), { minLength: 1, maxLength: 10 }),
        (k, nonFinite, st, raw, cuts) => {
          fc.pre(k < raw.length);
          const readings = raw.map((r, i): PointerReading => {
            const base: PointerReading = {
              x: r.x,
              y: r.y,
              t: r.t,
              pressure: r.pressure,
              tiltX: 0,
              tiltY: 0,
              twist: r.twist,
              buttons: r.buttons,
              pointerType: 'pen',
            };
            if (i >= k) {
              // Present: a definite tilt.
              return { ...base, tiltX: 20, tiltY: Number.isFinite(r.tiltY) ? r.tiltY : 0 };
            }
            return nonFinite ? { ...base, tiltX: NaN, tiltY: Infinity } : base;
          });
          const options = {
            tool: 2 as const,
            style: st,
            pointerType: 'pen' as const,
            twistSeen: false,
          };
          const live = drive({
            options,
            readings,
            cuts,
            views: [0, 1],
            reports: [true],
            audio: false,
          });
          expect(live.problem).toBeNull();
          const batch = createOutlineBuilder(options);
          batch.push(readings);
          const once = batch.finish({ createdAt: HLC });
          expect(bitDiff(once.outline.points, live.outline)).toBeNull();
          const s = live.stroke.samples;
          expect(s.altitude).toBeDefined();
          expect(s.azimuth).toBeDefined();
          const vertical = s.altitude?.[0] ?? 0;
          expect(vertical).toBeCloseTo(Math.PI / 2, 2);
          for (let i = 0; i < k; i++) {
            expect(s.altitude?.[i]).toBe(vertical);
            expect(s.azimuth?.[i]).toBe(0);
          }
          const back = decodeStroke(encodeStroke(live.stroke));
          expect(back.ok).toBe(true);
          if (!back.ok) return;
          expect(back.stroke.samples.altitude).toEqual(s.altitude);
          expect(back.stroke.samples.azimuth).toEqual(s.azimuth);
          expect(bitDiff(outlineStroke(back.stroke).points, live.outline)).toBeNull();
        },
      ),
      RUNS,
    );
  });

  it('[Issue 3] touch, mouse and a pen that never reports angles store no angle planes', () => {
    for (const pointerType of ['touch', 'mouse', 'pen'] as const) {
      const b = createOutlineBuilder({ tool: 2, style: style(), pointerType, twistSeen: false });
      const tilt = pointerType === 'pen' ? { tiltX: 0, tiltY: 0 } : { tiltX: 30, tiltY: 30 };
      b.push([
        reading(0, 0, 0, { pointerType, ...tilt }),
        reading(9, 3, 8, { pointerType, ...tilt }),
      ]);
      const { stroke } = b.finish({ createdAt: HLC });
      expect(stroke.samples.altitude).toBeUndefined();
      expect(stroke.samples.azimuth).toBeUndefined();
    }
  });

  it('[INK-1] a pen reporting zero pressure is simulated (3 readings, or at finish)', () => {
    const zero = (x: number, t: number): PointerReading => reading(x, 0, t, { pressure: 0 });
    const three = createOutlineBuilder({
      tool: 1,
      style: style(),
      pointerType: 'pen',
      twistSeen: false,
    });
    three.push([zero(0, 0), zero(5, 8)]);
    expect(three.pressureSource).toBe('pending');
    three.push([zero(10, 16), zero(15, 24)]);
    expect(three.pressureSource).toBe('simulated');
    expect(three.finish({ createdAt: HLC }).stroke.pressureMode).toBe('simulated');

    const short = createOutlineBuilder({
      tool: 1,
      style: style(),
      pointerType: 'pen',
      twistSeen: false,
    });
    short.push([zero(0, 0)]);
    const done = short.finish({ createdAt: HLC });
    expect(done.stroke.pressureMode).toBe('simulated');
    expect(done.stroke.samples.pressure).toBeUndefined();
    expect(bitDiff(done.outline.points, outlineStroke(done.stroke).points)).toBeNull();

    for (const pointerType of ['touch', 'mouse'] as const) {
      const b = createOutlineBuilder({ tool: 3, style: style(), pointerType, twistSeen: true });
      b.push([reading(0, 0, 0, { pointerType, pressure: 0.5, twist: 30 })]);
      expect(b.pressureSource).toBe('simulated');
      const { stroke } = b.finish({ createdAt: HLC });
      expect(stroke.pressureMode).toBe('simulated');
      // Twist and angles are pen-only.
      expect(stroke.samples.twist).toBeUndefined();
      expect(stroke.samples.altitude).toBeUndefined();
    }
  });

  it('stores twist only when the platform has seen it or a reading carries it', () => {
    const run = (twistSeen: boolean, twist: number): StrokeData => {
      const b = createOutlineBuilder({ tool: 4, style: style(), pointerType: 'pen', twistSeen });
      b.push([reading(0, 0, 0, { twist }), reading(10, 0, 8, { twist })]);
      return b.finish({ createdAt: HLC }).stroke;
    };
    expect(run(false, 0).samples.twist).toBeUndefined();
    expect(Array.from(run(true, 0).samples.twist ?? [])).toEqual([0, 0]);
    expect(run(false, 45).samples.twist?.[0]).toBeCloseTo(Math.PI / 4, 12);
  });

  it('normalises the style, drops non-finite readings and keeps time monotone', () => {
    const b = createOutlineBuilder({
      tool: 2,
      style: style({ color: '#9373d1ff', width: 2.1, nibAngle: 30.004 }),
      pointerType: 'pen',
      twistSeen: false,
    });
    b.push([
      reading(0, 0, 1000),
      reading(NaN, 0, 1004),
      reading(5, Infinity, 1006),
      reading(5, 5, 1008),
      reading(9, 5, 1003),
    ]);
    expect(b.sampleCount).toBe(3);
    const { stroke } = b.finish({ createdAt: HLC, audio: AUDIO });
    expect(stroke.style).toEqual({
      color: '#9373D1FF',
      width: Math.fround(2.1),
      stabiliser: 0,
      dashed: false,
      nibAngle: 30,
    });
    expect(Array.from(stroke.samples.t)).toEqual([0, 8, 8]);
    expect(stroke.audio).toEqual(AUDIO);
    expect(stroke.audio).not.toBe(AUDIO);
    expect(stroke.createdAt).toEqual(HLC);
  });

  it('peek with nothing stored or an empty prediction shows the stored ink; the pencil draws (B1p)', () => {
    const b = createOutlineBuilder({
      tool: 1,
      style: style(),
      pointerType: 'pen',
      twistSeen: false,
    });
    expect(b.peek([reading(0, 0, 0)]).points).toHaveLength(0);
    expect(b.current().contours).toHaveLength(0);
    b.push([reading(0, 0, 0), reading(30, 0, 8)]);
    expect(b.peek([]).points).toEqual(b.current().points);
    expect(b.peek([reading(NaN, 0, 9)]).points).toEqual(b.current().points);

    // Tools 5 and 6 drew nothing before B1p; every valid tool renders now.
    const pencil = createOutlineBuilder({
      tool: 5,
      style: style(),
      pointerType: 'pen',
      twistSeen: false,
    });
    expect(pencil.current().points).toHaveLength(0);
    expect(pencil.peek([]).points).toHaveLength(0);
    pencil.push([reading(0, 0, 0), reading(30, 0, 8)]);
    expect(pencil.peek([reading(40, 0, 16)]).points.length).toBeGreaterThan(0);
    expect(pencil.current().bodyContours).toBe(1);
    const done = pencil.finish({ createdAt: HLC });
    expect(done.outline).toEqual(outlineStroke(done.stroke));
    expect(done.stroke.tool).toBe(5);
  });

  it('rejects misuse with invariant errors', () => {
    const opts: OutlineBuilderOptions = {
      tool: 1,
      style: style(),
      pointerType: 'pen',
      twistSeen: false,
    };
    expect(() => createOutlineBuilder({ ...opts, style: style({ width: 0 }) })).toThrow();
    expect(() => createOutlineBuilder({ ...opts, style: style({ stabiliser: 101 }) })).toThrow();
    const empty = createOutlineBuilder(opts);
    expect(() => empty.finish({ createdAt: HLC })).toThrow(/at least one sample/);
    const b = createOutlineBuilder(opts);
    b.push([reading(0, 0, 0)]);
    expect(() => b.finish({ createdAt: { ms: -1, counter: 0 } })).toThrow(/createdAt/);
    expect(() =>
      b.finish({ createdAt: HLC, audio: { recordingId: 'short', offsetMs: 0 } }),
    ).toThrow(/audio/);
    b.finish({ createdAt: HLC });
    expect(() => {
      b.push([reading(1, 1, 1)]);
    }).toThrow(/after finish/);
    expect(() => b.peek([])).toThrow(/after finish/);
    expect(() => b.finish({ createdAt: HLC })).toThrow(/twice/);
  });

  it('reuses pooled buffers across strokes without leaking samples', () => {
    const pool = createSamplePool();
    const opts: OutlineBuilderOptions = {
      tool: 3,
      style: style(),
      pointerType: 'pen',
      twistSeen: false,
      pool,
    };
    const a = createOutlineBuilder(opts);
    a.push(Array.from({ length: 300 }, (_, i) => reading(i, Math.sin(i / 9) * 20, i * 4)));
    const first = a.finish({ createdAt: HLC }).stroke;
    const b = createOutlineBuilder(opts);
    b.push([reading(0, 0, 0), reading(4, 4, 8)]);
    const second = b.finish({ createdAt: HLC }).stroke;
    expect(first.samples.x).toHaveLength(300);
    expect(Array.from(second.samples.x)).toEqual([0, 4]);
    // The finished stroke owns its columns: reusing the pool does not touch them.
    expect(first.samples.x[1]).toBe(1);
  });
});
