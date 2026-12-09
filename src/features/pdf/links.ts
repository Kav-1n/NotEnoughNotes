/**
 * PDF links (B7 item 6, `PDF-3`). Link annotations of a page, in page pt of the displayed orientation from the PDF
 * area's top-left corner (where `background.ts` draws it): internal destinations resolved to a page index of the same
 * document, external links only when B5's `isSafeLinkHref` accepts them. Loaded for visible pages, cached per page.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Point } from '@/engine';
import { isSafeLinkHref } from '@/features/text';
import { LINK_CACHE_MAX, LINK_SLOP_PT, STATUS_RETRY_MS } from './constants';
import type { PdfDocs } from './docs';
import { applyMatrix, boundsOf, type Box } from './matrix';
import { docKeyOf, type RasterTarget } from './raster';

export type PdfLinkTarget =
  | { readonly kind: 'page'; readonly pageIndex: number }
  | { readonly kind: 'url'; readonly href: string };

export interface PdfLink {
  readonly rect: Box;
  readonly target: PdfLinkTarget;
}

/** What link extraction reads from a `PDFDocumentProxy` (a seam for tests). */
export type PdfLinkDoc = Pick<
  PDFDocumentProxy,
  'getPage' | 'getDestination' | 'getPageIndex' | 'numPages'
>;

type LinkPlacement = Pick<RasterTarget, 'pageIndex' | 'rotation' | 'widthPt' | 'heightPt'>;

function isRef(value: unknown): value is { num: number; gen: number } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { num?: unknown }).num === 'number' &&
    typeof (value as { gen?: unknown }).gen === 'number'
  );
}

