import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
} from '@cantoo/pdf-lib';
import { waitForEditorReady } from './settle.ts';
import { expect, waitForAppReady, type Page } from './test.ts';

/** B7's PDF fixtures (`e2e/fixtures/pdf/generate.mjs`). */
export const PDF_FIXTURES = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'fixtures',
  'pdf',
);

/** `locked.pdf`'s user password (the fixture is generated, never a real secret). */
export const LOCKED_PASSWORD = 'nen-pass-1234';

export function pdfFixture(name: string): string {
  return path.join(PDF_FIXTURES, name);
}

export function pdfFixtureBytes(name: string): Buffer {
  return readFileSync(pdfFixture(name));
}

export async function openLibrary(page: Page): Promise<void> {
  await page.goto('./#/');
  await waitForAppReady(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

interface PixelCanvas {
  width: number;
  height: number;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  getContext(type: '2d'): {
    getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> };
  } | null;
}

/** Starts recording, in the page, when a file input changes and when base tiles first show dark pixels. */
export async function armFirstPaintClock(page: Page): Promise<void> {
  await page.evaluate(() => {
    interface ClockWindow {
      __pdfClock?: { picked: number | null; painted: number | null };
      document: {
        addEventListener(
          type: string,
          fn: (event: { target: unknown }) => void,
          capture: boolean,
        ): void;
        querySelectorAll(selector: string): Iterable<PixelCanvas>;
      };
      requestAnimationFrame(fn: () => void): number;
    }
    const w = globalThis as unknown as ClockWindow;
    const clock = { picked: null as number | null, painted: null as number | null };
    w.__pdfClock = clock;
    const darkTile = (): boolean => {
      for (const canvas of w.document.querySelectorAll('.viewport canvas.base')) {
        if (canvas.width === 0 || canvas.height === 0) continue;
        const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
        if (data === undefined) continue;
        for (let p = 0; p < data.length; p += 16) {
          if ((data[p + 3] ?? 0) > 200 && (data[p] ?? 255) < 60 && (data[p + 1] ?? 255) < 60) {
            return true;
          }
        }
      }
      return false;
    };
    w.document.addEventListener(
      'change',
      (event) => {
        const target = event.target as { type?: string } | null;
        if (target?.type === 'file' && clock.picked === null) {
          clock.picked = performance.now();
          const tick = (): void => {
            if (darkTile()) {
              clock.painted = performance.now();
              return;
            }
            w.requestAnimationFrame(tick);
          };
          w.requestAnimationFrame(tick);
        }
      },
      true,
    );
  });
}

/** Milliseconds from the file pick to the first dark pixels on a base tile, once both happened. */
export async function firstPaintMs(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const clock = (
      globalThis as unknown as { __pdfClock?: { picked: number | null; painted: number | null } }
    ).__pdfClock;
    if (clock?.picked == null || clock.painted == null) return null;
    return clock.painted - clock.picked;
  });
}

