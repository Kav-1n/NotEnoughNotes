import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor } from './support/editor.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { expect, test, type Page } from './support/test.ts';

interface PresetsBridge {
  readonly editor?: {
    snapshot(topic: 'tool' | 'toolSettings'): Record<string, unknown>;
  };
  readonly services?: {
    readonly services: {
      readonly actions: {
        get(id: string):
          | {
              readonly title?: string;
              readonly shortcuts?: readonly { readonly key: string; readonly mod?: boolean }[];
            }
          | undefined;
        invoke(
          id: string,
          ctx: { screen: 'editor'; source: 'keyboard' | 'toolbar' | 'menu' | 'radial' },
        ): Promise<unknown>;
      };
      readonly prefs: {
        readonly accessor: {
          setPreset(id: string, value: Record<string, unknown>, order?: string): void;
        };
      };
      readonly device: { set(key: string, value: unknown): Promise<void> };
    };
  };
}

/**
 * Turns B13's one-time tips off. Three distinct tool picks queue the radial palette tip, whose toast sits outside any
 * landmark (axe `region`, a known issue since train 9; b10-search and gestures-keyboard do the same).
 */
async function tipsOff(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const hooks = (globalThis as unknown as { __nen?: PresetsBridge }).__nen?.services;
    if (!hooks) throw new Error('Missing services hooks');
    await hooks.services.device.set('tips.enabled', false);
  });
}