/** A named or explicit destination → a 0-based page index of `doc`, or `null`. */
export async function destPageIndex(doc: PdfLinkDoc, dest: unknown): Promise<number | null> {
  let explicit: unknown = dest;
  if (typeof dest === 'string') {
    try {
      explicit = await doc.getDestination(dest);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(explicit) || explicit.length === 0) return null;
  const head: unknown = explicit[0];
  let index: number | null = null;
  if (isRef(head)) {
    try {
      index = await doc.getPageIndex(head);
    } catch {
      return null;
    }
  } else if (typeof head === 'number' && Number.isInteger(head)) {
    // pdf.js: an integer in an explicit destination is a 0-based page index.
    index = head;
  }
  return index !== null && index >= 0 && index < doc.numPages ? index : null;
}

function namedActionPage(action: unknown, pageIndex: number, numPages: number): number | null {
  switch (action) {
    case 'NextPage':
      return pageIndex + 1 < numPages ? pageIndex + 1 : null;
    case 'PrevPage':
      return pageIndex > 0 ? pageIndex - 1 : null;
    case 'FirstPage':
      return 0;
    case 'LastPage':
      return numPages - 1;
    default:
      return null;
  }
}

/** Reads one page's link annotations (`getAnnotations` data is untyped: every field is checked). */
export async function extractPageLinks(
  doc: PdfLinkDoc,
  placement: LinkPlacement,
): Promise<PdfLink[]> {
  const page = await doc.getPage(placement.pageIndex + 1);
  try {
    return await readPageLinks(doc, page, placement);
  } finally {
    page.cleanup();
  }
}

async function readPageLinks(
  doc: PdfLinkDoc,
  page: Awaited<ReturnType<PdfLinkDoc['getPage']>>,
  placement: LinkPlacement,
): Promise<PdfLink[]> {
  const unit = page.getViewport({ scale: 1, rotation: placement.rotation });
  if (!(unit.width > 0 && unit.height > 0)) return [];
  const viewport = page.getViewport({
    scale: placement.widthPt / unit.width,
    rotation: placement.rotation,
  });
  const annotations: unknown = await page.getAnnotations({ intent: 'display' });
  if (!Array.isArray(annotations)) return [];
  const links: PdfLink[] = [];
  for (const raw of annotations as unknown[]) {
    if (typeof raw !== 'object' || raw === null) continue;
    const annotation = raw as {
      readonly subtype?: unknown;
      readonly rect?: unknown;
      readonly url?: unknown;
      readonly dest?: unknown;
      readonly action?: unknown;
    };
    if (annotation.subtype !== 'Link' || !Array.isArray(annotation.rect)) continue;
    const [x1, y1, x2, y2] = annotation.rect as unknown[];
    if (
      typeof x1 !== 'number' ||
      typeof y1 !== 'number' ||
      typeof x2 !== 'number' ||
      typeof y2 !== 'number'
    ) {
      continue;
    }
    const rect = boundsOf(
      [
        applyMatrix(viewport.transform, x1, y1),
        applyMatrix(viewport.transform, x2, y2),
        applyMatrix(viewport.transform, x1, y2),
        applyMatrix(viewport.transform, x2, y1),
      ],
      { w: placement.widthPt, h: placement.heightPt },
    );
    if (rect === null || !(rect.w > 0 && rect.h > 0)) continue;
    let target: PdfLinkTarget | null = null;
    if (annotation.url !== undefined) {
      if (isSafeLinkHref(annotation.url)) target = { kind: 'url', href: annotation.url.trim() };
    } else if (annotation.dest !== undefined && annotation.dest !== null) {
      const index = await destPageIndex(doc, annotation.dest);
      if (index !== null) target = { kind: 'page', pageIndex: index };
    } else {
      const index = namedActionPage(annotation.action, placement.pageIndex, doc.numPages);
      if (index !== null) target = { kind: 'page', pageIndex: index };
    }
    if (target !== null) links.push({ rect, target });
  }
  return links;
}

/** The smallest link whose rectangle (grown by `slopPt`) contains `at`. */
export function linkAt(
  links: readonly PdfLink[],
  at: Point,
  slopPt: number = LINK_SLOP_PT,
): PdfLink | null {
  let best: PdfLink | null = null;
  let bestArea = Infinity;
  for (const link of links) {
    const { x, y, w, h } = link.rect;
    if (at.x < x - slopPt || at.x > x + w + slopPt || at.y < y - slopPt || at.y > y + h + slopPt)
      continue;
    const area = w * h;
    if (area < bestArea) {
      best = link;
      bestArea = area;
    }
  }
  return best;
}

/** The page with `hash` and `pageIndex` nearest to the current page (ties: the earlier page). */
export function nearestPageFor(
  pages: readonly {
    readonly id: string;
    readonly pdf?: { readonly blob: string; readonly pageIndex: number } | undefined;
  }[],
  hash: string,
  pageIndex: number,
  currentIndex: number,
): string | null {
  let best: string | null = null;
  let bestDistance = Infinity;
  pages.forEach((page, index) => {
    if (page.pdf?.blob !== hash || page.pdf.pageIndex !== pageIndex) return;
    const distance = Math.abs(index - Math.max(0, currentIndex));
    if (distance < bestDistance) {
      best = page.id;
      bestDistance = distance;
    }
  });
  return best;
}

export function linkKeyOf(target: RasterTarget): string {
  return `${docKeyOf(target)}@${target.widthPt.toFixed(2)}x${target.heightPt.toFixed(2)}`;
}

export interface PdfLinks {
  /** The page's links once loaded, else `null` (call `load`). */
  peek(target: RasterTarget): readonly PdfLink[] | null;
  /** Loads the page's links in the background (once; failures retry after `STATUS_RETRY_MS` or a status change). */
  load(target: RasterTarget): void;
  /** Fires when links of some page were loaded. */
  subscribe(listener: () => void): () => void;
  destroy(): void;
}

export interface PdfLinksDeps {
  readonly docs: PdfDocs;
  readonly extract?: (doc: PdfLinkDoc, placement: LinkPlacement) => Promise<PdfLink[]>;
  readonly now?: () => number;
}

export function createPdfLinks(deps: PdfLinksDeps): PdfLinks {
  const extract = deps.extract ?? extractPageLinks;
  const now = deps.now ?? (() => Date.now());
  const cache = new Map<string, readonly PdfLink[]>();
  const failedAt = new Map<string, { readonly hash: string; readonly at: number }>();
  const loading = new Set<string>();
  const listeners = new Set<() => void>();
  let destroyed = false;
  const isDestroyed = (): boolean => destroyed;

  const stopDocs = deps.docs.subscribe((hash) => {
    const status = deps.docs.status(hash).kind;
    if (status !== 'ready' && status !== 'idle') return;
    for (const [key, failure] of [...failedAt]) if (failure.hash === hash) failedAt.delete(key);
  });

  function remember(key: string, links: readonly PdfLink[]): void {
    cache.delete(key);
    cache.set(key, links);
    for (const oldest of cache.keys()) {
      if (cache.size <= LINK_CACHE_MAX) break;
      cache.delete(oldest);
    }
    for (const listener of [...listeners]) listener();
  }

  return {
    peek(target) {
      const key = linkKeyOf(target);
      const links = cache.get(key);
      if (links === undefined) return null;
      cache.delete(key);
      cache.set(key, links);
      return links;
    },
    load(target) {
      const key = linkKeyOf(target);
      if (destroyed || cache.has(key) || loading.has(key)) return;
      const failure = failedAt.get(key);
      if (failure !== undefined && now() - failure.at < STATUS_RETRY_MS) return;
      const status = deps.docs.status(target.hash).kind;
      if (status === 'locked' || status === 'invalid') return;
      loading.add(key);
      void (async () => {
        try {
          const lease = await deps.docs.acquire(target.hash);
          try {
            const links = await extract(lease.doc, target);
            if (!isDestroyed()) {
              failedAt.delete(key);
              remember(key, Object.freeze(links));
            }
          } finally {
            lease.release();
          }
        } catch {
          failedAt.set(key, { hash: target.hash, at: now() });
        } finally {
          loading.delete(key);
        }
      })();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      destroyed = true;
      stopDocs();
      listeners.clear();
      cache.clear();
      failedAt.clear();
    },
  };
}
