/**
 * Bounds, the stroke eraser and the lasso (B1a §4; ADR-0002 §8 and PRD SEL-1 as amended).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Point } from '@/lib/pure/geometry';
import { INK_SEED, makeStroke } from '@/test/ink/fixtures';
import {
  LASSO_LENGTH_FRACTION,
  LASSO_MIN_SAMPLES,
  lassoAreaFraction,
  lassoSelectsStroke,
  pointInPolygon,
  segSegDist2,
  strokeBounds,
  strokeTouches,
} from './hit';
import { outlineStroke, strokeSpine } from './outline';

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** A straight stroke along y = 0 with one sample per given x (stabiliser 0). */
const line = (xs: readonly number[], tool: 1 | 3 = 3, width = 2): ReturnType<typeof makeStroke> =>
  makeStroke({ tool, style: { width }, x: xs, y: xs.map(() => 0) });

const range = (from: number, to: number, step = 1): number[] =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

describe('strokeBounds', () => {
  it('is the spine box inflated by the footprint radius', () => {
    expect(strokeBounds(line([0, 10], 3, 4))).toEqual({ x: -2.04, y: -2.04, w: 14.08, h: 4.08 });
    const dot = strokeBounds(makeStroke({ x: [5], y: [6], style: { width: 1 } }));
    expect(dot.x).toBeCloseTo(4.49, 12);
    expect(dot.w).toBeCloseTo(1.02, 12);
  });
});

describe('pointInPolygon (nonzero)', () => {
  it('handles inside, outside, degenerate and self-overlapping polygons', () => {
    const sq = rect(0, 0, 10, 10);
    expect(pointInPolygon({ x: 5, y: 5 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, sq)).toBe(false);
    expect(pointInPolygon({ x: 5, y: -1 }, sq)).toBe(false);
    expect(pointInPolygon({ x: 5, y: 5 }, sq.slice(0, 2))).toBe(false);
    // Drawn twice round: winding 2 is still inside.
    expect(pointInPolygon({ x: 5, y: 5 }, [...sq, ...sq])).toBe(true);
    // Reversed orientation.
    expect(pointInPolygon({ x: 5, y: 5 }, [...sq].reverse())).toBe(true);
    // A pentagram's centre has winding 2: inside by nonzero (even-odd would say outside).
    const star = [0, 2, 4, 1, 3].map((k) => ({
      x: Math.cos((k * 2 * Math.PI) / 5 - Math.PI / 2) * 10,
      y: Math.sin((k * 2 * Math.PI) / 5 - Math.PI / 2) * 10,
    }));
    expect(pointInPolygon({ x: 0, y: 0 }, star)).toBe(true);
    // A figure eight: both lobes are inside, the outside is not.
    const eight = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ];
    expect(pointInPolygon({ x: 9, y: 5 }, eight)).toBe(true);
    expect(pointInPolygon({ x: 1, y: 5 }, eight)).toBe(true);
    expect(pointInPolygon({ x: 5, y: 1 }, eight)).toBe(false);
  });
});

