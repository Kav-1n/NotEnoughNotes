/**
 * C2b Tests: typed text in every flat render of a selection ([SEL-2]), drawn the way the editor shows it: the PNG that
 * Copy writes, the move preview and (in `c2-selection-export.spec.ts`) the selection PNG of Share as image.
 *
 * Projects: the Copy row runs on chromium-landscape and webkit-landscape (WebKit proves that the clipboard write stays
 * in the tap's task), the drag-preview row on chromium-landscape, webkit-landscape and webkit-portrait, the fidelity
 * row on chromium-landscape and webkit-landscape, and the preview timing row on webkit-landscape only.
 *
 * The clipboard is read through a recording `ClipboardItem` and `navigator.clipboard.write` (an init script): the app's
 * real calls still run, and the test reads the PNG promise the app hands over. With `SHOTS=1 NEN_TASK=C2b` the
 * fidelity row writes each text style on screen next to its PNG, both at the same real size, and the drag row writes
 * its mid-drag frame.
 */
import type { ElLike } from './support/dom.ts';
import { openNotebook, strokeCount } from './support/editor.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { pageClientBox, ptToClient, type PageClientBox } from './support/pdf.ts';
import { pointer } from './support/pointer.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { shot } from './support/shot.ts';
import { insertBoxAt, selectTextTool, viewportBox } from './support/text.ts';
import { expect, test, type Page, type TestInfo } from './support/test.ts';

const COPY_ROWS = ['chromium-landscape', 'webkit-landscape'] as const;
const DRAG_ROWS = ['chromium-landscape', 'webkit-landscape', 'webkit-portrait'] as const;
const FIDELITY_ROWS = ['chromium-landscape', 'webkit-landscape'] as const;
const TIMING_ROWS = ['webkit-landscape'] as const;

/** A seeded notebook's page (`DEFAULT_PAGE_SIZE`, A4 in pt). */
const A4 = { w: 595.28, h: 841.89 } as const;
/** The scale Copy renders at (`writeSystemClipboard`, `src/engine/selection/clipboard.ts`): PNG px per pt. */
const COPY_SCALE = 2;
/** The move preview (`TransformOverlay`'s `<img>`; CSS module class names keep their local name). */
const PREVIEW = 'img[class*="preview"]';
/** Spec deliverable 4: a selection with 10 text boxes shows its first preview frame at most 50 ms after ink alone. */
const PREVIEW_BUDGET_MS = 50;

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

function onlyOn(testInfo: TestInfo, projects: readonly string[]): void {
  test.skip(
    !projects.includes(testInfo.project.name),
    `C2b runs this row on ${projects.join(', ')}`,
  );
}

async function mountedPageBox(page: Page, pageId: string): Promise<PageClientBox> {
  const holder: { box: PageClientBox | null } = { box: null };
  await expect
    .poll(async () => {
      holder.box = await pageClientBox(page, pageId);
      return (holder.box?.width ?? 0) > 0;
    })
    .toBe(true);
  const box = holder.box;
  if (box === null) throw new Error(`Page ${pageId} is not mounted`);
  return box;
}

/** Client px of a point in page pt (top-left origin); fails unless it lies inside the editor viewport. */
async function pagePoint(page: Page, pageId: string, x: number, y: number): Promise<Point> {
  const point = ptToClient(await mountedPageBox(page, pageId), A4, x, y);
  const vp = await viewportBox(page);
  const inside =
    point.x >= vp.x && point.x <= vp.x + vp.w && point.y >= vp.y && point.y <= vp.y + vp.h;
  expect(
    inside,
    `(${String(x)}, ${String(y)}) pt lands at ${JSON.stringify(point)}, outside the viewport ${JSON.stringify(vp)}`,
  ).toBe(true);
  return point;
}

