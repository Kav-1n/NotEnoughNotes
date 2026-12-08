/**
 * PDF text for search (B7 item 5, R3; ADR-0005 §2, ADR-0003 §5). For each `'pdf'` asset of the library's notebooks —
 * new imports first, then a scan once `docStore.recovered()` settles — B7 extracts every page's text at idle on the
 * `indexing` lane (never during contact, `E4`) and writes `PdfTextPage` v1 at `derived`
 * `['pdfText', blobHash, String(pageIndex)]`, then posts `{ type: 'pdfText', blobHash, pageIndex }` on
 * `BroadcastChannel('nen-derived')`. Pages that already have an entry are skipped, documents whose password is not
 * known this session wait for an unlock, blobs not stored locally wait for the next scan. Entries are never deleted.
 */
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { Scheduler } from '@/lib/scheduler';
import { notebookDocId, notebookOf, type LibraryAccessor, type ModelContext } from '@/model';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import { DERIVED_CHANNEL, PDF_ASSET_KIND, PDF_TEXT_KIND } from './constants';
import { isPdfError } from './errors';
import { onPasswordRemembered, sessionPassword } from './passwords';
import { boundsOf, multiply, type Box } from './matrix';
import { acquireDoc, openPdf, type DocLease } from './pdfjs';

export type PdfTextDir = 'ltr' | 'rtl' | 'ttb';

export interface PdfTextItem {
  readonly str: string;
  readonly box: Box;
  readonly dir: PdfTextDir;
  readonly eol: boolean;
}

/** The `derived` value B10 reads (R3): page pt, top-left origin, displayed orientation. */
export interface PdfTextPage {
  readonly v: 1;
  readonly pageIndex: number;
  readonly size: { readonly w: number; readonly h: number };
  readonly items: readonly PdfTextItem[];
}

export interface PdfTextMessage {
  readonly type: 'pdfText';
  readonly blobHash: string;
  readonly pageIndex: number;
}

export function pdfTextKey(blobHash: string, pageIndex: number): [string, string, string] {
  return [PDF_TEXT_KIND, blobHash, String(pageIndex)];
}

/** The fallback ascent pdf.js's text layer uses when a font gives none. */
const DEFAULT_ASCENT = 0.8;

interface RawTextItem {
  readonly str?: unknown;
  readonly dir?: unknown;
  readonly transform?: unknown;
  readonly width?: unknown;
  readonly height?: unknown;
  readonly fontName?: unknown;
  readonly hasEOL?: unknown;
}

