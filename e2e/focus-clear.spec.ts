// FOCUS-CLEAR (WCAG 2.4.11): a control reached by Tab does not rest under the page number, the toolbar or a banner.
// Every covered position is forced by panning the page there before the Tab; none is waited for.
import { openNotebook } from './support/editor.ts';
import {
  importPdfFromLibrary,
  LOCKED_PASSWORD,
  openLibrary,
  waitForImportedEditor,
} from './support/pdf.ts';
import { pointer } from './support/pointer.ts';
import { insertBoxAt, selectTextTool, viewportBox } from './support/text.ts';
import { waitForEditorReady } from './support/settle.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface El {
  tabIndex: number;
  textContent: string;
  style: { cssText: string };
  dataset: Record<string, string>;
  href: string;
  focus(options?: { preventScroll: boolean }): void;
  getBoundingClientRect(): Rect;
  contains(other: unknown): boolean;
  matches(selector: string): boolean;
  append(child: El): void;
}

interface HitDocument {
  elementFromPoint(x: number, y: number): unknown;
  querySelector(selector: string): El;
}

interface Win {
  document: {
    documentElement: { style: { fontSize: string } };
    activeElement: El;
    querySelector(selector: string): El;
    querySelectorAll(selector: string): Iterable<El>;
    createElement(tag: string): El;
  };
  requestAnimationFrame(cb: () => void): void;
  __nen: {
    services: { services: { actions: { invoke(id: string, context: object): unknown } } };
  };
}

const ADD = '[data-end-card-surface] button:first-of-type';
const CHOOSE = '[data-end-card-surface] button:last-of-type';
const LINK = '[data-testid="focus-link"]';
/** What lies over the canvas. */
const BARS =
  '[data-testid="page-indicator-wrap"] button, header button, [data-testid="focus-banner"]';

const LAYOUTS = [
  { name: '320 × 800', width: 320, height: 800, text: '' },
  { name: '320 pt, 200 % text', width: 320, height: 800, text: '200%' },
  { name: 'iPad portrait', width: 820, height: 1180, text: '' },
  { name: 'iPad landscape', width: 1180, height: 820, text: '' },
] as const;

async function frames(page: Page, count = 4): Promise<void> {
  await page.evaluate(async (n) => {
    const g = globalThis as unknown as Win;
    for (let i = 0; i < n; i++)
      await new Promise<void>((done) => {
        g.requestAnimationFrame(done);
      });
  }, count);
}

async function rectOf(page: Page, selector: string): Promise<Rect> {
  return page.evaluate((s) => {
    const r = (globalThis as unknown as Win).document.querySelector(s).getBoundingClientRect();
    const { left, top, right, bottom, width, height } = r;
    return { left, top, right, bottom, width, height };
  }, selector);
}

/** The bars that lie over any part of the element, by their boxes. */
async function barsOver(page: Page, selector: string): Promise<string[]> {
  return page.evaluate(
    ([target, bars]) => {
      const g = globalThis as unknown as Win;
      const at = g.document.querySelector(target ?? '').getBoundingClientRect();
      return [...g.document.querySelectorAll(bars ?? '')]
        .filter((bar) => {
          const b = bar.getBoundingClientRect();
          return (
            b.width > 0 &&
            b.left < at.right &&
            b.right > at.left &&
            b.top < at.bottom &&
            b.bottom > at.top
          );
        })
        .map((bar) => bar.textContent || 'toolbar button');
    },
    [selector, BARS],
  );
}

async function scrollBy(page: Page, dx: number, dy: number): Promise<void> {
  const view = await viewportBox(page);
  await page.mouse.move(view.x + view.w / 2, view.y + view.h / 2);
  await page.mouse.wheel(dx, dy);
  await frames(page);
}

/** Pans until the middle of `selector` is under the middle of `bar`, as far as the page goes. */
async function putUnder(page: Page, selector: string, bar: string): Promise<void> {
  // More than once: a wheel event can move the page less than asked (by the device scale in Chromium).
  for (let i = 0; i < 8; i++) {
    const at = await rectOf(page, selector);
    const over = await rectOf(page, bar);
    const dy = (at.top + at.bottom) / 2 - (over.top + over.bottom) / 2;
    // Across only if the two do not already meet: a wide control need not be centred on the bar.
    const meets = at.left < over.right - 8 && at.right > over.left + 8;
    await scrollBy(page, meets ? 0 : at.left + 24 - (over.left + over.right) / 2, dy);
  }
}

