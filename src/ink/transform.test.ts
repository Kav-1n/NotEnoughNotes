/**
 * `bakeTransform`, `isSimilarity` and the equivariance invariant (B1a §4; ADR-0002 §8).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyMatrix, type Matrix } from '@/lib/pure/geometry';
import {
  INK_SEED,
  boundaryHausdorff,
  equivarianceBound,
  makeStroke,
  mapPairs,
  rigidMotionArb,
} from '@/test/ink/fixtures';
import { decodeStroke, encodeStroke } from './codec';
import { outlineStroke, strokeSpine } from './outline';
import { penProfile } from './pens';
import { MAX_ABS_POSITION } from './quant';
import { filterBatch } from './stabilizer';
import { SIMILARITY_TOLERANCE, bakeTransform, isSimilarity } from './transform';
import { SHAPE_KIND, type StrokeData, type ToolCode } from './types';

const TWO_PI = 2 * Math.PI;
const wrap = (a: number): number => ((a % TWO_PI) + TWO_PI) % TWO_PI;
const angleDiff = (a: number, b: number): number => {
  const d = wrap(a - b);
  return Math.min(d, TWO_PI - d);
};

const ROT90: Matrix = [0, 1, -1, 0, 0, 0];
const MIRROR_X: Matrix = [-1, 0, 0, 1, 0, 0];

/** A random-walk stroke of any P0 pen with random planes (the codec grid is not applied). */
const walkStrokeArb: fc.Arbitrary<StrokeData> = fc
  .record({
    tool: fc.constantFrom<ToolCode>(1, 2, 3, 4),
    width: fc.double({ min: 0.5, max: 20, noNaN: true }),
    stabiliser: fc.integer({ min: 0, max: 100 }),
    nib: fc.oneof(
      fc.constant('auto' as const),
      fc.integer({ min: 0, max: 17999 }).map((v) => v / 100),
    ),
    mode: fc.constantFrom<StrokeData['pressureMode']>('measured', 'simulated', 'none'),
    angles: fc.boolean(),
    twist: fc.boolean(),
    steps: fc.array(
      fc.record({
        heading: fc.double({ min: 0, max: TWO_PI, noNaN: true }),
        length: fc.double({ min: 0, max: 10, noNaN: true }),
        p: fc.double({ min: 0, max: 1, noNaN: true }),
        alt: fc.double({ min: 0.2, max: 1.5, noNaN: true }),
        az: fc.double({ min: 0, max: TWO_PI, noNaN: true }),
        tw: fc.double({ min: 0, max: TWO_PI, noNaN: true }),
      }),
      { minLength: 1, maxLength: 40 },
    ),
  })
  .map((r): StrokeData => {
    let x = 100;
    let y = 100;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const s of r.steps) {
      x += s.length * Math.cos(s.heading);
      y += s.length * Math.sin(s.heading);
      xs.push(x);
      ys.push(y);
    }
    return makeStroke({
      tool: r.tool,
      style: { width: r.width, stabiliser: r.stabiliser, nibAngle: r.nib },
      x: xs,
      y: ys,
      pressureMode: r.mode,
      ...(r.mode === 'measured' ? { pressure: r.steps.map((s) => s.p) } : {}),
      ...(r.angles
        ? { altitude: r.steps.map((s) => s.alt), azimuth: r.steps.map((s) => s.az) }
        : {}),
      ...(r.twist ? { twist: r.steps.map((s) => s.tw) } : {}),
    });
  });

