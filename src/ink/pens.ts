/**
 * The pens (ADR-0002 §7 as amended, B1a §3, B1p): width formulas, nib angles and the per-pen
 * freehand constants for the four P0 pens, the pencil (5) and tape (6). Angles here are y-down
 * page radians unless named otherwise; stored nib angles are calligraphy degrees
 * (counter-clockwise on screen), so a calligraphy angle `a` is the page direction (cos a, −sin a).
 * Altitudes are radians from the page (π/2 = an upright pen).
 */
import { HALF_PI } from './quant';
import { TOOL, type StrokeData, type ToolCode } from './types';

/** Smallest outline radius (upstream perfect-freehand `MIN_RADIUS`). */
export const MIN_RADIUS = 0.01;

/** Time constant of the automatic fountain nib's smoothing (ms). */
export const AUTO_NIB_TAU_MS = 30;

/** Below this smoothed weight the automatic nib uses the latest raw angle (a vertical pen). */
export const AUTO_NIB_MIN_WEIGHT = 1e-9;

/** Calligraphy default of the fountain nib without angle planes (classic italic). */
export const FOUNTAIN_DEFAULT_NIB_DEG = 45;

/** Calligraphy default of the highlighter's long side (vertical). */
export const HIGHLIGHTER_DEFAULT_NIB_DEG = 90;

/**
 * Pencil width factor at zero pressure: `wP(p) = 0.65 + 0.35·p` (p clamped to [0, 1]), so a
 * feather-light line keeps 65 % of the lead's width and a full press reaches 100 %. A pencil
 * point spreads less with pressure than a ballpoint's 0.6–1.0; the shading (coverage) carries
 * most of the pressure response.
 */
export const PENCIL_PRESSURE_WIDTH_MIN = 0.65;

/**
 * Altitude (radians) below which a pencil starts to widen: the lead's side starts to touch
 * the paper once the pencil leans further than 30° from upright (altitude under 60°).
 */
export const PENCIL_TILT_ONSET = Math.PI / 3;

/**
 * Upper bound of the tilt width factor `wT`, reached with the pencil flat on the page
 * (altitude 0): a lead on its side draws up to 2.5 × the upright width, the broad shading
 * stroke of a real pencil, while `maxFootprintRadius` (hover, bounds) stays modest.
 */
export const PENCIL_MAX_TILT_WIDEN = 2.5;

/** perfect-freehand smoothing of the pencil (upstream's default, as the round P0 pens). */
export const PENCIL_SMOOTHING = 0.5;

/** perfect-freehand smoothing of the tape (constant width, so upstream's default suffices). */
export const TAPE_SMOOTHING = 0.5;

/**
 * Alpha digits of a revealed tape strip (`#RRGGBBAA`): 0x4D = 77/255 ≈ 30 % opacity, the value
 * the tape contrast table (B1p note) supports for every `ink.pen.*` colour on every paper.
 * B3x writes it when the user reveals a strip; `isTapeRevealed` reads it.
 */
export const TAPE_REVEALED_ALPHA = '4D';

/**
 * The pencil's tilt amount τ in [0, 1]: 0 at or above `PENCIL_TILT_ONSET`, rising linearly to
 * 1 with the pencil flat (altitude 0). Non-increasing in altitude; NaN counts as upright.
 */
export function pencilTilt(altitude: number): number {
  const t = 1 - altitude / PENCIL_TILT_ONSET;
  return t > 0 ? (t < 1 ? t : 1) : 0;
}

/** The pencil's pressure width factor `wP(p)` (non-decreasing, 0.65 to 1; NaN counts as 0). */
export function pencilPressureWiden(p: number): number {
  const q = p > 0 ? (p < 1 ? p : 1) : 0;
  return PENCIL_PRESSURE_WIDTH_MIN + (1 - PENCIL_PRESSURE_WIDTH_MIN) * q;
}

/**
 * The pencil's tilt width factor `wT(alt) = 1 + (PENCIL_MAX_TILT_WIDEN − 1)·τ²`: exactly 1 for
 * an upright pencil (altitude ≥ `PENCIL_TILT_ONSET`, so π/2 too), non-increasing in altitude,
 * at most `PENCIL_MAX_TILT_WIDEN`. The square keeps small leans close to the upright width.
 */
