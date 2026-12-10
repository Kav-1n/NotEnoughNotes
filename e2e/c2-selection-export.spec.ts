/**
 * C2 Tests: *Share as image* exports the selection as one cropped PNG, SVG or PDF file ([SEL-2], [PDF-2]).
 *
 * Projects: the export, Cancel and axe rows run on chromium-landscape, webkit-landscape and webkit-portrait (the PNG
 * text, too-large and failed rows on chromium-landscape only), and the sheet layout row (`@layout`) runs on
 * webkit-split (507 pt), webkit-1024, webkit-pro13 (1366 pt) and webkit-slim (320 pt). The PNG text row checks C2b's
 * typed text (`e2e/c2b-text-canvas.spec.ts` covers its Copy PNG, drag preview and fidelity).
 *
 * The files are read the way B7's spec reads them: Save to Files is a browser download and Share goes through a
 * `navigator.share` stub (the unit rig's FakeBridge `savedFiles` / `sharedPayloads` do not exist in the app). With
 * `SHOTS=1 NEN_TASK=C2` the export row also writes each exported file at real size next to the on-screen selection.
 */
import { readFileSync } from 'node:fs';
import { expectNoAxeViolations } from './support/axe.ts';
import { openNotebook, strokeCount } from './support/editor.ts';
import {
  expectImageCount,
  imageItems,
  makeImage,
  type ImageItemHook,
  type TestImage,
} from './support/images.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import {
  inspectPdf,
  pageClientBox,
  ptToClient,
  sharedFileNames,
  stubWebShare,
  type PageClientBox,
} from './support/pdf.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { shot } from './support/shot.ts';
import { insertBoxAt, selectTextTool, viewportBox } from './support/text.ts';
import { expect, test, type Locator, type Page, type TestInfo } from './support/test.ts';

const EXPORT_ROWS = ['chromium-landscape', 'webkit-landscape', 'webkit-portrait'] as const;
const CHROMIUM = ['chromium-landscape'] as const;
const LAYOUT_ROWS = ['webkit-split', 'webkit-1024', 'webkit-pro13', 'webkit-slim'] as const;

/** A seeded notebook's page (`DEFAULT_PAGE_SIZE`, A4 in pt). */
const A4 = { w: 595.28, h: 841.89 } as const;
/** `SELECTION_EXPORT_MARGIN_PT` (ruling 6). */
const MARGIN = 12;
/** `MAX_SELECTION_ITEMS` (ruling 10) is 100: 2^7 text boxes pass it. */
const OVER_ITEM_CAP = 128;
const TOO_LARGE =
  'This selection is too large to export at once. Select fewer items and try again.';
const FAILED = 'Couldn’t prepare this export. Try again.';
/** `makeImage`'s fill (its top-left quarter is white). */
const IMAGE_RGB = [0xd9, 0x5a, 0x4e] as const;
const FILE_NAME = /^Geometry notes – \d{4}-\d{2}-\d{2}\.(png|svg|pdf)$/;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

type Format = 'PNG' | 'SVG' | 'PDF';

function onlyOn(testInfo: TestInfo, projects: readonly string[]): void {
  test.skip(
    !projects.includes(testInfo.project.name),
    `C2 runs this row on ${projects.join(', ')}`,
  );
}

/** Client px of a point in page pt (top-left origin); fails unless it lies inside the editor viewport. */
async function pagePoint(page: Page, pageId: string, x: number, y: number): Promise<Point> {
  const holder: { box: PageClientBox | null } = { box: null };
  await expect
    .poll(async () => {
      holder.box = await pageClientBox(page, pageId);
      return (holder.box?.width ?? 0) > 0;
    })
    .toBe(true);
  const box = holder.box;
  if (box === null) throw new Error(`Page ${pageId} is not mounted`);
  const point = ptToClient(box, A4, x, y);
  const vp = await viewportBox(page);
  const inside =
    point.x >= vp.x && point.x <= vp.x + vp.w && point.y >= vp.y && point.y <= vp.y + vp.h;
  expect(
    inside,
    `(${String(x)}, ${String(y)}) pt lands at ${JSON.stringify(point)}, outside the viewport ${JSON.stringify(vp)}`,
  ).toBe(true);
  return point;
}

const SAMPLES_PER_SEGMENT = 12;

/** A pencil stroke (or lasso) through `corners` in page pt, 12 samples per segment. */
async function penThrough(page: Page, pageId: string, corners: readonly Point[]): Promise<void> {
  const vp = await viewportBox(page);
  const client: Point[] = [];
  for (const corner of corners) client.push(await pagePoint(page, pageId, corner.x, corner.y));
  const points: PenStrokePoint[] = [];
  for (let s = 0; s < client.length - 1; s += 1) {
    const a = client[s];
    const b = client[s + 1];
    if (a === undefined || b === undefined) continue;
    for (let i = s === 0 ? 0 : 1; i <= SAMPLES_PER_SEGMENT; i += 1) {
      const f = i / SAMPLES_PER_SEGMENT;
      points.push({
        x: a.x + (b.x - a.x) * f - vp.x,
        y: a.y + (b.y - a.y) * f - vp.y,
        pressure: 0.5,
        delayMs: 8,
      });
    }
  }
  await drawPenStroke(page, page.locator('.viewport'), points, { mode: 'synthetic' });
}

