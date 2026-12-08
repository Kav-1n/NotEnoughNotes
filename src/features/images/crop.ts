/**
 * Non-destructive crop maths (spec Deliverable 6). A crop is a normalised rectangle of the stored (upright) image; the
 * item's `frame` is where that rectangle is drawn. Everything here is pure.
 */
import type { NormRect } from '@/model';
import { MIN_CROP_FRACTION, MIN_IMAGE_PT } from './constants';

export interface FrameLike {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rot: number;
}

export const FULL_CROP: NormRect = { x: 0, y: 0, w: 1, h: 1 };

export type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const CROP_HANDLES: readonly CropHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export function isFullCrop(crop: NormRect | null): boolean {
  return (
    crop === null ||
    (Math.abs(crop.x) < 1e-6 &&
      Math.abs(crop.y) < 1e-6 &&
      Math.abs(crop.w - 1) < 1e-6 &&
      Math.abs(crop.h - 1) < 1e-6)
  );
}

function rotate(x: number, y: number, rot: number): { x: number; y: number } {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return { x: x * c - y * s, y: x * s + y * c };
}

/** The frame the whole uncropped image would occupy, given the frame its crop is drawn into. */
export function fullFrameOf(frame: FrameLike, crop: NormRect | null): FrameLike {
  const c = crop ?? FULL_CROP;
  const w = frame.w / c.w;
  const h = frame.h / c.h;
  const off = rotate((c.x + c.w / 2 - 0.5) * w, (c.y + c.h / 2 - 0.5) * h, frame.rot);
  const cx = frame.x + frame.w / 2 - off.x;
  const cy = frame.y + frame.h / 2 - off.y;
  return { x: cx - w / 2, y: cy - h / 2, w, h, rot: frame.rot };
}

/** The frame that draws `crop` of an image whose full frame is `full` (inverse of `fullFrameOf`). */
export function applyCropToFrame(full: FrameLike, crop: NormRect | null): FrameLike {
  const c = crop ?? FULL_CROP;
  const w = full.w * c.w;
  const h = full.h * c.h;
  const off = rotate((c.x + c.w / 2 - 0.5) * full.w, (c.y + c.h / 2 - 0.5) * full.h, full.rot);
  const cx = full.x + full.w / 2 + off.x;
  const cy = full.y + full.h / 2 + off.y;
  return { x: cx - w / 2, y: cy - h / 2, w, h, rot: full.rot };
}

/** Smallest crop size (fraction of the source) per axis: 5 %, and never a displayed side under `MIN_IMAGE_PT`. */
export function minCropFractions(full: FrameLike): { w: number; h: number } {
  return {
    w: Math.min(1, Math.max(MIN_CROP_FRACTION, MIN_IMAGE_PT / Math.max(full.w, 1e-6))),
    h: Math.min(1, Math.max(MIN_CROP_FRACTION, MIN_IMAGE_PT / Math.max(full.h, 1e-6))),
  };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);

/** Clamps a crop inside the unit square with at least `min` on each axis. */
export function clampCrop(crop: NormRect, min: { w: number; h: number }): NormRect {
  const w = clamp(crop.w, min.w, 1);
  const h = clamp(crop.h, min.h, 1);
  return { x: clamp(crop.x, 0, 1 - w), y: clamp(crop.y, 0, 1 - h), w, h };
}

/** Moves one handle's edge(s) by a normalised delta, keeping the opposite edges fixed. */
export function moveHandle(
  crop: NormRect,
  handle: CropHandle,
  dx: number,
  dy: number,
  min: { w: number; h: number },
): NormRect {
  let left = crop.x;
  let top = crop.y;
  let right = crop.x + crop.w;
  let bottom = crop.y + crop.h;
  if (handle.includes('w')) left = clamp(left + dx, 0, right - min.w);
  if (handle.includes('e')) right = clamp(right + dx, left + min.w, 1);
  if (handle === 'nw' || handle === 'n' || handle === 'ne')
    top = clamp(top + dy, 0, bottom - min.h);
  if (handle === 'sw' || handle === 's' || handle === 'se')
    bottom = clamp(bottom + dy, top + min.h, 1);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Arrow-key movement of a handle: the arrow moves the edge in that direction. */
export function keyDelta(key: string, step: number): { dx: number; dy: number } | null {
  switch (key) {
    case 'ArrowLeft':
      return { dx: -step, dy: 0 };
    case 'ArrowRight':
      return { dx: step, dy: 0 };
    case 'ArrowUp':
      return { dx: 0, dy: -step };
    case 'ArrowDown':
      return { dx: 0, dy: step };
    default:
      return null;
  }
}

/** The `-` / `+` steppers: grow or shrink the crop around its centre by `step` of the source per axis. */
export function stepCrop(
  crop: NormRect,
  direction: 1 | -1,
  step: number,
  min: { w: number; h: number },
): NormRect {
  const w = clamp(crop.w + direction * step, min.w, 1);
  const h = clamp(crop.h + direction * step, min.h, 1);
  const cx = crop.x + crop.w / 2;
  const cy = crop.y + crop.h / 2;
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
}

/** Where a handle sits on the crop rectangle, as fractions of that rectangle. */
export function handleAnchor(handle: CropHandle): { fx: number; fy: number } {
  const fx = handle.includes('w') ? 0 : handle.includes('e') ? 1 : 0.5;
  const fy =
    handle === 'nw' || handle === 'n' || handle === 'ne'
      ? 0
      : handle === 'sw' || handle === 's' || handle === 'se'
        ? 1
        : 0.5;
  return { fx, fy };
}

/** Rounds away float noise so equal crops compare equal. */
export function roundCrop(crop: NormRect): NormRect {
  const r = (v: number): number => Math.round(v * 1e6) / 1e6;
  return { x: r(crop.x), y: r(crop.y), w: r(crop.w), h: r(crop.h) };
}
