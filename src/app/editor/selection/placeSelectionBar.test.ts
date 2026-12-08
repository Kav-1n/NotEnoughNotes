import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { HANDLE_ZONE_PT, ROTATE_HANDLE_OFFSET_PX } from '@/engine/selection/transform';
import {
  placeAtPoint,
  placeBeside,
  placeSelectionBar,
  type BarPlacement,
} from './placeSelectionBar';

// Design values, written out so the tests do not trust the module's constants.
const VIEW = { w: 1180, h: 820 };
const EDGE = 20; // 04 §1: ≥ 20 pt from every window edge
// D2.1: the bar and its satellites stay below the top chrome, the lane that holds the top tool pill: the 20 pt edge
// band plus the 52 pt pill (compact: the 44 pt window controls, 4 pt, then the 48 pt compact pill).
const TOP = 20 + 52;
const TOP_COMPACT = 44 + 4 + 48;
const BOTTOM = 24; // 04 §1: ≥ 24 pt from the bottom edge
const HEIGHT = 52; // 04 §1: 52 pt bar (48 compact)
// 04 §1.1: a 26 pt rotate pill, drawn centred on the engine's rotate zone; its top edge is this far above the box.
const PILL_TOP = ROTATE_HANDLE_OFFSET_PX + 26 / 2;
const DESIGN_PILL_TOP = 16 + 26; // 04 §1.1: a 16 pt stem, then a 26 pt pill
const GAP = 14; // 04 §1 and B3s-fix ruling 7
const HALF = HANDLE_ZONE_PT / 2;

