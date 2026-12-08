import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

/** Device-pixel row of a base tile's pixels across `[x0, x1]` client px at client `y` (the tile under `x0`). */
export async function baseRow(page: Page, x0: number, x1: number, y: number): Promise<number[]> {
  return page.evaluate(
    ({ ax, bx, cy }) => {
      const doc = (
        globalThis as unknown as {
          document: { querySelectorAll(selector: string): Iterable<PixelCanvas> };
        }
      ).document;
      for (const canvas of doc.querySelectorAll('.viewport canvas.base')) {
        const r = canvas.getBoundingClientRect();
        if (ax < r.left || bx > r.left + r.width || cy < r.top || cy > r.top + r.height) continue;
        const scale = canvas.width / r.width;
        const left = Math.round((ax - r.left) * scale);
        const right = Math.round((bx - r.left) * scale);
        const row = Math.round((cy - r.top) * scale);
        const data = canvas.getContext('2d')?.getImageData(left, row, right - left, 1).data;
        if (data === undefined) return [];
        const out: number[] = [];
        for (let i = 0; i < data.length; i += 4) out.push(data[i] ?? 0);
        return out;
      }
      return [];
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

/** Runs a registered action by id, as the toolbar would. */
export async function runAction(
  page: Page,
  id: string,
  args?: unknown,
  point?: { x: number; y: number },
): Promise<boolean> {
  return page.evaluate(
    async ({ actionId, actionArgs, at }) => {
      const hooks = (
        globalThis as unknown as {
          __nen?: {
            services?: {
              services: {
                actions: {
                  invoke(
                    id: string,
                    ctx: { screen: string; source: string; point?: { x: number; y: number } },
                    args?: unknown,
                  ): Promise<boolean>;
                };
              };
            };
          };
        }
      ).__nen;
      if (hooks?.services === undefined) throw new Error('Missing services hooks');
      return hooks.services.services.actions.invoke(
        actionId,
        { screen: 'editor', source: 'toolbar', ...(at !== undefined ? { point: at } : {}) },
        actionArgs,
      );
    },
    { actionId: id, actionArgs: args, at: point },
  );
}

/** Taps a client point with a finger through B7's e2e hook (`window.__nen.pdf.tapAt`). */
export async function pdfTapAt(page: Page, x: number, y: number): Promise<boolean> {
  return page.evaluate(
    async ({ px, py }) => {
      const hooks = (
        globalThis as unknown as {
          __nen?: { pdf?: { tapAt(x: number, y: number): Promise<boolean> } };
        }
      ).__nen;
      if (hooks?.pdf === undefined) throw new Error('Missing pdf hooks');
      return hooks.pdf.tapAt(px, py);
    },
    { px: x, py: y },
  );
}