/** The centreline band `drawInk` zigzags through, in page pt. */
const INK_BAND: Rect = { x: 100, y: 112, w: 150, h: 16 };

/** One wavy line of ink from (100, 112) to (250, 128) pt. */
async function drawInk(page: Page, pageId: string): Promise<void> {
  const before = await strokeCount(page);
  const corners: Point[] = [];
  for (let i = 0; i <= 6; i += 1) corners.push({ x: 100 + 25 * i, y: i % 2 === 0 ? 112 : 128 });
  await penThrough(page, pageId, corners);
  await expect.poll(() => strokeCount(page)).toBe(before + 1);
}

/** A text box at (`x`, `y`) pt holding `text`. */
async function typeTextBox(page: Page, pageId: string, at: Point, text: string): Promise<void> {
  await selectTextTool(page);
  const vp = await viewportBox(page);
  const client = await pagePoint(page, pageId, at.x, at.y);
  await insertBoxAt(page, client.x - vp.x, client.y - vp.y);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer')).toContainText(text);
}

/** Insert image, answered with `image`, centred on (`at`) pt. */
async function insertImageAt(
  page: Page,
  pageId: string,
  image: TestImage,
  at: Point,
): Promise<void> {
  const client = await pagePoint(page, pageId, at.x, at.y);
  const chooser = page.waitForEvent('filechooser');
  const done = invokeAction(page, 'image.insert', undefined, 'toolbar', client);
  await (await chooser).setFiles([image]);
  await done;
}

const exportDialog = (page: Page) => page.getByRole('dialog', { name: 'Export & share' });
const exportSheet = (page: Page) => page.getByTestId('export-sheet');
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selection actions' });
const formatRadio = (page: Page, format: Format) =>
  exportDialog(page).getByRole('radio', { name: format, exact: true });
const linesSwitch = (page: Page) =>
  exportDialog(page).getByRole('switch', { name: 'Include paper lines & grid' });

/** Selection bar → More selection actions → Share as image. */
async function openSelectionSheet(page: Page): Promise<void> {
  await bar(page).getByRole('button', { name: 'More selection actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Share as image', exact: true }).click();
  await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
  await expect(exportSheet(page)).toHaveAttribute('data-export-scope', 'selection');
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

/** WebKit's download loses the suggested name (B7's spec): only the extension is checked there. */
function expectFileName(testInfo: TestInfo, name: string, ext: 'png' | 'svg' | 'pdf'): void {
  if (testInfo.project.name.startsWith('webkit')) expect(name).toMatch(new RegExp(`\\.${ext}$`));
  else {
    expect(name).toMatch(FILE_NAME);
    expect(name.endsWith(`.${ext}`)).toBe(true);
  }
}

/**
 * Holds every message the page posts to the export worker until `__exportHold.release()` (B7's spec), so the sheet
 * stays in its preparing phase; `__exportHold.posted` counts the messages.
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

async function exportHoldPosted(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (globalThis as unknown as { __exportHold?: { posted: number } }).__exportHold?.posted ?? 0,
  );
}

async function releaseExportWorker(page: Page): Promise<void> {
  await page.evaluate(() => {
    (globalThis as unknown as { __exportHold?: { release(): void } }).__exportHold?.release();
  });
}

/** The export worker fails every request with an `error` event, as a worker that crashed does. */
async function failExportWorker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    interface WorkerLike {
      postMessage(message: unknown, transfer?: unknown): void;
      dispatchEvent(event: unknown): boolean;
    }
    const g = globalThis as unknown as {
      Worker: new (url: string | URL, options?: unknown) => WorkerLike;
      ErrorEvent: new (type: string, init: { message: string }) => unknown;
      setTimeout(run: () => void, ms: number): unknown;
    };
    const Base = g.Worker;
    class FailingWorker extends Base {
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
        g.setTimeout(() => {
          this.dispatchEvent(
            new g.ErrorEvent('error', { message: 'C2 test: the export worker crashed' }),
          );
        }, 0);
      }
    }
    g.Worker = FailingWorker;
  });
}

