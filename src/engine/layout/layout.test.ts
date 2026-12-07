import { describe, expect, it } from 'vitest';
import type { PageRecord } from '../types';
import { computeLayout, isMountedTier, OPEN_PAGES, PREFETCH_PAGES, virtualTier } from './layout';

function page(id: string, w = 600, h = 800): PageRecord {
  return {
    id,
    order: id,
    size: { w, h },
    template: null,
    paper: 'white',
    bookmarked: false,
    createdAt: { ms: 1, counter: 0 },
  };
}

describe('computeLayout', () => {
  it('stacks pages with the gap and centres them on x = 0', () => {
    const l = computeLayout([page('a'), page('b', 400, 500), page('c')], 24);
    expect(l.pages.map((p) => p.rect)).toEqual([
      { x: -300, y: 24, w: 600, h: 800 },
      { x: -200, y: 848, w: 400, h: 500 },
      { x: -300, y: 1372, w: 600, h: 800 },
    ]);
    expect(l.maxPageWidth).toBe(600);
    expect(l.contentBottom).toBe(2172);
    expect(l.get('b')?.index).toBe(1);
    expect(l.get('zz')).toBeUndefined();
  });

  it('handles an empty notebook', () => {
    const l = computeLayout([]);
    expect(l.pages).toHaveLength(0);
    expect(l.contentBottom).toBe(0);
    expect(l.indexAtY(100)).toBe(-1);
    expect(l.pageAt({ x: 0, y: 100 })).toBeNull();
    expect(l.rangeForRows(0, 1000)).toBeNull();
  });

  it('finds the page index for a world row (gap below included, clamped)', () => {
    const l = computeLayout([page('a'), page('b'), page('c')], 24);
    expect(l.indexAtY(-50)).toBe(0);
    expect(l.indexAtY(24)).toBe(0);
    expect(l.indexAtY(840)).toBe(0);
    expect(l.indexAtY(848)).toBe(1);
    expect(l.indexAtY(99_999)).toBe(2);
  });

  it('maps world points to pages, excluding gaps and margins', () => {
    const l = computeLayout([page('a'), page('b')], 24);
    expect(l.pageAt({ x: 0, y: 30 })).toEqual({ page: l.pages[0], at: { x: 300, y: 6 } });
    expect(l.pageAt({ x: 0, y: 830 })).toBeNull();
    expect(l.pageAt({ x: 301, y: 30 })).toBeNull();
    expect(l.toPage('b', { x: 0, y: 900 })).toEqual({ x: 300, y: 52 });
    expect(l.toWorld('b', { x: 300, y: 52 })).toEqual({ x: 0, y: 900 });
    expect(l.toPage('nope', { x: 0, y: 0 })).toBeNull();
    expect(l.toWorld('nope', { x: 0, y: 0 })).toBeNull();
  });

  it('returns the pages intersecting a band of rows', () => {
    const l = computeLayout([page('a'), page('b'), page('c')], 24);
    expect(l.rangeForRows(0, 10)).toBeNull();
    expect(l.rangeForRows(0, 30)).toEqual([0, 0]);
    expect(l.rangeForRows(826, 846)).toBeNull();
    expect(l.rangeForRows(800, 900)).toEqual([0, 1]);
    expect(l.rangeForRows(830, 3000)).toEqual([1, 2]);
    expect(l.rangeForRows(5000, 6000)).toBeNull();
  });

  it('never reflows: positions depend only on the records', () => {
    const records = [page('a'), page('b')];
    expect(computeLayout(records).pages.map((p) => p.rect)).toEqual(
      computeLayout([...records]).pages.map((p) => p.rect),
    );
  });
});

describe('virtualTier', () => {
  it.each([
    [5, 'visible'],
    [6, 'visible'],
    [4, 'prefetch'],
    [3, 'prefetch'],
    [8, 'prefetch'],
    [2, 'open'],
    [12, 'open'],
    [13, 'released'],
    [0, 'open'],
  ] as const)('page %i around visible 5–6 is %s', (index, tier) => {
    expect(virtualTier(index, 5, 6)).toBe(tier);
  });

  it('uses ±2 prefetch and ±6 open boundaries', () => {
    expect(PREFETCH_PAGES).toBe(2);
    expect(OPEN_PAGES).toBe(6);
    expect(virtualTier(20 - PREFETCH_PAGES, 20, 20)).toBe('prefetch');
    expect(virtualTier(20 - PREFETCH_PAGES - 1, 20, 20)).toBe('open');
    expect(virtualTier(20 + OPEN_PAGES, 20, 20)).toBe('open');
    expect(virtualTier(20 + OPEN_PAGES + 1, 20, 20)).toBe('released');
    expect(isMountedTier('visible')).toBe(true);
    expect(isMountedTier('prefetch')).toBe(true);
    expect(isMountedTier('open')).toBe(false);
    expect(isMountedTier('released')).toBe(false);
  });
});
