/**
 * B7 Tests: PDF import, annotation and export ([PDF-1], [PDF-2], [PDF-3]).
 *
 * Projects: every row runs on chromium-landscape. The header-CSP, Share/Save, 400 %, tape export and [SYNC-3] rows
 * also run on webkit-landscape, and the export sheet layout row (`@layout`) runs on webkit-split only.
 *
 * [SYNC-3] (PDF backups, B11w ruling 5) runs against B11w's fake Google and B11's FakeDrive (`e2e/sync/routes.ts`)
 * with service workers blocked, as B11w's specs do; `src/features/export/backupExporter.test.ts` keeps the exporter's
 * unit rows.
 */
import { readFileSync } from 'node:fs';
import { HTTP_SECURITY_HEADERS } from '../scripts/csp.ts';
import { pdfSizeBudget } from '../src/features/export/pdf/budget.ts';
import { expectNoAxeViolations } from './support/axe.ts';
import { openNotebook, strokeCount } from './support/editor.ts';
import { fingerSequence, fingerTap } from './support/fingers.ts';
import {
  blobBytes,
  expectImageCount,
  imageItems,
  insertViaPicker,
  makeImage,
  type ImageItemHook,
} from './support/images.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import {
  LOCKED_PASSWORD,
  armFirstPaintClock,
  baseRgbaAt,
  baseRow,
  darkPixelBox,
  derivedPdfTextPages,
  firstPaintMs,
  importPdfFromLibrary,
  inspectPdf,
  listenDerived,
  notebookSummaries,
  openLibrary,
  pageClientBox,
  pageContentText,
  pageFillAlphas,
  pdfFixture,
  pdfFixtureBytes,
  ptToClient,
  sharedFileNames,
  stubWebShare,
  undatedPdf,
  waitForImportedEditor,
  type BaseRow,
  type NotebookSummary,
  type PageClientBox,
} from './support/pdf.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { waitForEditorReady } from './support/settle.ts';
import { shot } from './support/shot.ts';
import { insertBoxAt, selectTextTool, viewportBox } from './support/text.ts';
import { expect, test, waitForAppReady, type Page, type TestInfo } from './support/test.ts';
import {
  appOrigin,
  expectSyncState,
  openLibrary as openSyncLibrary,
  seedNotebook,
  signIn,
  syncUntilSynced,
} from './sync/app.ts';
import { ACCOUNT_A, createSyncWorld, type FakeDriveFile, type SyncWorld } from './sync/routes.ts';

const CHROMIUM = ['chromium-landscape'] as const;
const WITH_WEBKIT = ['chromium-landscape', 'webkit-landscape'] as const;

/** links.pdf page sizes in pt (`e2e/fixtures/pdf/generate.mjs`). */
const P1 = { w: 612, h: 792 } as const;

interface Point {
  readonly x: number;
  readonly y: number;
}

interface SizePt {
  readonly w: number;
  readonly h: number;
}

function onlyOn(testInfo: TestInfo, projects: readonly string[]): void {
  test.skip(
    !projects.includes(testInfo.project.name),
    `B7 runs this row on ${projects.join(', ')}`,
  );
}

function nth(ids: readonly string[], index: number): string {
  const id = ids[index];
  if (id === undefined)
    throw new Error(`No page at index ${String(index)} of ${String(ids.length)}`);
  return id;
}

/** Waits until notebook `notebookId` holds `pages` pages; returns its summary. */
async function waitForPages(
  page: Page,
  notebookId: string,
  pages: number,
): Promise<NotebookSummary> {
  const holder: { found: NotebookSummary | null } = { found: null };
  await expect
    .poll(
      async () => {
        holder.found =
          (await notebookSummaries(page)).find((n) => n.notebookId === notebookId) ?? null;
        return holder.found?.pageIds.length ?? 0;
      },
      { timeout: 60_000 },
    )
    .toBe(pages);
  if (holder.found === null) throw new Error(`Notebook ${notebookId} is missing`);
  return holder.found;
}

interface Imported {
  readonly notebookId: string;
  readonly pageIds: readonly string[];
}

/** Library → New → Import PDF with fixture `name`; waits for its editor, its pages and the end of the import. */
async function importFixture(page: Page, name: string, pages: number): Promise<Imported> {
  await openLibrary(page);
  await importPdfFromLibrary(page, name);
  const notebookId = await waitForImportedEditor(page);
  const notebook = await waitForPages(page, notebookId, pages);
  await expect(page.getByTestId('pdf-host-pills')).toHaveCount(0, { timeout: 60_000 });
  return { notebookId, pageIds: notebook.pageIds };
}

