// TYPE-SCROLL fix 1: a native scroll of the canvas box and the focus reveal must agree, and neither may upset a
// gesture, an animation or the ink. Every order here is forced, never waited for.
import { openNotebook } from './support/editor.ts';
import { fingerFling } from './support/fingers.ts';
import { pointer } from './support/pointer.ts';
import { insertBoxAt, selectTextTool, viewportBox } from './support/text.ts';
import { expect, test, type Page } from './support/test.ts';

interface El {
  tabIndex: number;
  scrollTop: number;
  focus(options?: { preventScroll: boolean }): void;
  blur(): void;
  dispatchEvent(event: unknown): boolean;
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number };
}

interface Win {
  document: { querySelector(selector: string): El | null; activeElement: El };
  FocusEvent: new (type: string, init?: { bubbles: boolean }) => unknown;
  Event: new (type: string) => unknown;
  dispatchEvent(event: unknown): boolean;
  addEventListener(type: string, listener: () => void, options: object): void;
  requestAnimationFrame(cb: () => void): void;
  __nen: {
    editor: { probe(x: number, y: number): { top: { layer: string } | null } };
    services: { services: { actions: { invoke(id: string, context: object): unknown } } };
  };
}

const BOX = '.text-layer [data-item-id]';

async function frames(page: Page, count = 3): Promise<void> {
  await page.evaluate(async (n) => {
    const g = globalThis as unknown as Win;
    for (let i = 0; i < n; i++)
      await new Promise<void>((done) => {
        g.requestAnimationFrame(done);
      });
  }, count);
}

async function invoke(page: Page, id: string): Promise<void> {
  await page.evaluate((action) => {
    const g = globalThis as unknown as Win;
    g.__nen.services.services.actions.invoke(action, { screen: 'editor', source: 'menu' });
  }, id);
}

/** The element's rect relative to the canvas box. */
async function place(page: Page, selector = BOX) {
  const view = await viewportBox(page);
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`no ${selector}`);
  return {
    left: box.x - view.x,
    top: box.y - view.y,
    right: box.x - view.x + box.width,
    bottom: box.y - view.y + box.height,
    viewW: view.w,
    viewH: view.h,
  };
}

/** Where the page sits on screen: moves with every camera pan. */
async function sheet(page: Page) {
  const box = await page.locator('.page').first().boundingBox();
  if (!box) throw new Error('no page');
  return { x: box.x, y: box.y, w: box.width };
}

/** Polls until the element is wholly inside the canvas box (1 px of pixel snapping). */
async function expectShown(page: Page, selector = BOX): Promise<void> {
  await expect
    .poll(async () => {
      const at = await place(page, selector);
      const out = Math.max(-at.left, -at.top, at.right - at.viewW, at.bottom - at.viewH);
      return out <= 1 ? 'shown' : `out by ${String(Math.round(out))}: ${JSON.stringify(at)}`;
    })
    .toBe('shown');
}

async function setUp(page: Page, at: { x: number; fromBottom: number }): Promise<void> {
  await openNotebook(page, 3);
  await selectTextTool(page);
  const view = await viewportBox(page);
  await insertBoxAt(page, at.x, view.h - at.fromBottom);
  await page.keyboard.type('Anchor');
  await page.keyboard.press('Escape');
}

/** Zoomed in, with the view above and to the right of where `setUp` put the box. */
async function zoomUpAndRight(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) await invoke(page, 'view.zoomIn');
  await frames(page);
  const view = await viewportBox(page);
  await page.mouse.move(view.x + view.w / 2, view.y + view.h / 2);
  await page.mouse.wheel(4000, -6000);
  await frames(page);
  const at = await place(page);
  expect(at.right).toBeLessThanOrEqual(0);
  expect(at.top).toBeGreaterThanOrEqual(at.viewH);
}

async function focusBox(page: Page, how: 'focus()' | 'Tab'): Promise<void> {
  await page.locator(BOX).evaluate((el, tab) => {
    const box = el as unknown as El;
    box.tabIndex = 0; // as a link in a text box is
    if (tab)
      (globalThis as unknown as Win).document.querySelector('.viewport')?.focus({
        preventScroll: true,
      });
    else box.focus();
  }, how === 'Tab');
  if (how === 'Tab') await page.keyboard.press('Tab');
  await expect(page.locator(BOX)).toBeFocused();
}

