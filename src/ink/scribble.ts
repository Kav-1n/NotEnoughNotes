/**
 * Scribble-to-erase detection (B12 item 5; ADR-0006 §4, PRD `INK-6`). Pure and DOM-free (`tsconfig.ink.json`).
 *
 * A finished stroke is **scribble-shaped** only when all of these hold:
 *
 * 1. its tool is the ballpoint, fountain pen, fineliner or pencil (never the highlighter or tape) and it was not
 *    snapped to a shape (`stroke.shape`);
 * 2. its filtered path (`strokeSpine`) is at least `minPathDiagRatio` × the diagonal of its bounds long;
 * 3. the path makes at least `minReversals` direction reversals (the heading turns by more than `turnAngleDeg`)
 *    within some `windowMs`, in one back-and-forth run: consecutive reversals turn opposite ways and are joined by a
 *    near-straight leg, as in a zigzag. Loops (cursive `l` and `e`, coils, spirals) keep turning one way, so they never
 *    add up to a run. A reversal must also be sharp: it turns by more than `turnAngleDeg` again when measured over
 *    `LOCAL_CHORD_FRACTION` of its shorter leg. The round arches of a cursive `m`, `n` or `u` fail that, which leaves
 *    only their retraced stems, and those all turn the same way.
 *
 * `findScribbleEraseTargets` then returns the existing strokes the scribble erases: those whose bounds lie at least
 * `targetOverlapRatio` inside the scribble's bounds inflated by `boxInflatePt` and whose ink meets the scribble's ink
 * (`strokeTouches`), except:
 *
 * - a stroke the scribble only reaches at its turning tips or its ends: the zigzag turns back at it (overshooting it
 *   by at most the tip distance and `TIP_INK_SLACK_PT` past both inks), like the edges of a box being hatched;
 * - a closed stroke that holds most of the scribble: the scribble is shading inside a circle or a box;
 * - a stroke that is scribble-shaped itself (rules 2 and 3, any pen): it is hatching, and this is cross-hatching;
 * - everything, when most of the scribble's tips land on strokes it does not erase: it is hatching a region up to
 *   its edges (a circle of a Venn diagram, the band between two lines), and a stroke that crosses the region stays.
 *
 * The exceptions keep shading ink (ADR-0006 §4: a scribble over nothing is shading, and hatching produces zero
 * erases). Heading turns are measured between chords `ℓ` long on each side of every point of the arc-length resampled
 * spine, with `ℓ` three quarters of the spine's narrowest width (the legs of a zigzag span it): a sharp or slightly
 * rounded zigzag tip turns by close to 180°. Each turn found on the resampled grid is then measured again at the
 * spine's own points nearby, so a tip that falls between two grid points is measured (and timed) exactly.
 */
import { inflate, type Point, type Rect } from '@/lib/pure/geometry';
import { pointInPolygon, segSegDist2, strokeTouches } from './hit';
import { outlineStroke, strokeSpine, type Outline, type StrokeSpine } from './outline';
import { maxFootprintRadius } from './pens';
import { TOOL, type StrokeData, type ToolCode } from './types';

/** The scribble thresholds (ADR-0006 §4; the engine passes its `INPUT_CONFIG` values). */
export interface ScribbleConfig {
  /** Direction reversals needed. */
  readonly minReversals: number;
  /** A reversal turns the heading by more than this many degrees. */
  readonly turnAngleDeg: number;
  /** The reversals fall within one window this many ms long. */
  readonly windowMs: number;
  /** The spine is at least this many times the bounds diagonal long. */
  readonly minPathDiagRatio: number;
  /** The scribble's bounds are inflated by this many pt for the target test. */
  readonly boxInflatePt: number;
  /** A target's bounds lie at least this share (of their area) inside the inflated box. */
  readonly targetOverlapRatio: number;
}

/** ADR-0006 §4 defaults (mirrored by `INPUT_CONFIG.scribble*` in `src/engine/input/config.ts`). */
export const SCRIBBLE_CONFIG: ScribbleConfig = Object.freeze({
  minReversals: 3,
  turnAngleDeg: 150,
  windowMs: 700,
  minPathDiagRatio: 4,
  boxInflatePt: 4,
  targetOverlapRatio: 0.5,
});