async function setPenWidthAndColor(
  page: Page,
  opts: { pen?: 'Ballpoint' | 'Fountain' | 'Fineliner'; color?: string; width?: string },
): Promise<void> {
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  if ((await penBtn.getAttribute('aria-pressed')) !== 'true') {
    await penBtn.click();
  }
  await penBtn.click();
  const dialog = page.getByRole('dialog', { name: 'Pen options' });
  await expect(dialog).toBeVisible();
  if (opts.pen) {
    await dialog.getByRole('radio', { name: opts.pen, exact: true }).click();
  }
  if (opts.color) {
    await dialog.getByRole('radio', { name: opts.color, exact: true }).click();
  }
  if (opts.width) {
    await dialog.getByRole('button', { name: opts.width, exact: true }).click();
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

test('[TOOL-2] preset slots collapse, save up to 4 with keyboard focus hand-off, reject duplicates, apply, update, rename, remove, reorder, and meet 44x44 + axe', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 820 });
  await openEditor(page);
  await tipsOff(page);

  // 0 presets: exactly one add slot, correctly labelled; zero filled preset buttons
  const addSlots = page.getByRole('button', { name: 'Save current pen as preset', exact: true });
  await expect(addSlots).toHaveCount(1);
  await expect(addSlots.first()).toHaveAttribute('title', 'Save current pen as preset');
  expect(await page.locator('[data-preset-kind="filled"]').count()).toBe(0);

  // Kavin answer 1: switching to Highlighter immediately updates the add well label and tooltip
  await page.getByRole('button', { name: 'Highlighter', exact: true }).click();
  const hlAddSlots = page.getByRole('button', {
    name: 'Save current highlighter as preset',
    exact: true,
  });
  await expect(hlAddSlots).toHaveCount(1);
  await expect(hlAddSlots.first()).toHaveAttribute('title', 'Save current highlighter as preset');
  await expect(addSlots).toHaveCount(0);

  // Switching back to Pen restores the pen label immediately
  await page.getByRole('button', { name: 'Pen', exact: true }).click();
  await expect(addSlots).toHaveCount(1);
  await expect(hlAddSlots).toHaveCount(0);

  // Verify 44x44 target on add slot
  const addBox = await addSlots.first().boundingBox();
  expect(addBox).not.toBeNull();
  expect(addBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(addBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  // Save 1st preset via add slot (in bar: announces in live region, no toast)
  await addSlots.first().click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(1);
  await expect(addSlots).toHaveCount(1);
  await expect(page.locator('[role="status"]').first()).toContainText('Saved as preset 1');
  await expect(page.getByTestId('nen-toast-pill')).toHaveCount(0);

  // Filled slot has width badge, aria-pressed="true", and 44x44 target
  const p1 = page.locator('[data-preset-kind="filled"]').first();
  await expect(p1).toHaveAttribute('aria-pressed', 'true');
  await expect(p1).toHaveAttribute('aria-label', /^Preset 1: Ballpoint, Obsidian, \d+\.\d points$/);
  await expect
    .poll(async () => {
      const box = await p1.boundingBox();
      return Math.min(box?.width ?? 0, box?.height ?? 0);
    })
    .toBeGreaterThanOrEqual(44);

  // Duplicate save announces and adds nothing
  await addSlots.first().click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(1);
  await expect(page.locator('[role="status"]').first()).toContainText('Already saved as preset 1');

  // Save 2nd and 3rd distinct presets
  await setPenWidthAndColor(page, { color: 'Cobalt Blue', width: '4.0 points' });
  await addSlots.first().click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(2);

  await setPenWidthAndColor(page, { pen: 'Fountain', color: 'Lavender', width: '2.0 points' });
  await addSlots.first().click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(3);
  await expect(addSlots).toHaveCount(1);

  // Ruling 3: Enter on the add slot with 3 presets saves preset 4 and hands focus to the new preset 4 slot
  await setPenWidthAndColor(page, { pen: 'Fineliner', color: 'Crimson', width: '1.0 points' });
  await addSlots.first().focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(4);
  await expect(page.locator('[data-item-id="preset4"][data-preset-kind="filled"]')).toBeFocused();

  // At 4 presets: no add slot in bar AND not in More
  await expect(addSlots).toHaveCount(0);
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect(
    page.getByRole('menuitem', { name: 'Save current pen as preset', exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Apply by tap (preset 2: Cobalt Blue Ballpoint 4.0)
  const p2 = page.locator('[data-preset-kind="filled"]').nth(1);
  await p2.click();
  await expect(p2).toHaveAttribute('aria-pressed', 'true');
  await expect(p1).toHaveAttribute('aria-pressed', 'false');

  // TODO(B12): press '1' once the keymap lands
  const key1 = await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    const actions = nen?.services?.services.actions;
    const k = actions?.get('preset.apply:1')?.shortcuts?.[0]?.key;
    await actions?.invoke('preset.apply:1', { screen: 'editor', source: 'keyboard' });
    return k;
  });
  expect(key1).toBe('1');
  await expect(p1).toHaveAttribute('aria-pressed', 'true');

  // Update preset 1 from current
  await setPenWidthAndColor(page, { pen: 'Fountain', color: 'Forest Green', width: '4.0 points' });
  await p1.focus();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Update from current', exact: true }).click();
  await expect(p1).toHaveAttribute('aria-label', 'Preset 1: Fountain, Forest Green, 4.0 points');

  // Rename preset 1 -> changes accessible label
  await p1.focus();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Rename' });
  await input.fill('Lecture Ink');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(p1).toHaveAttribute('aria-label', 'Lecture Ink: Fountain, Forest Green, 4.0 points');

  // Reorder in Manage presets -> bar follows the new order
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  await page.getByRole('button', { name: 'Manage presets', exact: true }).click();
  const moveUps = page.getByRole('button', { name: 'Move up', exact: true });
  await moveUps.nth(1).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-preset-kind="filled"]').first()).toHaveAttribute(
    'aria-label',
    'Preset 1: Ballpoint, Cobalt Blue, 4.0 points',
  );
  await expect(page.locator('[data-preset-kind="filled"]').nth(1)).toHaveAttribute(
    'aria-label',
    'Lecture Ink: Fountain, Forest Green, 4.0 points',
  );

  // Ruling 3: Remove preset 1 -> replacement slot 1 receives focus; add slot returns
  const firstFilled = page.locator('[data-preset-kind="filled"]').first();
  await firstFilled.focus();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Remove', exact: true }).click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(3);
  await expect(addSlots).toHaveCount(1);
  await expect(page.locator('[data-item-id="preset1"][data-preset-kind="filled"]')).toBeFocused();

  // Ruling 3: Remove last filled preset (slot 3) -> focus hands off to the add slot
  const lastFilled = page.locator('[data-item-id="preset3"][data-preset-kind="filled"]');
  await lastFilled.focus();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Remove', exact: true }).click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(2);
  await expect(addSlots.first()).toBeFocused();

  // Axe clean in light and dark (and reduced motion)
  await setReducedMotion(page, 'reduce');
  for (const theme of ['light', 'dark'] as const) {
    await setColorScheme(page, theme);
    await settleTransitions(page);
    await expectNoAxeViolations(page);
  }
});