describe('segSegDist2', () => {
  it('is 0 for crossing or touching segments and the squared gap otherwise', () => {
    expect(segSegDist2(0, 0, 10, 10, 0, 10, 10, 0)).toBe(0);
    expect(segSegDist2(0, 0, 10, 0, 0, 3, 10, 3)).toBe(9);
    // Collinear and touching at an end.
    expect(segSegDist2(0, 0, 5, 0, 5, 0, 9, 0)).toBe(0);
    // A T: the end of one lies on the other.
    expect(segSegDist2(0, 0, 10, 0, 5, 0, 5, 7)).toBe(0);
    // Disjoint, closest at endpoints.
    expect(segSegDist2(0, 0, 1, 0, 4, 4, 5, 5)).toBe(25);
    // Degenerate segments (points).
    expect(segSegDist2(1, 1, 1, 1, 4, 5, 4, 5)).toBe(25);
    expect(segSegDist2(0, 0, 10, 0, 3, 2, 3, 2)).toBe(4);
  });

  it('matches a dense sampling of both segments', () => {
    const coord = fc.integer({ min: -20, max: 20 });
    fc.assert(
      fc.property(fc.array(coord, { minLength: 8, maxLength: 8 }), (c) => {
        const [ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0, dx = 0, dy = 0] = c;
        let best = Infinity;
        for (let i = 0; i <= 200; i++) {
          const u = i / 200;
          const px = ax + (bx - ax) * u;
          const py = ay + (by - ay) * u;
          for (let j = 0; j <= 200; j++) {
            const v = j / 200;
            best = Math.min(best, (px - cx - (dx - cx) * v) ** 2 + (py - cy - (dy - cy) * v) ** 2);
          }
        }
        const got = segSegDist2(ax, ay, bx, by, cx, cy, dx, dy);
        expect(got).toBeLessThanOrEqual(best + 1e-9);
        // Sampling at 1/200 overestimates the true distance by at most ~0.3 pt.
        expect(Math.sqrt(best) - Math.sqrt(got)).toBeLessThan(0.3);
      }),
      { seed: INK_SEED, numRuns: 100 },
    );
  });
});

describe('strokeTouches (stroke eraser)', () => {
  // A fineliner band |y| ≤ 2 from x = 0 to 100, with round caps.
  const band = outlineStroke(line(range(0, 100, 5), 3, 4));

  it('meets the filled outline: radius on both sides of the gap', () => {
    expect(strokeTouches(band, [{ x: 50, y: 5 }], 2.95)).toBe(false);
    expect(strokeTouches(band, [{ x: 50, y: 5 }], 3.05)).toBe(true);
    // A path passing above, then crossing.
    expect(
      strokeTouches(
        band,
        [
          { x: 20, y: 6 },
          { x: 80, y: 6 },
        ],
        3.9,
      ),
    ).toBe(false);
    expect(
      strokeTouches(
        band,
        [
          { x: 20, y: 6 },
          { x: 80, y: 6 },
        ],
        4.1,
      ),
    ).toBe(true);
    expect(
      strokeTouches(
        band,
        [
          { x: 50, y: -9 },
          { x: 50, y: 9 },
        ],
        0,
      ),
    ).toBe(true);
  });

  it('detects an eraser wholly inside the ink, and misses far away or empty input', () => {
    expect(strokeTouches(band, [{ x: 50, y: 0 }], 0.1)).toBe(true);
    expect(strokeTouches(band, [{ x: 500, y: 500 }], 10)).toBe(false);
    expect(strokeTouches(band, [], 10)).toBe(false);
    expect(
      strokeTouches(
        { points: new Float64Array(0), contours: Uint32Array.of(0) },
        [{ x: 0, y: 0 }],
        10,
      ),
    ).toBe(false);
    // A round end cap: just beyond x = 102 along the axis.
    expect(strokeTouches(band, [{ x: 104, y: 0 }], 1.9)).toBe(false);
    expect(strokeTouches(band, [{ x: 104, y: 0 }], 2.1)).toBe(true);
  });
});

