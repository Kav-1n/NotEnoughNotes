import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { fingerDrag, fingerPinch } from './support/fingers.ts';
import { expectImageCount, insertViaPicker, makeImage } from './support/images.ts';
import { setColorScheme } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';
import { insertBoxAt, selectTextTool } from './support/text.ts';

async function activeToolId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen: { editor: { snapshot(t: 'tool'): { activeId: string | null } } };
    };
    return g.__nen.editor.snapshot('tool').activeId;
  });
}

interface DomGlobal {
  readonly document: {
    querySelector(sel: string): {
      dispatchEvent(ev: unknown): boolean;
      getBoundingClientRect(): { left: number; top: number; width: number; height: number };
    } | null;
    dispatchEvent(ev: unknown): boolean;
  };
  readonly PointerEvent: new (type: string, init: Record<string, unknown>) => unknown;
  readonly KeyboardEvent: new (type: string, init: Record<string, unknown>) => unknown;
}

async function longPressButton(
  locator: Locator,
  pointerType: 'touch' | 'pen',
  holdMs = 520,
): Promise<void> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('button has no bounding box');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await locator.evaluate(
    (el, args) => {
      const g = globalThis as unknown as DomGlobal;
      const target = el as unknown as { dispatchEvent(ev: unknown): boolean };
      target.dispatchEvent(
        new g.PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerId: 41,
          pointerType: args.pointerType,
          clientX: args.x,
          clientY: args.y,
          button: 0,
          buttons: 1,
        }),
      );
    },
    { pointerType, x, y },
  );
  await locator.page().waitForTimeout(holdMs);
  await locator.evaluate(
    (el, args) => {
      const g = globalThis as unknown as DomGlobal;
      const target = el as unknown as { dispatchEvent(ev: unknown): boolean };
      target.dispatchEvent(
        new g.PointerEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerId: 41,
          pointerType: args.pointerType,
          clientX: args.x,
          clientY: args.y,
          button: 0,
          buttons: 0,
        }),
      );
    },
    { pointerType, x, y },
  );
}

async function dispatchOptionDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  opts: {
    pointerType: 'pen' | 'touch' | 'mouse';
    altKey?: boolean;
    cancel?: 'palm' | 'escape';
  },
): Promise<void> {
  const { pointerType, altKey = true, cancel } = opts;
  const steps = cancel === 'palm' ? 2 : 6;
  await page.evaluate(
    async ({ fromPt, toPt, ptType, alt, cancelMode, n }) => {
      const g = globalThis as unknown as DomGlobal;
      const target = g.document.querySelector('.viewport');
      if (!target) throw new Error('missing .viewport');
      const fire = (type: string, x: number, y: number, buttons: number) => {
        target.dispatchEvent(
          new g.PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            isPrimary: true,
            pointerId: 77,
            pointerType: ptType,
            clientX: x,
            clientY: y,
            button: 0,
            buttons,
            altKey: alt,
          }),
        );
      };
      fire('pointerdown', fromPt.x, fromPt.y, 1);
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const x = fromPt.x + (toPt.x - fromPt.x) * t;
        const y = fromPt.y + (toPt.y - fromPt.y) * t;
        fire('pointermove', x, y, 1);
        if (cancelMode !== 'palm') {
          await new Promise((r) => setTimeout(r, 12));
        }
      }
      if (cancelMode === 'palm') {
        fire('pointercancel', toPt.x, toPt.y, 0);
      } else if (cancelMode === 'escape') {
        g.document.dispatchEvent(
          new g.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
        fire('pointerup', toPt.x, toPt.y, 0);
      } else {
        fire('pointerup', toPt.x, toPt.y, 0);
      }
    },
    { fromPt: from, toPt: to, ptType: pointerType, alt: altKey, cancelMode: cancel, n: steps },
  );
}

