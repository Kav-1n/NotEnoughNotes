/**
 * Stroked centrelines for the constant-width pens (B7f, owner decision PDF-2 1A, ADR-0005 §3 amendment proposed in
 * docs/notes/B7f.md). The engine draws the fineliner (tool 3) with a constant half-width, round caps and no pressure,
 * speed or taper term, so the PDF can stroke its centreline at width `w` with round caps and joins (`1 J 1 j`) instead
 * of filling its outline. The highlighter (tool 4) has no pressure, speed or taper term either, but its chisel's
 * half-width follows the stroke's direction (`w/2` across a horizontal swipe with the default nib, up to 0.527 w at
 * 18° from it and `w/6` along the nib), so it is stroked at the middle of its half-widths with flat caps and round
 * joins (`0 J 1 j`). The centreline is the centre the engine draws through its kept points (without the points its
 * end-noise rule skips): quadratics through the midpoints of the kept segments, and corners where the engine caps a
 * turn of more than 90°. It is written as smooth cubic Béziers (`fit.ts`) within `OUTLINE_EPSILON_PT` of that centre,
 * with sharp corners kept, at 0.1 pt (the points that set a flat cap's direction at 0.01 pt). The engine's centre,
 * not the polyline through the kept points: the drawn stroke cuts each kept point's corner by up to a few tenths of a
 * point, so a curve through the points would stray outside the drawing by that much.
 *
 * Every centreline is checked against the engine's outline before it is used: when the two regions lie more than
 * `CENTRELINE_PARITY_PT` apart anywhere (a curved or turning highlighter, a very wide fineliner's tight loop or sharp
 * turn), the stroke keeps its filled outline. Dots, short highlighter strokes (the tap's chisel ends) and every other
 * tool keep their outlines too. Dashed and dotted strokes draw solid in the engine today (types.ts), so they export
 * solid, without a dash pattern. Worker code.
 */
import { TOOL, outlineStroke, penProfile, strokeSpine, type Outline, type StrokeData } from '@/ink';
import { num } from './content';
import { engineCentre, fitCentreline } from './fit';
import { OUTLINE_EPSILON_PT } from './paths';
import {
  PolygonRegion,
  StrokeRegion,
  outlinePolygons,
  regionDistance,
  type LineCap,
} from './parity';

/**
 * The farthest (pt) an exported centreline's ink may lie from the engine's filled outline: the fit's bound plus two
 * coordinate steps (0.3 pt + 2 × 0.1 pt), the same order as the filled outline's own simplification error, and about
 * a quarter of the thinnest default ink line.
 */
export const CENTRELINE_PARITY_PT = 0.5;

/** Sample spacing (pt) of the export's parity check; the check adds half of it to what it measures. */
export const CENTRELINE_CHECK_SPACING_PT = 0.2;

/** A stroke written as a stroked centreline. */
export interface Centreline {
  /** Path operators (`m`, then `l` and `c`), without a paint operator. */
  readonly parts: readonly string[];
  /** The written path flattened within `FIT_FLATNESS_PT` (x, y pairs): what the PDF strokes. */
  readonly points: Float64Array;
  /** Line width (pt) as written (`w`), rounded to 0.01. */
  readonly lineWidth: number;
  /** Line cap (`J`): 1 round, 0 butt. The join is always round (`1 j`). */
  readonly cap: 0 | 1;
}

/** The engine's kept points (the spine's samples with repeats merged), their half-widths and running lengths. */
interface KeptSpine {
  readonly x: number[];
  readonly y: number[];
  readonly r: number[];
  readonly run: number[];
}

function keptSpine(stroke: StrokeData): KeptSpine {
  const spine = strokeSpine(stroke);
  const out: KeptSpine = { x: [], y: [], r: [], run: [] };
  for (let i = 0; i < spine.x.length; i++) {
    const x = spine.x[i] ?? 0;
    const y = spine.y[i] ?? 0;
    const k = out.x.length;
    if (k > 0 && x === out.x[k - 1] && y === out.y[k - 1]) continue;
    // As the core measures it (`coreAdd`): the running length of the kept points.
    const dx = (out.x[k - 1] ?? x) - x;
    const dy = (out.y[k - 1] ?? y) - y;
    out.run.push(k === 0 ? 0 : (out.run[k - 1] ?? 0) + Math.sqrt(dx * dx + dy * dy));
    out.x.push(x);
    out.y.push(y);
    out.r.push(spine.halfWidth[i] ?? 0);
  }
  return out;
}

