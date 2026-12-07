/**
 * Column layout (ADR-0002 §5): pages stacked vertically in world pt, centred on x = 0, separated by the page gap,
 * with prefix sums so lookups are O(log n). Pages never reflow: sizes come from the page records only.
 */
import type { Point, Rect } from '@/lib/pure/geometry';
import { PAGE_GAP_PT } from '../camera/constants';
import type { PageRecord } from '../types';

export interface LaidOutPage {
  readonly id: string;
  readonly index: number;
  /** World pt. */
  readonly rect: Rect;
  readonly record: PageRecord;
}

export interface Layout {
  readonly pages: readonly LaidOutPage[];
  readonly maxPageWidth: number;
  /** Bottom of the last page in world pt (0 without pages). */
  readonly contentBottom: number;
  get(pageId: string): LaidOutPage | undefined;
  /** Index of the page whose vertical span (gap below included) contains world `y`, clamped to [0, n − 1]. */
  indexAtY(y: number): number;
  /** Page containing the world point (gaps excluded). */
  pageAt(world: Point): { readonly page: LaidOutPage; readonly at: Point } | null;
  /** Indices of pages intersecting the world rows `[top, bottom]`, or `null` when none do. */
  rangeForRows(top: number, bottom: number): readonly [number, number] | null;
  toPage(pageId: string, world: Point): Point | null;
  toWorld(pageId: string, at: Point): Point | null;
}

export function computeLayout(records: readonly PageRecord[], gapPt: number = PAGE_GAP_PT): Layout {
  const pages: LaidOutPage[] = [];
  const byId = new Map<string, LaidOutPage>();
  const tops: number[] = [];
  let y = gapPt;
  let maxW = 0;
  for (const record of records) {
    const w = record.size.w;
    const h = record.size.h;
    const page: LaidOutPage = Object.freeze({
      id: record.id,
      index: pages.length,
      rect: Object.freeze({ x: -w / 2, y, w, h }),
      record,
    });
    pages.push(page);
    byId.set(record.id, page);
    tops.push(y);
    y += h + gapPt;
    maxW = Math.max(maxW, w);
  }
  const last = pages[pages.length - 1];
  const contentBottom = last === undefined ? 0 : last.rect.y + last.rect.h;

  function indexAtY(wy: number): number {
    if (pages.length === 0) {
      return -1;
    }
    let lo = 0;
    let hi = tops.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((tops[mid] ?? 0) <= wy) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo;
  }

  return Object.freeze({
    pages: Object.freeze(pages),
    maxPageWidth: maxW,
    contentBottom,
    get: (id: string) => byId.get(id),
    indexAtY,
    pageAt(world: Point) {
      const i = indexAtY(world.y);
      const page = pages[i];
      if (page === undefined) {
        return null;
      }
      const r = page.rect;
      if (world.x < r.x || world.x > r.x + r.w || world.y < r.y || world.y > r.y + r.h) {
        return null;
      }
      return { page, at: { x: world.x - r.x, y: world.y - r.y } };
    },
    rangeForRows(top: number, bottom: number): readonly [number, number] | null {
      if (pages.length === 0) {
        return null;
      }
      let first = indexAtY(top);
      const firstPage = pages[first];
      if (firstPage !== undefined && firstPage.rect.y + firstPage.rect.h < top) {
        first += 1;
      }
      const lastIndex = indexAtY(bottom);
      if (first > lastIndex || first >= pages.length) {
        return null;
      }
      const lastPage = pages[lastIndex];
      if (lastPage === undefined || lastPage.rect.y > bottom) {
        return null;
      }
      return [first, lastIndex];
    },
    toPage(pageId: string, world: Point): Point | null {
      const page = byId.get(pageId);
      return page === undefined ? null : { x: world.x - page.rect.x, y: world.y - page.rect.y };
    },
    toWorld(pageId: string, at: Point): Point | null {
      const page = byId.get(pageId);
      return page === undefined ? null : { x: at.x + page.rect.x, y: at.y + page.rect.y };
    },
  });
}

/** Virtualisation tiers (ARCH §7.2). */
export type VirtualTier = 'visible' | 'prefetch' | 'open' | 'released';

/** ±1–2 pages around the visible range are mounted on the `prefetch` lane. */
export const PREFETCH_PAGES = 2;
/** ±3–6 pages keep their docs open but unmounted; beyond ±6 docs are released. */
export const OPEN_PAGES = 6;

/** The tier of page `index` given the visible range `[first, last]` (ARCH §7.2). */
export function virtualTier(index: number, first: number, last: number): VirtualTier {
  if (index >= first && index <= last) {
    return 'visible';
  }
  const distance = index < first ? first - index : index - last;
  if (distance <= PREFETCH_PAGES) {
    return 'prefetch';
  }
  if (distance <= OPEN_PAGES) {
    return 'open';
  }
  return 'released';
}

/** True when the tier keeps the page mounted in the DOM. */
export function isMountedTier(tier: VirtualTier): boolean {
  return tier === 'visible' || tier === 'prefetch';
}