/** Library → New → Import PDF → the file chooser. Resolves once the files are set. */
export async function importPdfFromLibrary(page: Page, ...names: string[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Import PDF' }).click();
  await (await chooser).setFiles(names.map(pdfFixture));
}

/** Waits for the editor of a freshly imported notebook; returns its id. */
export async function waitForImportedEditor(page: Page): Promise<string> {
  await page.waitForURL(/#\/n\//, { timeout: 30_000 });
  await waitForEditorReady(page, 30_000);
  const hash = await page.evaluate(
    () => (globalThis as unknown as { location: { hash: string } }).location.hash,
  );
  const match = /#\/n\/([^/?]+)/.exec(hash);
  if (match?.[1] === undefined) throw new Error(`Not an editor route: ${hash}`);
  return decodeURIComponent(match[1]);
}

export interface ClientBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly count: number;
}

/**
 * Client-space bounding box of the dark pixels (r, g and b under `threshold`) the base tiles show, or null. Scans
 * every `step` device pixels.
 */
export async function darkPixelBox(
  page: Page,
  options: { threshold?: number; step?: number } = {},
): Promise<ClientBox | null> {
  return page.evaluate(
    ({ threshold, step }) => {
      const doc = (
        globalThis as unknown as {
          document: { querySelectorAll(selector: string): Iterable<PixelCanvas> };
        }
      ).document;
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      let count = 0;
      for (const canvas of doc.querySelectorAll('.viewport canvas.base')) {
        if (canvas.width === 0 || canvas.height === 0) continue;
        const rect = canvas.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
        if (data === undefined) continue;
        const sx = rect.width / canvas.width;
        const sy = rect.height / canvas.height;
        for (let y = 0; y < canvas.height; y += step) {
          for (let x = 0; x < canvas.width; x += step) {
            const p = (y * canvas.width + x) * 4;
            if ((data[p + 3] ?? 0) < 200) continue;
            if ((data[p] ?? 255) >= threshold || (data[p + 1] ?? 255) >= threshold) continue;
            if ((data[p + 2] ?? 255) >= threshold) continue;
            count += 1;
            const cx = rect.left + x * sx;
            const cy = rect.top + y * sy;
            if (cx < left) left = cx;
            if (cy < top) top = cy;
            if (cx > right) right = cx;
            if (cy > bottom) bottom = cy;
          }
        }
      }
      return count === 0 ? null : { left, top, right, bottom, count };
    },
    { threshold: options.threshold ?? 60, step: options.step ?? 2 },
  );
}

export interface PageClientBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The client box of the engine's page element for `pageId` (null when it is not mounted). */
export async function pageClientBox(page: Page, pageId: string): Promise<PageClientBox | null> {
  return page.evaluate((id) => {
    const doc = (
      globalThis as unknown as {
        document: {
          querySelector(selector: string): {
            getBoundingClientRect(): { left: number; top: number; width: number; height: number };
          } | null;
        };
      }
    ).document;
    const el = doc.querySelector(`.viewport .page[data-page-id="${id}"]`);
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }, pageId);
}

/** A point given in page pt (top-left origin) on a page `sizePt` wide and tall, in client px. */
export function ptToClient(
  box: PageClientBox,
  sizePt: { readonly w: number; readonly h: number },
  x: number,
  y: number,
): { x: number; y: number } {
  return { x: box.left + (x * box.width) / sizePt.w, y: box.top + (y * box.height) / sizePt.h };
}

export type Rgba = readonly [number, number, number, number];

/** What the base tiles show at a client point (`__nen.editor.probe`), or null where no base tile is. */
export async function baseRgbaAt(page: Page, x: number, y: number): Promise<Rgba | null> {
  return page.evaluate(
    ({ px, py }) => {
      const hooks = (
        globalThis as unknown as {
          __nen?: {
            editor?: {
              probe(
                x: number,
                y: number,
              ): {
                layers: readonly {
                  layer: string;
                  rgba: readonly [number, number, number, number];
                }[];
              };
            };
          };
        }
      ).__nen;
      const layers = hooks?.editor?.probe(px, py).layers ?? [];
      return layers.find((l) => l.layer === 'base')?.rgba ?? null;
    },
    { px: x, py: y },
  );
}

export interface BaseRow {
  /** The lowest canvas px per client px among the tiles read (the device pixel ratio once tiles are current). */
  readonly scale: number;
  /** The red channel, one sample per device pixel, left to right. */
  readonly reds: readonly number[];
}

/**
 * The red channel across `[x0, x1)` client px at client `y`, one sample per device pixel, each read from the
 * sharpest base tile (most canvas px per client px) that covers it, so tiles of an older zoom still placed under the
 * current ones never mix in.
 */
export async function baseRow(page: Page, x0: number, x1: number, y: number): Promise<BaseRow> {
  return page.evaluate(
    ({ ax, bx, cy }) => {
      const g = globalThis as unknown as {
        devicePixelRatio: number;
        document: { querySelectorAll(selector: string): Iterable<PixelCanvas> };
      };
      const tiles: {
        canvas: PixelCanvas;
        rect: { left: number; top: number; width: number; height: number };
      }[] = [];
      for (const canvas of g.document.querySelectorAll('.viewport canvas.base')) {
        const rect = canvas.getBoundingClientRect();
        if (
          rect.width === 0 ||
          canvas.width === 0 ||
          cy < rect.top ||
          cy >= rect.top + rect.height
        ) {
          continue;
        }
        tiles.push({ canvas, rect });
      }
      const step = 1 / g.devicePixelRatio;
      const reds: number[] = [];
      let scale = Infinity;
      for (let x = ax; x < bx; x += step) {
        let best: (typeof tiles)[number] | null = null;
        let bestScale = 0;
        for (const tile of tiles) {
          if (x < tile.rect.left || x >= tile.rect.left + tile.rect.width) continue;
          const s = tile.canvas.width / tile.rect.width;
          if (s > bestScale) {
            best = tile;
            bestScale = s;
          }
        }
        if (best === null) continue;
        const px = Math.min(best.canvas.width - 1, Math.floor((x - best.rect.left) * bestScale));
        const py = Math.min(
          best.canvas.height - 1,
          Math.floor(((cy - best.rect.top) * best.canvas.height) / best.rect.height),
        );
        const data = best.canvas.getContext('2d')?.getImageData(px, py, 1, 1).data;
        if (data === undefined) continue;
        reds.push(data[0] ?? 0);
        scale = Math.min(scale, bestScale);
      }
      return { scale: reds.length === 0 ? 0 : scale, reds };
    },
    { ax: x0, bx: x1, cy: y },
  );
}

export interface NotebookSummary {
  readonly notebookId: string;
  readonly title: string;
  readonly pageIds: readonly string[];
  readonly strokes: number;
}

/** Every notebook the app's services hold (`__nen.services.snapshot()`). */
export async function notebookSummaries(page: Page): Promise<NotebookSummary[]> {
  return page.evaluate(async () => {
    const hooks = (
      globalThis as unknown as {
        __nen?: {
          services?: {
            snapshot(): Promise<{
              notebooks: readonly {
                notebookId: string;
                title: string;
                pages: readonly { pageId: string; strokeIds: readonly string[] }[];
              }[];
            }>;
          };
        };
      }
    ).__nen;
    if (hooks?.services === undefined) throw new Error('Missing services hooks');
    const snap = await hooks.services.snapshot();
    return snap.notebooks.map((n) => ({
      notebookId: n.notebookId,
      title: n.title,
      pageIds: n.pages.map((p) => p.pageId),
      strokes: n.pages.reduce((sum, p) => sum + p.strokeIds.length, 0),
    }));
  });
}

/** Records the `nen-derived` hints (B7 item 5) the page posts from now on. */
export async function listenDerived(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = globalThis as unknown as {
      __derived?: unknown[];
      BroadcastChannel: new (name: string) => {
        onmessage: ((e: { data: unknown }) => void) | null;
      };
    };
    const seen: unknown[] = [];
    w.__derived = seen;
    const channel = new w.BroadcastChannel('nen-derived');
    channel.onmessage = (event) => {
      seen.push(event.data);
    };
  });
}

