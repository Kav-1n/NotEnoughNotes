import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  IDENTITY,
  applyMatrix,
  containsPoint,
  determinant,
  fromPoints,
  inflate,
  intersects,
  invertMatrix,
  multiplyMatrix,
  span,
  union,
  type Matrix,
} from './geometry';

const finite = fc.double({ min: -1e3, max: 1e3, noNaN: true, noDefaultInfinity: true });
const matrixArb = fc.tuple(finite, finite, finite, finite, finite, finite);

describe('src/lib/pure/geometry.ts', () => {
  it('applies the DOMMatrix component order', () => {
    const m: Matrix = [2, 3, 5, 7, 11, 13];
    expect(applyMatrix(m, { x: 1, y: 10 })).toEqual({ x: 2 + 50 + 11, y: 3 + 70 + 13 });
    expect(applyMatrix(IDENTITY, { x: 4, y: -2 })).toEqual({ x: 4, y: -2 });
    expect(determinant(m)).toBe(2 * 7 - 3 * 5);
  });

  it('multiplyMatrix(a, b) applies b first', () => {
    fc.assert(
      fc.property(matrixArb, matrixArb, finite, finite, (a, b, x, y) => {
        const direct = applyMatrix(a, applyMatrix(b, { x, y }));
        const composed = applyMatrix(multiplyMatrix(a, b), { x, y });
        const scale = 1 + Math.abs(direct.x) + Math.abs(direct.y);
        expect(Math.abs(direct.x - composed.x)).toBeLessThan(1e-6 * scale * 1e3);
        expect(Math.abs(direct.y - composed.y)).toBeLessThan(1e-6 * scale * 1e3);
      }),
      { seed: 1, numRuns: 200 },
    );
    const translate: Matrix = [1, 0, 0, 1, 10, 0];
    const scale: Matrix = [2, 0, 0, 2, 0, 0];
    expect(applyMatrix(multiplyMatrix(translate, scale), { x: 1, y: 1 })).toEqual({ x: 12, y: 2 });
  });

  it('invertMatrix inverts regular matrices and returns null for singular ones', () => {
    const m: Matrix = [2, 1, -1, 3, 5, -4];
    const inv = invertMatrix(m);
    expect(inv).not.toBeNull();
    if (inv === null) return;
    const id = multiplyMatrix(m, inv);
    id.forEach((v, i) => {
      expect(v).toBeCloseTo(IDENTITY[i] ?? NaN, 12);
    });
    expect(invertMatrix([1, 2, 2, 4, 0, 0])).toBeNull();
    expect(invertMatrix([1e308, 0, 0, 1e308, 0, 0])).toBeNull();
    expect(invertMatrix([1e-320, 0, 0, 1, 0, 0])).toBeNull();
  });

  it('computes rect union, inflate, intersects and containsPoint', () => {
    const a = { x: 0, y: 0, w: 10, h: 5 };
    const b = { x: 8, y: -2, w: 4, h: 4 };
    expect(union(a, b)).toEqual({ x: 0, y: -2, w: 12, h: 7 });
    expect(inflate(a, 1)).toEqual({ x: -1, y: -1, w: 12, h: 7 });
    // Shrinking keeps the centre (5, 2.5) and clamps the size at 0.
    expect(inflate(a, -4)).toEqual({ x: 4, y: 2.5, w: 2, h: 0 });
    expect(intersects(a, b)).toBe(true);
    expect(intersects(a, { x: 10, y: 5, w: 1, h: 1 })).toBe(true);
    expect(intersects(a, { x: 10.5, y: 0, w: 1, h: 1 })).toBe(false);
    expect(intersects(a, { x: 0, y: 6, w: 1, h: 1 })).toBe(false);
    expect(containsPoint(a, { x: 10, y: 5 })).toBe(true);
    expect(containsPoint(a, { x: -0.1, y: 1 })).toBe(false);
    expect(containsPoint(a, { x: 1, y: 5.1 })).toBe(false);
  });

  it('fromPoints returns the bounding box or null', () => {
    expect(fromPoints([])).toBeNull();
    expect(
      fromPoints([
        { x: 3, y: 1 },
        { x: -1, y: 4 },
        { x: 2, y: -2 },
      ]),
    ).toEqual({ x: -1, y: -2, w: 4, h: 6 });
  });

  it('span rounds up so the far edge stays inside the rect', () => {
    // Plain subtraction loses the far edge here: lo + (hi - lo) < hi.
    const lo = -4.098685425380173;
    const hi = 0.07945146787509788;
    expect(lo + (hi - lo)).toBeLessThan(hi);
    expect(lo + span(lo, hi)).toBeGreaterThanOrEqual(hi);
    expect(span(lo, hi) - (hi - lo)).toBeLessThan(1e-14);
    expect(span(0, 4)).toBe(4);
    expect(span(3, 3)).toBe(0);
    expect(span(-Infinity, 1)).toBe(Infinity);
    expect(Number.isNaN(span(NaN, 1))).toBe(true);
    const box = fromPoints([
      { x: lo, y: lo },
      { x: hi, y: hi },
    ]);
    expect(box !== null && containsPoint(box, { x: hi, y: hi })).toBe(true);
    const joined = union({ x: lo, y: lo, w: 1, h: 1 }, { x: hi, y: hi, w: 0, h: 0 });
    expect(containsPoint(joined, { x: hi, y: hi })).toBe(true);
  });

  it('fromPoints and union contain every input point exactly', () => {
    const coord = fc.double({ min: -1e6, max: 1e6, noNaN: true, noDefaultInfinity: true });
    const pointArb = fc.record({ x: coord, y: coord });
    fc.assert(
      fc.property(fc.array(pointArb, { minLength: 1, maxLength: 8 }), pointArb, (pts, extra) => {
        const box = fromPoints(pts);
        expect(box).not.toBeNull();
        if (box === null) return;
        for (const p of pts) {
          expect(containsPoint(box, p)).toBe(true);
        }
        const joined = union(box, { x: extra.x, y: extra.y, w: 0, h: 0 });
        for (const p of [...pts, extra]) {
          expect(containsPoint(joined, p)).toBe(true);
        }
      }),
      { seed: 7, numRuns: 500 },
    );
  });
});
