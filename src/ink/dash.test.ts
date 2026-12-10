/**
 * Dashed and dotted lines (C6 items 6 and 7): line style keys, the pattern lengths, freehand and per-edge patterns,
 * the outline (one contour per mark, half-widths from the spine) and its properties; a dashed or dotted arrow's heads
 * draw whole (C6b T14m).
 */
import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import { createOutlineBuilder } from './builder';
import { decodeStroke, encodeStroke } from './codec';
import {
  DASH_CONFIG,
  dashLengths,
  dashOutline,
  dashSpine,
  freehandMarks,
  shapeMarks,
  styledOutline,
  type DashMark,
} from './dash';
import { loadDashKit } from './dashKit';
import { isDashable, lineStyleOf, withLineStyle, type LineStyle } from './lineStyle';
import { outlineBounds, outlineStroke, type Outline } from './outline';
import type { PointerReading } from './sample';
import { shapeSamples, shapeVertices } from './shapes';
import { arrowHeadRanges, withArrowheads, type ArrowHeads } from './shapes/arrow';
import { arrowKit, loadArrowKit } from './shapes/arrowKit';
import { bakeTransform } from './transform';
import {
  SHAPE_KIND,
  TOOL,
  type ShapeFit,
  type StrokeData,
  type StrokeStyle,
  type ToolCode,
} from './types';
import {
  HLC,
  INK_SEED,
  makeStroke,
  reading,
  readingsArb,
  rigidMotionArb,
  strokeArb,
  style,
  styleArb,
} from '@/test/ink/fixtures';

function fcRuns(defaultRuns: number): number {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  const raw = env?.NEN_FC_RUNS;
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : defaultRuns;
}

const RUNS = { seed: INK_SEED, numRuns: fcRuns(100) };
/** Each property test's explicit budget, scaled with the run count. */
const PROPERTY_TIMEOUT_MS = Math.max(60_000, RUNS.numRuns * 120);

const DASHABLE: readonly ToolCode[] = [TOOL.ballpoint, TOOL.fineliner];
const NOT_DASHABLE: readonly ToolCode[] = [TOOL.fountain, TOOL.highlighter, TOOL.pencil, TOOL.tape];

// The live builder reads the dash kit (C6 split): install it before the streaming tests.
beforeAll(async () => {
  expect(await loadDashKit()).not.toBeNull();
});

/** A straight horizontal line `length` pt long sampled every 1 pt (optional pressure along it, 0 → 1). */
function line(
  tool: ToolCode,
  st: Partial<StrokeStyle>,
  length = 100,
  pressure?: (u: number) => number,
): StrokeData {
  const x = Array.from({ length: length + 1 }, (_, i) => i);
  return makeStroke({
    tool,
    style: st,
    x,
    y: x.map(() => 50),
    ...(pressure === undefined ? {} : { pressure: x.map((v) => pressure(v / length)) }),
  });
}

/** The contours of an outline, each as its x, y pairs. */
function contoursOf(o: Outline): Float64Array[] {
  const out: Float64Array[] = [];
  for (let c = 0; c < o.contours.length; c++) {
    const from = (o.contours[c] ?? 0) * 2;
    const to = c + 1 < o.contours.length ? (o.contours[c + 1] ?? 0) * 2 : o.points.length;
    out.push(o.points.slice(from, to));
  }
  return out;
}

function xRange(points: Float64Array): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    lo = Math.min(lo, points[i] ?? 0);
    hi = Math.max(hi, points[i] ?? 0);
  }
  return [lo, hi];
}

/** First index where two arrays differ bit for bit (`null` when identical). */
function bitDiff(a: ArrayLike<number>, b: ArrayLike<number>): string | null {
  if (a.length !== b.length) return `length ${String(a.length)} vs ${String(b.length)}`;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return `index ${String(i)}: ${String(a[i])} vs ${String(b[i])}`;
  }
  return null;
}

