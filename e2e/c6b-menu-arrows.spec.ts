/**
 * C6b end to end: the More menu uses the room it has (T14o), the selection bar fits a 320 pt Split View (T14p), and
 * dashed and dotted arrows draw whole heads (T14m).
 *
 * - The fullest More menu that can appear (one Ballpoint line or polyline: Size, Arrowheads, Line style) shows every
 *   row without scrolling at 1180 × 820 and 820 × 1180 where the room beside the bar holds it; 1590bcc3 capped every
 *   menu at 60 % of the viewport height (492 pt in landscape), so it scrolled. Either menu is as tall as the smaller
 *   of its rows and its room, and it scrolls only past the room.
 * - At 320 × 800 the menu scrolls, the edges hiding rows fade (`data-fade`), and focus brings each row clear of the
 *   fade: the arrow keys, Home and End in the menu, and focus moving into the size and style rows below it.
 * - Each fade starts at the menu's very edge, over its padding, and ends one band (the scroll padding) in; at either
 *   end of the scroll neither fade covers the focus ring of the first or last row. On 51dc0558 the bands stuck 6 pt
 *   inside the menu's padding, so a strip of the row scrolled out showed crisp above the top one (C6b review minor 1).
 * - At 320 × 800 every bar control fits; Add to Elements (and Duplicate, when it has to) move to a first group of More,
 *   with their labels, and work from there.
 * - A dashed and a dotted arrow draw both heads whole, from the tip to each barb end, while their shafts stay dashed
 *   and dotted; after a cold reload too, when the arrow kit loads after the first paint. The stored strokes keep their
 *   line style and their fit.
 * - A dashed arrow redraws with whole heads after an Arrowheads toggle, Undo, Redo, a recolour and a move.
 */
import { encodeStroke } from '../src/ink/codec/index.ts';
import { lineStyleOf, withLineStyle, type LineStyle } from '../src/ink/lineStyle.ts';
import { withArrowheads } from '../src/ink/shapes/arrow.ts';
import { shapeSamples } from '../src/ink/shapes/index.ts';
import {
  SHAPE_KIND,
  TOOL,
  type ShapeFit,
  type StrokeData,
  type ToolCode,
} from '../src/ink/types.ts';
import {
  inkAlphas,
  inkRuns,
  pagePoint,
  pageStrokes,
  samplePoints,
  waitForEditorStrokes,
} from './support/fillDash.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import {
  expect,
  test,
  waitForAppReady,
  type Locator,
  type Page,
  type TestInfo,
} from './support/test.ts';

/** The menu checks run on the two iPad orientations (and Chromium); the canvas checks on both engines. */
const MENU_PROJECTS = ['webkit-landscape', 'webkit-portrait', 'chromium-landscape'] as const;
const DRAWN = ['chromium-landscape', 'webkit-landscape'] as const;

function onlyOn(testInfo: TestInfo, projects: readonly string[]): void {
  test.skip(!projects.includes(testInfo.project.name), `C6b runs this on ${projects.join(', ')}.`);
}

// region seed
/** The arrows' shaft ends (page pt, x); each arrow is horizontal. */
const SHAFT = { x0: 160, x1: 420 } as const;
const ARROW_ID = 'arrow-1';
const SHAPE_ID = 'shape-1';
/** The seeded closed shape: a dashed Fineliner rectangle (centre, width, height in page pt). */
const RECT = { cx: 300, cy: 260, w: 240, h: 160 } as const;

/** `fit` snapped as the shape tools write it, drawn with `tool` at `width` in line style `look`. */
function styledBytes(fit: ShapeFit, tool: ToolCode, width: number, look: LineStyle): number[] {
  const raw: StrokeData = {
    tool,
    style: { color: '#3D4DB7FF', width, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    algorithmVersion: 1,
    createdAt: { ms: 1_700_000_000_000, counter: 0 },
    pressureMode: 'none',
    samples: {
      x: new Float64Array([0, 1]),
      y: new Float64Array([0, 1]),
      t: new Float64Array([0, 10]),
    },
  };
  const shaped = shapeSamples(fit, raw);
  if (shaped === null) throw new Error('the stroke did not encode');
  return [...encodeStroke({ ...shaped, style: withLineStyle(shaped.style, look) })];
}

/** A Ballpoint arrow along page y = `y` with both heads, in line style `look`. */
function arrowBytes(y: number, look: LineStyle): number[] {
  const width = 2.5;
  const fit = withArrowheads(
    { kind: SHAPE_KIND.line, params: [SHAFT.x0, y, SHAFT.x1, y] },
    { start: true, end: true },
    width,
  );
  return styledBytes(fit, TOOL.ballpoint, width, look);
}

/** The dashed Fineliner rectangle, the closed shape whose menu has Size, Fill shape and Line style. */
function rectBytes(): number[] {
  return styledBytes(
    { kind: SHAPE_KIND.rectangle, params: [RECT.cx, RECT.cy, RECT.w, RECT.h, 0] },
    TOOL.fineliner,
    3,
    'dashed',
  );
}

interface StrokeMap {
  set(k: string, v: unknown): void;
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
      readonly actions: { get(id: string): unknown };
    };
  };
}