describe('lassoSelectsStroke (SEL-1 by length)', () => {
  const ink = line(range(0, 100));

  it(`[SEL-1] selects at ${String(LASSO_LENGTH_FRACTION * 100)}% of the spine length, not below`, () => {
    // Segments [i, i + 1] count when their midpoint i + 0.5 is inside.
    expect(lassoSelectsStroke(rect(-10, -10, 59.6, 10), ink)).toBe(true);
    expect(lassoSelectsStroke(rect(-10, -10, 59.4, 10), ink)).toBe(false);
    expect(lassoSelectsStroke(rect(40.4, -10, 110, 10), ink)).toBe(true);
    expect(lassoSelectsStroke(rect(40.6, -10, 110, 10), ink)).toBe(false);
  });

  it('[SEL-1] judges dense outside and sparse inside samples by length', () => {
    // 61 samples from 0 to 30 outside, then one 70 pt segment inside.
    const s = line([...range(0, 30, 0.5), 100]);
    const lasso = rect(35, -10, 110, 10);
    expect(lassoSelectsStroke(lasso, s)).toBe(true);
    // And the converse: most samples inside, most length outside.
    const t = line([-70, ...range(0, 30, 0.5)]);
    expect(lassoSelectsStroke(rect(-1, -10, 40, 10), t)).toBe(false);
  });

  it(`[SEL-1] under ${String(LASSO_MIN_SAMPLES)} samples or zero length, any spine point inside selects`, () => {
    const lasso = rect(28, -10, 50, 10);
    // 4 samples, only the last inside.
    expect(lassoSelectsStroke(lasso, line([0, 10, 20, 30]))).toBe(true);
    // 5 samples: the length rule applies (10 of 40 pt inside).
    expect(lassoSelectsStroke(lasso, line([0, 10, 20, 30, 40]))).toBe(false);
    expect(lassoSelectsStroke(rect(60, -10, 70, 10), line([0, 10, 20, 30]))).toBe(false);
    // Zero length with many samples.
    const still = makeStroke({ x: Array<number>(12).fill(40), y: Array<number>(12).fill(0) });
    expect(lassoSelectsStroke(lasso, still)).toBe(true);
    expect(lassoSelectsStroke(rect(0, 0, 10, 10), still)).toBe(false);
  });

  it('[SEL-1] a lasso drawn twice round still selects; a lasso of two points selects nothing', () => {
    const lasso = rect(-10, -10, 110, 10);
    expect(lassoSelectsStroke([...lasso, ...lasso], ink)).toBe(true);
    expect(lassoSelectsStroke(lasso.slice(0, 2), ink)).toBe(false);
  });

  it('[SEL-1] the bounding-box quick reject never changes the answer', () => {
    // Reference: SEL-1 straight from the spine, with no quick reject.
    const reference = (lasso: readonly Point[], s: ReturnType<typeof makeStroke>): boolean => {
      const { x, y } = strokeSpine(s);
      const n = x.length;
      let total = 0;
      let inside = 0;
      for (let i = 0; i + 1 < n; i++) {
        const ax = x[i] ?? 0;
        const ay = y[i] ?? 0;
        const bx = x[i + 1] ?? 0;
        const by = y[i + 1] ?? 0;
        const len = Math.hypot(bx - ax, by - ay);
        total += len;
        if (len > 0 && pointInPolygon({ x: (ax + bx) / 2, y: (ay + by) / 2 }, lasso)) {
          inside += len;
        }
      }
      if (n < LASSO_MIN_SAMPLES || total === 0) {
        return Array.from(x, (px, i) => ({ x: px, y: y[i] ?? 0 })).some((p) =>
          pointInPolygon(p, lasso),
        );
      }
      return inside >= LASSO_LENGTH_FRACTION * total;
    };
    // Coordinates on a 1/8 pt grid: at denormal scale the floating winding test itself can
    // misjudge a point outside the lasso's box, where the reject is the right answer.
    const coord = fc.integer({ min: -160, max: 960 }).map((v) => v / 8);
    const pointArb = fc.record({ x: coord, y: coord });
    const strokeArb2 = fc
      .record({
        tool: fc.constantFrom<1 | 2 | 3 | 4>(1, 2, 3, 4),
        stabiliser: fc.constantFrom(0, 30, 100),
        pts: fc.array(pointArb, { minLength: 1, maxLength: 12 }),
      })
      .map(({ tool, stabiliser, pts }) =>
        makeStroke({
          tool,
          style: { stabiliser },
          x: pts.map((p) => p.x),
          y: pts.map((p) => p.y),
        }),
      );
    // Shifted lassos exercise the reject; unshifted ones overlap the stroke's box.
    const lassoArb = fc
      .tuple(fc.array(pointArb, { minLength: 3, maxLength: 8 }), fc.constantFrom(0, 0, 90, 200))
      .map(([ps, dx]) => ps.map((p) => ({ x: p.x + dx, y: p.y })));
    let rejected = 0;
    let selected = 0;
    fc.assert(
      fc.property(lassoArb, strokeArb2, (lasso, s) => {
        const got = lassoSelectsStroke(lasso, s);
        expect(got).toBe(reference(lasso, s));
        if (got) {
          selected++;
        } else {
          rejected++;
        }
      }),
      { seed: INK_SEED, numRuns: 300 },
    );
    expect(rejected).toBeGreaterThan(0);
    expect(selected).toBeGreaterThan(0);
  });
});