interface RawStyle {
  readonly ascent?: unknown;
  readonly vertical?: unknown;
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function textDir(value: unknown): PdfTextDir {
  return value === 'rtl' || value === 'ttb' ? value : 'ltr';
}

/**
 * One text item's box in viewport space, the way pdf.js's text layer places its span: the run starts `ascent` above
 * the baseline origin of `Util.transform(viewport.transform, item.transform)`, is `width` (vertical fonts: `height`)
 * long along the baseline and one font height tall; the box is the axis-aligned bounds of that rotated run.
 */
export function textItemBox(
  viewportTransform: readonly number[],
  viewportScale: number,
  item: RawTextItem,
  style: RawStyle | undefined,
  size: { readonly w: number; readonly h: number },
): Box {
  const transform = Array.isArray(item.transform)
    ? (item.transform as unknown[]).map((v) => finite(v))
    : [];
  const tx = multiply(viewportTransform, transform.length === 6 ? transform : [1, 0, 0, 1, 0, 0]);
  const vertical = style?.vertical === true;
  let angle = Math.atan2(tx[1], tx[0]);
  if (vertical) angle += Math.PI / 2;
  const fontHeight = Math.hypot(tx[2], tx[3]);
  const rawAscent = finite(style?.ascent, DEFAULT_ASCENT);
  const ascent = rawAscent > 0 && rawAscent <= 1.5 ? rawAscent : DEFAULT_ASCENT;
  const length = Math.abs(finite(vertical ? item.height : item.width)) * viewportScale;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Top-left corner of the run, then along the baseline (cos, sin) and down the glyphs (-sin, cos).
  const left = tx[4] + fontHeight * ascent * sin;
  const top = tx[5] - fontHeight * ascent * cos;
  const corners: [number, number][] = [
    [left, top],
    [left + length * cos, top + length * sin],
    [left - fontHeight * sin, top + fontHeight * cos],
    [left + length * cos - fontHeight * sin, top + length * sin + fontHeight * cos],
  ];
  return boundsOf(corners, size) ?? { x: 0, y: 0, w: 0, h: 0 };
}

/** Builds the seam value of one page from `getTextContent()` (marked-content items are skipped). */
export function buildPdfTextPage(
  pageIndex: number,
  viewport: {
    readonly transform: readonly number[];
    readonly scale: number;
    readonly width: number;
    readonly height: number;
  },
  content: {
    readonly items: readonly unknown[];
    readonly styles: Readonly<Record<string, unknown>>;
  },
): PdfTextPage {
  const size = { w: viewport.width, h: viewport.height };
  const items: PdfTextItem[] = [];
  for (const raw of content.items) {
    if (typeof raw !== 'object' || raw === null) continue;
    const item = raw as RawTextItem;
    if (typeof item.str !== 'string') continue;
    const style =
      typeof item.fontName === 'string'
        ? (content.styles[item.fontName] as RawStyle | undefined)
        : undefined;
    items.push({
      str: item.str,
      box: textItemBox(viewport.transform, viewport.scale, item, style, size),
      dir: textDir(item.dir),
      eol: item.hasEOL === true,
    });
  }
  return { v: 1, pageIndex, size, items };
}

export interface PdfTextJobDeps {
  readonly store: Pick<LocalStore, 'tx'>;
  readonly docStore: Pick<DocStore, 'open' | 'release' | 'recovered'>;
  readonly blobStore: Pick<BlobStore, 'get'>;
  readonly model: ModelContext;
  readonly library: () => LibraryAccessor | null;
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  /** The channel the hints go out on; `null` where `BroadcastChannel` is missing. */
  readonly channel?: () => { postMessage(message: PdfTextMessage): void; close(): void } | null;
  /** Opens a document by hash (tests); defaults to the shared pdf.js cache, never asking for a password. */
  readonly open?: (
    hash: string,
    bytes: () => Promise<Uint8Array<ArrayBuffer>>,
  ) => Promise<DocLease>;
}

export interface PdfTextJob {
  /** A new import: its pages are extracted before the rest. */
  prioritise(blobHash: string): void;
  /** Starts the library scan (once `docStore.recovered()` settles). Idempotent. */
  start(): void;
  /** Settles when the queue is empty (tests). */
  idle(): Promise<void>;
  destroy(): void;
}

function defaultChannel(): { postMessage(message: PdfTextMessage): void; close(): void } | null {
  return typeof BroadcastChannel === 'function' ? new BroadcastChannel(DERIVED_CHANNEL) : null;
}

function defaultOpen(
  hash: string,
  bytes: () => Promise<Uint8Array<ArrayBuffer>>,
): Promise<DocLease> {
  return acquireDoc(hash, async () => openPdf(await bytes(), { password: sessionPassword(hash) }));
}

export function createPdfTextJob(deps: PdfTextJobDeps): PdfTextJob {
  const open = deps.open ?? defaultOpen;
  const controller = new AbortController();
  // A function, not the property: the abort can land during any await below.
  const aborted = (): boolean => controller.signal.aborted;
  const queue: string[] = [];
  const done = new Set<string>();
  const waitingPassword = new Set<string>();
  const idleWaiters: (() => void)[] = [];
  let channel: ReturnType<NonNullable<PdfTextJobDeps['channel']>> | undefined;
  let running = false;
  let started = false;

  const gate = (label: string): Promise<void> =>
    deps.scheduler.enqueue({ lane: 'indexing', label, run: () => false }, controller.signal);

  function post(message: PdfTextMessage): void {
    try {
      channel ??= (deps.channel ?? defaultChannel)();
      channel?.postMessage(message);
    } catch {
      // A closed channel only loses a hint; B10 rescans `derived`.
    }
  }

  async function existingPages(hash: string): Promise<Set<number>> {
    const keys = await deps.store.tx(['derived'], 'readonly', async (t) =>
      t
        .objectStore('derived')
        .getAllKeys(IDBKeyRange.bound([PDF_TEXT_KIND, hash, ''], [PDF_TEXT_KIND, hash, '\uffff'])),
    );
    const pages = new Set<number>();
    for (const key of keys) {
      const index = Number(key[2]);
      if (Number.isInteger(index)) pages.add(index);
    }
    return pages;
  }

  async function extractPage(
    doc: PDFDocumentProxy,
    hash: string,
    pageIndex: number,
  ): Promise<void> {
    await gate('pdf.text');
    const page: PDFPageProxy = await doc.getPage(pageIndex + 1);
    try {
      const rotation = ((page.rotate % 360) + 360) % 360;
      const viewport = page.getViewport({ scale: 1, rotation });
      const content = await page.getTextContent();
      if (aborted()) return;
      await gate('pdf.text.write');
      const value = buildPdfTextPage(pageIndex, viewport, content);
      await deps.store.tx(
        ['derived'],
        'readwrite',
        async (t) => {
          await t.objectStore('derived').put(value, pdfTextKey(hash, pageIndex));
        },
        { durability: 'relaxed' },
      );
      post({ type: 'pdfText', blobHash: hash, pageIndex });
    } finally {
      page.cleanup();
    }
  }

  async function extract(hash: string): Promise<void> {
    const blob = await deps.blobStore.get(hash).catch(() => null);
    if (blob === null) return; // Not stored locally: the next scan tries again.
    let lease: DocLease;
    try {
      lease = await open(hash, async () => new Uint8Array(await blob.arrayBuffer()));
    } catch (error) {
      if (isPdfError(error, 'locked') || isPdfError(error, 'password-cancelled')) {
        waitingPassword.add(hash);
      }
      return;
    }
    try {
      const existing = await existingPages(hash);
      for (let index = 0; index < lease.doc.numPages; index++) {
        if (aborted()) return;
        if (existing.has(index)) continue;
        try {
          await extractPage(lease.doc, hash, index);
        } catch {
          // One unreadable page does not stop the others.
          if (aborted()) return;
        }
      }
      done.add(hash);
    } finally {
      lease.release();
    }
  }

  async function pump(): Promise<void> {
    if (running) return;
    running = true;
    try {
      while (!aborted()) {
        const hash = queue.shift();
        if (hash === undefined) break;
        if (done.has(hash)) continue;
        try {
          await extract(hash);
        } catch {
          // Storage closed or the store refused: the next start tries again.
        }
      }
    } finally {
      running = false;
      if (queue.length === 0) for (const resolve of idleWaiters.splice(0)) resolve();
    }
  }

  function enqueue(hash: string, first: boolean): void {
    if (controller.signal.aborted || done.has(hash)) return;
    const at = queue.indexOf(hash);
    if (at >= 0) {
      if (!first) return;
      queue.splice(at, 1);
    }
    if (first) queue.unshift(hash);
    else queue.push(hash);
    void pump();
  }

  async function scan(): Promise<void> {
    const ok = await deps.docStore.recovered();
    if (!ok || aborted()) return;
    const library = deps.library();
    if (library === null) return;
    // `list()` leaves trashed and purged notebooks out.
    for (const entry of library.notebooks.list()) {
      if (aborted()) return;
      await gate('pdf.text.scan');
      const docId = notebookDocId(entry.id);
      try {
        const doc = await deps.docStore.open(docId);
        try {
          for (const asset of notebookOf(doc, deps.model).assets()) {
            if (asset.kind === PDF_ASSET_KIND && asset.unrefAt === undefined)
              enqueue(asset.sha256, false);
          }
        } finally {
          deps.docStore.release(docId);
        }
      } catch {
        // A notebook that cannot open is skipped.
      }
    }
  }

  const stopPasswords = onPasswordRemembered((hash) => {
    if (waitingPassword.delete(hash)) enqueue(hash, true);
  });

  return {
    prioritise(blobHash) {
      enqueue(blobHash, true);
    },
    start() {
      if (started) return;
      started = true;
      scan().catch(() => undefined);
    },
    idle() {
      // A destroyed job is idle at once, even while an aborted extraction still waits on its gate.
      if (aborted() || (!running && queue.length === 0)) return Promise.resolve();
      return new Promise((resolve) => {
        idleWaiters.push(resolve);
      });
    },
    destroy() {
      controller.abort();
      stopPasswords();
      queue.length = 0;
      channel?.close();
      channel = null;
      for (const resolve of idleWaiters.splice(0)) resolve();
    },
  };
}