export function pencilTiltWiden(altitude: number): number {
  const t = pencilTilt(altitude);
  return 1 + (PENCIL_MAX_TILT_WIDEN - 1) * t * t;
}

/** Cap style at a stroke end. */
export type CapStyle = 'round' | 'flat';

/** Per-pen freehand settings. */
export interface PenProfile {
  /** perfect-freehand `smoothing`: offset points closer than `width × smoothing` are skipped. */
  readonly smoothing: number;
  /** Taper lengths in pt (0 = none). */
  readonly taperStart: number;
  readonly taperEnd: number;
  readonly cap: CapStyle;
  /** End points closer than this to the end are skipped as noise (pt). */
  readonly endNoise: number;
  /**
   * Length (pt) below which the short-stroke rule blends the outline toward the tap's shape
   * (0 = the pen needs no blend). See `shortWeight` in `core.ts` and the ink README.
   */
  readonly shortRange: number;
}

/** True for the tools the ink engine draws: the integer codes 1–6 (P0 pens, pencil, tape). */
export function canRender(stroke: Pick<StrokeData, 'tool'>): boolean {
  return Number.isInteger(stroke.tool) && stroke.tool >= 1 && stroke.tool <= 6;
}

const INK_HEX = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;

/**
 * True for a revealed tape strip: tool 6 whose colour alpha is not `FF` (B3x writes
 * `TAPE_REVEALED_ALPHA`). A colour without alpha digits is opaque; a malformed colour is not
 * revealed. B3x and B7 share this one rule.
 */
export function isTapeRevealed(stroke: Pick<StrokeData, 'tool' | 'style'>): boolean {
  if (stroke.tool !== TOOL.tape) {
    return false;
  }
  const m = INK_HEX.exec(stroke.style.color);
  return m !== null && (m[1] ?? 'FF').toUpperCase() !== 'FF';
}

/**
 * Freehand settings for a pen at `width`. Smoothing 0.5 is upstream's default; the fountain
 * uses 0.35 so its angle-driven width changes keep more outline points. End noise is
 * upstream's 3 pt, scaled to 0.2 × width for thin pens. The fountain tapers both ends over
 * 2 × width, clamped to 2–16 pt (bounded windows instead of the total length). Short-stroke
 * ranges: the fountain blends until its two tapers stop overlapping (taperStart + taperEnd)
 * and the stroke is at least four widths long (so even a stroke drawn along the nib, at its
 * thinnest, covers most of the round tap's area once the blend ends);
 * the highlighter until the chisel's long side (one width), where its flat-capped band already
 * covers at least the chisel tap's area; the round untapered pens need no blend (their round
 * caps already reach the tap's radius). The pencil is a round untapered pen
 * (`PENCIL_SMOOTHING`); the tape has flat caps (`TAPE_SMOOTHING`) and no short-stroke blend
 * (a tape tap is the round dot of B1a's default pens; any longer tape is a flat band).
 */
export function penProfile(tool: ToolCode, width: number): PenProfile {
  const endNoise = Math.min(3, 0.2 * width);
  if (tool === TOOL.pencil) {
    return {
      smoothing: PENCIL_SMOOTHING,
      taperStart: 0,
      taperEnd: 0,
      cap: 'round',
      endNoise,
      shortRange: 0,
    };
  }
  if (tool === TOOL.tape) {
    return {
      smoothing: TAPE_SMOOTHING,
      taperStart: 0,
      taperEnd: 0,
      cap: 'flat',
      endNoise,
      shortRange: 0,
    };
  }
  if (tool === TOOL.fountain) {
    const taper = Math.min(16, Math.max(2, 2 * width));
    return {
      smoothing: 0.35,
      taperStart: taper,
      taperEnd: taper,
      cap: 'round',
      endNoise,
      shortRange: Math.max(2 * taper, 4 * width),
    };
  }
  if (tool === TOOL.highlighter) {
    return {
      smoothing: 0.5,
      taperStart: 0,
      taperEnd: 0,
      cap: 'flat',
      endNoise,
      shortRange: width,
    };
  }
  return { smoothing: 0.5, taperStart: 0, taperEnd: 0, cap: 'round', endNoise, shortRange: 0 };
}