describe('lassoAreaFraction', () => {
  it('gives exact fractions for simple cases', () => {
    const quad = rect(0, 0, 10, 10);
    expect(lassoAreaFraction(rect(-5, -5, 15, 15), quad)).toBe(1);
    expect(lassoAreaFraction(rect(20, 20, 30, 30), quad)).toBe(0);
    expect(lassoAreaFraction(rect(-5, -5, 5, 15), quad)).toBeCloseTo(0.5, 12);
    expect(lassoAreaFraction(rect(-5, -5, 5, 5), quad)).toBeCloseTo(0.25, 12);
    // A triangle lasso cutting the square on its diagonal.
    expect(
      lassoAreaFraction(
        [
          { x: -1, y: -1 },
          { x: 11, y: -1 },
          { x: -1, y: 11 },
        ],
        quad,
      ),
    ).toBeCloseTo(0.5, 12);
    // Nonzero: twice round counts once.
    const twice = [...rect(-5, -5, 5, 15), ...rect(-5, -5, 5, 15)];
    expect(lassoAreaFraction(twice, quad)).toBeCloseTo(0.5, 12);
    // Degenerate input.
    expect(lassoAreaFraction(rect(0, 0, 1, 1).slice(0, 2), quad)).toBe(0);
    expect(lassoAreaFraction(rect(-5, -5, 15, 15), [])).toBe(0);
    expect(
      lassoAreaFraction(rect(-5, -5, 15, 15), [
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ]),
    ).toBe(1);
    expect(
      lassoAreaFraction(rect(5, 5, 15, 15), [
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ]),
    ).toBe(0);
  });

  it('[SEL-1] matches a dense grid for random lassos (self-crossing included) and star-shaped quads', () => {
    const polar = (n: number, rMin: number, cx: number, cy: number): fc.Arbitrary<Point[]> =>
      fc
        .array(
          fc.record({
            a: fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
            r: fc.double({ min: rMin, max: 40, noNaN: true }),
          }),
          { minLength: n, maxLength: n },
        )
        .map((ps) =>
          ps
            .sort((p, q) => p.a - q.a)
            .map((p) => ({ x: cx + p.r * Math.cos(p.a), y: cy + p.r * Math.sin(p.a) })),
        );
    const lassoArb = fc
      .array(
        fc.record({
          x: fc.double({ min: 0, max: 100, noNaN: true }),
          y: fc.double({ min: 0, max: 100, noNaN: true }),
        }),
        { minLength: 3, maxLength: 9 },
      )
      .map((ps) => ps as Point[]);
    fc.assert(
      fc.property(
        lassoArb,
        fc.integer({ min: 3, max: 6 }).chain((n) => polar(n, 10, 50, 50)),
        (lasso, quad) => {
          const got = lassoAreaFraction(lasso, quad);
          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity;
          let maxY = -Infinity;
          for (const p of quad) {
            minX = Math.min(minX, p.x);
            maxX = Math.max(maxX, p.x);
            minY = Math.min(minY, p.y);
            maxY = Math.max(maxY, p.y);
          }
          const N = 160;
          let inQuad = 0;
          let both = 0;
          for (let i = 0; i < N; i++) {
            for (let j = 0; j < N; j++) {
              const p = {
                x: minX + ((i + 0.5) / N) * (maxX - minX),
                y: minY + ((j + 0.5) / N) * (maxY - minY),
              };
              if (pointInPolygon(p, quad)) {
                inQuad++;
                if (pointInPolygon(p, lasso)) both++;
              }
            }
          }
          if (inQuad < 2000) return; // Too thin a quad for the grid.
          expect(Math.abs(got - both / inQuad)).toBeLessThan(0.02);
        },
      ),
      { seed: INK_SEED, numRuns: 60 },
    );
  });
});