/** The pens a scribble may be drawn with (ADR-0006 §4: not the highlighter). */
export const SCRIBBLE_TOOLS: ReadonlySet<ToolCode> = new Set<ToolCode>([
  TOOL.ballpoint,
  TOOL.fountain,
  TOOL.fineliner,
  TOOL.pencil,
]);

/** The chord on each side of a point is this share of the spine's narrowest width. */
const TURN_CHORD_FRACTION = 0.75;
const MIN_TURN_CHORD_PT = 1.5;
const MAX_TURN_CHORD_PT = 32;
/** Directions sampled (over 180°) for the spine's narrowest width. */
const WIDTH_DIRECTIONS = 12;
/** Resampling step as a share of the chord (at least 8 steps per chord). */
const STEPS_PER_CHORD = 8;
/**
 * The grid pass keeps turns this many degrees under the limit for the exact pass: a tip between two grid points
 * (half a step from both) reads about 2° low.
 */
const GRID_MARGIN_DEG = 10;
/** The resampled spine never has more points than this (very long strokes use a coarser step). */
const MAX_RESAMPLED = 4096;
/** Two reversals belong to one back-and-forth run when the leg between them is at least this straight. */
const MIN_LEG_STRAIGHTNESS = 0.6;
/** A reversal is sharp when it also turns by more than the limit over this share of its shorter leg. */
const LOCAL_CHORD_FRACTION = 0.4;
/** Contact this close (arc length) to a turning tip or an end is at the tip: a share of the median leg, or more. */
const TIP_LEG_FRACTION = 0.1;
const MIN_TIP_PT = 1.5;
/**
 * The target rules also take as tips the turns of more than `TIP_TURN_DEG` measured over this share of the reversal
 * chord, so legs shorter than that chord still end in tips.
 */
const TIP_CHORD_FRACTION = 0.25;
const TIP_TURN_DEG = 120;
/** A stroke is closed when its ends are this close, as a share of its box diagonal (or its own ink width). */
const CLOSED_GAP_FRACTION = 0.2;
/** A scribble with this share of its length inside a closed target is shading that shape. */
const SHADING_INSIDE_FRACTION = 0.8;
/**
 * A tip lands on a stroke whose ink comes this close to it (beyond both inks' half widths), and a zigzag may
 * overshoot a stroke by the tip distance and this much before turning back at it.
 */
const TIP_INK_SLACK_PT = 2;
/** A scribble with at least this share of its tips on strokes it does not erase is hatching a region. */
const BOUNDARY_TIP_FRACTION = 0.6;

/** The scribble a pen just finished: its data, its outline (`outlineStroke`) and its bounds (`strokeBounds`). */
export interface ScribbleInput {
  readonly stroke: StrokeData;
  readonly outline: Outline;
  readonly bounds: Rect;
}

/** An existing stroke near the scribble. */
export interface ScribbleCandidate {
  readonly id: string;
  readonly stroke: StrokeData;
}

/** The spine resampled every `step` pt of arc length. */
interface Path {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly n: number;
  readonly step: number;
}

/**
 * A direction reversal: the nearest resampled index, its arc length `s`, position and time, and which way the path
 * turned there (+1 or −1).
 */
interface Reversal {
  readonly k: number;
  readonly s: number;
  readonly x: number;
  readonly y: number;
  readonly t: number;
  readonly sign: number;
}

/** A point on the spine, time interpolated (scratch storage for `pointAt`). */
interface SpinePoint {
  x: number;
  y: number;
  t: number;
}

/** A scribble-shaped spine: its resampled path and every reversal on it (the run's and any others). */
interface Scribble {
  readonly path: Path;
  readonly turns: readonly Reversal[];
  readonly turning: Turning;
}

function eligible(stroke: StrokeData): boolean {
  return SCRIBBLE_TOOLS.has(stroke.tool) && stroke.shape === undefined;
}