interface R {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Every drawn handle's 44 × 44 zone (the rotate pill's is the engine's rotate zone), worked out independently. */
function zones(b: R): R[] {
  const z = (cx: number, cy: number): R => ({
    x: cx - HALF,
    y: cy - HALF,
    w: 2 * HALF,
    h: 2 * HALF,
  });
  const out = [z(b.x + b.w / 2, b.y - ROTATE_HANDLE_OFFSET_PX)];
  const points: [number, number][] = [
    [0, 0],
    [0.5, 0],
    [1, 0],
    [1, 0.5],
    [1, 1],
    [0.5, 1],
    [0, 1],
    [0, 0.5],
  ];
  for (const [fx, fy] of points) out.push(z(b.x + fx * b.w, b.y + fy * b.h));
  return out;
}

const overlaps = (a: R, b: R): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const rectOf = (p: BarPlacement): R => ({ x: p.left, y: p.top, w: p.width, h: p.height });
const coversAZone = (p: BarPlacement, box: R): boolean =>
  zones(box).some((z) => overlaps(rectOf(p), z));

const boxArb = fc.record({
  x: fc.double({ min: -2000, max: 4000, noNaN: true }),
  y: fc.double({ min: -2000, max: 4000, noNaN: true }),
  w: fc.double({ min: 0, max: 3000, noNaN: true }),
  h: fc.double({ min: 0, max: 3000, noNaN: true }),
});
/** Boxes around a window, so that most of them leave room above or below. */
const nearBoxArb = fc.record({
  x: fc.double({ min: -300, max: 1500, noNaN: true }),
  y: fc.double({ min: -100, max: 1300, noNaN: true }),
  w: fc.double({ min: 0, max: 1200, noNaN: true }),
  h: fc.double({ min: 0, max: 900, noNaN: true }),
});

describe('placeSelectionBar with handles drawn (B3s-fix ruling 7)', () => {
  it('sits above the box, bottom edge at the rotate pill top − 14 pt and clear of the rotate zone', () => {
    const box = { x: 400, y: 400, w: 240, h: 120 };
    const p = placeSelectionBar(box, VIEW, false, 460, { handles: true });
    expect(p.below).toBe(false);
    expect(p.top + p.height).toBeLessThanOrEqual(box.y - PILL_TOP - GAP);
    expect(p.top + p.height).toBeLessThanOrEqual(box.y - DESIGN_PILL_TOP - GAP);
    expect(p.top + p.height).toBeLessThanOrEqual(box.y - ROTATE_HANDLE_OFFSET_PX - HALF);
    expect(p.top + p.height).toBe(box.y - Math.max(PILL_TOP + GAP, ROTATE_HANDLE_OFFSET_PX + HALF));
    expect(coversAZone(p, box)).toBe(false);
  });

  it('sits 22 pt under a box near the top, outside the bottom handles’ zones', () => {
    const box = { x: 400, y: 90, w: 240, h: 120 };
    const p = placeSelectionBar(box, VIEW, false, 460, { handles: true });
    expect(p.below).toBe(true);
    expect(p.top).toBe(box.y + box.h + HALF);
    expect(coversAZone(p, box)).toBe(false);
  });

  it('draws handles by default', () => {
    const box = { x: 400, y: 400, w: 240, h: 120 };
    const byDefault = placeSelectionBar(box, VIEW, false);
    expect(byDefault).toEqual(placeSelectionBar(box, VIEW, false, 460, { handles: true }));
    // …which is not the read-only placement: the handles move the bar.
    expect(byDefault).not.toEqual(placeSelectionBar(box, VIEW, false, 460, { handles: false }));
  });

  it('flips with the bar’s top edge where 04 §1 puts it, with or without handles', () => {
    const at = (y: number, handles: boolean): BarPlacement =>
      placeSelectionBar({ x: 400, y, w: 240, h: 120 }, VIEW, false, 460, { handles });
    // 04 §1 flips at 136 pt; the bar also stays below the top chrome (D2.1), which moves the flip to 138 pt.
    expect(at(137, false).below).toBe(true);
    expect(at(138, false).below).toBe(false);
    const readOnlyTop = at(138, false).top;
    expect(readOnlyTop).toBe(138 - GAP - HEIGHT);
    expect(readOnlyTop).toBe(TOP);
    const lowestFlip = [...Array(400).keys()].find((y) => !at(y, true).below);
    expect(lowestFlip).toBeDefined();
    expect(at(lowestFlip ?? 0, true).top).toBe(readOnlyTop);
    expect(
      coversAZone(at((lowestFlip ?? 0) - 1, true), {
        x: 400,
        y: (lowestFlip ?? 0) - 1,
        w: 240,
        h: 120,
      }),
    ).toBe(false);
  });

  it('goes inside a box taller than the window, above the bottom handles’ zones', () => {
    const box = { x: 100, y: 60, w: 980, h: 740 };
    const p = placeSelectionBar(box, VIEW, false, 460, { handles: true });
    expect(coversAZone(p, box)).toBe(false);
    expect(p.top).toBeGreaterThanOrEqual(TOP);
    expect(p.top + p.height).toBeLessThanOrEqual(VIEW.h - BOTTOM);
    expect(p.top + p.height).toBeLessThanOrEqual(box.y + box.h - HALF);
  });

  it('never covers a handle zone when the box leaves room above or below it', () => {
    fc.assert(
      fc.property(
        nearBoxArb,
        fc.integer({ min: 320, max: 1400 }),
        fc.integer({ min: 400, max: 1400 }),
        fc.boolean(),
        (box, w, h, compact) => {
          const height = compact ? 48 : HEIGHT;
          const maxTop = h - BOTTOM - height;
          const fits = (top: number): boolean =>
            top >= (compact ? TOP_COMPACT : TOP) && top <= maxTop;
          const above = box.y - Math.max(PILL_TOP + GAP, ROTATE_HANDLE_OFFSET_PX + HALF) - height;
          const below = box.y + box.h + HALF;
          fc.pre(fits(above) || fits(below));
          const p = placeSelectionBar(box, { w, h }, compact, 460, { handles: true });
          expect(coversAZone(p, box)).toBe(false);
        },
      ),
    );
  });
});

describe('placeSelectionBar in read-only (no handles)', () => {
  it('sits 14 pt above the box', () => {
    const box = { x: 400, y: 400, w: 240, h: 120 };
    const p = placeSelectionBar(box, VIEW, false, 460, { handles: false });
    expect(p.below).toBe(false);
    expect(p.top + p.height).toBe(box.y - GAP);
  });

  it('sits 14 pt under a box near the top', () => {
    const box = { x: 400, y: 90, w: 240, h: 120 };
    const p = placeSelectionBar(box, VIEW, false, 460, { handles: false });
    expect(p.below).toBe(true);
    expect(p.top).toBe(box.y + box.h + GAP);
  });

  it('keeps the 14 pt gap on one side whenever a side has room', () => {
    fc.assert(
      fc.property(nearBoxArb, fc.integer({ min: 400, max: 1400 }), (box, h) => {
        const maxTop = h - BOTTOM - HEIGHT;
        const fits = (top: number): boolean => top >= TOP && top <= maxTop;
        fc.pre(fits(box.y - GAP - HEIGHT) || fits(box.y + box.h + GAP));
        const p = placeSelectionBar(box, { w: 1180, h }, false, 460, { handles: false });
        const gapAbove = box.y - (p.top + p.height);
        const gapBelow = p.top - (box.y + box.h);
        expect(Math.abs(gapAbove - GAP) < 1e-6 || Math.abs(gapBelow - GAP) < 1e-6).toBe(true);
      }),
    );
  });
});

describe('placeSelectionBar safe area', () => {
  it('stays inside the safe area for any box and viewport, with or without handles', () => {
    fc.assert(
      fc.property(
        boxArb,
        fc.integer({ min: 320, max: 1400 }),
        fc.integer({ min: 400, max: 1400 }),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom(0, 60),
        (box, w, h, compact, handles, reserve) => {
          const p = placeSelectionBar(box, { w, h }, compact, 460, { handles, reserve });
          expect(p.height).toBe(compact ? 48 : HEIGHT);
          expect(p.left).toBeGreaterThanOrEqual(EDGE);
          expect(p.left + p.width).toBeLessThanOrEqual(w - EDGE + 1e-6);
          // Below the top chrome, so the bar never covers the top tool pill (D2.1; B3s-fix2 ruling 2).
          expect(p.top).toBeGreaterThanOrEqual(compact ? TOP_COMPACT : TOP);
          expect(p.top + p.height).toBeLessThanOrEqual(h - BOTTOM + 1e-6);
        },
      ),
    );
  });

  it('centres on the box and clamps to the 20 pt edge band', () => {
    expect(placeSelectionBar({ x: 0, y: 400, w: 40, h: 40 }, VIEW, false, 300).left).toBe(EDGE);
    const right = placeSelectionBar({ x: 1160, y: 400, w: 20, h: 40 }, VIEW, false, 300);
    expect(right.left + right.width).toBe(VIEW.w - EDGE);
    const mid = placeSelectionBar({ x: 500, y: 400, w: 200, h: 40 }, VIEW, false, 300);
    expect(mid.left + mid.width / 2).toBe(600);
    const narrow = placeSelectionBar(
      { x: 100, y: 400, w: 100, h: 40 },
      { w: 320, h: 700 },
      true,
      460,
    );
    expect(narrow.width).toBe(320 - 2 * EDGE);
    expect(narrow.height).toBe(48);
  });

  it('flips below a box near the top edge', () => {
    const p = placeSelectionBar({ x: 100, y: 10, w: 100, h: 50 }, { w: 1000, h: 800 }, false, 460);
    expect(p.below).toBe(true);
  });
});

describe('placeBeside (the recolour row and the More menu)', () => {
  const bar = { x: 300, y: 300, w: 400, h: 52 };
  const SAT_GAP = 8; // components.md §2.1: the popover anchor gap, space.2

  it('opens 8 pt from the bar on the preferred side, centred', () => {
    const above = placeBeside(bar, { w: 300, h: 52 }, VIEW, true);
    expect(above).toEqual({
      left: 350,
      top: 300 - 8 - 52,
      width: 300,
      above: true,
      maxHeight: 300 - 8 - TOP,
    });
    const below = placeBeside(bar, { w: 300, h: 52 }, VIEW, false);
    expect(below).toEqual({
      left: 350,
      top: 300 + 52 + 8,
      width: 300,
      above: false,
      maxHeight: VIEW.h - BOTTOM - (300 + 52 + 8),
    });
  });

  it('falls back to the other side when the preferred side has no room', () => {
    const p = placeBeside({ ...bar, y: 40 }, { w: 300, h: 52 }, VIEW, true);
    expect(p.above).toBe(false);
    expect(p.top).toBe(40 + 52 + 8);
    const q = placeBeside({ ...bar, y: 700 }, { w: 300, h: 120 }, VIEW, false);
    expect(q.above).toBe(true);
    expect(q.top).toBe(700 - 8 - 120);
    expect(q.maxHeight).toBeGreaterThanOrEqual(120);
  });

  it('stays away from the box, capped, when neither side has room but its side shows half of it', () => {
    // A More menu taller than the room on either side of the bar (a short landscape window) scrolls on the side away
    // from the box, so the selection stays visible for the Stroke width and Size previews.
    const menu = { w: 256, h: 420 };
    // Room: 300 pt above (preferred), 356 pt below.
    expect(placeBeside({ ...bar, y: 380 }, menu, VIEW, true)).toMatchObject({
      above: true,
      top: TOP,
      maxHeight: 380 - 8 - TOP,
    });
    // Room: 320 pt above, 336 pt below (preferred).
    expect(placeBeside({ ...bar, y: 400 }, menu, VIEW, false)).toMatchObject({
      above: false,
      top: 400 + 52 + 8,
      maxHeight: VIEW.h - BOTTOM - (400 + 52 + 8),
    });
  });

  it('stays away from the box, capped, even when it would fit whole on the box side (decision 5)', () => {
    // The landscape More menu without the Stroke width row: it fits only below the bar, over the box, so it stays
    // above while that room shows half of it and scrolls there.
    const menu = { w: 256, h: 340 };
    // Room: 300 pt above (preferred), 356 pt below.
    expect(placeBeside({ ...bar, y: 380 }, menu, VIEW, true)).toMatchObject({
      above: true,
      top: TOP,
      maxHeight: 380 - 8 - TOP,
    });
    // Room: 140 pt above, 516 pt below (preferred is above, under half of 340): the roomier side, whole.
    expect(placeBeside({ ...bar, y: 220 }, menu, VIEW, true)).toMatchObject({
      above: false,
      top: 220 + 52 + 8,
    });
  });

  it('takes the roomier side, capped, when its side would show less than half of it', () => {
    const menu = { w: 256, h: 420 };
    const short = { w: 1180, h: 520 };
    // Room: 20 pt above (preferred, under half of 420), 336 pt below.
    expect(placeBeside({ ...bar, y: 100 }, menu, short, true)).toMatchObject({
      above: false,
      top: 100 + 52 + 8,
      maxHeight: short.h - BOTTOM - (100 + 52 + 8),
    });
    // Room: 280 pt above, 76 pt below (preferred, under half of 420).
    expect(placeBeside({ ...bar, y: 360 }, menu, short, false)).toMatchObject({
      above: true,
      top: TOP,
      maxHeight: 360 - 8 - TOP,
    });
  });

  it('never comes within 8 pt of a bar inside the safe area, and keeps the side away from the box while it shows half of it, else takes the roomier side', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 400, max: 1400 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.record({ w: fc.integer({ min: 0, max: 900 }), h: fc.integer({ min: 1, max: 1600 }) }),
        fc.boolean(),
        (h, at, size, preferAbove) => {
          const anchor = { x: 200, y: TOP + at * (h - BOTTOM - HEIGHT - TOP), w: 400, h: HEIGHT };
          const p = placeBeside(anchor, size, { w: 1180, h }, preferAbove);
          const shown = Math.min(size.h, p.maxHeight);
          if (p.above) expect(p.top + shown).toBeLessThanOrEqual(anchor.y - SAT_GAP + 1e-6);
          else expect(p.top).toBeGreaterThanOrEqual(anchor.y + anchor.h + SAT_GAP - 1e-6);
          const roomAbove = Math.max(0, anchor.y - SAT_GAP - TOP);
          const roomBelow = Math.max(0, h - BOTTOM - (anchor.y + anchor.h + SAT_GAP));
          const roomPreferred = preferAbove ? roomAbove : roomBelow;
          if (size.h <= roomPreferred) expect(shown).toBe(size.h);
          if (roomPreferred >= size.h * 0.5) {
            expect(p.above).toBe(preferAbove);
          } else {
            expect(p.above).toBe(roomAbove >= roomBelow);
            if (size.h <= Math.max(roomAbove, roomBelow)) expect(shown).toBe(size.h);
          }
        },
      ),
    );
  });

  it('aligns to the bar’s start or end and clamps into the window', () => {
    expect(placeBeside(bar, { w: 200, h: 100 }, VIEW, true, 'start').left).toBe(300);
    const end = placeBeside(bar, { w: 200, h: 100 }, VIEW, true, 'end');
    expect(end.left + end.width).toBe(700);
    const wide = placeBeside(bar, { w: 600, h: 52 }, { w: 320, h: 700 }, true);
    expect(wide).toMatchObject({ left: EDGE, width: 320 - 2 * EDGE });
  });

  it('stays inside the safe area for any anchor and size', () => {
    fc.assert(
      fc.property(
        boxArb,
        fc.record({ w: fc.integer({ min: 0, max: 900 }), h: fc.integer({ min: 0, max: 1600 }) }),
        fc.integer({ min: 320, max: 1400 }),
        fc.integer({ min: 400, max: 1400 }),
        fc.boolean(),
        fc.constantFrom('center' as const, 'start' as const, 'end' as const),
        fc.boolean(),
        (anchor, size, w, h, preferAbove, align, compact) => {
          const p = placeBeside(anchor, size, { w, h }, preferAbove, align, compact);
          expect(p.left).toBeGreaterThanOrEqual(EDGE);
          expect(p.left + p.width).toBeLessThanOrEqual(w - EDGE + 1e-6);
          expect(p.top).toBeGreaterThanOrEqual(compact ? TOP_COMPACT : TOP);
          expect(p.maxHeight).toBeGreaterThanOrEqual(0);
          expect(p.top + Math.min(size.h, p.maxHeight)).toBeLessThanOrEqual(h - BOTTOM + 1e-6);
        },
      ),
    );
  });
});