/** A seeded one-page notebook holding `strokes` (id → codec bytes), open in the editor. */
async function openSeeded(
  page: Page,
  strokes: Readonly<Record<string, readonly number[]>>,
): Promise<{ readonly notebookId: string; readonly pageId: string }> {
  await page.goto('./');
  await waitForAppReady(page);
  const seeded = await page.evaluate(async (entries) => {
    const { __nen } = globalThis as unknown as { __nen: SeedHooks };
    if (!__nen.services) throw new Error('Missing services hooks');
    const nb = await __nen.services.seedNotebook({
      title: 'Menu and arrows',
      pages: 1,
      strokesPerPage: 0,
    });
    const pageId = nb.pageIds[0];
    if (pageId === undefined) throw new Error('no page');
    const doc = await __nen.services.services.docStore.open(`pg:${pageId}`);
    doc.transact(() => {
      for (const [id, data] of entries) doc.getMap('strokes').set(id, new Uint8Array(data));
    }, 'local');
    await __nen.services.services.docStore.flush();
    return { notebookId: nb.notebookId, pageId };
  }, Object.entries(strokes));
  await page.goto(`./#/n/${encodeURIComponent(seeded.notebookId)}`);
  await waitForEditorStrokes(page, Object.keys(strokes).length);
  return seeded;
}
// endregion seed

// region selection and menu
function selectionBar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Selection actions', exact: true });
}

function moreMenu(page: Page): Locator {
  return page.getByRole('menu', { name: 'More selection actions', exact: true });
}

/** Selects the one stroke `id` with a lasso tap at page pt (`x`, `y`) and waits for its bar. */
async function selectOne(
  page: Page,
  pageId: string,
  x: number,
  y: number,
  id: string,
): Promise<void> {
  // The arrow rows need the arrow actions, which the editor registers once its installs ran.
  await page.waitForFunction(
    () =>
      (globalThis as unknown as { __nen?: SeedHooks }).__nen?.services?.services.actions.get(
        'selection.arrowEnd',
      ) !== undefined,
  );
  expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
  const at = await pagePoint(page, pageId, x, y);
  expect(await invokeAction(page, 'selection.selectAt', undefined, 'toolbar', at)).toBe(true);
  await expect.poll(async () => (await selectionSnapshot(page)).strokeIds).toEqual([id]);
  await expect(selectionBar(page)).toBeVisible();
}

async function openMore(page: Page): Promise<void> {
  await selectionBar(page)
    .getByRole('button', { name: 'More selection actions', exact: true })
    .click();
  await expect(moreMenu(page)).toBeVisible();
}

interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/** The More menu's scroller (the menu and the size and style rows below it), its room and its rows. */
interface MenuLayout {
  /** The rows' full height (px) and the visible part of it. */
  readonly scrollHeight: number;
  readonly clientHeight: number;
  /** The scroller's border box height (px) and its natural height (rows plus borders). */
  readonly height: number;
  readonly natural: number;
  /** The room beside the bar (px): the anchor's `max-height`. */
  readonly room: number;
  /** The edges that hide rows: '', 'top', 'bottom' or 'both'. */
  readonly fade: string;
  /** The fade band's height (px), which the scroller keeps clear of focused rows (`scroll-padding-block`). */
  readonly band: number;
  /** The scroller's padding box and border box (client px), and how far it is scrolled (px). */
  readonly box: Box;
  readonly frame: Box;
  readonly scrollTop: number;
  readonly viewport: { readonly w: number; readonly h: number };
  /** Every row's target (menu items and the controls of the rows below them), in order. */
  readonly rows: readonly (Box & { readonly name: string })[];
  /** The focused element's box, when it is one of `rows`. */
  readonly focused: (Box & { readonly name: string }) | null;
}

/** The DOM members the page functions below read (the e2e project builds without the DOM library). */
interface DomEl {
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly firstElementChild: DomEl | null;
  readonly dataset: Readonly<Record<string, string | undefined>>;
  readonly style: { readonly maxHeight: string };
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
  getBoundingClientRect(): {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
    readonly width: number;
    readonly height: number;
  };
  closest(selector: string): DomEl | null;
  querySelectorAll(selector: string): Iterable<DomEl>;
  scrollTo(options: { readonly top: number }): void;
}

