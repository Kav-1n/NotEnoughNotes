/**
 * The parity measure (B7f): distances to a stroked polyline with round or butt caps and round joins (the region a PDF
 * `S` paints), to nonzero-filled polygons (the engine's outline), and the Hausdorff distance of two regions measured
 * on their boundaries, with its early exit and its documented blind spot (a pocket inside the other region). The
 * queries walk on from the last nearest piece and may stop early under `atMost`: checked against brute force.
 */
import { describe, expect, it } from 'vitest';
import { TOOL, outlineStroke, type StrokeData } from '@/ink';
import {
  PolygonRegion,
  StrokeRegion,
  outlinePolygons,
  regionDistance,
  type InkRegion,
} from './parity';

/** A closed polygon of `n` points on a circle; `clockwise` reverses its winding. */
function circle(cx: number, cy: number, r: number, n: number, clockwise = false): Float64Array {
  const out = new Float64Array(2 * n);
  for (let i = 0; i < n; i++) {
    const a = ((clockwise ? -2 : 2) * Math.PI * i) / n;
    out[2 * i] = cx + r * Math.cos(a);
    out[2 * i + 1] = cy + r * Math.sin(a);
  }
  return out;
}

/** The capsule around (x0, y) → (x1, y) with radius `r` as one polygon, each half-circle in `n` steps. */
function capsule(x0: number, x1: number, y: number, r: number, n = 128): Float64Array {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / n;
    out.push(x1 + r * Math.cos(a), y + r * Math.sin(a));
  }
  for (let i = 0; i <= n; i++) {
    const a = Math.PI / 2 + (Math.PI * i) / n;
    out.push(x0 + r * Math.cos(a), y + r * Math.sin(a));
  }
  return Float64Array.from(out);
}

const SQUARE = Float64Array.of(0, 0, 10, 0, 10, 10, 0, 10);

/** A small seeded generator (mulberry32), so a failure reproduces. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A wandering polyline of `n` points: gentle and sharp turns, long steps and short ones. */
function wander(n: number, random: () => number): Float64Array {
  const out = new Float64Array(2 * n);
  let x = 0;
  let y = 0;
  let a = 0;
  for (let i = 0; i < n; i++) {
    out[2 * i] = x;
    out[2 * i + 1] = y;
    a += (random() - 0.5) * (random() < 0.2 ? 5 : 1);
    const step = random() < 0.2 ? 0.05 + random() * 0.3 : 0.5 + random() * 3;
    x += step * Math.cos(a);
    y += step * Math.sin(a);
  }
  return out;
}

function segmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** The closed polygon's nonzero winding number around the point, counted from scratch. */
function windingOf(polygon: Float64Array, x: number, y: number): number {
  let wn = 0;
  const n = polygon.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = polygon[2 * i] ?? 0;
    const ay = polygon[2 * i + 1] ?? 0;
    const bx = polygon[2 * ((i + 1) % n)] ?? 0;
    const by = polygon[2 * ((i + 1) % n) + 1] ?? 0;
    const side = (bx - ax) * (y - ay) - (x - ax) * (by - ay);
    if (ay <= y) {
      if (by > y && side > 0) wn++;
    } else if (by <= y && side < 0) {
      wn--;
    }
  }
  return wn;
}

/** Query points: around each point of `path` in its order (as boundary samples come), then scattered at random. */
function queries(path: Float64Array, random: () => number): [number, number][] {
  const out: [number, number][] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < path.length / 2; i++) {
    const x = path[2 * i] ?? 0;
    const y = path[2 * i + 1] ?? 0;
    out.push([x + (random() - 0.5) * 6, y + (random() - 0.5) * 6]);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  for (let i = 0; i < 300; i++) {
    out.push([minX - 4 + random() * (maxX - minX + 8), minY - 4 + random() * (maxY - minY + 8)]);
  }
  return out;
}