/** The arc length from the spine's start to each of its points. */
function arcLengths(spine: StrokeSpine): Float64Array {
  const n = spine.x.length;
  const arc = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    arc[i] =
      (arc[i - 1] ?? 0) +
      Math.hypot(
        (spine.x[i] ?? 0) - (spine.x[i - 1] ?? 0),
        (spine.y[i] ?? 0) - (spine.y[i - 1] ?? 0),
      );
  }
  return arc;
}

/** The index of the first spine point at least `s` along the spine (`arc.length` when none is). */
function firstAtLeast(arc: Float64Array, s: number): number {
  let lo = 0;
  let hi = arc.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((arc[mid] ?? 0) < s) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Writes the spine point `s` pt along the spine (clamped to its ends) into `out`. */
function pointAt(spine: StrokeSpine, arc: Float64Array, s: number, out: SpinePoint): SpinePoint {
  const n = arc.length;
  const last = n - 1;
  if (n === 0) {
    out.x = 0;
    out.y = 0;
    out.t = 0;
    return out;
  }
  if (s <= 0 || s >= (arc[last] ?? 0)) {
    const i = s <= 0 ? 0 : last;
    out.x = spine.x[i] ?? 0;
    out.y = spine.y[i] ?? 0;
    out.t = spine.t[i] ?? 0;
    return out;
  }
  // arc[lo] <= s < arc[hi], so the segment lo → hi has a length.
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((arc[mid] ?? 0) <= s) lo = mid;
    else hi = mid;
  }
  const a = arc[lo] ?? 0;
  const k = (s - a) / ((arc[hi] ?? 0) - a);
  out.x = (spine.x[lo] ?? 0) + ((spine.x[hi] ?? 0) - (spine.x[lo] ?? 0)) * k;
  out.y = (spine.y[lo] ?? 0) + ((spine.y[hi] ?? 0) - (spine.y[lo] ?? 0)) * k;
  out.t = (spine.t[lo] ?? 0) + ((spine.t[hi] ?? 0) - (spine.t[lo] ?? 0)) * k;
  return out;
}