interface DomWindow {
  readonly document: {
    querySelector(selector: string): DomEl | null;
    readonly activeElement: DomEl | null;
  };
  getComputedStyle(
    el: DomEl,
    pseudo?: string,
  ): {
    readonly backgroundColor: string;
    readonly backgroundImage: string;
    readonly borderTopWidth: string;
    readonly borderBottomWidth: string;
    readonly scrollPaddingTop: string;
    readonly outlineStyle: string;
    readonly outlineWidth: string;
    readonly outlineOffset: string;
  };
  readonly innerWidth: number;
  readonly innerHeight: number;
}

function menuLayout(page: Page): Promise<MenuLayout> {
  return page.evaluate(() => {
    const g = globalThis as unknown as DomWindow;
    const menu = g.document.querySelector('[role="menu"][aria-label="More selection actions"]');
    const anchor = menu?.closest('[id$="-more"]') ?? null;
    const scroller = anchor?.firstElementChild ?? null;
    if (anchor === null || scroller === null) throw new Error('no More menu');
    const css = g.getComputedStyle(scroller);
    const borders = parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth);
    const r = scroller.getBoundingClientRect();
    const box = {
      top: r.top + parseFloat(css.borderTopWidth),
      bottom: r.bottom - parseFloat(css.borderBottomWidth),
      left: r.left,
      right: r.right,
    };
    const boxOf = (
      el: DomEl,
    ): { top: number; bottom: number; left: number; right: number; name: string } => {
      const b = el.getBoundingClientRect();
      const name = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, name };
    };
    const targets = [
      ...scroller.querySelectorAll('[role^="menuitem"], button, [role="radio"], [role="switch"]'),
    ].filter((el, i, all) => all.indexOf(el) === i);
    const active = g.document.activeElement;
    return {
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
      height: r.height,
      natural: scroller.scrollHeight + borders,
      room: parseFloat(anchor.style.maxHeight),
      fade: scroller.dataset.fade ?? 'unset',
      band: parseFloat(css.scrollPaddingTop) || 0,
      box,
      frame: { top: r.top, bottom: r.bottom, left: r.left, right: r.right },
      scrollTop: scroller.scrollTop,
      viewport: { w: g.innerWidth, h: g.innerHeight },
      rows: targets.map(boxOf),
      focused: active !== null && targets.includes(active) ? boxOf(active) : null,
    };
  });
}

/** The menu is as tall as the smaller of its rows and its room, and scrolls (fading its lower edge) only past it. */
function expectSizedToRoom(m: MenuLayout): void {
  expect(m.height).toBeCloseTo(Math.min(m.natural, m.room), 0);
  const scrolls = m.natural > m.room + 1;
  expect(m.scrollHeight > m.clientHeight + 1).toBe(scrolls);
  expect(m.fade).toBe(scrolls ? 'bottom' : '');
  expect(m.box.top).toBeGreaterThanOrEqual(0);
  expect(m.box.bottom).toBeLessThanOrEqual(m.viewport.h);
}

/** Every row sits inside the menu's visible box: nothing hides below a scroll. */
function expectEveryRowShown(m: MenuLayout): void {
  expect(m.rows.length).toBeGreaterThan(5);
  for (const row of m.rows) {
    expect(row.top, row.name).toBeGreaterThanOrEqual(m.box.top - 0.5);
    expect(row.bottom, row.name).toBeLessThanOrEqual(m.box.bottom + 0.5);
  }
}

/** The focused row is in view and clear of each fade band showing at an edge (the band passes taps through). */
function expectFocusedClear(m: MenuLayout): void {
  const row = m.focused;
  expect(row).not.toBeNull();
  if (row === null) return;
  const top = m.box.top + (m.fade === 'top' || m.fade === 'both' ? m.band : 0);
  const bottom = m.box.bottom - (m.fade === 'bottom' || m.fade === 'both' ? m.band : 0);
  expect(row.top, row.name).toBeGreaterThanOrEqual(top - 1);
  expect(row.bottom, row.name).toBeLessThanOrEqual(bottom + 1);
}
// endregion selection and menu

// region C6b fix
/**
 * Paints the More menu's fade bands solid magenta, paint only (no box moves), so that a screenshot shows where each
 * band is: a pseudo-element has no client rect, and the bands pass hits through.
 */
const BAND_PROBE = `
  [id$='-more'] > [data-fade='top']::before,
  [id$='-more'] > [data-fade='both']::before,
  [id$='-more'] > [data-fade='bottom']::after,
  [id$='-more'] > [data-fade='both']::after {
    background: rgb(255, 0, 255) !important;
  }
`;