test('[TOOL-2] at 375 pt compact width, one-line More rows, visible toast confirmation, apply/duplicate/rename/remove, and 44-52 pt row heights', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openEditor(page);
  await tipsOff(page);

  // No preset buttons in the compact bar
  expect(await page.locator('[data-preset-kind]').count()).toBe(0);

  // Open More: 0 presets -> exactly one Save current pen as preset row, one-line height (44-52 pt)
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  const moreAdd = page.getByRole('menuitem', {
    name: 'Save current pen as preset',
    exact: true,
  });
  await expect(moreAdd).toHaveCount(1);
  const addRowBox = await moreAdd.boundingBox();
  expect(addRowBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(addRowBox?.height ?? 0).toBeLessThanOrEqual(52);

  // Ruling 1: Saving through More at 375 pt shows a visible ToastPill confirmation
  await moreAdd.click();
  const toast = page.getByTestId('nen-toast-pill');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Saved as preset 1');

  // Ruling 2: Reopen More -> preset row is one-line (44-52 pt), concise text, full accessible name
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  const moreP1 = page.getByRole('menuitem', {
    name: /^Preset 1: Ballpoint, Obsidian, \d+\.\d points$/,
  });
  await expect(moreP1).toHaveCount(1);
  await expect(moreP1).toContainText('Preset 1');
  await expect(moreP1.locator('[data-detail]')).toHaveAttribute(
    'data-detail',
    /Ballpoint · \d+\.\d/,
  );
  const p1RowBox = await moreP1.boundingBox();
  expect(p1RowBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(p1RowBox?.height ?? 0).toBeLessThanOrEqual(52);

  // Ruling 1 & 8: Duplicate save of a preset in More shows visible toast
  await moreAdd.click();
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Already saved as preset 1');

  // Seed 2 more presets (total 3) -> add row comes first in the presets group and is fully in view without scrolling
  await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    const acc = nen?.services?.services.prefs.accessor;
    acc?.setPreset('c-p2', { tool: 2, color: '#7151B8FF', width: 2.5, stabiliser: 35 });
    acc?.setPreset('c-p3', { tool: 4, color: '#FCE87AFF', width: 16.0, stabiliser: 0 });
  });
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect(moreAdd).toBeVisible();
  // Kavin answer 2 + re-check nit 3: add row is first in the presets run and fully visible without scrolling
  const menuTexts375 = await page
    .getByRole('menu', { name: 'More options' })
    .getByRole('menuitem')
    .allTextContents();
  const addIdx = menuTexts375.findIndex((txt) => txt.includes('Save current pen as preset'));
  const p1Idx = menuTexts375.findIndex((txt) => txt.includes('Preset 1'));
  const p2Idx = menuTexts375.findIndex((txt) => txt.includes('Preset 2'));
  const p3Idx = menuTexts375.findIndex((txt) => txt.includes('Preset 3'));
  expect(addIdx).toBeGreaterThanOrEqual(0);
  expect(p1Idx).toBe(addIdx + 1);
  expect(p2Idx).toBe(addIdx + 2);
  expect(p3Idx).toBe(addIdx + 3);
  await expect(moreAdd).toBeInViewport({ ratio: 1 });
  const addBoxInScroller = await moreAdd.boundingBox();
  const scrollerBox = await page
    .getByRole('menu', { name: 'More options' })
    .locator('..')
    .boundingBox();
  expect(addBoxInScroller).not.toBeNull();
  expect(scrollerBox).not.toBeNull();
  if (addBoxInScroller && scrollerBox) {
    expect(addBoxInScroller.y).toBeGreaterThanOrEqual(scrollerBox.y - 1);
    expect(addBoxInScroller.y + addBoxInScroller.height).toBeLessThanOrEqual(
      scrollerBox.y + scrollerBox.height + 1,
    );
  }

  // Kavin answer 1 & U2 polish finding 1 at 375 pt: check light & dark, Pen & Highlighter active:
  // add row is fully in view at scrollTop 0 and rows are 44 pt tall with no wrap.
  await page.keyboard.press('Escape');
  for (const theme of ['light', 'dark'] as const) {
    await setColorScheme(page, theme);
    for (const activeTool of ['Pen', 'Highlighter'] as const) {
      const toolBtn = page.getByRole('button', { name: activeTool, exact: true });
      const pressed = await toolBtn.getAttribute('aria-pressed');
      if (pressed !== 'true') {
        await toolBtn.click();
      }
      await page.getByRole('button', { name: 'More options', exact: true }).click();
      const expectedAddLabel =
        activeTool === 'Highlighter'
          ? 'Save current highlighter as preset'
          : 'Save current pen as preset';
      const addRow = page.getByRole('menuitem', { name: expectedAddLabel, exact: true });
      await expect(addRow).toHaveCount(1);
      await expect(addRow).toBeInViewport({ ratio: 1 });
      const metrics = await page.evaluate(() => {
        interface DomEl {
          readonly scrollTop: number;
          readonly parentElement: DomEl | null;
          getBoundingClientRect(): { height: number };
        }
        const g = globalThis as unknown as {
          document: {
            querySelector(s: string): DomEl | null;
            querySelectorAll(s: string): ArrayLike<DomEl>;
          };
        };
        const menu = g.document.querySelector('[role="menu"]');
        const scroller = menu?.parentElement?.parentElement ?? menu?.parentElement ?? null;
        const rows = Array.from(g.document.querySelectorAll('[role="menu"] [role="menuitem"]'));
        return {
          scrollTop: scroller?.scrollTop ?? -1,
          heights: rows.map((r) => r.getBoundingClientRect().height),
        };
      });
      expect(metrics.scrollTop).toBe(0);
      for (const h of metrics.heights) {
        expect(h).toBeGreaterThanOrEqual(44);
        expect(h).toBeLessThanOrEqual(48);
      }
      await page.keyboard.press('Escape');
    }
  }
  await setColorScheme(page, 'light');
  await page.getByRole('button', { name: 'Pen', exact: true }).click();

  // U2 polish finding 1: Pen options compact sheet keeps shared 20 px inline padding so its first body child
  // aligns with its title (same x within 1 px).
  await page.getByRole('button', { name: 'Pen', exact: true }).click();
  const penOptionsDialog = page.getByRole('dialog', { name: 'Pen options' });
  await expect(penOptionsDialog).toBeVisible();
  const penTitleBox = await penOptionsDialog.locator('h2').boundingBox();
  const penBodyFirstBox = await penOptionsDialog
    .locator('h2')
    .locator('xpath=../following-sibling::div[1]/*[1]')
    .boundingBox();
  expect(penTitleBox).not.toBeNull();
  expect(penBodyFirstBox).not.toBeNull();
  if (penTitleBox && penBodyFirstBox) {
    expect(Math.abs(penBodyFirstBox.x - penTitleBox.x)).toBeLessThanOrEqual(1);
  }
  await page.keyboard.press('Escape');
  await expect(penOptionsDialog).toHaveCount(0);

  await page.getByRole('button', { name: 'More options', exact: true }).click();

  // Ruling 4: At 375 pt, 3 presets, 200% root font size -> every preset label has width > 0,
  // no non-preset row truncates (scrollWidth <= clientWidth), and every row is >= 44 pt tall.
  await page.evaluate(() => {
    (
      globalThis as unknown as {
        document: { documentElement: { style: { fontSize: string } } };
      }
    ).document.documentElement.style.fontSize = '200%';
  });
  await settleTransitions(page);
  const largeTextMetrics = await page.evaluate(() => {
    interface DomEl {
      readonly scrollWidth: number;
      readonly clientWidth: number;
      getBoundingClientRect(): { width: number; height: number };
      querySelector(s: string): DomEl | null;
    }
    const g = globalThis as unknown as {
      document: {
        querySelectorAll(s: string): ArrayLike<DomEl>;
      };
    };
    const items = Array.from(g.document.querySelectorAll('[role="menu"] [role="menuitem"]'));
    return items.map((el) => {
      const hasDetail = el.querySelector('[data-detail]') !== null;
      const lead = el.querySelector('span');
      const labelSpan = lead?.querySelector('span:last-child') ?? null;
      return {
        hasDetail,
        rowHeight: el.getBoundingClientRect().height,
        labelWidth: labelSpan ? labelSpan.getBoundingClientRect().width : 0,
        labelScrollWidth: labelSpan ? labelSpan.scrollWidth : 0,
        labelClientWidth: labelSpan ? labelSpan.clientWidth : 0,
      };
    });
  });
  expect(largeTextMetrics.length).toBeGreaterThan(3);
  for (const row of largeTextMetrics) {
    expect(row.rowHeight).toBeGreaterThanOrEqual(44);
    if (row.hasDetail) {
      expect(row.labelWidth).toBeGreaterThan(0);
    } else {
      expect(row.labelScrollWidth).toBeLessThanOrEqual(row.labelClientWidth + 1);
    }
  }
  await page.evaluate(() => {
    (
      globalThis as unknown as {
        document: { documentElement: { style: { fontSize: string } } };
      }
    ).document.documentElement.style.fontSize = '';
  });
  await settleTransitions(page);

  const moreP2 = page.getByRole('menuitem', {
    name: 'Preset 2: Fountain, Lavender, 2.5 points',
  });
  await moreP2.scrollIntoViewIfNeeded();
  await moreP2.click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
        return (nen?.editor?.snapshot('tool') as { readonly activeId?: string } | undefined)
          ?.activeId;
      }),
    )
    .toBe('fountain');

  // TODO(B13): rename through Settings once B13 registers the #/settings routes
  // (real ToolbarPresetsSection -> MoreMenu rename is covered by component test in presets.test.tsx)
  await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    nen?.services?.services.prefs.accessor.setPreset('c-p2', {
      name: 'Compact Ink',
      tool: 2,
      color: '#7151B8FF',
      width: 2.5,
      stabiliser: 35,
    });
  });
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect(
    page.getByRole('menuitem', { name: 'Compact Ink: Fountain, Lavender, 2.5 points' }),
  ).toHaveCount(1);
  await page.keyboard.press('Escape');

  // Seed 4th preset -> More has 4 presets and NO add row
  await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    nen?.services?.services.prefs.accessor.setPreset('c-p4', {
      tool: 1,
      color: '#1D5EC4FF',
      width: 3.0,
      stabiliser: 20,
    });
  });
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect(moreAdd).toHaveCount(0);
  await expect(
    page.getByRole('menuitem', { name: 'Preset 4: Ballpoint, Cobalt Blue, 3.0 points' }),
  ).toHaveCount(1);

  await expect(toast).toHaveCount(0, { timeout: 6000 });
  await setColorScheme(page, 'light');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');

  // Remove via Manage presets at 375 pt -> add row returns in More
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  await page.getByRole('button', { name: 'Manage presets', exact: true }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).first().click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect(moreAdd).toHaveCount(1);
});