function spineBox(spine: StrokeSpine): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < spine.x.length; i++) {
    const x = spine.x[i] ?? 0;
    const y = spine.y[i] ?? 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return spine.x.length === 0
    ? { x: 0, y: 0, w: 0, h: 0 }
    : { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** `strokeBounds` from an already computed spine (the spine's box inflated by the footprint radius). */
function boundsOf(spine: StrokeSpine, stroke: StrokeData): Rect {
  return inflate(spineBox(spine), maxFootprintRadius(stroke));
}

/** The spine's narrowest extent over `WIDTH_DIRECTIONS` directions (a zigzag's legs span it). */
function narrowestWidth(spine: StrokeSpine): number {
  let best = Infinity;
  for (let d = 0; d < WIDTH_DIRECTIONS; d++) {
    const a = (d * Math.PI) / WIDTH_DIRECTIONS;
    const c = Math.cos(a);
    const s = Math.sin(a);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < spine.x.length; i++) {
      const p = (spine.x[i] ?? 0) * c + (spine.y[i] ?? 0) * s;
      if (p < lo) lo = p;
      if (p > hi) hi = p;
    }
    if (hi - lo < best) best = hi - lo;
  }
  return best;
}

/** The spine resampled every `step` pt of arc length, first point included. */
function resample(spine: StrokeSpine, step: number, length: number): Path {
  const cap = Math.min(MAX_RESAMPLED, Math.floor(length / step) + 1);
  const x = new Float64Array(cap);
  const y = new Float64Array(cap);
  x[0] = spine.x[0] ?? 0;
  y[0] = spine.y[0] ?? 0;
  let n = 1;
  let next = step;
  let walked = 0;
  for (let i = 1; i < spine.x.length && n < cap; i++) {
    const ax = spine.x[i - 1] ?? 0;
    const ay = spine.y[i - 1] ?? 0;
    const bx = spine.x[i] ?? 0;
    const by = spine.y[i] ?? 0;
    const seg = Math.hypot(bx - ax, by - ay);
    while (seg > 0 && walked + seg >= next && n < cap) {
      const k = (next - walked) / seg;
      x[n] = ax + (bx - ax) * k;
      y[n] = ay + (by - ay) * k;
      n++;
      next += step;
    }
    walked += seg;
  }
  return { x, y, n, step };
}

/** Angle wrapped to (−π, π]. */
function wrap(a: number): number {
  let r = a;
  while (r > Math.PI) r -= 2 * Math.PI;
  while (r <= -Math.PI) r += 2 * Math.PI;
  return r;
}

/** The cosine of the turn between the chords `ell` long before and after `s` (1 when a chord has no length). */
function turnCos(
  spine: StrokeSpine,
  arc: Float64Array,
  s: number,
  ell: number,
  scratch: readonly [SpinePoint, SpinePoint, SpinePoint],
): number {
  const [a, b, c] = scratch;
  pointAt(spine, arc, s - ell, a);
  pointAt(spine, arc, s, b);
  pointAt(spine, arc, s + ell, c);
  const ax = b.x - a.x;
  const ay = b.y - a.y;
  const bx = c.x - b.x;
  const by = c.y - b.y;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  return la > 0 && lb > 0 ? (ax * bx + ay * by) / (la * lb) : 1;
}

/** How a reversal search reads the spine: the spine, its arc lengths and the chord on each side. */
interface Turning {
  readonly spine: StrokeSpine;
  readonly arc: Float64Array;
  readonly chordSteps: number;
}

/**
 * The direction reversals. The grid pass finds every run of resampled points whose chords turn by more than the
 * limit less `GRID_MARGIN_DEG`; the exact pass measures each run again at its grid points and at the spine points
 * within a step of it, and keeps the sharpest point when it turns by more than the limit. Each reversal is signed by
 * the path's own turning between the two chords (a loop that turns 190° one way counts as that way).
 */
function reversals(path: Path, turning: Turning, turnAngleDeg: number): Reversal[] {
  const { x, y, n, step } = path;
  const { spine, arc, chordSteps } = turning;
  const ell = chordSteps * step;
  const total = arc[arc.length - 1] ?? 0;
  const cosLimit = Math.cos((turnAngleDeg * Math.PI) / 180);
  const gridLimit = Math.cos((Math.max(0, turnAngleDeg - GRID_MARGIN_DEG) * Math.PI) / 180);
  const scratch: [SpinePoint, SpinePoint, SpinePoint] = [
    { x: 0, y: 0, t: 0 },
    { x: 0, y: 0, t: 0 },
    { x: 0, y: 0, t: 0 },
  ];
  // cum[i]: the signed turning summed over the vertices 1 … i − 1 (segment i − 1 → i against the one before).
  const cum = new Float64Array(n);
  let heading = 0;
  for (let i = 1; i < n; i++) {
    const h = Math.atan2((y[i] ?? 0) - (y[i - 1] ?? 0), (x[i] ?? 0) - (x[i - 1] ?? 0));
    cum[i] = (cum[i - 1] ?? 0) + (i >= 2 ? wrap(h - heading) : 0);
    heading = h;
  }
  const out: Reversal[] = [];
  const exact = (k0: number, k1: number) => {
    let bestS = k0 * step;
    let bestCos = 2;
    const consider = (s: number) => {
      const cos = turnCos(spine, arc, s, ell, scratch);
      if (cos < bestCos) {
        bestCos = cos;
        bestS = s;
      }
    };
    for (let k = k0; k <= k1; k++) consider(k * step);
    const lo = Math.max(ell, (k0 - 1) * step);
    const hi = Math.min(total - ell, (k1 + 1) * step);
    for (let i = firstAtLeast(arc, lo); i < arc.length && (arc[i] ?? 0) <= hi; i++) {
      consider(arc[i] ?? 0);
    }
    if (!(bestCos < cosLimit)) return;
    const k = Math.min(n - 1 - chordSteps, Math.max(chordSteps, Math.round(bestS / step)));
    const rotation = (cum[k + chordSteps] ?? 0) - (cum[k - chordSteps + 1] ?? 0);
    const at = pointAt(spine, arc, bestS, { x: 0, y: 0, t: 0 });
    out.push({ k, s: bestS, x: at.x, y: at.y, t: at.t, sign: rotation < 0 ? -1 : 1 });
  };
  let runStart = -1;
  for (let k = chordSteps; k + chordSteps < n; k++) {
    const ax = (x[k] ?? 0) - (x[k - chordSteps] ?? 0);
    const ay = (y[k] ?? 0) - (y[k - chordSteps] ?? 0);
    const bx = (x[k + chordSteps] ?? 0) - (x[k] ?? 0);
    const by = (y[k + chordSteps] ?? 0) - (y[k] ?? 0);
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    const cos = la > 0 && lb > 0 ? (ax * bx + ay * by) / (la * lb) : 1;
    if (cos < gridLimit) {
      if (runStart < 0) runStart = k;
    } else if (runStart >= 0) {
      exact(runStart, k - 1);
      runStart = -1;
    }
  }
  if (runStart >= 0) exact(runStart, n - 1 - chordSteps);
  return out;
}

/**
 * True when `count` reversals in a row fall within `windowMs`, each turning the other way from the one before and
 * joined to it by a near-straight leg.
 */
function backAndForth(turns: readonly Reversal[], count: number, windowMs: number): boolean {
  if (count <= 0) return true;
  let runStart = 0;
  for (let j = 0; j < turns.length; j++) {
    const turn = turns[j];
    if (turn === undefined) break;
    const prev = turns[j - 1];
    if (prev !== undefined && j > runStart) {
      const chord = Math.hypot(turn.x - prev.x, turn.y - prev.y);
      const straight = chord >= MIN_LEG_STRAIGHTNESS * (turn.s - prev.s);
      if (!straight || turn.sign === prev.sign) runStart = j;
    }
    const first = turns[j - count + 1];
    if (j - count + 1 >= runStart && first !== undefined && turn.t - first.t <= windowMs) {
      return true;
    }
  }
  return false;
}

/**
 * The reversals that are sharp: each turns by more than the limit again over `LOCAL_CHORD_FRACTION` of its shorter
 * leg (to the reversal before or after it), measured at the spine points and on a fine grid within half that chord.
 */
function sharpOnly(
  turns: readonly Reversal[],
  turning: Turning,
  ell: number,
  turnAngleDeg: number,
): Reversal[] {
  const { spine, arc } = turning;
  const total = arc[arc.length - 1] ?? 0;
  const cosLimit = Math.cos((turnAngleDeg * Math.PI) / 180);
  const scratch: [SpinePoint, SpinePoint, SpinePoint] = [
    { x: 0, y: 0, t: 0 },
    { x: 0, y: 0, t: 0 },
    { x: 0, y: 0, t: 0 },
  ];
  return turns.filter((r, j) => {
    const prev = turns[j - 1];
    const next = turns[j + 1];
    let leg = Infinity;
    if (prev !== undefined) leg = Math.min(leg, Math.hypot(r.x - prev.x, r.y - prev.y));
    if (next !== undefined) leg = Math.min(leg, Math.hypot(next.x - r.x, next.y - r.y));
    if (leg === Infinity) leg = Math.min(r.s, total - r.s);
    const c = Math.min(ell, Math.max(MIN_TURN_CHORD_PT, LOCAL_CHORD_FRACTION * leg));
    const lo = Math.max(0, r.s - c / 2);
    const hi = Math.min(total, r.s + c / 2);
    const fine = c / STEPS_PER_CHORD;
    let best = 2;
    for (let s = lo; s < hi; s += fine) best = Math.min(best, turnCos(spine, arc, s, c, scratch));
    best = Math.min(best, turnCos(spine, arc, hi, c, scratch));
    for (let i = firstAtLeast(arc, lo); i < arc.length && (arc[i] ?? 0) <= hi; i++) {
      best = Math.min(best, turnCos(spine, arc, arc[i] ?? 0, c, scratch));
    }
    return best < cosLimit;
  });
}

/** Rules 2 and 3 on a spine whose stroke has these bounds: the resampled path and its reversals, or null. */
function analyse(spine: StrokeSpine, bounds: Rect, cfg: ScribbleConfig): Scribble | null {
  if (spine.x.length < 4) return null;
  const arc = arcLengths(spine);
  const length = arc[arc.length - 1] ?? 0;
  const diag = Math.hypot(bounds.w, bounds.h);
  if (!(length > 0) || !(diag > 0) || length < cfg.minPathDiagRatio * diag) return null;
  const chord = Math.min(
    MAX_TURN_CHORD_PT,
    Math.max(MIN_TURN_CHORD_PT, TURN_CHORD_FRACTION * narrowestWidth(spine)),
  );
  const step = Math.max(chord / STEPS_PER_CHORD, length / (MAX_RESAMPLED - 1));
  const path = resample(spine, step, length);
  const chordSteps = Math.max(1, Math.round(chord / step));
  const turning: Turning = { spine, arc, chordSteps };
  const turns = reversals(path, turning, cfg.turnAngleDeg);
  if (turns.length < cfg.minReversals) return null;
  const sharp = sharpOnly(turns, turning, chordSteps * step, cfg.turnAngleDeg);
  if (sharp.length < cfg.minReversals) return null;
  return backAndForth(sharp, cfg.minReversals, cfg.windowMs) ? { path, turns, turning } : null;
}

/** Is this finished stroke scribble-shaped (rules 1–3)? Throws only for a malformed stroke. */
export function isScribbleStroke(
  stroke: StrokeData,
  config: ScribbleConfig = SCRIBBLE_CONFIG,
): boolean {
  if (!eligible(stroke)) return false;
  const spine = strokeSpine(stroke);
  return analyse(spine, boundsOf(spine, stroke), config) !== null;
}

function meanHalfWidth(spine: StrokeSpine): number {
  const n = spine.halfWidth.length;
  if (n === 0) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) s += spine.halfWidth[i] ?? 0;
  return s / n;
}

function spinePoints(spine: StrokeSpine): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < spine.x.length; i++) out.push({ x: spine.x[i] ?? 0, y: spine.y[i] ?? 0 });
  return out;
}