/** A painted fade band (client px): its outer edge, at the menu's edge, and its inner edge, over the rows. */
interface Band {
  readonly outer: number;
  readonly inner: number;
}

interface Bands {
  readonly top: Band | null;
  readonly bottom: Band | null;
  /** How many bands are painted. */
  readonly count: number;
}

/** The fade bands painted across the middle half of the More menu's width (with `BAND_PROBE` applied). */
async function paintedBands(page: Page, m: MenuLayout): Promise<Bands> {
  const x = Math.floor(m.frame.left);
  const y = Math.floor(m.frame.top);
  const clip = { x, y, width: Math.ceil(m.frame.right) - x, height: Math.ceil(m.frame.bottom) - y };
  const png = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
  const scan = await page.evaluate(async (b64) => {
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
    const x0 = Math.round(canvas.width / 4);
    const x1 = Math.round((canvas.width * 3) / 4);
    // A PNG row is band where nine in ten of its middle pixels are magenta; each run is [first row, past its last).
    const runs: [number, number][] = [];
    let start = -1;
    for (let row = 0; row <= canvas.height; row += 1) {
      let hits = 0;
      for (let col = x0; row < canvas.height && col < x1; col += 1) {
        const o = (row * canvas.width + col) * 4;
        if ((data[o] ?? 0) > 200 && (data[o + 1] ?? 255) < 80 && (data[o + 2] ?? 0) > 200)
          hits += 1;
      }
      const band = hits >= 0.9 * (x1 - x0);
      if (band && start < 0) start = row;
      if (!band && start >= 0) {
        runs.push([start, row]);
        start = -1;
      }
    }
    return { height: canvas.height, runs };
  }, png.toString('base64'));
  const scale = scan.height / clip.height;
  const mid = (m.box.top + m.box.bottom) / 2;
  const spans = scan.runs.map(([a, b]) => ({ top: y + a / scale, bottom: y + b / scale }));
  const first = spans.find((s) => s.top < mid);
  const last = [...spans].reverse().find((s) => s.bottom > mid);
  return {
    top: first === undefined ? null : { outer: first.top, inner: first.bottom },
    bottom: last === undefined ? null : { outer: last.bottom, inner: last.top },
    count: spans.length,
  };
}

/** The band covers the menu's padding on its edge: its outer edge on the padding box's `edge`, its inner one `depth` in. */
function expectBandAtEdge(band: Band | null, edge: number, depth: number, label: string): void {
  expect(band, label).not.toBeNull();
  if (band === null) return;
  const at = (v: number): string => v.toFixed(2);
  expect(
    Math.abs(band.outer - edge),
    `${label}: the band's outer edge at ${at(band.outer)}, the menu's edge at ${at(edge)}`,
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(band.inner - (edge + depth)),
    `${label}: the band's inner edge at ${at(band.inner)}, one band in at ${at(edge + depth)}`,
  ).toBeLessThanOrEqual(1);
}

/** The focused control's focus ring (client px): its box grown by the outline's offset and width. */
function focusRing(page: Page): Promise<Box & { readonly name: string; readonly drawn: boolean }> {
  return page.evaluate(() => {
    const g = globalThis as unknown as DomWindow;
    const el = g.document.activeElement;
    if (el === null) throw new Error('nothing has focus');
    const css = g.getComputedStyle(el);
    const drawn = css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0;
    const grow = drawn ? parseFloat(css.outlineOffset) + parseFloat(css.outlineWidth) : 0;
    const r = el.getBoundingClientRect();
    const name = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
    return {
      top: r.top - grow,
      bottom: r.bottom + grow,
      left: r.left - grow,
      right: r.right + grow,
      name,
      drawn,
    };
  });
}

/** The focused control's ring shows whole: drawn, inside the menu's padding box, and clear of each painted band. */
async function expectRingClear(page: Page, m: MenuLayout, bands: Bands): Promise<void> {
  const ring = await focusRing(page);
  expect(ring.drawn, `${ring.name} draws a focus ring`).toBe(true);
  expect(ring.top, ring.name).toBeGreaterThanOrEqual(m.box.top - 0.5);
  expect(ring.bottom, ring.name).toBeLessThanOrEqual(m.box.bottom + 0.5);
  if (bands.top !== null) expect(bands.top.inner, ring.name).toBeLessThanOrEqual(ring.top + 0.5);
  if (bands.bottom !== null) {
    expect(bands.bottom.inner, ring.name).toBeGreaterThanOrEqual(ring.bottom - 0.5);
  }
}
// endregion C6b fix

