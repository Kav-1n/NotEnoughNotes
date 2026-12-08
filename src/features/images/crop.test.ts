import { describe, expect, it } from 'vitest';
import {
  applyCropToFrame,
  clampCrop,
  fullFrameOf,
  isFullCrop,
  keyDelta,
  minCropFractions,
  moveHandle,
  stepCrop,
} from './crop';

const frame = { x: 100, y: 50, w: 200, h: 100, rot: 0 };
const crop = { x: 0.25, y: 0.1, w: 0.5, h: 0.8 };

describe('crop maths', () => {
  it('fullFrameOf inverts applyCropToFrame (unrotated)', () => {
    const full = fullFrameOf(frame, crop);
    expect(full.w).toBeCloseTo(400);
    expect(full.h).toBeCloseTo(125);
    const back = applyCropToFrame(full, crop);
    for (const k of ['x', 'y', 'w', 'h', 'rot'] as const) expect(back[k]).toBeCloseTo(frame[k]);
  });

  it('round-trips with rotation', () => {
    const rotated = { ...frame, rot: 0.7 };
    const back = applyCropToFrame(fullFrameOf(rotated, crop), crop);
    for (const k of ['x', 'y', 'w', 'h', 'rot'] as const) expect(back[k]).toBeCloseTo(rotated[k]);
  });

  it('a null crop leaves the frame unchanged', () => {
    expect(fullFrameOf(frame, null)).toEqual(frame);
    expect(isFullCrop(null)).toBe(true);
    expect(isFullCrop({ x: 0, y: 0, w: 1, h: 1 })).toBe(true);
    expect(isFullCrop(crop)).toBe(false);
  });

  it('enforces a 5% and 24 pt minimum', () => {
    const min = minCropFractions({ x: 0, y: 0, w: 400, h: 100, rot: 0 });
    expect(min.w).toBeCloseTo(0.06);
    expect(min.h).toBeCloseTo(0.24);
    const small = minCropFractions({ x: 0, y: 0, w: 2000, h: 2000, rot: 0 });
    expect(small.w).toBeCloseTo(0.05);
  });

  it('moves one edge and keeps the opposite one', () => {
    const min = { w: 0.05, h: 0.05 };
    const c = moveHandle({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, 'nw', 0.1, 0.2, min);
    expect(c.x).toBeCloseTo(0.2);
    expect(c.y).toBeCloseTo(0.3);
    expect(c.x + c.w).toBeCloseTo(0.9);
    expect(c.y + c.h).toBeCloseTo(0.9);
    const e = moveHandle({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, 'e', 0.5, 0.5, min);
    expect(e.x + e.w).toBeCloseTo(1);
    expect(e.h).toBeCloseTo(0.8);
  });

  it('never collapses below the minimum', () => {
    const min = { w: 0.05, h: 0.05 };
    const c = moveHandle({ x: 0, y: 0, w: 1, h: 1 }, 'se', -2, -2, min);
    expect(c.w).toBeCloseTo(0.05);
    expect(c.h).toBeCloseTo(0.05);
  });

  it('steps in and out around the centre within the source', () => {
    const min = { w: 0.05, h: 0.05 };
    const shrunk = stepCrop({ x: 0, y: 0, w: 1, h: 1 }, -1, 0.05, min);
    expect(shrunk.w).toBeCloseTo(0.95);
    expect(shrunk.x).toBeCloseTo(0.025);
    const grown = stepCrop(shrunk, 1, 0.05, min);
    expect(grown).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('clamps a crop into the unit square', () => {
    const c = clampCrop({ x: 0.9, y: -1, w: 0.5, h: 2 }, { w: 0.05, h: 0.05 });
    expect(c.x + c.w).toBeLessThanOrEqual(1);
    expect(c.y).toBe(0);
    expect(c.h).toBe(1);
  });

  it('maps arrow keys to deltas', () => {
    expect(keyDelta('ArrowLeft', 0.01)).toEqual({ dx: -0.01, dy: 0 });
    expect(keyDelta('ArrowDown', 0.05)).toEqual({ dx: 0, dy: 0.05 });
    expect(keyDelta('a', 0.01)).toBeNull();
  });
});
