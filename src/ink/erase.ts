/**
 * `sliceStroke` (shared by the precise eraser and B1b's split above 20,000 samples) and the
 * precise eraser (B1a §4; ADR-0003 §2: pieces keep tool, style and `createdAt`).
 */
import { invariant } from '@/lib/pure/assert';
import type { Point } from '@/lib/pure/geometry';
import { strokeSpine } from './outline';
import { TWO_PI, clampPosition, snapPos } from './quant';
import { MAX_AUDIO_OFFSET_MS, assertValidStroke } from './stroke';
import type { SampleColumns, StrokeData } from './types';

/** A closed range of fractional sample indices (`from ≤ to`). */
export interface SampleRange {
  readonly from: number;
  readonly to: number;
}

/** Ternary-search steps for a capsule's closest approach (interval shrinks to (2/3)⁶⁰ ≈ 3e-11). */
export const ERASE_MIN_STEPS = 60;
/** Bisection steps for a cut position (2⁻⁵⁰ of a segment). */
export const ERASE_CUT_STEPS = 50;

function lerpAt(col: Float64Array, u: number): number {
  const i = Math.floor(u);
  const f = u - i;
  const a = col[i] ?? 0;
  if (f === 0) {
    return a;
  }
  return a + ((col[i + 1] ?? a) - a) * f;
}

function wrapAngle(a: number): number {
  const r = a % TWO_PI;
  return r < 0 ? r + TWO_PI : r;
}

function angleAt(col: Float64Array, u: number): number {
  const i = Math.floor(u);
  const f = u - i;
  const a = col[i] ?? 0;
  if (f === 0) {
    return a;
  }
  const b = col[i + 1] ?? a;
  let d = (b - a + Math.PI) % TWO_PI;
  if (d < 0) d += TWO_PI;
  return wrapAngle(a + (d - Math.PI) * f);
}

/**
 * Cuts a stroke into pieces, one per range of fractional sample indices (clamped to the
 * stroke). Integer positions keep their samples; fractional ends are interpolated (azimuth
 * and twist along the shorter arc; x and y snapped to the 1/64 pt grid). Each piece keeps tool, style, `algorithmVersion`,
 * `createdAt` and pressure mode, drops the shape, restarts `t` at 0 and advances
 * `audio.offsetMs` by the piece's start time (whole ms).
 */
export function sliceStroke(stroke: StrokeData, ranges: readonly SampleRange[]): StrokeData[] {
  assertValidStroke(stroke);
  const s = stroke.samples;
  const last = s.x.length - 1;
  const t0 = s.t[0] ?? 0;
  return ranges.map((range) => {
    invariant(Number.isFinite(range.from) && Number.isFinite(range.to), 'range must be finite');
    invariant(range.from <= range.to, 'range.from must be ≤ range.to');
    const from = Math.min(last, Math.max(0, range.from));
    const to = Math.min(last, Math.max(0, range.to));
    const at: number[] = [from];
    for (let i = Math.floor(from) + 1; i < to; i++) {
      at.push(i);
    }
    if (to > from) {
      at.push(to);
    }
    const tFrom = lerpAt(s.t, from);
    const col = (src: Float64Array, angle: boolean): Float64Array =>
      Float64Array.from(at, (u) => (angle ? angleAt(src, u) : lerpAt(src, u)));
    // Interpolated cut positions snap to the codec's 1/64 pt grid, so a piece is stored
    // exactly as it was measured (and a sliver shorter than the grid collapses to length 0).
    const pos = (src: Float64Array): Float64Array =>
      Float64Array.from(at, (u) =>
        u === Math.floor(u) ? lerpAt(src, u) : snapPos(clampPosition(lerpAt(src, u))),
      );
    const t = Float64Array.from(at, (u) => Math.max(0, lerpAt(s.t, u) - tFrom));
    const samples: SampleColumns = {
      x: pos(s.x),
      y: pos(s.y),
      t,
      ...(s.pressure ? { pressure: col(s.pressure, false) } : {}),
      ...(s.altitude && s.azimuth
        ? { altitude: col(s.altitude, false), azimuth: col(s.azimuth, true) }
        : {}),
      ...(s.twist ? { twist: col(s.twist, true) } : {}),
    };
    const piece: StrokeData = {
      tool: stroke.tool,
      style: stroke.style,
      algorithmVersion: stroke.algorithmVersion,
      createdAt: stroke.createdAt,
      ...(stroke.audio
        ? {
            audio: {
              recordingId: stroke.audio.recordingId,
              offsetMs: Math.min(
                MAX_AUDIO_OFFSET_MS,
                stroke.audio.offsetMs + Math.max(0, Math.round(tFrom - t0)),
              ),
            },
          }
        : {}),
      pressureMode: stroke.pressureMode,
      samples,
    };
    return piece;
  });
}

function distToPath2(path: readonly Point[], px: number, py: number): number {
  let best = Infinity;
  const first = path[0] ?? { x: 0, y: 0 };
  if (path.length === 1) {
    return (first.x - px) ** 2 + (first.y - py) ** 2;
  }
  for (let j = 0; j + 1 < path.length; j++) {
    const a = path[j] ?? first;
    const b = path[j + 1] ?? a;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    let u = l2 > 0 ? ((px - a.x) * dx + (py - a.y) * dy) / l2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const d = (a.x + u * dx - px) ** 2 + (a.y + u * dy - py) ** 2;
    if (d < best) best = d;
  }
  return best;
}