/** The `{ type: 'pdfText', pageIndex }` hints seen since `listenDerived`. */
export async function derivedPdfTextPages(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const seen = (globalThis as unknown as { __derived?: unknown[] }).__derived ?? [];
    return seen
      .filter(
        (m): m is { type: 'pdfText'; pageIndex: number } =>
          typeof m === 'object' && m !== null && (m as { type?: unknown }).type === 'pdfText',
      )
      .map((m) => m.pageIndex);
  });
}

/** Stubs `navigator.share` and `navigator.canShare` before the app loads; `sharedFileNames` reads what was shared. */
export async function stubWebShare(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const g = globalThis as unknown as { navigator: object; __shared?: string[][] };
    const shared: string[][] = [];
    g.__shared = shared;
    Object.defineProperty(g.navigator, 'canShare', {
      configurable: true,
      value: (data?: { files?: unknown }) => Array.isArray(data?.files),
    });
    Object.defineProperty(g.navigator, 'share', {
      configurable: true,
      value: (data: { files?: readonly { name: string }[] }) => {
        shared.push((data.files ?? []).map((file) => file.name));
        return Promise.resolve();
      },
    });
  });
}

/** The file names of every `navigator.share` call since `stubWebShare`. */
export async function sharedFileNames(page: Page): Promise<string[][]> {
  return page.evaluate(() => (globalThis as unknown as { __shared?: string[][] }).__shared ?? []);
}

export interface PdfPageSummary {
  /** The MediaBox size in pt, before `/Rotate`. */
  readonly width: number;
  readonly height: number;
  readonly rotate: number;
  /** Extracted text, items joined with spaces. */
  readonly text: string;
  /** `constructPath` operators (vector paths, form XObjects included). */
  readonly paths: number;
  /** Image paint operators (XObject, inline and mask images). */
  readonly images: number;
}

export interface PdfSummary {
  readonly pages: readonly PdfPageSummary[];
  /** Graphics state dictionaries with `/BM /Multiply` and `/BM /Screen`. */
  readonly multiply: number;
  readonly screen: number;
  /** Bytes of embedded font programs (`FontFile`, `FontFile2`, `FontFile3` streams). */
  readonly fontProgramBytes: number;
  /**
   * Serialised bytes of every indirect object a `/Type /Font` dictionary reaches (the font dictionaries, descendant
   * fonts, descriptors, programs, `/ToUnicode` maps and width arrays), as written uncompressed.
   */
  readonly fontObjectBytes: number;
  /** Bytes of image XObject streams. */
  readonly imageBytes: number;
}

