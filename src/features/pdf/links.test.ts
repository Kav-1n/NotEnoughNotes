/**
 * B7 PDF links (item 6, `PDF-3`): link annotations in displayed page pt from the PDF area's top-left corner at every
 * rotation and scale, internal destinations (named, explicit, page-index and the four named actions) resolved to a
 * page of the same document, external links only when B5's `isSafeLinkHref` accepts them; the smallest rectangle wins
 * within 2 pt of slop; links load once per page, retry after `STATUS_RETRY_MS` or a status change, and are cached.
 */
import * as pdfjsNode from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getNodeFs, getNodePath } from '@/test/nodeFs';
import { LINK_CACHE_MAX, LINK_SLOP_PT, STATUS_RETRY_MS } from './constants';
import type { PdfDocs, PdfDocStatus } from './docs';
import {
  createPdfLinks,
  destPageIndex,
  extractPageLinks,
  linkAt,
  linkKeyOf,
  nearestPageFor,
  type PdfLink,
  type PdfLinkDoc,
} from './links';
import type { Box } from './matrix';
import { configurePdfjs, openPdf, setPdfjsForTests, type DocLease, type OpenedPdf } from './pdfjs';
import type { RasterTarget } from './raster';

/** pdf.js parses (and decrypts) for real in these waits: room for a loaded server and coverage. */
const PDFJS_WAIT = { timeout: 10_000 } as const;
const fs = getNodeFs() as unknown as { readFileSync(path: string): Uint8Array };
const path = getNodePath();

let links: OpenedPdf | null = null;

function linksDoc(): OpenedPdf['doc'] {
  if (links === null) throw new Error('links.pdf is not open');
  return links.doc;
}

beforeAll(async () => {
  setPdfjsForTests(pdfjsNode);
  configurePdfjs({ assetBase: `${path.resolve('node_modules/pdfjs-dist')}/` });
  const bytes = new Uint8Array(fs.readFileSync(path.resolve('e2e/fixtures/pdf/links.pdf')));
  links = await openPdf(bytes);
});

afterAll(async () => {
  await links?.task.destroy();
});

function expectBox(actual: Box, expected: Box): void {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
  expect(actual.w).toBeCloseTo(expected.w, 6);
  expect(actual.h).toBeCloseTo(expected.h, 6);
}

// links.pdf page 1 (612 × 792): `Rect [68 632 260 662]` → page 3 and `Rect [68 592 230 622]` → example.com/docs.
const INTERNAL: Box = { x: 68, y: 792 - 662, w: 192, h: 30 };
const EXTERNAL: Box = { x: 68, y: 792 - 622, w: 162, h: 30 };

describe('extractPageLinks on links.pdf', () => {
  it('reads the internal and the external link of page 1 in top-left page pt', async () => {
    const found = await extractPageLinks(linksDoc(), {
      pageIndex: 0,
      rotation: 0,
      widthPt: 612,
      heightPt: 792,
    });
    expect(found.map((link) => link.target)).toEqual([
      { kind: 'page', pageIndex: 2 },
      { kind: 'url', href: 'https://example.com/docs' },
    ]);
    expectBox(found[0]?.rect ?? INTERNAL, INTERNAL);
    expectBox(found[1]?.rect ?? EXTERNAL, EXTERNAL);
  });

  it('turns and scales the rectangles with the displayed page', async () => {
    const turned = await extractPageLinks(linksDoc(), {
      pageIndex: 0,
      rotation: 90,
      widthPt: 792,
      heightPt: 612,
    });
    // Rotated 90° clockwise: x' = 792 − y − h, y' = x.
    expectBox(turned[0]?.rect ?? INTERNAL, {
      x: 792 - INTERNAL.y - INTERNAL.h,
      y: INTERNAL.x,
      w: INTERNAL.h,
      h: INTERNAL.w,
    });

    const half = await extractPageLinks(linksDoc(), {
      pageIndex: 0,
      rotation: 0,
      widthPt: 306,
      heightPt: 396,
    });
    expectBox(half[1]?.rect ?? EXTERNAL, {
      x: EXTERNAL.x / 2,
      y: EXTERNAL.y / 2,
      w: EXTERNAL.w / 2,
      h: EXTERNAL.h / 2,
    });
  });

  it('finds no links on a page without annotations', async () => {
    const none = await extractPageLinks(linksDoc(), {
      pageIndex: 2,
      rotation: 0,
      widthPt: 842,
      heightPt: 595,
    });
    expect(none).toEqual([]);
  });
});

