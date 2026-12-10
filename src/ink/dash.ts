/**
 * Dashed and dotted lines (C6 item 6; ADR-0002 §7 as amended). Pure. A ballpoint or fineliner stroke whose style
 * has `dashed` (or flag bit 8, `dotted`, which wins) draws as one contour per dash or dot, cut from its filtered
 * centreline (`strokeSpine`) with the spine's half-width, so dashes follow pressure and a dot is a disc of the local
 * half-width. Freehand patterns start at the first sample and are never refitted while the stroke grows (the live
 * builder settles each dash once, E4); a snapped shape fits every edge to whole periods with a dash or dot centred on
 * each corner (`shapeVertices`), an ellipse whole periods round its perimeter. Every contour is wound the same way,
 * so overlaps (a scaled-down pattern on a tiny shape, a dash that crosses itself) fill under the nonzero rule. A
 * dashed stroke no longer than its first dash is all ink and draws its solid outline, so a dashed tap is the solid
 * dot (`allInk`). Hit tests keep the solid outline; pieces of a precise erase restart the pattern. A dashed or dotted
 * arrow draws each head whole, as one contour (`styledOutline`, C6b T14m).
 *
 * This geometry loads in its own chunk: at runtime only `dashKit.ts` imports it (C6 split); the light line style
 * helpers live in `lineStyle.ts` and are re-exported here for callers that load this file directly (the E2E support).
 */
import { invariant } from '@/lib/pure/assert';
import { union, type Rect } from '@/lib/pure/geometry';
import {
  outlineStroke,
  strokeSpine,
  SUPPORTED_ALGORITHM_VERSIONS,
  vertexBounds,
  type Outline,
} from './outline';
import { needsArrowKit } from './dashHeads';
import { lineStyleOf } from './lineStyle';
import { shapeVertices } from './shapes';
// The arrow kit's loader only (light); the arrow geometry stays in its own chunk (C3 ruling 3, C6b T14m).
import { arrowKit } from './shapes/arrowKit';
import { SHAPE_KIND, type StrokeData } from './types';

export { isDashable, lineStyleOf, withLineStyle, type LineStyle } from './lineStyle';

/**
 * The dash pattern, in pt of the style width `w` (C6 ruling 5): a visible dash of `max(4w, 4)` (round caps
 * included), a visible gap of `max(2w, 2.5)`, a dot pitch (centre to centre) of `max(2w, w + 2)`; round caps and
 * round dots. It lives here, in the dash chunk, because only this geometry reads it (C6 split).
 */
export const DASH_CONFIG = Object.freeze({
  dashPerWidth: 4,
  dashMin: 4,
  gapPerWidth: 2,
  gapMin: 2.5,
  dotPitchPerWidth: 2,
  dotPitchPlus: 2,
  cap: 'round',
  dot: 'round',
} as const);

/** Segments per round cap (half circle), as the solid outline's corner caps; a dot has twice as many. */
const CAP_SEGMENTS = 13;
/** Interior turns above this angle (radians) get a round join on the outer side. */
const JOIN_ANGLE = 0.3;
/** Consecutive centreline points closer than this (pt) count as one. */
const SAME_POINT = 1e-9;

const CAP_COS = new Float64Array(CAP_SEGMENTS + 1);
const CAP_SIN = new Float64Array(CAP_SEGMENTS + 1);
for (let k = 0; k <= CAP_SEGMENTS; k++) {
  CAP_COS[k] = Math.cos((Math.PI * k) / CAP_SEGMENTS);
  CAP_SIN[k] = Math.sin((Math.PI * k) / CAP_SEGMENTS);
}

/** A dot's unit vertices, clockwise from +x: `disc` reads them instead of calling `Math.cos` and `Math.sin` per dot. */
const DISC_SEGMENTS = CAP_SEGMENTS * 2;
const DISC_COS = new Float64Array(DISC_SEGMENTS);
const DISC_SIN = new Float64Array(DISC_SEGMENTS);
for (let k = 0; k < DISC_SEGMENTS; k++) {
  const phi = (-2 * Math.PI * k) / DISC_SEGMENTS;
  DISC_COS[k] = Math.cos(phi);
  DISC_SIN[k] = Math.sin(phi);
}

const EMPTY: Outline = Object.freeze({
  points: new Float64Array(0),
  contours: new Uint32Array(0),
});

/** Pattern lengths along the spine for width `w`: dash and gap between cap centres, the period and the dot pitch. */
export interface DashLengths {
  readonly dash: number;
  readonly gap: number;
  readonly period: number;
  readonly pitch: number;
}