for (const how of ['focus()', 'Tab'] as const) {
  test(`[TXT-2] ${how} on a control left of and below a zoomed view shows it once`, async ({
    page,
  }) => {
    await setUp(page, { x: 90, fromBottom: 120 });
    await zoomUpAndRight(page);
    await focusBox(page, how);
    await frames(page);
    await expectShown(page);
    expect(await page.locator('.viewport').evaluate((el) => (el as unknown as El).scrollTop)).toBe(
      0,
    );
  });

  test(`[TXT-2] ${how} during an animated page jump leaves the control shown and the camera free`, async ({
    page,
  }) => {
    await setUp(page, { x: 90, fromBottom: 120 });
    await invoke(page, 'page.next');
    await frames(page, 3);
    await focusBox(page, how);
    await page.waitForTimeout(600);
    await expectShown(page);
    const before = await sheet(page);
    await page.mouse.wheel(0, 150);
    await expect.poll(async () => (await sheet(page)).y).toBeLessThan(before.y - 50);
  });

  test(`[TXT-2] ${how} with a zoom not drawn yet still shows the control`, async ({ page }) => {
    await setUp(page, { x: 90, fromBottom: 120 });
    await zoomUpAndRight(page);
    // The zoom and the focus change happen in one task, so the browser measures the old drawing. For Tab the zoom is
    // made from the key's own event, just before the browser moves the focus.
    await page.locator(BOX).evaluate((el, tab) => {
      const g = globalThis as unknown as Win;
      const box = el as unknown as El;
      box.tabIndex = 0;
      const zoom = () => {
        g.__nen.services.services.actions.invoke('view.zoomOut', {
          screen: 'editor',
          source: 'menu',
        });
      };
      if (tab) {
        g.document.querySelector('.viewport')?.focus({ preventScroll: true });
        g.addEventListener('keydown', zoom, { capture: true, once: true });
      } else {
        zoom();
        box.focus();
      }
    }, how === 'Tab');
    if (how === 'Tab') await page.keyboard.press('Tab');
    await expect(page.locator(BOX)).toBeFocused();
    await frames(page);
    await expectShown(page);
  });
}

/** What a browser does on leaving and coming back: the same element loses and regains focus, and stays active. */
async function leaveAndReturn(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as Win;
    const active = g.document.activeElement;
    g.dispatchEvent(new g.Event('blur'));
    active.dispatchEvent(new g.FocusEvent('focusout', { bubbles: true }));
    g.dispatchEvent(new g.Event('focus'));
    active.dispatchEvent(new g.FocusEvent('focusin', { bubbles: true }));
  });
}

for (const how of ['focus()', 'Tab'] as const) {
  test(`[TXT-2] the window giving focus back after ${how} does not jump the page`, async ({
    page,
  }) => {
    await setUp(page, { x: 160, fromBottom: 120 });
    await focusBox(page, how);
    await frames(page);
    const view = await viewportBox(page);
    await page.mouse.move(view.x + view.w / 2, view.y + view.h / 2);
    await page.mouse.wheel(0, 2500);
    await frames(page);
    expect((await place(page)).bottom).toBeLessThan(0);
    const before = await sheet(page);
    await leaveAndReturn(page);
    await frames(page);
    expect(await sheet(page)).toEqual(before);
  });
}

test('[TXT-2] focus given back by the window does not jump the page to an open text box', async ({
  page,
}) => {
  await openNotebook(page, 3);
  await selectTextTool(page);
  await insertBoxAt(page, 160, 80);
  await page.keyboard.type('Anchor');
  const view = await viewportBox(page);
  await page.mouse.move(view.x + view.w / 2, view.y + view.h / 2);
  await page.mouse.wheel(0, 700);
  await frames(page);
  expect((await place(page)).bottom).toBeLessThan(0);
  await expect(page.locator('.text-layer [contenteditable="true"]')).toBeFocused();
  const before = await sheet(page);
  await leaveAndReturn(page);
  await frames(page);
  expect(await sheet(page)).toEqual(before);
});

for (const preventScroll of [true, false]) {
  test(`[TXT-2] focus given back by the app (preventScroll ${String(preventScroll)}) leaves the page, Tab back to it does not`, async ({
    page,
  }) => {
    await setUp(page, { x: 160, fromBottom: 120 });
    await focusBox(page, 'focus()');
    await frames(page);
    const view = await viewportBox(page);
    await page.mouse.move(view.x + view.w / 2, view.y + view.h / 2);
    // Scrolled away both ways: the box above the view, then below it.
    for (const wheel of [2500, -5000]) {
      await page.mouse.wheel(0, wheel);
      await frames(page);
      const away = await place(page);
      expect(away.bottom < 0 || away.top > away.viewH).toBe(wheel > 0);
      const before = await sheet(page);
      await page.locator(BOX).evaluate((el, keep) => {
        const box = el as unknown as El;
        box.blur();
        box.focus({ preventScroll: keep });
      }, preventScroll);
      await frames(page);
      await expect(page.locator(BOX)).toBeFocused();
      expect(await sheet(page)).toEqual(before);
    }
    await page.mouse.wheel(0, 7000);
    await frames(page);
    // The user leaving with Shift+Tab and coming back with Tab does go there.
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(page.locator(BOX)).toBeFocused();
    await frames(page);
    await expectShown(page);
  });
}

