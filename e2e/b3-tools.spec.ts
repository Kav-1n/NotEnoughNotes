import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test } from './support/test.ts';

test('pen options popover: fountain nib, color-blind safe tab, custom hex reload, USB-C caption, and pen-down dismiss', async ({
  page,
}, testInfo) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // Tap already-selected Pen button to open Pen options popover
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await expect(penBtn).toBeVisible();
  await penBtn.click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();

  // Switch to Fountain pen
  await page.getByRole('radio', { name: 'Fountain' }).click();
  await expect(page.getByText('Auto (tilt/barrel roll)')).toBeVisible();

  // Check Color-blind safe tab never shows "Okabe-Ito"
  await page.getByRole('tab', { name: 'Color-blind safe' }).click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).not.toContainText('Okabe-Ito');

  // Custom tab: save a custom hex colour and verify it persists across reload
  await page.getByRole('tab', { name: 'Custom' }).click();
  const hexInput = page.getByLabel('Hex color');
  await hexInput.fill('#2B6CB0');
  await page.getByRole('button', { name: 'Save custom color', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Custom #2B6CB0' })).toBeVisible();

  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'pen-popover-light');

  // Pen-down on canvas dismisses the popover and commits a stroke (with pressure=0 triggering USB-C caption)
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 140, y: 200, pressure: 0 },
      { x: 220, y: 210, pressure: 0 },
      { x: 300, y: 205, pressure: 0 },
    ],
    { mode: 'synthetic' },
  );
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toHaveCount(0);
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Reopen Pen options: USB-C caption should now be visible
  await penBtn.click();
  await expect(page.getByText('Velocity width active for USB-C Pencil')).toBeVisible();

  // Reload and verify custom colour survived
  await page.reload();
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  await page.getByRole('tab', { name: 'Custom' }).click();
  await expect(page.getByRole('radio', { name: 'Custom #2B6CB0' })).toBeVisible();
});

test('highlighter stroke erased by stroke eraser and restored by single undo', async ({ page }) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // Select Highlighter and draw a stroke
  const hlBtn = page.getByRole('button', { name: 'Highlighter', exact: true }).first();
  if (await hlBtn.isVisible()) {
    await hlBtn.click();
  } else {
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Highlighter' }).click();
  }

  await drawPenStroke(
    page,
    viewport,
    [
      { x: 140, y: 240, pressure: 0.5 },
      { x: 240, y: 242, pressure: 0.5 },
      { x: 340, y: 240, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Select Eraser and erase the highlighter stroke
  await page.getByRole('button', { name: 'Eraser', exact: true }).first().click();
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 240, y: 220, pressure: 0.5 },
      { x: 240, y: 260, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(0);

  // Single undo restores the erased stroke
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect.poll(() => strokeCount(page)).toBe(1);
});

test('shapes tool commits a stroke on lift and eraser removes it', async ({ page }) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // Open Shapes tool (toolbar or More menu; C8: Shapes starts locked as "Shapes, locked")
  const shapesBtn = page.getByRole('button', { name: /^Shapes(, locked)?$/ }).first();
  if (await shapesBtn.isVisible()) {
    await shapesBtn.click();
  } else {
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Shapes' }).click();
  }

  await drawPenStroke(
    page,
    viewport,
    [
      { x: 140, y: 300, pressure: 0.5 },
      { x: 240, y: 302, pressure: 0.5 },
      { x: 340, y: 300, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Erase the snapped shape
  await page.getByRole('button', { name: 'Eraser', exact: true }).first().click();
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 240, y: 280, pressure: 0.5 },
      { x: 240, y: 320, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(0);
});

test('dock popover toggle, radial light/dark axe, and focus mode >= 95% canvas', async ({
  page,
}, testInfo) => {
  await openEditor(page);

  // Open More -> Toolbar dock popover and switch dock to Bottom then back to Top
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Toolbar dock' }).click();
  await expect(page.getByRole('dialog', { name: 'Toolbar dock' })).toBeVisible();
  await page.getByRole('radio', { name: 'Bottom', exact: true }).click();
  await page.getByRole('radio', { name: 'Top', exact: true }).click();
  await page.keyboard.press('Escape');

  // Open Radial palette via More -> Open radial palette and check axe in light & dark
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Open radial palette' }).click();
  const radial = page.getByRole('menu', { name: 'Open radial palette' });
  await expect(radial).toBeVisible();
  await setColorScheme(page, 'light');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'radial-light');
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'radial-dark');
  await setColorScheme(page, 'light');
  await settleTransitions(page);
  await page.keyboard.press('Escape');
  await expect(radial).toHaveCount(0);

  // Enter Focus Mode and verify canvas >= 95% of window
  const focusBtn = page.getByRole('button', { name: 'Focus mode', exact: true }).first();
  if (await focusBtn.isVisible()) {
    await focusBtn.click();
  } else {
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Focus mode' }).click();
  }
  const exitFocus = page.getByRole('button', { name: 'Show toolbar', exact: true });
  await expect(exitFocus).toBeVisible();
  const ratio = await page.evaluate(() => {
    const g = globalThis as unknown as {
      innerWidth: number;
      innerHeight: number;
      document: {
        getElementById(
          id: string,
        ): { getBoundingClientRect(): { width: number; height: number } } | null;
      };
    };
    const main = g.document.getElementById('nen-main');
    if (!main) return 0;
    const r = main.getBoundingClientRect();
    return (r.width * r.height) / (g.innerWidth * g.innerHeight);
  });
  expect(ratio).toBeGreaterThanOrEqual(0.95);
  await exitFocus.click();
  await expect(page.getByRole('button', { name: 'Pen', exact: true }).first()).toBeVisible();
});

test('editor has zero horizontal overflow @layout', async ({ page }) => {
  await openEditor(page);

  const noOverflow = await page.evaluate(() => {
    const doc = (
      globalThis as unknown as {
        document: { documentElement: { scrollWidth: number; clientWidth: number } };
      }
    ).document;
    return doc.documentElement.scrollWidth <= doc.documentElement.clientWidth;
  });
  expect(noOverflow).toBe(true);
});