/** The spine pattern of width `w`: the visible dash minus its two caps, the visible gap plus them. */
export function dashLengths(w: number): DashLengths {
  const c = DASH_CONFIG;
  const visibleDash = Math.max(c.dashPerWidth * w, c.dashMin);
  const visibleGap = Math.max(c.gapPerWidth * w, c.gapMin);
  const dash = visibleDash - w;
  const gap = visibleGap + w;
  return {
    dash,
    gap,
    period: dash + gap,
    pitch: Math.max(c.dotPitchPerWidth * w, w + c.dotPitchPlus),
  };
}

/** A deduplicated centreline: kept points, their half-widths and cumulative arc length. */
export interface DashSpine {
  readonly n: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly r: Float64Array;
  readonly s: Float64Array;
}

/** Cumulative arc length of point `k` from point `k - 1` (shared by the batch and the live builder, E1). */
function step(x: Float64Array, y: Float64Array, k: number): number {
  const dx = (x[k - 1] ?? 0) - (x[k] ?? 0);
  const dy = (y[k - 1] ?? 0) - (y[k] ?? 0);
  return Math.sqrt(dx * dx + dy * dy);
}

/** The stroke's spine with repeated positions merged (the core's kept points). */
export function dashSpine(stroke: StrokeData): DashSpine {
  const sp = strokeSpine(stroke);
  const total = sp.x.length;
  const x = new Float64Array(total);
  const y = new Float64Array(total);
  const r = new Float64Array(total);
  const s = new Float64Array(total);
  let n = 0;
  for (let i = 0; i < total; i++) {
    const px = sp.x[i] ?? 0;
    const py = sp.y[i] ?? 0;
    if (n > 0 && px === x[n - 1] && py === y[n - 1]) {
      r[n - 1] = sp.halfWidth[i] ?? 0;
      continue;
    }
    x[n] = px;
    y[n] = py;
    r[n] = sp.halfWidth[i] ?? 0;
    s[n] = n === 0 ? 0 : (s[n - 1] ?? 0) + step(x, y, n);
    n++;
  }
  return { n, x, y, r, s };
}

/**
 * One mark of a pattern in spine arc length: a dash `[a, b]` (a dot when `dot`, at `a === b`). On a closed shape the
 * corner dash at the first vertex starts before 0 (`a < 0` wraps round to the end of the spine).
 */
export interface DashMark {
  readonly a: number;
  readonly b: number;
  readonly dot: boolean;
}

/** The freehand pattern of a spine `length` pt long: marks from the first sample, the last one clipped. */
export function freehandMarks(lengths: DashLengths, dotted: boolean, length: number): DashMark[] {
  const marks: DashMark[] = [];
  if (dotted) {
    for (let j = 0; j * lengths.pitch <= length; j++) {
      const c = j * lengths.pitch;
      marks.push({ a: c, b: c, dot: true });
    }
    return marks;
  }
  for (let j = 0; j * lengths.period <= length; j++) {
    const a = j * lengths.period;
    marks.push({ a, b: Math.min(a + lengths.dash, length), dot: false });
  }
  return marks;
}

/**
 * The pattern of a snapped shape whose spine is `length` pt long: each edge of `vertices` (closed kinds repeat the
 * first vertex) holds whole periods, scaled to fit, with a dash or dot centred on every corner and full dashes at
 * the open ends of a line or polyline; an ellipse holds whole periods round its perimeter.
 */
