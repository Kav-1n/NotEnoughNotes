/**
 * Dashed and dotted lines (C6 item 6; ADR-0002 §7 as amended). Pure. A ballpoint or fineliner stroke whose style
 * has `dashed` (or flag bit 8, `dotted`, which wins) draws as one contour per dash or dot, cut from its filtered
 * centreline (`strokeSpine`) with the spine's half-width, so dashes follow pressure and a dot is a disc of the local
 * half-width. Freehand patterns start at the first sample and are never refitted while the stroke grows (the live
 * builder settles each dash once, E4); a snapped shape fits every edge to whole periods with a dash or dot centred on
 * each corner (`shapeVertices`), an ellipse whole periods round its perimeter. Every contour is wound the same way,
 * so overlaps (a scaled-down pattern on a tiny shape, a dash that crosses itself) fill under the nonzero rule. A
 * dashed stroke no longer than its first dash is all ink and draws its solid outline, so a dashed tap is the solid
 * dot (`allInk`). Hit tests keep the solid outline; pieces of a precise erase restart the pattern.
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
import { shapeVertices } from './shapes';
import { SHAPE_KIND, TOOL, type StrokeData, type StrokeStyle, type ToolCode } from './types';

/** How a line draws. */
export type LineStyle = 'solid' | 'dashed' | 'dotted';

/**
 * The dash pattern, in pt of the style width `w` (C6 ruling 5): a visible dash of `max(4w, 4)` (round caps
 * included), a visible gap of `max(2w, 2.5)`, a dot pitch (centre to centre) of `max(2w, w + 2)`; round caps and
 * round dots.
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

/** True for the tools that draw dashed and dotted lines: the ballpoint and the fineliner. */
export function isDashable(tool: ToolCode): boolean {
  return tool === TOOL.ballpoint || tool === TOOL.fineliner;
}

/** The line style a stroke draws: dotted wins over dashed, and tools other than 1 and 3 always draw solid. */
export function lineStyleOf(stroke: Pick<StrokeData, 'tool' | 'style'>): LineStyle {
  if (!isDashable(stroke.tool)) {
    return 'solid';
  }
  if (stroke.style.dotted === true) {
    return 'dotted';
  }
  return stroke.style.dashed ? 'dashed' : 'solid';
}

/** `style` drawing `lineStyle`: at most one of `dashed` and `dotted` is set; `dotted` is omitted unless true. */
export function withLineStyle(style: StrokeStyle, lineStyle: LineStyle): StrokeStyle {
  const dashed = lineStyle === 'dashed';
  const dotted = lineStyle === 'dotted';
  if (
    style.dashed === dashed &&
    (style.dotted === true) === dotted &&
    (dotted || !('dotted' in style))
  ) {
    return style;
  }
  const { dotted: _dotted, ...rest } = style;
  return dotted ? { ...rest, dashed: false, dotted: true } : { ...rest, dashed };
}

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
  const edges: number[] = [];
  let fitLength = 0;
  for (let i = 1; i < vertices.length; i++) {
    const p = vertices[i - 1];
    const q = vertices[i];
    const e = p !== undefined && q !== undefined ? Math.hypot(q.x - p.x, q.y - p.y) : 0;
    edges.push(e);
    fitLength += e;
  }
  const m = edges.length;
  // The spine follows the fit up to the position grid: map fit arc length onto the spine's.
  const kappa = fitLength > 0 ? length / fitLength : 0;
  const corner: number[] = [0];
  for (let i = 0; i < m; i++) corner.push((corner[i] ?? 0) + (edges[i] ?? 0) * kappa);
  corner[m] = length;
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

/**
 * Contours listed newest first: `prepend` puts a mark's contours, last first, before the listed ones in amortised
 * constant time (the buffer grows towards index 0), so a frame copies the whole list in one piece.
 */
class FrontList {
  /** The listed points fill `points[start..]`. */
  points = new Float64Array(256);
  start = 256;
  /** Each contour's start as its distance in vertices from the end of `points`, newest first in `ends[first..]`. */
  ends = new Uint32Array(16);
  first = 16;

