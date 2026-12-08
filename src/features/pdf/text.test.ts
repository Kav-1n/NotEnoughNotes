/**
 * B7 PDF text for search (R3, E4) on pdf.js's legacy build in Node. `PdfTextPage` v1 boxes are in displayed page pt
 * (top-left origin) at every rotation and never leave the page; each page is written to `derived` and only then
 * announced on the channel; extraction goes through the `indexing` lane, so nothing is read or written while a
 * contact holds that lane; pages already extracted, missing blobs, locked and trashed documents are handled.
 */
import fc from 'fast-check';
import * as pdfjsNode from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi, type Mock } from 'vitest';
import type { Scheduler, Task } from '@/lib/scheduler';
import { notebookDocId, notebookOf } from '@/model';
import type { LocalTx, StoreName, TxOptions } from '@/storage';
import { getNodeFs, getNodePath } from '@/test/nodeFs';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { PDF_ASSET_KIND, PDF_TEXT_KIND } from './constants';
import { PdfError } from './errors';
import { importDefaults } from './import';
import type { Box } from './matrix';
import { closeAllDocsForTests, configurePdfjs, openPdf, setPdfjsForTests } from './pdfjs';
import type { DocLease } from './pdfjs';
import { rememberPassword, resetPasswordsForTests } from './passwords';
import {
  buildPdfTextPage,
  createPdfTextJob,
  pdfTextKey,
  textItemBox,
  type PdfTextJobDeps,
  type PdfTextMessage,
  type PdfTextPage,
} from './text';

/** pdf.js parses (and decrypts) for real in these waits: room for a loaded server and coverage. */
const PDFJS_WAIT = { timeout: 10_000 } as const;
const LOCKED_PASSWORD = 'nen-pass-1234';
const fs = getNodeFs() as unknown as { readFileSync(path: string): Uint8Array };
const path = getNodePath();

function fixture(name: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(fs.readFileSync(path.resolve('e2e/fixtures/pdf', name)));
}

interface Viewport {
  readonly transform: number[];
  readonly scale: number;
  readonly width: number;
  readonly height: number;
}

interface TextContent {
  readonly items: readonly unknown[];
  readonly styles: Readonly<Record<string, unknown>>;
}

const ROTATIONS = [0, 90, 180, 270] as const;
const viewports = new Map<number, Viewport>();
let linksPage1: TextContent = { items: [], styles: {} };

/** pdf.js's viewport transform for a `[0, 0, w, h]` view box at scale 1 (checked against pdf.js below). */
function viewportTransform(rotation: number, w: number, h: number): number[] {
  switch (rotation) {
    case 90:
      return [0, 1, 1, 0, 0, 0];
    case 180:
      return [-1, 0, 0, 1, w, 0];
    case 270:
      return [0, -1, -1, 0, h, w];
    default:
      return [1, 0, 0, -1, 0, h];
  }
}

/** Where a box on the unrotated page (`w × h`) lands once the page shows rotated clockwise. */
function rotateBox(box: Box, rotation: number, w: number, h: number): Box {
  switch (rotation) {
    case 90:
      return { x: h - box.y - box.h, y: box.x, w: box.h, h: box.w };
    case 180:
      return { x: w - box.x - box.w, y: h - box.y - box.h, w: box.w, h: box.h };
    case 270:
      return { x: box.y, y: w - box.x - box.w, w: box.h, h: box.w };
    default:
      return box;
  }
}

function viewportAt(rotation: number): Viewport {
  const viewport = viewports.get(rotation);
  if (viewport === undefined) throw new Error(`no viewport at ${String(rotation)}`);
  return viewport;
}

function itemOf(page: PdfTextPage, str: string): PdfTextPage['items'][number] {
  const item = page.items.find((entry) => entry.str === str);
  if (item === undefined) throw new Error(`no item "${str}"`);
  return item;
}