/** A rect in page pt as client px. */
async function clientRect(page: Page, pageId: string, r: Rect): Promise<Rect> {
  const box = await mountedPageBox(page, pageId);
  const a = ptToClient(box, A4, r.x, r.y);
  const b = ptToClient(box, A4, r.x + r.w, r.y + r.h);
  return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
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

/** The Text box tool; a tap on the tool while it is already on would open its options instead. */
async function textTool(page: Page): Promise<void> {
  if ((await page.getByRole('button', { name: 'Text box', pressed: true }).count()) > 0) return;
  await selectTextTool(page);
}

/** A text box at (`at`) pt holding `text`, typed. */
async function typeTextBox(page: Page, pageId: string, at: Point, text: string): Promise<void> {
  await textTool(page);
  const vp = await viewportBox(page);
  const client = await pagePoint(page, pageId, at.x, at.y);
  await insertBoxAt(page, client.x - vp.x, client.y - vp.y);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer')).toContainText(text);
}

/** A text box at (`at`) pt holding `html`, pasted the way a copy from a web page or a notes app arrives. */
async function pasteTextBox(
  page: Page,
  pageId: string,
  at: Point,
  html: string,
  shows: string,
): Promise<void> {
  await textTool(page);
  const vp = await viewportBox(page);
  const client = await pagePoint(page, pageId, at.x, at.y);
  await insertBoxAt(page, client.x - vp.x, client.y - vp.y);
  await page.evaluate((markup) => {
    const g = globalThis as unknown as {
      document: { querySelector(selector: string): ElLike | null };
      DataTransfer: new () => { setData(type: string, data: string): void };
      ClipboardEvent: new (type: string, init: Record<string, unknown>) => unknown;
    };
    const editable = g.document.querySelector('.text-layer [contenteditable="true"]');
    if (editable === null) throw new Error('No text box is being edited');
    const data = new g.DataTransfer();
    data.setData('text/html', markup);
    data.setData('text/plain', markup.replace(/<[^>]+>/g, ''));
    editable.dispatchEvent(
      new g.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, html);
  await expect(page.locator('.text-layer [contenteditable="true"]')).toContainText(shows);
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer')).toContainText(shows);
}

/** The id of the text box that holds `text`. */
async function textItemId(page: Page, text: string): Promise<string> {
  const id = await page.evaluate((wanted) => {
    interface HostLike {
      readonly textContent: string | null;
      getAttribute(name: string): string | null;
    }
    const doc = (
      globalThis as unknown as {
        document: { querySelectorAll(selector: string): ArrayLike<HostLike> };
      }
    ).document;
    const host = Array.from(doc.querySelectorAll('.text-layer [data-item-id]')).find((el) =>
      (el.textContent ?? '').includes(wanted),
    );
    return host?.getAttribute('data-item-id') ?? null;
  }, text);
  if (id === null) throw new Error(`No text box holds "${text}"`);
  return id;
}

/** The text box host's computed `visibility` and its client rect. */
async function hostState(
  page: Page,
  itemId: string,
): Promise<{ readonly visibility: string; readonly rect: Rect }> {
  const state = await page.evaluate((id) => {
    const g = globalThis as unknown as {
      document: { querySelector(selector: string): ElLike | null };
      getComputedStyle(el: ElLike): { readonly visibility: string };
    };
    const host = g.document.querySelector(`.text-layer [data-item-id="${id}"]`);
    if (host === null) return null;
    const r = host.getBoundingClientRect();
    return {
      visibility: g.getComputedStyle(host).visibility,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
    };
  }, itemId);
  if (state === null) throw new Error(`Text box ${itemId} has no host`);
  return state;
}

/** Where the text box holding `text` draws its glyphs on screen (the union of its text nodes' boxes), in page pt. */
async function textRect(page: Page, pageId: string, text: string): Promise<Rect> {
  const box = await mountedPageBox(page, pageId);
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

/** Lasso tool, then Select all; waits for `strokes` strokes and `items` items. */
async function selectAllOnPage(page: Page, strokes: number, items: number): Promise<void> {
  expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
  expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
  await expect
    .poll(async () => {
      const snap = await selectionSnapshot(page);
      return [snap.strokeIds.length, snap.itemIds.length];
    })
    .toEqual([strokes, items]);
}

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selection actions' });

interface ClipCall {
  /** The write ran in the task of a trusted tap or key press, not in a later task. */
  readonly inGestureTask: boolean;
  /** `window.event` while the write ran. */
  readonly event: string | null;
  /** `navigator.userActivation.isActive`, where the browser has it. */
  readonly activation: boolean | null;
  readonly types: readonly string[];
}

interface ClipState {
  readonly calls: ClipCall[];
  readonly pngs: Promise<unknown>[];
  /** How each real `write` settled: 'resolved' or the error name. */
  readonly results: string[];
}

/** Records the app's system clipboard writes (init script); the real `ClipboardItem` and `write` still run. */
async function recordClipboard(page: Page): Promise<void> {
  await page.addInitScript(() => {
    interface Item {
      readonly types?: readonly string[];
    }
    type ItemCtor = new (items: Record<string, unknown>, options?: unknown) => Item;
    const g = globalThis as unknown as {
      ClipboardItem?: ItemCtor;
      event?: { readonly type: string };
      navigator: {
        clipboard?: { write?: (items: readonly Item[]) => Promise<void> };
        userActivation?: { readonly isActive: boolean };
      };
      addEventListener(
        type: string,
        listener: (event: { readonly isTrusted: boolean }) => void,
        capture: boolean,
      ): void;
      setTimeout(callback: () => void, ms: number): number;
      __c2bClip?: ClipState;
    };
    const state: ClipState = { calls: [], pngs: [], results: [] };
    g.__c2bClip = state;
    let inGesture = false;
    for (const type of ['pointerup', 'click', 'keydown']) {
      g.addEventListener(
        type,
        (event) => {
          if (!event.isTrusted) return;
          inGesture = true;
          g.setTimeout(() => {
            inGesture = false;
          }, 0);
        },
        true,
      );
    }
    const Base = g.ClipboardItem;
    if (Base !== undefined) {
      g.ClipboardItem = class extends Base {
        constructor(items: Record<string, unknown>, options?: unknown) {
          super(items, options);
          state.pngs.push(Promise.resolve(items['image/png']));
        }
      };
    }
    const clipboard = g.navigator.clipboard;
    const write = clipboard?.write?.bind(clipboard);
    if (clipboard !== undefined && write !== undefined) {
      clipboard.write = (items) => {
        state.calls.push({
          inGestureTask: inGesture,
          event: g.event?.type ?? null,
          activation: g.navigator.userActivation?.isActive ?? null,
          types: items.flatMap((item) => [...(item.types ?? [])]),
        });
        const result = write(items);
        result.then(
          () => state.results.push('resolved'),
          (error: unknown) =>
            state.results.push(error instanceof Error ? error.name : String(error)),
        );
        return result;
      };
    }
  });
}

function clipCalls(page: Page): Promise<{ calls: ClipCall[]; results: string[] }> {
  return page.evaluate(() => {
    const state = (globalThis as unknown as { __c2bClip?: ClipState }).__c2bClip;
    return { calls: [...(state?.calls ?? [])], results: [...(state?.results ?? [])] };
  });
}

/** Taps Copy on the selection bar and returns the PNG the app handed to the clipboard (page-sized, at 2×). */
async function copyPng(page: Page): Promise<{ png: Buffer; call: ClipCall }> {
  const before = (await clipCalls(page)).calls.length;
  await bar(page).getByRole('button', { name: 'Copy', exact: true }).click();
  await expect.poll(async () => (await clipCalls(page)).calls.length).toBe(before + 1);
  const call = (await clipCalls(page)).calls[before];
  if (call === undefined) throw new Error('Copy wrote nothing to the clipboard');
  const b64 = await page.evaluate(async (at) => {
    const g = globalThis as unknown as { __c2bClip?: ClipState; btoa(data: string): string };
    const blob = (await g.__c2bClip?.pngs[at]) as
      { readonly type: string; arrayBuffer(): Promise<ArrayBuffer> } | undefined;
    if (blob === undefined) throw new Error(`No PNG number ${String(at)} reached the clipboard`);
    if (blob.type !== 'image/png') throw new Error(`The clipboard got ${blob.type}`);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return g.btoa(text);
  }, before);
  return { png: Buffer.from(b64, 'base64'), call };
}

interface Decoded {
  readonly width: number;
  readonly height: number;
  /** Opaque pixels darker than 110 in every channel (ink and text) in each region (PNG px). */
  readonly darkIn: readonly number[];
}

/** Decodes a PNG in the page and counts its dark pixels in `regions` (PNG px). */
async function darkPixels(page: Page, png: Buffer, regions: readonly Rect[]): Promise<Decoded> {
  return page.evaluate(
    async ({ b64, boxes }) => {
      interface Context2d {
        drawImage(image: unknown, x: number, y: number): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      }
      const g = globalThis as unknown as {
        atob(data: string): string;
        Blob: new (parts: unknown[], options: { type: string }) => unknown;
        createImageBitmap(
          blob: unknown,
        ): Promise<{ readonly width: number; readonly height: number; close(): void }>;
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
      return { width: canvas.width, height: canvas.height, darkIn };
    },
    { b64: png.toString('base64'), boxes: regions },
  );
}

/** A rect in page pt as px of the page-sized Copy PNG. */
const inCopy = (r: Rect): Rect => ({
  x: r.x * COPY_SCALE,
  y: r.y * COPY_SCALE,
  w: r.w * COPY_SCALE,
  h: r.h * COPY_SCALE,
});

/** A client rect grown by `by` px on every side. */
const grown = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  w: r.w + 2 * by,
  h: r.h + 2 * by,
});

/** Dark pixels on screen inside each client rect. */
async function darkOnScreen(page: Page, rects: readonly Rect[]): Promise<number[]> {
  const counts: number[] = [];
  for (const r of rects) {
    const png = await page.screenshot({ clip: { x: r.x, y: r.y, width: r.w, height: r.h } });
    const decoded = await darkPixels(page, png, [{ x: 0, y: 0, w: 1e6, h: 1e6 }]);
    counts.push(decoded.darkIn[0] ?? 0);
  }
  return counts;
}

/** One line of text in a picture: the rows and columns its glyphs cover, in px at 2× of the box. */
interface Band {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  /** The row its ink centres on, weighted by darkness: it moves with the line's baseline. */
  readonly cy: number;
}

interface Fidelity {
  readonly screen: readonly Band[];
  readonly png: readonly Band[];
  /** The PNG's crop (base64 PNG) for the side-by-side shot. */
  readonly crop: string;
}

/**
 * Lines up a screenshot of `crop` (pt) with the same crop of the Copy PNG, both drawn at 2× over white, and finds the
 * text lines (bands of rows with glyph pixels, luminance under 160) in each.
 */
async function lineBands(page: Page, screen: Buffer, png: Buffer, crop: Rect): Promise<Fidelity> {
  return page.evaluate(
    async ({ screenB64, pngB64, box, k }) => {
      interface Context2d {
        fillStyle: string;
        imageSmoothingQuality: string;
        fillRect(x: number, y: number, w: number, h: number): void;
        drawImage(image: unknown, ...args: number[]): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      }
      interface Canvas {
        width: number;
        height: number;
        getContext(kind: '2d', options: { willReadFrequently: boolean }): Context2d | null;
        toDataURL(type: string): string;
      }
      const g = globalThis as unknown as {
        atob(data: string): string;
        Blob: new (parts: unknown[], options: { type: string }) => unknown;
        createImageBitmap(
          blob: unknown,
        ): Promise<{ readonly width: number; readonly height: number; close(): void }>;
        document: { createElement(tag: 'canvas'): Canvas };
      };
      const decode = (b64: string) =>
        g.createImageBitmap(
          new g.Blob([Uint8Array.from(g.atob(b64), (ch) => ch.charCodeAt(0))], {
            type: 'image/png',
          }),
        );
      const w = Math.round(box.w * k);
      const h = Math.round(box.h * k);
      const draw = (
        paint: (ctx: Context2d) => void,
      ): { canvas: Canvas; data: Uint8ClampedArray } => {
        const canvas = g.document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx === null) throw new Error('no 2D canvas');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingQuality = 'high';
        paint(ctx);
        return { canvas, data: ctx.getImageData(0, 0, w, h).data };
      };
      const bands = (data: Uint8ClampedArray): Band[] => {
        const luma = (o: number): number =>
          0.299 * (data[o] ?? 255) + 0.587 * (data[o + 1] ?? 255) + 0.114 * (data[o + 2] ?? 255);
        const found: {
          top: number;
          bottom: number;
          left: number;
          right: number;
          weight: number;
          moment: number;
        }[] = [];
        let open: (typeof found)[number] | null = null;
        for (let y = 0; y < h; y += 1) {
          let left = -1;
          let right = -1;
          let count = 0;
          let weight = 0;
          for (let x = 0; x < w; x += 1) {
            const l = luma((y * w + x) * 4);
            if (l >= 160) continue;
            count += 1;
            weight += 160 - l;
            if (left < 0) left = x;
            right = x;
          }
          if (count >= 2) {
            if (open !== null && y - open.bottom <= 2) {
              open.bottom = y;
              open.left = Math.min(open.left, left);
              open.right = Math.max(open.right, right);
              open.weight += weight;
              open.moment += weight * y;
            } else {
              if (open !== null) found.push(open);
              open = { top: y, bottom: y, left, right, weight, moment: weight * y };
            }
          }
        }
        if (open !== null) found.push(open);
        // Specks a pixel or two high (a stray antialiased row) are not lines.
        return found
          .filter((b) => b.bottom - b.top >= 2)
          .map(({ top, bottom, left, right, weight, moment }) => ({
            top,
            bottom,
            left,
            right,
            cy: moment / weight,
          }));
      };
      const shotBitmap = await decode(screenB64);
      const pngBitmap = await decode(pngB64);
      // Both at their own pixels, never resampled. WebKit draws nothing when the source rect leaves the image, so the
      // PNG's crop stops at its edge (a box that runs to the page's edge).
      const onScreen = draw((ctx) => {
        ctx.drawImage(shotBitmap, 0, 0);
      });
      // The page may sit a fraction of a pixel across the screen: the PNG's crop rounds to its own pixel grid.
      const sx = Math.round(box.x * k);
      const sy = Math.round(box.y * k);
      const sw = Math.min(w, pngBitmap.width - sx);
      const sh = Math.min(h, pngBitmap.height - sy);
      const inPng = draw((ctx) => {
        if (sw > 0 && sh > 0) ctx.drawImage(pngBitmap, sx, sy, sw, sh, 0, 0, sw, sh);
      });
      shotBitmap.close();
      pngBitmap.close();
      return {
        screen: bands(onScreen.data),
        png: bands(inPng.data),
        crop: inPng.canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, ''),
      };
    },
    {
      screenB64: screen.toString('base64'),
      pngB64: png.toString('base64'),
      box: crop,
      k: COPY_SCALE,
    },
  );
}

/** With `SHOTS=1`: the text on screen next to its PNG, both at the crop's real size in pt (C2's `compareShot`). */
async function sideBySide(
  page: Page,
  testInfo: TestInfo,
  name: string,
  screen: Buffer,
  pngCrop: Buffer,
  crop: Rect,
): Promise<void> {
  if (process.env.SHOTS !== '1') return;
  const viewer = await page.context().newPage();
  try {
    const size = `width:${String(crop.w)}pt;height:${String(crop.h)}pt`;
    const figure = (caption: string, bytes: Buffer): string =>
      `<figure style="margin:0"><figcaption style="margin:0 0 8px">${caption}</figcaption>` +
      `<img alt="" style="${size};display:block;outline:1px solid #9373D1;background:#FFFFFF" ` +
      `src="data:image/png;base64,${bytes.toString('base64')}"></figure>`;
    await viewer.setContent(
      '<!doctype html><html><body style="margin:0;padding:24px;background:#E9E7F0;color:#222129;' +
        'font:15px -apple-system,system-ui,sans-serif;display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start">' +
        figure(`On screen (${name})`, screen) +
        figure('Copied PNG', pngCrop) +
        '</body></html>',
    );
    await viewer.evaluate(async () => {
      const doc = (
        globalThis as unknown as {
          document: { images: ArrayLike<{ decode(): Promise<void> }> };
        }
      ).document;
      await Promise.all(Array.from(doc.images).map((img) => img.decode()));
    });
    await shot(viewer, testInfo, name);
  } finally {
    await viewer.close();
  }
}

/** Opens a one-page notebook and returns its page id. */
async function onePage(page: Page): Promise<string> {
  const { pageIds } = await openNotebook(page, 1);
  const pageId = pageIds[0];
  if (pageId === undefined) throw new Error('The notebook has no page');
  return pageId;
}

/** Pen down at `at` (client px), then a move: the preview's first frame, in ms after the down. Cancels the move. */
async function previewLatencyMs(page: Page, at: Point): Promise<number> {
  const ms = await page.evaluate(
    async ({ x, y, selector }) => {
      interface Img {
        readonly complete: boolean;
        readonly naturalWidth: number;
      }
      const g = globalThis as unknown as {
        __nen: {
          services?: {
            services: { actions: { invoke(id: string, ctx: unknown): Promise<boolean> } };
          };
        };
        document: { querySelector(selector: string): (ElLike & Img) | null };
        PointerEvent: new (type: string, init: Record<string, unknown>) => unknown;
        performance: { now(): number };
        requestAnimationFrame(callback: () => void): number;
      };
      const viewport = g.document.querySelector('.viewport');
      if (viewport === null) throw new Error('no viewport');
      const send = (type: string, dx: number): void => {
        const live = type === 'pointerdown' || type === 'pointermove';
        viewport.dispatchEvent(
          new g.PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: 71,
            pointerType: 'pen',
            isPrimary: true,
            clientX: x + dx,
            clientY: y,
            pressure: live ? 0.5 : 0,
            width: 1,
            height: 1,
            button: 0,
            buttons: live ? 1 : 0,
          }),
        );
      };
      const start = g.performance.now();
      send('pointerdown', 0);
      send('pointermove', 4);
      const elapsed = await new Promise<number>((resolve, reject) => {
        const tick = (): void => {
          const img = g.document.querySelector(selector);
          const now = g.performance.now();
          if (img !== null && img.complete && img.naturalWidth > 0) resolve(now - start);
          else if (now - start > 5_000) reject(new Error('No preview frame within 5 s'));
          else g.requestAnimationFrame(tick);
        };
        g.requestAnimationFrame(tick);
      });
      // Cancel the move, as the Cancel action does, so every drag starts from the same place.
      const cancelled = await g.__nen.services?.services.actions.invoke('selection.cancel', {
        screen: 'editor',
        source: 'keyboard',
      });
      if (cancelled !== true) throw new Error('The move did not cancel');
      send('pointercancel', 4);
      return elapsed;
    },
    { x: at.x, y: at.y, selector: PREVIEW },
  );
  await expect(page.locator(PREVIEW)).toHaveCount(0);
  return ms;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? Number.NaN)
    : ((sorted[mid - 1] ?? Number.NaN) + (sorted[mid] ?? Number.NaN)) / 2;
}