for (const how of ['focus()', 'Tab'] as const) {
  test(`[APP-1] closing Find leaves the page where it is, focus reached by ${how}`, async ({
    page,
  }) => {
    await openNotebook(page, 3);
    const add = page.getByRole('button', { name: 'Add new page' });
    await expect(add).toBeAttached();
    if (how === 'focus()') await add.focus();
    else {
      await page.locator('.viewport').evaluate((el) => {
        (el as unknown as El).focus({ preventScroll: true });
      });
      await page.keyboard.press('Tab');
    }
    await expect(add).toBeFocused();
    await frames(page);
    const view = await viewportBox(page);
    await page.mouse.move(view.x + view.w / 2, view.y + view.h / 2);
    const mod = await page.evaluate(async () => {
      const { keymap } = (
        globalThis as unknown as {
          __nen: {
            services: {
              services: { keymap: { whenLoaded(): Promise<unknown>; platform: string } };
            };
          };
        }
      ).__nen.services.services;
      await keymap.whenLoaded();
      return keymap.platform === 'apple' ? 'Meta' : 'Control';
    });
    await page.keyboard.press(`${mod}+f`);
    await expect(page.locator('[data-find-bar="true"]')).toBeVisible();
    await page.mouse.wheel(0, -9000);
    await frames(page);
    const before = await sheet(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-find-bar="true"]')).toHaveCount(0);
    await expect(add).toBeFocused();
    await frames(page);
    expect(await sheet(page)).toEqual(before);
  });
}

/** A native scroll by itself, and a focus change, as the two things that can arrive during a gesture. */
async function disturb(page: Page, how: 'scroll' | 'focus()'): Promise<void> {
  if (how === 'focus()') await focusBox(page, how);
  else {
    await page.locator('.viewport').evaluate((el) => {
      (el as unknown as El).scrollTop = 100;
    });
  }
  await frames(page);
  expect(await page.locator('.viewport').evaluate((el) => (el as unknown as El).scrollTop)).toBe(0);
}

/**
 * Starts an animated page jump and scrolls the box while it runs. The jump lasts 300 ms, which a few slow frames use up,
 * so the page's clock is held and moved on by hand, 30 ms a frame. With `penY`, a pen stroke begins while the jump runs
 * and lasts across the scroll; landing stops the jump (PEN-STOP).
 */
function scrollMidJump(
  page: Page,
  penY?: number,
): Promise<{
  /** The page was moving before the pen landed, or before the scroll where there is no pen. */
  jumping: boolean;
  /** The page moved in the two frames just before the scroll. */
  moving: boolean;
  /** The box was left unscrolled. */
  unscrolled: boolean;
}> {
  return page.evaluate(async (y) => {
    const g = globalThis as unknown as Win & {
      PointerEvent: new (type: string, init: object) => unknown;
      performance: { now(): number };
    };
    const realNow = g.performance.now.bind(g.performance);
    let time = realNow();
    g.performance.now = () => time;
    const el = g.document.querySelector('.viewport');
    const sheet = g.document.querySelector('.page');
    if (!el || !sheet) throw new Error('no viewport');
    const box = el.getBoundingClientRect();
    const frame = () =>
      new Promise<void>((done) => {
        time += 30;
        g.requestAnimationFrame(done);
      });
    const send = (type: string, x: number) => {
      if (y === null) return;
      el.dispatchEvent(
        new g.PointerEvent(type, {
          bubbles: true,
          pointerId: 76,
          pointerType: 'pen',
          isPrimary: true,
          clientX: box.left + x,
          clientY: box.top + y,
          pressure: type === 'pointerup' ? 0 : 0.5,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
        }),
      );
    };
    const top = () => sheet.getBoundingClientRect().top;
    const start = top();
    g.__nen.services.services.actions.invoke('page.next', { screen: 'editor', source: 'menu' });
    await frame();
    await frame();
    const jumping = top() !== start;
    send('pointerdown', 120);
    for (let x = 140; x <= 220; x += 20) send('pointermove', x);
    const earlier = top();
    await frame();
    await frame();
    const moving = top() !== earlier;
    el.scrollTop = 100;
    await frame();
    await frame();
    for (let x = 240; x <= 360; x += 20) send('pointermove', x);
    send('pointerup', 360);
    g.performance.now = realNow;
    return { jumping, moving, unscrolled: el.scrollTop === 0 };
  }, penY ?? null);
}