/** `cropBox` (`src/features/export/protocol.ts`): the bounds grown by 12 pt, clamped to the page, to 0.1 pt. */
function expectedCrop(bounds: Rect): Rect {
  let x0 = bounds.x - MARGIN;
  let y0 = bounds.y - MARGIN;
  let x1 = bounds.x + bounds.w + MARGIN;
  let y1 = bounds.y + bounds.h + MARGIN;
  const cx0 = Math.max(0, x0);
  const cy0 = Math.max(0, y0);
  const cx1 = Math.min(A4.w, x1);
  const cy1 = Math.min(A4.h, y1);
  if (cx1 > cx0 && cy1 > cy0) [x0, y0, x1, y1] = [cx0, cy0, cx1, cy1];
  const r = (v: number): number => Math.round(v * 10) / 10;
  return { x: r(x0), y: r(y0), w: Math.max(1, r(x1 - x0)), h: Math.max(1, r(y1 - y0)) };
}

function expectClose(actual: readonly number[], wanted: readonly number[], what: string): void {
  expect(actual, what).toHaveLength(wanted.length);
  wanted.forEach((value, i) => {
    const got = actual[i] ?? Number.NaN;
    expect(
      Math.abs(got - value),
      `${what}[${String(i)}]: got ${String(got)}, wanted ${String(value)}`,
    ).toBeLessThanOrEqual(0.051);
  });
}

interface PngProbe {
  readonly width: number;
  readonly height: number;
  /** RGBA at each probed pixel. */
  readonly samples: readonly (readonly number[])[];
  /** Opaque pixels darker than 110 in every channel (ink and text). */
  readonly dark: number;
  /** The same count inside each probed region. */
  readonly darkIn: readonly number[];
}

/** Decodes a PNG in the page, reads the pixels at `points` and counts the dark pixels in `regions` (PNG px). */
async function probePng(
  page: Page,
  png: Buffer,
  points: readonly Point[],
  regions: readonly Rect[] = [],
): Promise<PngProbe> {
  return page.evaluate(
    async ({ b64, at, boxes }) => {
      interface Context2d {
        drawImage(image: unknown, x: number, y: number): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      }
      const g = globalThis as unknown as {
        atob(data: string): string;
        Blob: new (parts: unknown[], options: { type: string }) => unknown;
        createImageBitmap(blob: unknown): Promise<{ width: number; height: number; close(): void }>;
        document: {
          createElement(tag: 'canvas'): {
            width: number;
            height: number;
            getContext(kind: '2d', options: { willReadFrequently: boolean }): Context2d | null;
          };
        };
      };
      const bytes = Uint8Array.from(g.atob(b64), (ch) => ch.charCodeAt(0));
      const bitmap = await g.createImageBitmap(new g.Blob([bytes], { type: 'image/png' }));
      const canvas = g.document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx === null) throw new Error('no 2D canvas');
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const isDark = (o: number): boolean =>
        (data[o + 3] ?? 0) > 200 &&
        (data[o] ?? 255) < 110 &&
        (data[o + 1] ?? 255) < 110 &&
        (data[o + 2] ?? 255) < 110;
      let dark = 0;
      for (let o = 0; o < data.length; o += 4) if (isDark(o)) dark += 1;
      const darkIn = boxes.map((r) => {
        let n = 0;
        const x1 = Math.min(canvas.width, Math.ceil(r.x + r.w));
        const y1 = Math.min(canvas.height, Math.ceil(r.y + r.h));
        for (let y = Math.max(0, Math.floor(r.y)); y < y1; y += 1) {
          for (let x = Math.max(0, Math.floor(r.x)); x < x1; x += 1) {
            if (isDark((y * canvas.width + x) * 4)) n += 1;
          }
        }
        return n;
      });
      const samples = at.map((p) => {
        const x = Math.min(canvas.width - 1, Math.max(0, Math.round(p.x)));
        const y = Math.min(canvas.height - 1, Math.max(0, Math.round(p.y)));
        const o = (y * canvas.width + x) * 4;
        return [data[o] ?? 0, data[o + 1] ?? 0, data[o + 2] ?? 0, data[o + 3] ?? 0];
      });
      return { width: canvas.width, height: canvas.height, samples, dark, darkIn };
    },
    { b64: png.toString('base64'), at: points, boxes: regions },
  );
}

/** A rect in page pt as PNG px: the selection PNG is the crop at 2x. */
const inPng = (crop: Rect, r: Rect): Rect => ({
  x: (r.x - crop.x) * 2,
  y: (r.y - crop.y) * 2,
  w: r.w * 2,
  h: r.h * 2,
});