const PILL = '[data-testid="page-indicator-wrap"] button';

async function setUp(page: Page, layout: (typeof LAYOUTS)[number]): Promise<void> {
  await page.setViewportSize({ width: layout.width, height: layout.height });
  await openNotebook(page, 2);
  await page.evaluate((size) => {
    (globalThis as unknown as Win).document.documentElement.style.fontSize = size;
  }, layout.text);
  // Zoomed in, so the page also pans sideways and the card can be brought over the page number at any width.
  await page.evaluate(() => {
    const actions = (globalThis as unknown as Win).__nen.services.services.actions;
    for (let i = 0; i < 3; i++) actions.invoke('view.zoomIn', { screen: 'editor', source: 'menu' });
  });
  await frames(page);
  await scrollBy(page, 0, 100_000);
  await expect(page.locator(CHOOSE)).toBeVisible();
}

async function focus(page: Page, selector: string): Promise<void> {
  await page.evaluate((s) => {
    (globalThis as unknown as Win).document.querySelector(s).focus({ preventScroll: true });
  }, selector);
  await frames(page);
}

/** After the Tab: focused, wholly on the canvas, under no bar, and still so a few frames on. */
async function expectClear(page: Page, selector: string): Promise<void> {
  await expect(page.locator(selector)).toBeFocused();
  await frames(page);
  expect(await barsOver(page, selector)).toEqual([]);
  const at = await rectOf(page, selector);
  const view = await viewportBox(page);
  expect(at.top).toBeGreaterThanOrEqual(view.y);
  expect(at.bottom).toBeLessThanOrEqual(view.y + view.h);
}

/** A link on the last page, at the given spot on screen (the page's own coordinates underneath). */
async function addLink(page: Page, x: number, y: number): Promise<void> {
  await page.evaluate(
    ([cx, cy]: readonly [number, number]) => {
      const g = globalThis as unknown as Win;
      const layers = [...g.document.querySelectorAll('.page .text-layer')];
      const layer = layers.at(-1);
      const paper = [...g.document.querySelectorAll('.page')].at(-1);
      if (!layer || !paper) throw new Error('no last page');
      const at = layer.getBoundingClientRect();
      const scale =
        paper.getBoundingClientRect().width /
        Number.parseFloat((paper.style as unknown as { width: string }).width);
      const link = g.document.createElement('a');
      link.href = 'https://example.com/';
      link.textContent = 'Reading list';
      link.tabIndex = 0;
      link.dataset.testid = 'focus-link';
      link.style.cssText =
        `position:absolute;left:${String((cx - at.left) / scale)}px;` +
        `top:${String((cy - at.top) / scale)}px;font-size:14px;white-space:nowrap`;
      layer.append(link);
    },
    [x, y] as const,
  );
}

