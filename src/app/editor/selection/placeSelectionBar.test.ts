import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { BAR_EDGE_MIN, placeSelectionBar } from './placeSelectionBar';

describe('fast-check properties', () => {
  it('placeSelectionBar stays inside the safe area for any box and viewport', () => {
    fc.assert(
      fc.property(
        fc.record({
          x: fc.double({ min: -2000, max: 4000, noNaN: true }),
          y: fc.double({ min: -2000, max: 4000, noNaN: true }),
          w: fc.double({ min: 0, max: 3000, noNaN: true }),
          h: fc.double({ min: 0, max: 3000, noNaN: true }),
        }),
        fc.integer({ min: 320, max: 1400 }),
        fc.integer({ min: 400, max: 1400 }),
        fc.boolean(),
        (box, w, h, compact) => {
          const p = placeSelectionBar(box, { w, h }, compact, 460);
          expect(p.left).toBeGreaterThanOrEqual(BAR_EDGE_MIN);
          expect(p.left + p.width).toBeLessThanOrEqual(w - BAR_EDGE_MIN + 1e-6);
          expect(p.top).toBeGreaterThanOrEqual(BAR_EDGE_MIN);
          expect(p.top + p.height).toBeLessThanOrEqual(h + 1e-6);
        },
      ),
    );
  });

  it('flips below a box near the top edge', () => {
    const p = placeSelectionBar({ x: 100, y: 10, w: 100, h: 50 }, { w: 1000, h: 800 }, false, 460);
    expect(p.below).toBe(true);
  });
});