// region arrow heads
interface Pt {
  readonly x: number;
  readonly y: number;
}

/**
 * The four barbs (tip, barb end) of an arrow polyline with both heads: the start head is vertices 0 to 4
 * (S, R', S, L', S) and the end head the last five (T, L, T, R, T).
 */
function barbs(params: readonly number[]): [Pt, Pt][] {
  const v: Pt[] = [];
  for (let i = 0; i + 1 < params.length; i += 2)
    v.push({ x: params[i] ?? 0, y: params[i + 1] ?? 0 });
  const at = (i: number): Pt => {
    const p = v.at(i);
    if (p === undefined) throw new Error(`no vertex ${String(i)}`);
    return p;
  };
  return [
    [at(0), at(1)],
    [at(0), at(3)],
    [at(-1), at(-4)],
    [at(-1), at(-2)],
  ];
}

/** The ink layer's alpha at `count` points along page pt `a` → `b`, from `from` to `to` of the way. */
async function alphasAlong(
  page: Page,
  pageId: string,
  a: Pt,
  b: Pt,
  count: number,
  from: number,
  to: number,
): Promise<number[]> {
  const lerp = (u: number): Pt => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  const start = await pagePoint(page, pageId, lerp(from).x, lerp(from).y);
  const end = await pagePoint(page, pageId, lerp(to).x, lerp(to).y);
  return inkAlphas(page, samplePoints(start, end, count));
}

/**
 * The weakest ink along the barbs of the stored arrow `id` (of the heads in `heads`), from the tip to 95 % of the way
 * to each barb end.
 */
async function weakestBarbInk(
  page: Page,
  pageId: string,
  id: string,
  heads: { readonly start: boolean; readonly end: boolean } = { start: true, end: true },
): Promise<number> {
  const stored = (await pageStrokes(page, pageId)).find((s) => s.id === id);
  const params = stored?.stroke.shape?.params;
  if (params === undefined) throw new Error(`arrow ${id} has no fit`);
  const all = barbs(params);
  const chosen = [...(heads.start ? all.slice(0, 2) : []), ...(heads.end ? all.slice(2) : [])];
  let weakest = 255;
  for (const [tip, end] of chosen) {
    weakest = Math.min(weakest, ...(await alphasAlong(page, pageId, tip, end, 13, 0, 0.95)));
  }
  return weakest;
}

/** The marks along an arrow's shaft between its heads (dashes or dots). */
async function shaftRuns(page: Page, pageId: string, y: number): Promise<number> {
  const a = { x: SHAFT.x0 + 30, y };
  const b = { x: SHAFT.x1 - 30, y };
  return inkRuns(await alphasAlong(page, pageId, a, b, 400, 0, 1));
}
// endregion arrow heads