export function shapeMarks(
  lengths: DashLengths,
  dotted: boolean,
  length: number,
  kind: number,
  vertices: readonly { readonly x: number; readonly y: number }[],
): DashMark[] {
  const marks: DashMark[] = [];
  if (kind === SHAPE_KIND.ellipse) {
    const unit = dotted ? lengths.pitch : lengths.period;
    const k = Math.max(1, Math.round(length / unit));
    const scale = length / (k * unit);
    for (let j = 0; j < k; j++) {
      const a = (j * length) / k;
      marks.push(dotted ? { a, b: a, dot: true } : { a, b: a + lengths.dash * scale, dot: false });
    }
    return marks;
  }
  const closed = kind !== SHAPE_KIND.line && kind !== SHAPE_KIND.polyline;
  const corner = vertexArcs(vertices, length).spine;
  const m = corner.length - 1;
  if (dotted) {
    for (let i = 0; i < m; i++) {
      const c0 = corner[i] ?? 0;
      const e = (corner[i + 1] ?? 0) - c0;
      const k = Math.max(1, Math.round(e / lengths.pitch));
      for (let t = 0; t < k; t++) {
        const c = c0 + (t * e) / k;
        marks.push({ a: c, b: c, dot: true });
      }
    }
    if (!closed) marks.push({ a: length, b: length, dot: true });
    return marks;
  }
  // Per edge: the dash scale and the half dash at each end (a full dash at an open end).
  const half: number[] = [];
  const scaled: { dash: number; gap: number; k: number; startPart: number }[] = [];
  for (let i = 0; i < m; i++) {
    const e = (corner[i + 1] ?? 0) - (corner[i] ?? 0);
    const startOpen = !closed && i === 0;
    const endOpen = !closed && i === m - 1;
    const extra = (startOpen ? 0.5 : 0) + (endOpen ? 0.5 : 0);
    const k = Math.max(1, Math.round((e - extra * lengths.dash) / lengths.period));
    const sigma = e / (k * lengths.period + extra * lengths.dash);
    const dash = lengths.dash * sigma;
    scaled.push({ dash, gap: lengths.gap * sigma, k, startPart: startOpen ? dash : dash / 2 });
    half.push(dash / 2);
  }
  for (let i = 0; i < m; i++) {
    const c0 = corner[i] ?? 0;
    const c1 = corner[i + 1] ?? 0;
    const edge = scaled[i];
    if (edge === undefined) continue;
    // The mark at the edge's start: the open end's full dash, or the corner dash shared with the previous edge.
    if (!closed && i === 0) {
      marks.push({ a: c0, b: c0 + edge.dash, dot: false });
    } else if (i > 0) {
      marks.push({ a: c0 - (half[i - 1] ?? 0), b: c0 + (half[i] ?? 0), dot: false });
    } else {
      marks.push({ a: -(half[m - 1] ?? 0), b: half[0] ?? 0, dot: false });
    }
    let x = c0 + edge.startPart;
    for (let t = 1; t < edge.k; t++) {
      x += edge.gap;
      marks.push({ a: x, b: x + edge.dash, dot: false });
      x += edge.dash;
    }
    if (!closed && i === m - 1) {
      marks.push({ a: c1 - edge.dash, b: c1, dot: false });
    }
  }
  return marks;
}

// region C6b
/** Cumulative arc length at each vertex of a fit: along the fit itself, and along a spine `length` pt long. */
interface VertexArcs {
  readonly fit: readonly number[];
  readonly spine: readonly number[];
}

/**
 * The vertices' arc lengths along the fit and on the spine, the corners `shapeMarks` cuts at. The spine follows the
 * fit up to the position grid, so fit arc length maps onto the spine's by one scale; the last vertex is the spine's
 * end. `fit` sums the edges as `arrowHeadRanges` does, so a head's ends land exactly on these corners.
 */
function vertexArcs(
  vertices: readonly { readonly x: number; readonly y: number }[],
  length: number,
): VertexArcs {
  const edges: number[] = [];
  const fit: number[] = [0];
  for (let i = 1; i < vertices.length; i++) {
    const p = vertices[i - 1];
    const q = vertices[i];
    const e = p !== undefined && q !== undefined ? Math.hypot(q.x - p.x, q.y - p.y) : 0;
    edges.push(e);
    fit.push((fit[i - 1] ?? 0) + e);
  }
  const m = edges.length;
  const fitLength = fit[m] ?? 0;
  const kappa = fitLength > 0 ? length / fitLength : 0;
  const spine: number[] = [0];
  for (let i = 0; i < m; i++) spine.push((spine[i] ?? 0) + (edges[i] ?? 0) * kappa);
  spine[m] = length;
  return { fit, spine };
}

/**
 * Arc length `v` along the fit, on the spine: linear between vertices and exact at each vertex, clamped to the
 * spine's ends. NaN stays NaN (`withSolid` drops it).
 */
function fitToSpine(v: number, arcs: VertexArcs): number {
  const { fit, spine } = arcs;
  const last = fit.length - 1;
  if (Number.isNaN(v) || last < 1) return v;
  if (v <= 0) return spine[0] ?? 0;
  if (v >= (fit[last] ?? 0)) return spine[last] ?? 0;
  let i = 0;
  while (i < last - 1 && (fit[i + 1] ?? 0) <= v) i++;
  const f0 = fit[i] ?? 0;
  const f1 = fit[i + 1] ?? f0;
  const s0 = spine[i] ?? 0;
  const s1 = spine[i + 1] ?? s0;
  return f1 > f0 ? s0 + ((v - f0) * (s1 - s0)) / (f1 - f0) : s0;
}
// endregion C6b

