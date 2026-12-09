/**
 * Path writing (B7 item 9, B7f): outline contours simplified within ε = 0.3 pt (owner decision PDF-2) with the points
 * the canonical path needs kept, and the open centrelines' simplification and writing at 0.1 pt.
 */
import { describe, expect, it } from 'vitest';
import { TOOL, outlineStroke, type Outline } from '@/ink';
import { PolygonRegion, outlinePolygons, regionDistance } from './parity';
import { OUTLINE_EPSILON_PT, simplifyOutline, simplifyPolyline, writePolylinePath } from './paths';

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToPolyline(px: number, py: number, line: Float64Array): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length / 2; i++) {
    best = Math.min(
      best,
      distToSegment(
        px,
        py,
        line[2 * i] ?? 0,
        line[2 * i + 1] ?? 0,
        line[2 * i + 2] ?? 0,
        line[2 * i + 3] ?? 0,
      ),
    );
  }
  return best;
}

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

describe('simplifyPolyline', () => {
  it('drops collinear points and keeps a bump beyond ε (0.3 pt by default), not one within it', () => {
    expect(OUTLINE_EPSILON_PT).toBe(0.3);
    expect([...simplifyPolyline(Float64Array.of(0, 0, 1, 0, 2, 0, 3, 0))]).toEqual([0, 0, 3, 0]);
    expect(simplifyPolyline(Float64Array.of(0, 0, 5, 0.31, 10, 0)).length).toBe(6);
    expect(simplifyPolyline(Float64Array.of(0, 0, 5, 0.29, 10, 0)).length).toBe(4);
    expect(simplifyPolyline(Float64Array.of(0, 0, 5, 0.12, 10, 0), 0.1).length).toBe(6);
  });

  it('keeps pinned points, ignores pins outside the line, and copies short lines', () => {
    const line = Float64Array.of(0, 0, 1, 0, 2, 0, 3, 0);
    expect([...simplifyPolyline(line, 0.3, [1, 2])]).toEqual([...line]);
    expect([...simplifyPolyline(line, 0.3, [-1, 0, 3, 7])]).toEqual([0, 0, 3, 0]);
    const two = Float64Array.of(1, 2, 3, 4);
    const copy = simplifyPolyline(two);
    expect(copy).not.toBe(two);
    expect([...copy]).toEqual([1, 2, 3, 4]);
  });

  it('leaves every dropped point within ε of the kept polyline', () => {
    let seed = 99;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pts: number[] = [];
    let x = 0;
    let y = 0;
    let a = 0;
    for (let i = 0; i < 400; i++) {
      a += (random() - 0.5) * 0.6;
      x += Math.cos(a) * (0.3 + random());
      y += Math.sin(a) * (0.3 + random());
      pts.push(x, y);
    }
    const line = Float64Array.from(pts);
    const kept = simplifyPolyline(line);
    expect(kept.length).toBeLessThan(line.length);
    for (let i = 0; i < line.length / 2; i++) {
      expect(distToPolyline(line[2 * i] ?? 0, line[2 * i + 1] ?? 0, kept)).toBeLessThanOrEqual(
        OUTLINE_EPSILON_PT + 1e-9,
      );
    }
  });
});

describe('writePolylinePath', () => {
  it('writes m then l at 0.1 pt, leaves out repeated rounded points, and returns what it wrote', () => {
    const parts: string[] = [];
    const written = writePolylinePath(
      Float64Array.of(10.04, 20.06, 10.01, 20.09, 30.17, 40.24, -0.04, 7),
      parts,
    );
    expect(parts).toEqual(['10 20.1 m', '30.2 40.2 l', '0 7 l']);
    expect([...written]).toEqual([10, 20.1, 30.2, 40.2, 0, 7]);
  });

  it('writes the points `digitsAt` asks for at their own precision', () => {
    const parts: string[] = [];
    const written = writePolylinePath(Float64Array.of(1.234, 5.678, 9.876, 5.432), parts, (i) =>
      i === 0 ? 2 : 1,
    );
    expect(parts).toEqual(['1.23 5.68 m', '9.9 5.4 l']);
    expect([...written]).toEqual([1.23, 5.68, 9.9, 5.4]);
  });
});

describe('simplifyOutline', () => {
  it('drops a 0.2 pt bump at the default ε of 0.3 pt and keeps it at 0.15 pt', () => {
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