test('[INK-5][TXT-1] lock/unlock Text, Eraser and Shape via touch/pen long-press, right-click, ContextMenu key and popover switches', async ({
  page,
}) => {
  await openEditor(page);
  const toolbar = page.locator('[data-nen-toolbar="writing"]');
  await expect(toolbar).toBeVisible();

  // Default state: Shape is locked ("Shapes, locked"), Text & Eraser are unlocked
  const shapeBtn = toolbar.locator('[data-item-id="shapes"]');
  const textBtn = toolbar.locator('[data-item-id="text"]');
  const eraserBtn = toolbar.locator('[data-item-id="eraser"]');

  if (await shapeBtn.isVisible()) {
    await expect(shapeBtn).toHaveAttribute('data-tool-locked', 'true');
    await expect(shapeBtn).toHaveAttribute('aria-label', 'Shapes, locked');
  }
  await expect(eraserBtn).not.toHaveAttribute('data-tool-locked', 'true');

  // 1) Unlocked Text returns to previous tool (ballpoint) after finishing a text box
  await selectTextTool(page);
  await expect.poll(() => activeToolId(page)).toBe('text');
  await insertBoxAt(page, 180, 220);
  await page.keyboard.type('First box');
  await page.keyboard.press('Escape');
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');

  // 2) Lock Text via touch long-press (or via action if Text is in More on narrow viewports)
  if (await textBtn.isVisible()) {
    await longPressButton(textBtn, 'touch');
    const menu = page.getByRole('menu', { name: 'Text box' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitemcheckbox', { name: 'Keep tool selected' }).click();
    await expect(textBtn).toHaveAttribute('data-tool-locked', 'true');
    await expect(textBtn).toHaveAttribute('aria-label', 'Text box, locked');
  } else {
    await invokeAction(page, 'tool.toggleLock', { toolId: 'text' });
  }

  // Locked Text stays active after finishing a text box so a second tap places another box
  await expect.poll(() => activeToolId(page)).toBe('text');
  await insertBoxAt(page, 180, 320);
  await page.keyboard.type('Second box');
  await page.keyboard.press('Escape');
  await expect.poll(() => activeToolId(page)).toBe('text');
  await insertBoxAt(page, 180, 420);
  await page.keyboard.type('Third box');
  await page.keyboard.press('Escape');
  await expect.poll(() => activeToolId(page)).toBe('text');
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(3);

  // 3) Unlock Text via Text options popover switch
  if (await textBtn.isVisible()) {
    await textBtn.click();
    const lockSwitch = page.getByRole('switch', { name: 'Keep tool selected' });
    await expect(lockSwitch).toBeVisible();
    await expect(lockSwitch).toHaveAttribute('aria-checked', 'true');
    await expectNoAxeViolations(page);
    await lockSwitch.click();
    await expect(lockSwitch).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await expect(textBtn).not.toHaveAttribute('data-tool-locked', 'true');
    await expect(textBtn).toHaveAttribute('aria-label', 'Text box');
  }

  // 4) Lock Eraser via pen long-press, verify F3 aria-checked false -> true, then right-click, F4 focus return, N3 Enter
  await longPressButton(eraserBtn, 'pen');
  const eraserMenu = page.getByRole('menu', { name: 'Eraser' });
  await expect(eraserMenu).toBeVisible();
  const lockItem = eraserMenu.getByRole('menuitemcheckbox', { name: 'Keep tool selected' });
  await expect(lockItem).toHaveAttribute('aria-checked', 'false');
  await lockItem.click();
  await expect(eraserBtn).toHaveAttribute('data-tool-locked', 'true');
  await expect(eraserBtn).toHaveAttribute('aria-label', 'Eraser, locked');

  // Re-open menu via touch long-press: verify F3 aria-checked is now 'true' and F4 Escape returns focus to Eraser
  await longPressButton(eraserBtn, 'touch');
  await expect(
    page.getByRole('menu', { name: 'Eraser' }).getByRole('menuitemcheckbox', {
      name: 'Keep tool selected',
    }),
  ).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(eraserBtn).toBeFocused();

  // Verify Eraser options switch ("Return to previous tool after lifting") is now OFF
  await eraserBtn.click();
  const autoDeselectSwitch = page.getByRole('switch', {
    name: 'Return to previous tool after lifting',
  });
  await expect(autoDeselectSwitch).toBeVisible();
  await expect(autoDeselectSwitch).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');

  // Right-click Eraser unlocks it
  await eraserBtn.click({ button: 'right' });
  await expect(page.getByRole('menu', { name: 'Eraser' })).toBeVisible();
  await page.getByRole('menuitemcheckbox', { name: 'Keep tool selected' }).click();
  await expect(eraserBtn).not.toHaveAttribute('data-tool-locked', 'true');

  // N3: right-click + Escape then Enter still activates Eraser (not swallowed)
  await invokeAction(page, 'tool.select:pen');
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
  await eraserBtn.click({ button: 'right' });
  await expect(page.getByRole('menu', { name: 'Eraser' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(eraserBtn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => activeToolId(page)).toBe('eraser');

  // ContextMenu / Shift+F10 key on Eraser opens the menu
  await eraserBtn.focus();
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menu', { name: 'Eraser' })).toBeVisible();
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'dark');
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
});

test('[TXT-1] F1: unlocked Text tap outside makes 0 strokes, next tap places immediately, and chrome clicks keep Text', async ({
  page,
}) => {
  await openEditor(page);
  const toolbar = page.locator('[data-nen-toolbar="writing"]');
  const textBtn = toolbar.locator('[data-item-id="text"]');

  // 1) Tap on empty paper while editing unlocked Text -> 0 pen strokes, returns to ballpoint
  await selectTextTool(page);
  await insertBoxAt(page, 180, 220);
  await page.keyboard.type('Alpha');
  await page.mouse.click(420, 420);
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
  expect(await strokeCount(page)).toBe(0);

  // 2) Select Text again -> very first tap immediately places a box (no stale endedEdit swallow)
  await selectTextTool(page);
  await insertBoxAt(page, 180, 320);
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(1);
  await page.keyboard.type('Beta');

  // 3-4) Clicking or right-clicking active Text button while editing keeps Text
  const textBtnVisible = await textBtn.isVisible();
  if (textBtnVisible) {
    await textBtn.click();
    await expect(page.getByRole('dialog', { name: 'Tool options' })).toBeVisible();
    await expect.poll(() => activeToolId(page)).toBe('text');
    await page.keyboard.press('Escape');

    await insertBoxAt(page, 180, 420);
    await page.keyboard.type('Gamma');
    await textBtn.click({ button: 'right' });
    await expect(page.getByRole('menu', { name: 'Text box' })).toBeVisible();
    await expect.poll(() => activeToolId(page)).toBe('text');
    await page.keyboard.press('Escape');
  }

  // 5) Clicking More while editing -> keeps Text (Beta is still active when Text is in More)
  if (textBtnVisible) {
    await insertBoxAt(page, 180, 500);
    await page.keyboard.type('Delta');
  }
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect.poll(() => activeToolId(page)).toBe('text');
  await page.keyboard.press('Escape');
});

test('[TXT-1] Ruling 10: finger tap on empty paper while editing unlocked Text returns to previous pen with 1 box', async ({
  page,
}) => {
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 180, 220);
  await page.keyboard.type('FingerAlpha');
  const vp = await page.locator('.viewport').boundingBox();
  expect(vp).not.toBeNull();
  if (!vp) return;
  await page.touchscreen.tap(vp.x + 420, vp.y + 420);
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
});

test('[TXT-1] R2: finger tap on active Text button while editing opens Tool options and keeps Text', async ({
  page,
}) => {
  const vp = page.viewportSize();
  test.skip((vp?.width ?? 0) < 1000, 'Text button overflows into More below landscape width');
  await openEditor(page);
  const textBtn = page.locator('[data-nen-toolbar="writing"] [data-item-id="text"]');
  await expect(textBtn).toBeVisible();
  await selectTextTool(page);
  await insertBoxAt(page, 180, 240);
  await page.keyboard.type('TouchChrome');
  await textBtn.tap();
  await expect(page.getByRole('dialog', { name: 'Tool options' })).toBeVisible();
  await expect.poll(() => activeToolId(page)).toBe('text');
  await page.keyboard.press('Escape');
});

test('[TXT-1] R9: one-finger scroll while editing unlocked Text ends the edit and keeps Text', async ({
  page,
}) => {
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 180, 220);
  await page.keyboard.type('ScrollKeep');
  const viewport = page.locator('.viewport');
  await fingerDrag(viewport, [{ x: 420, y: 460 }], { x: 0, y: -180 }, { steps: 10 });
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
  await expect.poll(() => activeToolId(page)).toBe('text');
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
});

async function setDevice(page: Page, key: string, value: unknown): Promise<void> {
  await page.evaluate(
    async ([k, v]) => {
      const g = globalThis as unknown as {
        __nen: {
          services: { services: { device: { set(a: string, b: unknown): Promise<void> } } };
        };
      };
      await g.__nen.services.services.device.set(k, v);
    },
    [key, value] as const,
  );
}

test('[TXT-1] R11: Draw with finger on — finger tap and stroke while editing return when unlocked and stay when locked', async ({
  page,
}) => {
  await openEditor(page);
  await setDevice(page, 'oneFingerMode', 'draw');
  const viewport = page.locator('.viewport');
  const vp = await viewport.boundingBox();
  expect(vp).not.toBeNull();
  if (!vp) return;

  // 1) Unlocked + finger tap on paper -> returns to ballpoint, 1 box, 0 strokes
  await selectTextTool(page);
  await insertBoxAt(page, 180, 220);
  await page.keyboard.type('DrawTap');
  await page.touchscreen.tap(vp.x + 420, vp.y + 420);
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
  expect(await strokeCount(page)).toBe(0);

  // 2) Unlocked + finger stroke on paper -> returns to ballpoint, 1 box, 0 strokes
  const liveBox = page.locator('.text-layer [contenteditable="true"]');
  const drawTapBox = page.locator('.text-layer [data-item-id]').first();
  const reenterDrawTap = async (): Promise<{ x: number; y: number }> => {
    await invokeAction(page, 'view.zoomFit');
    await expect(drawTapBox).toBeVisible();
    // T14q: under load the zoom-fit transform can land a frame or more after
    // the action resolves; measuring a stale rect puts the "empty" tap point
    // on the box (R11 4a saw the box stay editing). Wait until the rect is
    // identical across two consecutive double-rAF reads before measuring.
    let prev = '';
    await expect
      .poll(async () => {
        await page.evaluate(
          () =>
            new Promise((resolve) => {
              const g = globalThis as unknown as {
                requestAnimationFrame(cb: () => void): number;
              };
              g.requestAnimationFrame(() => {
                g.requestAnimationFrame(() => {
                  resolve(null);
                });
              });
            }),
        );
        const b = await drawTapBox.boundingBox();
        const cur = b ? [b.x, b.y, b.width, b.height].map((n) => n.toFixed(1)).join(',') : '';
        const stable = cur !== '' && cur === prev;
        prev = cur;
        return stable;
      })
      .toBe(true);
    const box = await drawTapBox.boundingBox();
    expect(box).not.toBeNull();
    if (!box) throw new Error('DrawTap box missing');
    expect(box.y).toBeGreaterThanOrEqual(vp.y + 50);
    expect(box.y + box.height).toBeLessThanOrEqual(vp.y + vp.height - 50);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(liveBox).toBeVisible();
    await expect(liveBox).toBeFocused();
    await expect(liveBox).toHaveText('DrawTap');
    // Empty paper point strictly outside DrawTap and inside viewport
    const emptyX = Math.min(vp.x + vp.width - 80, Math.max(vp.x + 420, box.x + box.width + 80));
    const emptyY = Math.min(vp.y + vp.height - 80, Math.max(vp.y + 420, box.y + box.height + 80));
    return { x: emptyX, y: emptyY };
  };

  await selectTextTool(page);
  const pt2 = await reenterDrawTap();
  await fingerDrag(
    viewport,
    [{ x: pt2.x - vp.x, y: pt2.y - vp.y }],
    { x: 80, y: 40 },
    { steps: 8 },
  );
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
  await expect(liveBox).toHaveCount(0);
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
  expect(await strokeCount(page)).toBe(0);

  // 3) R14: Unlocked + two-finger pinch & two-finger pan -> keeps Text, 1 box, 0 strokes
  await selectTextTool(page);
  const pt3a = await reenterDrawTap();
  await fingerPinch(viewport, {
    center: { x: pt3a.x - vp.x, y: pt3a.y - vp.y },
    startDistance: 120,
    endDistance: 160,
    steps: 6,
  });
  await expect(liveBox).toHaveCount(0);
  await expect.poll(() => activeToolId(page)).toBe('text');
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
  expect(await strokeCount(page)).toBe(0);

  const pt3b = await reenterDrawTap();
  await fingerDrag(
    viewport,
    [
      { x: pt3b.x - vp.x - 40, y: pt3b.y - vp.y },
      { x: pt3b.x - vp.x + 40, y: pt3b.y - vp.y },
    ],
    { x: 0, y: 40 },
    { steps: 6 },
  );
  await expect(liveBox).toHaveCount(0);
  await expect.poll(() => activeToolId(page)).toBe('text');
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
  expect(await strokeCount(page)).toBe(0);

  // 4) Locked + finger tap & finger stroke on paper -> Text stays, 1 box, 0 strokes
  await invokeAction(page, 'tool.toggleLock', { toolId: 'text' });
  const pt4a = await reenterDrawTap();
  await page.touchscreen.tap(pt4a.x, pt4a.y);
  await expect(liveBox).toHaveCount(0);
  await expect.poll(() => activeToolId(page)).toBe('text');
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
  expect(await strokeCount(page)).toBe(0);

  const pt4b = await reenterDrawTap();
  await fingerDrag(
    viewport,
    [{ x: pt4b.x - vp.x, y: pt4b.y - vp.y }],
    { x: 80, y: 40 },
    { steps: 8 },
  );
  await expect(liveBox).toHaveCount(0);
  await expect.poll(() => activeToolId(page)).toBe('text');
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
  expect(await strokeCount(page)).toBe(0);
});

test('[INK-5] @layout toolbar lock badge and Keep tool selected menu fit inside viewport (including right dock)', async ({
  page,
}) => {
  await openEditor(page);
  const toolbar = page.locator('[data-nen-toolbar="writing"]');
  await expect(toolbar).toBeVisible();
  const eraserBtn = toolbar.locator('[data-item-id="eraser"]');
  await expect(eraserBtn).toBeVisible();
  await eraserBtn.click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Eraser' });
  await expect(menu).toBeVisible();

  const vp = page.viewportSize();
  const menuBox = await menu.boundingBox();
  expect(vp).not.toBeNull();
  expect(menuBox).not.toBeNull();
  if (vp && menuBox) {
    expect(menuBox.x).toBeGreaterThanOrEqual(11);
    expect(menuBox.y).toBeGreaterThanOrEqual(11);
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(vp.width - 11);
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(vp.height - 11);
  }
  await menu.getByRole('menuitemcheckbox', { name: 'Keep tool selected' }).click();
  await expect(eraserBtn).toHaveAttribute('data-tool-locked', 'true');

  // F2: right-dock case (on viewports >= 744 pt where vertical side docks apply)
  if (vp && vp.width >= 744) {
    await page.evaluate(() => {
      const g = globalThis as unknown as {
        __nen?: {
          services?: {
            services?: { prefs?: { accessor?: { set(k: string, v: unknown): void } } };
          };
        };
      };
      g.__nen?.services?.services?.prefs?.accessor?.set('toolbar', {
        dock: 'right',
        order: [],
        hidden: [],
      });
    });
    await page.waitForTimeout(150);
    const rightEraser = toolbar.locator('[data-item-id="eraser"]');
    await rightEraser.click({ button: 'right' });
    const rightMenu = page.getByRole('menu', { name: 'Eraser' });
    await expect(rightMenu).toBeVisible();
    const rBox = await rightMenu.boundingBox();
    const anchorBox = await rightEraser.boundingBox();
    expect(rBox).not.toBeNull();
    expect(anchorBox).not.toBeNull();
    if (rBox && anchorBox) {
      expect(rBox.x).toBeGreaterThanOrEqual(11);
      expect(rBox.x + rBox.width).toBeLessThanOrEqual(vp.width - 11);
      // Menu sits to the left of the right-docked anchor
      expect(rBox.x + rBox.width).toBeLessThanOrEqual(anchorBox.x + 2);
    }
    await page.keyboard.press('Escape');
  }
});

test('[SEL-2] Option-drag duplicates mixed selection (stroke + text + image) in one undo step, rolls back on cancel, and supports WCAG 2.5.7 parity', async ({
  page,
}) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // 1) Create stroke + text box + image
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 140, y: 200, pressure: 0.5 },
      { x: 200, y: 215, pressure: 0.6 },
      { x: 250, y: 200, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  await selectTextTool(page);
  await insertBoxAt(page, 160, 260);
  await page.keyboard.type('Note A');
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);

  const img = await makeImage(page, { name: 'box.png', mime: 'image/png', color: '#7151b8' });
  await insertViaPicker(page, [img]);
  await expectImageCount(page, 1);

  // Select all (stroke + text + image)
  expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
  await expect.poll(async () => (await selectionSnapshot(page)).strokeIds.length).toBe(1);
  await expect.poll(async () => (await selectionSnapshot(page)).itemIds.length).toBe(2);

  const boxRect = await page.evaluate(() => {
    const g = globalThis as unknown as DomGlobal & {
      __nen: {
        editor: {
          snapshot(t: 'selection'): {
            bounds: { x: number; y: number; w: number; h: number } | null;
          };
          snapshot(t: 'viewport'): { zoom: number };
        };
      };
    };
    const bounds = g.__nen.editor.snapshot('selection').bounds;
    const zoom = g.__nen.editor.snapshot('viewport').zoom;
    const pageEl = g.document.querySelector('.page');
    if (bounds && pageEl) {
      const r = pageEl.getBoundingClientRect();
      return {
        x: r.left + (bounds.x + bounds.w / 2) * zoom,
        y: r.top + (bounds.y + bounds.h / 2) * zoom,
      };
    }
    const vp = g.document.querySelector('.viewport')?.getBoundingClientRect();
    return vp ? { x: vp.left + vp.width / 2, y: vp.top + vp.height / 2 } : { x: 300, y: 300 };
  });

  // 2) Cancel cases first: palm cancel, Escape, zero-distance lift write nothing
  await dispatchOptionDrag(
    page,
    boxRect,
    { x: boxRect.x + 80, y: boxRect.y + 40 },
    {
      pointerType: 'touch',
      altKey: true,
      cancel: 'palm',
    },
  );
  await page.waitForTimeout(100);
  expect(await strokeCount(page)).toBe(1);

  await dispatchOptionDrag(
    page,
    boxRect,
    { x: boxRect.x + 80, y: boxRect.y + 40 },
    {
      pointerType: 'mouse',
      altKey: true,
      cancel: 'escape',
    },
  );
  await page.waitForTimeout(100);
  expect(await strokeCount(page)).toBe(1);

  await dispatchOptionDrag(
    page,
    boxRect,
    { x: boxRect.x + 2, y: boxRect.y + 1 },
    {
      pointerType: 'touch',
      altKey: true,
    },
  );
  await page.waitForTimeout(100);
  expect(await strokeCount(page)).toBe(1);

  // 3) Real Option-drag with pen -> 2x strokes, 2x text boxes, 2x images in ONE undo step
  const beforeBounds = (await selectionSnapshot(page)).bounds;
  await dispatchOptionDrag(
    page,
    boxRect,
    { x: boxRect.x + 90, y: boxRect.y + 60 },
    {
      pointerType: 'pen',
      altKey: true,
    },
  );
  await expect.poll(() => strokeCount(page)).toBe(2);
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(2);
  await expectImageCount(page, 2);

  const afterBounds = (await selectionSnapshot(page)).bounds;
  expect(afterBounds?.x ?? 0).toBeGreaterThan((beforeBounds?.x ?? 0) + 30);

  // Single Undo removes only the copy
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect.poll(() => strokeCount(page)).toBe(1);
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
  await expectImageCount(page, 1);

  // 4) WCAG 2.5.7 single-pointer parity: Duplicate + More -> Move here
  expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
  const bar = page.getByRole('toolbar', { name: 'Selection actions' });
  await expect(bar).toBeVisible();
  await bar.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect.poll(() => strokeCount(page)).toBe(2);
  await bar.getByRole('button', { name: 'More selection actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Move here' }).click();
  await viewport.click({ position: { x: 420, y: 420 } });
  await expect.poll(() => strokeCount(page)).toBe(2);
});