/** Merges whole `solid` spans into the marks: dashes they meet join them, dots inside them go. */
function withSolid(marks: DashMark[], solid: readonly (readonly [number, number])[]): DashMark[] {
  const spans = solid
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b >= a)
    .map(([a, b]) => ({ a, b }))
    .sort((p, q) => p.a - q.a);
  if (spans.length === 0) return marks;
  const inSpan = (c: number): boolean => spans.some((sp) => c >= sp.a && c <= sp.b);
  const out: DashMark[] = [];
  const all: DashMark[] = [];
  for (const mk of marks) {
    if (mk.a < 0) {
      out.push(mk);
    } else if (mk.dot) {
      if (!inSpan(mk.a)) all.push(mk);
    } else {
      all.push(mk);
    }
  }
  for (const sp of spans) all.push({ a: sp.a, b: sp.b, dot: false });
  all.sort((p, q) => p.a - q.a);
  for (const mk of all) {
    const last = out[out.length - 1];
    if (last !== undefined && !last.dot && !mk.dot && last.a >= 0 && mk.a <= last.b) {
      out[out.length - 1] = { a: last.a, b: Math.max(last.b, mk.b), dot: false };
    } else {
      out.push(mk);
    }
  }
  return out;
}

/** A growable list of x, y pairs plus contour starts (vertex indices). */
export class OutlineBuffer {
  points = new Float64Array(256);
  length = 0;
  contours: number[] = [];

  push(x: number, y: number): void {
    if (this.length + 2 > this.points.length) {
      const next = new Float64Array(this.points.length * 2);
      next.set(this.points);
      this.points = next;
    }
    this.points[this.length] = x;
    this.points[this.length + 1] = y;
    this.length += 2;
  }

  begin(): void {
    this.contours.push(this.length / 2);
  }

  clear(): void {
    this.length = 0;
    this.contours = [];
  }
}

/** Centreline scratch: x, y, r triples. */
class Centreline {
  v = new Float64Array(96);
  n = 0;

  push(x: number, y: number, r: number): void {
    const last = this.n * 3;
    if (
      this.n > 0 &&
      Math.abs((this.v[last - 3] ?? 0) - x) <= SAME_POINT &&
      Math.abs((this.v[last - 2] ?? 0) - y) <= SAME_POINT
    ) {
      this.v[last - 1] = Math.max(this.v[last - 1] ?? 0, r);
      return;
    }
    if (last + 3 > this.v.length) {
      const next = new Float64Array(this.v.length * 2);
      next.set(this.v);
      this.v = next;
    }
    this.v[last] = x;
    this.v[last + 1] = y;
    this.v[last + 2] = r;
    this.n++;
  }
}

/** Index of the segment `[k, k + 1]` holding arc length `at`: the largest `k ≥ from` with `s[k] ≤ at`, capped. */
function segmentAt(sp: DashSpine, at: number, from: number, n: number): number {
  let k = from;
  while (k < n - 2 && (sp.s[k + 1] ?? 0) <= at) k++;
  return k;
}

function pushAt(sp: DashSpine, k: number, at: number, cl: Centreline): void {
  const s0 = sp.s[k] ?? 0;
  const s1 = sp.s[k + 1] ?? s0;
  const t = s1 > s0 ? Math.min(1, Math.max(0, (at - s0) / (s1 - s0))) : 0;
  const x0 = sp.x[k] ?? 0;
  const y0 = sp.y[k] ?? 0;
  const r0 = sp.r[k] ?? 0;
  cl.push(
    x0 + t * ((sp.x[k + 1] ?? x0) - x0),
    y0 + t * ((sp.y[k + 1] ?? y0) - y0),
    r0 + t * ((sp.r[k + 1] ?? r0) - r0),
  );
}

/**
 * Appends the centreline of `[a, b]` (0 ≤ a ≤ b ≤ length) on the first `n` spine points to `cl`, starting the segment
 * search at `from`; returns the segment of `a` (the next search start).
 */
function collect(
  sp: DashSpine,
  n: number,
  a: number,
  b: number,
  from: number,
  cl: Centreline,
  first: boolean,
): number {
  if (n === 1) {
    cl.push(sp.x[0] ?? 0, sp.y[0] ?? 0, sp.r[0] ?? 0);
    return 0;
  }
  const seg = segmentAt(sp, a, from, n);
  if (first) pushAt(sp, seg, a, cl);
  let k = seg + 1;
  while (k < n - 1 && (sp.s[k] ?? 0) < b) {
    if ((sp.s[k] ?? 0) > a) cl.push(sp.x[k] ?? 0, sp.y[k] ?? 0, sp.r[k] ?? 0);
    k++;
  }
  pushAt(sp, k - 1, b, cl);
  return seg;
}

/** A disc of radius `r` at (x, y), wound like the dash contours. */
function disc(out: OutlineBuffer, x: number, y: number, r: number): void {
  out.begin();
  for (let k = 0; k < DISC_SEGMENTS; k++) {
    out.push(x + r * (DISC_COS[k] ?? 0), y + r * (DISC_SIN[k] ?? 0));
  }
}