describe('equivariance (B1a §4)', () => {
  it('[ADR-0002] outlineStroke(bakeTransform(s, m)) = m · outlineStroke(s) within the documented bound', () => {
    fc.assert(
      fc.property(walkStrokeArb, rigidMotionArb, (s, m) => {
        const baked = outlineStroke(bakeTransform(s, m)).points;
        const moved = mapPairs(m, outlineStroke(s).points);
        expect(baked.length > 0).toBe(moved.length > 0);
        expect(boundaryHausdorff(baked, moved)).toBeLessThanOrEqual(equivarianceBound(s));
      }),
      { seed: INK_SEED, numRuns: 150 },
    );
  });

  it('[Issue 4] the bound covers decimation: width 0.25 with sub-point steps (seed 0x20261207)', () => {
    // The reviewer's case (0.071 pt against the old 0.049 bound) came from the pre-fix short-stroke
    // paths (dot fallback, flat caps); after the fixes no search finds a case above the old bound,
    // but the width x smoothing term stays as the proven upper bound. Property over sub-point steps:
    const step = fc.double({ min: -1, max: 1, noNaN: true });
    const thin = fc
      .record({
        tool: fc.constantFrom<ToolCode>(1, 2, 3, 4),
        stabiliser: fc.integer({ min: 0, max: 100 }),
        pts: fc.array(
          fc.record({ dx: step, dy: step, p: fc.double({ min: 0, max: 1, noNaN: true }) }),
          {
            minLength: 2,
            maxLength: 30,
          },
        ),
      })
      .map((r) => {
        let x = 100;
        let y = 100;
        const xs: number[] = [];
        const ys: number[] = [];
        for (const p of r.pts) {
          xs.push((x += p.dx));
          ys.push((y += p.dy));
        }
        return makeStroke({
          tool: r.tool,
          style: { width: 0.25, stabiliser: r.stabiliser },
          x: xs,
          y: ys,
          pressure: r.pts.map((p) => p.p),
        });
      });
    fc.assert(
      fc.property(thin, rigidMotionArb, (s, m) => {
        const baked = outlineStroke(bakeTransform(s, m)).points;
        const moved = mapPairs(m, outlineStroke(s).points);
        expect(boundaryHausdorff(baked, moved)).toBeLessThanOrEqual(equivarianceBound(s));
      }),
      { seed: 0x20261207, numRuns: 1000 },
    );
  });

  it('[Issue 4] a 2-point stroke crossing the old endNoise length no longer jumps to a dot', () => {
    const s = makeStroke({ tool: 1, style: { width: 16 }, x: [0, -191.5000001 / 64], y: [0, 0] });
    const c = Math.cos(1e-3);
    const sn = Math.sin(1e-3);
    const m: Matrix = [c, sn, -sn, c, 0, 0];
    const baked = outlineStroke(bakeTransform(s, m)).points;
    const moved = mapPairs(m, outlineStroke(s).points);
    // Both stay full strokes: a dot is a 13-gon (12 for the chisel), so two of them would
    // have at most 26 vertices. Before the fix one side collapsed to a dot (re-check R2).
    expect(baked.length / 2).toBeGreaterThan(26);
    expect(moved.length / 2).toBeGreaterThan(26);
    expect(boundaryHausdorff(baked, moved)).toBeLessThanOrEqual(equivarianceBound(s));
  });

  it('[R2] a gentle bend needs the decimation term: 3.79 pt against 0.38 pt without it', () => {
    // The reviewer's case (re-check R2): the 24.75/3 vertex is skipped on one side and kept on
    // the other, so the outlines differ by about 3.79 pt. Without width x smoothing the bound
    // is about 0.38 pt; with it, about 8.38 pt.
    const s = makeStroke({
      tool: 3,
      style: { width: 16, stabiliser: 0 },
      x: [0, 20, 24.75, 45, 65],
      y: [0, 0, 3, 0, 0],
    });
    const c = Math.cos(0.19);
    const sn = Math.sin(0.19);
    const m: Matrix = [c, sn, -sn, c, 0.1, -0.1];
    const baked = outlineStroke(bakeTransform(s, m)).points;
    const moved = mapPairs(m, outlineStroke(s).points);
    const d = boundaryHausdorff(baked, moved);
    const width = Math.fround(s.style.width);
    const withoutDecimation = equivarianceBound(s) - width * penProfile(s.tool, width).smoothing;
    expect(d).toBeGreaterThan(withoutDecimation);
    expect(d).toBeCloseTo(3.7904, 3);
    expect(d).toBeLessThanOrEqual(equivarianceBound(s));
  });

  it('[ADR-0002] the filtered spine moves with the stroke: positions within √2/32 pt, pressure exact', () => {
    fc.assert(
      fc.property(walkStrokeArb, rigidMotionArb, (s, m) => {
        const a = strokeSpine(bakeTransform(s, m));
        const b = strokeSpine(s);
        for (let i = 0; i < a.x.length; i++) {
          const p = applyMatrix(m, { x: b.x[i] ?? 0, y: b.y[i] ?? 0 });
          expect(Math.hypot((a.x[i] ?? 0) - p.x, (a.y[i] ?? 0) - p.y)).toBeLessThanOrEqual(
            Math.SQRT2 / 32,
          );
        }
        if (s.pressureMode !== 'simulated') {
          expect(Array.from(a.pressure)).toEqual(Array.from(b.pressure));
        }
        expect(Array.from(a.t)).toEqual(Array.from(b.t));
      }),
      { seed: INK_SEED, numRuns: 150 },
    );
  });

  it('[ADR-0002] the stabiliser commutes with rotations and reflections', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            x: fc.double({ min: -500, max: 500, noNaN: true }),
            y: fc.double({ min: -500, max: 500, noNaN: true }),
            dt: fc.double({ min: 0, max: 20, noNaN: true }),
          }),
          { minLength: 1, maxLength: 60 },
        ),
        fc.integer({ min: 0, max: 100 }),
        rigidMotionArb,
        (pts, strength, m) => {
          const xs = pts.map((p) => p.x);
          const ys = pts.map((p) => p.y);
          let t = 0;
          const ts = pts.map((p) => (t += p.dt));
          const moved = pts.map((p) => applyMatrix(m, p));
          const a = filterBatch(
            moved.map((p) => p.x),
            moved.map((p) => p.y),
            ts,
            strength,
          );
          const b = filterBatch(xs, ys, ts, strength);
          for (let i = 0; i < pts.length; i++) {
            const p = applyMatrix(m, { x: b.x[i] ?? 0, y: b.y[i] ?? 0 });
            expect(Math.hypot((a.x[i] ?? 0) - p.x, (a.y[i] ?? 0) - p.y)).toBeLessThan(1e-9);
          }
        },
      ),
      { seed: INK_SEED, numRuns: 200 },
    );
  });
});