for (const layout of LAYOUTS) {
  for (const [name, selector] of [
    ['Add new page', ADD],
    ['Choose template…', CHOOSE],
  ] as const) {
    for (const way of ['Tab', 'Shift+Tab'] as const) {
      test(`${layout.name}: ${way} to "${name}" under the page number brings it clear`, async ({
        page,
      }) => {
        await setUp(page, layout);
        // The control the key starts from: the other button, or one placed just past the card.
        if (way === 'Shift+Tab' && selector === CHOOSE) {
          await page.evaluate(() => {
            const g = globalThis as unknown as Win;
            const after = g.document.createElement('button');
            after.dataset.testid = 'focus-after';
            after.style.cssText = 'position:absolute;top:0;left:50%;opacity:0';
            g.document.querySelector('.column-footer').append(after);
          });
        }
        const from =
          way === 'Tab'
            ? selector === ADD
              ? '.viewport'
              : ADD
            : selector === ADD
              ? CHOOSE
              : '[data-testid="focus-after"]';
        await focus(page, from);
        await putUnder(page, selector, PILL);
        expect(await barsOver(page, selector)).not.toEqual([]);
        await page.keyboard.press(way);
        await expectClear(page, selector);
      });
    }
  }

  for (const way of ['Tab', 'Shift+Tab'] as const) {
    for (const bar of ['page number', 'toolbar', 'banner'] as const) {
      test(`${layout.name}: ${way} to a link on the last page under the ${bar} brings it clear`, async ({
        page,
      }) => {
        await setUp(page, layout);
        if (bar === 'banner') {
          await page.evaluate(() => {
            const g = globalThis as unknown as Win;
            const banner = g.document.createElement('div');
            banner.dataset.testid = 'focus-banner';
            banner.textContent = 'banner';
            banner.style.cssText = 'height:120px;background:#9373D1;pointer-events:auto';
            const main = g.document.querySelector('#nen-main') as unknown as {
              previousElementSibling: El;
            };
            main.previousElementSibling.append(banner);
          });
        }
        await scrollBy(page, 0, -600);
        const view = await viewportBox(page);
        const over =
          bar === 'page number' ? PILL : bar === 'banner' ? '[data-testid="focus-banner"]' : null;
        const target = over
          ? await rectOf(page, over)
          : await page.evaluate(() => {
              const all = [
                ...(globalThis as unknown as Win).document.querySelectorAll('header button'),
              ];
              const last = all.at(-1);
              if (!last) throw new Error('no header button');
              const r = last.getBoundingClientRect();
              return { left: r.left - 40, top: r.top, width: r.width, height: r.height };
            });
        // Focus first, then place the link: what the key starts from may itself move the page.
        // Shift+Tab comes back from the first control after the pages: the card's first button.
        await focus(page, way === 'Tab' ? '.viewport' : ADD);
        await addLink(
          page,
          Math.max(view.x + 8, target.left + 8),
          target.top + target.height / 2 - 8,
        );
        expect(await barsOver(page, LINK)).not.toEqual([]);
        await page.keyboard.press(way);
        await expectClear(page, LINK);
      });
    }
  }
}

test('a control that is not covered does not move the page', async ({ page }) => {
  await setUp(page, LAYOUTS[2]);
  await focus(page, ADD);
  expect(await barsOver(page, CHOOSE)).toEqual([]);
  const before = await rectOf(page, CHOOSE);
  await page.keyboard.press('Tab');
  await expect(page.locator(CHOOSE)).toBeFocused();
  await frames(page);
  expect(await rectOf(page, CHOOSE)).toEqual(before);
});

test('focus given without Tab leaves a covered control where it is', async ({ page }) => {
  await setUp(page, LAYOUTS[0]);
  await putUnder(page, CHOOSE, PILL);
  const before = await rectOf(page, CHOOSE);
  await focus(page, CHOOSE);
  expect(await rectOf(page, CHOOSE)).toEqual(before);
});

test('Tab does not move the page while a Pencil or mouse holds it', async ({ page }) => {
  await setUp(page, LAYOUTS[0]);
  await focus(page, ADD);
  await putUnder(page, CHOOSE, PILL);
  const before = await rectOf(page, CHOOSE);
  const view = await viewportBox(page);
  await page.mouse.move(view.x + view.w / 2, view.y + 120);
  await page.mouse.down();
  await focus(page, ADD);
  await page.keyboard.press('Tab');
  await expect(page.locator(CHOOSE)).toBeFocused();
  await frames(page);
  expect(await rectOf(page, CHOOSE)).toEqual(before);
  await page.mouse.up();
});