/** Where the text box holding `text` draws its glyphs on screen (the union of its text nodes' boxes), in page pt. */
async function textRect(page: Page, pageId: string, text: string): Promise<Rect> {
  const box = await pageClientBox(page, pageId);
  if (box === null) throw new Error(`Page ${pageId} is not mounted`);
  const client = await page.evaluate((wanted) => {
    interface ClientRect {
      readonly left: number;
      readonly top: number;
      readonly right: number;
      readonly bottom: number;
    }
    interface NodeLike {
      readonly textContent: string | null;
    }
    const doc = (
      globalThis as unknown as {
        document: {
          querySelectorAll(selector: string): ArrayLike<NodeLike>;
          createTreeWalker(root: NodeLike, whatToShow: number): { nextNode(): NodeLike | null };
          createRange(): {
            selectNodeContents(node: NodeLike): void;
            getBoundingClientRect(): ClientRect;
          };
        };
      }
    ).document;
    const hosts = Array.from(doc.querySelectorAll('.text-layer [data-item-id]'));
    const host = hosts.find((el) => (el.textContent ?? '').includes(wanted));
    if (host === undefined) return null;
    let union: ClientRect | null = null;
    // NodeFilter.SHOW_TEXT
    const walker = doc.createTreeWalker(host, 4);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if ((node.textContent ?? '').trim() === '') continue;
      const range = doc.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.right <= r.left || r.bottom <= r.top) continue;
      union =
        union === null
          ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
          : {
              left: Math.min(union.left, r.left),
              top: Math.min(union.top, r.top),
              right: Math.max(union.right, r.right),
              bottom: Math.max(union.bottom, r.bottom),
            };
    }
    return union;
  }, text);
  if (client === null) throw new Error(`No text box on screen holds "${text}"`);
  const sx = A4.w / box.width;
  const sy = A4.h / box.height;
  return {
    x: (client.left - box.left) * sx,
    y: (client.top - box.top) * sy,
    w: (client.right - client.left) * sx,
    h: (client.bottom - client.top) * sy,
  };
}

interface SvgSummary {
  readonly root: string;
  readonly errors: number;
  readonly viewBox: string;
  readonly width: string;
  readonly height: string;
  readonly text: string;
  readonly paths: number;
  readonly images: readonly string[];
  readonly scripts: number;
  readonly foreignObjects: number;
}

/** Parses an SVG file with the page's `DOMParser` (`image/svg+xml`), as a viewer does. */
async function parseSvg(page: Page, svg: string): Promise<SvgSummary> {
  return page.evaluate((source) => {
    interface ElementLike {
      readonly localName: string;
      readonly textContent: string | null;
      getAttribute(name: string): string | null;
    }
    interface DocumentLike {
      readonly documentElement: ElementLike;
      getElementsByTagName(name: string): ArrayLike<ElementLike>;
    }
    const g = globalThis as unknown as {
      DOMParser: new () => { parseFromString(text: string, type: string): DocumentLike };
    };
    const doc = new g.DOMParser().parseFromString(source, 'image/svg+xml');
    const root = doc.documentElement;
    const all = (name: string): ElementLike[] => Array.from(doc.getElementsByTagName(name));
    return {
      root: root.localName,
      errors: all('parsererror').length,
      viewBox: root.getAttribute('viewBox') ?? '',
      width: root.getAttribute('width') ?? '',
      height: root.getAttribute('height') ?? '',
      text: all('text')
        .map((el) => el.textContent ?? '')
        .join(' '),
      paths: all('path').length,
      images: all('image').map((el) => el.getAttribute('href') ?? ''),
      scripts: all('script').length,
      foreignObjects: all('foreignObject').length,
    };
  }, svg);
}

const normalised = (text: string): string => text.replace(/\s+/g, ' ');

/** Page 1 of a PDF rendered by pdf.js (Node legacy build) at 2×, as a PNG. */
async function renderPdfPage(bytes: Uint8Array): Promise<Buffer> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
    disableFontFace: true,
  });
  try {
    const doc = await task.promise;
    const pdfPage = await doc.getPage(1);
    const viewport = pdfPage.getViewport({ scale: 2 });
    // Node's canvas factory (`@napi-rs/canvas`, pdfjs-dist's optional dependency) draws the page.
    const factory = (
      doc as unknown as {
        canvasFactory: {
          create(w: number, h: number): { canvas: { toBuffer(type: 'image/png'): Buffer } };
        };
      }
    ).canvasFactory;
    const entry = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await pdfPage.render({ canvas: entry.canvas, viewport }).promise;
    return entry.canvas.toBuffer('image/png');
  } finally {
    await task.destroy();
  }
}

/** A screenshot of the crop box on screen (selection cleared, sheet closed). */
async function screenCrop(page: Page, pageId: string, crop: Rect): Promise<Buffer> {
  const box = await pageClientBox(page, pageId);
  if (box === null) throw new Error(`Page ${pageId} is not mounted`);
  const a = ptToClient(box, A4, crop.x, crop.y);
  const b = ptToClient(box, A4, crop.x + crop.w, crop.y + crop.h);
  return page.screenshot({ clip: { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y } });
}

