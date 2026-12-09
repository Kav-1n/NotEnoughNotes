/**
 * Path writing (B7 item 9, B7f): outline contours simplified within ε = 0.3 pt (owner decision PDF-2) with the points
 * the canonical path needs kept. The centrelines' fit has its own tests (fit.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { TOOL, outlineStroke, type Outline } from '@/ink';
import { PolygonRegion, outlinePolygons, regionDistance } from './parity';
import { OUTLINE_EPSILON_PT, simplifyOutline } from './paths';

/** A closed contour: the rectangle 0..100 × 0..20, its top edge sampled every 2 pt with a bump of `bump` at x = 50. */
function bumpedRectangle(bump: number): Outline {
  const pts: number[] = [];
  for (let x = 0; x <= 100; x += 2) pts.push(x, x === 50 ? -bump : 0);
  pts.push(100, 20, 0, 20);
  return { points: Float64Array.from(pts), contours: Uint32Array.of(0) };
}

/** An L-shaped band 0.5 pt wide with 40 pt legs, its edges sampled every 1 pt (162 points). */
function lBand(): Outline {
  const pts: number[] = [];
  for (let x = 0; x <= 40; x++) pts.push(x, 0);
  for (let y = 1; y <= 40; y++) pts.push(40, y);
  for (let y = 40; y >= 1; y--) pts.push(39.5, y);
  pts.push(39.5, 0.5);
  for (let x = 39; x >= 0; x--) pts.push(x, 0.5);
  return { points: Float64Array.from(pts), contours: Uint32Array.of(0) };
}

describe('simplifyOutline', () => {
  it('drops a 0.2 pt bump at the default ε of 0.3 pt and keeps it at 0.15 pt', () => {
    expect(OUTLINE_EPSILON_PT).toBe(0.3);
    const outline = bumpedRectangle(0.2);
    const coarse = simplifyOutline(outline);
    const fine = simplifyOutline(outline, 0.15);
    const hasBump = (o: Outline): boolean => {
      for (let i = 0; i < o.points.length / 2; i++) {
        if (o.points[2 * i] === 50 && o.points[2 * i + 1] === -0.2) return true;
      }
      return false;
    };
    expect(hasBump(coarse)).toBe(false);
    expect(hasBump(fine)).toBe(true);
    expect(coarse.points.length).toBeLessThan(fine.points.length);
  });

  it('keeps contours of four points or fewer as they are, and the body-contour count', () => {
    const outline: Outline = {
      points: Float64Array.of(0, 0, 0.1, 0, 0.1, 0.1, 0, 0.1, 5, 5, 5.05, 5, 5.05, 5.05),
      contours: Uint32Array.of(0, 4),
      bodyContours: 1,
    };
    const out = simplifyOutline(outline);
    expect([...out.points]).toEqual([...outline.points]);
    expect([...out.contours]).toEqual([0, 4]);
    expect(out.bodyContours).toBe(1);
  });

  it('keeps a sliver whole rather than collapse it below three points', () => {
    const pts: number[] = [];
    for (let x = 0; x <= 10; x++) pts.push(x, 0);
    for (let x = 10; x > 0; x--) pts.push(x, 0.05);
    const outline: Outline = { points: Float64Array.from(pts), contours: Uint32Array.of(0) };
    expect([...simplifyOutline(outline).points]).toEqual(pts);
  });

  it('keeps the points the rounded path needs to pass within ε of the full path at sharp corners', () => {
    // RDP alone keeps the L's six corners only, and the canonical path rounds each kept point off by an eighth of its
    // two kept edges: it would pass about 7 pt from both corners of the turn.
    const outline = lBand();
    const out = simplifyOutline(outline);
    const full = new PolygonRegion(outlinePolygons(outline));
    const kept = new PolygonRegion(outlinePolygons(out));
    expect(regionDistance(full, kept, 0.05) + 0.025).toBeLessThanOrEqual(0.45);
    expect(out.points.length).toBeLessThan(outline.points.length / 2);
  });

  it('measures every point again while five or fewer are kept: a tiny highlighter dash keeps the points it needs', () => {
    // With so few points kept, a newly kept point changes the pieces every point is measured against. Measuring only
    // the points near it (as with more points kept) left stale distances that kept two points more here.
    const outline = outlineStroke({
      algorithmVersion: 1,
      tool: TOOL.highlighter,
      style: { color: '#FFE066FF', width: 0.5, stabiliser: 0, dashed: false, nibAngle: 'auto' },
      samples: {
        x: Float64Array.of(100, 99.66, 99.45),
        y: Float64Array.of(100, 99.37, 98.68),
        t: Float64Array.of(0, 8, 16),
      },
      createdAt: { ms: 1, counter: 0 },
      pressureMode: 'none',
    });
    const out = simplifyOutline(outline);
    expect(out.points.length / 2).toBe(4);
    const full = new PolygonRegion(outlinePolygons(outline));
    const kept = new PolygonRegion(outlinePolygons(out));
    expect(regionDistance(full, kept, 0.05) + 0.025).toBeLessThanOrEqual(0.45);
  });
});
