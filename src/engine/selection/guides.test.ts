/**
 * Unit and fast-check property tests for alignment guides (C4, rulings 2–6, 12, 14; ADR-0007 §4).
 */
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { INK_ALGORITHM_VERSION, SHAPE_KIND, TOOL, type ShapeFit, type StrokeData } from '@/ink';
import type { Rect } from '@/lib/pure/geometry';
import type { HitTestApi, ItemKindRegistry, PagesApi } from '../types';
import {
  CLUSTER_MERGE_GAP_PT,
  collectSnapCandidates,
  MAX_SNAP_CANDIDATE_BOXES,
  mergeStrokeClusters,
  PAGE_MARGIN_PT,
  rotatedFrameBounds,
  SNAP_SEARCH_RADIUS_PT,
  snapBoxCornerResize,
  snapBoxEdgeResize,
  snapBoxMove,
  snapThresholdPt,
  type SnapCandidates,
  type SnapLine,
} from './guides';

function makeStroke(x0: number, y0: number, x1: number, y1: number, shape?: ShapeFit): StrokeData {
  return {
    tool: TOOL.ballpoint,
    style: { color: '#1B1B1FFF', width: 2, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    algorithmVersion: INK_ALGORITHM_VERSION,
    createdAt: { ms: 1_700_000_000_000, counter: 0 },
    pressureMode: 'measured',
    samples: {
      x: new Float64Array([x0, x1]),
      y: new Float64Array([y0, y1]),
      t: new Float64Array([0, 16]),
      pressure: new Float64Array([0.5, 0.5]),
    },
    ...(shape !== undefined ? { shape } : {}),
  };
}

const arbRect = fc.record({
  x: fc.double({ min: -500, max: 1500, noNaN: true, noDefaultInfinity: true }),
  y: fc.double({ min: -500, max: 1500, noNaN: true, noDefaultInfinity: true }),
  w: fc.double({ min: 1, max: 400, noNaN: true, noDefaultInfinity: true }),
  h: fc.double({ min: 1, max: 400, noNaN: true, noDefaultInfinity: true }),
});

const arbLine = fc.record({
  at: fc.double({ min: -500, max: 1500, noNaN: true, noDefaultInfinity: true }),
  min: fc.double({ min: -500, max: 500, noNaN: true, noDefaultInfinity: true }),
  max: fc.double({ min: 500, max: 1500, noNaN: true, noDefaultInfinity: true }),
  source: fc.constantFrom<'page' | 'item' | 'stroke'>('page', 'item', 'stroke'),
  priority: fc.constantFrom<0 | 1 | 2>(0, 1, 2),
});

const arbCandidates = fc.record({
  x: fc.array(arbLine, { maxLength: 30 }),
  y: fc.array(arbLine, { maxLength: 30 }),
});

describe('snapThresholdPt', () => {
  it('scales 5 screen px by zoom and clamps to 1–12 pt (C4 ruling 2)', () => {
    expect(snapThresholdPt(1)).toBe(5);
    expect(snapThresholdPt(2)).toBe(2.5);
    expect(snapThresholdPt(10)).toBe(1);
    expect(snapThresholdPt(0.25)).toBe(12);
    expect(snapThresholdPt(0)).toBe(5);
    expect(snapThresholdPt(Number.NaN)).toBe(5);
  });
});

describe('snapBoxMove property tests (ADR-0007 §4)', () => {
  it('property 1 (bounded adjustment): snapped delta is within thresholdPt and unsnapped emits no guide', () => {
    fc.assert(
      fc.property(
        arbRect,
        arbCandidates,
        fc.double({ min: 0, max: 20, noNaN: true, noDefaultInfinity: true }),
        (rawBox, candidates, thresholdPt) => {
          const res = snapBoxMove(rawBox, candidates, thresholdPt);
          const gx = res.guides.find((g) => g.axis === 'x');
          const gy = res.guides.find((g) => g.axis === 'y');
          expect(res.guides.length).toBeLessThanOrEqual(2);
          if (gx !== undefined) {
            expect(Math.abs(res.dx)).toBeLessThanOrEqual(thresholdPt + 1e-6);
          } else {
            expect(res.dx).toBe(0);
          }
          if (gy !== undefined) {
            expect(Math.abs(res.dy)).toBeLessThanOrEqual(thresholdPt + 1e-6);
          } else {
            expect(res.dy).toBe(0);
          }
          expect(res.box.x).toBeCloseTo(rawBox.x + res.dx, 9);
          expect(res.box.y).toBeCloseTo(rawBox.y + res.dy, 9);
          expect(res.box.w).toBe(rawBox.w);
          expect(res.box.h).toBe(rawBox.h);
        },
      ),
      { numRuns: 200 },
    );
  });

  // The app passes `snapThresholdPt(zoom)`, which is clamped to 1–12 pt (guides.ts:47-54): a smaller threshold is an
  // input it never produces (T14u).
  const arbAppThreshold = fc.double({ min: 1, max: 12, noNaN: true, noDefaultInfinity: true });
  // Mirrors TIE_EPS in guides.ts (not exported): lines closer than this tie, and a tie goes to the first line in the
  // list. A line just outside the threshold on the first pass can lie inside it after the box has snapped to a second
  // line less than TIE_EPS away, win that tie and move the guide by less than TIE_EPS.
  const TIE_EPS = 1e-9;
  const guideKey = (g: { axis: string; source: string }): string[] => [g.axis, g.source];

  function expectIdempotent(rawBox: Rect, candidates: SnapCandidates, thresholdPt: number): void {
    const first = snapBoxMove(rawBox, candidates, thresholdPt);
    const second = snapBoxMove(first.box, candidates, thresholdPt);
    expect(Math.abs(second.dx)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(second.dy)).toBeLessThanOrEqual(1e-9);
    expect(second.guides.map(guideKey)).toEqual(first.guides.map(guideKey));
    second.guides.forEach((g, i) => {
      expect(Math.abs(g.at - (first.guides[i]?.at ?? Number.NaN))).toBeLessThanOrEqual(TIE_EPS);
    });
  }

  it('property 2 (idempotence): snapping an already-snapped box yields zero delta and the same guides', () => {
    const runs = Number((import.meta.env.VITE_GUIDES_P2_RUNS as string | undefined) ?? '200');
    fc.assert(fc.property(arbRect, arbCandidates, arbAppThreshold, expectIdempotent), {
      numRuns: runs,
    });
  });

  const line = (at: number): SnapLine => ({ at, min: 0, max: 500, source: 'page', priority: 0 });

  it('property 2 counterexample (seed -590938658): lines within TIE_EPS move the guide by less than TIE_EPS', () => {
    const candidates: SnapCandidates = { x: [line(-2e-323), line(0)], y: [] };
    const first = snapBoxMove({ x: 5e-324, y: 0, w: 1, h: 1 }, candidates, 2e-323);
    const second = snapBoxMove(first.box, candidates, 2e-323);
    expect(first.guides[0]?.at).toBe(0);
    expect(second.guides[0]?.at).toBe(-2e-323);
    expect(Math.abs((second.guides[0]?.at ?? 1) - (first.guides[0]?.at ?? 0))).toBeLessThan(
      TIE_EPS,
    );
  });

  it('property 2 at an app threshold: a line just outside the threshold wins the tie on the second pass', () => {
    const candidates: SnapCandidates = { x: [line(105.000000000001), line(105)], y: [] };
    const rawBox = { x: 100, y: 0, w: 1000, h: 10 };
    const first = snapBoxMove(rawBox, candidates, 5);
    const second = snapBoxMove(first.box, candidates, 5);
    expect(first.guides[0]?.at).toBe(105);
    expect(second.guides[0]?.at).toBe(105.000000000001);
    expect(Math.abs((second.guides[0]?.at ?? 0) - (first.guides[0]?.at ?? 0))).toBeLessThan(
      TIE_EPS,
    );
    expectIdempotent(rawBox, candidates, 5);
  });
});

describe('snapBoxMove tie-breaking and guide spans', () => {
  it('breaks equal-distance ties by page centre > item/cluster centre > edge', () => {
    const candidates: SnapCandidates = {
      x: [
        { at: 100, min: 0, max: 100, source: 'item', priority: 2 },
        { at: 150, min: 0, max: 100, source: 'item', priority: 1 },
        { at: 200, min: 0, max: 800, source: 'page', priority: 0 },
      ],
      y: [],
    };
    // Box with left=98, center=148, right=198 -> all three are +2 pt away.
    const res = snapBoxMove({ x: 98, y: 50, w: 100, h: 40 }, candidates, 5);
    expect(res.dx).toBe(2);
    expect(res.guides).toEqual([{ axis: 'x', at: 200, from: 0, to: 800, source: 'page' }]);
  });

  it('prefers item/cluster centre over edge on equal distance', () => {
    const candidates: SnapCandidates = {
      x: [
        { at: 100, min: 10, max: 90, source: 'item', priority: 2 },
        { at: 150, min: 10, max: 90, source: 'stroke', priority: 1 },
      ],
      y: [],
    };
    const res = snapBoxMove({ x: 98, y: 200, w: 100, h: 40 }, candidates, 5);
    expect(res.dx).toBe(2);
    expect(res.guides).toEqual([{ axis: 'x', at: 150, from: 10, to: 240, source: 'stroke' }]);
  });

  it('unclamped: allows snapping without clamping to page bounds (C4 ruling 14)', () => {
    const candidates: SnapCandidates = {
      x: [{ at: -10, min: 0, max: 100, source: 'item', priority: 2 }],
      y: [],
    };
    const res = snapBoxMove({ x: -12, y: 20, w: 40, h: 40 }, candidates, 5);
    expect(res.dx).toBe(2);
    expect(res.box.x).toBe(-10);
  });
});

describe('snapBoxEdgeResize and snapBoxCornerResize', () => {
  const candidates: SnapCandidates = {
    x: [{ at: 200, min: 0, max: 800, source: 'page', priority: 0 }],
    y: [{ at: 300, min: 0, max: 600, source: 'page', priority: 0 }],
  };

  it('snaps the moving side on e/w/s/n edge resizes and respects minSizePt', () => {
    const eRes = snapBoxEdgeResize({ x: 100, y: 50, w: 97, h: 40 }, 'e', candidates, 5, 10);
    expect(eRes.box.w).toBe(100);
    expect(eRes.guides).toHaveLength(1);
    expect(eRes.guides[0]?.axis).toBe('x');

    const wRes = snapBoxEdgeResize({ x: 203, y: 50, w: 80, h: 40 }, 'w', candidates, 5, 10);
    expect(wRes.box.x).toBe(200);
    expect(wRes.box.w).toBe(83);

    const sRes = snapBoxEdgeResize({ x: 50, y: 200, w: 40, h: 102 }, 's', candidates, 5, 10);
    expect(sRes.box.h).toBe(100);
    expect(sRes.guides[0]?.axis).toBe('y');

    const nRes = snapBoxEdgeResize({ x: 50, y: 298, w: 40, h: 80 }, 'n', candidates, 5, 10);
    expect(nRes.box.y).toBe(300);
    expect(nRes.box.h).toBe(78);

    // Rejects snap that would shrink below minSizePt
    const tooSmall = snapBoxEdgeResize({ x: 196, y: 50, w: 12, h: 40 }, 'e', candidates, 10, 48);
    expect(tooSmall.guides).toEqual([]);
    expect(tooSmall.box.w).toBe(12);
  });

  it('keeps uniform scale on corner resize and picks the axis with smaller delta (ruling 14)', () => {
    // bounds: 100..200 x 100..200 (100x100). Anchor for 'se' is (100,100).
    // At rawScale = 1.97: movingX = 297, movingY = 297.
    // Candidates: x=301 (delta 4), y=299 (delta 2) -> y wins, scale becomes (299-100)/100 = 1.99.
    const cands: SnapCandidates = {
      x: [{ at: 301, min: 0, max: 800, source: 'item', priority: 2 }],
      y: [{ at: 299, min: 0, max: 600, source: 'item', priority: 2 }],
    };
    const res = snapBoxCornerResize({ x: 100, y: 100, w: 100, h: 100 }, 'se', 1.97, cands, 5);
    expect(res.scale).toBeCloseTo(1.99, 6);
    expect(res.box.w).toBeCloseTo(199, 6);
    expect(res.box.h).toBeCloseTo(199, 6);
    expect(res.guides).toHaveLength(1);
    expect(res.guides[0]?.axis).toBe('y');
    expect(res.guides[0]?.at).toBe(299);
  });

  it('enforces minimum scale 0.05 on corner resize', () => {
    const cands: SnapCandidates = {
      x: [{ at: 101, min: 0, max: 800, source: 'item', priority: 2 }],
      y: [],
    };
    // bounds w=100, anchor=(100,100), minSize=5 -> x=101 is only 1 pt from anchor (< 5 pt), rejected.
    const res = snapBoxCornerResize({ x: 100, y: 100, w: 100, h: 100 }, 'se', 0.05, cands, 5);
    expect(res.guides).toEqual([]);
    expect(res.scale).toBe(0.05);
  });
});

describe('mergeStrokeClusters and collectSnapCandidates', () => {
  it('merges strokes within CLUSTER_MERGE_GAP_PT (8 pt) and leaves farther strokes separate', () => {
    const merged = mergeStrokeClusters([
      { x: 0, y: 0, w: 10, h: 10 },
      { x: 18, y: 0, w: 10, h: 10 }, // gap = 8 -> merges
      { x: 40, y: 0, w: 10, h: 10 }, // gap = 12 -> separate
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.sort((a, b) => a.x - b.x)).toEqual([
      { x: 0, y: 0, w: 28, h: 10 },
      { x: 40, y: 0, w: 10, h: 10 },
    ]);
  });

  it('collects page margins, centres, expanded margin divider, items, clusters, shapes, and caps at 48 boxes', () => {
    const strokes = new Map<string, StrokeData>();
    // Selected stroke (should be excluded on normal move)
    strokes.set('sel', makeStroke(100, 100, 140, 140));
    // Two nearby strokes within 8 pt -> merge into 1 cluster
    strokes.set('s1', makeStroke(200, 100, 220, 120));
    strokes.set('s2', makeStroke(225, 100, 240, 120));
    // A recognised shape right next to s2 -> stays its own box
    strokes.set(
      'shape1',
      makeStroke(242, 100, 262, 120, { kind: SHAPE_KIND.line, params: [242, 100, 262, 120] }),
    );
    // 60 more distant strokes spaced 30 pt apart -> tests 48-box cap
    for (let i = 0; i < 60; i += 1) {
      const x = 10 + i * 30;
      const y = 300 + i * 30;
      strokes.set(`extra-${String(i)}`, makeStroke(x, y, x + 10, y + 10));
    }

    const strokesInRect = vi.fn(() => [...strokes.keys()]);
    const pages: PagesApi = {
      record: () => ({
        id: 'p1',
        order: 0,
        size: { w: 900, h: 800 },
        template: { kind: 'lined', spacingPt: 28, marginRight50: true, baseWidthPt: 600 },
        pdfPage: null,
        createdAt: { ms: 0, counter: 0 },
      }),
      page: () =>
        ({
          items: () => [
            { id: 'item-live', kind: 'text', frame: { x: 50, y: 50, w: 80, h: 30, rot: 0 } },
            { id: 'item-sel', kind: 'text', frame: { x: 100, y: 100, w: 40, h: 40, rot: 0 } },
            { id: 'item-del', kind: 'text', frame: { x: 60, y: 60, w: 40, h: 40, rot: 0 } },
          ],
          isDeleted: (id: string) => id === 'item-del',
        }) as never,
    } as unknown as PagesApi;

    const hit = {
      strokesInRect,
      stroke: (_p: string, id: string) => strokes.get(id) ?? null,
    } as unknown as HitTestApi;
    const items = {
      get: (kind: string) =>
        kind === 'text'
          ? {
              bounds: (rec: { frame: Rect }) => rec.frame,
            }
          : undefined,
    } as unknown as ItemKindRegistry;

    const startBox = { x: 100, y: 100, w: 40, h: 40 };
    const cands = collectSnapCandidates({
      pageId: 'p1',
      startBox,
      pages,
      hit,
      items,
      excludeStrokeIds: ['sel'],
      excludeItemIds: ['item-sel'],
      includeStartBox: false,
    });

    // Queried strokesInRect inflated by SNAP_SEARCH_RADIUS_PT (240)
    expect(strokesInRect).toHaveBeenCalledWith('p1', {
      x: 100 - SNAP_SEARCH_RADIUS_PT,
      y: 100 - SNAP_SEARCH_RADIUS_PT,
      w: 40 + 2 * SNAP_SEARCH_RADIUS_PT,
      h: 40 + 2 * SNAP_SEARCH_RADIUS_PT,
    });

    // Page lines: 4 x-lines (24, 450, 876, 600 expanded divider) and 3 y-lines (24, 400, 776); no lined template lines!
    const pageX = cands.x.filter((l: SnapLine) => l.source === 'page').map((l) => l.at);
    expect(pageX).toEqual([PAGE_MARGIN_PT, 450, 900 - PAGE_MARGIN_PT, 600]);
    const pageY = cands.y.filter((l: SnapLine) => l.source === 'page').map((l) => l.at);
    expect(pageY).toEqual([PAGE_MARGIN_PT, 400, 800 - PAGE_MARGIN_PT]);

    // Total non-page x-lines <= MAX_SNAP_CANDIDATE_BOXES * 3
    const nonPageX = cands.x.filter((l) => l.source !== 'page');
    expect(nonPageX.length).toBe(MAX_SNAP_CANDIDATE_BOXES * 3);

    // Live item included (x=50), deleted and excluded items not included
    expect(cands.x.some((l) => l.source === 'item' && l.at === 50)).toBe(true);
    expect(cands.x.some((l) => l.source === 'item' && l.at === 60)).toBe(false);
    expect(cands.x.some((l) => l.source === 'item' && l.at === 100)).toBe(false);

    // Option-drag duplicate includes startBox (x=100, center=120, right=140)
    const dupCands = collectSnapCandidates({
      pageId: 'p1',
      startBox,
      pages,
      hit,
      items,
      excludeStrokeIds: ['sel'],
      excludeItemIds: ['item-sel'],
      includeStartBox: true,
    });
    expect(dupCands.x.some((l) => l.source === 'stroke' && l.at === 120 && l.priority === 1)).toBe(
      true,
    );
    expect(CLUSTER_MERGE_GAP_PT).toBe(8);
  });

  it('uses HitTestApi.strokeBounds when provided without decoding or reading page bytes (finding 2)', () => {
    const cachedRect: Rect = { x: 310, y: 220, w: 40, h: 20 };
    const pageStrokeSpy = vi.fn(() => null);
    const strokeBoundsSpy = vi.fn(() => cachedRect);
    const pages: PagesApi = {
      record: () => ({
        id: 'p1',
        order: 0,
        size: { w: 600, h: 800 },
        template: { kind: 'blank' },
        pdfPage: null,
        createdAt: { ms: 0, counter: 0 },
      }),
      page: () =>
        ({
          stroke: pageStrokeSpy,
          items: () => [],
          isDeleted: () => false,
        }) as never,
    } as unknown as PagesApi;
    // Deliberately put different coordinates in samples so only the cached rect matches x=310
    const s = makeStroke(10, 10, 20, 20);
    const hit = {
      strokesInRect: () => ['s-cached'],
      stroke: () => s,
      strokeBounds: strokeBoundsSpy,
    } as unknown as HitTestApi;

    const cands = collectSnapCandidates({
      pageId: 'p1',
      startBox: { x: 100, y: 100, w: 40, h: 40 },
      pages,
      hit,
    });
    expect(strokeBoundsSpy).toHaveBeenCalledWith('p1', 's-cached');
    expect(pageStrokeSpy).not.toHaveBeenCalled();
    expect(cands.x.some((l) => l.source === 'stroke' && l.at === 310)).toBe(true);
    expect(cands.x.some((l) => l.source === 'stroke' && l.at === 350)).toBe(true);
  });

  it('computes exact axis-aligned bounds for rotated frames (finding 7)', () => {
    const f = { x: 100, y: 100, w: 100, h: 40, rot: Math.PI / 6 };
    const b = rotatedFrameBounds(f);
    const expectedW = Math.cos(Math.PI / 6) * 100 + Math.sin(Math.PI / 6) * 40;
    const expectedH = Math.sin(Math.PI / 6) * 100 + Math.cos(Math.PI / 6) * 40;
    expect(b.w).toBeCloseTo(expectedW, 9);
    expect(b.h).toBeCloseTo(expectedH, 9);
    expect(b.x + b.w / 2).toBeCloseTo(150, 9);
    expect(b.y + b.h / 2).toBeCloseTo(120, 9);
  });
});