test.describe('C6b: More menu room, narrow selection bar, solid arrow heads', () => {
  test('[T14o] the fullest More menu shows every row without scrolling where the room beside the bar holds it', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, MENU_PROJECTS);
    const vp = page.viewportSize();
    if (vp === null) throw new Error('no viewport');
    // Low enough on the page that the bar sits above the arrow with the menu's full height of room above it.
    const arrowY = vp.height > vp.width ? 700 : 480;
    const { pageId } = await openSeeded(page, {
      [ARROW_ID]: arrowBytes(arrowY, 'dotted'),
      [SHAPE_ID]: rectBytes(),
    });

    // (a) One Ballpoint line: Size, Arrowheads and Line style below the menu, the taller of the two menus.
    await selectOne(page, pageId, (SHAFT.x0 + SHAFT.x1) / 2, arrowY, ARROW_ID);
    await openMore(page);
    await expect(page.getByRole('radiogroup', { name: 'Line style' })).toBeVisible();
    await expect.poll(async () => Number.isFinite((await menuLayout(page)).room)).toBe(true);
    const arrow = await menuLayout(page);
    expect(arrow.room).toBeGreaterThanOrEqual(arrow.natural);
    expectEveryRowShown(arrow);
    expectSizedToRoom(arrow);
    expect(arrow.fade).toBe('');
    await page.keyboard.press('Escape');
    await expect(moreMenu(page)).toBeHidden();

    // (b) One closed shape: Size, Fill shape and Line style. It shows whole or scrolls exactly past its room.
    expect(await invokeAction(page, 'selection.clear')).toBe(true);
    await selectOne(page, pageId, RECT.cx - RECT.w / 2, RECT.cy, SHAPE_ID);
    await openMore(page);
    await expect(page.getByRole('switch', { name: 'Fill shape' })).toBeVisible();
    const shape = await menuLayout(page);
    expectSizedToRoom(shape);
    expect(shape.natural).toBeLessThan(arrow.natural);
  });

  test('[T14o] in a short window the More menu scrolls with a fade at each edge hiding rows, and focus brings every row clear of it @layout @slim-only', async ({
    page,
  }) => {
    const { pageId } = await openSeeded(page, { [ARROW_ID]: arrowBytes(480, 'dotted') });
    await selectOne(page, pageId, (SHAFT.x0 + SHAFT.x1) / 2, 480, ARROW_ID);
    await openMore(page);
    await expect.poll(async () => (await menuLayout(page)).fade).toBe('bottom');
    const opened = await menuLayout(page);
    expect(opened.natural).toBeGreaterThan(opened.room + 1);
    expectSizedToRoom(opened);
    expect(opened.band).toBeGreaterThan(0);

    // The arrow keys, Home and End rove over the enabled rows (Move to page… is disabled in a one-page notebook).
    const items = moreMenu(page).locator('[role^="menuitem"]:not([disabled])');
    await items.first().focus();
    await page.keyboard.press('End');
    await expect(items.last()).toBeFocused();
    expectFocusedClear(await menuLayout(page));
    await page.keyboard.press('Home');
    await expect(items.first()).toBeFocused();
    expectFocusedClear(await menuLayout(page));
    const count = await items.count();
    for (let i = 1; i < count; i += 1) {
      await page.keyboard.press('ArrowDown');
      await expect(items.nth(i)).toBeFocused();
      expectFocusedClear(await menuLayout(page));
    }

    // Focus moving into the rows below the menu (Tab, or VoiceOver) scrolls each one clear of the fade.
    const dotted = page
      .getByRole('radiogroup', { name: 'Line style' })
      .getByRole('radio', { name: 'Dotted' });
    await dotted.focus();
    await expect(dotted).toBeFocused();
    await expect.poll(async () => (await menuLayout(page)).fade).toBe('top');
    expectFocusedClear(await menuLayout(page));
    await page.keyboard.press('ArrowLeft');
    await expect(
      page.getByRole('radiogroup', { name: 'Line style' }).getByRole('radio', { name: 'Dashed' }),
    ).toBeFocused();
    expectFocusedClear(await menuLayout(page));

    // Scrolling back to the top hides the top fade and shows the bottom one.
    await page.evaluate(() => {
      const g = globalThis as unknown as DomWindow;
      const menu = g.document.querySelector('[role="menu"][aria-label="More selection actions"]');
      menu?.closest('[id$="-more"]')?.firstElementChild?.scrollTo({ top: 0 });
    });
    await expect.poll(async () => (await menuLayout(page)).fade).toBe('bottom');
  });

  test('[T14o] both fades match the More surface in system dark with Increase Contrast @layout @slim-only', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark', contrast: 'more' });
    const { pageId } = await openSeeded(page, { [ARROW_ID]: arrowBytes(480, 'dotted') });
    await selectOne(page, pageId, (SHAFT.x0 + SHAFT.x1) / 2, 480, ARROW_ID);
    await openMore(page);
    await expect.poll(async () => (await menuLayout(page)).fade).toBe('bottom');
    await page.evaluate(() => {
      const g = globalThis as unknown as DomWindow;
      const menu = g.document.querySelector('[id$="-more"] > [data-fade]');
      if (!menu) throw new Error('no More menu');
      menu.scrollTo({ top: (menu.scrollHeight - menu.clientHeight) / 2 });
    });
    await expect.poll(async () => (await menuLayout(page)).fade).toBe('both');
    const { surface, gradients } = await page.evaluate(() => {
      const g = globalThis as unknown as DomWindow;
      const menu = g.document.querySelector('[id$="-more"] > [data-fade]');
      if (!menu) throw new Error('no More menu');
      return {
        surface: g.getComputedStyle(menu).backgroundColor,
        gradients: ['::before', '::after'].map(
          (pseudo) => g.getComputedStyle(menu, pseudo).backgroundImage,
        ),
      };
    });
    for (const gradient of gradients) expect(gradient).toContain(surface);
  });

  test('[T14o] in a short window each More menu fade covers the menu padding from its very edge, and neither covers the first or last row’s focus ring at the ends of the scroll @layout @slim-only', async ({
    page,
  }) => {
    const { pageId } = await openSeeded(page, { [ARROW_ID]: arrowBytes(480, 'dotted') });
    await selectOne(page, pageId, (SHAFT.x0 + SHAFT.x1) / 2, 480, ARROW_ID);
    await openMore(page);
    await expect.poll(async () => (await menuLayout(page)).fade).toBe('bottom');
    await page.addStyleTag({ content: BAND_PROBE });

    // The top of the scroll, with the first row focused from the keyboard: no top band, and the bottom one covers the
    // menu's bottom padding.
    const items = moreMenu(page).locator('[role^="menuitem"]:not([disabled])');
    await items.first().focus();
    await page.keyboard.press('End');
    await page.keyboard.press('Home');
    await expect(items.first()).toBeFocused();
    await expect
      .poll(async () => {
        const m = await menuLayout(page);
        return m.scrollTop <= 1 && m.fade === 'bottom';
      })
      .toBe(true);
    const top = await menuLayout(page);
    const atTop = await paintedBands(page, top);
    expect(atTop.top).toBeNull();
    expect(atTop.count).toBe(1);
    expectBandAtEdge(
      atTop.bottom,
      top.box.bottom,
      -top.band,
      'scrolled to the top, the bottom band',
    );
    await expectRingClear(page, top, atTop);

    // The end of the scroll, with focus on the last row's control (the checked Dotted radio): no bottom band, and the
    // top one covers the menu's top padding, so nothing of the rows scrolled out shows above it.
    const dotted = page
      .getByRole('radiogroup', { name: 'Line style' })
      .getByRole('radio', { name: 'Dotted' });
    await dotted.focus();
    await expect(dotted).toBeFocused();
    await expect
      .poll(async () => {
        const m = await menuLayout(page);
        return m.scrollTop >= m.scrollHeight - m.clientHeight - 1 && m.fade === 'top';
      })
      .toBe(true);
    const end = await menuLayout(page);
    const atEnd = await paintedBands(page, end);
    expect(atEnd.bottom).toBeNull();
    expect(atEnd.count).toBe(1);
    expectBandAtEdge(atEnd.top, end.box.top, end.band, 'scrolled to the end, the top band');
    await expectRingClear(page, end, atEnd);

    // Halfway: both bands, each from the menu's edge.
    await page.evaluate(() => {
      const g = globalThis as unknown as DomWindow;
      const menu = g.document.querySelector('[role="menu"][aria-label="More selection actions"]');
      const scroller = menu?.closest('[id$="-more"]')?.firstElementChild;
      scroller?.scrollTo({ top: Math.round((scroller.scrollHeight - scroller.clientHeight) / 2) });
    });
    await expect.poll(async () => (await menuLayout(page)).fade).toBe('both');
    const mid = await menuLayout(page);
    const atMid = await paintedBands(page, mid);
    expect(atMid.count).toBe(2);
    expectBandAtEdge(atMid.top, mid.box.top, mid.band, 'halfway, the top band');
    expectBandAtEdge(atMid.bottom, mid.box.bottom, -mid.band, 'halfway, the bottom band');
  });

  test('[T14p] at 320 pt every selection bar control fits, and Add to Elements works from the top of More @layout @slim-only', async ({
    page,
  }) => {
    const { pageId } = await openSeeded(page, { [ARROW_ID]: arrowBytes(480, 'dashed') });
    await selectOne(page, pageId, (SHAFT.x0 + SHAFT.x1) / 2, 480, ARROW_ID);
    const bar = selectionBar(page);
    const fit = await bar.evaluate((node) => {
      const g = globalThis as unknown as DomWindow;
      const el = node as unknown as DomEl;
      const r = el.getBoundingClientRect();
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        bar: { left: r.left, right: r.right },
        vw: g.innerWidth,
        controls: [...el.querySelectorAll('button')].map((b) => {
          const c = b.getBoundingClientRect();
          const name = b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '';
          return { name, left: c.left, right: c.right, w: c.width, h: c.height };
        }),
      };
    });
    expect(fit.scrollWidth).toBeLessThanOrEqual(fit.clientWidth + 1);
    expect(fit.bar.left).toBeGreaterThanOrEqual(0);
    expect(fit.bar.right).toBeLessThanOrEqual(fit.vw);
    expect(fit.controls.length).toBeGreaterThanOrEqual(4);
    for (const c of fit.controls) {
      expect(c.left, c.name).toBeGreaterThanOrEqual(fit.bar.left - 0.5);
      expect(c.right, c.name).toBeLessThanOrEqual(fit.bar.right + 0.5);
      expect(c.w, c.name).toBeGreaterThanOrEqual(44);
      expect(c.h, c.name).toBeGreaterThanOrEqual(44);
    }

    await openMore(page);
    const menu = moreMenu(page);
    // Add to Elements moves first, then Duplicate: each control is in exactly one place.
    await expect(menu.getByRole('menuitem').first()).toHaveAccessibleName('Add to Elements');
    for (const name of ['Add to Elements', 'Duplicate']) {
      const inBar = await bar.getByRole('button', { name, exact: true }).count();
      const inMenu = await menu.getByRole('menuitem', { name, exact: true }).count();
      expect(inBar + inMenu, name).toBe(1);
    }
    const elements = (): Promise<number> =>
      page.evaluate(
        () =>
          (
            globalThis as unknown as { __nen?: { elements?: { count(): number } } }
          ).__nen?.elements?.count() ?? -1,
      );
    const before = await elements();
    expect(before).toBeGreaterThanOrEqual(0);
    await menu.getByRole('menuitem', { name: 'Add to Elements', exact: true }).click();
    await expect.poll(elements).toBe(before + 1);
  });

  test('[T14m] dashed and dotted arrows draw both heads whole and keep their shafts dashed and dotted, also after a cold reload', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, DRAWN);
    const arrows = [
      { id: 'arrow-dashed', y: 200, look: 'dashed' },
      { id: 'arrow-dotted', y: 320, look: 'dotted' },
    ] as const;
    const { pageId } = await openSeeded(
      page,
      Object.fromEntries(arrows.map((a) => [a.id, arrowBytes(a.y, a.look)])),
    );
    const check = async (): Promise<void> => {
      for (const a of arrows) {
        await expect.poll(() => weakestBarbInk(page, pageId, a.id), a.id).toBeGreaterThan(120);
        await expect.poll(() => shaftRuns(page, pageId, a.y), a.id).toBeGreaterThanOrEqual(8);
      }
    };
    await check();

    // A cold reload: the editor paints before the arrow kit lands, then draws the heads whole.
    await page.reload();
    await waitForAppReady(page);
    await waitForEditorStrokes(page, arrows.length);
    await check();
    const stored = await pageStrokes(page, pageId);
    for (const a of arrows) {
      const s = stored.find((x) => x.id === a.id)?.stroke;
      expect(s && lineStyleOf(s), a.id).toBe(a.look);
      expect(s?.shape?.kind, a.id).toBe(SHAPE_KIND.polyline);
    }
  });

  test('[T14m] a dashed arrow redraws with whole heads after an Arrowheads toggle, Undo, Redo, a recolour and a move', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, DRAWN);
    const y = 200;
    const { pageId } = await openSeeded(page, { [ARROW_ID]: arrowBytes(y, 'dashed') });
    await selectOne(page, pageId, (SHAFT.x0 + SHAFT.x1) / 2, y, ARROW_ID);
    /** The page's one stroke: still a dashed polyline, with whole barbs on the heads in `heads`. */
    const whole = async (
      heads: { readonly start: boolean; readonly end: boolean } = { start: true, end: true },
    ): Promise<void> => {
      const stored = await pageStrokes(page, pageId);
      expect(stored).toHaveLength(1);
      const one = stored[0];
      if (one === undefined) return;
      expect(lineStyleOf(one.stroke)).toBe('dashed');
      expect(one.stroke.shape?.kind).toBe(SHAPE_KIND.polyline);
      await expect
        .poll(() => weakestBarbInk(page, pageId, one.id, heads), JSON.stringify(heads))
        .toBeGreaterThan(120);
      await expect.poll(() => shaftRuns(page, pageId, y)).toBeGreaterThanOrEqual(8);
    };
    await whole();

    // More's End arrowhead off, then on again; Undo and Redo replay both.
    expect(await invokeAction(page, 'selection.arrowEnd')).toBe(true);
    await whole({ start: true, end: false });
    expect(await invokeAction(page, 'selection.arrowEnd')).toBe(true);
    await whole();
    expect(await invokeAction(page, 'history.undo')).toBe(true);
    await whole({ start: true, end: false });
    expect(await invokeAction(page, 'history.redo')).toBe(true);
    await whole();

    // A recolour and a move redraw the whole heads where the arrow now is.
    await selectOne(page, pageId, (SHAFT.x0 + SHAFT.x1) / 2, y, ARROW_ID);
    expect(await invokeAction(page, 'selection.recolor', { color: '#C0392BFF' })).toBe(true);
    await expect
      .poll(async () => (await pageStrokes(page, pageId))[0]?.stroke.style.color)
      .not.toBe('#3D4DB7FF');
    await whole();
    const before = (await pageStrokes(page, pageId))[0]?.stroke.shape?.params[0] ?? 0;
    expect(await invokeAction(page, 'selection.nudge:right', undefined, 'keyboard')).toBe(true);
    await expect
      .poll(async () => (await pageStrokes(page, pageId))[0]?.stroke.shape?.params[0] ?? 0)
      .toBeGreaterThan(before);
    await whole();
  });
});
