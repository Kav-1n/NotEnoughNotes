/**
 * The content writer's graphics-state cache: an operator is written once until its value changes (B7f adds the line
 * join), and `save`/`restore` keep the cache in step with `q`/`Q`. And `num`, which writes every coordinate: its fast
 * path (B7f) gives the same string as `String` on the rounded value.
 */
import { describe, expect, it } from 'vitest';
import { ContentWriter, num } from './content';

function text(w: ContentWriter): string {
  return new TextDecoder().decode(w.bytes());
}

describe('ContentWriter', () => {
  it('writes the line join once until it changes, from the PDF default 0 (miter)', () => {
    const w = new ContentWriter();
    w.lineJoin(0);
    w.lineJoin(1);
    w.lineJoin(1);
    w.lineJoin(2);
    expect(text(w)).toBe('1 j\n2 j');
  });

  it('keeps the width, cap and join cache in step with q and Q', () => {
    const w = new ContentWriter();
    w.save();
    w.lineWidth(4);
    w.lineCap(1);
    w.lineJoin(1);
    w.restore();
    // Back to the defaults after Q, so they are written again, then not until they change.
    for (let i = 0; i < 2; i++) {
      w.lineWidth(4);
      w.lineCap(1);
      w.lineJoin(1);
    }
    w.lineCap(0);
    expect(text(w)).toBe(['q', '4 w', '1 J', '1 j', 'Q', '4 w', '1 J', '1 j', '0 J'].join('\n'));
  });
});

/** The number writer before B7f: round, then `String`. */
function referenceNum(v: number, digits: number): string {
  if (!Number.isFinite(v)) return '0';
  const f = 10 ** digits;
  const r = Math.round(Math.max(-1e6, Math.min(1e6, v)) * f) / f;
  return r === 0 ? '0' : String(r);
}

/** A small seeded generator (mulberry32), so a failure reproduces. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('num', () => {
  const DIGITS = [0, 1, 2, 3, 4, 5];

  it('writes the same string as rounding then String, for every decimal count it is called with', () => {
    const random = seeded(0xb7f);
    const values: number[] = [];
    for (let i = 0; i < 20000; i++) {
      // Magnitudes from 1e-6 to 2e6 (past the clamp), either sign.
      const magnitude = 10 ** (random() * 12.3 - 6);
      values.push(random() < 0.5 ? -magnitude : magnitude);
    }
    for (const digits of DIGITS) {
      const f = 10 ** digits;
      for (let i = 0; i < 2000; i++) {
        // Halfway between two written values, and a hair either side of it.
        const half = (Math.floor(random() * 2e6 * f) - 1e6 * f + 0.5) / f;
        values.push(half, half + 1e-9, half - 1e-9, -half);
      }
    }
    let compared = 0;
    for (const digits of DIGITS) {
      for (const v of values) {
        const got = num(v, digits);
        if (got !== referenceNum(v, digits)) {
          expect({ v, digits, got }).toEqual({ v, digits, got: referenceNum(v, digits) });
        }
        compared++;
      }
    }
    expect(compared).toBe(DIGITS.length * values.length);
  });

  it('writes the edge cases: zero, signs, clamping, non-finite values, padded fractions', () => {
    const cases: readonly (readonly [number, number, string])[] = [
      [0, 1, '0'],
      [-0, 1, '0'],
      [-0.04, 1, '0'],
      [-0.05, 1, '0'],
      [0.05, 1, '0.1'],
      [-0.06, 1, '-0.1'],
      [Number.NaN, 1, '0'],
      [Number.POSITIVE_INFINITY, 2, '0'],
      [Number.NEGATIVE_INFINITY, 2, '0'],
      [2e6, 1, '1000000'],
      [-3e7, 5, '-1000000'],
      [999999.96, 1, '1000000'],
      [12.5, 0, '13'],
      [-12.5, 0, '-12'],
      [0.005, 3, '0.005'],
      [0.05, 3, '0.05'],
      [1.0001, 5, '1.0001'],
      [0.00001, 5, '0.00001'],
      [-123.456789, 5, '-123.45679'],
      [1 / 3, 2, '0.33'],
      [2.675, 2, '2.68'],
    ];
    for (const [v, digits, want] of cases) {
      expect([v, digits, num(v, digits)]).toEqual([v, digits, want]);
      expect(referenceNum(v, digits)).toBe(want);
    }
  });
});
