/**
 * The codec v1 quantisation grid (ADR-0003 §3, B1a §6), shared by the codec and by ink ingest
 * so that the builder, `outlineStroke` and `decodeStroke` see bit-identical values (E1).
 * Every `quant*` returns the integer code; every `dequant*` the value the decoder produces.
 * `snap*` = `dequant*(quant*(v))`, idempotent.
 */

/** Half of π. */
export const HALF_PI = Math.PI / 2;
/** A full turn. */
export const TWO_PI = Math.PI * 2;

/** Position steps per pt (1/64 pt grid). */
export const POS_SCALE = 64;
/** Time steps per ms (1/4 ms grid). */
export const TIME_SCALE = 4;
/** Largest |x| or |y| a record may hold (pt); keeps zigzag deltas below 2⁵³. */
export const MAX_ABS_POSITION = 2 ** 44;
/** Largest |q| of a position code (|x| ≤ 2⁴⁴ pt). */
export const MAX_ABS_POSITION_CODE = MAX_ABS_POSITION * POS_SCALE;
/** Automatic nib angle in the codec. */
export const NIB_AUTO_CODE = 0xffff;

function noNegZero(q: number): number {
  return q === 0 ? 0 : q;
}

/** Clamps a position to ±2⁴⁴ pt (ingest only; the encoder asserts instead). */
export function clampPosition(v: number): number {
  return v > MAX_ABS_POSITION ? MAX_ABS_POSITION : v < -MAX_ABS_POSITION ? -MAX_ABS_POSITION : v;
}

/** `Math.round(v × 64)`. */
export function quantPos(v: number): number {
  return noNegZero(Math.round(v * POS_SCALE));
}

/** `q / 64`. */
export function dequantPos(q: number): number {
  return q / POS_SCALE;
}

/** Snaps a position to the 1/64 pt grid. */
export function snapPos(v: number): number {
  return dequantPos(quantPos(v));
}

/** `Math.round(tRelative × 4)` (callers clamp to the running maximum). */
export function quantTime(tRelative: number): number {
  return noNegZero(Math.round(tRelative * TIME_SCALE));
}

/** `q / 4`. */
export function dequantTime(q: number): number {
  return q / TIME_SCALE;
}

function clampByte(q: number): number {
  return q < 0 ? 0 : q > 255 ? 255 : noNegZero(q);
}

/** `Math.round(p × 255)` clamped to 0–255. */
export function quantPressure(p: number): number {
  return clampByte(Math.round(p * 255));
}

/** `q / 255`. */
export function dequantPressure(q: number): number {
  return q / 255;
}

/** `Math.round(alt / (π/2) × 255)` clamped to 0–255. */
export function quantAltitude(alt: number): number {
  return clampByte(Math.round((alt / HALF_PI) * 255));
}

/** `q × (π/2) / 255`. */
export function dequantAltitude(q: number): number {
  return (q * HALF_PI) / 255;
}

/** `Math.round(a × 256 / 2π)` mod 256, non-negative (azimuth and twist). */
export function quantAngle(a: number): number {
  const q = Math.round((a * 256) / TWO_PI) % 256;
  return noNegZero(q < 0 ? q + 256 : q);
}

/** `q × 2π / 256`. */
export function dequantAngle(q: number): number {
  return (q * TWO_PI) / 256;
}

/** Nib angle code: `Math.round(a × 100)` mod 18000, or `0xFFFF` for `'auto'`. */
export function quantNib(a: number | 'auto'): number {
  if (a === 'auto') {
    return NIB_AUTO_CODE;
  }
  const q = Math.round(a * 100) % 18000;
  return noNegZero(q < 0 ? q + 18000 : q);
}

/** Nib angle from its code. */
export function dequantNib(q: number): number | 'auto' {
  return q === NIB_AUTO_CODE ? 'auto' : q / 100;
}

/** Snaps a nib angle to 0.01° in [0, 180). */
export function snapNib(a: number | 'auto'): number | 'auto' {
  return dequantNib(quantNib(a));
}

/** True for `'#RRGGBBAA'` (any case). */
export function isColorHex(color: string): boolean {
  return /^#[0-9A-Fa-f]{8}$/.test(color);
}
