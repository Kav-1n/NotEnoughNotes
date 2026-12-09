/**
 * How far two ink regions lie apart (B7f): the check that a stroked centreline looks like the engine's filled outline.
 * A region is either closed polygons filled with the nonzero rule (`PolygonRegion`: the engine's outline, its traced
 * path flattened by `outlinePolygons`) or an open polyline stroked with a half-width, round joins and round or butt
 * caps (`StrokeRegion`: what a PDF `S` paints with `1 j` and `1 J` or `0 J`). `regionDistance` measures their
 * Hausdorff distance, the farthest any point of one lies from the other, on samples of both boundaries: the distance to
 * a region changes by at most the step between two samples, so along the boundaries the true distance is at most the
 * measured one plus half the spacing. The farthest point of one region from the other lies on its boundary unless the
 * other has a pocket inside it, such as a hole the engine's outline leaves (winding number 0) inside a loop tighter than
 * the half-width, which a stroke covers: that is not measured here, and the tests check the corpus on a grid as well.
 * Worker code.
 */
import { traceOutline, type Outline, type PathSink } from '@/ink';

/** A filled region of the page. */
export interface InkRegion {
  /**
   * How far (pt) the point lies from the region: 0 inside or on it. With `atMost`, a distance of at most `atMost` may
   * come back as any value up to `atMost` (a caller that only asks whether a bound is passed saves the rest).
   */
  distance(x: number, y: number, atMost?: number): number;
  /**
   * Visits points of the region that cover its whole boundary, no two neighbours along it more than `spacing` apart,
   * and stops when `visit` returns false.
   */
  boundary(spacing: number, visit: (x: number, y: number) => boolean): void;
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
  let ex = px - ax;
  let ey = py - ay;
  if (len2 > 0) {
    const t = Math.max(0, Math.min(1, (ex * dx + ey * dy) / len2));
    ex -= t * dx;
    ey -= t * dy;
  }
  // Math.sqrt, not Math.hypot: this runs for every sample of every check, and hypot is several times slower.
  return Math.sqrt(ex * ex + ey * ey);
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
    const ex = cpx - (this.x + x) / 2;
    const ey = cpy - (this.y + y) / 2;
    const dev = Math.sqrt(ex * ex + ey * ey) / 2;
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

/** Edges or segments per bounding box: queries skip the boxes that cannot matter. */
const CHUNK = 16;

/**
 * The most steps a query walks from the last nearest edge or segment while they come nearer (boundary samples arrive
 * in order along a path, so the nearest one moves a step or two at a time); a longer jump falls back to the boxes.
 */
const WALK = 2 * CHUNK;

/** How far (pt) the point lies from a box, 0 inside it. */
function boxDistance(boxes: Float64Array, c: number, x: number, y: number): number {
  const dx = Math.max(0, (boxes[c * 4] ?? 0) - x, x - (boxes[c * 4 + 2] ?? 0));
  const dy = Math.max(0, (boxes[c * 4 + 1] ?? 0) - y, y - (boxes[c * 4 + 3] ?? 0));
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Per chunk of `CHUNK` records (`stride` fields each, starting ax, ay, bx, by): minX, minY, maxX, maxY of their end
 * points, grown by `grow`.
 */
function chunkBoxes(
  records: Float64Array,
  stride: number,
  count: number,
  grow: number,
): Float64Array {
  const chunks = Math.ceil(count / CHUNK);
  const boxes = new Float64Array(chunks * 4);
  for (let c = 0; c < chunks; c++) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = c * CHUNK; i < Math.min(count, (c + 1) * CHUNK); i++) {
      const o = i * stride;
      const ax = records[o] ?? 0;
      const ay = records[o + 1] ?? 0;
      const bx = records[o + 2] ?? 0;
      const by = records[o + 3] ?? 0;
      minX = Math.min(minX, ax, bx);
      minY = Math.min(minY, ay, by);
      maxX = Math.max(maxX, ax, bx);
      maxY = Math.max(maxY, ay, by);
    }
    boxes[c * 4] = minX - grow;
    boxes[c * 4 + 1] = minY - grow;
    boxes[c * 4 + 2] = maxX + grow;
    boxes[c * 4 + 3] = maxY + grow;
  }
  return boxes;
}

/** Closed polygons (x, y pairs each) filled with the nonzero rule, as the engine fills an outline. */
export class PolygonRegion implements InkRegion {
  /** Edges: ax, ay, bx, by. */
  private readonly edges: Float64Array;
  /** Per chunk of `CHUNK` edges: minX, minY, maxX, maxY. */
  private readonly boxes: Float64Array;
  private readonly count: number;
  /** The edge nearest the last point asked about. */
  private hint = 0;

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
    this.boxes = chunkBoxes(this.edges, 4, count, 0);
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