// ---- a scripted document for the odd cases ---------------------------------------------------------------------

const REF_PAGE_2 = { num: 12, gen: 0 };

function scriptedDoc(
  annotations: unknown,
  options: { readonly width?: number; readonly numPages?: number } = {},
): PdfLinkDoc & { readonly cleaned: () => number } {
  let cleaned = 0;
  const width = options.width ?? 200;
  const page = {
    getViewport: ({ scale }: { scale: number; rotation: number }) => ({
      width: width * scale,
      height: 100 * scale,
      // A 200 × 100 pt page at `scale`, upright.
      transform: [scale, 0, 0, -scale, 0, 100 * scale],
    }),
    getAnnotations: () => Promise.resolve(annotations),
    cleanup: () => {
      cleaned += 1;
    },
  };
  const doc = {
    numPages: options.numPages ?? 3,
    getPage: () => Promise.resolve(page),
    getDestination: (name: string) =>
      name === 'chapter-2'
        ? Promise.resolve([REF_PAGE_2, { name: 'XYZ' }, 0, 0, null])
        : name === 'broken'
          ? Promise.reject(new Error('no such destination'))
          : Promise.resolve(null),
    getPageIndex: (ref: { num: number; gen: number }) =>
      ref.num === REF_PAGE_2.num ? Promise.resolve(1) : Promise.reject(new Error('bad ref')),
  };
  return Object.assign(doc as unknown as PdfLinkDoc, { cleaned: () => cleaned });
}

const PLACEMENT = { pageIndex: 0, rotation: 0, widthPt: 200, heightPt: 100 } as const;

function link(rect: unknown, fields: Record<string, unknown>): Record<string, unknown> {
  return { subtype: 'Link', rect, ...fields };
}