/**
 * Pushes the outer arc of a join at (cx, cy) from unit normal (ax, ay) to (bx, by), radius r. An exact fold (`b` is
 * `-a`, as at an arrow's barb end, whose centreline turns straight back) turns round the front, through the incoming
 * direction (`a` is its left normal): both sides of a fold are outer, and `atan2(+0, -1)` would go round the back
 * and cut a notch into the cap (C6b).
 */
function arc(
  out: OutlineBuffer,
  cx: number,
  cy: number,
  r: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): void {
  const sin = ax * by - ay * bx;
  const cos = ax * bx + ay * by;
  const phi = sin === 0 && cos < 0 ? -Math.PI : Math.atan2(sin, cos);
  const k = Math.max(1, Math.ceil((Math.abs(phi) * CAP_SEGMENTS) / Math.PI));
  const c = Math.cos(phi / k);
  const s = Math.sin(phi / k);
  let nx = ax;
  let ny = ay;
  out.push(cx + r * nx, cy + r * ny);
  for (let t = 1; t <= k; t++) {
    const tx = nx * c - ny * s;
    ny = nx * s + ny * c;
    nx = tx;
    out.push(cx + r * nx, cy + r * ny);
  }
}

/** One side's offset at interior centreline point `j` (going from direction u to v, normals of sign `side`). */
function joint(
  out: OutlineBuffer,
  cx: number,
  cy: number,
  r: number,
  ux: number,
  uy: number,
  vx: number,
  vy: number,
  side: number,
): void {
  const cross = ux * vy - uy * vx;
  const dot = ux * vx + uy * vy;
  const ax = -uy * side;
  const ay = ux * side;
  const bx = -vy * side;
  const by = vx * side;
  if (Math.atan2(Math.abs(cross), dot) <= JOIN_ANGLE) {
    const mx = ax + bx;
    const my = ay + by;
    const len = Math.sqrt(mx * mx + my * my);
    if (len > 0) {
      out.push(cx + (r * mx) / len, cy + (r * my) / len);
      return;
    }
  }
  // The side is inner when the turn rotates the direction towards its normal.
  if (cross * side > 0) {
    out.push(cx + r * ax, cy + r * ay);
    out.push(cx + r * bx, cy + r * by);
  } else {
    arc(out, cx, cy, r, ax, ay, bx, by);
  }
}