  private edgeDistance(i: number, x: number, y: number): number {
    const { edges } = this;
    return distToSegment(
      x,
      y,
      edges[4 * i] ?? 0,
      edges[4 * i + 1] ?? 0,
      edges[4 * i + 2] ?? 0,
      edges[4 * i + 3] ?? 0,
    );
  }

  /**
   * The last nearest edge answers when it lies within `atMost`; otherwise the query walks on from it while the edges
   * come nearer (`WALK`), then searches the boxes. When the nearest edge lies within `atMost` the point's distance (0
   * inside, else that) does too, so the winding number is only counted for the points farther from every edge. Any
   * edge's distance bounds the point's from above, so stopping at one within `atMost` keeps the contract.
   */
  distance(x: number, y: number, atMost = -1): number {
    const { count, boxes } = this;
    if (count === 0) return Infinity;
    let at = this.hint;
    let best = this.edgeDistance(at, x, y);
    if (best <= atMost) return best;
    for (let k = 0, i = at + 1 === count ? 0 : at + 1; k < WALK; k++) {
      const d = this.edgeDistance(i, x, y);
      if (!(d < best)) break;
      best = d;
      at = i;
      i = i + 1 === count ? 0 : i + 1;
    }
    if (at === this.hint) {
      for (let k = 0, i = at === 0 ? count - 1 : at - 1; k < WALK; k++) {
        const d = this.edgeDistance(i, x, y);
        if (!(d < best)) break;
        best = d;
        at = i;
        i = i === 0 ? count - 1 : i - 1;
      }
    }
    const chunks = boxes.length / 4;
    for (let c = 0; c < chunks && best > atMost; c++) {
      if (boxDistance(boxes, c, x, y) >= best) continue;
      const end = Math.min(count, (c + 1) * CHUNK);
      for (let i = c * CHUNK; i < end; i++) {
        const d = this.edgeDistance(i, x, y);
        if (d < best) {
          best = d;
          at = i;
        }
      }
    }
    this.hint = at;
    if (best <= atMost) return best;
    return this.winding(x, y) !== 0 ? 0 : best;
  }

  boundary(spacing: number, visit: (x: number, y: number) => boolean): void {
    const { edges, count } = this;
    for (let i = 0; i < count; i++) {
      const ax = edges[4 * i] ?? 0;
      const ay = edges[4 * i + 1] ?? 0;
      const bx = edges[4 * i + 2] ?? 0;
      const by = edges[4 * i + 3] ?? 0;
      const n = Math.max(1, Math.ceil(Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2) / spacing));
      for (let k = 0; k < n; k++) {
        if (!visit(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n)) return;
      }
    }
  }
}

/** How a stroked line ends: a half-disk beyond each end (`1 J`) or flat across the end points (`0 J`). */
export type LineCap = 'round' | 'butt';

/** A round join's pie slice: the sector of the disk on a turn's outer side, between the two segments' outer edges. */
interface Join {
  readonly x: number;
  readonly y: number;
  /** Unit vector halving the slice. */
  readonly bx: number;
  readonly by: number;
  /** Cosine of half the slice's angle (half the turn). */
  readonly cosHalf: number;
  /** The angle (radians, as `Math.atan2` gives it) the arc starts at, and how far it turns. */
  readonly from: number;
  readonly sweep: number;
}

/** Fields per segment: ax, ay, bx, by, ux, uy (unit direction), length. */
const SEG = 7;

/**
 * An open polyline stroked `halfWidth` to each side with round joins (`1 j`), as a PDF `S` paints it: one rectangle per
 * segment, a pie slice on the outer side of every turn (the round join) and, with round caps, a half-disk beyond each
 * end. With round caps that is every point within `halfWidth` of the polyline (one capsule per segment); with butt
 * caps the slices stop at the segments' ends, so a short end segment never grows a bump past the flat cap.
 */
export class StrokeRegion implements InkRegion {
  private readonly half: number;
  private readonly cap: LineCap;
  /** The segments with a length, `SEG` fields each. */
  private readonly segs: Float64Array;
  private readonly count: number;
  /** The slice of the turn at each segment's start (from the segment before), or null. */
  private readonly joins: (Join | null)[] = [];
  /** Per chunk of `CHUNK` segments: their bounding box grown by the half-width (it holds their slices too). */
  private readonly boxes: Float64Array;
  /** The segment nearest the last point asked about. */
  private hint = 0;

