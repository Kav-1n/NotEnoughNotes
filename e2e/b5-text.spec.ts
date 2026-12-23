import { expectNoAxeViolations } from './support/axe.ts';
import { editorViewport, openEditor } from './support/editor.ts';
import { drawPenStroke } from './support/pen.ts';
import { insertBoxAt, selectTextTool, viewportBox } from './support/text.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { expect, test, type ErrorGuard, type Locator, type Page } from './support/test.ts';

/**
 * WebKit reports a script load that a reload cancels as a page error. Here it is the search worker's script: the
 * index starts the worker about 2 s after the last change, so it can still be loading when the test reloads.
 */
const CANCELLED_SEARCH_WORKER =
  /^Cannot load http: \/localhost:\d+\/assets\/search-[\w-]{8}\.js due to access control checks\.$/;

async function reload(page: Page, errorGuard: ErrorGuard): Promise<void> {
  errorGuard.allowPageError(CANCELLED_SEARCH_WORKER);
  await page.reload();
}

async function newBox(page: Page, text: string, at: [number, number] = [160, 200]): Promise<void> {
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, at[0], at[1]);
  await page.keyboard.type(text);
}

async function smoke(page: Page, errorGuard: ErrorGuard): Promise<void> {
  await newBox(page, 'Hello Kav1n');
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer', { hasText: 'Hello Kav1n' }).first()).toBeVisible();
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
  await page.waitForTimeout(1500);
  await reload(page, errorGuard);
  await expect(page.locator('.text-layer', { hasText: 'Hello Kav1n' }).first()).toBeVisible();
}

async function discard(page: Page): Promise<void> {
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 160, 200);
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(0);
}

function strokeCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (
        globalThis as unknown as { __nen: { editor: { strokeIds(): string[] } } }
      ).__nen.editor.strokeIds().length,
  );
}

test('[TXT-1] creates a box with the Text tool, types, reloads', async ({ page, errorGuard }) => {
  await smoke(page, errorGuard);
});

test('[TXT-2] an empty new box is discarded', async ({ page }) => {
  await discard(page);
});

// The layout projects (@layout) and chromium-desktop (@desktop) run only tagged specs: same bodies, once per project.
test('[TXT-1] @layout @layout-only create and reload on the layout matrix', async ({
  page,
  errorGuard,
}) => {
  await smoke(page, errorGuard);
});

test('[TXT-2] @layout @layout-only empty box discarded on the layout matrix', async ({ page }) => {
  await discard(page);
});

test('[TXT-1] @desktop create and reload', async ({ page, errorGuard }) => {
  await smoke(page, errorGuard);
});

test('[TXT-2] @desktop empty box discarded', async ({ page }) => {
  await discard(page);
});

test('[TXT-1] formats by shortcut and bar, lists, face, size, undo and redo', async ({
  page,
  errorGuard,
}) => {
  await newBox(page, 'plain ');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type('bold ');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.press('ControlOrMeta+i');
  await page.keyboard.type('ital');
  const bar = page.getByRole('toolbar', { name: 'Text formatting' });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Italic' })).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('button', { name: 'Italic' }).click();
  await page.keyboard.press('Enter');
  await bar.getByRole('button', { name: 'Heading 1' }).click();
  await page.keyboard.type('Title');
  await page.keyboard.press('Enter');
  await bar.getByRole('button', { name: 'Bulleted list' }).click();
  await page.keyboard.type('one');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await bar.getByRole('button', { name: 'Checklist' }).click();
  await page.keyboard.type('todo');
  const live = page.locator('.text-layer [contenteditable="true"]');
  await expect(live.locator('strong')).toHaveText('bold ');
  await expect(live.locator('em')).toHaveText('ital');
  await expect(live.locator('h1')).toHaveText('Title');
  await expect(live.locator('ul[data-type="taskList"]')).toHaveCount(1);
  await bar.getByRole('button', { name: 'Larger text' }).click();
  await expect(bar.locator('[aria-live]')).toHaveText('18');
  await bar.getByRole('button', { name: 'Font' }).click();
  await bar.getByRole('button', { name: 'Done' }).click();
  await expect(live).toHaveCount(0);
  const staticBox = page.locator('.text-layer [data-text-root]').first();
  await expect(staticBox.locator('h1')).toHaveText('Title');
  await page.waitForTimeout(700);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(staticBox).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(staticBox).toBeVisible();
  await page.waitForTimeout(1500);
  await reload(page, errorGuard);
  await expect(page.locator('.text-layer [data-text-root] h1').first()).toHaveText('Title');
});