/** Reads a PDF the way a viewer does (pdf.js, Node legacy build) and walks its objects with pdf-lib. */
export async function inspectPdf(bytes: Uint8Array): Promise<PdfSummary> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const imageOps = new Set<number>([
    pdfjs.OPS.paintImageXObject,
    pdfjs.OPS.paintInlineImageXObject,
    pdfjs.OPS.paintImageMaskXObject,
  ]);
  // pdf.js refuses Node Buffers and transfers what it gets: hand it a plain Uint8Array copy.
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
    disableFontFace: true,
  });
  const pages: PdfPageSummary[] = [];
  try {
    const doc = await task.promise;
    for (let n = 1; n <= doc.numPages; n += 1) {
      const pdfPage = await doc.getPage(n);
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = pdfPage.view;
      const content = await pdfPage.getTextContent();
      const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
      const ops = await pdfPage.getOperatorList();
      let paths = 0;
      let images = 0;
      for (const fn of ops.fnArray) {
        if (fn === pdfjs.OPS.constructPath) paths += 1;
        if (imageOps.has(fn)) images += 1;
      }
      pages.push({ width: x1 - x0, height: y1 - y0, rotate: pdfPage.rotate, text, paths, images });
    }
  } finally {
    await task.destroy();
  }

  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const seen = new Set<PDFDict>();
  let multiply = 0;
  let screen = 0;
  const visit = (value: unknown): void => {
    if (value instanceof PDFStream) {
      visit(value.dict);
      return;
    }
    if (value instanceof PDFArray) {
      for (const item of value.asArray()) visit(item);
      return;
    }
    if (!(value instanceof PDFDict) || seen.has(value)) return;
    seen.add(value);
    const blend = value.get(PDFName.of('BM'));
    if (blend === PDFName.of('Multiply')) multiply += 1;
    if (blend === PDFName.of('Screen')) screen += 1;
    for (const [, item] of value.entries()) visit(item);
  };
  const fontRefs = new Set<string>();
  let fontObjectBytes = 0;
  const collectFont = (value: unknown): void => {
    if (value instanceof PDFRef) {
      const key = value.toString();
      if (fontRefs.has(key)) return;
      fontRefs.add(key);
      const object = doc.context.lookup(value);
      if (object === undefined) return;
      // `N G obj\n` … `\nendobj\n` around the object itself.
      fontObjectBytes += object.sizeInBytes() + value.sizeInBytes() + 12;
      collectFont(object);
      return;
    }
    if (value instanceof PDFStream) {
      collectFont(value.dict);
      return;
    }
    if (value instanceof PDFArray) {
      for (const item of value.asArray()) collectFont(item);
      return;
    }
    if (value instanceof PDFDict) for (const [, item] of value.entries()) collectFont(item);
  };
  let fontProgramBytes = 0;
  let imageBytes = 0;
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Font')) {
      collectFont(ref);
    }
    visit(object);
    if (
      object instanceof PDFRawStream &&
      object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')
    ) {
      imageBytes += object.contents.length;
    }
    if (object instanceof PDFDict) {
      for (const key of ['FontFile', 'FontFile2', 'FontFile3']) {
        const programRef = object.get(PDFName.of(key));
        const stream = programRef === undefined ? undefined : doc.context.lookup(programRef);
        if (stream instanceof PDFRawStream) fontProgramBytes += stream.contents.length;
      }
    }
  }
  return { pages, multiply, screen, fontProgramBytes, fontObjectBytes, imageBytes };
}

/** The decoded content streams of page `index` (0-based) as latin-1 text, streams joined with newlines. */
export async function pageContentText(bytes: Uint8Array, index: number): Promise<string> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const pdfPage = doc.getPages()[index];
  if (pdfPage === undefined) throw new Error(`No page at index ${String(index)}`);
  const contents = pdfPage.node.Contents();
  const streams: unknown[] =
    contents instanceof PDFArray
      ? contents.asArray().map((item) => doc.context.lookup(item))
      : [contents];
  return streams
    .filter((stream): stream is PDFRawStream => stream instanceof PDFRawStream)
    .map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1'))
    .join('\n');
}

/**
 * The fill opacity (`/ca`) of each graphics state page `index` (0-based) sets with `gs`, in content order, read from
 * the page's `/ExtGState` resources (`src/features/export/pdf/build.test.ts` reads the writer's output the same way).
 */
export async function pageFillAlphas(bytes: Uint8Array, index: number): Promise<number[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const pdfPage = doc.getPages()[index];
  if (pdfPage === undefined) throw new Error(`No page at index ${String(index)}`);
  const states = pdfPage.node.Resources()?.lookupMaybe(PDFName.of('ExtGState'), PDFDict);
  const content = await pageContentText(bytes, index);
  return [...content.matchAll(/^\/(\S+) gs$/gm)].map((match) => {
    const name = match[1] ?? '';
    const alpha = states
      ?.lookupMaybe(PDFName.of(name), PDFDict)
      ?.lookupMaybe(PDFName.of('ca'), PDFNumber);
    if (alpha === undefined) throw new Error(`Graphics state /${name} sets no /ca`);
    return alpha.asNumber();
  });
}

/**
 * `bytes` saved again by pdf-lib with both Info dates set to the epoch. Two exports of one plan differ only in those
 * dates (they come from `deps.clock`), so their undated forms are byte-identical; every other difference survives.
 */
export async function undatedPdf(bytes: Uint8Array): Promise<Buffer> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  return Buffer.from(await doc.save({ useObjectStreams: true, addDefaultPage: false }));
}