describe('extractPageLinks on odd annotations', () => {
  it('keeps safe URLs, resolved destinations and named actions, and drops everything else', async () => {
    const doc = scriptedDoc([
      null,
      'text',
      { subtype: 'Text', rect: [0, 0, 10, 10] },
      { subtype: 'Link' },
      link([0, 0, 'x', 10], { url: 'https://a.example/' }),
      link([5, 5, 5, 20], { url: 'https://zero-width.example/' }),
      link([10, 80, 60, 90], { url: '  https://a.example/trim  ' }),
      link([10, 70, 60, 80], { url: 'javascript:alert(1)' }),
      link([10, 60, 60, 70], { url: 'mailto:kav1n@example.com' }),
      link([10, 50, 60, 60], { dest: 'chapter-2' }),
      link([10, 40, 60, 50], { dest: 'broken' }),
      link([10, 30, 60, 40], { dest: 'unknown' }),
      link([70, 80, 120, 90], { dest: [REF_PAGE_2, { name: 'Fit' }] }),
      link([70, 70, 120, 80], { dest: [{ num: 99, gen: 0 }, { name: 'Fit' }] }),
      link([70, 60, 120, 70], { dest: [2, { name: 'Fit' }] }),
      link([70, 50, 120, 60], { dest: [7, { name: 'Fit' }] }),
      link([70, 40, 120, 50], { dest: [1.5] }),
      link([70, 30, 120, 40], { dest: [] }),
      link([130, 80, 180, 90], { action: 'NextPage' }),
      link([130, 70, 180, 80], { action: 'PrevPage' }),
      link([130, 60, 180, 70], { action: 'FirstPage' }),
      link([130, 50, 180, 60], { action: 'LastPage' }),
      link([130, 40, 180, 50], { action: 'Print' }),
      link([130, 30, 180, 40], { dest: null }),
    ]);
    const found = await extractPageLinks(doc, PLACEMENT);
    expect(found.map((entry) => entry.target)).toEqual([
      { kind: 'url', href: 'https://a.example/trim' },
      { kind: 'url', href: 'mailto:kav1n@example.com' },
      { kind: 'page', pageIndex: 1 },
      { kind: 'page', pageIndex: 1 },
      { kind: 'page', pageIndex: 2 },
      { kind: 'page', pageIndex: 1 },
      { kind: 'page', pageIndex: 0 },
      { kind: 'page', pageIndex: 2 },
    ]);
    expectBox(found[0]?.rect ?? INTERNAL, { x: 10, y: 10, w: 50, h: 10 });
    expect(doc.cleaned()).toBe(1);
  });

  it('resolves the page-turning actions at the ends of the document', async () => {
    const doc = scriptedDoc([
      link([0, 0, 10, 10], { action: 'NextPage' }),
      link([0, 10, 10, 20], { action: 'PrevPage' }),
    ]);
    const last = await extractPageLinks(doc, { ...PLACEMENT, pageIndex: 2 });
    expect(last.map((entry) => entry.target)).toEqual([{ kind: 'page', pageIndex: 1 }]);
  });

  it('reads nothing from a page without a size or without an annotation list', async () => {
    expect(
      await extractPageLinks(scriptedDoc([link([0, 0, 10, 10], {})], { width: 0 }), PLACEMENT),
    ).toEqual([]);
    const unlisted = scriptedDoc({ not: 'a list' });
    expect(await extractPageLinks(unlisted, PLACEMENT)).toEqual([]);
    expect(unlisted.cleaned()).toBe(1);
  });

  it('resolves destinations to a page of the same document or null', async () => {
    const doc = scriptedDoc([]);
    expect(await destPageIndex(doc, 'chapter-2')).toBe(1);
    expect(await destPageIndex(doc, 'broken')).toBeNull();
    expect(await destPageIndex(doc, [REF_PAGE_2])).toBe(1);
    expect(await destPageIndex(doc, [{ num: 3, gen: 0 }])).toBeNull();
    expect(await destPageIndex(doc, [0])).toBe(0);
    expect(await destPageIndex(doc, [3])).toBeNull();
    expect(await destPageIndex(doc, [-1])).toBeNull();
    expect(await destPageIndex(doc, ['name'])).toBeNull();
    expect(await destPageIndex(doc, {})).toBeNull();
  });
});

describe('linkAt', () => {
  const big: PdfLink = {
    rect: { x: 0, y: 0, w: 100, h: 100 },
    target: { kind: 'page', pageIndex: 0 },
  };
  const small: PdfLink = {
    rect: { x: 40, y: 40, w: 10, h: 10 },
    target: { kind: 'url', href: 'https://a.example/' },
  };

  it('picks the smallest rectangle that holds the point', () => {
    expect(linkAt([big, small], { x: 45, y: 45 })).toBe(small);
    expect(linkAt([small, big], { x: 45, y: 45 })).toBe(small);
    expect(linkAt([big, small], { x: 10, y: 10 })).toBe(big);
  });

  it(`grows every rectangle by ${String(LINK_SLOP_PT)} pt of slop`, () => {
    expect(linkAt([small], { x: 50 + LINK_SLOP_PT, y: 45 })).toBe(small);
    expect(linkAt([small], { x: 50 + LINK_SLOP_PT + 0.01, y: 45 })).toBeNull();
    expect(linkAt([small], { x: 45, y: 40 - LINK_SLOP_PT })).toBe(small);
    expect(linkAt([small], { x: 45, y: 40 - LINK_SLOP_PT - 0.01 })).toBeNull();
    expect(linkAt([small], { x: 52, y: 45 }, 0)).toBeNull();
    expect(linkAt([], { x: 0, y: 0 })).toBeNull();
  });
});