/** With `SHOTS=1`: the on-screen selection next to an exported file, both at the crop's real size in pt. */
async function compareShot(
  page: Page,
  testInfo: TestInfo,
  name: string,
  label: string,
  screen: Buffer,
  exported: { readonly mime: string; readonly bytes: Buffer },
  crop: Rect,
): Promise<void> {
  if (process.env.SHOTS !== '1') return;
  const viewer = await page.context().newPage();
  try {
    const size = `width:${String(crop.w)}pt;height:${String(crop.h)}pt`;
    const figure = (caption: string, mime: string, bytes: Buffer): string =>
      `<figure style="margin:0"><figcaption style="margin:0 0 8px">${caption}</figcaption>` +
      `<img alt="" style="${size};display:block;outline:1px solid #9373D1" ` +
      `src="data:${mime};base64,${bytes.toString('base64')}"></figure>`;
    await viewer.setContent(
      '<!doctype html><html><body style="margin:0;padding:24px;background:#E9E7F0;color:#222129;' +
        'font:15px -apple-system,system-ui,sans-serif;display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start">' +
        figure('On screen', 'image/png', screen) +
        figure(label, exported.mime, exported.bytes) +
        '</body></html>',
    );
    await viewer.waitForFunction(() => {
      const doc = (
        globalThis as unknown as {
          document: { images: ArrayLike<{ complete: boolean; naturalWidth: number }> };
        }
      ).document;
      return Array.from(doc.images).every((img) => img.complete && img.naturalWidth > 0);
    });
    // C2 review nit 3: WebKit captured a blank "On screen" panel, so wait until every image is decoded as well.
    await viewer.evaluate(async () => {
      const doc = (
        globalThis as unknown as {
          document: { images: ArrayLike<{ decode: () => Promise<void> }> };
        }
      ).document;
      await Promise.all(Array.from(doc.images).map((img) => img.decode()));
    });
    await shot(viewer, testInfo, name);
  } finally {
    await viewer.close();
  }
}

interface Lassoed {
  readonly pageId: string;
  readonly image: ImageItemHook;
  /** The crop the export should use: the selection bounds plus the 12 pt margin. */
  readonly crop: Rect;
}

/** Ink, a text box ('Selected words') and an image on page 1, all taken by one lasso. */
async function lassoInkTextAndImage(page: Page): Promise<Lassoed> {
  const { pageIds } = await openNotebook(page, 1);
  const pageId = pageIds[0];
  if (pageId === undefined) throw new Error('The notebook has no page');
  await drawInk(page, pageId);
  await typeTextBox(page, pageId, { x: 100, y: 172 }, 'Selected words');
  await insertImageAt(page, pageId, await makeImage(page, { width: 160, height: 120 }), {
    x: 380,
    y: 190,
  });
  await expectImageCount(page, 1);
  const [image] = await imageItems(page);
  if (image === undefined) throw new Error('The image was not inserted');

  expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
  await penThrough(page, pageId, [
    { x: 70, y: 85 },
    { x: 490, y: 85 },
    { x: 490, y: 285 },
    { x: 70, y: 285 },
    { x: 70, y: 88 },
  ]);
  await expect
    .poll(async () => {
      const snap = await selectionSnapshot(page);
      return [snap.strokeIds.length, snap.itemIds.length];
    })
    .toEqual([1, 2]);
  const bounds = (await selectionSnapshot(page)).bounds;
  if (bounds === null) throw new Error('The selection has no bounds');
  const crop = expectedCrop(bounds);
  // The selection sits well inside the page, so the crop is the bounds plus the 12 pt margin on every side.
  expect(crop.x).toBeCloseTo(bounds.x - MARGIN, 0);
  expect(crop.w).toBeCloseTo(bounds.w + 2 * MARGIN, 0);
  process.stdout.write(
    `[C2] selection bounds ${JSON.stringify(bounds)}, crop ${JSON.stringify(crop)}\n`,
  );
  return { pageId, image, crop };
}

/** One stroke on page 1, selected with Select all. */
async function inkAndSelectAll(page: Page): Promise<string> {
  const { pageIds } = await openNotebook(page, 1);
  const pageId = pageIds[0];
  if (pageId === undefined) throw new Error('The notebook has no page');
  await drawInk(page, pageId);
  expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
  await expect.poll(async () => (await selectionSnapshot(page)).strokeIds.length).toBe(1);
  await expect(bar(page)).toBeVisible();
  return pageId;
}

