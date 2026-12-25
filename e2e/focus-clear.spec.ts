// FOCUS-CLEAR (WCAG 2.4.11): a control reached by Tab does not rest under the page number, the toolbar or a banner.
// Every covered position is forced by panning the page there before the Tab; none is waited for.
import { openNotebook } from './support/editor.ts';
import { viewportBox } from './support/text.ts';
import { expect, test, type Page } from './support/test.ts';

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
      const at = layer.getBoundingClientRect();
      const paper = [...g.document.querySelectorAll('.page')].at(-1);
      if (!layer || !paper) throw new Error('no last page');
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