beforeAll(async () => {
  setPdfjsForTests(pdfjsNode);
  configurePdfjs({ assetBase: `${path.resolve('node_modules/pdfjs-dist')}/` });
  const opened = await openPdf(fixture('links.pdf'));
  try {
    const page = await opened.doc.getPage(1);
    for (const rotation of ROTATIONS) {
      const viewport = page.getViewport({ scale: 1, rotation });
      viewports.set(rotation, {
        transform: [...viewport.transform],
        scale: viewport.scale,
        width: viewport.width,
        height: viewport.height,
      });
    }
    const content = await page.getTextContent();
    linksPage1 = { items: content.items, styles: content.styles };
  } finally {
    await opened.task.destroy();
  }
});

afterEach(() => {
  closeAllDocsForTests();
  resetPasswordsForTests();
  vi.restoreAllMocks();
});

describe('PdfTextPage boxes', () => {
  it('match pdf.js’s viewport transforms for the four rotations', () => {
    for (const rotation of ROTATIONS) {
      const viewport = viewportAt(rotation);
      const expected = viewportTransform(rotation, 612, 792);
      viewport.transform.forEach((value, i) => {
        expect(value).toBeCloseTo(expected[i] ?? Number.NaN, 9);
      });
    }
  });

  it('place each run in top-left page pt, the way the text layer places its span', () => {
    const page = buildPdfTextPage(0, viewportAt(0), linksPage1);
    expect(page).toMatchObject({ v: 1, pageIndex: 0, size: { w: 612, h: 792 } });
    expect(page.items.map((item) => item.str)).toEqual(
      expect.arrayContaining(['Chapter one', 'Go to chapter three', 'example.com/docs']),
    );
    // 'Chapter one' is drawn at x 72 on the baseline y 700 (bottom-left), 28 pt Helvetica Bold.
    const { box, dir } = itemOf(page, 'Chapter one');
    expect(dir).toBe('ltr');
    expect(box.x).toBeCloseTo(72, 1);
    expect(box.h).toBeCloseTo(28, 1);
    expect(box.y).toBeGreaterThan(792 - 700 - 28);
    expect(box.y).toBeLessThan(792 - 700);
    expect(box.w).toBeGreaterThan(120);
    expect(box.w).toBeLessThan(200);
  });

  it('follow the displayed orientation at 90, 180 and 270 degrees', () => {
    const upright = buildPdfTextPage(0, viewportAt(0), linksPage1);
    for (const rotation of [90, 180, 270] as const) {
      const turned = buildPdfTextPage(0, viewportAt(rotation), linksPage1);
      expect(turned.size).toEqual(rotation === 180 ? { w: 612, h: 792 } : { w: 792, h: 612 });
      upright.items.forEach((item, i) => {
        const expected = rotateBox(item.box, rotation, 612, 792);
        const actual = turned.items[i]?.box;
        expect(actual?.x).toBeCloseTo(expected.x, 6);
        expect(actual?.y).toBeCloseTo(expected.y, 6);
        expect(actual?.w).toBeCloseTo(expected.w, 6);
        expect(actual?.h).toBeCloseTo(expected.h, 6);
      });
    }
  });

  it('skip marked content, default odd fields and turn vertical runs', () => {
    const viewport = {
      transform: viewportTransform(0, 200, 300),
      scale: 1,
      width: 200,
      height: 300,
    };
    const page = buildPdfTextPage(3, viewport, {
      items: [
        null,
        'loose',
        { type: 'beginMarkedContent' },
        { str: 'eol', transform: [10, 0, 0, 10, 20, 250], width: 30, hasEOL: true, dir: 'rtl' },
        { str: 'no transform', width: 10, fontName: 7, dir: 'sideways' },
        { str: 'tall', transform: [10, 0, 0, 10, 50, 250], height: 40, fontName: 'v', dir: 'ttb' },
        { str: 'odd ascent', transform: [10, 0, 0, 10, 20, 100], width: 20, fontName: 'big' },
      ],
      styles: { v: { vertical: true, ascent: 0.5 }, big: { ascent: 4 } },
    });
    expect(page.pageIndex).toBe(3);
    expect(page.items.map((item) => [item.str, item.dir, item.eol])).toEqual([
      ['eol', 'rtl', true],
      ['no transform', 'ltr', false],
      ['tall', 'ttb', false],
      ['odd ascent', 'ltr', false],
    ]);
    // A run with an ascent beyond 1.5 em uses the text layer's 0.8 default: top = baseline − 0.8 × 10.
    const odd = itemOf(page, 'odd ascent').box;
    expect(odd.y).toBeCloseTo(300 - 100 - 8, 6);
    expect(odd.h).toBeCloseTo(10, 6);
    // A vertical font runs down the page for `height`.
    const tall = itemOf(page, 'tall').box;
    expect(tall.h).toBeGreaterThan(tall.w);
    expect(tall.h).toBeCloseTo(40, 6);
  });

  it('stay inside the page for any item and rotation (fast-check)', () => {
    const coordinate = fc.double({ min: -5000, max: 5000, noNaN: true });
    fc.assert(
      fc.property(
        fc.constantFrom(...ROTATIONS),
        fc.double({ min: 1, max: 3000, noNaN: true }),
        fc.double({ min: 1, max: 3000, noNaN: true }),
        fc.tuple(coordinate, coordinate, coordinate, coordinate, coordinate, coordinate),
        fc.oneof(fc.double(), fc.constant(undefined)),
        fc.oneof(fc.double(), fc.constant(undefined)),
        fc.boolean(),
        (rotation, w, h, transform, width, ascent, vertical) => {
          const size = rotation % 180 === 0 ? { w, h } : { w: h, h: w };
          const box = textItemBox(
            viewportTransform(rotation, w, h),
            1,
            { str: 'x', transform, width, height: width },
            { ascent, vertical },
            size,
          );
          for (const value of [box.x, box.y, box.w, box.h])
            expect(Number.isFinite(value)).toBe(true);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.w).toBeGreaterThanOrEqual(0);
          expect(box.h).toBeGreaterThanOrEqual(0);
          expect(box.x + box.w).toBeLessThanOrEqual(size.w + 1e-9);
          expect(box.y + box.h).toBeLessThanOrEqual(size.h + 1e-9);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('keys derived entries by kind, blob and page', () => {
    expect(pdfTextKey('abc', 7)).toEqual([PDF_TEXT_KIND, 'abc', '7']);
  });
});

// ---- the job ---------------------------------------------------------------------------------------------------

let handle: TestServicesHandle | null = null;

afterAll(async () => {
  await handle?.dispose();
});

async function services(): Promise<TestServicesHandle> {
  await handle?.dispose();
  handle = await createTestServices();
  return handle;
}

/** A library notebook whose doc registers `bytes` as its PDF asset; returns the blob hash. */
async function addPdfNotebook(
  h: TestServicesHandle,
  bytes: Uint8Array<ArrayBuffer>,
  title: string,
): Promise<{ readonly id: string; readonly hash: string }> {
  const { services: s } = h;
  const hash = await s.blobStore.put(
    new Blob([bytes], { type: 'application/pdf' }),
    'application/pdf',
  );
  const id = s.ids.newId();
  const docId = notebookDocId(id);
  const doc = await s.docStore.open(docId);
  try {
    const nb = notebookOf(doc, s.model);
    doc.transact(() => {
      nb.ensureMeta(
        { notebookId: id, defaults: importDefaults(s.prefs.accessor, { w: 612, h: 792 }) },
        'local',
      );
      nb.registerAsset(
        { sha256: hash, kind: PDF_ASSET_KIND, mime: 'application/pdf', bytes: bytes.byteLength },
        'local',
      );
    }, 'local');
  } finally {
    s.docStore.release(docId);
  }
  s.library.accessor.create({ id, title, folder: null, pageCount: 1 }, 'local');
  return { id, hash };
}

function inlineScheduler(lanes: string[] = []): Pick<Scheduler, 'enqueue'> {
  return {
    async enqueue(task: Task, signal?: AbortSignal) {
      lanes.push(task.lane);
      await Promise.resolve();
      if (signal?.aborted === true) throw new DOMException('Aborted', 'AbortError');
      task.run({ timeRemaining: () => 8 });
    },
  };
}

/**
 * Holds every task while a contact lasts, as the real scheduler holds its `indexing` lane (E4); like the real one, an
 * abort rejects a held task.
 */
function contactScheduler() {
  let inContact = true;
  const held: (() => void)[] = [];
  const lanes: string[] = [];
  const scheduler: Pick<Scheduler, 'enqueue'> = {
    enqueue(task, signal) {
      lanes.push(task.lane);
      return new Promise<void>((resolve, reject) => {
        const run = (): void => {
          if (signal?.aborted === true) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          task.run({ timeRemaining: () => 8 });
          resolve();
        };
        signal?.addEventListener(
          'abort',
          () => {
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
        if (inContact) held.push(run);
        else queueMicrotask(run);
      });
    },
  };
  return {
    scheduler,
    lanes,
    heldCount: () => held.length,
    endContact() {
      inContact = false;
      for (const run of held.splice(0)) run();
    },
  };
}

/** Logs `commit` when a `derived` write has committed and `post` when its hint goes out. */
function orderedDeps(
  h: TestServicesHandle,
  overrides: Partial<PdfTextJobDeps> = {},
): {
  readonly deps: PdfTextJobDeps;
  readonly log: string[];
  readonly messages: PdfTextMessage[];
  readonly close: Mock<() => void>;
} {
  const { services: s } = h;
  const log: string[] = [];
  const messages: PdfTextMessage[] = [];
  const close = vi.fn<() => void>();
  const deps: PdfTextJobDeps = {
    store: {
      async tx<T, Mode extends 'readonly' | 'readwrite' = 'readonly' | 'readwrite'>(
        stores: readonly StoreName[],
        mode: Mode,
        fn: (t: LocalTx<Mode>) => Promise<T>,
        opts?: TxOptions,
      ): Promise<T> {
        const result = await s.store.tx(stores, mode, fn, opts);
        if (mode === 'readwrite') log.push('commit');
        return result;
      },
    },
    docStore: docStoreOf(h),
    blobStore: s.blobStore,
    model: s.model,
    library: () => s.library.accessor,
    scheduler: inlineScheduler(),
    channel: () => ({
      postMessage(message: PdfTextMessage) {
        log.push('post');
        messages.push(message);
      },
      close,
    }),
    ...overrides,
  };
  return { deps, log, messages, close };
}

function docStoreOf(
  h: TestServicesHandle,
  recovered?: () => Promise<boolean>,
): PdfTextJobDeps['docStore'] {
  const { docStore } = h.services;
  return {
    open: (docId) => docStore.open(docId),
    release: (docId) => {
      docStore.release(docId);
    },
    recovered: recovered ?? (() => docStore.recovered()),
  };
}

async function readText(
  h: TestServicesHandle,
  hash: string,
  pageIndex: number,
): Promise<PdfTextPage | undefined> {
  const value: unknown = await h.services.store.tx(['derived'], 'readonly', (t) =>
    t.objectStore('derived').get(pdfTextKey(hash, pageIndex)),
  );
  return value as PdfTextPage | undefined;
}

describe('PDF text job', () => {
  it('writes each page to derived, then posts its hint', async () => {
    const h = await services();
    const { hash } = await addPdfNotebook(h, fixture('links.pdf'), 'Links');
    const { deps, log, messages, close } = orderedDeps(h);
    const job = createPdfTextJob(deps);
    job.prioritise(hash);
    await job.idle();

    expect(log).toEqual(['commit', 'post', 'commit', 'post', 'commit', 'post']);
    expect(messages).toEqual(
      [0, 1, 2].map((pageIndex) => ({ type: 'pdfText', blobHash: hash, pageIndex })),
    );
    const first = await readText(h, hash, 0);
    expect(first).toMatchObject({ v: 1, pageIndex: 0, size: { w: 612, h: 792 } });
    expect(first?.items.map((item) => item.str)).toContain('Go to chapter three');
    // Page 2 is 612 × 792 with /Rotate 90: its size and its (now vertical) run are stored as displayed.
    const second = await readText(h, hash, 1);
    expect(second?.size).toEqual({ w: 792, h: 612 });
    if (second === undefined) throw new Error('page 2 not extracted');
    const rotated = itemOf(second, 'Page two is rotated').box;
    expect(rotated.h).toBeGreaterThan(rotated.w);
    const third = await readText(h, hash, 2);
    expect(third?.size).toEqual({ w: 842, h: 595 });

    // A finished document is not read again.
    job.prioritise(hash);
    await job.idle();
    expect(messages).toHaveLength(3);
    job.destroy();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('reads and writes nothing while a contact holds the indexing lane (E4)', async () => {
    const h = await services();
    const { hash } = await addPdfNotebook(h, fixture('links.pdf'), 'Links');
    const contact = contactScheduler();
    const { deps, log } = orderedDeps(h, { scheduler: contact.scheduler });
    const job = createPdfTextJob(deps);
    job.prioritise(hash);
    await vi.waitFor(() => {
      expect(contact.heldCount()).toBe(1);
    }, PDFJS_WAIT);
    expect(log).toEqual([]);
    expect(await readText(h, hash, 0)).toBeUndefined();

    contact.endContact();
    await job.idle();
    expect(log.filter((entry) => entry === 'post')).toHaveLength(3);
    expect(new Set(contact.lanes)).toEqual(new Set(['indexing']));
    job.destroy();
  });

  it('skips pages already extracted', async () => {
    const h = await services();
    const { hash } = await addPdfNotebook(h, fixture('links.pdf'), 'Links');
    const existing: PdfTextPage = { v: 1, pageIndex: 1, size: { w: 1, h: 1 }, items: [] };
    await h.services.store.tx(['derived'], 'readwrite', async (t) => {
      await t.objectStore('derived').put(existing, pdfTextKey(hash, 1));
    });
    const { deps, messages } = orderedDeps(h);
    const job = createPdfTextJob(deps);
    job.prioritise(hash);
    await job.idle();
    expect(messages.map((message) => message.pageIndex)).toEqual([0, 2]);
    expect(await readText(h, hash, 1)).toEqual(existing);
    job.destroy();
  });

  it('waits for the password of a locked document, then extracts it first', async () => {
    const h = await services();
    const { hash } = await addPdfNotebook(h, fixture('locked.pdf'), 'Locked');
    const { deps, messages } = orderedDeps(h);
    const job = createPdfTextJob(deps);
    job.prioritise(hash);
    await job.idle();
    expect(messages).toEqual([]);

    rememberPassword(hash, LOCKED_PASSWORD);
    await vi.waitFor(() => {
      expect(messages).toHaveLength(1);
    }, PDFJS_WAIT);
    await job.idle();
    const page = await readText(h, hash, 0);
    expect(page?.items.map((item) => item.str)).toContain('Locked page');
    job.destroy();
  });

  it('leaves blobs that are not stored locally for the next scan', async () => {
    const h = await services();
    const { deps, messages } = orderedDeps(h);
    const job = createPdfTextJob(deps);
    job.prioritise('f'.repeat(64));
    await job.idle();
    expect(messages).toEqual([]);
    job.destroy();
  });

  it('scans the library once storage recovered, skipping trashed notebooks', async () => {
    const h = await services();
    const links = await addPdfNotebook(h, fixture('links.pdf'), 'Links');
    const trashed = await addPdfNotebook(h, fixture('fonts.pdf'), 'Fonts');
    h.services.library.accessor.notebooks.trash(trashed.id, 'local');
    const { deps, messages } = orderedDeps(h);
    const job = createPdfTextJob(deps);
    job.start();
    job.start();
    await vi.waitFor(() => {
      expect(messages).toHaveLength(3);
    }, PDFJS_WAIT);
    await job.idle();
    expect(new Set(messages.map((message) => message.blobHash))).toEqual(new Set([links.hash]));
    expect(await readText(h, trashed.hash, 0)).toBeUndefined();
    job.destroy();
  });

  it('does not scan when storage did not recover or there is no library', async () => {
    const h = await services();
    await addPdfNotebook(h, fixture('links.pdf'), 'Links');
    const notRecovered = orderedDeps(h, {
      docStore: docStoreOf(h, () => Promise.resolve(false)),
    });
    const first = createPdfTextJob(notRecovered.deps);
    first.start();
    const noLibrary = orderedDeps(h, { library: () => null });
    const second = createPdfTextJob(noLibrary.deps);
    second.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await first.idle();
    await second.idle();
    expect(notRecovered.messages).toEqual([]);
    expect(noLibrary.messages).toEqual([]);
    first.destroy();
    second.destroy();
  });

  it('keeps going past an unreadable page, cleans every page and survives a closed channel', async () => {
    const h = await services();
    const { hash } = await addPdfNotebook(h, fixture('links.pdf'), 'Links');
    const cleanups: number[] = [];
    const page = (pageNumber: number) => ({
      rotate: 90,
      getViewport: ({ rotation }: { scale: number; rotation: number }) => ({
        transform: viewportTransform(rotation, 612, 792),
        scale: 1,
        width: rotation % 180 === 0 ? 612 : 792,
        height: rotation % 180 === 0 ? 792 : 612,
      }),
      getTextContent: () =>
        Promise.resolve({
          items: [
            { str: `page ${String(pageNumber)}`, transform: [10, 0, 0, 10, 72, 700], width: 40 },
          ],
          styles: {},
        }),
      cleanup: () => {
        cleanups.push(pageNumber);
      },
    });
    const release = vi.fn();
    const open = vi.fn((): Promise<DocLease> =>
      Promise.resolve({
        doc: {
          numPages: 3,
          getPage: (pageNumber: number) =>
            pageNumber === 2
              ? Promise.reject(new Error('bad page'))
              : Promise.resolve(page(pageNumber)),
        } as unknown as DocLease['doc'],
        release,
      }),
    );
    const { deps } = orderedDeps(h, {
      open,
      channel: () => ({
        postMessage: () => {
          throw new Error('closed');
        },
        close: () => undefined,
      }),
    });
    const job = createPdfTextJob(deps);
    job.prioritise(hash);
    await job.idle();
    expect(cleanups).toEqual([1, 3]);
    expect(release).toHaveBeenCalledTimes(1);
    const third = await readText(h, hash, 2);
    expect(third?.size).toEqual({ w: 792, h: 612 });
    expect(third?.items.map((item) => item.str)).toEqual(['page 3']);
    job.destroy();
  });

  it('forgets a document it cannot open and stops at destroy', async () => {
    const h = await services();
    const { hash } = await addPdfNotebook(h, fixture('links.pdf'), 'Links');
    const open = vi.fn((): Promise<DocLease> => Promise.reject(new PdfError('invalid')));
    const { deps, messages } = orderedDeps(h, { open, channel: () => null });
    const job = createPdfTextJob(deps);
    job.prioritise(hash);
    await job.idle();
    expect(open).toHaveBeenCalledTimes(1);
    expect(messages).toEqual([]);

    // A job destroyed while its extraction waits on the indexing lane settles idle and takes no more work.
    const contact = contactScheduler();
    const held = orderedDeps(h, { scheduler: contact.scheduler });
    const waiting = createPdfTextJob(held.deps);
    waiting.prioritise(hash);
    await vi.waitFor(() => {
      expect(contact.heldCount()).toBe(1);
    }, PDFJS_WAIT);
    const idle = waiting.idle();
    waiting.destroy();
    await idle;
    waiting.prioritise(hash);
    await waiting.idle();
    contact.endContact();
    expect(held.log).toEqual([]);
    expect(held.close).not.toHaveBeenCalled();
    job.destroy();
  });
});