function pathPoints(path: Path): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < path.n; i++) out.push({ x: path.x[i] ?? 0, y: path.y[i] ?? 0 });
  return out;
}

/** Bounds `b` lie at least `ratio` (of their area) inside `box`. */
function mostlyInside(b: Rect, box: Rect, ratio: number): boolean {
  const a = Math.max(0, b.w) * Math.max(0, b.h);
  const w = Math.min(b.x + b.w, box.x + box.w) - Math.max(b.x, box.x);
  const h = Math.min(b.y + b.h, box.y + box.h) - Math.max(b.y, box.y);
  const overlap = w > 0 && h > 0 ? w * h : 0;
  return a > 0 ? overlap >= ratio * a : overlap > 0;
}

/**
 * The arc length of every tip, for the target rules: the reversals, and the turns of more than `TIP_TURN_DEG` that a
 * pass with a chord `TIP_CHORD_FRACTION` as long finds on legs shorter than the reversal chord (the short first and
 * last legs of hatching that follows a curve), sorted, one per tip.
 */
function tipArcs(s: Scribble): number[] {
  const { spine, arc, chordSteps } = s.turning;
  const length = arc[arc.length - 1] ?? 0;
  const chord = Math.max(MIN_TURN_CHORD_PT, TIP_CHORD_FRACTION * chordSteps * s.path.step);
  const step = Math.max(chord / STEPS_PER_CHORD, length / (MAX_RESAMPLED - 1));
  const fine = reversals(
    resample(spine, step, length),
    { spine, arc, chordSteps: Math.max(1, Math.round(chord / step)) },
    TIP_TURN_DEG,
  );
  const all = [...s.turns, ...fine].map((r) => r.s).sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of all) {
    const last = out[out.length - 1];
    if (last === undefined || v - last > chord) out.push(v);
  }
  return out;
}