/** A 1180 × 820 canvas, a text box being typed in, its top 12 px under the toolbar, the focus on the format bar. */
async function textBoxUnderToolbar(page: Page, lines: number): Promise<number> {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openNotebook(page, 3);
  await selectTextTool(page);
  const view = await viewportBox(page);
  await insertBoxAt(page, view.w * 0.1, view.h * 0.45);
  for (let i = 0; i < lines; i++) {
    await page.keyboard.type('A fairly long line of notes that fills the width of the box');
    if (i < lines - 1) await page.keyboard.press('Enter');
  }
  await frames(page);
  const toolbar = Math.max(
    ...(
      await page.evaluate(() =>
        [...(globalThis as unknown as Win).document.querySelectorAll('header button')].map(
          (b) => b.getBoundingClientRect().bottom,
        ),
      )
    ).filter((bottom) => bottom < 200), // the toolbar, not the page number at the bottom
  );
  await page.mouse.move(view.x + view.w - 60, view.y + view.h / 2);
  for (let i = 0; i < 8; i++) {
    const at = await rectOf(page, EDITOR);
    await page.mouse.wheel(0, at.top - (toolbar - 12));
    await frames(page);
  }
  await page.keyboard.press('Tab');
  await expect(page.getByRole('toolbar', { name: 'Text formatting' })).toContainText('H1');
  await expect(page.locator(EDITOR)).not.toBeFocused();
  await frames(page);
  return toolbar;
}

const EDITOR = '.text-layer [contenteditable="true"]';

for (const lines of [2, 11]) {
  test(`Shift+Tab from the format bar into a ${String(lines)}-line text box makes one small move`, async ({
    page,
    browserName,
  }) => {
    // Chromium focuses the box a frame after the key, so it counts as given back by the app and nothing moves.
    test.skip(browserName !== 'webkit', 'WebKit only');
    const toolbar = await textBoxUnderToolbar(page, lines);
    const before = await rectOf(page, EDITOR);
    expect(before.top).toBeLessThan(toolbar);
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator(EDITOR)).toBeFocused();
    await frames(page, 10);
    const after = await rectOf(page, EDITOR);
    expect(after.top).toBeGreaterThanOrEqual(toolbar);
    expect(after.top - before.top).toBeLessThan(40);
  });
}

test('a control under the selection bar, which follows the page, stays where it is', async ({
  page,
}) => {
  await setUp(page, LAYOUTS[3]);
  await openNotebook(page, 1);
  const stroke = pointer(page, 'pen', 81);
  await stroke.path([
    { x: 420, y: 420 },
    { x: 520, y: 440 },
    { x: 620, y: 420 },
  ]);
  await frames(page);
  await page.evaluate(() => {
    const actions = (globalThis as unknown as Win).__nen.services.services.actions;
    actions.invoke('edit.selectAll', { screen: 'editor', source: 'menu' });
  });
  const bar = page.getByRole('toolbar', { name: 'Selection actions' });
  await expect(bar).toBeVisible();
  await frames(page);
  const box = await bar.boundingBox();
  if (!box) throw new Error('no selection bar');
  await addLink(page, box.x + 12, box.y + 14);
  await focus(page, '.viewport');
  const before = await rectOf(page, LINK);
  await page.keyboard.press('Tab');
  await expect(page.locator(LINK)).toBeFocused();
  await frames(page);
  expect(await rectOf(page, LINK)).toEqual(before);
});

test('one Tab makes at most 200 hit tests, whatever the size of the control', async ({ page }) => {
  await setUp(page, LAYOUTS[3]);
  const view = await viewportBox(page);
  await addLink(page, view.x + 100, view.y + 60);
  await page.evaluate(() => {
    const g = globalThis as unknown as Win;
    const link = g.document.querySelector('[data-testid="focus-link"]');
    link.style.cssText +=
      ';display:block;width:900px;height:700px;transform-origin:0 0;transform:scale(0.5)';
    const sheet = g.document.querySelector('.page');
    const real = sheet.getBoundingClientRect().width;
    const scale = real / Number.parseFloat((sheet.style as unknown as { width: string }).width);
    link.style.cssText += `;transform:scale(${String(1 / scale)})`;
    const hits = g as unknown as { hits: number; document: HitDocument };
    const original = hits.document.elementFromPoint.bind(hits.document);
    hits.hits = 0;
    hits.document.elementFromPoint = (x, y) => {
      hits.hits += 1;
      return original(x, y);
    };
  });
  await focus(page, '.viewport');
  await page.keyboard.press('Tab');
  await expect(page.locator(LINK)).toBeFocused();
  await frames(page);
  const hits = await page.evaluate(() => (globalThis as unknown as { hits: number }).hits);
  expect(hits).toBeGreaterThan(0);
  expect(hits).toBeLessThanOrEqual(200);
});