test('[TOOL-2] portrait 820x1180 (k = 2) and 1180x820 off-bar toast confirmation for save and duplicate', async ({
  page,
}) => {
  // Ruling 8: portrait 820x1180 shows k = 2 preset slots in the bar
  await page.setViewportSize({ width: 820, height: 1180 });
  await openEditor(page);
  await tipsOff(page);
  await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    const acc = nen?.services?.services.prefs.accessor;
    acc?.setPreset('p-1', { tool: 1, color: '#191820FF', width: 1.5, stabiliser: 20 }, 'a0');
    acc?.setPreset('p-2', { tool: 1, color: '#1D5EC4FF', width: 3.0, stabiliser: 20 }, 'a1');
    acc?.setPreset('p-3', { tool: 2, color: '#7151B8FF', width: 2.5, stabiliser: 35 }, 'a2');
  });
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(2);
  await expect(page.locator('[data-preset-kind="add"]')).toHaveCount(0);

  // Preset 3 and the add row live in More
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect(
    page.getByRole('menuitem', { name: 'Preset 3: Fountain, Lavender, 2.5 points' }),
  ).toHaveCount(1);
  await expect(
    page.getByRole('menuitem', { name: 'Save current pen as preset', exact: true }),
  ).toHaveCount(1);
  await page.keyboard.press('Escape');

  // Ruling 1: 1180x820 (k = 3) with 3 presets -> saving preset 4 through More shows visible toast
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(3);
  await expect(page.locator('[data-preset-kind="add"]')).toHaveCount(0);

  await setPenWidthAndColor(page, { pen: 'Fineliner', color: 'Crimson', width: '1.0 points' });
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save current pen as preset', exact: true }).click();
  const toast = page.getByTestId('nen-toast-pill');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Saved as preset 4');

  // Ruling 1: duplicate of preset 4 (which lives in More at 1180) shows visible toast
  await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    await nen?.services?.services.actions.invoke('preset.saveCurrent', {
      screen: 'editor',
      source: 'menu',
    });
  });
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Already saved as preset 4');
});