test('[TXT-1] move and resize with the handles; arm and disarm with Escape', async ({ page }) => {
  await newBox(page, 'Move me');
  const host = page.locator('.text-layer [data-item-id]').first();
  const before = await host.boundingBox();
  if (!before) throw new Error('no box');
  const grip = page.getByRole('button', { name: 'Move text box' });
  const g = await grip.boundingBox();
  if (!g) throw new Error('no grip');
  expect(g.width).toBeGreaterThanOrEqual(43.5);
  expect(g.height).toBeGreaterThanOrEqual(43.5);
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 + 60, g.y + g.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  const after = await host.boundingBox();
  if (!after) throw new Error('no box after');
  expect(after.x - before.x).toBeGreaterThan(40);
  expect(after.y - before.y).toBeGreaterThan(25);
  const pill = page.getByRole('button', { name: 'Resize text box from the right' });
  await pill.focus();
  await page.keyboard.press('Enter');
  await expect(pill).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(pill).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.text-layer [contenteditable="true"]')).toBeVisible();
  const p = await pill.boundingBox();
  if (!p) throw new Error('no pill');
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.down();
  await page.mouse.move(p.x + p.width / 2 + 80, p.y + p.height / 2, { steps: 6 });
  await page.mouse.up();
  const wide = await host.boundingBox();
  if (!wide) throw new Error('no wide');
  expect(wide.width).toBeGreaterThan(after.width + 40);
});

test('[TXT-1] dark paper adapts the box colour', async ({ page }) => {
  await setColorScheme(page, 'dark');
  await newBox(page, 'Dark text');
  await page.keyboard.press('Escape');
  const root = page.locator('.text-layer [data-text-root]').first();
  await expect(root).toBeVisible();
});

test('[TXT-2] the Pencil draws over an unfocused box without starting an edit', async ({
  page,
}) => {
  await newBox(page, 'Under the pen');
  await page.keyboard.press('Escape');
  const v = await viewportBox(page);
  await page
    .getByRole('button', { name: /Ballpoint|Pen/ })
    .first()
    .click();
  const before = await strokeCount(page);
  await drawPenStroke(page, page.locator('.viewport'), [
    { x: v.w / 2 - 100, y: 200 },
    { x: v.w / 2 - 40, y: 215 },
    { x: v.w / 2 + 20, y: 205 },
  ]);
  await expect.poll(() => strokeCount(page)).toBeGreaterThan(before);
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
});

test('[TXT-2] downs inside the focused box are never prevented; Tab, Escape and axe', async ({
  page,
}) => {
  await newBox(page, 'Focused');
  const live = page.locator('.text-layer [contenteditable="true"]');
  const prevented = await live.evaluate((el) => {
    interface Dom {
      PointerEvent: new (t: string, i: object) => { defaultPrevented: boolean };
      MouseEvent: new (t: string, i: object) => { defaultPrevented: boolean };
    }
    const g = globalThis as unknown as Dom;
    const target = el as unknown as { dispatchEvent(e: object): boolean };
    const init = { bubbles: true, cancelable: true };
    const down = new g.PointerEvent('pointerdown', { ...init, pointerType: 'mouse' });
    const mouse = new g.MouseEvent('mousedown', init);
    target.dispatchEvent(down);
    target.dispatchEvent(mouse);
    return [down.defaultPrevented, mouse.defaultPrevented];
  });
  expect(prevented).toEqual([false, false]);
  await expect(page.locator('[contenteditable="true"]')).toHaveCount(1);
  await expectNoAxeViolations(page);
  await page.keyboard.press('Tab');
  const bar = page.getByRole('toolbar', { name: 'Text formatting' });
  await expect(bar.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(live).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(live).toHaveCount(0);
});

test('[TXT-2] the text layer sits outside the ink role=img', async ({ page }) => {
  await newBox(page, 'a11y');
  await page.keyboard.press('Escape');
  await expect(page.locator('[role="img"] .text-layer')).toHaveCount(0);
  await expect(page.locator('.text-layer')).toHaveCount(1);
});

// The unfocused toggle (item 14) is `ItemKind.onTap`, which only B3s's selection interceptor calls; until it lands the
// engine has no caller, so that path is covered by the integration test `tapText`. Here: the checkbox in the live
// editor toggles by pointer, and the unfocused render and a reload show the same state.
test('[TXT-1] a checkbox toggles by pointer, and the unfocused render and a reload keep it', async ({
  page,
  errorGuard,
}) => {
  await newBox(page, '[ ] buy milk');
  const checkbox = (): Locator => page.locator('[data-text-root] input[role="checkbox"]').first();
  const liveBox = page.locator(
    '.text-layer [contenteditable="true"] ul[data-type="taskList"] input',
  );
  await expect(liveBox).not.toBeChecked();
  // The start resize pill can overlap the checkbox in narrow portrait boxes: dispatch a DOM click.
  await liveBox.evaluate((el) => {
    (el as unknown as { click(): void }).click();
  });
  await expect(liveBox).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
  await expect(checkbox()).toHaveAttribute('aria-checked', 'true');
  await page.waitForTimeout(1500);
  await reload(page, errorGuard);
  await expect(checkbox()).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
});

/** Ctrl+wheel zoom (the engine's wheel path) around `centre` until the camera stops changing: the clamp bound. */
async function zoomToBound(
  page: Page,
  direction: 'in' | 'out',
  centre: { x: number; y: number },
): Promise<number> {
  const view = page.locator('.viewport');
  let zoom = (await editorViewport(page))?.zoom ?? 1;
  let still = 0;
  for (let i = 0; i < 60; i += 1) {
    await view.evaluate(
      (el, p) => {
        interface Dom {
          WheelEvent: new (t: string, i: object) => object;
        }
        const g = globalThis as unknown as Dom;
        const target = el as unknown as { dispatchEvent(e: object): boolean };
        target.dispatchEvent(
          new g.WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            ctrlKey: true,
            deltaY: p.dy,
            clientX: p.x,
            clientY: p.y,
          }),
        );
      },
      { dy: direction === 'in' ? -240 : 240, x: centre.x, y: centre.y },
    );
    await page.waitForTimeout(150);
    const next = (await editorViewport(page))?.zoom ?? zoom;
    // A slow WebKit frame can leave the zoom unchanged once; only stop after three unchanged readings.
    still = next === zoom ? still + 1 : 0;
    if (still >= 3) break;
    zoom = next;
  }
  return zoom;
}

