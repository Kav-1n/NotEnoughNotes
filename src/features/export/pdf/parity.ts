/**
 * How far two ink regions lie apart (B7f): the check that a stroked centreline looks like the engine's filled outline.
 * A region is either closed polygons filled with the nonzero rule (`PolygonRegion`: the engine's outline, its traced
 * path flattened by `outlinePolygons`) or an open polyline stroked with a half-width, round joins and round or butt
 * caps (`StrokeRegion`: what a PDF `S` paints with `1 j` and `1 J` or `0 J`). `regionDistance` is their Hausdorff
 * distance, the farthest any point of one lies from the other, measured on boundary samples: each one-sided maximum
 * lies on that region's boundary, and the distance to a region changes by at most the step between two samples, so
 * the true distance is at most the measured one plus half the sample spacing. Worker code.
 */
import { traceOutline, type Outline, type PathSink } from '@/ink';

/** A filled region of the page. */
export interface InkRegion {
  /** How far (pt) the point lies from the region: 0 inside or on it. */
  distance(x: number, y: number): number;
  /** Visits points of the region that cover its whole boundary, no two neighbours along it more than `spacing` apart. */
  boundary(spacing: number, visit: (x: number, y: number) => void): void;
}

function distToSegment(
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
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Collects a path as closed polygons, quadratics flattened to within `tolerance` of the curve. */
class FlattenSink implements PathSink {
  readonly polygons: Float64Array[] = [];
  private readonly tolerance: number;
  private current: number[] = [];
  private x = 0;
  private y = 0;

  constructor(tolerance: number) {
    this.tolerance = tolerance;
  }

  moveTo(x: number, y: number): void {
    this.flush();
    this.current = [x, y];
    this.x = x;
    this.y = y;
  }

  lineTo(x: number, y: number): void {
    this.current.push(x, y);
    this.x = x;
    this.y = y;
  }

  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    // A quadratic strays from its chord by half its control point's distance from the chord's midpoint, and n equal
    // steps leave at most that over n².
    const dev = Math.hypot(cpx - (this.x + x) / 2, cpy - (this.y + y) / 2) / 2;
    const n = Math.max(1, Math.ceil(Math.sqrt(dev / this.tolerance)));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const u = 1 - t;
      this.current.push(
        u * u * this.x + 2 * u * t * cpx + t * t * x,
        u * u * this.y + 2 * u * t * cpy + t * t * y,
      );
    }
    this.x = x;
    this.y = y;
  }

  closePath(): void {
    this.flush();
  }

  flush(): void {
    if (this.current.length >= 6) this.polygons.push(Float64Array.from(this.current));
    this.current = [];
  }
}

/** The outline's canonical path (`traceOutline`, every contour) as polygons within `tolerance` pt of it. */
export function outlinePolygons(outline: Outline, tolerance = 0.01): Float64Array[] {
  const sink = new FlattenSink(tolerance);
  traceOutline(outline, sink);
  sink.flush();
  return sink.polygons;
}

/** Edges per bounding box: queries skip the boxes that cannot matter. */
const CHUNK = 16;

/** Closed polygons (x, y pairs each) filled with the nonzero rule, as the engine fills an outline. */
export class PolygonRegion implements InkRegion {
  /** Edges: ax, ay, bx, by. */
  private readonly edges: Float64Array;
  /** Per chunk of `CHUNK` edges: minX, minY, maxX, maxY. */
  private readonly boxes: Float64Array;
  private readonly count: number;

