/**
 * C6 fill and line style E2E helpers: a seeded Fineliner rectangle carrying the C6 style bits, the page's stored
 * strokes decoded by the app's own codec, the base layer's colour inside and beside the rectangle (fills draw there,
 * under the ink, as an 18 % tint) and the ink layer's alpha along a line (the dash and dot runs).
 */
import { decodeStroke, encodeStroke } from '../../src/ink/codec/index.ts';
import { withLineStyle, type LineStyle } from '../../src/ink/dash.ts';
import { withFill } from '../../src/ink/fill.ts';
import { shapeSamples } from '../../src/ink/shapes/index.ts';
import type { StrokeData } from '../../src/ink/types.ts';
import { pageClientBox, ptToClient } from './pdf.ts';
import { expect, waitForAppReady, type Page } from './test.ts';

/** The seeded page size (A4, pt). */
export const A4 = { w: 595.28, h: 841.89 } as const;
/** The seeded rectangle (page pt): centre, width and height. */
export const RECT = { cx: 300, cy: 260, w: 240, h: 160 } as const;
/** The seeded rectangle's stroke id. */
export const SHAPE_ID = 'shape-1';
/** The seeded rectangle's outline width (pt). */
export const SHAPE_WIDTH = 3;

export interface StyledShape {
  readonly filled: boolean;
  readonly lineStyle: LineStyle;
}

/** A Fineliner rectangle (`RECT`, 3 pt, indigo) with the given fill and line style, encoded by the app's codec. */
export function styledShapeBytes(look: StyledShape): number[] {
  const raw: StrokeData = {
    tool: 3,
    style: {
      color: '#3D4DB7FF',
      width: SHAPE_WIDTH,
      stabiliser: 0,
      dashed: false,
      nibAngle: 'auto',
    },
    algorithmVersion: 1,
    createdAt: { ms: 1_700_000_000_000, counter: 0 },
    pressureMode: 'none',
    samples: {
      x: new Float64Array([RECT.cx - RECT.w / 2, RECT.cx + RECT.w / 2]),
      y: new Float64Array([RECT.cy - RECT.h / 2, RECT.cy + RECT.h / 2]),
      t: new Float64Array([0, 10]),
    },
  };
  const shaped = shapeSamples({ kind: 4, params: [RECT.cx, RECT.cy, RECT.w, RECT.h, 0] }, raw);
  if (!shaped) throw new Error('the rectangle did not encode');
  const style = withLineStyle(withFill(shaped.style, look.filled), look.lineStyle);
  return [...encodeStroke({ ...shaped, style })];
}

/** One stored stroke: its id, its bytes and the decoded stroke. */
export interface StoredStroke {
  readonly id: string;
  readonly bytes: readonly number[];
  readonly stroke: StrokeData;
}

interface StrokeMap {
  set(k: string, v: unknown): void;
  forEach(fn: (value: unknown, key: string) => void): void;
}

interface SeedHooks {
  readonly services?: {
    seedNotebook(i: {
      pages: number;
      strokesPerPage: number;
      title: string;
    }): Promise<{ notebookId: string; pageIds: readonly string[] }>;
    readonly services: {
      readonly docStore: {
        open(id: string): Promise<{
          getMap(name: string): StrokeMap;
          transact(fn: () => void, origin?: unknown): void;
        }>;
        flush(): Promise<void>;
      };
    };
  };
}

/** A seeded one-page notebook holding only the styled rectangle, open in the editor. */
export async function openEditorWithStyledShape(
  page: Page,
  look: StyledShape,
): Promise<{ readonly notebookId: string; readonly pageId: string }> {
  const bytes = styledShapeBytes(look);
  await page.goto('./');
  await waitForAppReady(page);
  const seeded = await page.evaluate(
    async ({ data, id }) => {
      const { __nen } = globalThis as unknown as { __nen: SeedHooks };
      if (!__nen.services) throw new Error('Missing services hooks');
      const nb = await __nen.services.seedNotebook({
        title: 'Fill and line style',
        pages: 1,
        strokesPerPage: 0,
      });
      const pageId = nb.pageIds[0];
      if (pageId === undefined) throw new Error('no page');
      const doc = await __nen.services.services.docStore.open(`pg:${pageId}`);
      doc.transact(() => {
        doc.getMap('strokes').set(id, new Uint8Array(data));
      }, 'local');
      await __nen.services.services.docStore.flush();
      return { notebookId: nb.notebookId, pageId };
    },
    { data: bytes, id: SHAPE_ID },
  );
  await page.goto(`./#/n/${encodeURIComponent(seeded.notebookId)}`);
  await waitForEditorStrokes(page, 1);
  return seeded;
}

/** Waits until the editor shows its ink tiles and exactly `count` strokes on the current page. */
export async function waitForEditorStrokes(page: Page, count: number): Promise<void> {
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await page.waitForFunction(
    (n) =>
      ((
        globalThis as unknown as { __nen?: { editor?: { strokeIds(): string[] } } }
      ).__nen?.editor?.strokeIds().length ?? -1) === n,
    count,
  );
}