describe('nearestPageFor', () => {
  const pages = [
    { id: 'p0', pdf: { blob: 'h', pageIndex: 2 } },
    { id: 'p1' },
    { id: 'p2', pdf: { blob: 'other', pageIndex: 2 } },
    { id: 'p3', pdf: { blob: 'h', pageIndex: 2 } },
    { id: 'p4', pdf: { blob: 'h', pageIndex: 0 } },
  ];

  it('finds the copy of a PDF page nearest the current page, the earlier one on a tie', () => {
    expect(nearestPageFor(pages, 'h', 2, 0)).toBe('p0');
    expect(nearestPageFor(pages, 'h', 2, 4)).toBe('p3');
    expect(nearestPageFor(pages, 'h', 2, 2)).toBe('p3');
    expect(nearestPageFor(pages, 'h', 2, 1)).toBe('p0');
    expect(nearestPageFor(pages, 'h', 2, -1)).toBe('p0');
    expect(nearestPageFor(pages, 'h', 1, 0)).toBeNull();
    expect(nearestPageFor(pages, 'missing', 0, 0)).toBeNull();
  });
});

// ---- the per-page cache ----------------------------------------------------------------------------------------

function target(pageIndex: number, overrides: Partial<RasterTarget> = {}): RasterTarget {
  return {
    pageId: `page-${String(pageIndex)}`,
    hash: 'h',
    pageIndex,
    rotation: 0,
    widthPt: 200,
    heightPt: 100,
    ...overrides,
  };
}

function fakeDocs() {
  const statuses = new Map<string, PdfDocStatus>();
  const listeners = new Set<(hash: string) => void>();
  const release = vi.fn<() => void>();
  let failNext = 0;
  let acquired = 0;
  const docs: PdfDocs = {
    acquire: () => {
      acquired += 1;
      if (failNext > 0) {
        failNext -= 1;
        return Promise.reject(new Error('missing'));
      }
      return Promise.resolve({ doc: {} as unknown as DocLease['doc'], release });
    },
    status: (hash) => statuses.get(hash) ?? { kind: 'idle' },
    canRetry: () => true,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    unlock: () => Promise.resolve(false),
    destroy: () => undefined,
  };
  return {
    docs,
    release,
    acquireCount: () => acquired,
    listenerCount: () => listeners.size,
    failAcquire(times: number) {
      failNext = times;
    },
    setStatus(hash: string, status: PdfDocStatus) {
      statuses.set(hash, status);
      for (const listener of [...listeners]) listener(hash);
    },
  };
}