/** Whether there is ink (not paper) at each of the points, in client coordinates. */
function inked(page: Page, points: readonly (readonly [number, number])[]): Promise<boolean[]> {
  return page.evaluate((at) => {
    const g = globalThis as unknown as Win;
    // A pen line is a few pixels thick: look up to 3 px either side of the pen's path.
    return at.map(([x, y]) =>
      [-3, -2, -1, 0, 1, 2, 3].some((dy) => {
        const layer = g.__nen.editor.probe(x, y + dy).top?.layer;
        return layer === 'ink' || layer === 'wet';
      }),
    );
  }, points);
}

/** A pause mid-stroke (the forced scroll) would otherwise straighten the stroke (hold to snap). */
async function disablePenSnap(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen: {
        services: {
          services: { prefs: { accessor: { setGesture(key: string, value: unknown): void } } };
        };
      };
    };
    g.__nen.services.services.prefs.accessor.setGesture('snap.enabled', false);
  });
}

for (const how of ['scroll', 'focus()'] as const) {
  test(`[GEST-1] a ${how} during a pinch keeps the zoom and leaves the camera free`, async ({
    page,
  }) => {
    await setUp(page, { x: 90, fromBottom: 120 });
    const view = await viewportBox(page);
    const [a, b] = [pointer(page, 'touch', 71), pointer(page, 'touch', 72)];
    const mid = { x: view.w / 2, y: view.h / 2 };
    const before = await sheet(page);
    await a.down(mid.x - 60, mid.y);
    await b.down(mid.x + 60, mid.y);
    for (let i = 1; i <= 4; i++) {
      await a.move(mid.x - 60 - i * 15, mid.y);
      await b.move(mid.x + 60 + i * 15, mid.y);
    }
    await frames(page);
    await disturb(page, how);
    for (let i = 5; i <= 8; i++) {
      await a.move(mid.x - 60 - i * 15, mid.y);
      await b.move(mid.x + 60 + i * 15, mid.y);
    }
    await frames(page);
    await a.up();
    await b.up();
    await page.waitForTimeout(800);
    // The fingers ended twice as far apart.
    expect((await sheet(page)).w / before.w).toBeGreaterThan(1.6);
    const after = await sheet(page);
    await page.mouse.move(view.x + mid.x, view.y + mid.y);
    await page.mouse.wheel(0, 150);
    await expect.poll(async () => (await sheet(page)).y).toBeLessThan(after.y - 50);
  });

  test(`[GEST-1] a ${how} during a glide leaves the camera free`, async ({ page }) => {
    await setUp(page, { x: 90, fromBottom: 120 });
    if (how === 'focus()') await zoomUpAndRight(page);
    const view = await viewportBox(page);
    // Two fingers go up at 2.5 px/ms and lift at full speed.
    await fingerFling(
      page.locator('.viewport'),
      [
        { x: 300, y: 600 },
        { x: 420, y: 600 },
      ],
      { x: 0, y: -200 },
    );
    const start = await sheet(page);
    await frames(page, 2);
    expect((await sheet(page)).y).toBeLessThan(start.y); // gliding
    await disturb(page, how);
    await page.waitForTimeout(1500);
    if (how === 'focus()') await expectShown(page);
    const rest = await sheet(page);
    await page.waitForTimeout(200);
    expect(await sheet(page)).toEqual(rest);
    await page.mouse.move(view.x + view.w / 2, view.y + view.h / 2);
    await page.mouse.wheel(0, 150);
    await expect.poll(async () => (await sheet(page)).y).toBeLessThan(rest.y - 50);
  });

  for (const zoomBox of [false, true]) {
    test(`[INK-8] ink written through a ${how} lands where the pen was, Zoom Box ${zoomBox ? 'open' : 'closed'}`, async ({
      page,
    }) => {
      await setUp(page, { x: 90, fromBottom: 120 });
      await disablePenSnap(page);
      // With the box on screen, focusing it would move nothing.
      if (how === 'focus()' && !zoomBox) await zoomUpAndRight(page);
      if (zoomBox) {
        await page.getByRole('button', { name: 'More options', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Zoom box' }).click();
        await expect(page.getByTestId('zoom-box-pane')).toBeVisible();
        await page.waitForTimeout(600);
      }
      await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
      await page.keyboard.press('Escape');
      const view = await viewportBox(page);
      const pen = pointer(page, 'pen', 74);
      const y = view.h / 2;
      await pen.down(120, y);
      for (let x = 140; x <= 220; x += 20) await pen.move(x, y);
      const still = await sheet(page);
      await disturb(page, how);
      expect(await sheet(page), 'the disturbance moved the camera').not.toEqual(still);
      for (let x = 240; x <= 360; x += 20) await pen.move(x, y);
      await pen.up();
      await frames(page);
      const now = await viewportBox(page);
      // The part written after the disturbance is under the pen's own positions.
      // Under the pen there is ink; 40 px below it there is none.
      await expect
        .poll(() =>
          inked(
            page,
            [280, 320, 350].flatMap((x) => [
              [now.x + x, now.y + y] as const,
              [now.x + x, now.y + y + 40] as const,
            ]),
          ),
        )
        .toEqual([true, false, true, false, true, false]);
    });
  }
}

test('[GEST-1] a scroll during an animated page jump leaves the camera free', async ({ page }) => {
  await setUp(page, { x: 90, fromBottom: 120 });
  expect(await scrollMidJump(page)).toEqual({ jumping: true, moving: true, unscrolled: true });
  await page.waitForTimeout(600);
  const rest = await sheet(page);
  await page.waitForTimeout(200);
  expect(await sheet(page)).toEqual(rest);
  const view = await viewportBox(page);
  await page.mouse.move(view.x + view.w / 2, view.y + view.h / 2);
  await page.mouse.wheel(0, 150);
  await expect.poll(async () => (await sheet(page)).y).toBeLessThan(rest.y - 50);
});

test('[INK-8] ink begun during a glide, with a scroll mid-stroke, lands where the pen was', async ({
  page,
}) => {
  await setUp(page, { x: 90, fromBottom: 120 });
  await disablePenSnap(page);
  const view = await viewportBox(page);
  await fingerFling(
    page.locator('.viewport'),
    [
      { x: 300, y: 600 },
      { x: 420, y: 600 },
    ],
    { x: 0, y: -200 },
  );
  await frames(page, 2);
  const pen = pointer(page, 'pen', 75);
  // High on the page with the most room below, so that the stroke starts on a page while the glide is running.
  const starts = [];
  for (const each of await page.locator('.page').all()) {
    const box = await each.boundingBox();
    if (!box) continue;
    const at = Math.max(60, box.y - view.y + 60);
    if (at <= view.h - 60) starts.push({ at, below: box.y - view.y + box.height - at });
  }
  const y = starts.sort((a, b) => b.below - a.below)[0]?.at ?? view.h / 2;
  await pen.down(120, y);
  const atDown = await sheet(page);
  for (let x = 140; x <= 220; x += 20) await pen.move(x, y);
  // The pen stopped the glide (PEN-STOP): the page stands still until the scroll.
  await frames(page);
  expect(await sheet(page)).toEqual(atDown);
  await disturb(page, 'scroll');
  for (let x = 240; x <= 360; x += 20) await pen.move(x, y);
  await pen.up();
  await page.waitForTimeout(600);
  // Under the pen there is ink; 40 px below it there is none.
  await expect
    .poll(() =>
      inked(
        page,
        [280, 320, 350].flatMap((x) => [
          [view.x + x, view.y + y] as const,
          [view.x + x, view.y + y + 40] as const,
        ]),
      ),
    )
    .toEqual([true, false, true, false, true, false]);
});

test('[INK-8] ink begun during a page jump, with a scroll mid-stroke, lands where the pen was', async ({
  page,
}) => {
  await setUp(page, { x: 90, fromBottom: 120 });
  await disablePenSnap(page);
  const view = await viewportBox(page);
  // High on the page, so that the stroke starts on a page while the jump is still carrying it up.
  const y = 90;
  // The page stands still from pen-down until the scroll.
  expect(await scrollMidJump(page, y)).toEqual({ jumping: true, moving: false, unscrolled: true });
  await page.waitForTimeout(600);
  // Under the pen there is ink; 40 px below it there is none.
  await expect
    .poll(() =>
      inked(
        page,
        [280, 320, 350].flatMap((x) => [
          [view.x + x, view.y + y] as const,
          [view.x + x, view.y + y + 40] as const,
        ]),
      ),
    )
    .toEqual([true, false, true, false, true, false]);
});