/** Offsets a centreline into one closed contour: left side, end cap, right side back, start cap. */
function contour(cl: Centreline, out: OutlineBuffer): void {
  const v = cl.v;
  const m = cl.n;
  if (m === 0) return;
  if (m === 1) {
    disc(out, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
    return;
  }
  out.begin();
  const dir = (j: number): [number, number] => {
    const dx = (v[(j + 1) * 3] ?? 0) - (v[j * 3] ?? 0);
    const dy = (v[(j + 1) * 3 + 1] ?? 0) - (v[j * 3 + 1] ?? 0);
    const len = Math.sqrt(dx * dx + dy * dy);
    return len > 0 ? [dx / len, dy / len] : [1, 0];
  };
  const [u0x, u0y] = dir(0);
  const x0 = v[0] ?? 0;
  const y0 = v[1] ?? 0;
  const r0 = v[2] ?? 0;
  // Left side, forward (normal (-uy, ux)).
  out.push(x0 - r0 * u0y, y0 + r0 * u0x);
  let [ux, uy] = [u0x, u0y];
  for (let j = 1; j < m - 1; j++) {
    const [vx, vy] = dir(j);
    joint(out, v[j * 3] ?? 0, v[j * 3 + 1] ?? 0, v[j * 3 + 2] ?? 0, ux, uy, vx, vy, 1);
    ux = vx;
    uy = vy;
  }
  const xe = v[(m - 1) * 3] ?? 0;
  const ye = v[(m - 1) * 3 + 1] ?? 0;
  const re = v[(m - 1) * 3 + 2] ?? 0;
  // End cap: from the left normal round the front to the right normal.
  const nx = -uy;
  const ny = ux;
  for (let k = 0; k <= CAP_SEGMENTS; k++) {
    const c = CAP_COS[k] ?? 0;
    const s = CAP_SIN[k] ?? 0;
    out.push(xe + re * (c * nx + s * ux), ye + re * (c * ny + s * uy));
  }
  // Right side, backward: directions reversed, normals of the reversed direction.
  for (let j = m - 2; j >= 1; j--) {
    const [px, py] = dir(j - 1);
    const [qx, qy] = dir(j);
    joint(out, v[j * 3] ?? 0, v[j * 3 + 1] ?? 0, v[j * 3 + 2] ?? 0, -qx, -qy, -px, -py, 1);
  }
  // Start cap: from the right normal round the back to the left normal (the contour's first vertex).
  const sx = -u0y;
  const sy = u0x;
  for (let k = 0; k < CAP_SEGMENTS; k++) {
    const c = CAP_COS[k] ?? 0;
    const s = CAP_SIN[k] ?? 0;
    out.push(x0 + r0 * (-c * sx - s * u0x), y0 + r0 * (-c * sy - s * u0y));
  }
}

const scratch = new Centreline();

/**
 * Appends the contour of `mark` on the first `n` points of `sp` (arc length `length`, `closed` for a wrapping
 * shape); returns the next segment search start.
 */
export function emitMark(
  sp: DashSpine,
  n: number,
  length: number,
  mark: DashMark,
  from: number,
  out: OutlineBuffer,
): number {
  scratch.n = 0;
  if (n === 0) return from;
  if (mark.dot) {
    const seg = segmentAt(sp, mark.a, from, n);
    if (n === 1) {
      disc(out, sp.x[0] ?? 0, sp.y[0] ?? 0, sp.r[0] ?? 0);
      return 0;
    }
    pushAt(sp, seg, mark.a, scratch);
    const v = scratch.v;
    disc(out, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
    return seg;
  }
  if (mark.a < 0) {
    collect(sp, n, length + mark.a, length, 0, scratch, true);
    collect(sp, n, 0, mark.b, 0, scratch, false);
    contour(scratch, out);
    return from;
  }
  const seg = collect(sp, n, mark.a, mark.b, from, scratch, true);
  contour(scratch, out);
  return seg;
}

/**
 * True when a stroke of spine `length` pt fits in its first dash: the whole stroke is ink, so it draws its solid
 * outline (the core draws a very short stroke as one dot, which a dash cut along the spine would outgrow). Dots never.
 */
function allInk(lengths: DashLengths, dotted: boolean, length: number): boolean {
  return !dotted && length <= lengths.dash;
}

// region C6b
/**
 * The marks of a stroke: its fit's pattern when it has a valid fit, else the freehand pattern; `solid` spans (along
 * the fit when there is one, else along the spine) merge in whole.
 */
function strokeMarks(
  stroke: StrokeData,
  dotted: boolean,
  length: number,
  solid?: readonly (readonly [number, number])[],
): DashMark[] {
  const lengths = dashLengths(stroke.style.width);
  const fit = stroke.shape;
  if (fit !== undefined) {
    const vs = shapeVertices(fit);
    if (vs.length >= 2) {
      const marks = shapeMarks(lengths, dotted, length, fit.kind, vs);
      if (solid === undefined) return marks;
      const arcs = vertexArcs(vs, length);
      return withSolid(
        marks,
        solid.map(([a, b]) => [fitToSpine(a, arcs), fitToSpine(b, arcs)] as const),
      );
    }
  }
  const marks = freehandMarks(lengths, dotted, length);
  return solid === undefined ? marks : withSolid(marks, solid);
}
// endregion C6b

/** Options of `dashOutline`. */
export interface DashOptions {
  /**
   * Arc-length spans `[start, end]` that draw whole (C3's arrow heads, `arrowHeadRanges`): pt along the stroke's fit
   * (`shapeVertices(stroke.shape)`) when it has one, mapped onto the spine at the pattern's corners, else pt along
   * the spine.
   */
  readonly solid?: readonly (readonly [number, number])[];
}

/**
 * The dashed or dotted outline of a stroke (its own line style; a solid or non-dashable stroke gets `outlineStroke`):
 * one contour per dash or dot, cut from `strokeSpine` with its half-width. Throws on a malformed stroke or an
 * unsupported `algorithmVersion`.
 */
export function dashOutline(stroke: StrokeData, options?: DashOptions): Outline {
  const style = lineStyleOf(stroke);
  if (style === 'solid') {
    return outlineStroke(stroke);
  }
  invariant(
    SUPPORTED_ALGORITHM_VERSIONS.includes(stroke.algorithmVersion),
    'unsupported algorithmVersion',
  );
  const sp = dashSpine(stroke);
  if (sp.n === 0) return EMPTY;
  const length = sp.s[sp.n - 1] ?? 0;
  if (allInk(dashLengths(stroke.style.width), style === 'dotted', length)) {
    return outlineStroke(stroke);
  }
  const marks = strokeMarks(stroke, style === 'dotted', length, options?.solid);
  const out = new OutlineBuffer();
  let from = 0;
  for (const mark of marks) from = emitMark(sp, sp.n, length, mark, from, out);
  return { points: out.points.slice(0, out.length), contours: Uint32Array.from(out.contours) };
}

/**
 * The outline a stroke draws with: `dashOutline` for a dashed or dotted stroke, else `outlineStroke`. A dashed or
 * dotted arrow draws its heads whole (C6b T14m): one contour per head, from the arrow kit's `arrowHeadRanges`. Until
 * the arrow kit loads (`arrowKit()` is null) its heads draw dashed; see `dashHeads.ts` for who waits and who redraws.
 */
export function styledOutline(stroke: StrokeData): Outline {
  if (lineStyleOf(stroke) === 'solid') return outlineStroke(stroke);
  const fit = stroke.shape;
  const heads =
    fit !== undefined && needsArrowKit(stroke) ? (arrowKit()?.arrowHeadRanges(fit) ?? []) : [];
  return dashOutline(stroke, heads.length > 0 ? { solid: heads } : undefined);
}

/** The kept points of a live core (`InkCore`): positions and cumulative arc length of the first `K`. */
export interface DashSpineSource {
  readonly K: number;
  readonly kx: Float64Array;
  readonly ky: Float64Array;
  readonly krun: Float64Array;
}

/**
 * The live freehand pattern of a growing stroke (C6 item 7). A mark settles once it ends before the second-to-last
 * real kept point, whose half-width and position never change again; its contour is emitted once, with the same
 * arithmetic as `dashOutline`, so each settled contour equals the batch's bit for bit. Each frame re-cuts only the
 * marks after them (the tail, up to the predicted end). A frame lists the odd marks newest first, then the even
 * marks in order, then the tail, so both neighbours of the tail in the cyclic vertex order are recent marks: a change
 * never touches the start of the stroke, whichever way a reader walks the vertices (E4).
 *
 * A frame's outline views the stream's own buffer and stays valid until its next frame (the wet layer draws each
 * frame at once and keeps only the latest): a move copies only the tail and the marks it settles, never the
 * settled outline (C6 review, major 3).
 */
export interface DashStream {
  /** Forgets everything (the builder rebuilt its core). */
  reset(): void;
  /**
   * The outline of `src`'s kept points, of which the first `realK` are stored (the rest predicted). While the spine
   * fits in the first dash the stroke draws `solid()`, as `dashOutline` draws a stroke that short (a dashed tap is
   * the dot); leaving or entering that state reports everything it replaces.
   */
  frame(
    src: DashSpineSource,
    realK: number,
    radius: (k: number) => number,
    solid: () => Outline,
  ): Outline;
  /** The union of outline changes since the previous call, or null. */
  takeDirty(): Rect | null;
}

function unionOrNull(a: Rect | null, b: Rect | null): Rect | null {
  if (a === null) return b;
  if (b === null) return a;
  return union(a, b);
}

/** True when the first `aLength` values of `a` equal the first `length` of `b` (`Object.is`). */
function sameValues(a: Float64Array, aLength: number, b: Float64Array, length: number): boolean {
  if (aLength !== length) return false;
  for (let i = 0; i < length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

/** A live pattern for a dashable stroke of style width `width` (dots when `dotted`). */
export function createDashStream(width: number, dotted: boolean): DashStream {
  const lengths = dashLengths(width);
  const unit = dotted ? lengths.pitch : lengths.period;
  // The settled marks fill `arena[lo, hi)`: each odd one goes in front of `lo` (so they run newest first) and each
  // even one after `hi`; a frame writes the tail at `hi` and returns a view of `arena[lo, hi + tail)`. Contour
  // starts are kept as arena offsets from `mid` (odd ones in settle order), so growing the arena moves no number.
  let arena = new Float64Array(1024);
  let mid = 512;
  let lo = mid;
  let hi = mid;
  const oddStarts: number[] = [];
  const evenStarts: number[] = [];
  const cut = new OutlineBuffer();
  const tail = new OutlineBuffer();
  // The tail on show (its first `shownLength` values), kept in one reused buffer: a move allocates no copy of it.
  let shownTail = new Float64Array(256);
  let shownLength = 0;
  // The bounds of the solid outline on show while the stroke fits in its first dash, else null.
  let solidShown: Rect | null = null;
  let radii = new Float64Array(256);
  let radiiFinal = 0;
  let next = 0;
  let seg = 0;
  let lastEven: Rect | null = null;
  let lastOdd: Rect | null = null;
  let settledBounds: Rect | null = null;
  let tailBounds: Rect | null = null;
  let dirty: Rect | null = null;

  // One mark object, rewritten for each cut (`emitMark` keeps no reference), so a move allocates no marks.
  const mark = { a: 0, b: 0, dot: dotted };
  const markAt = (j: number, length: number): DashMark => {
    mark.a = j * unit;
    mark.b = dotted ? mark.a : Math.min(mark.a + lengths.dash, length);
    return mark;
  };

  /** Makes room for `before` values in front of `lo` and `after` values behind `hi`. */
  function room(before: number, after: number): void {
    if (lo >= before && hi + after <= arena.length) return;
    const used = hi - lo;
    const size = Math.max(arena.length * 2, (used + before + after) * 2 + 8);
    // An even start keeps every x, y pair aligned.
    const at = Math.floor((size - used) / 4) * 2;
    const grown = new Float64Array(size);
    grown.set(arena.subarray(lo, hi), at);
    mid += at - lo;
    hi += at - lo;
    lo = at;
    arena = grown;
  }

  function reset(): void {
    dirty = unionOrNull(dirty, unionOrNull(settledBounds, tailBounds));
    lo = mid;
    hi = mid;
    oddStarts.length = 0;
    evenStarts.length = 0;
    shownLength = 0;
    radiiFinal = 0;
    next = 0;
    seg = 0;
    lastEven = null;
    lastOdd = null;
    settledBounds = null;
    tailBounds = null;
  }

  return {
    reset,
    frame(src, realK, radius, solid) {
      const n = src.K;
      const length = n > 0 ? (src.krun[n - 1] ?? 0) : 0;
      if (allInk(lengths, dotted, length)) {
        // Entering the solid state: `reset` reports every contour of the pattern on show.
        if (solidShown === null) reset();
        const out = solid();
        const b = vertexBounds(out.points, 0, out.points.length / 2);
        dirty = unionOrNull(dirty, unionOrNull(solidShown, b));
        solidShown = b;
        return out;
      }
      dirty = unionOrNull(dirty, solidShown);
      solidShown = null;
      if (radii.length < n) {
        const grown = new Float64Array(Math.max(n, radii.length * 2));
        grown.set(radii.subarray(0, radiiFinal));
        radii = grown;
      }
      for (let k = radiiFinal; k < n; k++) radii[k] = radius(k);
      const sp: DashSpine = { n, x: src.kx, y: src.ky, r: radii, s: src.krun };
      const neighbours = unionOrNull(lastEven, lastOdd);
      let settledNow = false;
      if (realK >= 2) {
        // Points before the last real one are final: a mark ending before it never changes.
        const limit = src.krun[realK - 2] ?? 0;
        while ((dotted ? next * unit : next * unit + lengths.dash) < limit) {
          cut.clear();
          seg = emitMark(sp, n, length, markAt(next, length), seg, cut);
          const size = cut.length;
          const b = vertexBounds(cut.points, 0, size / 2);
          if (next % 2 === 0) {
            room(0, size);
            for (const c of cut.contours) evenStarts.push(hi - mid + c * 2);
            arena.set(cut.points.subarray(0, size), hi);
            hi += size;
            lastEven = b;
          } else {
            room(size, 0);
            lo -= size;
            arena.set(cut.points.subarray(0, size), lo);
            // Read backwards with the list, a mark's own contours stay in order.
            for (let i = cut.contours.length - 1; i >= 0; i--) {
              oddStarts.push(lo - mid + (cut.contours[i] ?? 0) * 2);
            }
            lastOdd = b;
          }
          settledBounds = unionOrNull(settledBounds, b);
          dirty = unionOrNull(dirty, b);
          settledNow = true;
          next++;
        }
        radiiFinal = Math.max(radiiFinal, realK - 1);
      }
      tail.clear();
      if (n > 0) {
        let from = seg;
        for (let j = next; j * unit <= length; j++) {
          from = emitMark(sp, n, length, markAt(j, length), from, tail);
        }
      }
      if (settledNow || !sameValues(shownTail, shownLength, tail.points, tail.length)) {
        // The tail, the marks either side of it and the marks that were its neighbours.
        const bounds = vertexBounds(tail.points, 0, tail.length / 2);
        dirty = unionOrNull(
          dirty,
          unionOrNull(
            unionOrNull(tailBounds, bounds),
            unionOrNull(neighbours, unionOrNull(lastEven, lastOdd)),
          ),
        );
        tailBounds = bounds;
        if (shownTail.length < tail.length) shownTail = new Float64Array(tail.points.length);
        shownTail.set(tail.points.subarray(0, tail.length));
        shownLength = tail.length;
      }
      room(0, tail.length);
      arena.set(tail.points.subarray(0, tail.length), hi);
      const contours = new Uint32Array(oddStarts.length + evenStarts.length + tail.contours.length);
      let c = 0;
      // An offset `o` from `mid` is vertex `(o + mid - lo) / 2` of the view.
      const base = mid - lo;
      for (let i = oddStarts.length - 1; i >= 0; i--)
        contours[c++] = ((oddStarts[i] ?? 0) + base) / 2;
      for (const o of evenStarts) contours[c++] = (o + base) / 2;
      for (const v of tail.contours) contours[c++] = (hi - lo) / 2 + v;
      return { points: arena.subarray(lo, hi + tail.length), contours };
    },
    takeDirty() {
      const d = dirty;
      dirty = null;
      return d;
    },
  };
}