  /** `points`: the polyline's x, y pairs, at least two different points. */
  constructor(points: Float64Array, halfWidth: number, cap: LineCap) {
    this.half = halfWidth;
    this.cap = cap;
    const segs: number[] = [];
    for (let i = 0; i + 1 < points.length / 2; i++) {
      const ax = points[2 * i] ?? 0;
      const ay = points[2 * i + 1] ?? 0;
      const bx = points[2 * i + 2] ?? 0;
      const by = points[2 * i + 3] ?? 0;
      const len = Math.hypot(bx - ax, by - ay);
      if (len > 0) segs.push(ax, ay, bx, by, (bx - ax) / len, (by - ay) / len, len);
    }
    this.segs = Float64Array.from(segs);
    this.count = segs.length / SEG;
    for (let s = 0; s < this.count; s++) this.joins.push(s === 0 ? null : this.join(s));
    this.boxes = chunkBoxes(this.segs, SEG, this.count, halfWidth);
  }

  /** The slice of the turn from segment `s - 1` to segment `s`, or null when they run straight on. */
  private join(s: number): Join | null {
    const { segs } = this;
    const px = segs[(s - 1) * SEG + 4] ?? 0;
    const py = segs[(s - 1) * SEG + 5] ?? 0;
    const ux = segs[s * SEG + 4] ?? 0;
    const uy = segs[s * SEG + 5] ?? 0;
    // The outer side of the turn lies along the previous direction minus the next one.
    const ox = px - ux;
    const oy = py - uy;
    const olen = Math.hypot(ox, oy);
    if (olen <= 1e-12) return null;
    const bx = ox / olen;
    const by = oy / olen;
    // The previous segment's outer edge: its normal on the side `b` points to.
    const side = -py * bx + px * by >= 0 ? 1 : -1;
    const nx = -py * side;
    const ny = px * side;
    return {
      x: segs[s * SEG] ?? 0,
      y: segs[s * SEG + 1] ?? 0,
      bx,
      by,
      cosHalf: Math.sqrt(Math.max(0, (1 + px * ux + py * uy) / 2)),
      from: Math.atan2(ny, nx),
      sweep: 2 * Math.atan2(nx * by - ny * bx, nx * bx + ny * by),
    };
  }

  /**
   * How far (pt) the point lies from segment `s`'s piece: its capsule with round caps; with butt caps its rectangle and
   * the slice of the turn at its start.
   */
  private segDistance(s: number, x: number, y: number): number {
    const { segs, half } = this;
    const o = s * SEG;
    const ax = segs[o] ?? 0;
    const ay = segs[o + 1] ?? 0;
    if (this.cap === 'round') {
      return Math.max(0, distToSegment(x, y, ax, ay, segs[o + 2] ?? 0, segs[o + 3] ?? 0) - half);
    }
    const ux = segs[o + 4] ?? 0;
    const uy = segs[o + 5] ?? 0;
    const along = (x - ax) * ux + (y - ay) * uy;
    const across = Math.abs(-(x - ax) * uy + (y - ay) * ux);
    const ex = Math.max(0, -along, along - (segs[o + 6] ?? 0));
    const ey = Math.max(0, across - half);
    let d = Math.sqrt(ex * ex + ey * ey);
    // Outside its angle a slice lies no nearer than the two rectangles' ends it joins.
    const j = this.joins[s];
    if (j) {
      const dx = x - j.x;
      const dy = y - j.y;
      const r = Math.sqrt(dx * dx + dy * dy);
      if (dx * j.bx + dy * j.by >= r * j.cosHalf - 1e-12) d = Math.min(d, Math.max(0, r - half));
    }
    return d;
  }

  /** As `PolygonRegion.distance`: the last nearest segment, a walk on from it, then the boxes. */
  distance(x: number, y: number, atMost = 0): number {
    const { count, boxes } = this;
    if (count === 0) return Infinity;
    let at = this.hint;
    let best = this.segDistance(at, x, y);
    if (best <= atMost) return best;
    for (let k = 0, s = at + 1; k < WALK && s < count; k++, s++) {
      const d = this.segDistance(s, x, y);
      if (!(d < best)) break;
      best = d;
      at = s;
    }
    if (at === this.hint) {
      for (let k = 0, s = at - 1; k < WALK && s >= 0; k++, s--) {
        const d = this.segDistance(s, x, y);
        if (!(d < best)) break;
        best = d;
        at = s;
      }
    }
    const chunks = boxes.length / 4;
    for (let c = 0; c < chunks && best > atMost; c++) {
      if (boxDistance(boxes, c, x, y) >= best) continue;
      const end = Math.min(count, (c + 1) * CHUNK);
      for (let s = c * CHUNK; s < end; s++) {
        const d = this.segDistance(s, x, y);
        if (d < best) {
          best = d;
          at = s;
        }
      }
    }
    this.hint = at;
    return best;
  }