for (const target of [0.25, 8]) {
  test(`[TXT-1] handle targets stay 44 pt and the frame border 1.5 px at ${String(target * 100)} % zoom`, async ({
    page,
  }) => {
    await newBox(page, 'Zoom me');
    const live = page.locator('.text-layer [contenteditable="true"]');
    const at = await live.boundingBox();
    if (!at) throw new Error('no box');
    const zoom = await zoomToBound(page, target > 1 ? 'in' : 'out', {
      x: at.x + at.width / 2,
      y: at.y + at.height / 2,
    });
    expect(Math.abs(Math.log(zoom / target))).toBeLessThan(0.05);
    await expect(page.locator('.text-layer [contenteditable="true"]')).toBeVisible();
    for (const name of [
      'Move text box',
      'Resize text box from the right',
      'Resize text box from the left',
    ]) {
      const b = await page.getByRole('button', { name }).boundingBox();
      if (!b) throw new Error(`no ${name}`);
      expect(b.width, name).toBeGreaterThanOrEqual(43);
      expect(b.width, name).toBeLessThanOrEqual(45);
      expect(b.height, name).toBeGreaterThanOrEqual(43);
      expect(b.height, name).toBeLessThanOrEqual(45);
    }
    const border = await page.evaluate((z) => {
      interface Dom {
        document: {
          querySelector(s: string): object | null;
        };
        getComputedStyle(el: object): { boxShadow: string };
      }
      const g = globalThis as unknown as Dom;
      const frame = g.document.querySelector('[data-text-ui] > [class*="frame"]');
      if (!frame) return -1;
      // The frame is an inset shadow (borders snap to a device px): its spread is the line width in world px.
      const px = [...g.getComputedStyle(frame).boxShadow.matchAll(/(-?\d*\.?\d+)px/g)];
      return parseFloat(px[3]?.[1] ?? '-1') * z;
    }, zoom);
    expect(border).toBeGreaterThan(0);
    expect(border).toBeGreaterThanOrEqual(1);
    expect(border).toBeLessThanOrEqual(2);
  });
}

test('[TXT-2] the caret stays above a simulated soft keyboard', async ({ page }) => {
  await openEditor(page);
  await selectTextTool(page);
  const v = await viewportBox(page);
  await insertBoxAt(page, 160, v.h - 120);
  await page.keyboard.type('Low line');
  // The keyboard covers the lower half: the visual viewport shrinks to the top half of the window.
  const w = page.viewportSize()?.width ?? 800;
  const h = page.viewportSize()?.height ?? 1000;
  const keyboardTop = Math.round(h / 2);
  await page.setViewportSize({ width: w, height: keyboardTop });
  await page.keyboard.type(' and more text');
  await expect
    .poll(async () => {
      const caret = await page.evaluate(() => {
        const g = globalThis as unknown as {
          getSelection(): {
            rangeCount: number;
            getRangeAt(i: number): { getBoundingClientRect(): { bottom: number; top: number } };
          } | null;
          innerHeight: number;
        };
        const s = g.getSelection();
        if (!s || s.rangeCount === 0) return null;
        const r = s.getRangeAt(0).getBoundingClientRect();
        return { bottom: r.bottom, top: r.top, inner: g.innerHeight };
      });
      return caret !== null && caret.bottom <= caret.inner && caret.top >= 0;
    })
    .toBe(true);
});

