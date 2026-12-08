/**
 * `bakeTransform` (B1a §4; ADR-0002 §8): applies a matrix to a stroke's data so its outline
 * follows the matrix, within the codec's grid.
 *
 * Nib maps. Write `map(φ)` for the page angle of the direction (cos φ, sin φ) after the
 * matrix's linear part. A rotation adds its angle to every page angle; a reflection maps
 * φ → γ − φ. So the azimuth plane becomes `map(az)`; the fountain's automatic nib
 * `az + π/2 + tw` keeps its twist under rotations and negates it under reflections (mod π,
 * which is all a nib needs); a twist-only nib (`base + tw`) gets `tw' = map(base + tw) − base`;
 * an explicit or default nib becomes explicit `map(a)`.
 */
import { invariant } from '@/lib/pure/assert';
import { applyMatrix, determinant, type Matrix } from '@/lib/pure/geometry';
import {
  calligraphyToPageRadians,
  FOUNTAIN_DEFAULT_NIB_DEG,
  HIGHLIGHTER_DEFAULT_NIB_DEG,
} from './pens';
import { TWO_PI, clampPosition, snapNib } from './quant';
import { assertValidStroke, isValidShape } from './stroke';
import { SHAPE_KIND, TOOL, type SampleColumns, type ShapeFit, type StrokeData } from './types';

/** Options for `bakeTransform`. */
export interface BakeOptions {
  /** Multiply the width by √|det| (default true). */
  readonly scaleWidth?: boolean;
}

/** Relative tolerance of the similarity test (a² + b² = c² + d², ac + bd = 0). */
export const SIMILARITY_TOLERANCE = 1e-9;

function wrap(a: number): number {
  const r = a % TWO_PI;
  return r < 0 ? r + TWO_PI : r === 0 ? 0 : r;
}

/** The page angle of direction φ after the linear part of `m`. */
function mapAngle(m: Matrix, phi: number): number {
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  return Math.atan2(m[1] * c + m[3] * s, m[0] * c + m[2] * s);
}

/**
 * True when `m`'s linear part is a rotation or reflection times a uniform scale. False when
 * the squared column lengths overflow (`Infinity <= Infinity` would otherwise pass any
 * stretch, B1a review R2-1).
 */
export function isSimilarity(m: Matrix): boolean {
  const [a, b, c, d] = m;
  const p = a * a + b * b;
  const q = c * c + d * d;
  const scale = Math.max(p, q);
  return (
    Number.isFinite(scale) &&
    Math.abs(p - q) <= SIMILARITY_TOLERANCE * scale &&
    Math.abs(a * c + b * d) <= SIMILARITY_TOLERANCE * scale
  );
}

/** Calligraphy degrees of a y-down page angle, mod 180, at 0.01°. */
function toCalligraphy(pageAngle: number): number {
  const deg = (-pageAngle * 180) / Math.PI;
  const r = ((deg % 180) + 180) % 180;
  const snapped = snapNib(r);
  return snapped === 'auto' ? 0 : snapped;
}

function mapPoints(m: Matrix, params: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < params.length; i += 2) {
    const p = applyMatrix(m, { x: params[i] ?? 0, y: params[i + 1] ?? 0 });
    out.push(p.x, p.y);
  }
  return out;
}

function bakeShape(fit: ShapeFit, m: Matrix): ShapeFit {
  const p = fit.params;
  if (fit.kind !== SHAPE_KIND.rectangle && fit.kind !== SHAPE_KIND.ellipse) {
    return { kind: fit.kind, params: mapPoints(m, p) };
  }
  const [cx = 0, cy = 0, sx = 0, sy = 0, theta = 0] = p;
  const centre = applyMatrix(m, { x: cx, y: cy });
  if (isSimilarity(m)) {
    const k = Math.sqrt(Math.abs(determinant(m)));
    return { kind: fit.kind, params: [centre.x, centre.y, sx * k, sy * k, mapAngle(m, theta)] };
  }
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  if (fit.kind === SHAPE_KIND.rectangle) {
    // Corners (−,−), (+,−), (+,+), (−,+) in the rectangle's frame, mapped: a polygon.
    const corners: number[] = [];
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const x = cx + (u * sx * c) / 2 - (v * sy * s) / 2;
      const y = cy + (u * sx * s) / 2 + (v * sy * c) / 2;
      corners.push(x, y);
    }
    return { kind: SHAPE_KIND.polygon, params: mapPoints(m, corners) };
  }
  // Ellipse: M = L·R(θ)·diag(rx, ry); its singular values and left vectors via M·Mᵀ.
  const m00 = (m[0] * c + m[2] * s) * sx;
  const m10 = (m[1] * c + m[3] * s) * sx;
  const m01 = (-m[0] * s + m[2] * c) * sy;
  const m11 = (-m[1] * s + m[3] * c) * sy;
  const pp = m00 * m00 + m01 * m01;
  const qq = m00 * m10 + m01 * m11;
  const rr = m10 * m10 + m11 * m11;
  const mean = (pp + rr) / 2;
  const disc = Math.sqrt(((pp - rr) / 2) ** 2 + qq * qq);
  const angle = 0.5 * Math.atan2(2 * qq, pp - rr);
  return {
    kind: SHAPE_KIND.ellipse,
    params: [
      centre.x,
      centre.y,
      Math.sqrt(mean + disc),
      Math.sqrt(Math.max(0, mean - disc)),
      angle,
    ],
  };
}