/** Each text style the editor offers, as pasted HTML (`src/features/text/editor/schema.ts`). */
const STYLES: readonly {
  readonly name: string;
  readonly at: Point;
  readonly html: string;
  readonly shows: string;
}[] = [
  {
    name: 'plain',
    at: { x: 40, y: 80 },
    html: '<p>Plain words on paper</p>',
    shows: 'Plain words',
  },
  {
    name: 'bold-italic',
    at: { x: 40, y: 120 },
    html: '<p><strong>Bold</strong> and <em>italic</em> and <strong><em>both at once</em></strong></p>',
    shows: 'both at once',
  },
  {
    name: 'colours',
    at: { x: 40, y: 160 },
    html:
      '<p><span style="color:#D95A4E" data-color="#D95A4E">Red words</span> beside ' +
      '<span style="color:#3D4DB7" data-color="#3D4DB7">blue words</span></p>',
    shows: 'blue words',
  },
  {
    name: 'marks',
    at: { x: 40, y: 200 },
    html:
      '<p><s>Struck</s> <u>underlined</u> <code>inline code</code><br>' +
      '<a href="https://example.com/notes">a link</a> <mark data-color="#FFE066">highlighted</mark><br>' +
      'after a hard break</p>',
    shows: 'after a hard break',
  },
  {
    name: 'headings',
    at: { x: 40, y: 300 },
    html: '<h1>Heading one</h1><h2>Heading two</h2><h3>Heading three</h3><p>Body text</p>',
    shows: 'Heading three',
  },
  {
    name: 'blocks',
    at: { x: 40, y: 460 },
    html:
      '<blockquote><p>A quoted line</p></blockquote><pre><code>const code = 1;</code></pre>' +
      '<ul><li><p>Bullet one</p></li><li><p>Bullet two</p></li></ul>' +
      '<ol><li><p>First</p></li><li><p>Second</p></li></ol>' +
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Done task</p></li>' +
      '<li data-type="taskItem" data-checked="false"><p>Open task</p></li></ul>',
    shows: 'Open task',
  },
  {
    name: 'paragraph-align',
    at: { x: 330, y: 80 },
    html:
      '<p>A long paragraph wraps at the edge of the page exactly where the editor wraps it, word for word, ' +
      'line after line, so the picture keeps every line break.</p>' +
      '<p style="text-align:center">Centred line</p><p style="text-align:right">Right line</p>',
    shows: 'Right line',
  },
  {
    name: 'emoji',
    at: { x: 330, y: 340 },
    html: '<p>Emoji 😀🎉👍 and Ωµ√≈ ñ 中文字 עברית</p>',
    shows: 'Emoji',
  },
];