  clear(): void {
    this.start = this.points.length;
    this.first = this.ends.length;
  }

  /** Vertex count of the list. */
  get vertices(): number {
    return (this.points.length - this.start) / 2;
  }

  prepend(mark: OutlineBuffer): void {
    if (mark.length > this.start) {
      const used = this.points.length - this.start;
      const size = Math.max(this.points.length * 2, used + mark.length);
      const grown = new Float64Array(size);
      grown.set(this.points.subarray(this.start), size - used);
      this.points = grown;
      this.start = size - used;
    }
    if (mark.contours.length > this.first) {
      const used = this.ends.length - this.first;
      const size = Math.max(this.ends.length * 2, used + mark.contours.length);
      const grown = new Uint32Array(size);
      grown.set(this.ends.subarray(this.first), size - used);
      this.ends = grown;
      this.first = size - used;
    }
    // Each contour goes before the one put in front just before it, so the mark's last contour ends up first.
    for (let i = 0; i < mark.contours.length; i++) {
      const from = (mark.contours[i] ?? 0) * 2;
      const to = i + 1 < mark.contours.length ? (mark.contours[i + 1] ?? 0) * 2 : mark.length;
      this.start -= to - from;
      this.points.set(mark.points.subarray(from, to), this.start);
      this.first--;
      this.ends[this.first] = (this.points.length - this.start) / 2;
    }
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

/** Pushes the outer arc of a join at (cx, cy) from unit normal (ax, ay) to (bx, by), radius r. */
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
  const phi = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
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

/** The marks of a stroke: its fit's pattern when it has a valid fit, else the freehand pattern. */
function strokeMarks(stroke: StrokeData, dotted: boolean, length: number): DashMark[] {
  const lengths = dashLengths(stroke.style.width);
  const fit = stroke.shape;
  if (fit !== undefined) {
    const vs = shapeVertices(fit);
    if (vs.length >= 2) return shapeMarks(lengths, dotted, length, fit.kind, vs);
  }
  return freehandMarks(lengths, dotted, length);
}

/** Options of `dashOutline`. */
export interface DashOptions {
  /** Arc-length spans `[start, end]` (pt along the spine) that draw whole (C3's arrow heads). */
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
  let marks = strokeMarks(stroke, style === 'dotted', length);
  if (options?.solid !== undefined) marks = withSolid(marks, options.solid);
  const out = new OutlineBuffer();
  let from = 0;
  for (const mark of marks) from = emitMark(sp, sp.n, length, mark, from, out);
  return { points: out.points.slice(0, out.length), contours: Uint32Array.from(out.contours) };
}

/** The outline a stroke draws with: `dashOutline` for a dashed or dotted stroke, else `outlineStroke`. */
export function styledOutline(stroke: StrokeData): Outline {
  return lineStyleOf(stroke) === 'solid' ? outlineStroke(stroke) : dashOutline(stroke);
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
 * marks after them (the tail, up to the predicted end). A frame lists the even marks in order, then the tail, then
 * the odd marks backwards, so both neighbours of the tail in the cyclic vertex order are recent marks: a change
 * never touches the start of the stroke, whichever way a reader walks the vertices (E4).
 */
export interface DashStream {
  /** Forgets everything (the builder rebuilt its core). */
  reset(): void;
  /** True while a spine `length` pt long fits in the first dash: the stroke then draws solid, as `dashOutline`. */
  allInk(length: number): boolean;
  /** The outline of `src`'s kept points, of which the first `realK` are stored (the rest predicted). */
  frame(src: DashSpineSource, realK: number, radius: (k: number) => number): Outline;
  /** The union of outline changes since the previous call, or null. */
  takeDirty(): Rect | null;
}

function unionOrNull(a: Rect | null, b: Rect | null): Rect | null {
  if (a === null) return b;
  if (b === null) return a;
  return union(a, b);
}

function sameValues(a: Float64Array, b: Float64Array, length: number): boolean {
  if (a.length !== length) return false;
  for (let i = 0; i < length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

/** A live pattern for a dashable stroke of style width `width` (dots when `dotted`). */
export function createDashStream(width: number, dotted: boolean): DashStream {
  const lengths = dashLengths(width);
  const unit = dotted ? lengths.pitch : lengths.period;
  // Settled marks: even ones listed forwards, odd ones listed backwards (one contour each). The odd list is kept
  // backwards (newest first), so a frame copies each list in one piece; a settling odd mark is cut into `oddMark`.
  const even = new OutlineBuffer();
  const oddMark = new OutlineBuffer();
  const odd = new FrontList();
  const tail = new OutlineBuffer();
  let shownTail = new Float64Array(0);
  let radii = new Float64Array(256);
  let radiiFinal = 0;
  let next = 0;
  let seg = 0;
  let lastEven: Rect | null = null;
  let lastOdd: Rect | null = null;
  let settledBounds: Rect | null = null;
  let tailBounds: Rect | null = null;
  let dirty: Rect | null = null;

  const markAt = (j: number, length: number): DashMark => {
    const a = j * unit;
    return dotted
      ? { a, b: a, dot: true }
      : { a, b: Math.min(a + lengths.dash, length), dot: false };
  };

  return {
    allInk(length) {
      return allInk(lengths, dotted, length);
    },
    reset() {
      dirty = unionOrNull(dirty, unionOrNull(settledBounds, tailBounds));
      even.clear();
      odd.clear();
      shownTail = new Float64Array(0);
      radiiFinal = 0;
      next = 0;
      seg = 0;
      lastEven = null;
      lastOdd = null;
      settledBounds = null;
      tailBounds = null;
    },
    frame(src, realK, radius) {
      const n = src.K;
      if (radii.length < n) {
        const grown = new Float64Array(Math.max(n, radii.length * 2));
        grown.set(radii.subarray(0, radiiFinal));
        radii = grown;
      }
      for (let k = radiiFinal; k < n; k++) radii[k] = radius(k);
      const sp: DashSpine = { n, x: src.kx, y: src.ky, r: radii, s: src.krun };
      const length = n > 0 ? (src.krun[n - 1] ?? 0) : 0;
      const neighbours = unionOrNull(lastEven, lastOdd);
      let settledNow = false;
      if (realK >= 2) {
        // Points before the last real one are final: a mark ending before it never changes.
        const limit = src.krun[realK - 2] ?? 0;
        while ((dotted ? next * unit : next * unit + lengths.dash) < limit) {
          const isEven = next % 2 === 0;
          const into = isEven ? even : oddMark;
          if (!isEven) oddMark.clear();
          const from = into.length / 2;
          seg = emitMark(sp, n, length, markAt(next, length), seg, into);
          const b = vertexBounds(into.points, from, into.length / 2);
          if (isEven) {
            lastEven = b;
          } else {
            lastOdd = b;
            odd.prepend(oddMark);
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
      if (settledNow || !sameValues(shownTail, tail.points, tail.length)) {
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
        shownTail = tail.points.slice(0, tail.length);
      }
      return assemble(even, tail, odd);
    },
    takeDirty() {
      const d = dirty;
      dirty = null;
      return d;
    },
  };
}

/**
 * One outline: `first`'s contours in order, then `middle`'s, then `last`'s list as it stands (the odd marks, newest
 * first).
 */
function assemble(first: OutlineBuffer, middle: OutlineBuffer, last: FrontList): Outline {
  const lastPoints = last.points.subarray(last.start);
  const points = new Float64Array(first.length + middle.length + lastPoints.length);
  const contours = new Uint32Array(
    first.contours.length + middle.contours.length + last.ends.length - last.first,
  );
  points.set(first.points.subarray(0, first.length));
  contours.set(first.contours);
  let at = first.length;
  let c = first.contours.length;
  for (const start of middle.contours) contours[c++] = start + at / 2;
  points.set(middle.points.subarray(0, middle.length), at);
  at += middle.length;
  points.set(lastPoints, at);
  // A contour `d` vertices from the end of the list starts `vertices - d` into it.
  const base = at / 2 + last.vertices;
  for (let k = last.first; k < last.ends.length; k++) contours[c++] = base - (last.ends[k] ?? 0);
  return { points, contours };
}