/**
 * Where each resampled point lies between the tips (`tipArcs`): `depth`, its arc length (pt) to the nearest tip or
 * end of the path, and `tip`, the index of the tip it is within `reach` of (or -1). `reach`, the tip distance, is a
 * share of the median leg between tips, or `MIN_TIP_PT`.
 */
interface Zones {
  readonly depth: Float64Array;
  readonly tip: Int32Array;
  readonly reach: number;
}

function zones(path: Path, tips: readonly number[], length: number): Zones {
  const legs: number[] = [];
  for (let j = 1; j < tips.length; j++) legs.push((tips[j] ?? 0) - (tips[j - 1] ?? 0));
  legs.sort((a, b) => a - b);
  const median = legs.length === 0 ? length : (legs[legs.length >> 1] ?? 0);
  const reach = Math.max(MIN_TIP_PT, TIP_LEG_FRACTION * median);
  const depth = new Float64Array(path.n);
  const tip = new Int32Array(path.n);
  let next = 0;
  for (let i = 0; i < path.n; i++) {
    const s = i * path.step;
    while (next < tips.length && (tips[next] ?? 0) < s) next++;
    const after = tips[next];
    const before = tips[next - 1];
    const dAfter = after === undefined ? Infinity : after - s;
    const dBefore = before === undefined ? Infinity : s - before;
    const toTip = Math.min(dAfter, dBefore);
    depth[i] = Math.min(toTip, s, length - s);
    tip[i] = toTip < reach ? (dAfter <= dBefore ? next : next - 1) : -1;
  }
  return { depth, tip, reach };
}