/**
 * Applies `m` to a stroke: samples map exactly, the width scales by √|det| (unless
 * `scaleWidth` is false), the azimuth plane follows the matrix's rotation and reflection, the
 * nib direction rotates through the term that carries it (see the file header), a default
 * nib becomes explicit, and the shape follows (a similarity keeps its kind; otherwise a
 * rectangle becomes a polygon and an ellipse is refitted; a baked shape that fails
 * `isValidShape` is dropped). Sample positions are clamped to ±`MAX_ABS_POSITION`.
 * `createdAt` is unchanged. Throws when `m` is singular or not finite.
 *
 * Returns the input stroke unchanged (the same object) when an extreme finite matrix would
 * make the result unencodable (B1a review R2-1, ruling P8): a raw mapped coordinate (before
 * `clampPosition`) that is not finite, an f32 scaled width that is not finite or not > 0, or
 * a baked shape parameter that is not finite. A finite baked shape outside ±2^44 still only
 * drops the shape (R1.6).
 */
export function bakeTransform(
  stroke: StrokeData,
  m: Matrix,
  options: BakeOptions = {},
): StrokeData {
  assertValidStroke(stroke);
  const det = determinant(m);
  invariant(
    m.every((v) => Number.isFinite(v)) && Number.isFinite(det) && det !== 0,
    'matrix must be finite and invertible',
  );
  const reflect = det < 0;
  const s = stroke.samples;
  const n = s.x.length;
  const scaleWidth = options.scaleWidth ?? true;
  const width = scaleWidth ? stroke.style.width * Math.sqrt(Math.abs(det)) : stroke.style.width;
  const width32 = Math.fround(width);
  if (!(Number.isFinite(width32) && width32 > 0)) {
    return stroke;
  }
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const xi = s.x[i] ?? 0;
    const yi = s.y[i] ?? 0;
    const rx = m[0] * xi + m[2] * yi + m[4];
    const ry = m[1] * xi + m[3] * yi + m[5];
    if (!Number.isFinite(rx) || !Number.isFinite(ry)) {
      return stroke;
    }
    // Clamped to the codec's range as erase and ingest do (a no-op for in-range results).
    x[i] = clampPosition(rx);
    y[i] = clampPosition(ry);
  }
  // The samples stay the truth: a baked shape that is no longer valid (out of range, f32
  // overflow) is dropped, as erase drops shapes; a non-finite one keeps the whole stroke.
  const shape = stroke.shape ? bakeShape(stroke.shape, m) : undefined;
  if (shape !== undefined && !shape.params.every((v) => Number.isFinite(v))) {
    return stroke;
  }
  const azimuth = s.azimuth ? s.azimuth.map((a) => wrap(mapAngle(m, a))) : undefined;

  const { tool } = stroke;
  let nibAngle = stroke.style.nibAngle;
  let twist = s.twist ? Float64Array.from(s.twist) : undefined;
  if (nibAngle !== 'auto') {
    nibAngle = toCalligraphy(mapAngle(m, calligraphyToPageRadians(nibAngle)));
    if (twist && reflect) twist = twist.map((t) => wrap(-t));
  } else if (tool === TOOL.fountain || tool === TOOL.highlighter) {
    const base = calligraphyToPageRadians(
      tool === TOOL.fountain ? FOUNTAIN_DEFAULT_NIB_DEG : HIGHLIGHTER_DEFAULT_NIB_DEG,
    );
    if (tool === TOOL.fountain && azimuth) {
      if (twist && reflect) twist = twist.map((t) => wrap(-t));
    } else if (twist) {
      twist = twist.map((t) => wrap(mapAngle(m, base + t) - base));
    } else {
      nibAngle = toCalligraphy(mapAngle(m, base));
    }
  } else if (twist && reflect) {
    twist = twist.map((t) => wrap(-t));
  }

  const samples: SampleColumns = {
    x,
    y,
    t: Float64Array.from(s.t),
    ...(s.pressure ? { pressure: Float64Array.from(s.pressure) } : {}),
    ...(s.altitude && azimuth ? { altitude: Float64Array.from(s.altitude), azimuth } : {}),
    ...(twist ? { twist } : {}),
  };
  return {
    tool,
    style: {
      ...stroke.style,
      width,
      nibAngle,
    },
    algorithmVersion: stroke.algorithmVersion,
    createdAt: stroke.createdAt,
    ...(stroke.audio ? { audio: stroke.audio } : {}),
    ...(shape !== undefined && isValidShape(shape) ? { shape } : {}),
    pressureMode: stroke.pressureMode,
    samples,
  };
}