for (const lost of ['the window blurs', 'the page is hidden', 'a pointer lands'] as const) {
  test(`a Tab whose keyup is lost is forgotten when ${lost}`, async ({ page }) => {
    await setUp(page, LAYOUTS[0]);
    await focus(page, ADD);
    await putUnder(page, CHOOSE, PILL);
    const before = await rectOf(page, CHOOSE);
    await page.evaluate((how) => {
      const g = globalThis as unknown as Win & {
        dispatchEvent(event: unknown): boolean;
        Event: new (type: string) => unknown;
        KeyboardEvent: new (type: string, init: object) => unknown;
      };
      g.dispatchEvent(new g.KeyboardEvent('keydown', { key: 'Tab' }));
      if (how === 'the window blurs') g.dispatchEvent(new g.Event('blur'));
      else if (how === 'the page is hidden') {
        (g.document as unknown as typeof g).dispatchEvent(new g.Event('visibilitychange'));
      } else g.dispatchEvent(new g.Event('pointerdown'));
    }, lost);
    await focus(page, CHOOSE);
    expect(await rectOf(page, CHOOSE)).toEqual(before);
  });
}

/** How many points of a 9 × 5 grid on the element are under something outside the canvas. */
async function coveredPoints(page: Page, selector: string): Promise<number> {
  return page.evaluate((s) => {
    const { document } = globalThis as unknown as { document: HitDocument };
    const r = document.querySelector(s).getBoundingClientRect();
    const view = document.querySelector('.viewport');
    let covered = 0;
    for (let i = 0; i <= 8; i++)
      for (let j = 0; j <= 4; j++) {
        const hit = document.elementFromPoint(
          r.left + 1 + ((r.width - 2) * i) / 8,
          r.top + 1 + ((r.height - 2) * j) / 4,
        );
        if (hit && !view.contains(hit)) covered += 1;
      }
    return covered;
  }, selector);
}

for (const [width, height] of [
  [1440, 900],
  [1180, 820],
] as const) {
  test(`${String(width)} × ${String(height)}: Shift+Tab to a link at the top of page 1 covers it no more than the top of the note does`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openNotebook(page, 1);
    await frames(page);
    const view = await viewportBox(page);
    const sheet = await rectOf(page, '.page');
    await addLink(page, sheet.left + (sheet.right - sheet.left) * 0.35, sheet.top + 8);
    const atTop = await coveredPoints(page, LINK);
    await scrollBy(page, 0, 100_000);
    await focus(page, '[data-end-card-surface] button');
    await expect(page.locator(LINK)).toBeAttached();
    expect((await rectOf(page, LINK)).bottom).toBeLessThan(view.y + view.h);
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator(LINK)).toBeFocused();
    await frames(page);
    expect(await coveredPoints(page, LINK)).toBeLessThanOrEqual(atTop);
  });
}

test('a link under a locked PDF page’s unlock button, which follows the page, stays where it is', async ({
  page,
}) => {
  await openLibrary(page);
  await importPdfFromLibrary(page, 'locked.pdf');
  const prompt = page.getByRole('alertdialog', { name: 'Enter PDF password' });
  await prompt.getByLabel('Password').fill(LOCKED_PASSWORD);
  await prompt.getByRole('button', { name: 'Unlock' }).click();
  await waitForImportedEditor(page);
  await expect(page.getByTestId('pdf-host-pills')).toHaveCount(0, { timeout: 60_000 });
  // The password lives in memory only, so the pages are locked again.
  await page.reload();
  await waitForAppReady(page);
  await waitForEditorReady(page, 30_000);
  const unlock = page.locator('[data-testid="pdf-page-badge"][data-kind="locked"] button').first();
  await expect(unlock).toBeVisible({ timeout: 30_000 });
  await frames(page);
  const box = await unlock.boundingBox();
  if (!box) throw new Error('no unlock button');
  await addLink(page, box.x + 12, box.y + box.height / 2 - 8);
  await focus(page, '.viewport');
  const before = await rectOf(page, LINK);
  await page.keyboard.press('Tab');
  await expect(page.locator(LINK)).toBeFocused();
  await frames(page);
  expect(await rectOf(page, LINK)).toEqual(before);
});
