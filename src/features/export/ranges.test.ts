import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_RANGE_INPUT, formatRange, parseRange } from './ranges';

describe('parseRange (09-export §4)', () => {
  it('reads singles, spans with any dash, separators and reversed spans', () => {
    expect(parseRange('1–3, 5', 10)).toEqual([1, 2, 3, 5]);
    expect(parseRange('2-4;9 7', 10)).toEqual([2, 3, 4, 7, 9]);
    expect(parseRange(' 5 — 3 ', 10)).toEqual([3, 4, 5]);
    expect(parseRange('1 − 2,2,1', 3)).toEqual([1, 2]);
    expect(parseRange('3‒3', 3)).toEqual([3]);
  });

  it('returns null for empty, malformed or out-of-range input', () => {
    for (const bad of ['', '   ', ',', '0', '11', '1-11', 'a', '1-', '-2', '1--2', '1.5', '1e3']) {
      expect(parseRange(bad, 10), bad).toBeNull();
    }
    expect(parseRange('1', 0)).toBeNull();
    expect(parseRange('1', 2.5)).toBeNull();
    expect(parseRange('1234567890', 2_000_000_000)).toBeNull();
    expect(parseRange('1,'.repeat(MAX_RANGE_INPUT), 10)).toBeNull();
  });

  it('never throws and returns sorted, unique, in-range pages (fast-check)', () => {
    const piece = fc.oneof(
      fc.integer({ min: -5, max: 60 }).map(String),
      fc.constantFrom('-', '–', '—', ',', ';', ' ', 'x', '1-3', '9 - 2'),
      fc.string({ maxLength: 4 }),
    );
    fc.assert(
      fc.property(
        fc.array(piece, { maxLength: 12 }),
        fc.integer({ min: -2, max: 50 }),
        (parts, max) => {
          const pages = parseRange(parts.join(''), max);
          if (pages === null) return;
          expect(pages.length).toBeGreaterThan(0);
          pages.forEach((n, i) => {
            expect(Number.isInteger(n)).toBe(true);
            expect(n).toBeGreaterThanOrEqual(1);
            expect(n).toBeLessThanOrEqual(max);
            if (i > 0) expect(n).toBeGreaterThan(pages[i - 1] ?? 0);
          });
        },
      ),
      { seed: 7, numRuns: 400 },
    );
  });

  it('formatRange is the inverse for sorted, unique pages', () => {
    expect(formatRange([5, 1, 2, 3, 3])).toBe('1–3, 5');
    expect(formatRange([])).toBe('');
    expect(formatRange([1.5, 2])).toBe('2');
    fc.assert(
      fc.property(fc.uniqueArray(fc.integer({ min: 1, max: 40 }), { maxLength: 20 }), (pages) => {
        const sorted = [...pages].sort((a, b) => a - b);
        const text = formatRange(pages);
        expect(parseRange(text, 40)).toEqual(sorted.length === 0 ? null : sorted);
      }),
      { seed: 11, numRuns: 200 },
    );
  });
});