describe('StrokeRegion', () => {
  it('with round caps is every point within the half-width of the polyline', () => {
    const line = new StrokeRegion(Float64Array.of(0, 0, 10, 0), 1, 'round');
    expect(line.distance(5, 0)).toBe(0);
    expect(line.distance(5, 0.99)).toBe(0);
    expect(line.distance(5, 3)).toBeCloseTo(2, 12);
    expect(line.distance(-3, 0)).toBeCloseTo(2, 12);
    expect(line.distance(13, 4)).toBeCloseTo(4, 12);
  });

  it('with butt caps ends flat across the end points', () => {
    const line = new StrokeRegion(Float64Array.of(0, 0, 10, 0), 1, 'butt');
    expect(line.distance(-0.5, 0)).toBeCloseTo(0.5, 12);
    expect(line.distance(11, 1)).toBeCloseTo(1, 12);
    expect(line.distance(5, 3)).toBeCloseTo(2, 12);
    expect(line.distance(-3, 4)).toBeCloseTo(Math.hypot(3, 3), 12);
    expect(line.distance(0, 1)).toBe(0);
  });

  it('rounds the outer side of a turn with a pie slice, and only there', () => {
    const turn = new StrokeRegion(Float64Array.of(0, 0, 10, 0, 10, 10), 2, 'butt');
    // Beyond the outer corner: the slice of radius 2 around (10, 0), not the rectangles' square corner.
    expect(turn.distance(12, -2)).toBeCloseTo(2 * Math.SQRT2 - 2, 12);
    expect(turn.distance(10 + Math.SQRT2, -Math.SQRT2)).toBeCloseTo(0, 12);
    // The flat end of the second segment stays flat.
    expect(turn.distance(12, 11)).toBeCloseTo(1, 12);
    expect(turn.distance(8, -1)).toBe(0);
  });

  it('never grows a bump past a flat cap when the end segment is shorter than the half-width', () => {
    const short = new StrokeRegion(Float64Array.of(0, 0, 1, 0, 20, 1), 5, 'butt');
    // A whole disk at the join (1, 0) would reach 4 pt past the cap.
    expect(short.distance(-0.5, 0)).toBeCloseTo(0.5, 12);
    expect(short.distance(0, 4.9)).toBe(0);
  });

  it('skips zero-length segments and is empty without a length', () => {
    const line = new StrokeRegion(Float64Array.of(0, 0, 0, 0, 10, 0, 10, 0), 1, 'round');
    expect(line.distance(-2, 0)).toBeCloseTo(1, 12);
    expect(line.distance(12, 0)).toBeCloseTo(1, 12);
    const none = new StrokeRegion(Float64Array.of(3, 3, 3, 3), 1, 'round');
    expect(none.distance(3, 3)).toBe(Infinity);
    let visited = 0;
    none.boundary(0.1, () => {
      visited++;
      return true;
    });
    expect(visited).toBe(0);
  });

  it('visits its boundary within the spacing: every sample lies on it, none farther than the spacing from the next', () => {
    const turn = (100 * Math.PI) / 180;
    const cases = [
      { points: Float64Array.of(0, 0, 10, 0, 14, 6), half: 1.5 },
      // A short segment before a sharp turn: the second segment's flat start sticks out past the first segment's far
      // end, so with butt caps it is part of the boundary.
      {
        points: Float64Array.of(0, 0, 1, 0, 1 + 10 * Math.cos(turn), 10 * Math.sin(turn)),
        half: 3,
      },
    ];
    for (const { points, half } of cases) {
      for (const cap of ['round', 'butt'] as const) {
        const stroke = new StrokeRegion(points, half, cap);
        const samples: [number, number][] = [];
        stroke.boundary(0.2, (x, y) => {
          samples.push([x, y]);
          return true;
        });
        expect(samples.length).toBeGreaterThan(100);
        for (const [x, y] of samples) expect(stroke.distance(x, y)).toBeLessThan(1e-9);
        // Every boundary point found on a fine walk around the stroke lies within the spacing of some sample.
        const reach = 2 * half + 2;
        for (let a = 0; a < 2 * Math.PI; a += 0.05) {
          for (let p = 0; p < points.length / 2; p++) {
            const cx = points[2 * p] ?? 0;
            const cy = points[2 * p + 1] ?? 0;
            // Walk outwards from a point on the polyline to where the region ends.
            let r = 0;
            while (stroke.distance(cx + r * Math.cos(a), cy + r * Math.sin(a)) === 0 && r < reach)
              r += 0.01;
            if (r >= reach) continue;
            const bx = cx + r * Math.cos(a);
            const by = cy + r * Math.sin(a);
            const nearest = Math.min(...samples.map(([x, y]) => Math.hypot(x - bx, y - by)));
            expect(nearest).toBeLessThan(0.2);
          }
        }
      }
    }
  });

  it('with butt caps leaves out the flat ends inside the stroke: a straight line of ten segments visits its two caps', () => {
    const points = Float64Array.from({ length: 22 }, (_, i) => (i % 2 === 0 ? i / 2 : 0));
    let visited = 0;
    new StrokeRegion(points, 1.5, 'butt').boundary(0.2, () => {
      visited++;
      return true;
    });
    // Two offset lines of ten 1 pt segments in 5 steps (6 points each), and two 3 pt caps in 15 steps (16 points).
    expect(visited).toBe(2 * 10 * 6 + 2 * 16);
  });

  it('stops visiting when the visitor returns false', () => {
    let visited = 0;
    new StrokeRegion(Float64Array.of(0, 0, 10, 0, 10, 10), 1, 'butt').boundary(0.1, () => {
      visited++;
      return visited < 5;
    });
    expect(visited).toBe(5);
  });
});