/**
 * Calls `hit(i)` for each segment `i` (resampled point `i` to `i + 1`) that `want(i)` accepts and that comes within
 * `reach` of the target's spine, until `hit` returns true. Returns whether it stopped there.
 */
function nearSegments(
  path: Path,
  target: StrokeSpine,
  reach: number,
  want: (i: number) => boolean,
  hit: (i: number) => boolean,
): boolean {
  const m = target.x.length;
  const box = inflate(spineBox(target), reach);
  const r2 = reach * reach;
  const segments = Math.max(1, m - 1);
  for (let i = 0; i + 1 < path.n; i++) {
    if (!want(i)) continue;
    const ax = path.x[i] ?? 0;
    const ay = path.y[i] ?? 0;
    const bx = path.x[i + 1] ?? 0;
    const by = path.y[i + 1] ?? 0;
    const sx0 = Math.min(ax, bx);
    const sx1 = Math.max(ax, bx);
    const sy0 = Math.min(ay, by);
    const sy1 = Math.max(ay, by);
    if (sx1 < box.x || sx0 > box.x + box.w || sy1 < box.y || sy0 > box.y + box.h) continue;
    for (let j = 0; j < segments; j++) {
      const cx = target.x[j] ?? 0;
      const cy = target.y[j] ?? 0;
      const dx = target.x[Math.min(j + 1, m - 1)] ?? cx;
      const dy = target.y[Math.min(j + 1, m - 1)] ?? cy;
      if (
        Math.min(cx, dx) - reach > sx1 ||
        Math.max(cx, dx) + reach < sx0 ||
        Math.min(cy, dy) - reach > sy1 ||
        Math.max(cy, dy) + reach < sy0
      ) {
        continue;
      }
      if (segSegDist2(ax, ay, bx, by, cx, cy, dx, dy) <= r2) {
        if (hit(i)) return true;
        break;
      }
    }
  }
  return false;
}