describe('the recolour row beside the bar (B3s-fix2 ruling 2)', () => {
  const ROW = 52; // the row is one toolbar high
  const RESERVE = ROW + 8; // and opens 8 pt (space.2) from the bar
  const ABOVE = Math.max(PILL_TOP + GAP, ROTATE_HANDLE_OFFSET_PX + HALF);
  /** The rotate pill as drawn: 26 pt wide, centred over the box, its top edge `PILL_TOP` above the box. */
  const pill = (b: R): R => ({ x: b.x + b.w / 2 - 13, y: b.y - PILL_TOP, w: 26, h: 26 });
  /** Box tops where the bar flips above the box but, before this ruling, the row had no room above the bar. */
  const bandBoxArb = fc.record({
    x: fc.double({ min: -100, max: 1000, noNaN: true }),
    y: fc.double({ min: 185, max: 197, noNaN: true }),
    w: fc.double({ min: 0, max: 700, noNaN: true }),
    h: fc.double({ min: 0, max: 400, noNaN: true }),
  });
  /** A side of the box has room for the bar and the row beyond it, inside the safe area. */
  const roomForBoth = (box: R, vp: { w: number; h: number }): boolean => {
    const maxTop = vp.h - BOTTOM - HEIGHT;
    const above = box.y - ABOVE - HEIGHT;
    const below = box.y + box.h + HALF;
    return (
      (above - RESERVE >= TOP && above <= maxTop) || (below >= TOP && below + RESERVE <= maxTop)
    );
  };

  for (const vp of [
    { w: 1180, h: 820 },
    { w: 820, h: 1180 },
  ]) {
    it(`opens the row away from the box, off the rotate pill, the handle zones and the box, at ${String(vp.w)} × ${String(vp.h)}`, () => {
      fc.assert(
        fc.property(
          fc.oneof(nearBoxArb, bandBoxArb),
          fc.integer({ min: 120, max: 460 }),
          fc.integer({ min: 0, max: 900 }),
          (box, barW, rowW) => {
            fc.pre(roomForBoth(box, vp));
            const p = placeSelectionBar(box, vp, false, barW, { handles: true, reserve: RESERVE });
            const anchor = { x: p.left, y: p.top, w: p.width, h: p.height };
            const row = placeBeside(anchor, { w: rowW, h: ROW }, vp, !p.below);
            const rowRect: R = { x: row.left, y: row.top, w: row.width, h: ROW };
            // The row opens on the bar's side away from the box, whole, inside the safe area.
            expect(row.above).toBe(!p.below);
            expect(row.maxHeight).toBeGreaterThanOrEqual(ROW);
            if (row.above) expect(row.top + ROW).toBeLessThanOrEqual(p.top - 8 + 1e-6);
            else expect(row.top).toBeGreaterThanOrEqual(p.top + p.height + 8 - 1e-6);
            expect(row.top).toBeGreaterThanOrEqual(TOP);
            expect(row.top + ROW).toBeLessThanOrEqual(vp.h - BOTTOM + 1e-6);
            expect(row.left).toBeGreaterThanOrEqual(EDGE);
            expect(row.left + row.width).toBeLessThanOrEqual(vp.w - EDGE + 1e-6);
            // Neither the row nor the bar covers the rotate pill, a handle zone or the box.
            for (const r of [rowRect, rectOf(p)]) {
              expect(overlaps(r, box)).toBe(false);
              expect(overlaps(r, pill(box))).toBe(false);
              expect(zones(box).some((z) => overlaps(r, z))).toBe(false);
            }
          },
        ),
      );
    });
  }

  it('puts the bar under a box whose top is in the 185–197 pt band, so the row never opens over the pill', () => {
    for (let y = 185; y <= 197; y += 0.5) {
      const box = { x: 400, y, w: 240, h: 120 };
      const p = placeSelectionBar(box, VIEW, false, 300, { handles: true, reserve: RESERVE });
      expect(p.below).toBe(true);
      expect(p.top).toBe(y + 120 + HALF);
      const row = placeBeside(
        { x: p.left, y: p.top, w: p.width, h: p.height },
        { w: 400, h: ROW },
        VIEW,
        false,
      );
      expect(row.above).toBe(false);
      expect(overlaps({ x: row.left, y: row.top, w: row.width, h: ROW }, pill(box))).toBe(false);
    }
  });

  it('places the bar from the box alone, so it does not move when the row opens or closes', () => {
    const box = { x: 400, y: 400, w: 240, h: 120 };
    const first = placeSelectionBar(box, VIEW, false, 300, { handles: true, reserve: RESERVE });
    expect(placeSelectionBar(box, VIEW, false, 300, { handles: true, reserve: RESERVE })).toEqual(
      first,
    );
    // Above the box with room for the row above it: where it would be without Recolor.
    expect(first).toEqual(placeSelectionBar(box, VIEW, false, 300, { handles: true }));
  });

  it('places as before without Recolor, and when no side has room for the bar and the row', () => {
    fc.assert(
      fc.property(nearBoxArb, fc.boolean(), fc.boolean(), (box, compact, handles) => {
        expect(placeSelectionBar(box, VIEW, compact, 300, { handles, reserve: 0 })).toEqual(
          placeSelectionBar(box, VIEW, compact, 300, { handles }),
        );
      }),
    );
    // Room above for the bar but not the row, none below: the bar keeps its place above the box.
    const tall = { x: 400, y: 187, w: 240, h: 560 };
    const p = placeSelectionBar(tall, VIEW, false, 300, { handles: true, reserve: RESERVE });
    expect(p).toEqual(placeSelectionBar(tall, VIEW, false, 300, { handles: true }));
    expect(p).toMatchObject({ top: TOP, below: false });
  });
});