/**
 * Half the pen's width across a segment with unit direction (ux, uy), nib unit vector
 * (nx, ny) and effective pressure `p` (ADR-0002 §7, verbatim):
 * ballpoint `base × (0.6 + 0.4p)`; fountain `base × (0.35 + 0.65·|sin(θstroke − θnib)|) ×
 * (0.7 + 0.3p)`; fineliner constant; highlighter a chisel with long side `width` along the
 * nib and short side `width / 3`, whose sweep is `(w/2)|sin| + (w/6)|cos|` wide (half);
 * pencil `half × wP(p) × wT(altitude)` (B1p); tape constant `half`. Only the pencil reads
 * `altitude` (radians, π/2 = upright, the default).
 */
export function penHalfWidth(
  tool: ToolCode,
  width: number,
  p: number,
  ux: number,
  uy: number,
  nx: number,
  ny: number,
  altitude: number = HALF_PI,
): number {
  const half = width / 2;
  switch (tool) {
    case TOOL.pencil:
      return half * pencilPressureWiden(p) * pencilTiltWiden(altitude);
    case TOOL.ballpoint:
      return half * (0.6 + 0.4 * p);
    case TOOL.fountain: {
      const sin = Math.abs(ux * ny - uy * nx);
      return half * (0.35 + 0.65 * sin) * (0.7 + 0.3 * p);
    }
    case TOOL.highlighter: {
      const sin = Math.abs(ux * ny - uy * nx);
      const cos = Math.abs(ux * nx + uy * ny);
      return half * sin + (width / 6) * cos;
    }
    default:
      return half;
  }
}

/**
 * Half the tap's extent across a stroke moving along (ux, uy): the round dot's radius for the
 * round pens (the fountain's dot is its full width), and the chisel's sweep half-width
 * (`penHalfWidth`) for the highlighter, whose tap is the chisel itself. The pencil's tap
 * follows its pressure and tilt (`altitude`, default upright).
 */
export function tapHalfWidth(
  tool: ToolCode,
  width: number,
  p: number,
  ux: number,
  uy: number,
  nx: number,
  ny: number,
  altitude: number = HALF_PI,
): number {
  return tool === TOOL.highlighter
    ? penHalfWidth(tool, width, p, ux, uy, nx, ny, altitude)
    : penHalfWidth(tool, width, p, -ny, nx, nx, ny, altitude);
}

/**
 * The largest half-width any sample of the stroke can reach (before the 1.02 cap factor):
 * the pencil's widest tilt (`PENCIL_MAX_TILT_WIDEN` × half) included.
 */
export function maxHalfWidth(tool: ToolCode, width: number): number {
  const half = width / 2;
  if (tool === TOOL.pencil) {
    return half * PENCIL_MAX_TILT_WIDEN;
  }
  return tool === TOOL.highlighter ? Math.sqrt(half * half + (width / 6) * (width / 6)) : half;
}

/**
 * A radius that contains every outline point around its spine point: 1.02 × the largest
 * half-width (perfect-freehand's flat caps reach 0.51 × the full width), at least
 * `MIN_RADIUS`.
 */
export function maxFootprintRadius(stroke: Pick<StrokeData, 'tool' | 'style'>): number {
  return Math.max(MIN_RADIUS, 1.02 * maxHalfWidth(stroke.tool, Math.fround(stroke.style.width)));
}

/** The y-down page direction of a calligraphy angle in degrees: (cos a, −sin a), via exact radians. */
export function calligraphyToPageRadians(deg: number): number {
  return -(deg * Math.PI) / 180;
}

/**
 * The broad-edge direction in y-down page radians for one sample, before smoothing:
 * fountain auto `azimuth + π/2 + twist` (the edge is perpendicular to the barrel and turns
 * with it; the twist sense is unverified until H1); fountain without angle planes
 * `−π/4 + twist` (45° italic); highlighter `−π/2 + twist` (long side vertical). An explicit
 * nib angle wins and ignores twist.
 */
export function nibAngleFor(
  tool: ToolCode,
  nibAngle: number | 'auto',
  azimuth: number | undefined,
  twist: number,
): number {
  if (nibAngle !== 'auto') {
    return calligraphyToPageRadians(nibAngle);
  }
  if (tool === TOOL.highlighter) {
    return calligraphyToPageRadians(HIGHLIGHTER_DEFAULT_NIB_DEG) + twist;
  }
  if (azimuth === undefined) {
    return calligraphyToPageRadians(FOUNTAIN_DEFAULT_NIB_DEG) + twist;
  }
  return azimuth + Math.PI / 2 + twist;
}