describe('PolygonRegion', () => {
  it('fills with the nonzero rule: a reversed inner contour is a hole, a same-way one is not', () => {
    const square = new PolygonRegion([SQUARE]);
    expect(square.winding(5, 5)).not.toBe(0);
    expect(square.winding(15, 5)).toBe(0);
    expect(square.distance(5, 5)).toBe(0);
    expect(square.distance(13, 5)).toBeCloseTo(3, 12);
    expect(square.distance(13, 14)).toBeCloseTo(5, 12);

    const inner = Float64Array.of(3, 3, 7, 3, 7, 7, 3, 7);
    const reversed = Float64Array.of(3, 3, 3, 7, 7, 7, 7, 3);
    const holed = new PolygonRegion([SQUARE, reversed]);
    expect(holed.winding(5, 5)).toBe(0);
    expect(holed.distance(5, 5)).toBeCloseTo(2, 12);
    expect(holed.distance(1, 1)).toBe(0);
    const doubled = new PolygonRegion([SQUARE, inner]);
    expect(Math.abs(doubled.winding(5, 5))).toBe(2);
    expect(doubled.distance(5, 5)).toBe(0);
  });

  it('is empty without polygons, and stops visiting when the visitor returns false', () => {
    expect(new PolygonRegion([]).distance(0, 0)).toBe(Infinity);
    let visited = 0;
    new PolygonRegion([SQUARE]).boundary(0.1, () => {
      visited++;
      return visited < 7;
    });
    expect(visited).toBe(7);
  });

  it('flattens an engine outline within its tolerance: a fineliner line is a 4 pt band', () => {
    const stroke: StrokeData = {
      algorithmVersion: 1,
      tool: TOOL.fineliner,
      style: { color: '#1f1a2eff', width: 4, stabiliser: 0, dashed: false, nibAngle: 'auto' },
      samples: {
        x: Float64Array.from({ length: 101 }, (_, i) => 50 + 2 * i),
        y: new Float64Array(101).fill(50),
        t: Float64Array.from({ length: 101 }, (_, i) => i * 8),
      },
      createdAt: { ms: 1, counter: 0 },
      pressureMode: 'none',
    };
    const region = new PolygonRegion(outlinePolygons(outlineStroke(stroke)));
    expect(region.winding(150, 50)).not.toBe(0);
    expect(region.distance(150, 50 + 2 + 1)).toBeCloseTo(1, 1);
    expect(region.distance(150, 50 - 2 - 1)).toBeCloseTo(1, 1);
  });
});

describe('queries that walk on from the last nearest piece', () => {
  const random = seeded(0xb7f);
  const path = wander(160, random);
  const points = queries(path, random);

  it('measure exactly, in path order and at random, with round caps, butt caps and polygons', () => {
    const half = 1.2;
    const round = new StrokeRegion(path, half, 'round');
    const butt = new StrokeRegion(path, half, 'butt');
    // The path closed is a polygon that crosses itself; the circle adds a second contour.
    const ring = circle(10, 0, 6, 90, true);
    const polygon = new PolygonRegion([path, ring]);
    const n = path.length / 2;
    for (const [x, y] of points) {
      let nearest = Infinity;
      for (let i = 0; i + 1 < n; i++) {
        const ax = path[2 * i] ?? 0;
        const ay = path[2 * i + 1] ?? 0;
        const bx = path[2 * i + 2] ?? 0;
        const by = path[2 * i + 3] ?? 0;
        nearest = Math.min(nearest, segmentDistance(x, y, ax, ay, bx, by));
      }
      expect(round.distance(x, y)).toBeCloseTo(Math.max(0, nearest - half), 12);
      expect(butt.distance(x, y)).toBe(new StrokeRegion(path, half, 'butt').distance(x, y));

      let edge = Infinity;
      for (const contour of [path, ring]) {
        const m = contour.length / 2;
        for (let i = 0; i < m; i++) {
          const j = (i + 1) % m;
          edge = Math.min(
            edge,
            segmentDistance(
              x,
              y,
              contour[2 * i] ?? 0,
              contour[2 * i + 1] ?? 0,
              contour[2 * j] ?? 0,
              contour[2 * j + 1] ?? 0,
            ),
          );
        }
      }
      const inside = windingOf(path, x, y) + windingOf(ring, x, y) !== 0;
      expect(polygon.distance(x, y)).toBeCloseTo(inside ? 0 : edge, 12);
    }
  });

  it('with atMost come back between the exact distance and atMost when it is within, else exact', () => {
    const regions: (() => InkRegion)[] = [
      () => new StrokeRegion(path, 1.2, 'round'),
      () => new StrokeRegion(path, 1.2, 'butt'),
      () => new PolygonRegion([path]),
    ];
    let lazy = 0;
    for (const make of regions) {
      const walked = make();
      const exact = make();
      for (const atMost of [0, 0.3, 1, 3]) {
        for (const [x, y] of points) {
          const want = exact.distance(x, y);
          const got = walked.distance(x, y, atMost);
          if (want <= atMost) {
            expect(got).toBeGreaterThanOrEqual(want - 1e-12);
            expect(got).toBeLessThanOrEqual(atMost);
            if (got > want + 1e-9) lazy++;
          } else {
            expect(got).toBe(want);
          }
        }
      }
    }
    // The shortcut is taken: some answers within atMost are not the exact distance.
    expect(lazy).toBeGreaterThan(0);
  });
});