test.describe('[SEL-2][PDF-2] Share as image', () => {
  test('[SEL-2][PDF-2] lasso ink, text and an image, then Share as image exports a cropped PNG, SVG and PDF', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, EXPORT_ROWS);
    await stubWebShare(page);
    const { pageId, image, crop } = await lassoInkTextAndImage(page);

    await openSelectionSheet(page);
    const dialog = exportDialog(page);
    await expect(dialog).toContainText('Selected items');
    // PNG is preselected (ruling 3) and has no Appearance (ruling 4); paper lines start off (ruling 5); no range.
    await expect(formatRadio(page, 'PNG')).toBeChecked();
    await expect(dialog.getByRole('radio')).toHaveCount(3);
    await expect(dialog.getByRole('radio', { name: /^As shown/ })).toHaveCount(0);
    await expect(linesSwitch(page)).not.toBeChecked();
    await expect(dialog.getByRole('radio', { name: 'Custom' })).toHaveCount(0);

    // PNG: Share hands one file to the share sheet, Save writes it.
    await prepareExport(page);
    await dialog.getByRole('button', { name: 'Share…' }).click();
    const shared = await sharedFileNames(page);
    expect(shared).toHaveLength(1);
    expect(shared[0]).toHaveLength(1);
    expect(shared[0]?.[0] ?? '').toMatch(FILE_NAME);
    expect(shared[0]?.[0] ?? '').toMatch(/\.png$/);
    const png = await saveExport(page);
    expectFileName(testInfo, png.name, 'png');
    expect([...png.bytes.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
    const pngSize = { w: png.bytes.readUInt32BE(16), h: png.bytes.readUInt32BE(20) };
    expect(pngSize).toEqual({ w: Math.round(crop.w * 2), h: Math.round(crop.h * 2) });
    const imageFrame = inPng(crop, image.frame);
    const imageCentre = { x: imageFrame.x + imageFrame.w / 2, y: imageFrame.y + imageFrame.h / 2 };
    const probe = await probePng(page, png.bytes, [imageCentre, { x: 3, y: 3 }]);
    expect([probe.width, probe.height]).toEqual([pngSize.w, pngSize.h]);
    const [atImage, atCorner] = probe.samples;
    IMAGE_RGB.forEach((value, i) => {
      expect(
        Math.abs((atImage?.[i] ?? 0) - value),
        `image pixel ${JSON.stringify(atImage)}`,
      ).toBeLessThanOrEqual(30);
    });
    // The print look: white paper in the margin, dark ink and text.
    expect(atCorner).toEqual([255, 255, 255, 255]);
    expect(probe.dark).toBeGreaterThan(50);

    // SVG: Appearance appears (As shown by default); the viewBox is the crop, fonts are embedded, nothing is fetched.
    await formatRadio(page, 'SVG').click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
    await expect(dialog.getByRole('radio', { name: /^As shown/ })).toBeChecked();
    await prepareExport(page);
    const svgFile = await saveExport(page);
    expectFileName(testInfo, svgFile.name, 'svg');
    const svg = svgFile.bytes.toString('utf8');
    const parsed = await parseSvg(page, svg);
    expect(parsed.root).toBe('svg');
    expect(parsed.errors).toBe(0);
    expectClose(
      parsed.viewBox.split(/\s+/).map(Number),
      [crop.x, crop.y, crop.w, crop.h],
      'viewBox',
    );
    expect(parsed.width).toMatch(/pt$/);
    expect(parsed.height).toMatch(/pt$/);
    expectClose([parseFloat(parsed.width), parseFloat(parsed.height)], [crop.w, crop.h], 'size');
    expect(normalised(parsed.text)).toContain('Selected words');
    expect(parsed.paths).toBeGreaterThanOrEqual(1);
    expect(parsed.images).toHaveLength(1);
    expect(parsed.images[0] ?? '').toMatch(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+=*$/);
    expect(parsed.scripts).toBe(0);
    expect(parsed.foreignObjects).toBe(0);
    const faces = svg.match(/@font-face\{[^}]*\}/g) ?? [];
    expect(faces.length).toBeGreaterThanOrEqual(1);
    for (const face of faces) {
      expect(face).toMatch(/src:url\("data:font\/woff;base64,[A-Za-z0-9+/]+=*"\) format\("woff"\)/);
    }
    const refs = [
      ...[...svg.matchAll(/\s(?:href|xlink:href|src)="([^"]*)"/g)].map((m) => m[1] ?? ''),
      ...[...svg.matchAll(/url\(\s*["']?([^"')\s]+)/g)].map((m) => m[1] ?? ''),
    ];
    expect(refs.length).toBeGreaterThanOrEqual(2);
    expect(refs.filter((ref) => !ref.startsWith('data:') && !ref.startsWith('#'))).toEqual([]);
    expect(svg).not.toMatch(/<script|<foreignObject|\son[a-z]+\s*=/i);

    // PDF: one page the size of the crop, vector ink, selectable text and the image.
    await formatRadio(page, 'PDF').click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
    await prepareExport(page);
    const pdf = await saveExport(page);
    expectFileName(testInfo, pdf.name, 'pdf');
    const summary = await inspectPdf(pdf.bytes);
    expect(summary.pages).toHaveLength(1);
    const [only] = summary.pages;
    expectClose([only?.width ?? 0, only?.height ?? 0], [crop.w, crop.h], 'page size');
    expect(normalised(only?.text ?? '')).toContain('Selected words');
    expect(only?.paths ?? 0).toBeGreaterThanOrEqual(1);
    expect(only?.images).toBe(1);
    process.stdout.write(
      `[C2] PNG ${String(png.bytes.length)} B (${String(pngSize.w)}×${String(pngSize.h)} px), SVG ${String(svgFile.bytes.length)} B, PDF ${String(pdf.bytes.length)} B\n`,
    );

    // Each file at real size next to what the selection looks like on screen.
    await page.keyboard.press('Escape');
    await expect(exportDialog(page)).toHaveCount(0);
    expect(await invokeAction(page, 'selection.clear')).toBe(true);
    await expect(bar(page)).toHaveCount(0);
    if (process.env.SHOTS === '1') {
      await settleTransitions(page);
      const screen = await screenCrop(page, pageId, crop);
      await compareShot(
        page,
        testInfo,
        'compare-png',
        'PNG export at real size',
        screen,
        {
          mime: 'image/png',
          bytes: png.bytes,
        },
        crop,
      );
      await compareShot(
        page,
        testInfo,
        'compare-svg',
        'SVG export at real size',
        screen,
        {
          mime: 'image/svg+xml',
          bytes: svgFile.bytes,
        },
        crop,
      );
      await compareShot(
        page,
        testInfo,
        'compare-pdf',
        'PDF export (pdf.js) at real size',
        screen,
        {
          mime: 'image/png',
          bytes: await renderPdfPage(pdf.bytes),
        },
        crop,
      );
    }
  });

  test('[SEL-2] the selection PNG carries its typed text', async ({ page }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    const { pageId, image, crop } = await lassoInkTextAndImage(page);
    const text = await textRect(page, pageId, 'Selected words');
    // The typed line sits below the ink and left of the image, so only the text itself can darken its box.
    expect(text.y, `text ${JSON.stringify(text)}`).toBeGreaterThan(INK_BAND.y + INK_BAND.h + 4);
    expect(text.x + text.w, `text ${JSON.stringify(text)}`).toBeLessThan(image.frame.x);

    await openSelectionSheet(page);
    await expect(formatRadio(page, 'PNG')).toBeChecked();
    await prepareExport(page);
    const png = await saveExport(page);
    const textBox = inPng(crop, text);
    const probe = await probePng(page, png.bytes, [], [inPng(crop, INK_BAND), textBox]);
    expect(
      textBox.x >= 0 &&
        textBox.y >= 0 &&
        textBox.x + textBox.w <= probe.width &&
        textBox.y + textBox.h <= probe.height,
      `text ${JSON.stringify(textBox)} inside the ${String(probe.width)}×${String(probe.height)} PNG`,
    ).toBe(true);
    // The control: the same count finds the ink, so the PNG is drawn and the probe works.
    expect(probe.darkIn[0] ?? 0, 'dark pixels on the ink').toBeGreaterThan(20);

    // The text kind is DOM-layer: `renderSelection` (src/engine/core/engine.ts) draws it through the kind's
    // `flatRender` (C2b, src/features/text/flat.ts) after its fonts load.
    expect(
      probe.darkIn[1] ?? 0,
      `dark pixels where 'Selected words' sits ${JSON.stringify(textBox)}`,
    ).toBeGreaterThan(20);
  });

  test('[PDF-2] Cancel stops a selection export and keeps its choices', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, EXPORT_ROWS);
    await holdExportWorker(page);
    await inkAndSelectAll(page);
    const crop = expectedCrop((await selectionSnapshot(page)).bounds ?? { x: 0, y: 0, w: 0, h: 0 });
    await openSelectionSheet(page);
    const dialog = exportDialog(page);
    await formatRadio(page, 'SVG').click();
    await dialog.getByRole('radio', { name: /^Print-friendly/ }).click();
    await linesSwitch(page).click();
    await dialog.getByRole('button', { name: 'Prepare export' }).click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'preparing');
    await expect.poll(() => exportHoldPosted(page)).toBeGreaterThanOrEqual(1);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
    await expect(formatRadio(page, 'SVG')).toBeChecked();
    await expect(dialog.getByRole('radio', { name: /^Print-friendly/ })).toBeChecked();
    await expect(linesSwitch(page)).toBeChecked();

    await releaseExportWorker(page);
    await prepareExport(page);
    const saved = await saveExport(page);
    const parsed = await parseSvg(page, saved.bytes.toString('utf8'));
    expect(parsed.errors).toBe(0);
    expectClose(
      parsed.viewBox.split(/\s+/).map(Number),
      [crop.x, crop.y, crop.w, crop.h],
      'viewBox',
    );
  });

  test('[SEL-2] a selection over the item cap says it is too large', async ({ page }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    const { pageIds } = await openNotebook(page, 1);
    const pageId = pageIds[0];
    if (pageId === undefined) throw new Error('The notebook has no page');
    await typeTextBox(page, pageId, { x: 80, y: 120 }, 'Copy me');
    // 1 → 128 text boxes: duplicate everything seven times.
    for (let count = 1; count < OVER_ITEM_CAP; count *= 2) {
      expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
      await expect.poll(async () => (await selectionSnapshot(page)).itemIds.length).toBe(count);
      expect(await invokeAction(page, 'edit.duplicate')).toBe(true);
    }
    expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
    await expect
      .poll(async () => (await selectionSnapshot(page)).itemIds.length, { timeout: 30_000 })
      .toBe(OVER_ITEM_CAP);
    await openSelectionSheet(page);
    await exportDialog(page).getByRole('button', { name: 'Prepare export' }).click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'failed');
    await expect(exportDialog(page).getByRole('alert')).toHaveText(TOO_LARGE);
    await expect(exportDialog(page).getByRole('button', { name: 'Prepare export' })).toBeVisible();
    await settleTransitions(page);
    await shot(page, testInfo, 'too-large-light');
    await setColorScheme(page, 'dark');
    await settleTransitions(page);
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'too-large-dark');
  });

  test('[PDF-2] a failed selection export says so and PNG still works', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    await failExportWorker(page);
    await inkAndSelectAll(page);
    await openSelectionSheet(page);
    await formatRadio(page, 'SVG').click();
    await exportDialog(page).getByRole('button', { name: 'Prepare export' }).click();
    await expect(exportSheet(page)).toHaveAttribute('data-phase', 'failed');
    await expect(exportDialog(page).getByRole('alert')).toHaveText(FAILED);
    await settleTransitions(page);
    await shot(page, testInfo, 'failed-light');
    await setColorScheme(page, 'dark');
    await settleTransitions(page);
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'failed-dark');

    // The PNG never reaches the worker: it still exports.
    await formatRadio(page, 'PNG').click();
    await prepareExport(page);
    const png = await saveExport(page);
    expect([...png.bytes.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
  });

  test('[SEL-2][PDF-2] the selection Export sheet passes axe in light and dark', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, EXPORT_ROWS);
    // Safari on iPad has Web Share, so the ready card shows Share… next to Save to Files.
    await stubWebShare(page);
    await inkAndSelectAll(page);
    await openSelectionSheet(page);
    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(page, scheme);
      for (const format of ['PNG', 'SVG', 'PDF'] as const) {
        await formatRadio(page, format).click();
        await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
        await settleTransitions(page);
        await expectNoAxeViolations(page);
        await shot(page, testInfo, `sheet-${format.toLowerCase()}-${scheme}`);
      }
      await prepareExport(page);
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await shot(page, testInfo, `ready-${scheme}`);
    }
  });

  test('[SEL-2][PDF-2] @layout @layout-only the selection Export sheet fits Split View, 320, 1024 and 1366 pt', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, LAYOUT_ROWS);
    // Safari on iPad has Web Share, so the ready card shows Share… next to Save to Files.
    await stubWebShare(page);
    await inkAndSelectAll(page);
    await openSelectionSheet(page);
    const dialog = exportDialog(page);
    const viewport = page.viewportSize() ?? { width: 0, height: 0 };
    /** Scrolled into view, `target` lies inside the viewport and is at least 44 × 44 pt. */
    const fits = async (what: string, target: Locator): Promise<void> => {
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      expect(box, `${what} is laid out`).not.toBeNull();
      if (box === null) return;
      expect(box.x, what).toBeGreaterThanOrEqual(0);
      expect(box.y, what).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, what).toBeLessThanOrEqual(viewport.width + 0.5);
      expect(box.y + box.height, what).toBeLessThanOrEqual(viewport.height + 0.5);
      expect(box.height, what).toBeGreaterThanOrEqual(44);
      expect(box.width, what).toBeGreaterThanOrEqual(44);
    };
    const dialogBox = await dialog.boundingBox();
    expect(dialogBox?.width ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(viewport.width);
    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(page, scheme);
      for (const format of ['PNG', 'SVG', 'PDF'] as const) {
        await formatRadio(page, format).click();
        await expect(exportSheet(page)).toHaveAttribute('data-phase', 'choose');
        for (const each of ['PNG', 'SVG', 'PDF'] as const) {
          await fits(`${each} radio`, formatRadio(page, each));
        }
        await fits('Prepare export', dialog.getByRole('button', { name: 'Prepare export' }));
        await settleTransitions(page);
        await expectNoAxeViolations(page);
        await shot(page, testInfo, `sheet-${format.toLowerCase()}-${scheme}`);
      }
      await prepareExport(page);
      await fits('Save to Files', dialog.getByRole('button', { name: 'Save to Files' }));
      await fits('Share…', dialog.getByRole('button', { name: 'Share…' }));
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await shot(page, testInfo, `ready-${scheme}`);
    }
  });
});