/** A closed stroke (ends meet) whose filled loop holds most of the scribble: the scribble is shading it. */
function shades(target: StrokeSpine, scribble: readonly Point[]): boolean {
  const n = target.x.length;
  if (n < 3 || scribble.length === 0) return false;
  const box = spineBox(target);
  const gap = Math.hypot(
    (target.x[n - 1] ?? 0) - (target.x[0] ?? 0),
    (target.y[n - 1] ?? 0) - (target.y[0] ?? 0),
  );
  const closeEnough = Math.max(
    CLOSED_GAP_FRACTION * Math.hypot(box.w, box.h),
    4 * meanHalfWidth(target),
  );
  if (gap > closeEnough) return false;
  const loop = spinePoints(target);
  let inside = 0;
  for (const p of scribble) if (pointInPolygon(p, loop)) inside++;
  return inside >= SHADING_INSIDE_FRACTION * scribble.length;
}

/**
 * The ids of the strokes a scribble erases, in candidate order: empty when `input.stroke` is not scribble-shaped
 * (rules 1–3) or erases nothing (see the module comment). Candidates are the strokes whose bounds meet the inflated
 * box (`HitTestApi.strokesInRect`), so the strokes it hatches up to are among them. Only body contours count
 * (`strokeTouches`): a pencil's grain holes never stop a scribble from touching it. A scribble whose outline is empty
 * (a tool code ink cannot render) is tested by its spine against each candidate's outline instead; when neither has
 * an outline, the spines alone decide (the mid-leg test below measures them with both half widths).
 */
export function findScribbleEraseTargets(
  input: ScribbleInput,
  candidates: readonly ScribbleCandidate[],
  config: ScribbleConfig = SCRIBBLE_CONFIG,
): string[] {
  if (candidates.length === 0 || !eligible(input.stroke)) return [];
  const spine = strokeSpine(input.stroke);
  const scribble = analyse(spine, input.bounds, config);
  if (scribble === null) return [];
  const { path, turning } = scribble;
  const box = inflate(input.bounds, config.boxInflatePt);
  const width = meanHalfWidth(spine);
  const ownPoints = spinePoints(spine);
  const walked = pathPoints(path);
  const tips = tipArcs(scribble);
  const { depth, tip, reach } = zones(path, tips, turning.arc[turning.arc.length - 1] ?? 0);
  const tipOf = (i: number) => Math.max(tip[i] ?? -1, tip[i + 1] ?? -1);
  const erases = (candidate: ScribbleCandidate, target: StrokeSpine, targetWidth: number) => {
    const targetBounds = boundsOf(target, candidate.stroke);
    if (!mostlyInside(targetBounds, box, config.targetOverlapRatio)) return false;
    const theirs = input.outline.points.length > 0 ? null : outlineStroke(candidate.stroke);
    const touches =
      theirs === null
        ? strokeTouches(input.outline, spinePoints(target), targetWidth)
        : theirs.points.length === 0 || strokeTouches(theirs, ownPoints, width);
    if (!touches) return false;
    // Mid-leg: farther from every tip and end than the tip distance, both inks and the slack, so a zigzag that
    // overshoots a stroke a little before turning back still turns at it.
    const deep = reach + width + targetWidth + TIP_INK_SLACK_PT;
    const mid = nearSegments(
      path,
      target,
      width + targetWidth,
      (i) => Math.min(depth[i] ?? 0, depth[i + 1] ?? 0) >= deep,
      () => true,
    );
    return mid && !shades(target, walked) && analyse(target, targetBounds, config) === null;
  };
  const onTip = new Uint8Array(tips.length);
  const out: string[] = [];
  for (const candidate of candidates) {
    const target = strokeSpine(candidate.stroke);
    if (target.x.length === 0) continue;
    const targetWidth = meanHalfWidth(target);
    if (erases(candidate, target, targetWidth)) {
      out.push(candidate.id);
      continue;
    }
    nearSegments(
      path,
      target,
      width + targetWidth + TIP_INK_SLACK_PT,
      (i) => tipOf(i) >= 0 && onTip[tipOf(i)] === 0,
      (i) => {
        onTip[tipOf(i)] = 1;
        return false;
      },
    );
  }
  let landed = 0;
  for (const hit of onTip) landed += hit;
  return tips.length > 0 && landed >= BOUNDARY_TIP_FRACTION * tips.length ? [] : out;
}