describe('regionDistance', () => {
  it('is about 0 for the same capsule as polygon and stroke, and the growth when one is wider', () => {
    const stroke = new StrokeRegion(Float64Array.of(0, 0, 20, 0), 1.5, 'round');
    expect(regionDistance(new PolygonRegion([capsule(0, 20, 0, 1.5)]), stroke, 0.05)).toBeLessThan(
      0.001,
    );
    const grown = regionDistance(new PolygonRegion([capsule(0, 20, 0, 1.8)]), stroke, 0.05);
    expect(grown).toBeGreaterThan(0.299);
    expect(grown).toBeLessThan(0.301);
    // Butt caps against the round capsule: the half-disk sticks out by its radius.
    const butt = new StrokeRegion(Float64Array.of(0, 0, 20, 0), 1.5, 'butt');
    expect(regionDistance(new PolygonRegion([capsule(0, 20, 0, 1.5)]), butt, 0.05)).toBeCloseTo(
      1.5,
      2,
    );
  });

  it('stops as soon as the distance passes the limit', () => {
    let calls = 0;
    const square = new PolygonRegion([SQUARE]);
    const counted: InkRegion = {
      distance: (x, y) => {
        calls++;
        return square.distance(x, y);
      },
      boundary: (spacing, visit) => {
        square.boundary(spacing, visit);
      },
    };
    const far = new StrokeRegion(Float64Array.of(30, 0, 40, 0), 1, 'round');
    expect(regionDistance(far, counted, 0.1, 1)).toBeGreaterThan(1);
    expect(calls).toBe(1);
    calls = 0;
    expect(regionDistance(far, counted, 0.1)).toBeGreaterThan(30);
    expect(calls).toBeGreaterThan(100);
  });

  it('with within: exact above it, at most it below, so a check at that bound gives the same verdict', () => {
    const stroke = new StrokeRegion(Float64Array.of(0, 0, 20, 0), 1.5, 'round');
    const grown = new PolygonRegion([capsule(0, 20, 0, 1.8)]);
    const exact = regionDistance(grown, stroke, 0.05);
    expect(exact).toBeGreaterThan(0.299);
    expect(exact).toBeLessThan(0.301);
    expect(regionDistance(grown, stroke, 0.05, Infinity, 0.2)).toBe(exact);
    const loose = regionDistance(grown, stroke, 0.05, Infinity, 0.5);
    expect(loose).toBeGreaterThanOrEqual(exact);
    expect(loose).toBeLessThanOrEqual(0.5);
    expect(regionDistance(grown, stroke, 0.05, 0.25, 0.25)).toBeGreaterThan(0.25);
    expect(regionDistance(grown, stroke, 0.05, 0.35, 0.35)).toBeLessThanOrEqual(0.35);
  });

  it('cannot see a pocket of one region inside the other: an annulus measures 0 from the disk that covers its hole', () => {
    // The documented blind spot: both boundaries lie inside the other region, yet the hole's centre is 1 pt from the
    // annulus. The exporter's corpus tests check accepted strokes on a grid for this reason.
    const annulus = new PolygonRegion([circle(0, 0, 5, 512), circle(0, 0, 1, 128, true)]);
    const disk = new StrokeRegion(Float64Array.of(-0.001, 0, 0.001, 0), 5, 'round');
    expect(regionDistance(annulus, disk, 0.05)).toBeLessThan(0.01);
    expect(annulus.distance(0, 0)).toBeGreaterThan(0.99);
  });
});