  constructor(polygons: readonly Float64Array[]) {
    let count = 0;
    for (const polygon of polygons) count += polygon.length / 2;
    this.count = count;
    this.edges = new Float64Array(count * 4);
    let e = 0;
    for (const polygon of polygons) {
      const n = polygon.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.edges[e++] = polygon[2 * i] ?? 0;
        this.edges[e++] = polygon[2 * i + 1] ?? 0;
        this.edges[e++] = polygon[2 * j] ?? 0;
        this.edges[e++] = polygon[2 * j + 1] ?? 0;
      }
    }
    const chunks = Math.ceil(count / CHUNK);
    this.boxes = new Float64Array(chunks * 4);
    for (let c = 0; c < chunks; c++) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = c * CHUNK; i < Math.min(count, (c + 1) * CHUNK); i++) {
        for (const k of [0, 2]) {
          const x = this.edges[4 * i + k] ?? 0;
          const y = this.edges[4 * i + k + 1] ?? 0;
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
      }
      this.boxes.set([minX, minY, maxX, maxY], c * 4);
    }
  }

  /** The nonzero winding number of the polygons around the point. */
  winding(x: number, y: number): number {
    let wn = 0;
    const { edges, boxes, count } = this;
    for (let c = 0; c * CHUNK < count; c++) {
      if (
        y < (boxes[c * 4 + 1] ?? 0) ||
        y > (boxes[c * 4 + 3] ?? 0) ||
        x > (boxes[c * 4 + 2] ?? 0)
      ) {
        continue;
      }
      for (let i = c * CHUNK; i < Math.min(count, (c + 1) * CHUNK); i++) {
        const ax = edges[4 * i] ?? 0;
        const ay = edges[4 * i + 1] ?? 0;
        const bx = edges[4 * i + 2] ?? 0;
        const by = edges[4 * i + 3] ?? 0;
        const side = (bx - ax) * (y - ay) - (x - ax) * (by - ay);
        if (ay <= y) {
          if (by > y && side > 0) wn++;
        } else if (by <= y && side < 0) {
          wn--;
        }
      }
    }
    return wn;
  }

  distance(x: number, y: number): number {
    if (this.winding(x, y) !== 0) return 0;
    let best = Infinity;
    const { edges, boxes, count } = this;
    for (let c = 0; c * CHUNK < count; c++) {
      const dx = Math.max(0, (boxes[c * 4] ?? 0) - x, x - (boxes[c * 4 + 2] ?? 0));
      const dy = Math.max(0, (boxes[c * 4 + 1] ?? 0) - y, y - (boxes[c * 4 + 3] ?? 0));
      if (dx * dx + dy * dy >= best * best) continue;
      for (let i = c * CHUNK; i < Math.min(count, (c + 1) * CHUNK); i++) {
        const d = distToSegment(
          x,
          y,
          edges[4 * i] ?? 0,
          edges[4 * i + 1] ?? 0,
          edges[4 * i + 2] ?? 0,
          edges[4 * i + 3] ?? 0,
        );
        if (d < best) best = d;
      }
    }
    return best;
  }

  boundary(spacing: number, visit: (x: number, y: number) => void): void {
    const { edges, count } = this;
    for (let i = 0; i < count; i++) {
      const ax = edges[4 * i] ?? 0;
      const ay = edges[4 * i + 1] ?? 0;
      const bx = edges[4 * i + 2] ?? 0;
      const by = edges[4 * i + 3] ?? 0;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / spacing));
      for (let k = 0; k < n; k++) visit(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
    }
  }
}

/** How a stroked polyline ends: a half-disk beyond each end (`1 J`) or flat at the end points (`0 J`). */
export type LineCap = 'round' | 'butt';

/**
 * An open polyline stroked `halfWidth` to each side with round joins (`1 j`): the union of one capsule per segment for
 * round caps; for butt caps, one rectangle per segment and a disk at every interior point.
 */
export class StrokeRegion implements InkRegion {
  private readonly points: Float64Array;
  private readonly half: number;
  private readonly cap: LineCap;

  /** `points`: the polyline's x, y pairs, at least two different points. */
  constructor(points: Float64Array, halfWidth: number, cap: LineCap) {
    this.points = points;
    this.half = halfWidth;
    this.cap = cap;
  }