test('[TOOL-2] large text badge cap (150% and 200%) and dark/high-contrast ring specificity', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 820 });
  await openEditor(page);
  await tipsOff(page);

  await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    const acc = nen?.services?.services.prefs.accessor;
    acc?.setPreset('s-p1', { tool: 1, color: '#191820FF', width: 2.0, stabiliser: 0 }, 'a0');
    acc?.setPreset('s-p2', { tool: 4, color: '#FCE87AFF', width: 16.0, stabiliser: 0 }, 'a1');
  });
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(2);

  // Ruling 4: at 150% and 200% root font size, width badge is capped at 12px and stays inside the 40pt ring
  for (const pct of ['150%', '200%'] as const) {
    await page.evaluate((size) => {
      (
        globalThis as unknown as { document: { documentElement: { style: { fontSize: string } } } }
      ).document.documentElement.style.fontSize = size;
    }, pct);
    await settleTransitions(page);

    const metrics = await page.evaluate(() => {
      const doc = (
        globalThis as unknown as {
          document: {
            querySelectorAll(sel: string): ArrayLike<{
              getBoundingClientRect(): {
                left: number;
                right: number;
                top: number;
                bottom: number;
              };
              lastElementChild: {
                getBoundingClientRect(): {
                  left: number;
                  right: number;
                  top: number;
                  bottom: number;
                };
              } | null;
            }>;
          };
          getComputedStyle(el: unknown): { fontSize: string };
        }
      ).document;
      const g = globalThis as unknown as {
        getComputedStyle(el: unknown): { fontSize: string };
      };
      const faces = Array.from(doc.querySelectorAll('[data-preset-face="true"]'));
      return faces.map((face) => {
        const fr = face.getBoundingClientRect();
        const badge = face.lastElementChild;
        const br = badge?.getBoundingClientRect();
        const fs = badge ? Number.parseFloat(g.getComputedStyle(badge).fontSize) : 0;
        return {
          fontSize: fs,
          inside:
            br !== undefined &&
            br.left >= fr.left - 0.5 &&
            br.right <= fr.right + 0.5 &&
            br.top >= fr.top - 0.5 &&
            br.bottom <= fr.bottom + 0.5,
        };
      });
    });
    expect(metrics.length).toBe(2);
    for (const m of metrics) {
      expect(m.fontSize).toBeLessThanOrEqual(12);
      expect(m.inside).toBe(true);
    }
  }
  await page.evaluate(() => {
    (
      globalThis as unknown as { document: { documentElement: { style: { fontSize: string } } } }
    ).document.documentElement.style.fontSize = '';
  });

  // Ruling 5(a): Dark theme duplicate highlight on an unselected slot gets --border-accent, not #32323c
  await setReducedMotion(page, 'reduce');
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  // Switch to Eraser so s-p1 is unselected, then trigger duplicate save (buildPresetValueFromCurrent uses penType=ballpoint -> matches s-p1)
  await page.getByRole('button', { name: 'Eraser', exact: true }).first().click();
  await expect(page.locator('[data-item-id="preset1"]')).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Save current pen as preset', exact: true }).click();
  await expect(page.locator('[data-item-id="preset1"]')).toHaveAttribute(
    'data-preset-feedback',
    'highlight',
  );
  await expect
    .poll(() =>
      page.evaluate(() => {
        const face = (
          globalThis as unknown as { document: { querySelector(s: string): unknown } }
        ).document.querySelector('[data-item-id="preset1"] [data-preset-face="true"]');
        return (
          globalThis as unknown as { getComputedStyle(el: unknown): { borderTopColor: string } }
        ).getComputedStyle(face).borderTopColor;
      }),
    )
    .toBe('rgb(188, 165, 242)');

  // Ruling 1 (fix2): Media-path high contrast (dark + contrast: more) with NO data-theme or data-contrast attributes
  await page.evaluate(() => {
    const docEl = (
      globalThis as unknown as {
        document: { documentElement: { removeAttribute(k: string): void } };
      }
    ).document.documentElement;
    docEl.removeAttribute('data-theme');
    docEl.removeAttribute('data-contrast');
  });
  await page.emulateMedia({ colorScheme: 'dark', contrast: 'more' });
  await settleTransitions(page);
  const mediaDarkHcBorders = await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { querySelector(s: string): unknown };
      getComputedStyle(el: unknown): { borderTopColor: string };
    };
    const face = g.document.querySelector('[data-item-id="preset2"] [data-preset-face="true"]');
    const well = g.document.querySelector('[data-preset-kind="add"] > span');
    return {
      face: g.getComputedStyle(face).borderTopColor,
      well: g.getComputedStyle(well).borderTopColor,
    };
  });
  expect(mediaDarkHcBorders.face).toBe('rgb(244, 244, 246)');
  expect(mediaDarkHcBorders.well).toBe('rgb(244, 244, 246)');
  await page.emulateMedia({ colorScheme: 'dark', contrast: 'no-preference' });
  await setColorScheme(page, 'dark');

  // Ruling 2 (fix2): Focus Mode hides the toolbar -> saving from radial shows a visible ToastPill
  await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    await nen?.services?.services.actions.invoke('view.focusToggle', {
      screen: 'editor',
      source: 'toolbar',
    });
  });
  await expect(page.locator('[role="toolbar"]')).toHaveCount(0);
  await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    await nen?.services?.services.actions.invoke('tool.select:fineliner', {
      screen: 'editor',
      source: 'radial',
    });
    await nen?.services?.services.actions.invoke('preset.saveCurrent', {
      screen: 'editor',
      source: 'radial',
    });
  });
  const focusToast = page.getByTestId('nen-toast-pill');
  await expect(focusToast).toBeVisible();
  await expect(focusToast).toContainText('Saved as preset 3');
  await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    await nen?.services?.services.actions.invoke('view.focusToggle', {
      screen: 'editor',
      source: 'toolbar',
    });
  });
  await expect(page.locator('[data-item-id="preset2"]')).toBeVisible();

  // Ruling 5(b): Dark theme with data-contrast="more" -> unselected ring and add well get #f4f4f6, not #32323c
  await page.evaluate(() => {
    (
      globalThis as unknown as {
        document: { documentElement: { setAttribute(k: string, v: string): void } };
      }
    ).document.documentElement.setAttribute('data-contrast', 'more');
  });
  await settleTransitions(page);
  const darkHcBorders = await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { querySelector(s: string): unknown };
      getComputedStyle(el: unknown): { borderTopColor: string };
    };
    const face = g.document.querySelector('[data-item-id="preset2"] [data-preset-face="true"]');
    const well = g.document.querySelector('[data-preset-kind="add"] > span');
    return {
      face: g.getComputedStyle(face).borderTopColor,
      well: g.getComputedStyle(well).borderTopColor,
    };
  });
  expect(darkHcBorders.face).toBe('rgb(244, 244, 246)');
  expect(darkHcBorders.well).toBe('rgb(244, 244, 246)');

  // Ruling 5(c): Light theme with data-contrast="more" -> selected ring (3px accent) differs from unselected (2px #111114)
  await setColorScheme(page, 'light');
  await page.locator('[data-item-id="preset1"]').click();
  await expect(page.locator('[data-item-id="preset1"]')).toHaveAttribute('aria-pressed', 'true');
  await settleTransitions(page);
  const lightHc = await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { querySelector(s: string): unknown };
      getComputedStyle(el: unknown): { borderTopWidth: string; borderTopColor: string };
    };
    const sel = g.document.querySelector('[data-item-id="preset1"] [data-preset-face="true"]');
    const unsel = g.document.querySelector('[data-item-id="preset2"] [data-preset-face="true"]');
    return {
      selWidth: g.getComputedStyle(sel).borderTopWidth,
      selColor: g.getComputedStyle(sel).borderTopColor,
      unselWidth: g.getComputedStyle(unsel).borderTopWidth,
      unselColor: g.getComputedStyle(unsel).borderTopColor,
    };
  });
  expect(lightHc.selWidth).toBe('3px');
  expect(lightHc.selColor).toBe('rgb(147, 115, 209)');
  expect(lightHc.unselWidth).toBe('2px');
  expect(lightHc.unselColor).toBe('rgb(17, 17, 20)');
});