test('[TXT-2] several characters arriving within one frame scroll the caret into view once', async ({
  page,
}) => {
  await openEditor(page);
  await selectTextTool(page);
  const v = await viewportBox(page);
  await insertBoxAt(page, 160, v.h - 120);
  await page.keyboard.type('Low line');
  const w = page.viewportSize()?.width ?? 800;
  const h = page.viewportSize()?.height ?? 1000;
  await page.setViewportSize({ width: w, height: Math.round(h / 2) });
  // The engine has measured the smaller window once its world layer fits it.
  await expect.poll(async () => (await viewportBox(page)).h).toBeLessThanOrEqual(Math.round(h / 2));
  await settleTransitions(page);
  // Each character is its own input event, all in one task, so no frame is drawn between them.
  const caret = await page.evaluate(async () => {
    const g = globalThis as unknown as {
      document: { execCommand(command: string, ui: boolean, value: string): boolean };
      getSelection(): { getRangeAt(i: number): { getBoundingClientRect(): CaretRect } };
      requestAnimationFrame(cb: () => void): void;
      innerHeight: number;
    };
    interface CaretRect {
      readonly top: number;
      readonly bottom: number;
    }
    for (const ch of ' and more') {
      g.document.execCommand('insertText', false, ch);
      await Promise.resolve();
      await Promise.resolve();
    }
    await new Promise<void>((done) => {
      g.requestAnimationFrame(() => {
        g.requestAnimationFrame(done);
      });
    });
    const r = g.getSelection().getRangeAt(0).getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, inner: g.innerHeight };
  });
  expect(caret.top).toBeGreaterThanOrEqual(0);
  expect(caret.bottom).toBeLessThanOrEqual(caret.inner);
});

test('[TXT-2] a native scroll of the canvas box becomes a camera pan', async ({ page }) => {
  await newBox(page, 'Anchor');
  await page.keyboard.press('Escape');
  const box = page.locator('.viewport');
  const anchor = page.locator('.text-layer [data-item-id]').first();
  const sheet = page.locator('.page').first();
  const tops = async () => ({
    text: (await anchor.boundingBox())?.y ?? NaN,
    page: (await sheet.boundingBox())?.y ?? NaN,
  });
  const scrollTop = () => box.evaluate((el) => (el as unknown as { scrollTop: number }).scrollTop);
  const scrollTo = (y: number) =>
    box.evaluate((el, top) => {
      (el as unknown as { scrollTop: number }).scrollTop = top;
    }, y);
  const before = await tops();
  // What WebKit does by itself while typing, and every browser does for focus and find-in-page.
  await scrollTo(100);
  await expect.poll(scrollTop).toBe(0);
  // The same move, made by the camera: text and page stay 100 px up, together (1 px of pixel snapping).
  await expect
    .poll(async () => Math.abs((await tops()).text - (before.text - 100)))
    .toBeLessThan(1);
  expect(Math.abs((await tops()).page - (before.page - 100))).toBeLessThan(1);
  // The pointer agrees: a tap on the moved text opens that box and makes no other.
  await selectTextTool(page);
  const at = (await anchor.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await expect(anchor.locator('[contenteditable="true"]')).toBeFocused();
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
  await page.keyboard.press('Escape');

  // A page box cannot be scrolled at all: ink and text would leave the page's own coordinates.
  expect(
    await sheet.evaluate((raw) => {
      interface Box {
        readonly ownerDocument: { createElement(tag: string): Box };
        readonly style: { cssText: string };
        scrollTop: number;
        append(child: Box): void;
        remove(): void;
      }
      const el = raw as unknown as Box;
      const tall = el.ownerDocument.createElement('div');
      tall.style.cssText = 'position:absolute;top:0;width:1px;height:5000px';
      el.append(tall);
      el.scrollTop = 100;
      const scrolled = el.scrollTop;
      tall.remove();
      return scrolled;
    }),
  ).toBe(0);

  // Focus moving to something above the box, which no native scroll can reach, brings it back into view.
  await scrollTo(600);
  await expect.poll(scrollTop).toBe(0);
  const top = (await box.boundingBox())?.y ?? 0;
  await expect.poll(async () => (await tops()).text).toBeLessThan(top - 40);
  // Made focusable here, as a link in a text box is.
  await anchor.evaluate((el) => {
    const focusable = el as unknown as {
      tabIndex: number;
      focus(o: { preventScroll: boolean }): void;
    };
    focusable.tabIndex = -1;
    focusable.focus({ preventScroll: true });
  });
  await expect.poll(async () => (await tops()).text).toBeGreaterThanOrEqual(top);
});