/** The line cap of a tool that exports as a centreline, or null for a tool that keeps its outline. */
function centrelineCap(tool: number): LineCap | null {
  if (tool === TOOL.fineliner) return 'round';
  if (tool === TOOL.highlighter) return 'butt';
  return null;
}

/**
 * The stroke's centreline as it would be written, before the parity check, or null when it keeps its filled outline
 * (another tool, a dot, a short highlighter stroke).
 */
export function centrelineCandidate(stroke: StrokeData): Centreline | null {
  const cap = centrelineCap(stroke.tool);
  if (cap === null) return null;
  const profile = penProfile(stroke.tool, Math.fround(stroke.style.width));
  if (profile.taperStart > 0 || profile.taperEnd > 0) return null;
  let spine: KeptSpine;
  try {
    spine = keptSpine(stroke);
  } catch {
    return null;
  }
  const K = spine.x.length;
  if (K < 2) return null;
  const total = spine.run[K - 1] ?? 0;
  // Below its short range a highlighter stroke takes the tap's chisel ends.
  if (total < profile.shortRange) return null;

  // The kept points the outline steps through: the end-noise rule skips the points (never the first or the last)
  // closer than `endNoise` to the end. A flat end cap still faces the last kept segment, so butt caps keep its start.
  const noise = Math.min(profile.endNoise, total);
  const index: number[] = [];
  let minR = Infinity;
  let maxR = 0;
  for (let k = 0; k < K; k++) {
    const skipped = k > 0 && k < K - 1 && total - (spine.run[k] ?? 0) < noise;
    if (!skipped) {
      const r = spine.r[k] ?? 0;
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
    }
    if (!skipped || (cap === 'butt' && k === K - 2)) index.push(k);
  }
  const points = new Float64Array(index.length * 2);
  index.forEach((k, i) => {
    points[2 * i] = spine.x[k] ?? 0;
    points[2 * i + 1] = spine.y[k] ?? 0;
  });

  // Flat caps sit across the first and the last kept segment, which the engine's centre leaves and joins along: the fit
  // keeps both of its end segments whole and writes their points finer.
  const flat = cap === 'butt';
  const fitted = fitCentreline(engineCentre(points), { eps: OUTLINE_EPSILON_PT, flat });
  if (fitted === null) return null;
  const lineWidth = Number(num(minR + maxR, 2));
  if (!(lineWidth > 0)) return null;
  return { parts: fitted.parts, points: fitted.points, lineWidth, cap: flat ? 0 : 1 };
}

/**
 * How far (pt) the stroked centreline's ink lies from the engine's filled outline at most, measured on boundary
 * samples `spacing` pt apart (the true distance is at most this plus `spacing / 2`); Infinity when the outline is
 * empty or cannot be built. `outline`: the stroke's outline when the caller has it. Stops once the distance exceeds
 * `limit`, returning a value above it; a distance of at most `within` may come back as any value up to it
 * (`regionDistance`).
 */
export function centrelineDistance(
  stroke: StrokeData,
  line: Centreline,
  spacing: number,
  outline?: Outline,
  limit = Infinity,
  within = 0,
): number {
  let engine: PolygonRegion;
  try {
    engine = new PolygonRegion(outlinePolygons(outline ?? outlineStroke(stroke)));
  } catch {
    return Infinity;
  }
  const region = new StrokeRegion(
    line.points,
    line.lineWidth / 2,
    line.cap === 1 ? 'round' : 'butt',
  );
  return regionDistance(engine, region, spacing, limit, within);
}

/**
 * The stroke as a stroked centreline, or null when it keeps its filled outline (another tool, a dot, a short
 * highlighter stroke, or a centreline that would lie more than `CENTRELINE_PARITY_PT` from the outline). `outline`:
 * the stroke's outline when the caller has it.
 */
export function strokeCentreline(stroke: StrokeData, outline?: Outline): Centreline | null {
  const line = centrelineCandidate(stroke);
  if (line === null) return null;
  const limit = CENTRELINE_PARITY_PT - CENTRELINE_CHECK_SPACING_PT / 2;
  // Only the verdict matters here, so distances up to the limit are not measured exactly.
  const apart = centrelineDistance(
    stroke,
    line,
    CENTRELINE_CHECK_SPACING_PT,
    outline,
    limit,
    limit,
  );
  return apart <= limit ? line : null;
}