/** The length of a piece's (snapped) spine; pieces of length 0 are dropped. */
function pieceLength(piece: StrokeData): number {
  const { x, y } = piece.samples;
  let len = 0;
  for (let i = 1; i < x.length; i++) {
    len += Math.sqrt(((x[i] ?? 0) - (x[i - 1] ?? 0)) ** 2 + ((y[i] ?? 0) - (y[i - 1] ?? 0)) ** 2);
  }
  return len;
}

/**
 * Precise eraser: `null` when the capsule path (`eraserPath` widened by `radius`) misses the
 * stroke, else the remaining non-zero-length pieces (maybe none). A spine point is erased when
 * it lies within `radius` + its half-width of the path; cuts fall at the exact crossings. The
 * pieces store the filtered spine (`stabiliser` 0) with the effective pressure as a measured
 * plane (a `'none'` stroke stays `'none'`) and the original angle planes, so kept ink does not
 * move outside a short window at the new ends (see `docs/notes/B1a.md`).
 */
export function preciseErase(
  stroke: StrokeData,
  eraserPath: readonly Point[],
  radius: number,
): StrokeData[] | null {
  if (eraserPath.length === 0) {
    return null;
  }
  const spine = strokeSpine(stroke);
  const n = spine.x.length;
  const sx = spine.x;
  const sy = spine.y;
  const hw = spine.halfWidth;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of eraserPath) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }

  const erased: [number, number][] = [];
  if (n === 1) {
    const r = radius + (hw[0] ?? 0);
    if (distToPath2(eraserPath, sx[0] ?? 0, sy[0] ?? 0) <= r * r) {
      erased.push([0, 0]);
    }
  }
  for (let i = 0; i + 1 < n; i++) {
    const ax = sx[i] ?? 0;
    const ay = sy[i] ?? 0;
    const bx = sx[i + 1] ?? 0;
    const by = sy[i + 1] ?? 0;
    const ha = hw[i] ?? 0;
    const hb = hw[i + 1] ?? 0;
    const reach = radius + Math.max(ha, hb);
    if (
      Math.max(ax, bx) + reach < minX ||
      Math.min(ax, bx) - reach > maxX ||
      Math.max(ay, by) + reach < minY ||
      Math.min(ay, by) - reach > maxY
    ) {
      continue;
    }
    // g(u) = dist(p(u), path segment) − radius − hw(u) is convex on each path segment.
    const segCount = Math.max(1, eraserPath.length - 1);
    for (let j = 0; j < segCount; j++) {
      const seg = eraserPath.slice(j, j + 2);
      const g = (u: number): number =>
        Math.sqrt(distToPath2(seg, ax + (bx - ax) * u, ay + (by - ay) * u)) -
        radius -
        (ha + (hb - ha) * u);
      let lo = 0;
      let hi = 1;
      for (let k = 0; k < ERASE_MIN_STEPS; k++) {
        const m1 = lo + (hi - lo) / 3;
        const m2 = hi - (hi - lo) / 3;
        if (g(m1) <= g(m2)) hi = m2;
        else lo = m1;
      }
      let um = (lo + hi) / 2;
      if (g(0) <= g(um)) um = 0;
      if (g(1) < g(um)) um = 1;
      if (g(um) > 0) {
        continue;
      }
      let left = 0;
      if (g(0) > 0) {
        let a = 0;
        let b = um;
        for (let k = 0; k < ERASE_CUT_STEPS; k++) {
          const m = (a + b) / 2;
          if (g(m) > 0) a = m;
          else b = m;
        }
        left = b;
      }
      let right = 1;
      if (g(1) > 0) {
        let a = um;
        let b = 1;
        for (let k = 0; k < ERASE_CUT_STEPS; k++) {
          const m = (a + b) / 2;
          if (g(m) > 0) b = m;
          else a = m;
        }
        right = a;
      }
      erased.push([i + left, i + right]);
    }
  }
  if (erased.length === 0) {
    return null;
  }
  erased.sort((p, q) => p[0] - q[0]);
  const kept: SampleRange[] = [];
  let cursor = 0;
  for (const [a, b] of erased) {
    if (a > cursor) {
      kept.push({ from: cursor, to: a });
    }
    cursor = Math.max(cursor, b);
  }
  if (cursor < n - 1) {
    kept.push({ from: cursor, to: n - 1 });
  }

  const s = stroke.samples;
  const none = stroke.pressureMode === 'none';
  const spineStroke: StrokeData = {
    tool: stroke.tool,
    style: { ...stroke.style, stabiliser: 0 },
    algorithmVersion: stroke.algorithmVersion,
    createdAt: stroke.createdAt,
    ...(stroke.audio ? { audio: stroke.audio } : {}),
    pressureMode: none ? 'none' : 'measured',
    samples: {
      x: sx,
      y: sy,
      t: spine.t,
      ...(none ? {} : { pressure: spine.pressure }),
      ...(s.altitude && s.azimuth ? { altitude: s.altitude, azimuth: s.azimuth } : {}),
      ...(s.twist ? { twist: s.twist } : {}),
    },
  };
  return sliceStroke(spineStroke, kept).filter((piece) => pieceLength(piece) > 0);
}
