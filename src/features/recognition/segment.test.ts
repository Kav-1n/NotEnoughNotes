import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TOOL } from '@/ink';
import { isWritingStroke, lineHash, segmentLines, type SegmentStroke } from './segment';

const SEED = 0xb10;

function s(id: string, x: number, y: number, w: number, h: number): SegmentStroke {
  return { id, bounds: { x, y, w, h } };
}

/** A word of letters 12 pt apart, 16 pt tall (x-height), starting at `x` on the line whose top is `y`. */
function word(prefix: string, x: number, y: number, letters = 4): SegmentStroke[] {
  return Array.from({ length: letters }, (_, i) =>
    s(`${prefix}${String(i)}`, x + i * 12, y, 10, 16),
  );
}

describe('isWritingStroke', () => {
  it('accepts pens and pencil without a shape, and nothing else', () => {
    for (const tool of [TOOL.ballpoint, TOOL.fountain, TOOL.fineliner, TOOL.pencil]) {
      expect(isWritingStroke({ tool })).toBe(true);
    }
    expect(isWritingStroke({ tool: TOOL.highlighter })).toBe(false);
    expect(isWritingStroke({ tool: TOOL.tape })).toBe(false);
    expect(
      isWritingStroke({
        tool: TOOL.ballpoint,
        shape: { kind: 1, points: [0, 0, 10, 10] } as never,
      }),
    ).toBe(false);
  });
});

describe('segmentLines', () => {
  it('returns no lines for no strokes or only invalid bounds', () => {
    expect(segmentLines([])).toEqual([]);
    expect(segmentLines([s('a', Number.NaN, 0, 1, 1), s('b', 0, 0, -1, 4)])).toEqual([]);
  });

  it('groups two words on a line and keeps two lines apart, top to bottom', () => {
    const lines = segmentLines([
      ...word('b', 0, 60),
      ...word('a', 0, 0),
      ...word('c', 70, 2), // the same line as `a`, a normal word gap away
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.strokeIds).toEqual(['a0', 'a1', 'a2', 'a3', 'c0', 'c1', 'c2', 'c3']);
    expect(lines[0]?.bounds).toEqual({ x: 0, y: 0, w: 116, h: 18 });
    expect(lines[1]?.strokeIds).toEqual(['b0', 'b1', 'b2', 'b3']);
  });

  it('splits a line at a gap wider than three median heights', () => {
    const lines = segmentLines([...word('a', 0, 0), ...word('z', 46 + 16 * 3 + 1, 0)]);
    expect(lines.map((line) => line.strokeIds[0])).toEqual(['a0', 'z0']);
  });

  it('keeps ascenders and descenders on their line', () => {
    const lines = segmentLines([
      ...word('a', 0, 0),
      s('l', 50, -10, 6, 26), // an ascender
      s('g', 62, 4, 10, 24), // a descender
      ...word('b', 0, 40),
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.strokeIds).toContain('l');
    expect(lines[0]?.strokeIds).toContain('g');
  });

  it('attaches dots and commas to the nearest line instead of starting one', () => {
    const lines = segmentLines([
      ...word('a', 0, 20),
      s('dot', 13, 10, 2, 2), // an i-dot above the x-height
      s('comma', 50, 34, 2, 5),
      ...word('b', 0, 70),
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.strokeIds).toEqual(expect.arrayContaining(['dot', 'comma']));
  });

  it('keeps a line made only of small marks', () => {
    const lines = segmentLines([...word('a', 0, 0), s('m1', 0, 200, 4, 1), s('m2', 8, 200, 4, 1)]);
    expect(lines).toHaveLength(2);
    expect(lines[1]?.strokeIds).toEqual(['m1', 'm2']);
  });

  it('skips strokes taller than six median heights', () => {
    const lines = segmentLines([...word('a', 0, 0), s('bracket', 60, -100, 4, 300)]);
    expect(lines.flatMap((line) => line.strokeIds)).not.toContain('bracket');
  });

  it('ignores input order (fast-check)', () => {
    const stroke = fc.record({
      x: fc.integer({ min: 0, max: 600 }),
      y: fc.integer({ min: 0, max: 800 }),
      w: fc.integer({ min: 0, max: 40 }),
      h: fc.integer({ min: 0, max: 60 }),
    });
    fc.assert(
      fc.property(
        fc.array(stroke, { maxLength: 40 }).chain((rects) =>
          fc.tuple(
            fc.constant(rects.map((r, i) => s(`s${String(i)}`, r.x, r.y, r.w, r.h))),
            fc.shuffledSubarray(
              rects.map((_, i) => i),
              { minLength: rects.length, maxLength: rects.length },
            ),
          ),
        ),
        ([strokes, order]) => {
          const shuffled = order.flatMap((i) => strokes[i] ?? []);
          expect(shuffled).toHaveLength(strokes.length);
          expect(segmentLines(shuffled)).toEqual(segmentLines(strokes));
        },
      ),
      { seed: SEED, numRuns: 200 },
    );
  });

  it('puts every kept stroke in exactly one line (fast-check)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            x: fc.integer({ min: 0, max: 600 }),
            y: fc.integer({ min: 0, max: 800 }),
            w: fc.integer({ min: 1, max: 30 }),
            h: fc.integer({ min: 4, max: 30 }),
          }),
          { maxLength: 40 },
        ),
        (rects) => {
          const strokes = rects.map((r, i) => s(`s${String(i)}`, r.x, r.y, r.w, r.h));
          const ids = segmentLines(strokes).flatMap((line) => line.strokeIds);
          expect(new Set(ids).size).toBe(ids.length);
          expect(ids.length).toBe(strokes.length); // heights 4..30: nothing is over six medians
        },
      ),
      { seed: SEED, numRuns: 200 },
    );
  });
});

describe('lineHash', () => {
  it('is a SHA-256 hex digest of the sorted ids joined by commas', async () => {
    const hash = await lineHash(['b', 'a']);
    expect(hash).toMatch(/^[0-9a-f]{64}$/u);
    expect(hash).toBe(await lineHash(['a', 'b']));
    expect(hash).not.toBe(await lineHash(['a', 'c']));
  });

  it('ignores order (fast-check)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.string({ minLength: 1, maxLength: 8 }), { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 0, max: 1000 }),
        async (ids, rotate) => {
          const k = rotate % ids.length;
          const rotated = [...ids.slice(k), ...ids.slice(0, k)].reverse();
          expect(await lineHash(rotated)).toBe(await lineHash(ids));
        },
      ),
      { seed: SEED, numRuns: 100 },
    );
  });
});