test.describe('[SEL-2] typed text in flat renders', () => {
  test('[SEL-2] Copy writes a PNG that carries the typed text, inside the tap', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, COPY_ROWS);
    await recordClipboard(page);
    const pageId = await onePage(page);
    await drawInk(page, pageId);
    await typeTextBox(page, pageId, { x: 100, y: 172 }, 'Copied words');
    await selectAllOnPage(page, 1, 1);
    const text = await textRect(page, pageId, 'Copied words');
    expect(text.y, `text ${JSON.stringify(text)}`).toBeGreaterThan(INK_BAND.y + INK_BAND.h + 4);

    const { png, call } = await copyPng(page);
    // The write ran in the tap's own task, and the PNG went in as a promise: the gesture rule holds while the engine
    // lays out the text and loads its fonts (C2b).
    expect(call.inGestureTask, JSON.stringify(call)).toBe(true);
    expect(call.event, JSON.stringify(call)).toBe('click');
    if (call.activation !== null) expect(call.activation).toBe(true);
    const decoded = await darkPixels(page, png, [inCopy(INK_BAND), inCopy(text)]);
    expect([decoded.width, decoded.height]).toEqual([
      Math.round(A4.w * COPY_SCALE),
      Math.round(A4.h * COPY_SCALE),
    ]);
    expect(decoded.darkIn[0] ?? 0, 'dark pixels on the ink').toBeGreaterThan(20);
    expect(
      decoded.darkIn[1] ?? 0,
      `dark pixels on 'Copied words' ${JSON.stringify(text)}`,
    ).toBeGreaterThan(20);
    const { results } = await clipCalls(page);
    process.stdout.write(
      `[C2b] ${testInfo.project.name} Copy: ${JSON.stringify(call)}, real write: ${JSON.stringify(results)}, ` +
        `PNG ${String(png.length)} bytes, text dark px ${String(decoded.darkIn[1])}\n`,
    );
  });

  test('[SEL-2] a dragged selection previews its text, which leaves its old place until the drop', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, DRAG_ROWS);
    const pageId = await onePage(page);
    // C4 Seams: this drag lands within 5 pt of the page centre and asserts exact unsnapped delta.
    await page.evaluate(
      async ([k, v]) => {
        const g = globalThis as unknown as {
          __nen: {
            services: { services: { device: { set(key: string, val: unknown): Promise<void> } } };
          };
        };
        await g.__nen.services.services.device.set(k, v);
      },
      ['selection.smartGuides', false] as const,
    );
    await drawInk(page, pageId);
    await typeTextBox(page, pageId, { x: 100, y: 172 }, 'Moving words');
    const itemId = await textItemId(page, 'Moving words');
    await selectAllOnPage(page, 1, 1);
    const text = await textRect(page, pageId, 'Moving words');
    const home = await clientRect(page, pageId, text);
    const vp = await viewportBox(page);
    const from = { x: home.x + home.w / 2 - vp.x, y: home.y + home.h / 2 - vp.y };
    const delta = { x: 90, y: 150 };
    expect(delta.y, 'the drop lands clear of the old place').toBeGreaterThan(home.h + 20);
    const away: Rect = { x: home.x + delta.x, y: home.y + delta.y, w: home.w, h: home.h };

    const pen = pointer(page, 'pen');
    await pen.down(from.x, from.y);
    for (let i = 1; i <= 6; i += 1) {
      await pen.move(from.x + (delta.x * i) / 6, from.y + (delta.y * i) / 6);
    }
    const preview = page.locator(PREVIEW);
    await expect(preview).toHaveCount(1);
    await page.evaluate(async (selector) => {
      const img = (
        globalThis as unknown as {
          document: { querySelector(selector: string): { decode(): Promise<void> } | null };
        }
      ).document.querySelector(selector);
      await img?.decode();
    }, PREVIEW);
    await settleTransitions(page);
    await shot(page, testInfo, 'drag-preview');
    const mid = await hostState(page, itemId);
    const [atHome, atAway] = await darkOnScreen(page, [grown(home, 2), grown(away, 2)]);
    // Mid-drag the text shows once: in the preview at the pen, and not at its old place.
    expect({
      visibility: mid.visibility,
      homeHasText: (atHome ?? 0) > 5,
      awayHasText: (atAway ?? 0) > 20,
    }).toEqual({
      visibility: 'hidden',
      homeHasText: false,
      awayHasText: true,
    });

    await pen.up();
    await expect(preview).toHaveCount(0);
    await expect.poll(async () => (await hostState(page, itemId)).visibility).toBe('visible');
    const dropped = await textRect(page, pageId, 'Moving words');
    const box = await mountedPageBox(page, pageId);
    expect(dropped.x - text.x).toBeCloseTo((delta.x * A4.w) / box.width, 0);
    expect(dropped.y - text.y).toBeCloseTo((delta.y * A4.h) / box.height, 0);

    // Undo puts it back, shown.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await textRect(page, pageId, 'Moving words')).y)
      .toBeCloseTo(text.y, 0);
    expect((await hostState(page, itemId)).visibility).toBe('visible');

    // A cancelled drag (Escape, `selection.cancel`) shows the text again where it was. A system `pointercancel` would
    // commit the move instead (the router's ADR-0006 §2 rule), so the pen lifts only after the cancel.
    await selectAllOnPage(page, 1, 1);
    await pen.down(from.x, from.y);
    for (let i = 1; i <= 3; i += 1) await pen.move(from.x + 20 * i, from.y + 30 * i);
    await expect(preview).toHaveCount(1);
    await expect.poll(async () => (await hostState(page, itemId)).visibility).toBe('hidden');
    expect(await invokeAction(page, 'selection.cancel')).toBe(true);
    await expect(preview).toHaveCount(0);
    await expect.poll(async () => (await hostState(page, itemId)).visibility).toBe('visible');
    await pen.up();
    expect((await textRect(page, pageId, 'Moving words')).y).toBeCloseTo(text.y, 0);
    const [shown] = await darkOnScreen(page, [grown(home, 2)]);
    expect(shown ?? 0, 'the text is back at its place').toBeGreaterThan(20);
  });

  test('[SEL-2] the Copy PNG draws every text style as the editor does, the same in both themes', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, FIDELITY_ROWS);
    test.setTimeout(240_000);
    await recordClipboard(page);
    const pageId = await onePage(page);
    // Zoom 1 keeps the page's top-left corner in place: 1 CSS px per pt, so the screen (device scale 2) draws the
    // text at the Copy PNG's own 2 px per pt, and the boxes (80 to 700 pt down the page) fit on screen below the
    // floating toolbar.
    const fitted = await mountedPageBox(page, pageId);
    expect(
      await invokeAction(page, 'view.zoom100', undefined, 'toolbar', {
        x: fitted.left,
        y: fitted.top,
      }),
    ).toBe(true);
    await expect
      .poll(async () => Math.round((await mountedPageBox(page, pageId)).width))
      .toBe(Math.round(A4.w));
    for (const style of STYLES) await pasteTextBox(page, pageId, style.at, style.html, style.shows);
    // A rotated box: 'Turned words', turned by the selection's rotate handle.
    await typeTextBox(page, pageId, { x: 340, y: 460 }, 'Turned words');
    expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
    const turned = await textRect(page, pageId, 'Turned words');
    const turnedAt = await pagePoint(
      page,
      pageId,
      turned.x + turned.w / 2,
      turned.y + turned.h / 2,
    );
    expect(await invokeAction(page, 'selection.selectAt', undefined, 'toolbar', turnedAt)).toBe(
      true,
    );
    await expect.poll(async () => (await selectionSnapshot(page)).itemIds.length).toBe(1);
    const bounds = (await selectionSnapshot(page)).bounds;
    if (bounds === null) throw new Error('The turned box has no bounds');
    const vp = await viewportBox(page);
    const centre = await pagePoint(page, pageId, bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);
    const topMid = await pagePoint(page, pageId, bounds.x + bounds.w / 2, bounds.y);
    // The rotate pill sits 36 px above the box's top edge (`ROTATE_HANDLE_OFFSET_PX`).
    const radius = centre.y - (topMid.y - 36);
    const pen = pointer(page, 'pen');
    await pen.down(centre.x - vp.x, centre.y - radius - vp.y);
    const turnDeg = 30;
    for (let i = 1; i <= 6; i += 1) {
      const a = ((turnDeg * i) / 6) * (Math.PI / 180);
      await pen.move(
        centre.x + radius * Math.sin(a) - vp.x,
        centre.y - radius * Math.cos(a) - vp.y,
      );
    }
    await pen.up();
    await expect(page.locator(PREVIEW)).toHaveCount(0);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const g = globalThis as unknown as {
            document: {
              querySelectorAll(selector: string): ArrayLike<{ style: { transform: string } }>;
            };
          };
          return (
            Array.from(g.document.querySelectorAll('.text-layer [data-item-id] > *')).some((el) =>
              el.style.transform.includes('rotate'),
            ) ||
            Array.from(g.document.querySelectorAll('.text-layer [data-item-id]')).some((el) =>
              el.style.transform.includes('rotate'),
            )
          );
        }),
      )
      .toBe(true);

    const names = [...STYLES.map((s) => s.shows), 'Turned words'];
    await selectAllOnPage(page, 0, names.length);
    const light = await copyPng(page);
    expect(await invokeAction(page, 'selection.clear')).toBe(true);
    await expect(bar(page)).toHaveCount(0);
    await settleTransitions(page);

    const report: string[] = [];
    const box = await mountedPageBox(page, pageId);
    /** Page pt per CSS px (1 at zoom 1). */
    const sx = A4.w / box.width;
    report.push(
      `page at (${box.left.toFixed(2)}, ${box.top.toFixed(2)}) CSS px, ${box.width.toFixed(2)} px wide`,
    );
    const crops: { readonly name: string; readonly rect: Rect }[] = [];
    for (const [i, shows] of names.entries()) {
      const name = STYLES[i]?.name ?? 'rotated';
      const itemId = await textItemId(page, shows);
      const host = (await hostState(page, itemId)).rect;
      // The crop: the host's box on screen (rotated hosts report their turned bounds) plus 6 pt, out to whole CSS px.
      // WebKit's screenshot drops the half of a half-pixel clip (every line came out 1 device px low), and whole CSS px
      // are whole device pixels on both engines.
      const left = Math.floor(host.x - 6 / sx);
      const top = Math.floor(host.y - 6 / sx);
      const right = Math.ceil(host.x + host.w + 6 / sx);
      const bottom = Math.ceil(host.y + host.h + 6 / sx);
      const clash = crops.find(
        (c) =>
          c.rect.x < right &&
          left < c.rect.x + c.rect.w &&
          c.rect.y < bottom &&
          top < c.rect.y + c.rect.h,
      );
      // Each crop must hold one box only, or the line count compares two boxes' lines.
      expect(clash?.name, `${name}'s crop overlaps another box's crop`).toBeUndefined();
      crops.push({ name, rect: { x: left, y: top, w: right - left, h: bottom - top } });
      const crop: Rect = {
        x: (left - box.left) * sx,
        y: (top - box.top) * sx,
        w: (right - left) * sx,
        h: (bottom - top) * sx,
      };
      const screen = await page.screenshot({
        clip: { x: left, y: top, width: right - left, height: bottom - top },
      });
      const fidelity = await lineBands(page, screen, light.png, crop);
      await sideBySide(
        page,
        testInfo,
        `style-${name}`,
        screen,
        Buffer.from(fidelity.crop, 'base64'),
        crop,
      );
      const pairs = fidelity.screen.map((s, j) => [s, fidelity.png[j]] as const);
      let dy = 0;
      let dx = 0;
      let dc = 0;
      const centres: number[] = [];
      const tops: number[] = [];
      const bottoms: number[] = [];
      for (const [j, [s, p]] of pairs.entries()) {
        if (p === undefined) continue;
        centres.push(Math.round((s.cy - p.cy) * 100) / 100);
        tops.push(s.top - p.top);
        bottoms.push(s.bottom - p.bottom);
        dc = Math.max(dc, Math.abs(s.cy - p.cy));
        // WebKit (GTK) draws the native unchecked checkbox with a light grey border the line finder cannot see, where
        // the PNG draws Chromium's darker one (an open issue in docs/notes/C2b.md): that line's edges start at the
        // box on one side only. Its line count and ink centre still count.
        const lightCheckbox =
          name === 'blocks' && j === pairs.length - 1 && testInfo.project.name.startsWith('webkit');
        if (lightCheckbox) continue;
        dy = Math.max(dy, Math.abs(s.top - p.top), Math.abs(s.bottom - p.bottom));
        dx = Math.max(dx, Math.abs(s.left - p.left), Math.abs(s.right - p.right));
      }
      report.push(
        `${name}: lines ${String(fidelity.screen.length)}/${String(fidelity.png.length)}, ` +
          `max centre shift ${dc.toFixed(2)} px, max edge dy ${String(dy)} px, max dx ${String(dx)} px at 2x ` +
          `(screen - PNG: centres ${JSON.stringify(centres)}, tops ${JSON.stringify(tops)}, ` +
          `bottoms ${JSON.stringify(bottoms)})`,
      );
      expect
        .soft(fidelity.png.length, `${name}: the PNG has as many lines as the screen`)
        .toBe(fidelity.screen.length);
      // Chromium puts each line's baseline on a whole device pixel by its own rounding, so a line may sit 1 px (at 2x)
      // off the canvas's (WebKit, every iPad browser's engine, matches to the pixel); the task counts a shift over
      // 1 px as a defect. A shifted baseline moves the line's top and bottom rows (whole pixels) with it: those are
      // the gate. The ink-weighted centre also moves with antialiasing and with an underline a fraction of a pixel
      // away, so it gets half a pixel more.
      expect.soft(dy, `${name}: line tops and bottoms within 1 px at 2x`).toBeLessThanOrEqual(1);
      expect
        .soft(dc, `${name}: each line's ink centre within 1.5 px at 2x`)
        .toBeLessThanOrEqual(1.5);
      expect.soft(dx, `${name}: line starts and ends within 4 px at 2x`).toBeLessThanOrEqual(4);
    }
    process.stdout.write(`[C2b] ${testInfo.project.name} fidelity\n  ${report.join('\n  ')}\n`);

    // The app's dark theme changes the editor, never the PNG (always the light-paper print look, C2 ruling 4).
    await setColorScheme(page, 'dark');
    await settleTransitions(page);
    await selectAllOnPage(page, 0, names.length);
    const dark = await copyPng(page);
    await shot(page, testInfo, 'dark-theme-selection');
    const same = await page.evaluate(
      async ({ a, b }) => {
        interface Context2d {
          drawImage(image: unknown, x: number, y: number): void;
          getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
        }
        const g = globalThis as unknown as {
          atob(data: string): string;
          Blob: new (parts: unknown[], options: { type: string }) => unknown;
          createImageBitmap(
            blob: unknown,
          ): Promise<{ width: number; height: number; close(): void }>;
          document: {
            createElement(tag: 'canvas'): {
              width: number;
              height: number;
              getContext(kind: '2d', options: { willReadFrequently: boolean }): Context2d | null;
            };
          };
        };
        const pixels = async (b64: string): Promise<Uint8ClampedArray> => {
          const bitmap = await g.createImageBitmap(
            new g.Blob([Uint8Array.from(g.atob(b64), (ch) => ch.charCodeAt(0))], {
              type: 'image/png',
            }),
          );
          const canvas = g.document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx === null) throw new Error('no 2D canvas');
          ctx.drawImage(bitmap, 0, 0);
          bitmap.close();
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const [pa, pb] = await Promise.all([pixels(a), pixels(b)]);
        let differ = 0;
        for (let i = 0; i < pa.length; i += 4) {
          if (
            pa[i] !== pb[i] ||
            pa[i + 1] !== pb[i + 1] ||
            pa[i + 2] !== pb[i + 2] ||
            pa[i + 3] !== pb[i + 3]
          ) {
            differ += 1;
          }
        }
        return { sameSize: pa.length === pb.length, differ };
      },
      { a: light.png.toString('base64'), b: dark.png.toString('base64') },
    );
    expect(same).toEqual({ sameSize: true, differ: 0 });
  });

  test('[SEL-2] text boxes add at most 50 ms before the first preview frame', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, TIMING_ROWS);
    test.setTimeout(240_000);
    const pageId = await onePage(page);
    await drawInk(page, pageId);
    for (let i = 0; i < 10; i += 1) {
      await typeTextBox(
        page,
        pageId,
        { x: 100 + 220 * (i % 2), y: 200 + 45 * Math.floor(i / 2) },
        `Timing box ${String(i + 1)}`,
      );
    }
    const vp = await viewportBox(page);
    const inkAt = await pagePoint(page, pageId, INK_BAND.x + INK_BAND.w / 2, INK_BAND.y + 4);
    // A corner of the zigzag: a tap there picks the stroke alone.
    const strokeAt = await pagePoint(page, pageId, INK_BAND.x + 50, INK_BAND.y);
    const selectInk = async (): Promise<void> => {
      await invokeAction(page, 'selection.clear');
      expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
      expect(await invokeAction(page, 'selection.selectAt', undefined, 'toolbar', strokeAt)).toBe(
        true,
      );
      await expect
        .poll(async () => {
          const snap = await selectionSnapshot(page);
          return [snap.strokeIds.length, snap.itemIds.length];
        })
        .toEqual([1, 0]);
    };
    // Ink-only and ink + text drags take turns on the same page (ink first in even pairs, text first in odd ones), each
    // after the same clear, so the server's load drift and any order effect fall on both alike; the gate is the median
    // of each pair's difference: one drag swings by 100 ms on a loaded server, a pair much less. The first pair warms
    // up; fifteen pairs are measured.
    const selectAll = async (): Promise<void> => {
      await invokeAction(page, 'selection.clear');
      await selectAllOnPage(page, 1, 10);
    };
    /** One ink-only drag and one ink + text drag, in the given order: [ink ms, text ms]. */
    const pair = async (inkFirst: boolean): Promise<readonly [number, number]> => {
      if (inkFirst) {
        await selectInk();
        const ink = await previewLatencyMs(page, inkAt);
        await selectAll();
        return [ink, await previewLatencyMs(page, inkAt)];
      }
      await selectAll();
      const text = await previewLatencyMs(page, inkAt);
      await selectInk();
      return [await previewLatencyMs(page, inkAt), text];
    };
    const inkOnly: number[] = [];
    const withText: number[] = [];
    for (let i = 0; i < 16; i += 1) {
      const [ink, text] = await pair(i % 2 === 0);
      if (i > 0) {
        inkOnly.push(ink);
        withText.push(text);
      }
    }
    const delta = median(withText.map((ms, i) => ms - (inkOnly[i] ?? Number.NaN)));
    process.stdout.write(
      `[C2b] ${testInfo.project.name} first preview frame: ink only ${JSON.stringify(inkOnly.map(Math.round))} ` +
        `(median ${String(Math.round(median(inkOnly)))} ms), ink + 10 text boxes ` +
        `${JSON.stringify(withText.map(Math.round))} (median ${String(Math.round(median(withText)))} ms), ` +
        `median pair delta ${String(Math.round(delta))} ms; viewport ${JSON.stringify(vp)}\n`,
    );
    testInfo.annotations.push({
      type: 'C2b preview timing',
      description:
        `ink ${String(Math.round(median(inkOnly)))} ms, +10 text ${String(Math.round(median(withText)))} ms, ` +
        `pair delta ${String(Math.round(delta))} ms`,
    });
    expect(delta).toBeLessThanOrEqual(PREVIEW_BUDGET_MS);
  });
});