/** Client px of a point in page pt (top-left origin); fails unless it lies inside the editor viewport. */
async function pagePoint(
  page: Page,
  pageId: string,
  size: SizePt,
  x: number,
  y: number,
): Promise<Point> {
  const holder: { box: PageClientBox | null } = { box: null };
  await expect
    .poll(
      async () => {
        holder.box = await pageClientBox(page, pageId);
        return (holder.box?.width ?? 0) > 0;
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  const box = holder.box;
  if (box === null) throw new Error(`Page ${pageId} is not mounted`);
  const point = ptToClient(box, size, x, y);
  const vp = await viewportBox(page);
  const inside =
    point.x >= vp.x && point.x <= vp.x + vp.w && point.y >= vp.y && point.y <= vp.y + vp.h;
  expect(
    inside,
    `(${String(x)}, ${String(y)}) pt lands at ${JSON.stringify(point)}, outside the viewport ${JSON.stringify(vp)} (page box ${JSON.stringify(box)})`,
  ).toBe(true);
  return point;
}

const SAMPLES_PER_SEGMENT = 16;

/** A pencil stroke through `corners` (client px), 16 samples per segment, `pressure(t)` for t in [0, 1]. */
async function penPath(
  page: Page,
  corners: readonly Point[],
  pressure: (t: number) => number = () => 0.5,
): Promise<void> {
  const vp = await viewportBox(page);
  const points: PenStrokePoint[] = [];
  const segments = corners.length - 1;
  for (let s = 0; s < segments; s += 1) {
    const a = corners[s];
    const b = corners[s + 1];
    if (a === undefined || b === undefined) continue;
    for (let i = s === 0 ? 0 : 1; i <= SAMPLES_PER_SEGMENT; i += 1) {
      const f = i / SAMPLES_PER_SEGMENT;
      points.push({
        x: a.x + (b.x - a.x) * f - vp.x,
        y: a.y + (b.y - a.y) * f - vp.y,
        pressure: pressure((s + f) / segments),
        delayMs: 8,
      });
    }
  }
  await drawPenStroke(page, page.locator('.viewport'), points, { mode: 'synthetic' });
}

/** Picks a tool from the toolbar (or the More menu where it overflows); never re-taps the active tool. */
async function selectTool(page: Page, name: string): Promise<void> {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const button = page.getByRole('button', { name: new RegExp(`^${escaped}(, locked)?$`) }).first();
  if (await button.isVisible()) {
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
    return;
  }
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${escaped}(, locked)?$`) }).click();
}

/** A one-finger tap (B12's real touch path) at a client point. */
async function fingerTapAt(page: Page, client: Point): Promise<void> {
  const vp = await viewportBox(page);
  const x = client.x - vp.x;
  const y = client.y - vp.y;
  await fingerSequence(page.locator('.viewport'), [
    { type: 'down', finger: 0, x, y, t: 0 },
    { type: 'up', finger: 0, x, y, t: 90 },
  ]);
}

const exportDialog = (page: Page) => page.getByRole('dialog', { name: 'Export & share' });
const exportSheet = (page: Page) => page.getByTestId('export-sheet');

async function openExportSheet(page: Page): Promise<void> {
  const direct = page.getByRole('button', { name: 'Share & export', exact: true });
  if (await direct.isVisible()) {
    await direct.click();
  } else {
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Share & export' }).click();
  }
  await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
}

async function prepareExport(page: Page): Promise<void> {
  await exportDialog(page).getByRole('button', { name: 'Prepare export' }).click();
  await expect(exportSheet(page)).toHaveAttribute('data-phase', 'ready', { timeout: 90_000 });
}

interface SavedExport {
  readonly name: string;
  readonly bytes: Buffer;
}

async function saveExport(page: Page): Promise<SavedExport> {
  const download = page.waitForEvent('download');
  await exportDialog(page).getByRole('button', { name: 'Save to Files' }).click();
  const file = await download;
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
}

async function liveZoom(page: Page): Promise<number> {
  return page.locator('.viewport .world').evaluate((raw) => {
    const el = raw as unknown as { style: { getPropertyValue(name: string): string } };
    const v = Number.parseFloat(el.style.getPropertyValue('--nen-zoom'));
    return Number.isFinite(v) && v > 0 ? v : 1;
  });
}

/** Ctrl + wheel (trackpad pinch) to `target` zoom, anchored at a client point. */
async function wheelZoomTo(page: Page, target: number, anchor: Point): Promise<void> {
  const deltaY = -Math.log(target / (await liveZoom(page))) / 0.01;
  await page.locator('.viewport').evaluate(
    (el, init) => {
      const Ctor = (
        globalThis as unknown as {
          WheelEvent: new (
            type: string,
            init: {
              bubbles: boolean;
              cancelable: boolean;
              ctrlKey: boolean;
              deltaY: number;
              clientX: number;
              clientY: number;
            },
          ) => unknown;
        }
      ).WheelEvent;
      (el as unknown as { dispatchEvent(event: unknown): boolean }).dispatchEvent(
        new Ctor('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          deltaY: init.deltaY,
          clientX: init.x,
          clientY: init.y,
        }),
      );
    },
    { deltaY, x: anchor.x, y: anchor.y },
  );
  await expect.poll(async () => Math.abs((await liveZoom(page)) - target)).toBeLessThanOrEqual(0.1);
}

/**
 * Holds every message the page posts to the export worker until `__exportHold.release()`, so the sheet stays in
 * its preparing phase; `__exportHold.posted` counts the messages.
 */
async function holdExportWorker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    interface WorkerLike {
      postMessage(message: unknown, transfer?: unknown): void;
    }
    const g = globalThis as unknown as {
      Worker: new (url: string | URL, options?: unknown) => WorkerLike;
      __exportHold?: { held: boolean; posted: number; release(): void };
    };
    const Base = g.Worker;
    const queue: (() => void)[] = [];
    const hold = {
      held: true,
      posted: 0,
      release(): void {
        hold.held = false;
        for (const run of queue.splice(0)) run();
      },
    };
    g.__exportHold = hold;
    class HeldWorker extends Base {
      private readonly exportWorker: boolean;
      constructor(url: string | URL, options?: unknown) {
        super(url, options);
        this.exportWorker = /\/export-[\w-]+\.js/.test(String(url));
      }
      override postMessage(message: unknown, transfer?: unknown): void {
        if (!this.exportWorker) {
          super.postMessage(message, transfer);
          return;
        }
        hold.posted += 1;
        if (!hold.held) {
          super.postMessage(message, transfer);
          return;
        }
        queue.push(() => {
          super.postMessage(message, transfer);
        });
      }
    }
    g.Worker = HeldWorker;
  });
}

async function exportHoldState(page: Page): Promise<{ held: boolean; posted: number }> {
  return page.evaluate(() => {
    const hold = (globalThis as unknown as { __exportHold?: { held: boolean; posted: number } })
      .__exportHold;
    return { held: hold?.held ?? false, posted: hold?.posted ?? 0 };
  });
}

async function releaseExportWorker(page: Page): Promise<void> {
  await page.evaluate(() => {
    (globalThis as unknown as { __exportHold?: { release(): void } }).__exportHold?.release();
  });
}

/**
 * Records, in every document from now on, each `tone|message` the PDF backups pill shows, so a poll cannot miss an
 * outcome pill (it hides after 3.5 s). Consecutive repeats are dropped.
 */
async function recordBackupPills(page: Page): Promise<void> {
  await page.addInitScript(() => {
    interface PillElement {
      getAttribute(name: string): string | null;
      querySelector(selector: string): { textContent: string | null } | null;
    }
    const g = globalThis as unknown as {
      __backupPills?: string[];
      document: { querySelectorAll(selector: string): Iterable<PillElement> };
      MutationObserver: new (callback: () => void) => {
        observe(
          target: unknown,
          options: { childList: boolean; subtree: boolean; characterData: boolean },
        ): void;
      };
    };
    const seen: string[] = [];
    g.__backupPills = seen;
    const record = (): void => {
      for (const pill of g.document.querySelectorAll(
        '[data-testid="export-host-pills"] [data-testid="nen-toast-pill"]',
      )) {
        const message = pill.querySelector(':scope > span:nth-of-type(2)')?.textContent ?? '';
        const entry = `${pill.getAttribute('data-toast-tone') ?? ''}|${message}`;
        if (seen[seen.length - 1] !== entry) seen.push(entry);
      }
    };
    new g.MutationObserver(record).observe(g.document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

async function backupPills(page: Page): Promise<string[]> {
  return page.evaluate(
    () => (globalThis as unknown as { __backupPills?: string[] }).__backupPills ?? [],
  );
}

/** True when every entry of `wanted` appears in `seen` in this order (other entries may come between). */
function inOrder(seen: readonly string[], wanted: readonly string[]): boolean {
  let next = 0;
  for (const entry of seen) if (entry === wanted[next]) next += 1;
  return next === wanted.length;
}

/** The PDF backups on ACCOUNT_A's Drive (`appProperties.k` is `export`), by name. */
function driveBackups(world: SyncWorld): FakeDriveFile[] {
  return world
    .liveFiles(ACCOUNT_A)
    .filter((file) => file.appProperties.k === 'export')
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The ink tiles' alpha at a client point, or null off the tiles (B3x's sampler in `e2e/b3x-ink-extras.spec.ts`). */
async function inkAlphaAt(page: Page, x: number, y: number): Promise<number | null> {
  return page.evaluate(
    ({ cx, cy }) => {
      interface TileCanvas {
        readonly width: number;
        readonly height: number;
        getBoundingClientRect(): { left: number; top: number; width: number; height: number };
        getContext(type: '2d'): {
          getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> };
        } | null;
      }
      const doc = (
        globalThis as unknown as {
          document: { querySelectorAll(selector: string): Iterable<TileCanvas> };
        }
      ).document;
      for (const canvas of doc.querySelectorAll('.viewport canvas.tile.ink')) {
        const r = canvas.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (cx < r.left || cx > r.left + r.width || cy < r.top || cy > r.top + r.height) continue;
        const context = canvas.getContext('2d');
        if (context === null) continue;
        const px = Math.min(
          canvas.width - 1,
          Math.max(0, Math.floor(((cx - r.left) / r.width) * canvas.width)),
        );
        const py = Math.min(
          canvas.height - 1,
          Math.max(0, Math.floor(((cy - r.top) / r.height) * canvas.height)),
        );
        return context.getImageData(px, py, 1, 1).data[3] ?? 0;
      }
      return null;
    },
    { cx: x, cy: y },
  );
}

/** Records `window.open` calls (and opens nothing) before the app loads. */
async function stubWindowOpen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const g = globalThis as unknown as { open: unknown; __opened?: unknown[][] };
    const opened: unknown[][] = [];
    g.__opened = opened;
    g.open = (...args: unknown[]) => {
      opened.push(args);
      return null;
    };
  });
}

/** Everything the origin persisted: local and session storage and every IndexedDB store (binary values dropped). */
async function persistedText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    interface StorageLike {
      readonly length: number;
      key(index: number): string | null;
      getItem(key: string): string | null;
    }
    interface RequestLike<T> {
      result: T;
      error: unknown;
      onsuccess: (() => void) | null;
      onerror: (() => void) | null;
    }
    interface DbLike {
      readonly objectStoreNames: ArrayLike<string>;
      transaction(
        store: string,
        mode: 'readonly',
      ): {
        objectStore(name: string): { getAll(): RequestLike<unknown[]> };
      };
      close(): void;
    }
    const g = globalThis as unknown as {
      localStorage: StorageLike;
      sessionStorage: StorageLike;
      indexedDB: {
        databases(): Promise<{ name?: string }[]>;
        open(name: string): RequestLike<DbLike>;
      };
    };
    const settle = <T>(request: RequestLike<T>): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(new Error(String(request.error)));
        };
      });
    const parts: string[] = [];
    for (const store of [g.localStorage, g.sessionStorage]) {
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key !== null) parts.push(key, store.getItem(key) ?? '');
      }
    }
    const dropBinary = (_key: string, value: unknown): unknown =>
      ArrayBuffer.isView(value) || value instanceof ArrayBuffer ? undefined : value;
    for (const info of await g.indexedDB.databases()) {
      if (info.name === undefined) continue;
      const db = await settle(g.indexedDB.open(info.name));
      for (const storeName of Array.from(db.objectStoreNames)) {
        const rows = await settle(
          db.transaction(storeName, 'readonly').objectStore(storeName).getAll(),
        );
        parts.push(`${info.name}/${storeName}`, JSON.stringify(rows, dropBinary));
      }
      db.close();
    }
    return parts.join('\n');
  });
}

async function servicesSnapshotJson(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const hooks = (
      globalThis as unknown as { __nen?: { services?: { snapshot(): Promise<unknown> } } }
    ).__nen;
    if (hooks?.services === undefined) throw new Error('Missing services hooks');
    return JSON.stringify(await hooks.services.snapshot());
  });
}

interface PendingImportRow {
  readonly notebookId: string;
  readonly filename: string;
}

/** The notebook doc that `holdAfterFirstNotebookCommit` stopped, and its stored rows (`docs` and `ops`) then. */
interface HeldNotebookDoc {
  readonly docId: string;
  readonly rows: number;
}

/**
 * Fix round 1 (review #1): when the first notebook-doc commit is broadcast on `nen-docs` (an import's first pages are
 * durable), holds a read-write transaction on the app database's `docs` and `ops` stores, kept alive by chained reads
 * until the page goes. The import's later commits wait behind it, and so does its library entry, as if the tab went
 * mid-import. Holding from the start instead stalls the import before its journal entry: other stores' transactions
 * queue behind the held ones. `heldNotebookDoc` reports what was stopped.
 */
async function holdAfterFirstNotebookCommit(page: Page): Promise<void> {
  await page.evaluate(async () => {
    interface RequestLike<T> {
      result: T;
      onsuccess: (() => void) | null;
      onerror: (() => void) | null;
    }
    interface StoreLike {
      get(key: string): RequestLike<unknown>;
      getAll(): RequestLike<{ docId?: unknown }[]>;
    }
    interface DbLike {
      transaction(stores: string[], mode: 'readwrite'): { objectStore(name: string): StoreLike };
    }
    interface ChannelLike {
      onmessage: ((event: { data: unknown }) => void) | null;
      close(): void;
    }
    const g = globalThis as unknown as {
      indexedDB: { open(name: string): RequestLike<DbLike> };
      BroadcastChannel: new (name: string) => ChannelLike;
      __e2eHeldNotebookDoc?: { docId: string; rows: number };
    };
    const db = await new Promise<DbLike>((resolve, reject) => {
      const request = g.indexedDB.open('notenoughnotes');
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(new Error('IndexedDB open failed'));
      };
    });
    const channel = new g.BroadcastChannel('nen-docs');
    channel.onmessage = ({ data }) => {
      const message = data as { type?: unknown; docIds?: unknown };
      if (message.type !== 'committed' || !Array.isArray(message.docIds)) return;
      const docId = (message.docIds as unknown[]).find(
        (id): id is string => typeof id === 'string' && id.startsWith('nb:'),
      );
      if (docId === undefined) return;
      channel.close();
      const tx = db.transaction(['docs', 'ops'], 'readwrite');
      const docs = tx.objectStore('docs');
      const doc = docs.get(docId);
      doc.onsuccess = () => {
        const ops = tx.objectStore('ops').getAll();
        ops.onsuccess = () => {
          const own = ops.result.filter((op) => op.docId === docId).length;
          g.__e2eHeldNotebookDoc = { docId, rows: (doc.result === undefined ? 0 : 1) + own };
          const spin = (): void => {
            docs.get('e2e-hold').onsuccess = spin;
          };
          spin();
        };
      };
    };
  });
}

async function heldNotebookDoc(page: Page): Promise<HeldNotebookDoc | null> {
  return page.evaluate(
    () =>
      (globalThis as unknown as { __e2eHeldNotebookDoc?: HeldNotebookDoc }).__e2eHeldNotebookDoc ??
      null,
  );
}

/** The pending-import journal (`prefs` row `pdf.pendingImports`) and the stored rows of each journalled notebook. */
async function pendingImports(
  page: Page,
  notebookId?: string,
): Promise<{ rows: PendingImportRow[]; docRows: number }> {
  return page.evaluate(async (id) => {
    interface RequestLike<T> {
      result: T;
      onsuccess: (() => void) | null;
      onerror: (() => void) | null;
    }
    interface DbLike {
      transaction(
        stores: string[],
        mode: 'readonly',
      ): {
        objectStore(name: string): {
          get(key: string): RequestLike<unknown>;
          getAll(): RequestLike<{ docId?: unknown }[]>;
        };
      };
      close(): void;
    }
    const g = globalThis as unknown as { indexedDB: { open(name: string): RequestLike<DbLike> } };
    const settle = <T>(request: RequestLike<T>): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(new Error('IndexedDB request failed'));
        };
      });
    const db = await settle(g.indexedDB.open('notenoughnotes'));
    try {
      const raw = await settle(
        db.transaction(['prefs'], 'readonly').objectStore('prefs').get('pdf.pendingImports'),
      );
      const rows = (Array.isArray(raw) ? raw : []) as PendingImportRow[];
      if (id === undefined) return { rows, docRows: 0 };
      const docId = `nb:${id}`;
      const tx = db.transaction(['docs', 'ops'], 'readonly');
      const doc = await settle(tx.objectStore('docs').get(docId));
      const ops = await settle(tx.objectStore('ops').getAll());
      return {
        rows,
        docRows: (doc === undefined ? 0 : 1) + ops.filter((op) => op.docId === docId).length,
      };
    } finally {
      db.close();
    }
  }, notebookId);
}

/** The paper fill that opens a page's content stream (`r g b rg` then `0 0 W H re f`). */
function firstFill(content: string): string | null {
  const match = /(\S+) (\S+) (\S+) rg\s+0 0 [\d.]+ [\d.]+ re f/.exec(content);
  return match === null ? null : match.slice(1, 4).join(' ');
}

const normalised = (text: string): string => text.replace(/\s+/g, ' ');

async function unlockWithPassword(page: Page): Promise<void> {
  const prompt = page.getByRole('alertdialog', { name: 'Enter PDF password' });
  await expect(prompt).toBeVisible({ timeout: 30_000 });
  await prompt.getByLabel('Password').fill(LOCKED_PASSWORD);
  await prompt.getByRole('button', { name: 'Unlock' }).click();
  await expect(prompt).toHaveCount(0);
}

test.describe('[PDF-1] import and annotate', () => {
  test('[PDF-1] imports links.pdf from the Library and posts a pdfText hint per page', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    await openLibrary(page);
    await listenDerived(page);
    await importPdfFromLibrary(page, 'links.pdf');
    const notebookId = await waitForImportedEditor(page);
    const notebook = await waitForPages(page, notebookId, 3);
    expect(notebook.title).toBe('links');
    await expect.poll(() => darkPixelBox(page), { timeout: 30_000 }).not.toBeNull();
    await expect
      .poll(async () => [...new Set(await derivedPdfTextPages(page))].sort(), { timeout: 30_000 })
      .toEqual([0, 1, 2]);
    await shot(page, testInfo, 'import-links');
  });

  test('[PDF-1] paints page 1 of a 100-page PDF within 2.0 s', async ({ page }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    test.setTimeout(300_000);
    const elapsed: number[] = [];
    for (let run = 0; run < 3; run += 1) {
      await page.goto('about:blank');
      await openLibrary(page);
      await armFirstPaintClock(page);
      await importPdfFromLibrary(page, 'hundred.pdf');
      await waitForImportedEditor(page);
      const holder: { ms: number | null } = { ms: null };
      await expect
        .poll(
          async () => {
            holder.ms = await firstPaintMs(page);
            return holder.ms !== null;
          },
          { timeout: 30_000 },
        )
        .toBe(true);
      elapsed.push(Math.round(holder.ms ?? Number.POSITIVE_INFINITY));
      await expect(page.getByRole('button', { name: /1 of 100, page navigator/i })).toBeVisible();
      await expect(page.getByTestId('pdf-host-pills')).toHaveCount(0, { timeout: 90_000 });
    }
    process.stdout.write(`[B7] first paint (ms): ${elapsed.join(', ')}\n`);
    // Budget ruling (T1, coordinator): the 2.0 s first-page budget is the FASTEST of three runs, each from a freshly
    // opened Library, so a CPU-load spike on one run cannot fail the test while a real regression (a slower parse, a
    // serialised first tile) slows every run and still fails. Real-device timing stays with Q1 and H1.
    expect(Math.min(...elapsed), `first-page times (ms): ${elapsed.join(', ')}`).toBeLessThan(2000);
  });

  test('[PDF-1] inserts a PDF after page 2 as one undo step', async ({ page }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    const { notebookId, pageIds } = await openNotebook(page, 3);
    await page.getByRole('button', { name: /1 of 3, page navigator/i }).click();
    const drawer = page.getByTestId('page-navigator-drawer');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Actions for page 2' }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('menuitem', { name: 'Insert PDF…' }).click();
    await (await chooser).setFiles(pdfFixture('links.pdf'));
    const grown = await waitForPages(page, notebookId, 6);
    expect([grown.pageIds[0], grown.pageIds[1], grown.pageIds[5]]).toEqual(pageIds);
    await expect(page.getByTestId('pdf-host-pills')).toHaveCount(0, { timeout: 60_000 });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
    const restored = await waitForPages(page, notebookId, 3);
    expect(restored.pageIds).toEqual(pageIds);
  });

  test('[PDF-1] every tool works over a PDF page', async ({ page }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    const { pageIds } = await importFixture(page, 'links.pdf', 3);
    const p1 = nth(pageIds, 0);
    const at = (x: number, y: number): Promise<Point> => pagePoint(page, p1, P1, x, y);

    // A pen stroke across the internal link draws ink; the pencil never follows links.
    await selectTool(page, 'Pen');
    await penPath(page, [await at(70, 145), await at(250, 145)]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await expect(page.getByRole('button', { name: /1 of 3, page navigator/i })).toBeVisible();

    await penPath(page, [await at(90, 222), await at(270, 222)], (t) => 0.3 + 0.6 * t);
    await selectTool(page, 'Highlighter');
    await penPath(page, [await at(90, 266), await at(270, 266)]);
    await selectTool(page, 'Shapes');
    await penPath(page, [await at(90, 300), await at(270, 300)]);
    await expect.poll(() => strokeCount(page)).toBe(4);

    // The stroke eraser removes the y 222 line only.
    await selectTool(page, 'Eraser');
    await penPath(page, [await at(185, 212), await at(185, 232)]);
    await expect.poll(() => strokeCount(page)).toBe(3);

    // The lasso selects the highlighter stroke, Escape clears the selection.
    await selectTool(page, 'Lasso');
    await penPath(page, [
      await at(80, 248),
      await at(280, 248),
      await at(280, 284),
      await at(80, 284),
      await at(80, 250),
    ]);
    await expect.poll(async () => (await selectionSnapshot(page)).strokeIds.length).toBe(1);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await selectionSnapshot(page)).empty).toBe(true);

    // A text box over the page.
    await selectTextTool(page);
    const vp = await viewportBox(page);
    const textAt = await at(110, 330);
    await insertBoxAt(page, textAt.x - vp.x, textAt.y - vp.y);
    await page.keyboard.type('Margin note');
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('group', { name: 'Page 1 of 3' }).locator('.text-layer'),
    ).toContainText('Margin note');

    // The PDF still shows under the ink, and an image goes on top of it.
    const square = await at(330, 360);
    await expect
      .poll(async () => (await baseRgbaAt(page, square.x, square.y))?.[0] ?? 255)
      .toBeLessThan(60);
    await insertViaPicker(page, [await makeImage(page)]);
    await expectImageCount(page, 1);
    await shot(page, testInfo, 'tools-over-pdf');
  });

  test('[PDF-1] the dark theme leaves PDF pages uninverted', async ({ page }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    await setColorScheme(page, 'dark');
    const { pageIds } = await importFixture(page, 'links.pdf', 3);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(16, 16, 17)');
    const p1 = nth(pageIds, 0);
    const square = await pagePoint(page, p1, P1, 330, 360);
    const blank = await pagePoint(page, p1, P1, 200, 270);
    await expect
      .poll(async () => (await baseRgbaAt(page, square.x, square.y))?.[0] ?? 255, {
        timeout: 30_000,
      })
      .toBeLessThan(40);
    const paper = await baseRgbaAt(page, blank.x, blank.y);
    expect(
      paper?.slice(0, 3).every((channel) => channel > 240) === true,
      `blank PDF paper reads ${JSON.stringify(paper)}`,
    ).toBe(true);
    await settleTransitions(page);
    await shot(page, testInfo, 'dark-pdf');
  });

  test('[PDF-1] stays sharp at 400 % zoom', async ({ page }, testInfo) => {
    onlyOn(testInfo, WITH_WEBKIT);
    const { pageIds } = await importFixture(page, 'links.pdf', 3);
    const p1 = nth(pageIds, 0);
    await expect.poll(() => darkPixelBox(page), { timeout: 30_000 }).not.toBeNull();
    // links.pdf draws a 0.25 pt hairline at x 480 pt (y 348–492). At 400 % and DPR 2 it covers 2 device px; a fit-zoom
    // raster stretched to 400 % shows it grey (red ≥ ~85), never near black.
    await wheelZoomTo(page, 4, await pagePoint(page, p1, P1, 480, 365));
    const left = await pagePoint(page, p1, P1, 476, 365);
    const right = await pagePoint(page, p1, P1, 484, 365);
    const holder: { row: BaseRow | null } = { row: null };
    await expect
      .poll(
        async () => {
          const row = await baseRow(page, left.x, right.x, left.y);
          holder.row = row;
          const { reds } = row;
          return (
            row.scale >= 1.8 &&
            (reds[0] ?? 0) > 200 &&
            (reds[reds.length - 1] ?? 0) > 200 &&
            Math.min(...reds) < 40
          );
        },
        { timeout: 30_000, message: 'a near-black hairline drawn at the 400 % resolution' },
      )
      .toBe(true);
    process.stdout.write(
      `[B7] 400 % row (${testInfo.project.name}): ${JSON.stringify(holder.row)}\n`,
    );
    await shot(page, testInfo, 'zoom-400');
  });

  test('[PDF-1] asks for the password, keeps it in memory only and asks again after a reload', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    const consoleText: string[] = [];
    page.on('console', (message) => {
      consoleText.push(message.text());
    });
    await openLibrary(page);
    await importPdfFromLibrary(page, 'locked.pdf');
    const prompt = page.getByRole('alertdialog', { name: 'Enter PDF password' });
    await expect(prompt).toBeVisible({ timeout: 30_000 });
    await expect(prompt).toContainText(
      'Kept in memory for this session only — never stored or synced.',
    );
    await prompt.getByLabel('Password').fill('wrong-password-42');
    await prompt.getByRole('button', { name: 'Unlock' }).click();
    await expect(prompt).toContainText('That password didn’t work. Try again.');
    await prompt.getByLabel('Password').fill(LOCKED_PASSWORD);
    await prompt.getByRole('button', { name: 'Unlock' }).click();
    await waitForImportedEditor(page);
    await expect.poll(() => darkPixelBox(page), { timeout: 30_000 }).not.toBeNull();
    await expect(page.getByTestId('pdf-host-pills')).toHaveCount(0, { timeout: 60_000 });

    const places = {
      storage: await persistedText(page),
      'services snapshot': await servicesSnapshotJson(page),
      console: consoleText.join('\n'),
    };
    for (const [where, text] of Object.entries(places)) {
      expect(text.includes(LOCKED_PASSWORD), `the password is in ${where}`).toBe(false);
      expect(text.includes('wrong-password-42'), `the wrong password is in ${where}`).toBe(false);
    }

    await page.reload();
    await waitForAppReady(page);
    await waitForEditorReady(page, 30_000);
    const locked = page.locator('[data-testid="pdf-page-badge"][data-kind="locked"]');
    await expect(locked.first()).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Enter PDF password' }).first().click();
    await unlockWithPassword(page);
    await expect(locked).toHaveCount(0, { timeout: 30_000 });
    await expect.poll(() => darkPixelBox(page), { timeout: 30_000 }).not.toBeNull();
  });

  test('[PDF-1] a damaged file shows an error and leaves no notebook', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    await openLibrary(page);
    const before = (await notebookSummaries(page)).length;
    await importPdfFromLibrary(page, 'corrupt.pdf');
    const pills = page.getByTestId('pdf-host-pills');
    await expect(pills).toContainText(
      'Couldn\'t import "corrupt.pdf" — the file appears damaged or unsupported.',
      { timeout: 30_000 },
    );
    expect(page.url()).not.toMatch(/#\/n\//);
    expect((await notebookSummaries(page)).length).toBe(before);
    const chooser = page.waitForEvent('filechooser');
    await pills.getByRole('button', { name: 'Choose another file' }).click();
    await (await chooser).setFiles(pdfFixture('links.pdf'));
    await waitForImportedEditor(page);
    await expect
      .poll(async () => (await notebookSummaries(page)).length, { timeout: 60_000 })
      .toBe(before + 1);
  });

  test('[PDF-1] an import cut off by a reload is deleted at the next launch, with one notice (review #1)', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, WITH_WEBKIT);
    await openLibrary(page);
    const before = await notebookSummaries(page);
    await holdAfterFirstNotebookCommit(page);
    await importPdfFromLibrary(page, 'hundred.pdf');
    // The journal entry and the first pages are durable; the rest wait behind the held transaction when the tab goes.
    await expect.poll(async () => heldNotebookDoc(page), { timeout: 30_000 }).not.toBeNull();
    const held = await heldNotebookDoc(page);
    const { rows } = await pendingImports(page);
    expect(rows.map((row) => row.filename)).toEqual(['hundred.pdf']);
    const [pending] = rows;
    if (pending === undefined || held === null) throw new Error('Expected a journalled import');
    expect(held.docId).toBe(`nb:${pending.notebookId}`);
    expect(held.rows).toBeGreaterThan(0);
    await page.reload();
    await waitForAppReady(page);
    // The boot's sweep deletes it through compose's Delete forever at the first idle moment and says so once.
    const notice = page
      .getByTestId('nen-toast-pill')
      .filter({ hasText: '“hundred.pdf” didn’t finish importing. Import it again.' });
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await expect(notice).toHaveCount(1);
    await shot(page, testInfo, 'interrupted-import-notice');
    await expect
      .poll(async () => pendingImports(page, pending.notebookId), { timeout: 30_000 })
      .toEqual({ rows: [], docRows: 0 });
    const after = await notebookSummaries(page);
    expect(after.map((notebook) => notebook.notebookId).sort()).toEqual(
      before.map((notebook) => notebook.notebookId).sort(),
    );
    expect(after.map((notebook) => notebook.title)).not.toContain('Recovered notebook');
  });
});

test.describe('[PDF-1] header CSP', () => {
  test.use({ serviceWorkers: 'block' });

  test('[PDF-1] pdf.js renders and the export runs under the header CSP', async ({
    page,
    errorGuard,
  }, testInfo) => {
    onlyOn(testInfo, WITH_WEBKIT);
    const extra = HTTP_SECURITY_HEADERS.map((line) => {
      const colon = line.indexOf(':');
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()] as const;
    });
    const routed: string[] = [];
    await page.route('**/*', async (route) => {
      const response = await route.fetch();
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(response.headers())) {
        if (name === 'content-encoding' || name === 'content-length') continue;
        headers[name] = value;
      }
      for (const [name, value] of extra) headers[name] = value;
      const request = route.request();
      routed.push(`${request.resourceType()} ${new URL(request.url()).pathname}`);
      await route.fulfill({ response, headers });
    });

    const { pageIds } = await importFixture(page, 'links.pdf', 3);
    await expect.poll(() => darkPixelBox(page), { timeout: 30_000 }).not.toBeNull();
    const p1 = nth(pageIds, 0);
    await penPath(page, [
      await pagePoint(page, p1, P1, 330, 240),
      await pagePoint(page, p1, P1, 450, 250),
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await openExportSheet(page);
    await prepareExport(page);

    process.stdout.write(`[B7] CSP routed (${testInfo.project.name}): ${routed.join(' | ')}\n`);
    expect(routed.some((entry) => entry.startsWith('document '))).toBe(true);
    // The policy reached both worker scripts: pdf.js's and the export writer's (review nit #6).
    expect(routed.some((entry) => /\/assets\/pdf\.worker[^/]*\.m?js$/u.test(entry))).toBe(true);
    expect(routed.some((entry) => /\/assets\/export-[^/]*\.js$/u.test(entry))).toBe(true);
    expect(errorGuard.cspViolations()).toEqual([]);
  });

  test('[PDF-1] an embedded-font PDF renders and yields its text under the header CSP', async ({
    page,
    errorGuard,
  }, testInfo) => {
    onlyOn(testInfo, WITH_WEBKIT);
    const extra = HTTP_SECURITY_HEADERS.map((line) => {
      const colon = line.indexOf(':');
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()] as const;
    });
    const routed: string[] = [];
    await page.route('**/*', async (route) => {
      const response = await route.fetch();
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(response.headers())) {
        if (name === 'content-encoding' || name === 'content-length') continue;
        headers[name] = value;
      }
      for (const [name, value] of extra) headers[name] = value;
      routed.push(new URL(route.request().url()).pathname);
      await route.fulfill({ response, headers });
    });

    // fonts.pdf carries an embedded Inter subset: pdf.js must load it as a FontFace under the policy.
    await openLibrary(page);
    await listenDerived(page);
    await importPdfFromLibrary(page, 'fonts.pdf');
    const notebookId = await waitForImportedEditor(page);
    const { pageIds } = await waitForPages(page, notebookId, 1);
    await expect(page.getByTestId('pdf-host-pills')).toHaveCount(0, { timeout: 60_000 });
    await expect.poll(() => darkPixelBox(page), { timeout: 30_000 }).not.toBeNull();
    await expect.poll(() => derivedPdfTextPages(page), { timeout: 30_000 }).toContain(0);
    expect(normalised(await persistedText(page))).toContain(
      'Searchable text under the header policy',
    );
    const p1 = nth(pageIds, 0);
    await penPath(page, [
      await pagePoint(page, p1, P1, 330, 240),
      await pagePoint(page, p1, P1, 450, 250),
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await openExportSheet(page);
    await prepareExport(page);

    // The policy reached both worker scripts: pdf.js's and the export writer's.
    process.stdout.write(
      `[B7] CSP fonts routed (${testInfo.project.name}): ${routed.join(' | ')}\n`,
    );
    expect(routed.some((path) => /\/assets\/pdf\.worker[^/]*\.m?js$/u.test(path))).toBe(true);
    expect(routed.some((path) => /\/assets\/export-[^/]*\.js$/u.test(path))).toBe(true);
    expect(errorGuard.cspViolations()).toEqual([]);
  });
});

test.describe('[PDF-2] export', () => {
  test('[PDF-2] exports pages, rotation, text, highlighter blend and vector ink within the size budget', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    const { pageIds } = await importFixture(page, 'links.pdf', 3);
    const p1 = nth(pageIds, 0);
    const at = (x: number, y: number): Promise<Point> => pagePoint(page, p1, P1, x, y);
    // Six handwriting-sized pen strokes with varying pressure, one highlighter stroke and a text box.
    for (let i = 0; i < 6; i += 1) {
      const y = 214 + 14 * i;
      await penPath(
        page,
        [await at(330, y), await at(370, y - 6), await at(410, y)],
        (t) => 0.25 + 0.7 * Math.sin(Math.PI * t),
      );
    }
    await selectTool(page, 'Highlighter');
    await penPath(page, [await at(330, 310), await at(560, 310)]);
    await expect.poll(() => strokeCount(page)).toBe(7);
    await selectTextTool(page);
    const vp = await viewportBox(page);
    const textAt = await at(110, 330);
    await insertBoxAt(page, textAt.x - vp.x, textAt.y - vp.y);
    await page.keyboard.type('Margin note');
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('group', { name: 'Page 1 of 3' }).locator('.text-layer'),
    ).toContainText('Margin note');

    await openExportSheet(page);
    await expect(exportDialog(page).getByRole('radio', { name: 'PDF' })).toBeChecked();
    await prepareExport(page);
    const first = await saveExport(page);
    expect(first.name).toMatch(/^links – \d{4}-\d{2}-\d{2}\.pdf$/);

    const summary = await inspectPdf(first.bytes);
    expect(summary.pages.map((p) => [p.width, p.height, p.rotate])).toEqual([
      [612, 792, 0],
      [792, 612, 0],
      [842, 595, 0],
    ]);
    const texts = summary.pages.map((p) => normalised(p.text));
    expect(texts[0]).toContain('Chapter one');
    expect(texts[0]).toContain('Margin note');
    expect(texts[1]).toContain('Page two is rotated');
    expect(texts[2]).toContain('Chapter three');
    expect(summary.multiply).toBeGreaterThanOrEqual(1);
    expect(summary.pages[0]?.images).toBe(0);
    expect(summary.pages[0]?.paths ?? 0).toBeGreaterThanOrEqual(6);

    // PRD PDF-2 (`PDF_SIZE_BUDGET`, B7f): at most 2 × the source + the budget of six variable-width strokes (the
    // ballpoint) and one uniform-width stroke (the highlighter), font subsets and images excluded.
    const source = pdfFixtureBytes('links.pdf').length;
    const counted = first.bytes.length - summary.fontObjectBytes - summary.imageBytes;
    const budget = pdfSizeBudget(source, 6, 1);
    process.stdout.write(
      `[B7] export size: total ${String(first.bytes.length)} B, fonts ${String(summary.fontObjectBytes)} B, images ${String(summary.imageBytes)} B, counted ${String(counted)} B, budget ${String(budget)} B (source ${String(source)} B)\n`,
    );
    expect(counted).toBeLessThanOrEqual(budget);

    // Toggling a choice back and forth and exporting again gives identical bytes; only the Info dates (deps.clock)
    // move between two exports, so both are compared with the dates set to the epoch.
    const lines = exportDialog(page).getByRole('switch', { name: 'Include paper lines & grid' });
    await lines.click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
    await lines.click();
    await prepareExport(page);
    const second = await saveExport(page);
    expect((await undatedPdf(second.bytes)).equals(await undatedPdf(first.bytes))).toBe(true);
  });

  test('[PDF-2] Share and Save are two steps after Prepare', async ({ page }, testInfo) => {
    onlyOn(testInfo, WITH_WEBKIT);
    await stubWebShare(page);
    await importFixture(page, 'links.pdf', 3);
    await openExportSheet(page);
    const dialog = exportDialog(page);
    await expect(dialog.getByRole('button', { name: 'Share…' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Save to Files' })).toHaveCount(0);
    await prepareExport(page);
    await dialog.getByRole('button', { name: 'Share…' }).click();
    const shared = await sharedFileNames(page);
    expect(shared).toHaveLength(1);
    expect(shared[0]).toHaveLength(1);
    expect(shared[0]?.[0] ?? '').toMatch(/^links – \d{4}-\d{2}-\d{2}\.pdf$/);
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'ready');
    const saved = await saveExport(page);
    expect(saved.name).toMatch(
      testInfo.project.name.startsWith('webkit') ? /\.pdf$/ : /^links – \d{4}-\d{2}-\d{2}\.pdf$/,
    );
    expect((await inspectPdf(saved.bytes)).pages).toHaveLength(3);
  });

  test('[PDF-2] Cancel stops a running export and keeps the choices', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    await holdExportWorker(page);
    await importFixture(page, 'links.pdf', 3);
    await openExportSheet(page);
    const dialog = exportDialog(page);
    await dialog.getByRole('radio', { name: /^Print-friendly/ }).click();
    await dialog.getByRole('radio', { name: 'Custom' }).click();
    await dialog.getByLabel('Pages', { exact: true }).fill('1-2');
    await expect(dialog).toContainText('2 pages selected');
    await dialog.getByRole('button', { name: 'Prepare export' }).click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'preparing');
    await expect.poll(async () => (await exportHoldState(page)).posted).toBeGreaterThanOrEqual(1);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
    await expect(dialog.getByRole('radio', { name: /^Print-friendly/ })).toBeChecked();
    await expect(dialog.getByRole('radio', { name: 'Custom' })).toBeChecked();
    await expect(dialog.getByLabel('Pages', { exact: true })).toHaveValue('1-2');

    await page.evaluate(() => {
      (globalThis as unknown as { __exportHold?: { release(): void } }).__exportHold?.release();
    });
    await prepareExport(page);
    const saved = await saveExport(page);
    expect((await inspectPdf(saved.bytes)).pages).toHaveLength(2);
  });

  test('[PDF-2] @layout @split-only the export sheet fits Split View', async ({
    page,
  }, testInfo) => {
    await importFixture(page, 'links.pdf', 3);
    await openExportSheet(page);
    const dialog = exportDialog(page);
    const viewport = page.viewportSize() ?? { width: 0, height: 0 };
    const fits = async (name: string): Promise<void> => {
      const box = await dialog.getByRole('button', { name }).boundingBox();
      expect(box, `${name} is laid out`).not.toBeNull();
      if (box === null) return;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      expect(box.height).toBeGreaterThanOrEqual(44);
    };
    const dialogBox = await dialog.boundingBox();
    expect(dialogBox?.width ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(viewport.width);
    await fits('Prepare export');
    await settleTransitions(page);
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'export-split-choose');
    await prepareExport(page);
    await fits('Save to Files');
    await settleTransitions(page);
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'export-split-ready');
  });

  test('[PDF-2] exports from the Library, as shown and print-friendly', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    await openNotebook(page, 1);
    expect(await invokeAction(page, 'page.paperTemplate')).toBe(true);
    const sheet = page.getByTestId('paper-template-sheet');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('radio', { name: 'Slate' }).click();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);

    await openLibrary(page);
    await page.getByRole('button', { name: 'Options for Geometry notes' }).first().click();
    await page.getByRole('menuitem', { name: 'Export' }).click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
    await prepareExport(page);
    const shown = await saveExport(page);
    expect(firstFill(await pageContentText(shown.bytes, 0))).toBe('0.133 0.129 0.161');

    await exportDialog(page)
      .getByRole('radio', { name: /^Print-friendly/ })
      .click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
    await prepareExport(page);
    const printable = await saveExport(page);
    expect(firstFill(await pageContentText(printable.bytes, 0))).toBe('1 1 1');
  });

  test('[PDF-2] exports a cropped image clipped to its frame', async ({ page }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    await openNotebook(page, 1);
    await insertViaPicker(page, [await makeImage(page)]);
    await expectImageCount(page, 1);
    await invokeAction(page, 'image.crop');
    await page.getByTestId('image-crop-handle-e').focus();
    await page.keyboard.press('Shift+ArrowLeft');
    await page.getByTestId('image-crop-handle-w').focus();
    await page.keyboard.press('Shift+ArrowRight');
    await page.getByRole('button', { name: 'Done' }).click();
    const holder: { item: ImageItemHook | null } = { item: null };
    await expect
      .poll(async () => {
        holder.item = (await imageItems(page))[0] ?? null;
        return holder.item?.crop ?? null;
      })
      .not.toBeNull();
    const item = holder.item;
    if (item?.crop == null) throw new Error('The image has no crop');
    const { crop, frame } = item;
    const blob = await blobBytes(page, item.blob);

    await openExportSheet(page);
    await prepareExport(page);
    const saved = await saveExport(page);
    const summary = await inspectPdf(saved.bytes);
    expect(summary.pages[0]?.images).toBe(1);
    expect(summary.imageBytes).toBe(blob?.length);
    const content = await pageContentText(saved.bytes, 0);
    const match =
      /(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+) re W n\s+q (-?[\d.]+) 0 0 (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) cm (\/\S+) Do Q/.exec(
        content,
      );
    expect(match, content).not.toBeNull();
    const [clipX, clipY, clipW, clipH, a, d, e, f] = (match ?? [])
      .slice(1, 9)
      .map((value) => Number(value));
    const fullW = frame.w / crop.w;
    const fullH = frame.h / crop.h;
    const expected = {
      clip: [frame.x, frame.y, frame.w, frame.h],
      cm: [fullW, -fullH, frame.x - crop.x * fullW, frame.y - crop.y * fullH + fullH],
    };
    const actual = { clip: [clipX, clipY, clipW, clipH], cm: [a, d, e, f] };
    process.stdout.write(
      `[B7] crop export: expected ${JSON.stringify(expected)}, wrote ${JSON.stringify(actual)}\n`,
    );
    expect(crop.x).toBeGreaterThan(0);
    expect(crop.w).toBeLessThan(1);
    [...expected.clip, ...expected.cm].forEach((want, i) => {
      const got = [...actual.clip, ...actual.cm][i] ?? Number.NaN;
      expect(
        Math.abs(got - want),
        `value ${String(i)}: wrote ${String(got)}, expected ${String(want)}`,
      ).toBeLessThanOrEqual(0.06);
    });
  });

  test('[PDF-2] exports revealed Study Tape at its stored alpha and covered tape opaque', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, WITH_WEBKIT);
    await openNotebook(page);
    const viewport = page.locator('.viewport');
    const box = await viewport.boundingBox();
    if (box === null) throw new Error('The editor viewport is not laid out');
    const alphaAt = (y: number): Promise<number | null> => inkAlphaAt(page, box.x + 270, box.y + y);
    // Two strips 100 px apart (a strip is 24 pt tall), drawn as B3x's spec does: the first is revealed below.
    const revealedY = 240;
    const coveredY = 340;
    await selectTool(page, 'Study Tape');
    for (const [index, y] of [revealedY, coveredY].entries()) {
      await drawPenStroke(
        page,
        viewport,
        [
          { x: 160, y, pressure: 0.5 },
          { x: 380, y, pressure: 0.5 },
        ],
        { mode: 'synthetic' },
      );
      await expect.poll(() => strokeCount(page)).toBe(index + 1);
      await expect.poll(async () => (await alphaAt(y)) ?? 0).toBeGreaterThan(200);
    }
    // B3x's reveal: the Pen, past the palm shield's 300 ms pen lockout, then a one-finger tap on the strip.
    await selectTool(page, 'Pen');
    await expect(page.getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.waitForTimeout(350);
    await fingerTap(viewport, [{ x: 270, y: revealedY }]);
    await expect.poll(async () => (await alphaAt(revealedY)) ?? 255).toBeLessThan(200);
    expect((await alphaAt(coveredY)) ?? 0).toBeGreaterThan(200);

    await openExportSheet(page);
    const lines = exportDialog(page).getByRole('switch', { name: 'Include paper lines & grid' });
    await lines.click();
    await expect(lines).toHaveAttribute('aria-checked', 'false');
    await prepareExport(page);
    const saved = await saveExport(page);
    // With the paper lines off the strips' fills set the page's only graphics states, in z order: the revealed
    // strip's stored alpha (0x4D / 255) and the covered strip opaque, as `build.test.ts` checks on the writer.
    expect(await pageFillAlphas(saved.bytes, 0)).toEqual([0.302, 1]);
  });
});

test.describe('[SYNC-3] PDF backups', () => {
  // `context.route` does not see a service worker's fetches (B11w's specs block them too).
  test.use({ serviceWorkers: 'block' });

  test('[SYNC-3] Export PDF backups writes every notebook to Drive’s Exports folder, with progress and Cancel', async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    onlyOn(testInfo, WITH_WEBKIT);
    test.slow(); // A sign-in round trip and two backup runs on a shared machine.
    await holdExportWorker(page);
    await recordBackupPills(page);
    const world = await createSyncWorld({ origin: appOrigin(baseURL) });
    await world.connect(context);
    await openSyncLibrary(page);

    // Signed out, Settings → Sync offers Turn on sync and no backups row.
    const row = page.locator('[data-sync-action="exportPdfBackups"]');
    await page.goto('./#/settings/sync');
    await waitForAppReady(page);
    await expect(page.locator('section[data-sync-settings="off"]')).toBeVisible();
    await expect(row).toHaveCount(0);

    await page.goto('./#/');
    await waitForAppReady(page);
    await signIn(page);
    await expectSyncState(page, 'synced');
    const biology = await seedNotebook(page, 'Biology lecture', { pages: 2 });
    const trip = await seedNotebook(page, 'Trip plans', { pages: 1 });
    await syncUntilSynced(page);

    // Signed in, with B7's exporter registered at boot (compose region B7), the row is there.
    await page.goto('./#/settings/sync');
    await waitForAppReady(page);
    await expect(page.locator('section[data-sync-settings="on"]')).toBeVisible();
    await expect(row).toHaveText('Export PDF backups');

    // Run 1: the first notebook waits in the held export worker; Cancel ends the run and writes nothing.
    const pill = page.getByTestId('export-host-pills').getByTestId('nen-toast-pill');
    await row.click();
    await expect(pill).toContainText('Exporting PDF backups · 0 of 2 notebooks');
    await expect.poll(async () => (await exportHoldState(page)).posted).toBeGreaterThanOrEqual(1);
    await pill.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => backupPills(page)).toContain('warning|0 of 2 PDF backups exported');
    expect(driveBackups(world)).toEqual([]);

    // Run 2: progress per notebook, then both backups in Exports/ (`Exports/<title>.pdf`, B11w §7).
    await releaseExportWorker(page);
    const before = (await backupPills(page)).length;
    await row.click();
    const outcome = async (): Promise<string | null> =>
      (await backupPills(page)).slice(before).find((entry) => !entry.startsWith('neutral|')) ??
      null;
    await expect.poll(outcome, { timeout: 120_000 }).not.toBeNull();
    expect(await outcome()).toBe('success|PDF backups exported');
    const seen = await backupPills(page);
    expect(
      inOrder(seen, [
        'neutral|Exporting PDF backups · 0 of 2 notebooks',
        'warning|0 of 2 PDF backups exported',
        'neutral|Exporting PDF backups · 0 of 2 notebooks',
        'neutral|Exporting PDF backups · 1 of 2 notebooks',
        'success|PDF backups exported',
      ]),
      seen.join('\n'),
    ).toBe(true);

    const backups = driveBackups(world);
    expect(backups.map((file) => [file.name, file.appProperties.nb, file.mimeType])).toEqual([
      ['Biology lecture.pdf', biology.notebookId, 'application/pdf'],
      ['Trip plans.pdf', trip.notebookId, 'application/pdf'],
    ]);
    const root = world.rootFolder(ACCOUNT_A);
    expect(root).not.toBeNull();
    for (const file of backups) {
      const folder = world.liveFiles(ACCOUNT_A).find((f) => f.id === file.parents[0]);
      expect(folder?.name).toBe('Exports');
      expect(folder?.parents ?? []).toContain(root?.id ?? 'no root folder');
    }
    const pages = await Promise.all(
      backups.map(async (file) => (await inspectPdf(file.content)).pages.length),
    );
    expect(pages).toEqual([2, 1]);
    expect(world.escaped).toEqual([]);
  });
});

test.describe('[PDF-3] links and outlines', () => {
  test('[PDF-3] a finger tap on an internal link jumps and offers the way back', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    const { pageIds } = await importFixture(page, 'links.pdf', 3);
    await selectTool(page, 'Pen');
    const link = await pagePoint(page, nth(pageIds, 0), P1, 164, 145);
    await expect(async () => {
      await fingerTapAt(page, link);
      await expect(page.getByRole('button', { name: /3 of 3, page navigator/i })).toBeVisible({
        timeout: 2_000,
      });
    }).toPass({ timeout: 20_000 });
    const back = page.getByRole('button', { name: /Back to page 1/i });
    await expect(back).toBeVisible();
    await back.click();
    await expect(page.getByRole('button', { name: /1 of 3, page navigator/i })).toBeVisible();
  });

  test('[PDF-3] an external link asks before it opens', async ({ page }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    await stubWindowOpen(page);
    const { pageIds } = await importFixture(page, 'links.pdf', 3);
    const link = await pagePoint(page, nth(pageIds, 0), P1, 149, 185);
    const prompt = page.getByRole('dialog', { name: 'Open this link?' });
    await expect(async () => {
      await fingerTapAt(page, link);
      await expect(prompt).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await expect(prompt.getByTestId('pdf-link-label')).toHaveText('example.com');
    await shot(page, testInfo, 'external-link-prompt');
    await prompt.getByRole('button', { name: 'Open link' }).click();
    await expect(prompt).toHaveCount(0);
    expect(
      await page.evaluate(() => (globalThis as unknown as { __opened?: unknown[][] }).__opened),
    ).toEqual([['https://example.com/docs', '_blank', 'noopener,noreferrer']]);
  });

  test('[PDF-3] the Outlines tab jumps to a chapter', async ({ page }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    await importFixture(page, 'links.pdf', 3);
    await page.getByRole('button', { name: /1 of 3, page navigator/i }).click();
    const drawer = page.getByTestId('page-navigator-drawer');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('tab', { name: 'Outlines' }).click();
    await expect(drawer.getByRole('button', { name: /^Section 3\.1/ })).toBeVisible();
    await shot(page, testInfo, 'outlines-tab');
    await drawer.getByRole('button', { name: /^Chapter three/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /3 of 3, page navigator/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Back to page 1/i })).toBeVisible();
  });
});
