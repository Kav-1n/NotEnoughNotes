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
          ctx: { screen: 'editor'; source: 'keyboard' | 'toolbar' | 'menu' },
        ): Promise<unknown>;
      };
      readonly prefs: {
        readonly accessor: {
          setPreset(id: string, value: Record<string, unknown>, order?: string): void;
        };
      };
    };
  };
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
    if (opts.color || opts.width) {
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await penBtn.click();
      await expect(dialog).toBeVisible();
    }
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

test('[TOOL-2] preset slots collapse, save up to 4, reject duplicates, apply, update, rename, remove, reorder, and meet 44x44 + axe', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 820 });
  await openEditor(page);

  // 0 presets: exactly one add slot, correctly labelled; zero filled preset buttons
  const addSlots = page.getByRole('button', { name: 'Save current pen as preset', exact: true });
  await expect(addSlots).toHaveCount(1);
  expect(await page.locator('[data-preset-kind="filled"]').count()).toBe(0);

  // Verify 44x44 target on add slot
  const addBox = await addSlots.first().boundingBox();
  expect(addBox).not.toBeNull();
  expect(addBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(addBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  // Save 1st preset via add slot
  await addSlots.first().click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(1);
  await expect(addSlots).toHaveCount(1);
  await expect(page.locator('[role="status"]').first()).toContainText('Saved as preset 1');

  // Filled slot has width badge, aria-pressed="true", and 44x44 target
  const p1 = page.locator('[data-preset-kind="filled"]').first();
  await expect(p1).toHaveAttribute('aria-pressed', 'true');
  await expect(p1).toHaveAttribute('aria-label', /^Preset 1: Ballpoint, Obsidian, \d+\.\d points$/);
  // Wait for the <=150 ms entrance scale animation to settle before measuring the 44x44 target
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

  // Save 2nd, 3rd, and 4th distinct presets
  await setPenWidthAndColor(page, { color: 'Cobalt Blue', width: '4.0 points' });
  await addSlots.first().click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(2);

  await setPenWidthAndColor(page, { pen: 'Fountain', color: 'Lavender', width: '2.0 points' });
  await addSlots.first().click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(3);
  await expect(addSlots).toHaveCount(1);

  await setPenWidthAndColor(page, { pen: 'Fineliner', color: 'Crimson', width: '1.0 points' });
  await addSlots.first().click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(4);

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

  // Apply preset 1 by key 1 shortcut (verified via action shortcut declaration + keyboard invoke)
  const key1 = await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    const actions = nen?.services?.services.actions;
    const k = actions?.get('preset.apply:1')?.shortcuts?.[0]?.key;
    await actions?.invoke('preset.apply:1', { screen: 'editor', source: 'keyboard' });
    return k;
  });
  expect(key1).toBe('1');
  await expect(p1).toHaveAttribute('aria-pressed', 'true');

  // Update preset 1 from current (change pen to Fountain Forest Green first, then context menu -> Update from current)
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
  await moveUps.nth(1).click(); // Moves Preset 2 (Cobalt Blue) ahead of Lecture Ink
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-preset-kind="filled"]').first()).toHaveAttribute(
    'aria-label',
    'Preset 1: Ballpoint, Cobalt Blue, 4.0 points',
  );
  await expect(page.locator('[data-preset-kind="filled"]').nth(1)).toHaveAttribute(
    'aria-label',
    'Lecture Ink: Fountain, Forest Green, 4.0 points',
  );

  // Remove preset 1 -> collapses slot (3 left) and brings add slot back
  const firstFilled = page.locator('[data-preset-kind="filled"]').first();
  await firstFilled.focus();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Remove', exact: true }).click();
  await expect(page.locator('[data-preset-kind="filled"]')).toHaveCount(3);
  await expect(addSlots).toHaveCount(1);

  // Axe clean in light and dark (and reduced motion)
  await setReducedMotion(page, 'reduce');
  for (const theme of ['light', 'dark'] as const) {
    await setColorScheme(page, theme);
    await settleTransitions(page);
    await expectNoAxeViolations(page);
  }
});

test('[TOOL-2] at 375 pt compact width, presets and single add row live in More and collapse at 4', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openEditor(page);

  // No preset buttons in the compact bar
  expect(await page.locator('[data-preset-kind]').count()).toBe(0);

  // Open More: 0 presets -> exactly one Save current pen as preset row
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  const moreAdd = page.getByRole('menuitem', {
    name: 'Save current pen as preset',
    exact: true,
  });
  await expect(moreAdd).toHaveCount(1);

  // Save through More
  await moreAdd.click();
  await expect(page.locator('[role="status"]').first()).toContainText('Saved as preset 1');

  // Reopen More: 1 filled preset + 1 add row
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect(
    page.getByRole('menuitem', { name: /^Preset 1: Ballpoint, Obsidian, \d+\.\d points$/ }),
  ).toHaveCount(1);
  await expect(moreAdd).toHaveCount(1);
  await page.keyboard.press('Escape');

  // Seed 3 more presets (total 4) -> More has 4 presets and NO add row
  await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: PresetsBridge }).__nen;
    const acc = nen?.services?.services.prefs.accessor;
    acc?.setPreset('c-p2', { tool: 1, color: '#1D5EC4FF', width: 3.0, stabiliser: 20 });
    acc?.setPreset('c-p3', { tool: 2, color: '#7151B8FF', width: 2.5, stabiliser: 35 });
    acc?.setPreset('c-p4', { tool: 4, color: '#FCE87AFF', width: 16.0, stabiliser: 0 });
  });
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect(moreAdd).toHaveCount(0);
  await expect(
    page.getByRole('menuitem', { name: 'Preset 4: Highlighter, Sunbeam Yellow, 16.0 points' }),
  ).toHaveCount(1);

  await setColorScheme(page, 'light');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
});