describe('isSimilarity', () => {
  it('accepts rotations, reflections and uniform scales, and rejects shears and stretches', () => {
    const c = Math.cos(0.7);
    const s = Math.sin(0.7);
    expect(isSimilarity([3 * c, 3 * s, -3 * s, 3 * c, 5, 6])).toBe(true);
    expect(isSimilarity([c, s, s, -c, 0, 0])).toBe(true);
    expect(isSimilarity(MIRROR_X)).toBe(true);
    expect(isSimilarity([1, 0, 0.5, 1, 0, 0])).toBe(false);
    expect(isSimilarity([2, 0, 0, 3, 0, 0])).toBe(false);
    // The tolerance is relative.
    expect(isSimilarity([1e6, 0, 0, 1e6 * (1 + SIMILARITY_TOLERANCE / 4), 0, 0])).toBe(true);
    expect(isSimilarity([1, 0, 0, 1 + 1e-6, 0, 0])).toBe(false);
  });
});

describe('bakeTransform', () => {
  const full = (over: Partial<Parameters<typeof makeStroke>[0]> = {}): StrokeData =>
    makeStroke({
      tool: 1,
      style: { width: 2 },
      x: [0, 10, 20],
      y: [0, 5, 0],
      pressure: [0.2, 0.5, 0.9],
      altitude: [0.5, 0.6, 0.7],
      azimuth: [0.1, 3, 6.2],
      twist: [0.3, 1, 5],
      audio: { recordingId: 'AbCdEfGhIjKlMnOp', offsetMs: 99 },
      ...over,
    });

  it('maps samples exactly, scales the width by √|det| and keeps everything else', () => {
    const s = full();
    const m: Matrix = [2, 0, 0, 2, 7, -3];
    const out = bakeTransform(s, m);
    expect(Array.from(out.samples.x)).toEqual([7, 27, 47]);
    expect(Array.from(out.samples.y)).toEqual([-3, 7, -3]);
    expect(out.style.width).toBe(4);
    expect(out.samples.t).toEqual(s.samples.t);
    expect(out.samples.t).not.toBe(s.samples.t);
    expect(out.samples.pressure).toEqual(s.samples.pressure);
    expect(out.samples.altitude).toEqual(s.samples.altitude);
    expect(out.samples.twist).toEqual(s.samples.twist);
    expect(out.createdAt).toBe(s.createdAt);
    expect(out.audio).toEqual(s.audio);
    expect(out.pressureMode).toBe('measured');
    expect(bakeTransform(s, m, { scaleWidth: false }).style.width).toBe(2);
    // The input is not mutated.
    expect(Array.from(s.samples.x)).toEqual([0, 10, 20]);
    const bare = bakeTransform(makeStroke({ x: [1], y: [2] }), m);
    expect(bare.samples.pressure).toBeUndefined();
    expect(bare.samples.azimuth).toBeUndefined();
    expect(bare.audio).toBeUndefined();
    expect(bare.shape).toBeUndefined();
  });

  it('throws on singular or non-finite matrices', () => {
    const s = full();
    expect(() => bakeTransform(s, [1, 2, 2, 4, 0, 0])).toThrow(/invertible/);
    expect(() => bakeTransform(s, [1, 0, 0, 1, Number.NaN, 0])).toThrow(/finite/);
    expect(() => bakeTransform(s, [Infinity, 0, 0, 1, 0, 0])).toThrow(/finite/);
  });

  it('rotates azimuths with the page and reflects them in a mirror', () => {
    const s = full();
    const rot = bakeTransform(s, ROT90).samples.azimuth ?? new Float64Array(0);
    const mir = bakeTransform(s, MIRROR_X).samples.azimuth ?? new Float64Array(0);
    [0.1, 3, 6.2].forEach((a, i) => {
      expect(angleDiff(rot[i] ?? 0, a + Math.PI / 2)).toBeLessThan(1e-12);
      expect(angleDiff(mir[i] ?? 0, Math.PI - a)).toBeLessThan(1e-12);
      expect(rot[i] ?? -1).toBeGreaterThanOrEqual(0);
      expect(rot[i] ?? 9).toBeLessThan(TWO_PI);
    });
  });

  it('maps an explicit nib in calligraphy degrees and flips the roll sense in a mirror', () => {
    const s = full({ tool: 2, style: { width: 4, nibAngle: 30 } });
    // y-down page: ROT90 turns the page clockwise on screen, so the nib loses 90°.
    expect(bakeTransform(s, ROT90).style.nibAngle).toBe(120);
    expect(bakeTransform(s, MIRROR_X).style.nibAngle).toBe(150);
    expect(bakeTransform(s, ROT90).samples.twist).toEqual(s.samples.twist);
    const mirrored = bakeTransform(s, MIRROR_X).samples.twist ?? new Float64Array(0);
    [0.3, 1, 5].forEach((t, i) => {
      expect(angleDiff(mirrored[i] ?? 0, -t)).toBeLessThan(1e-12);
    });
  });

  it('makes a default nib explicit', () => {
    const plain = { x: [0, 10], y: [0, 0], pressure: [0.5, 0.5] };
    const fountain = makeStroke({ tool: 2, ...plain });
    const high = makeStroke({ tool: 4, ...plain });
    expect(bakeTransform(fountain, ROT90).style.nibAngle).toBe(135);
    expect(bakeTransform(high, ROT90).style.nibAngle).toBe(0);
    expect(bakeTransform(high, MIRROR_X).style.nibAngle).toBe(90);
    // Ballpoints have no nib; 'auto' stays.
    expect(bakeTransform(makeStroke(plain), ROT90).style.nibAngle).toBe('auto');
  });

  it('keeps an automatic fountain nib on the azimuth: twist unchanged, negated in a mirror', () => {
    const s = full({ tool: 2 });
    const rot = bakeTransform(s, ROT90);
    expect(rot.style.nibAngle).toBe('auto');
    expect(rot.samples.twist).toEqual(s.samples.twist);
    const mir = bakeTransform(s, MIRROR_X);
    const tw = mir.samples.twist ?? new Float64Array(0);
    [0.3, 1, 5].forEach((t, i) => {
      expect(angleDiff(tw[i] ?? 0, -t)).toBeLessThan(1e-12);
    });
  });

  it('turns a twist-only nib through the twist plane', () => {
    const s = makeStroke({ tool: 4, x: [0, 10], y: [0, 0], twist: [0.3, 1] });
    const rot = bakeTransform(s, ROT90);
    expect(rot.style.nibAngle).toBe('auto');
    const tr = rot.samples.twist ?? new Float64Array(0);
    const tm = bakeTransform(s, MIRROR_X).samples.twist ?? new Float64Array(0);
    [0.3, 1].forEach((t, i) => {
      expect(angleDiff(tr[i] ?? 0, t + Math.PI / 2)).toBeLessThan(1e-12);
      expect(angleDiff(tm[i] ?? 0, -t)).toBeLessThan(1e-12);
    });
    // A ballpoint's roll only flips in a mirror.
    const ball = makeStroke({ x: [0, 10], y: [0, 0], twist: [0.3, 1] });
    expect(bakeTransform(ball, ROT90).samples.twist).toEqual(ball.samples.twist);
    expect(angleDiff(bakeTransform(ball, MIRROR_X).samples.twist?.[0] ?? 0, -0.3)).toBeLessThan(
      1e-12,
    );
  });

  it('keeps the shape kind under a similarity and maps vertex kinds', () => {
    const sim: Matrix = [0, 2, -2, 0, 5, 5];
    const rect = bakeTransform(
      makeStroke({
        x: [0, 1],
        y: [0, 1],
        shape: { kind: SHAPE_KIND.rectangle, params: [1, 2, 4, 6, 0.25] },
      }),
      sim,
    ).shape;
    expect(rect?.kind).toBe(SHAPE_KIND.rectangle);
    const [cx, cy, w, h, theta] = rect?.params ?? [];
    expect([cx, cy, w, h]).toEqual([1, 7, 8, 12]);
    expect(angleDiff(theta ?? 0, 0.25 + Math.PI / 2)).toBeLessThan(1e-12);
    const ell = bakeTransform(
      makeStroke({
        x: [0, 1],
        y: [0, 1],
        shape: { kind: SHAPE_KIND.ellipse, params: [0, 0, 3, 1, 0] },
      }),
      MIRROR_X,
    ).shape;
    expect(ell?.kind).toBe(SHAPE_KIND.ellipse);
    expect(ell?.params.slice(0, 4)).toEqual([0, 0, 3, 1]);
    for (const kind of [
      SHAPE_KIND.line,
      SHAPE_KIND.polyline,
      SHAPE_KIND.triangle,
      SHAPE_KIND.polygon,
    ]) {
      const params = [0, 0, 10, 0, 10, 10, 0, 10].slice(
        0,
        kind === SHAPE_KIND.line ? 4 : kind === SHAPE_KIND.triangle ? 6 : 8,
      );
      const out = bakeTransform(
        makeStroke({ x: [0, 1], y: [0, 1], shape: { kind, params } }),
        [1, 0, 0.5, 1, 3, 4],
      ).shape;
      expect(out?.kind).toBe(kind);
      expect(out?.params).toEqual(Array.from(mapPairs([1, 0, 0.5, 1, 3, 4], params)));
    }
  });

  it('[R1] a shaped stroke under a 1e30 scale bakes to an encodable stroke with no shape', () => {
    const s = makeStroke({
      x: [0, 10],
      y: [0, 5],
      shape: { kind: SHAPE_KIND.line, params: [0, 0, 10, 5] },
    });
    const huge = bakeTransform(s, [1e30, 0, 0, 1e30, 0, 0]);
    expect(huge.shape).toBeUndefined();
    expect(Array.from(huge.samples.x)).toEqual([0, MAX_ABS_POSITION]);
    expect(Array.from(huge.samples.y)).toEqual([0, MAX_ABS_POSITION]);
    const back = decodeStroke(encodeStroke(huge));
    expect(back.ok).toBe(true);
    // An in-range bake keeps its shape.
    expect(bakeTransform(s, [2, 0, 0, 2, 0, 0]).shape?.params).toEqual([0, 0, 20, 10]);
  });

  it('[P8] extreme finite matrices that would not encode return the input stroke (R2-1)', () => {
    // B1a review "Second re-check" §2: NaN positions (Infinity − Infinity), an f32 width
    // overflow and an f32 width underflow.
    const s = makeStroke({
      x: [0, 1e9],
      y: [0, -1e9],
      style: { width: 4 },
      shape: { kind: SHAPE_KIND.line, params: [0, 0, 10, -10] },
    });
    for (const m of [
      [1e300, 0, 1e300, 1e-300, 0, 0],
      [1e40, 0, 0, 1e40, 0, 0],
      [1e-46, 0, 0, 1e-46, 0, 0],
    ] as const) {
      const out = bakeTransform(s, m);
      expect(out).toBe(s);
      expect(decodeStroke(encodeStroke(out)).ok).toBe(true);
    }
    expect(isSimilarity([1e200, 0, 0, 1e-100, 0, 0])).toBe(false);
    expect(isSimilarity([Infinity, 0, 0, Infinity, 0, 0])).toBe(false);
    // A non-finite baked shape parameter keeps the stroke; with `scaleWidth: false` the width
    // stays valid and only the shape overflows (the samples alone would clamp).
    const shaped = makeStroke({
      x: [0, 1],
      y: [0, 1],
      shape: { kind: SHAPE_KIND.line, params: [0, 0, 1e300, 0] },
    });
    expect(bakeTransform(shaped, [1e10, 0, 0, 1, 0, 0], { scaleWidth: false })).toBe(shaped);
    // R1.6 still holds for a finite shape outside ±2^44: shape dropped, samples clamped.
    const clamped = bakeTransform(shaped, [1e-200, 0, 0, 1e200, 0, 0], { scaleWidth: false });
    expect(clamped).not.toBe(shaped);
    expect(clamped.shape).toBeUndefined();
    expect(Array.from(clamped.samples.y)).toEqual([0, MAX_ABS_POSITION]);
  });

  it('turns a sheared rectangle into a polygon and refits a sheared ellipse through the SVD', () => {
    const shear: Matrix = [1, 0.2, 0.5, 1, 10, 20];
    const rect = bakeTransform(
      makeStroke({
        x: [0, 1],
        y: [0, 1],
        shape: { kind: SHAPE_KIND.rectangle, params: [0, 0, 4, 2, 0] },
      }),
      shear,
    ).shape;
    expect(rect?.kind).toBe(SHAPE_KIND.polygon);
    const corners = Array.from(mapPairs(shear, [-2, -1, 2, -1, 2, 1, -2, 1]));
    (rect?.params ?? []).forEach((v, i) => {
      expect(v).toBeCloseTo(corners[i] ?? NaN, 12);
    });

    const [ex, ey, rx, ry, th] = [3, -2, 4, 1, 0.3];
    const ell = bakeTransform(
      makeStroke({
        x: [0, 1],
        y: [0, 1],
        shape: { kind: SHAPE_KIND.ellipse, params: [ex, ey, rx, ry, th] },
      }),
      shear,
    ).shape;
    expect(ell?.kind).toBe(SHAPE_KIND.ellipse);
    const [cx = 0, cy = 0, a = 0, b = 0, phi = 0] = ell?.params ?? [];
    expect(a).toBeGreaterThanOrEqual(b);
    // Every mapped point of the old ellipse lies on the refitted one.
    for (let k = 0; k < 16; k++) {
      const t = (k / 16) * TWO_PI;
      const p = applyMatrix(shear, {
        x: ex + rx * Math.cos(th) * Math.cos(t) - ry * Math.sin(th) * Math.sin(t),
        y: ey + rx * Math.sin(th) * Math.cos(t) + ry * Math.cos(th) * Math.sin(t),
      });
      const u = (p.x - cx) * Math.cos(phi) + (p.y - cy) * Math.sin(phi);
      const v = -(p.x - cx) * Math.sin(phi) + (p.y - cy) * Math.cos(phi);
      expect((u / a) ** 2 + (v / b) ** 2).toBeCloseTo(1, 10);
    }
    // Area scales by |det|.
    expect(a * b).toBeCloseTo(rx * ry * Math.abs(1 - 0.2 * 0.5), 10);
  });
});