  distance(x: number, y: number): number {
    const { points, half } = this;
    const n = points.length / 2;
    let best = Infinity;
    for (let i = 0; i + 1 < n; i++) {
      const ax = points[2 * i] ?? 0;
      const ay = points[2 * i + 1] ?? 0;
      const bx = points[2 * i + 2] ?? 0;
      const by = points[2 * i + 3] ?? 0;
      const len = Math.hypot(bx - ax, by - ay);
      if (len === 0) continue;
      let d: number;
      if (this.cap === 'round') {
        d = Math.max(0, distToSegment(x, y, ax, ay, bx, by) - half);
      } else {
        const ux = (bx - ax) / len;
        const uy = (by - ay) / len;
        const along = (x - ax) * ux + (y - ay) * uy;
        const across = Math.abs(-(x - ax) * uy + (y - ay) * ux);
        d = Math.hypot(Math.max(0, -along, along - len), Math.max(0, across - half));
      }
      if (d < best) best = d;
      if (best === 0) return 0;
    }
    if (this.cap === 'butt') {
      for (let i = 1; i + 1 < n; i++) {
        const d = Math.max(
          0,
          Math.hypot(x - (points[2 * i] ?? 0), y - (points[2 * i + 1] ?? 0)) - half,
        );
        if (d < best) best = d;
      }
    }
    return best;
  }

  boundary(spacing: number, visit: (x: number, y: number) => void): void {
    const { points, half } = this;
    const n = points.length / 2;
    let first = -1;
    let last = -1;
    for (let i = 0; i + 1 < n; i++) {
      const ax = points[2 * i] ?? 0;
      const ay = points[2 * i + 1] ?? 0;
      const bx = points[2 * i + 2] ?? 0;
      const by = points[2 * i + 3] ?? 0;
      const len = Math.hypot(bx - ax, by - ay);
      if (len === 0) continue;
      if (first < 0) first = i;
      last = i;
      const nx = (-(by - ay) / len) * half;
      const ny = ((bx - ax) / len) * half;
      const steps = Math.max(1, Math.ceil(len / spacing));
      for (let k = 0; k <= steps; k++) {
        const x = ax + ((bx - ax) * k) / steps;
        const y = ay + ((by - ay) * k) / steps;
        visit(x + nx, y + ny);
        visit(x - nx, y - ny);
      }
    }
    if (first < 0) return;
    const circle = (cx: number, cy: number): void => {
      const steps = Math.max(8, Math.ceil((2 * Math.PI * half) / spacing));
      for (let k = 0; k < steps; k++) {
        const a = (2 * Math.PI * k) / steps;
        visit(cx + half * Math.cos(a), cy + half * Math.sin(a));
      }
    };
    for (let i = 1; i + 1 < n; i++) circle(points[2 * i] ?? 0, points[2 * i + 1] ?? 0);
    if (this.cap === 'round') {
      circle(points[0] ?? 0, points[1] ?? 0);
      circle(points[2 * n - 2] ?? 0, points[2 * n - 1] ?? 0);
      return;
    }
    // Butt caps: the two flat ends, across the first and the last segment.
    const capLine = (cx: number, cy: number, i: number): void => {
      const dx = (points[2 * i + 2] ?? 0) - (points[2 * i] ?? 0);
      const dy = (points[2 * i + 3] ?? 0) - (points[2 * i + 1] ?? 0);
      const len = Math.hypot(dx, dy);
      const nx = -dy / len;
      const ny = dx / len;
      const steps = Math.max(1, Math.ceil((2 * half) / spacing));
      for (let k = 0; k <= steps; k++) {
        const s = -half + (2 * half * k) / steps;
        visit(cx + nx * s, cy + ny * s);
      }
    };
    capLine(points[2 * first] ?? 0, points[2 * first + 1] ?? 0, first);
    capLine(points[2 * last + 2] ?? 0, points[2 * last + 3] ?? 0, last);
  }
}

/**
 * The Hausdorff distance of two regions measured on boundary samples `spacing` pt apart: the true distance is at most
 * this plus `spacing / 2`.
 */
export function regionDistance(a: InkRegion, b: InkRegion, spacing: number): number {
  let worst = 0;
  a.boundary(spacing, (x, y) => {
    const d = b.distance(x, y);
    if (d > worst) worst = d;
  });
  b.boundary(spacing, (x, y) => {
    const d = a.distance(x, y);
    if (d > worst) worst = d;
  });
  return worst;
}
