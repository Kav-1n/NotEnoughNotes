import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyMatrix, boundsOf, multiply } from './matrix';

const finite = fc.double({ min: -1e3, max: 1e3, noNaN: true, noDefaultInfinity: true });
const matrix = fc.tuple(finite, finite, finite, finite, finite, finite);

describe('matrix', () => {
  it('multiplies like pdf.js Util.transform: m2 applies first, then m1', () => {
    const scale = [2, 0, 0, 3, 0, 0];
    const move = [1, 0, 0, 1, 10, 20];
    expect(multiply(scale, move)).toEqual([2, 0, 0, 3, 20, 60]);
    expect(multiply(move, scale)).toEqual([2, 0, 0, 3, 10, 20]);
  });

  it('treats missing entries as the identity', () => {
    expect(multiply([], [])).toEqual([1, 0, 0, 1, 0, 0]);
    expect(applyMatrix([], 3, 4)).toEqual([3, 4]);
  });

  it('applies (x, y) → (ax + cy + e, bx + dy + f)', () => {
    // A quarter turn clockwise in y-down space, then a move.
    expect(applyMatrix([0, 1, -1, 0, 100, 0], 10, 20)).toEqual([80, 10]);
  });

  it('applying a product equals applying its factors in turn', () => {
    fc.assert(
      fc.property(matrix, matrix, finite, finite, (m1, m2, x, y) => {
        const [px, py] = applyMatrix(multiply(m1, m2), x, y);
        const [ix, iy] = applyMatrix(m2, x, y);
        const [qx, qy] = applyMatrix(m1, ix, iy);
        const tol = 1e-6 * (1 + Math.abs(qx) + Math.abs(qy));
        expect(Math.abs(px - qx)).toBeLessThanOrEqual(tol);
        expect(Math.abs(py - qy)).toBeLessThanOrEqual(tol);
      }),
    );
  });

  it('bounds the finite points and ignores the rest', () => {
    expect(
      boundsOf([
        [5, 7],
        [Number.NaN, 0],
        [-1, 9],
        [Number.POSITIVE_INFINITY, 2],
      ]),
    ).toEqual({ x: -1, y: 7, w: 6, h: 2 });
    expect(boundsOf([])).toBeNull();
    expect(boundsOf([[Number.NaN, Number.NaN]])).toBeNull();
  });

  it('clamps the box to the page', () => {
    expect(
      boundsOf(
        [
          [-10, -10],
          [50, 900],
        ],
        { w: 612, h: 792 },
      ),
    ).toEqual({ x: 0, y: 0, w: 50, h: 792 });
    expect(boundsOf([[700, 10]], { w: 612, h: -5 })).toEqual({ x: 612, y: 0, w: 0, h: 0 });
  });
});