/** Every stroke stored on `pageId`, decoded by the app's codec, in id order. */
export async function pageStrokes(page: Page, pageId: string): Promise<StoredStroke[]> {
  const raw = await page.evaluate(async (id) => {
    const { __nen } = globalThis as unknown as { __nen: SeedHooks };
    if (!__nen.services) throw new Error('Missing services hooks');
    const doc = await __nen.services.services.docStore.open(`pg:${id}`);
    const out: [string, number[]][] = [];
    doc.getMap('strokes').forEach((value, key) => {
      if (value instanceof Uint8Array) out.push([key, [...value]]);
    });
    return out;
  }, pageId);
  return raw
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, bytes]) => {
      const decoded = decodeStroke(new Uint8Array(bytes));
      if (!decoded.ok) throw new Error(`stroke ${id} did not decode: ${decoded.reason}`);
      return { id, bytes, stroke: decoded.stroke };
    });
}

/** The client point (px) of page pt (`x`, `y`) on the mounted page `pageId`. */
export async function pagePoint(
  page: Page,
  pageId: string,
  x: number,
  y: number,
): Promise<{ x: number; y: number }> {
  const box = await pageClientBox(page, pageId);
  if (box === null) throw new Error(`page ${pageId} is not mounted`);
  return ptToClient(box, A4, x, y);
}

/** The viewport-relative point (px) of a client point, for the pen helpers. */
export async function inViewport(
  page: Page,
  client: { readonly x: number; readonly y: number },
): Promise<{ x: number; y: number }> {
  const vp = await page.locator('.viewport').boundingBox();
  if (vp === null) throw new Error('no viewport');
  return { x: client.x - vp.x, y: client.y - vp.y };
}

interface ProbeHooks {
  readonly editor?: {
    probe(
      x: number,
      y: number,
    ): {
      readonly layers: readonly {
        readonly layer: string;
        readonly rgba: readonly [number, number, number, number];
      }[];
    };
  };
}

/** The ink layer's highest alpha (0–255) at each client point (0 where no ink tile covers it). */
export function inkAlphas(
  page: Page,
  points: readonly { readonly x: number; readonly y: number }[],
): Promise<number[]> {
  return page.evaluate((pts) => {
    const editor = (globalThis as unknown as { __nen?: ProbeHooks }).__nen?.editor;
    if (!editor) throw new Error('Missing editor hooks');
    return pts.map((p) => {
      let alpha = 0;
      for (const l of editor.probe(p.x, p.y).layers) {
        if (l.layer === 'ink') alpha = Math.max(alpha, l.rgba[3]);
      }
      return alpha;
    });
  }, points);
}

type Rgba = readonly [number, number, number, number];

/** The base layer's colour (paper, template and shape fills) at each client point (`null` where no tile covers it). */
export function baseRgbas(
  page: Page,
  points: readonly { readonly x: number; readonly y: number }[],
): Promise<(Rgba | null)[]> {
  return page.evaluate((pts) => {
    const editor = (globalThis as unknown as { __nen?: ProbeHooks }).__nen?.editor;
    if (!editor) throw new Error('Missing editor hooks');
    return pts.map(
      (p) => editor.probe(p.x, p.y).layers.find((l) => l.layer === 'base')?.rgba ?? null,
    );
  }, points);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Each channel's median over `samples`; a point no tile covers counts as transparent. */
function medianRgba(samples: readonly (Rgba | null)[]): Rgba {
  const channel = (c: 0 | 1 | 2 | 3): number => median(samples.map((s) => (s === null ? 0 : s[c])));
  return [channel(0), channel(1), channel(2), channel(3)];
}

/** What the base layer shows of the seeded rectangle's fill. */
export interface FillSample {
  /** The largest channel difference (0–255) between the inside and the paper beside the rectangle. */
  readonly tint: number;
  /** The paper beside the rectangle (each channel's median). */
  readonly paper: Rgba;
}

/**
 * Samples the base layer on a 5 × 5 grid (8 pt apart) at the seeded rectangle's centre and on the same grid on the
 * paper 60 pt left of it, in the same rows, so rule lines and grid lines fall alike in both and the medians skip them.
 */
export async function fillSample(page: Page, pageId: string): Promise<FillSample> {
  const box = await pageClientBox(page, pageId);
  if (box === null) throw new Error(`page ${pageId} is not mounted`);
  const grid = (cx: number, cy: number): { x: number; y: number }[] => {
    const out: { x: number; y: number }[] = [];
    for (let i = -2; i <= 2; i += 1) {
      for (let j = -2; j <= 2; j += 1) out.push(ptToClient(box, A4, cx + i * 8, cy + j * 8));
    }
    return out;
  };
  const inside = medianRgba(await baseRgbas(page, grid(RECT.cx, RECT.cy)));
  const paper = medianRgba(await baseRgbas(page, grid(RECT.cx - RECT.w / 2 - 60, RECT.cy)));
  const tint = Math.max(
    Math.abs(inside[0] - paper[0]),
    Math.abs(inside[1] - paper[1]),
    Math.abs(inside[2] - paper[2]),
  );
  return { tint, paper };
}

/** The number of runs of consecutive values above `threshold` (marks along a sampled line). */
export function inkRuns(alphas: readonly number[], threshold = 40): number {
  let runs = 0;
  let inside = false;
  for (const a of alphas) {
    const on = a > threshold;
    if (on && !inside) runs += 1;
    inside = on;
  }
  return runs;
}

/** `count` evenly spaced client points from `a` to `b` (both included). */
export function samplePoints(
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
  count: number,
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const u = count === 1 ? 0 : i / (count - 1);
    out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  }
  return out;
}