describe('createPdfLinks', () => {
  it('loads a page’s links once, tells subscribers and serves them frozen', async () => {
    const fake = fakeDocs();
    const found: PdfLink[] = [
      { rect: { x: 1, y: 2, w: 3, h: 4 }, target: { kind: 'page', pageIndex: 1 } },
    ];
    const extract = vi.fn(() => Promise.resolve(found));
    const service = createPdfLinks({ docs: fake.docs, extract });
    const heard = vi.fn<() => void>();
    const stop = service.subscribe(heard);

    expect(service.peek(target(0))).toBeNull();
    service.load(target(0));
    service.load(target(0));
    await vi.waitFor(() => {
      expect(heard).toHaveBeenCalledTimes(1);
    }, PDFJS_WAIT);
    const peeked = service.peek(target(0));
    expect(peeked).toEqual(found);
    expect(Object.isFrozen(peeked)).toBe(true);
    service.load(target(0));
    expect(extract).toHaveBeenCalledTimes(1);
    expect(fake.release).toHaveBeenCalledTimes(1);
    // A different size or rotation is a different key.
    expect(service.peek(target(0, { widthPt: 400 }))).toBeNull();
    expect(linkKeyOf(target(3, { rotation: 90 }))).toBe('h:3:90@200.00x100.00');
    stop();
    service.destroy();
  });

  it(`keeps the ${String(LINK_CACHE_MAX)} most recently used pages`, async () => {
    const fake = fakeDocs();
    const service = createPdfLinks({ docs: fake.docs, extract: () => Promise.resolve([]) });
    let loaded = 0;
    service.subscribe(() => {
      loaded += 1;
    });
    for (let index = 0; index < LINK_CACHE_MAX; index++) service.load(target(index));
    await vi.waitFor(() => {
      expect(loaded).toBe(LINK_CACHE_MAX);
    }, PDFJS_WAIT);
    // Page 0 is used again, so page 1 is now the least recently used.
    expect(service.peek(target(0))).toEqual([]);
    service.load(target(LINK_CACHE_MAX));
    await vi.waitFor(() => {
      expect(loaded).toBe(LINK_CACHE_MAX + 1);
    }, PDFJS_WAIT);
    expect(service.peek(target(0))).toEqual([]);
    expect(service.peek(target(1))).toBeNull();
    expect(service.peek(target(LINK_CACHE_MAX))).toEqual([]);
    service.destroy();
  });

  it('retries a failed page after STATUS_RETRY_MS, or at once when its document becomes ready', async () => {
    let clock = 0;
    const fake = fakeDocs();
    const extract = vi.fn(() => Promise.resolve([]));
    const service = createPdfLinks({ docs: fake.docs, extract, now: () => clock });
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
    fake.failAcquire(2);
    service.load(target(0));
    await settle();
    expect(fake.acquireCount()).toBe(1);
    clock = STATUS_RETRY_MS - 1;
    service.load(target(0));
    expect(fake.acquireCount()).toBe(1);
    clock = STATUS_RETRY_MS;
    service.load(target(0));
    await settle();
    // The second acquire fails too, and starts a new wait.
    expect(fake.acquireCount()).toBe(2);
    service.load(target(0));
    expect(fake.acquireCount()).toBe(2);
    // Only `ready` or `idle` clears the failure; then the page loads without waiting.
    fake.setStatus('h', { kind: 'loading' });
    service.load(target(0));
    expect(fake.acquireCount()).toBe(2);
    fake.setStatus('h', { kind: 'ready' });
    service.load(target(0));
    await vi.waitFor(() => {
      expect(extract).toHaveBeenCalledTimes(1);
    }, PDFJS_WAIT);
    expect(fake.acquireCount()).toBe(3);
    expect(service.peek(target(0))).toEqual([]);
    service.destroy();
  });

  it('does not load pages of locked or unreadable documents', () => {
    const fake = fakeDocs();
    const extract = vi.fn(() => Promise.resolve([]));
    const service = createPdfLinks({ docs: fake.docs, extract });
    fake.setStatus('locked', { kind: 'locked' });
    fake.setStatus('bad', { kind: 'invalid', at: 0 });
    service.load(target(0, { hash: 'locked' }));
    service.load(target(0, { hash: 'bad' }));
    expect(extract).not.toHaveBeenCalled();
    service.destroy();
  });

  it('drops links that arrive after destroy and stops listening to documents', async () => {
    const fake = fakeDocs();
    let finish: (links: PdfLink[]) => void = () => undefined;
    const extract = vi.fn(
      () =>
        new Promise<PdfLink[]>((resolve) => {
          finish = resolve;
        }),
    );
    const service = createPdfLinks({ docs: fake.docs, extract });
    const heard = vi.fn<() => void>();
    service.subscribe(heard);
    service.load(target(0));
    await vi.waitFor(() => {
      expect(extract).toHaveBeenCalledTimes(1);
    }, PDFJS_WAIT);
    expect(fake.listenerCount()).toBe(1);
    service.destroy();
    expect(fake.listenerCount()).toBe(0);
    finish([]);
    await vi.waitFor(() => {
      expect(fake.release).toHaveBeenCalledTimes(1);
    }, PDFJS_WAIT);
    expect(heard).not.toHaveBeenCalled();
    expect(service.peek(target(0))).toBeNull();
    service.load(target(1));
    expect(extract).toHaveBeenCalledTimes(1);
  });
});