describe('placeAtPoint (the canvas context menu)', () => {
  const menu = { w: 256, h: 240 };

  it('opens at the press point and extends away from the writing hand', () => {
    expect(placeAtPoint({ x: 600, y: 300 }, menu, VIEW, 'right')).toEqual({
      left: 600 - 256,
      top: 300,
    });
    expect(placeAtPoint({ x: 600, y: 300 }, menu, VIEW, 'left')).toEqual({ left: 600, top: 300 });
  });

  it('flips up from the point when there is no room below it', () => {
    expect(placeAtPoint({ x: 600, y: 700 }, menu, VIEW, 'left').top).toBe(700 - 240);
  });

  it('stays inside the safe area for any point', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -500, max: 2000, noNaN: true }),
        fc.double({ min: -500, max: 2000, noNaN: true }),
        fc.record({ w: fc.integer({ min: 0, max: 280 }), h: fc.integer({ min: 0, max: 340 }) }),
        fc.integer({ min: 320, max: 1400 }),
        fc.integer({ min: 400, max: 1400 }),
        fc.constantFrom('left' as const, 'right' as const),
        (x, y, size, w, h, hand) => {
          const p = placeAtPoint({ x, y }, size, { w, h }, hand);
          expect(p.left).toBeGreaterThanOrEqual(EDGE);
          expect(p.left + size.w).toBeLessThanOrEqual(w - EDGE + 1e-6);
          expect(p.top).toBeGreaterThanOrEqual(EDGE);
          expect(p.top + size.h).toBeLessThanOrEqual(h - BOTTOM + 1e-6);
        },
      ),
    );
  });
});