/** The result of `f`, or the message it throws (so throwing and returning both compare). */
function attempt<T>(f: () => T): T | string {
  try {
    return f();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Cumulative fit arc length at each vertex, mapped onto a spine `length` pt long (as `shapeMarks` does). */
function corners(vs: readonly { x: number; y: number }[], length: number): number[] {
  const acc = [0];
  for (let i = 1; i < vs.length; i++) {
    const p = vs[i - 1];
    const q = vs[i];
    acc.push((acc[i - 1] ?? 0) + (p && q ? Math.hypot(q.x - p.x, q.y - p.y) : 0));
  }
  const total = acc[acc.length - 1] ?? 0;
  return acc.map((v, i) => (i === acc.length - 1 ? length : (v * length) / total));
}

/** Length of `[a, b]` inside `[lo, hi]`. */
function overlap(a: number, b: number, lo: number, hi: number): number {
  return Math.max(0, Math.min(b, hi) - Math.max(a, lo));
}

/** A snapped shape stroke of `fit` drawn with `tool` and `st`. */
function shapeStroke(fit: ShapeFit, tool: ToolCode, st: Partial<StrokeStyle>): StrokeData {
  const raw = makeStroke({
    tool,
    style: st,
    x: [0, 50, 100],
    y: [0, 40, 0],
    pressure: [0.5, 0.5, 0.5],
  });
  const s = shapeSamples(fit, raw);
  if (s === null) throw new Error('invalid fit');
  return s;
}

const TRIANGLE: ShapeFit = { kind: SHAPE_KIND.triangle, params: [100, 300, 220, 80, 340, 300] };
const RECTANGLE: ShapeFit = { kind: SHAPE_KIND.rectangle, params: [300, 300, 240, 130, 0.2] };
const POLYGON: ShapeFit = {
  kind: SHAPE_KIND.polygon,
  params: [100, 100, 260, 90, 330, 200, 240, 330, 90, 260],
};
const ELLIPSE: ShapeFit = { kind: SHAPE_KIND.ellipse, params: [300, 300, 140, 70, 0.4] };
const LINE_FIT: ShapeFit = { kind: SHAPE_KIND.line, params: [50, 50, 263, 121] };

describe('line style keys', () => {
  it('dashes only the ballpoint and the fineliner', () => {
    for (const tool of [1, 2, 3, 4, 5, 6] as const) {
      expect(isDashable(tool)).toBe(DASHABLE.includes(tool));
    }
  });

  it('lineStyleOf: dotted wins over dashed, and other tools always draw solid', () => {
    for (const tool of DASHABLE) {
      expect(lineStyleOf({ tool, style: style() })).toBe('solid');
      expect(lineStyleOf({ tool, style: style({ dashed: true }) })).toBe('dashed');
      expect(lineStyleOf({ tool, style: style({ dotted: true }) })).toBe('dotted');
      expect(lineStyleOf({ tool, style: style({ dashed: true, dotted: true }) })).toBe('dotted');
    }
    for (const tool of NOT_DASHABLE) {
      expect(lineStyleOf({ tool, style: style({ dashed: true, dotted: true }) })).toBe('solid');
    }
  });

  it('withLineStyle sets at most one of dashed and dotted, and omits dotted unless true', () => {
    const base = style();
    const dashed = withLineStyle(base, 'dashed');
    expect(dashed).toEqual({ ...base, dashed: true });
    expect('dotted' in dashed).toBe(false);
    const dotted = withLineStyle(dashed, 'dotted');
    expect(dotted).toEqual({ ...base, dashed: false, dotted: true });
    const solid = withLineStyle(dotted, 'solid');
    expect(solid).toEqual(base);
    expect('dotted' in solid).toBe(false);
    expect(withLineStyle(dotted, 'dashed')).toEqual({ ...base, dashed: true });
    // Inputs are never mutated.
    expect(base.dashed).toBe(false);
    expect(dotted.dotted).toBe(true);
  });

  it('withLineStyle returns the same style when nothing changes, and drops a stray dotted: false', () => {
    const base = style();
    expect(withLineStyle(base, 'solid')).toBe(base);
    const dashed = style({ dashed: true });
    expect(withLineStyle(dashed, 'dashed')).toBe(dashed);
    const dotted = style({ dotted: true });
    expect(withLineStyle(dotted, 'dotted')).toBe(dotted);
    const stray = { ...style(), dotted: false } as unknown as StrokeStyle;
    const clean = withLineStyle(stray, 'solid');
    expect(clean).not.toBe(stray);
    expect('dotted' in clean).toBe(false);
    // A legacy record with both bits keeps drawing dotted, and setting dotted canonicalises it.
    const both = style({ dashed: true, dotted: true });
    expect(withLineStyle(both, 'dotted')).toEqual(style({ dotted: true }));
  });

  it('withLineStyle round-trips every style through lineStyleOf', () => {
    fc.assert(
      fc.property(
        styleArb,
        fc.constantFrom<LineStyle>('solid', 'dashed', 'dotted'),
        fc.constantFrom(...DASHABLE),
        (st, ls, tool) => {
          const next = withLineStyle(st, ls);
          expect(lineStyleOf({ tool, style: next })).toBe(ls);
          expect(next.dashed && next.dotted === true).toBe(false);
          expect(next.dotted === undefined || next.dotted).toBe(true);
          // Only the two line keys change.
          const { dashed: _a, dotted: _b, ...rest } = next;
          const { dashed: _c, dotted: _d, ...before } = st;
          expect(rest).toEqual(before);
        },
      ),
      RUNS,
    );
  });
});

describe('pattern lengths', () => {
  it('follows DASH_CONFIG: visible dash max(4w, 4), visible gap max(2w, 2.5), dot pitch max(2w, w + 2)', () => {
    expect(DASH_CONFIG).toMatchObject({ cap: 'round', dot: 'round' });
    expect(dashLengths(2)).toEqual({ dash: 6, gap: 6, period: 12, pitch: 4 });
    expect(dashLengths(0.5)).toEqual({ dash: 3.5, gap: 3, period: 6.5, pitch: 2.5 });
    expect(dashLengths(8)).toEqual({ dash: 24, gap: 24, period: 48, pitch: 16 });
    // The visible dash is the spine dash plus a cap of w / 2 at each end; the visible gap loses them.
    for (const w of [0.25, 0.5, 1, 2, 3, 8, 20]) {
      const l = dashLengths(w);
      expect(l.dash + w).toBeCloseTo(Math.max(4 * w, 4), 12);
      expect(l.gap - w).toBeCloseTo(Math.max(2 * w, 2.5), 12);
      expect(l.period).toBeCloseTo(l.dash + l.gap, 12);
    }
  });
});

describe('freehand pattern', () => {
  const golden: readonly (readonly [number, LineStyle, number])[] = [
    [0.5, 'dashed', 16],
    [2, 'dashed', 9],
    [8, 'dashed', 3],
    [0.5, 'dotted', 41],
    [2, 'dotted', 26],
    [8, 'dotted', 7],
  ];

  it.each(golden)('a 100 pt line at width %d draws %s with the golden count', (w, ls, count) => {
    for (const tool of DASHABLE) {
      const s = line(tool, withLineStyle(style({ width: w }), ls));
      const sp = dashSpine(s);
      expect(sp.s[sp.n - 1]).toBe(100);
      const o = dashOutline(s);
      expect(o.contours.length).toBe(count);
      expect(o.bodyContours).toBeUndefined();
      expect(styledOutline(s)).toEqual(o);
    }
  });

  it('starts at the first sample and clips the last dash at the end of the line', () => {
    const w = 2;
    const marks = freehandMarks(dashLengths(w), false, 100);
    expect(marks[0]).toEqual({ a: 0, b: 6, dot: false });
    expect(marks[marks.length - 1]).toEqual({ a: 96, b: 100, dot: false });
    const s = line(TOOL.fineliner, style({ width: w, dashed: true }));
    const cs = contoursOf(dashOutline(s));
    const r =
      (xRange(cs[0] ?? new Float64Array())[1] - xRange(cs[0] ?? new Float64Array())[0] - 6) / 2;
    // The first dash spans the spine's [0, 6] plus a round cap each side.
    const [lo, hi] = xRange(cs[0] ?? new Float64Array());
    expect(lo).toBeCloseTo(-r, 9);
    expect(hi).toBeCloseTo(6 + r, 9);
    const [lastLo, lastHi] = xRange(cs[cs.length - 1] ?? new Float64Array());
    expect(lastLo).toBeCloseTo(96 - r, 9);
    expect(lastHi).toBeCloseTo(100 + r, 9);
  });

  it('dots sit one pitch apart, from the first sample', () => {
    const marks = freehandMarks(dashLengths(2), true, 10);
    expect(marks).toEqual([0, 4, 8].map((c) => ({ a: c, b: c, dot: true })));
  });

  it('a one-sample stroke draws one dot of its half-width', () => {
    const s = makeStroke({
      tool: TOOL.ballpoint,
      style: { dotted: true, width: 4 },
      x: [20],
      y: [30],
    });
    const o = dashOutline(s);
    expect(o.contours.length).toBe(1);
    const sp = dashSpine(s);
    const b = outlineBounds(o);
    expect(b?.w).toBeCloseTo(2 * (sp.r[0] ?? 0), 9);
    const dashed = dashOutline({ ...s, style: style({ dashed: true, width: 4 }) });
    expect(dashed.contours.length).toBe(1);
  });
});

describe('a dashed stroke within its first dash', () => {
  it('draws exactly its solid outline, so a dashed tap is the solid dot', () => {
    // The 1,000-run counterexample: a 0.09 pt ballpoint flick that the core draws as one dot.
    const tap = makeStroke({
      tool: TOOL.ballpoint,
      style: { dashed: true, width: 2.689873456954956, stabiliser: 1 },
      x: [0, 0, 0],
      y: [0, -0.09375, -0.09375],
      t: [0, 0.5, 1],
      pressure: [0.050980392156862744, 0.9803921568627451, 0.050980392156862744],
    });
    expect(dashOutline(tap)).toEqual(outlineStroke(tap));
    const { dash } = dashLengths(2);
    for (const tool of DASHABLE) {
      const fits = line(tool, { width: 2, dashed: true }, dash);
      expect(dashOutline(fits)).toEqual(outlineStroke(fits));
      expect(styledOutline(fits)).toEqual(outlineStroke(fits));
      // One pt longer, the first dash is cut; dots never draw solid.
      const longer = line(tool, { width: 2, dashed: true }, dash + 1);
      expect(dashOutline(longer).contours.length).toBe(1);
      expect(dashOutline(longer)).not.toEqual(outlineStroke(longer));
      expect(dashOutline(line(tool, { width: 2, dotted: true }, dash)).contours.length).toBe(2);
    }
  });

  it('streams the solid outline until the stroke outgrows its first dash, and reports what it replaces', () => {
    const options = (st: Partial<StrokeStyle>) => ({
      tool: TOOL.fineliner,
      style: style({ width: 2, ...st }),
      pointerType: 'pen' as const,
      twistSeen: false,
    });
    const covers = (r: ReturnType<typeof outlineBounds>, o: Outline): boolean => {
      const b = outlineBounds(o);
      return (
        r !== null &&
        b !== null &&
        r.x <= b.x &&
        r.y <= b.y &&
        r.x + r.w >= b.x + b.w &&
        r.y + r.h >= b.y + b.h
      );
    };
    const dashed = createOutlineBuilder(options({ dashed: true }));
    const solid = createOutlineBuilder(options({}));
    const first = [0, 2, 4].map((x, i) => reading(x, 50, i * 8));
    dashed.push(first);
    solid.push(first);
    const shown = dashed.current();
    expect(shown).toEqual(solid.current());
    expect(covers(dashed.dirtyBounds(), shown)).toBe(true);
    dashed.push(Array.from({ length: 20 }, (_, i) => reading(6 + 2 * i, 50, 24 + 8 * i)));
    const cut = dashed.current();
    expect(cut.contours.length).toBeGreaterThan(1);
    // The rect covers the dashes and the solid frame they replace.
    const dirty = dashed.dirtyBounds();
    expect(covers(dirty, cut)).toBe(true);
    expect(covers(dirty, shown)).toBe(true);
    const done = dashed.finish({ createdAt: HLC });
    expect(done.outline).toEqual(dashOutline(done.stroke));
  });
});

describe('predicted frames (peek)', () => {
  const options = (tool: ToolCode, ls: LineStyle) => ({
    tool,
    style: withLineStyle(style({ width: 2 }), ls),
    pointerType: 'pen' as const,
    twistSeen: false,
  });
  /** A copy: a live outline views the stream's buffer, which its next frame rewrites. */
  const copy = (o: Outline): Outline => ({
    points: o.points.slice(),
    contours: o.contours.slice(),
  });
  /** Each contour of `o` as a key, bit for bit, so frames compare as multisets of contours. */
  const keysOf = (o: Outline): string[] => contoursOf(o).map((c) => Array.from(c).join(','));
  /** The keys of `a` that `b` does not have (multiset difference). */
  const without = (a: readonly string[], b: readonly string[]): string[] => {
    const pool = new Map<string, number>();
    for (const k of b) pool.set(k, (pool.get(k) ?? 0) + 1);
    return a.filter((k) => {
      const n = pool.get(k) ?? 0;
      if (n > 0) pool.set(k, n - 1);
      return n === 0;
    });
  };
  /** True when `rect` holds every vertex of every contour key in `keys`. */
  const holds = (rect: ReturnType<typeof outlineBounds>, keys: readonly string[]): boolean =>
    keys.every((k) => {
      const v = k.split(',').map(Number);
      for (let i = 0; i + 1 < v.length; i += 2) {
        const x = v[i] ?? Number.NaN;
        const y = v[i + 1] ?? Number.NaN;
        if (
          rect === null ||
          !(x >= rect.x - 1e-9 && x <= rect.x + rect.w + 1e-9) ||
          !(y >= rect.y - 1e-9 && y <= rect.y + rect.h + 1e-9)
        ) {
          return false;
        }
      }
      return true;
    });
  /** Every contour that differs between two consecutive frames lies inside the rect reported after the second. */
  const expectDirtyCovers = (
    rect: ReturnType<typeof outlineBounds>,
    from: Outline | null,
    to: Outline,
  ): void => {
    const a = from === null ? [] : keysOf(from);
    const b = keysOf(to);
    const changed = [...without(a, b), ...without(b, a)];
    if (changed.length > 0) expect(holds(rect, changed)).toBe(true);
  };
  /** 16 pt of prediction past `last`: more than a dash period (12 pt at width 2) and four dot pitches. */
  const predictionAfter = (last: PointerReading): PointerReading[] =>
    [1, 2, 3, 4].map((k) => reading(last.x + 4 * k, last.y, last.t + 8 * k));

  for (const tool of DASHABLE) {
    for (const ls of ['dashed', 'dotted'] as const) {
      it(`tool ${String(tool)} ${ls}: shows the predicted tail, leaves the real marks alone and reports what changed`, () => {
        const real = Array.from({ length: 60 }, (_, i) => reading(2 * i, 50, 8 * i));
        const live = createOutlineBuilder(options(tool, ls));
        // The same readings without predictions: the frames a predicted frame must not disturb.
        const plain = createOutlineBuilder(options(tool, ls));
        let shownBefore: Outline | null = null;
        for (let at = 0; at < real.length; at += 3) {
          const chunk = real.slice(at, at + 3);
          live.push(chunk);
          plain.push(chunk);
          const last = chunk[chunk.length - 1];
          if (last === undefined) throw new Error('empty chunk');

          const now = copy(live.current());
          expectDirtyCovers(live.dirtyBounds(), shownBefore, now);
          const predicted = copy(live.peek(predictionAfter(last)));
          expectDirtyCovers(live.dirtyBounds(), now, predicted);
          // The predicted tail is drawn: the frame reaches past the real one by more than a dash or two dots.
          expect(xRange(predicted.points)[1]).toBeGreaterThan(xRange(now.points)[1] + 4);
          expect(predicted.contours.length).toBeGreaterThanOrEqual(now.contours.length);
          // Marks more than two periods behind the pen are settled: the prediction leaves them as they were.
          const settledNow = keysOf(now).filter((k) => {
            const xs = k
              .split(',')
              .filter((_, i) => i % 2 === 0)
              .map(Number);
            return Math.max(...xs) < last.x - 24;
          });
          expect(without(settledNow, keysOf(predicted))).toEqual([]);

          // The next real frame is the frame of a builder that never predicted, bit for bit.
          const after = copy(live.current());
          expectDirtyCovers(live.dirtyBounds(), predicted, after);
          const reference = plain.current();
          expect(bitDiff(after.points, reference.points)).toBeNull();
          expect(Array.from(after.contours)).toEqual(Array.from(reference.contours));
          shownBefore = after;
        }
        const done = live.finish({ createdAt: HLC });
        expect(bitDiff(done.outline.points, dashOutline(done.stroke).points)).toBeNull();
      });
    }

    it(`tool ${String(tool)} dashed: a prediction past the first dash shows dashes while the real frame stays solid`, () => {
      const solid = createOutlineBuilder(options(tool, 'solid'));
      const live = createOutlineBuilder(options(tool, 'dashed'));
      // 4 pt of real line: inside the first dash (6 pt of spine at width 2), so the real frame is all ink.
      const real = [0, 2, 4].map((x, i) => reading(x, 50, 8 * i));
      live.push(real);
      solid.push(real);
      const allInk = copy(live.current());
      expect(allInk).toEqual(solid.current());
      expectDirtyCovers(live.dirtyBounds(), null, allInk);

      const last = real[real.length - 1];
      if (last === undefined) throw new Error('no reading');
      const predicted = copy(live.peek(predictionAfter(last)));
      // Past its first dash the predicted line is cut into dashes: more than one contour, not the solid outline.
      expect(predicted.contours.length).toBeGreaterThan(1);
      expect(xRange(predicted.points)[1]).toBeGreaterThan(xRange(allInk.points)[1] + 4);
      const dirty = live.dirtyBounds();
      expectDirtyCovers(dirty, allInk, predicted);
      // The rect also holds the whole solid frame the dashes replace.
      expect(holds(dirty, keysOf(allInk))).toBe(true);

      // Without the prediction the frame is solid again, and the rect holds the dashes it removes.
      const back = copy(live.current());
      expect(back).toEqual(solid.current());
      const backDirty = live.dirtyBounds();
      expectDirtyCovers(backDirty, predicted, back);
      expect(holds(backDirty, without(keysOf(predicted), keysOf(back)))).toBe(true);
    });
  }
});

describe('half-widths follow pressure', () => {
  it('each dot is a disc of the spine half-width at its centre', () => {
    const s = line(TOOL.ballpoint, style({ width: 6, dotted: true }), 100, (u) => 0.1 + 0.9 * u);
    const sp = dashSpine(s);
    const radiusAt = (a: number): number => {
      for (let k = 1; k < sp.n; k++) {
        const s0 = sp.s[k - 1] ?? 0;
        const s1 = sp.s[k] ?? 0;
        if (a <= s1) {
          const u = s1 > s0 ? (a - s0) / (s1 - s0) : 0;
          return (sp.r[k - 1] ?? 0) + ((sp.r[k] ?? 0) - (sp.r[k - 1] ?? 0)) * u;
        }
      }
      return sp.r[sp.n - 1] ?? 0;
    };
    const marks = freehandMarks(dashLengths(6), true, sp.s[sp.n - 1] ?? 0);
    const cs = contoursOf(dashOutline(s));
    expect(cs.length).toBe(marks.length);
    const radii = cs.map((c) => {
      const [lo, hi] = xRange(c);
      return (hi - lo) / 2;
    });
    radii.forEach((r, i) => {
      expect(r).toBeCloseTo(radiusAt(marks[i]?.a ?? 0), 9);
    });
    // Light at the start, heavy at the end.
    expect(radii[radii.length - 1] ?? 0).toBeGreaterThan((radii[0] ?? 0) * 1.5);
  });

  it('a dash is as wide as the spine along it', () => {
    const s = line(TOOL.ballpoint, style({ width: 6, dashed: true }), 100, (u) => 0.1 + 0.9 * u);
    const sp = dashSpine(s);
    const cs = contoursOf(dashOutline(s));
    const halfHeights = cs.map((c) => {
      let hi = 0;
      for (let i = 1; i < c.length; i += 2) hi = Math.max(hi, Math.abs((c[i] ?? 0) - 50));
      return hi;
    });
    for (let i = 1; i < halfHeights.length; i++) {
      expect(halfHeights[i] ?? 0).toBeGreaterThanOrEqual((halfHeights[i - 1] ?? 0) - 1e-9);
    }
    const maxR = Math.max(...Array.from(sp.r.subarray(0, sp.n)));
    expect(Math.max(...halfHeights)).toBeLessThanOrEqual(maxR + 1e-9);
  });
});

describe('snapped shapes', () => {
  /** Checks the per-edge fit: a mark across every corner, whole periods on every edge. */
  function checkEdges(fit: ShapeFit, w: number): void {
    const s = shapeStroke(fit, TOOL.fineliner, { width: w, dashed: true });
    const sp = dashSpine(s);
    const length = sp.s[sp.n - 1] ?? 0;
    const vs = shapeVertices(fit);
    const l = dashLengths(w);
    const marks = shapeMarks(l, false, length, fit.kind, vs);
    const cs = corners(vs, length);
    const m = vs.length - 1;
    // The wrap mark at the first corner starts before 0.
    expect(marks[0]?.a ?? 0).toBeLessThan(0);
    for (let i = 0; i < m; i++) {
      const c = cs[i] ?? 0;
      const across = marks.find((mk) => mk.a < c && c < mk.b);
      expect(across, `corner ${String(i)}`).toBeDefined();
      // Whole periods: the edge's dashes cover exactly the duty cycle of its length.
      const lo = cs[i] ?? 0;
      const hi = cs[i + 1] ?? 0;
      let covered = 0;
      for (const mk of marks) {
        covered += overlap(mk.a, mk.b, lo, hi);
        if (mk.a < 0) covered += overlap(length + mk.a, length, lo, hi);
      }
      expect(covered / (hi - lo)).toBeCloseTo(l.dash / l.period, 9);
    }
    // One contour per mark.
    expect(dashOutline(s).contours.length).toBe(marks.length);
    // Dotted: a dot on every corner, evenly spaced along every edge.
    const dots = shapeMarks(l, true, length, fit.kind, vs);
    for (let i = 0; i < m; i++) {
      const lo = cs[i] ?? 0;
      const hi = cs[i + 1] ?? 0;
      const on = dots.filter((d) => d.a >= lo - 1e-9 && d.a < hi - 1e-9).map((d) => d.a);
      expect(on[0]).toBeCloseTo(lo, 9);
      const k = on.length;
      expect(k).toBe(Math.max(1, Math.round((hi - lo) / l.pitch)));
      on.forEach((a, j) => {
        expect(a).toBeCloseTo(lo + (j * (hi - lo)) / k, 9);
      });
    }
    const dotted = shapeStroke(fit, TOOL.ballpoint, { width: w, dotted: true });
    expect(dashOutline(dotted).contours.length).toBe(
      shapeMarks(l, true, dashSpine(dotted).s[dashSpine(dotted).n - 1] ?? 0, fit.kind, vs).length,
    );
  }

  it('fits a triangle edge by edge', () => {
    checkEdges(TRIANGLE, 2);
    checkEdges(TRIANGLE, 6);
  });

  it('fits a rectangle edge by edge', () => {
    checkEdges(RECTANGLE, 0.5);
    checkEdges(RECTANGLE, 3);
  });

  it('fits a polygon edge by edge', () => {
    checkEdges(POLYGON, 2);
    checkEdges(POLYGON, 8);
  });

  it('holds whole periods round an ellipse', () => {
    for (const [w, dotted] of [
      [2, false],
      [5, false],
      [2, true],
      [7, true],
    ] as const) {
      const s = shapeStroke(
        ELLIPSE,
        TOOL.ballpoint,
        withLineStyle(style({ width: w }), dotted ? 'dotted' : 'dashed'),
      );
      const sp = dashSpine(s);
      const length = sp.s[sp.n - 1] ?? 0;
      const l = dashLengths(w);
      const unit = dotted ? l.pitch : l.period;
      const marks = shapeMarks(l, dotted, length, SHAPE_KIND.ellipse, shapeVertices(ELLIPSE));
      const k = Math.round(length / unit);
      expect(marks.length).toBe(k);
      marks.forEach((mk, j) => {
        expect(mk.a).toBeCloseTo((j * length) / k, 9);
        expect(mk.b - mk.a).toBeCloseTo(dotted ? 0 : (l.dash * length) / (k * unit), 9);
      });
      // The last dash ends before the first one starts again.
      const last = marks[marks.length - 1];
      expect(last?.b ?? 0).toBeLessThan(length);
      expect(dashOutline(s).contours.length).toBe(k);
    }
  });

  it('puts full dashes at the open ends of a line and keeps whole periods between', () => {
    const s = shapeStroke(LINE_FIT, TOOL.fineliner, { width: 2, dashed: true });
    const sp = dashSpine(s);
    const length = sp.s[sp.n - 1] ?? 0;
    const l = dashLengths(2);
    const marks = shapeMarks(l, false, length, SHAPE_KIND.line, shapeVertices(LINE_FIT));
    const first = marks[0];
    const last = marks[marks.length - 1];
    expect(first?.a).toBe(0);
    expect(last?.b).toBeCloseTo(length, 9);
    expect((first?.b ?? 0) - (first?.a ?? 0)).toBeCloseTo((last?.b ?? 0) - (last?.a ?? 0), 9);
    const dots = shapeMarks(l, true, length, SHAPE_KIND.line, shapeVertices(LINE_FIT));
    expect(dots[0]?.a).toBe(0);
    expect(dots[dots.length - 1]?.a).toBe(length);
  });
});

describe('solid spans', () => {
  it('draw whole: dashes they meet join them and dots inside them go', () => {
    const dashed = line(TOOL.fineliner, style({ width: 2, dashed: true }));
    const plain = dashOutline(dashed);
    const withHead = dashOutline(dashed, { solid: [[80, 100]] });
    const cs = contoursOf(withHead);
    expect(cs.length).toBeLessThan(plain.contours.length);
    const [lo, hi] = xRange(cs[cs.length - 1] ?? new Float64Array());
    expect(lo).toBeLessThanOrEqual(80);
    expect(hi).toBeGreaterThan(100);
    // Every earlier contour is untouched.
    const before = contoursOf(plain);
    for (let i = 0; i < cs.length - 1; i++) expect(cs[i]).toEqual(before[i]);

    const dotted = line(TOOL.ballpoint, style({ width: 2, dotted: true }));
    const dots = contoursOf(dashOutline(dotted, { solid: [[0, 20]] }));
    const [dlo, dhi] = xRange(dots[0] ?? new Float64Array());
    expect(dlo).toBeLessThan(0);
    expect(dhi).toBeGreaterThan(20);
    // 26 dots, of which the 6 at 0..20 merge into one solid span.
    expect(dots.length).toBe(26 - 6 + 1);
  });

  it('ignores empty, reversed and non-finite spans', () => {
    const s = line(TOOL.ballpoint, style({ width: 2, dashed: true }));
    const plain = dashOutline(s);
    expect(dashOutline(s, { solid: [] })).toEqual(plain);
    expect(dashOutline(s, { solid: [[50, 40]] })).toEqual(plain);
    expect(dashOutline(s, { solid: [[Number.NaN, 40]] })).toEqual(plain);
  });

  it('keeps the wrap dash of a closed shape', () => {
    const s = shapeStroke(RECTANGLE, TOOL.ballpoint, { width: 2, dashed: true });
    const plain = dashOutline(s);
    const solid = dashOutline(s, { solid: [[10, 40]] });
    expect(solid.contours.length).toBeLessThan(plain.contours.length);
    expect(contoursOf(solid)[0]).toEqual(contoursOf(plain)[0]);
  });
});

/** The nonzero winding number of outline `o` at (px, py): 0 is outside the ink. */
function winding(o: Outline, px: number, py: number): number {
  let total = 0;
  for (let c = 0; c < o.contours.length; c++) {
    const start = o.contours[c] ?? 0;
    const end = c + 1 < o.contours.length ? (o.contours[c + 1] ?? 0) : o.points.length / 2;
    for (let i = start; i < end; i++) {
      const j = i + 1 < end ? i + 1 : start;
      const x0 = o.points[2 * i] ?? 0;
      const y0 = o.points[2 * i + 1] ?? 0;
      const x1 = o.points[2 * j] ?? 0;
      const y1 = o.points[2 * j + 1] ?? 0;
      const side = (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0);
      if (y0 <= py) {
        if (y1 > py && side > 0) total++;
      } else if (y1 <= py && side < 0) total--;
    }
  }
  return total;
}

const BOTH: ArrowHeads = { start: true, end: true };
const ARROW_SHAFTS: readonly (readonly [string, ShapeFit])[] = [
  ['horizontal', { kind: SHAPE_KIND.line, params: [160, 480, 420, 480] }],
  ['diagonal', { kind: SHAPE_KIND.line, params: [100, 100, 300, 260] }],
  ['vertical', { kind: SHAPE_KIND.line, params: [200, 100, 200, 400] }],
  ['bent', { kind: SHAPE_KIND.polyline, params: [100, 400, 250, 300, 420, 360] }],
];

/** A snapped arrow along `shaft` with `heads`, drawn `ls` with `tool` at `width` (as the editor commits one). */
function arrowStroke(
  shaft: ShapeFit,
  heads: ArrowHeads,
  ls: LineStyle,
  tool: ToolCode = TOOL.ballpoint,
  width = 2.5,
): StrokeData {
  return shapeStroke(
    withArrowheads(shaft, heads, width),
    tool,
    withLineStyle(style({ width }), ls),
  );
}

/** The fit of a snapped stroke (fails the test without one). */
function fitOf(s: StrokeData): ShapeFit {
  const fit = s.shape;
  if (fit === undefined) throw new Error('no fit');
  return fit;
}

describe('a dashed or dotted arrow draws its heads whole (C6b T14m)', () => {
  beforeAll(async () => {
    expect(await loadArrowKit()).not.toBeNull();
    expect(arrowKit()).not.toBeNull();
  });

  it('fills each head to its barb ends, round them and past its tip', () => {
    for (const [name, shaft] of ARROW_SHAFTS) {
      for (const ls of ['dashed', 'dotted'] as const) {
        const s = arrowStroke(shaft, BOTH, ls);
        const o = styledOutline(s);
        const vs = shapeVertices(fitOf(s));
        const r = dashSpine(s).r[0] ?? 0;
        expect(r, name).toBeGreaterThan(0.5);
        const m = vs.length;
        // The start head is vertices 0..4 (tip, barb end, tip, barb end, tip); the end head the last five.
        for (const [barb, tip] of [
          [1, 0],
          [3, 0],
          [m - 4, m - 1],
          [m - 2, m - 1],
        ] as const) {
          const b = vs[barb];
          const t = vs[tip];
          expect(b && t, `${name} ${ls}`).toBeTruthy();
          if (b === undefined || t === undefined) continue;
          const len = Math.hypot(b.x - t.x, b.y - t.y);
          const dx = (b.x - t.x) / len;
          const dy = (b.y - t.y) / len;
          const at = `${name} ${ls} barb ${String(barb)}`;
          // Past the barb end lies its round cap (an exact fold: C6b's arc fix keeps it whole).
          expect(winding(o, b.x + 0.5 * r * dx, b.y + 0.5 * r * dy), `${at} beyond`).not.toBe(0);
          expect(winding(o, b.x - 0.5 * r * dx, b.y - 0.5 * r * dy), `${at} end`).not.toBe(0);
          expect(winding(o, (b.x + t.x) / 2, (b.y + t.y) / 2), `${at} middle`).not.toBe(0);
          expect(winding(o, t.x - 0.5 * r * dx, t.y - 0.5 * r * dy), `${at} tip`).not.toBe(0);
        }
      }
    }
  });

  it('draws one contour per head and keeps every other dash and dot of dashOutline', () => {
    const key = (c: Float64Array): string => Array.from(c).join(',');
    for (const [heads, count] of [
      [{ start: true, end: false }, 1],
      [{ start: false, end: true }, 1],
      [BOTH, 2],
    ] as const) {
      for (const ls of ['dashed', 'dotted'] as const) {
        const s = arrowStroke(ARROW_SHAFTS[0]?.[1] ?? LINE_FIT, heads, ls);
        const plain = contoursOf(dashOutline(s));
        const styled = contoursOf(styledOutline(s));
        const plainKeys = new Set(plain.map(key));
        const fresh = styled.filter((c) => !plainKeys.has(key(c)));
        const at = `${JSON.stringify(heads)} ${ls}`;
        expect(fresh, at).toHaveLength(count);
        expect(styled.length, at).toBeLessThan(plain.length);
        // The kept contours are dashOutline's, bit for bit and in order.
        const kept = styled.filter((c) => plainKeys.has(key(c))).map(key);
        const order = plain.map(key).filter((k) => kept.includes(k));
        expect(kept, at).toEqual(order);
        // Each new contour is a whole head: it reaches both barb ends.
        const vs = shapeVertices(fitOf(s));
        const m = vs.length;
        const barbs = [
          ...(heads.start ? [[vs[1], vs[3]]] : []),
          ...(heads.end ? [[vs[m - 4], vs[m - 2]]] : []),
        ];
        barbs.forEach((pair, i) => {
          const c = fresh[i] ?? new Float64Array();
          const [lo, hi] = xRange(c);
          for (const v of pair) {
            expect(v?.x ?? Number.NaN, at).toBeGreaterThan(lo);
            expect(v?.x ?? Number.NaN, at).toBeLessThan(hi);
          }
        });
      }
    }
  });

  it('ends each head exactly on its corners: the dots there go and no dot is left on a head', () => {
    for (const [name, shaft] of ARROW_SHAFTS) {
      for (const width of [1, 2.5, 6]) {
        const s = arrowStroke(shaft, BOTH, 'dotted', TOOL.fineliner, width);
        const fit = fitOf(s);
        const vs = shapeVertices(fit);
        const sp = dashSpine(s);
        const length = sp.s[sp.n - 1] ?? 0;
        const dots = shapeMarks(dashLengths(width), true, length, SHAPE_KIND.polyline, vs);
        const cs = corners(vs, length);
        const m = vs.length - 1;
        // The head spans on the spine: corners 0..4 and m-4..m (the fit's are arrowHeadRanges').
        expect(arrowHeadRanges(fit)).toHaveLength(2);
        const spans = [
          [cs[0] ?? 0, cs[4] ?? 0],
          [cs[m - 4] ?? 0, cs[m] ?? 0],
        ] as const;
        const eps = 1e-6;
        const gone = dots.filter((d) => spans.some(([a, b]) => d.a >= a - eps && d.a <= b + eps));
        // Dots sit on every corner, so a head that stopped short of a corner would leave its dot.
        expect(gone.length, name).toBeGreaterThanOrEqual(10);
        expect(styledOutline(s).contours.length, `${name} ${String(width)}`).toBe(
          dots.length - gone.length + 2,
        );
      }
    }
  });

  it('a line, a polyline without heads, a solid arrow and a fountain arrow draw as before', () => {
    const line = shapeStroke(
      LINE_FIT,
      TOOL.fineliner,
      withLineStyle(style({ width: 2 }), 'dashed'),
    );
    expect(styledOutline(line)).toEqual(dashOutline(line));
    const bare = ARROW_SHAFTS[3]?.[1] ?? LINE_FIT;
    for (const ls of ['dashed', 'dotted'] as const) {
      const noHeads = arrowStroke(bare, { start: false, end: false }, ls);
      expect(fitOf(noHeads).kind).toBe(SHAPE_KIND.polyline);
      expect(arrowHeadRanges(fitOf(noHeads))).toEqual([]);
      expect(styledOutline(noHeads)).toEqual(dashOutline(noHeads));
    }
    const solid = arrowStroke(bare, BOTH, 'solid');
    expect(styledOutline(solid)).toEqual(outlineStroke(solid));
    const fountain = arrowStroke(bare, BOTH, 'dashed', TOOL.fountain);
    expect(styledOutline(fountain)).toEqual(outlineStroke(fountain));
  });

  it('keeps the line style bits and the fit in the saved bytes; only the drawing changes', () => {
    for (const ls of ['dashed', 'dotted'] as const) {
      const s = arrowStroke(ARROW_SHAFTS[1]?.[1] ?? LINE_FIT, BOTH, ls);
      const bytes = encodeStroke(s);
      const back = decodeStroke(bytes);
      expect(back.ok).toBe(true);
      if (!back.ok) continue;
      expect(lineStyleOf(back.stroke)).toBe(ls);
      expect(back.stroke.shape).toEqual(s.shape);
      expect(back.stroke.shape?.kind).toBe(SHAPE_KIND.polyline);
      expect(encodeStroke(back.stroke)).toEqual(bytes);
      expect(styledOutline(back.stroke)).toEqual(styledOutline(s));
      // The same arrow drawn solid saves the same number of bytes: the style is bits, not a new format.
      expect(
        encodeStroke(arrowStroke(ARROW_SHAFTS[1]?.[1] ?? LINE_FIT, BOTH, 'solid')).length,
      ).toBe(bytes.length);
    }
  });
});

describe('solid strokes and other tools keep the solid outline', () => {
  it('tools 2, 4, 5 and 6 get outlineStroke even with both bits', () => {
    for (const tool of NOT_DASHABLE) {
      const s = line(tool, style({ width: 4, dashed: true, dotted: true }), 60);
      expect(dashOutline(s)).toEqual(outlineStroke(s));
      expect(styledOutline(s)).toEqual(outlineStroke(s));
    }
  });

  it('a solid ballpoint or fineliner stroke gets outlineStroke', () => {
    for (const tool of DASHABLE) {
      const s = line(tool, style({ width: 3 }), 60);
      expect(dashOutline(s)).toEqual(outlineStroke(s));
    }
  });

  it(
    'styledOutline deep-equals outlineStroke for every solid stroke and every tool C6 does not dash',
    () => {
      const solidOrUndashed = strokeArb.map((s) =>
        isDashable(s.tool) ? { ...s, style: withLineStyle(s.style, 'solid') } : s,
      );
      fc.assert(
        fc.property(solidOrUndashed, (s) => {
          expect(lineStyleOf(s)).toBe('solid');
          expect(attempt(() => styledOutline(s))).toEqual(attempt(() => outlineStroke(s)));
        }),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it('throws like outlineStroke on an unsupported algorithm version', () => {
    const s = { ...line(TOOL.ballpoint, style({ dashed: true })), algorithmVersion: 9 };
    expect(() => dashOutline(s)).toThrow('unsupported algorithmVersion');
  });
});

/** A dashable stroke drawn dashed or dotted: tool 1 or 3, a pressure ramp, random geometry. */
const styledStrokeArb = fc
  .record({
    tool: fc.constantFrom(...DASHABLE),
    lineStyle: fc.constantFrom<LineStyle>('dashed', 'dotted'),
    style: styleArb,
    readings: readingsArb({ minLength: 1, maxLength: 70 }),
  })
  .map(({ tool, lineStyle, style: st, readings }) => {
    const b = createOutlineBuilder({
      tool,
      style: withLineStyle({ ...st, width: Math.min(st.width, 16) }, lineStyle),
      pointerType: 'pen',
      twistSeen: false,
    });
    b.push(readings);
    return b.finish({ createdAt: HLC }).stroke;
  });

/** The marks `dashOutline` cut for a freehand stroke. */
function marksOf(s: StrokeData): DashMark[] {
  const sp = dashSpine(s);
  return freehandMarks(
    dashLengths(s.style.width),
    lineStyleOf(s) === 'dotted',
    sp.s[sp.n - 1] ?? 0,
  );
}

describe('properties', () => {
  it(
    'contours lie inside the solid outline bounds plus 0.5 pt',
    () => {
      fc.assert(
        fc.property(styledStrokeArb, (s) => {
          const dash = outlineBounds(dashOutline(s));
          const solid = outlineBounds(outlineStroke(s));
          if (dash === null) return;
          expect(solid).not.toBeNull();
          if (solid === null) return;
          expect(dash.x).toBeGreaterThanOrEqual(solid.x - 0.5);
          expect(dash.y).toBeGreaterThanOrEqual(solid.y - 0.5);
          expect(dash.x + dash.w).toBeLessThanOrEqual(solid.x + solid.w + 0.5);
          expect(dash.y + dash.h).toBeLessThanOrEqual(solid.y + solid.h + 0.5);
        }),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    'marks are ordered and disjoint, one contour each',
    () => {
      fc.assert(
        fc.property(styledStrokeArb, (s) => {
          const marks = marksOf(s);
          for (let i = 0; i < marks.length; i++) {
            const mk = marks[i];
            if (mk === undefined) continue;
            expect(mk.a).toBeLessThanOrEqual(mk.b);
            const nx = marks[i + 1];
            if (nx !== undefined) expect(mk.b).toBeLessThan(nx.a);
          }
          expect(dashOutline(s).contours.length).toBe(dashSpine(s).n === 0 ? 0 : marks.length);
        }),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    'straight dashes and dots never touch',
    () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...DASHABLE),
          fc.constantFrom<LineStyle>('dashed', 'dotted'),
          fc.double({ min: 0.25, max: 12, noNaN: true }).map((w) => Math.fround(w)),
          fc.integer({ min: 20, max: 300 }),
          (tool, ls, w, length) => {
            const s = line(
              tool,
              withLineStyle(style({ width: w }), ls),
              length,
              (u) => 0.2 + 0.6 * u,
            );
            const ranges = contoursOf(dashOutline(s)).map(xRange);
            for (let i = 1; i < ranges.length; i++) {
              expect((ranges[i]?.[0] ?? 0) - (ranges[i - 1]?.[1] ?? 0)).toBeGreaterThan(0);
            }
          },
        ),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    'dashes cover the duty cycle within 5 % on strokes of 10 periods or more',
    () => {
      fc.assert(
        fc.property(
          fc.double({ min: 0.25, max: 12, noNaN: true }).map((w) => Math.fround(w)),
          fc.double({ min: 10, max: 60, noNaN: true }),
          (w, periods) => {
            const l = dashLengths(w);
            const length = l.period * periods;
            const marks = freehandMarks(l, false, length);
            const covered = marks.reduce((sum, mk) => sum + (mk.b - mk.a), 0);
            const duty = l.dash / l.period;
            expect(Math.abs(covered / length - duty) / duty).toBeLessThan(0.05);
          },
        ),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    '[E1] streaming equals batch: every live frame settles marks once and finish equals dashOutline bit for bit',
    () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...DASHABLE),
          fc.constantFrom<LineStyle>('dashed', 'dotted'),
          fc.double({ min: 0.25, max: 10, noNaN: true }).map((w) => Math.fround(w)),
          readingsArb({ minLength: 2, maxLength: 80 }),
          fc.array(fc.integer({ min: 1, max: 6 }), { minLength: 1, maxLength: 30 }),
          (tool, ls, w, readings, chunks) => {
            const options = {
              tool,
              style: withLineStyle(style({ width: w }), ls),
              pointerType: 'pen' as const,
              twistSeen: false,
            };
            const live = createOutlineBuilder(options);
            let at = 0;
            let c = 0;
            while (at < readings.length) {
              const size = chunks[c++ % chunks.length] ?? 1;
              live.push(readings.slice(at, at + size));
              at += size;
              const predicted: PointerReading[] = readings
                .slice(at, at + 2)
                .map((r) => ({ ...r, x: r.x + 3, y: r.y - 2 }));
              live.peek(predicted);
              live.dirtyBounds();
            }
            const done = live.finish({ createdAt: HLC });
            const batch = dashOutline(done.stroke);
            expect(bitDiff(done.outline.points, batch.points)).toBeNull();
            expect(Array.from(done.outline.contours)).toEqual(Array.from(batch.contours));
            const back = decodeStroke(encodeStroke(done.stroke));
            expect(back.ok).toBe(true);
            if (!back.ok) return;
            expect(bitDiff(styledOutline(back.stroke).points, batch.points)).toBeNull();
          },
        ),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    'bakeTransform keeps filled and dotted',
    () => {
      fc.assert(
        fc.property(
          fc.constantFrom<ToolCode>(1, 2, 3, 4, 5, 6),
          styleArb,
          rigidMotionArb,
          fc.double({ min: 0.25, max: 4, noNaN: true }),
          (tool, st, m, k) => {
            const s = makeStroke({ tool, style: st, x: [10, 40, 90], y: [20, 60, 30] });
            const scaled: typeof m = [m[0] * k, m[1] * k, m[2] * k, m[3] * k, m[4], m[5]];
            const baked = bakeTransform(s, scaled);
            expect(baked.style.filled).toBe(st.filled);
            expect(baked.style.dotted).toBe(st.dotted);
            expect(baked.style.dashed).toBe(st.dashed);
            expect(lineStyleOf(baked)).toBe(lineStyleOf(s));
          },
        ),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    '[D3] encode and decode keep both bits, and the decoded stroke draws the same dashes',
    () => {
      fc.assert(
        fc.property(strokeArb, (s) => {
          const bytes = encodeStroke(s);
          const back = decodeStroke(bytes);
          expect(back.ok).toBe(true);
          if (!back.ok) return;
          expect(back.stroke.style.filled).toBe(s.style.filled);
          expect(back.stroke.style.dotted).toBe(s.style.dotted);
          expect(lineStyleOf(back.stroke)).toBe(lineStyleOf(s));
          expect(encodeStroke(back.stroke)).toEqual(bytes);
          const again = decodeStroke(encodeStroke(back.stroke));
          if (!again.ok) throw new Error('second decode failed');
          expect(styledOutline(again.stroke)).toEqual(styledOutline(back.stroke));
        }),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );
});