  /**
   * The offset lines of every segment, the arcs of the joins and the ends: the two half-disks (whole circles) with
   * round caps; with butt caps the stroke's two flat caps and the flat end of a segment at a joint where the turn
   * carries it past the neighbouring segment's far end (a short segment at a sharp turn can uncover it). Any other flat
   * end at a joint lies inside the stroke: its half on the inner side of the turn within the neighbour's rectangle, its
   * outer half along the edge of the join's slice. A point of the boundary lies `halfWidth` from the polyline, beside a
   * segment or around a point, and around an inner point only on the outer side of its turn.
   */
  boundary(spacing: number, visit: (x: number, y: number) => boolean): void {
    const { segs, half, count } = this;
    if (count === 0) return;
    const steps = (length: number): number => Math.max(1, Math.ceil(length / spacing));
    for (const side of [1, -1]) {
      for (let s = 0; s < count; s++) {
        const o = s * SEG;
        const ax = segs[o] ?? 0;
        const ay = segs[o + 1] ?? 0;
        const nx = -(segs[o + 5] ?? 0) * half * side;
        const ny = (segs[o + 4] ?? 0) * half * side;
        const dx = (segs[o + 2] ?? 0) - ax;
        const dy = (segs[o + 3] ?? 0) - ay;
        const along = steps(segs[o + 6] ?? 0);
        for (let k = 0; k <= along; k++) {
          if (!visit(ax + (dx * k) / along + nx, ay + (dy * k) / along + ny)) return;
        }
      }
    }
    for (const j of this.joins) {
      if (!j) continue;
      const arc = steps(Math.abs(j.sweep) * half);
      for (let k = 0; k <= arc; k++) {
        const a = j.from + (j.sweep * k) / arc;
        if (!visit(j.x + half * Math.cos(a), j.y + half * Math.sin(a))) return;
      }
    }
    if (this.cap === 'round') {
      const around = Math.max(8, steps(2 * Math.PI * half));
      for (const [cx, cy] of [
        [segs[0] ?? 0, segs[1] ?? 0],
        [segs[(count - 1) * SEG + 2] ?? 0, segs[(count - 1) * SEG + 3] ?? 0],
      ] as const) {
        for (let k = 0; k < around; k++) {
          const a = (2 * Math.PI * k) / around;
          if (!visit(cx + half * Math.cos(a), cy + half * Math.sin(a))) return;
        }
      }
      return;
    }
    const across = steps(2 * half);
    for (let s = 0; s < count; s++) {
      const o = s * SEG;
      const ux = segs[o + 4] ?? 0;
      const uy = segs[o + 5] ?? 0;
      for (const e of [0, 2]) {
        // The end's inner half reaches `halfWidth · |sin turn|` along the neighbour.
        const n = e === 0 ? s - 1 : s + 1;
        if (n >= 0 && n < count) {
          const sin = ux * (segs[n * SEG + 5] ?? 0) - uy * (segs[n * SEG + 4] ?? 0);
          if (half * Math.abs(sin) < (segs[n * SEG + 6] ?? 0)) continue;
        }
        const cx = segs[o + e] ?? 0;
        const cy = segs[o + e + 1] ?? 0;
        for (let k = 0; k <= across; k++) {
          const t = -half + (2 * half * k) / across;
          if (!visit(cx - uy * t, cy + ux * t)) return;
        }
      }
    }
  }
}

/**
 * The Hausdorff distance of two regions measured on boundary samples `spacing` pt apart: the true distance is at most
 * this plus `spacing / 2` (but see the header on pockets). Stops once it exceeds `limit`, returning a value above it.
 * `within`: a distance of at most `within` may come back as any value up to it, which saves a check that only asks
 * whether the distance exceeds `within` most of its work; with the default 0 the result is exact. Each sample only
 * needs to be measured as far as the largest distance found so far, so the maximum stays exact either way.
 */
export function regionDistance(
  a: InkRegion,
  b: InkRegion,
  spacing: number,
  limit = Infinity,
  within = 0,
): number {
  let worst = 0;
  const towards =
    (other: InkRegion) =>
    (x: number, y: number): boolean => {
      const d = other.distance(x, y, Math.max(worst, within));
      if (d > worst) worst = d;
      return worst <= limit;
    };
  a.boundary(spacing, towards(b));
  if (worst <= limit) b.boundary(spacing, towards(a));
  return worst;
}
