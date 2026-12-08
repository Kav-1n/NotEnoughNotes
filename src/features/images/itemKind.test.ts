import { describe, expect, it } from 'vitest';
import type { Matrix } from '@/lib/pure/geometry';
import { frameBounds, frameHit, normalizeRot, transformFrame } from './itemKind';

const base = { x: 100, y: 100, w: 200, h: 100, rot: 0 };
const scaleAbout = (sx: number, sy: number, px: number, py: number): Matrix => [
  sx,
  0,
  0,
  sy,
  px - sx * px,
  py - sy * py,
];

describe('image item geometry', () => {
  it('bounds is the AABB of the rotated corners', () => {
    const b = frameBounds({ ...base, rot: Math.PI / 2 });
    expect(b.w).toBeCloseTo(100);
    expect(b.h).toBeCloseTo(200);
    expect(b.x + b.w / 2).toBeCloseTo(200);
    expect(b.y + b.h / 2).toBeCloseTo(150);
  });

  it('hit tests in the rotated frame', () => {
    const f = { ...base, rot: Math.PI / 2 }; // now tall: 100 wide, 200 high around (200,150)
    expect(frameHit(f, { x: 200, y: 245 }, 0)).toBe(true);
    expect(frameHit(f, { x: 285, y: 150 }, 0)).toBe(false);
  });

  it('inflates a thin side to the minimum touch size', () => {
    const thin = { x: 0, y: 0, w: 200, h: 4, rot: 0 };
    expect(frameHit(thin, { x: 100, y: 10 }, 0)).toBe(true);
    expect(frameHit(thin, { x: 100, y: 20 }, 0)).toBe(false);
  });

  it('translates', () => {
    const f = transformFrame(base, [1, 0, 0, 1, 10, -5]);
    expect(f).toMatchObject({ x: 110, y: 95, w: 200, h: 100, rot: 0 });
  });

  it('scales uniformly about an anchor', () => {
    const f = transformFrame(base, scaleAbout(2, 2, 100, 100));
    expect(f.w).toBeCloseTo(400);
    expect(f.h).toBeCloseTo(200);
    expect(f.x).toBeCloseTo(100);
    expect(f.y).toBeCloseTo(100);
  });

  it('rotates about the centre and normalises the angle into (−π, π]', () => {
    const c = Math.cos(Math.PI);
    const s = Math.sin(Math.PI);
    const f = transformFrame(base, [c, s, -s, c, 400 - 0, 300 - 0] as Matrix);
    expect(f.rot).toBeCloseTo(Math.PI);
    expect(normalizeRot(3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(normalizeRot(-Math.PI)).toBeCloseTo(Math.PI);
  });

  it('clamps a uniform shrink so no side is under 24 pt', () => {
    const f = transformFrame(base, scaleAbout(0.01, 0.01, 100, 100));
    expect(f.h).toBeCloseTo(24);
    expect(f.w).toBeCloseTo(48);
  });

  it('clamps a free edge resize to its own side, anchoring the opposite edge', () => {
    // Drag the right edge to the left past the left edge: width -> 24, left edge stays at x = 100.
    const f = transformFrame(base, scaleAbout(0.01, 1, 100, 150));
    expect(f.w).toBeCloseTo(24);
    expect(f.h).toBeCloseTo(100);
    expect(f.x).toBeCloseTo(100);
  });
});
