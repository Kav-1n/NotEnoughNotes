import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor } from './support/editor.ts';
import { setColorScheme, setReducedMotion } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test } from './support/test.ts';

test('[PAGE-1][PAGE-2][HIST-1] PageIndicatorPill, 320 pt PageNavigator drawer, WCAG 2.5.7 move up/down, soft-delete undo & closeTopOverlay', async ({
  page,
}) => {
  await openEditor(page, 3);

  // PageIndicatorPill visible with WCAG 2.5.3 name ("1 of 3, page navigator")
  const pill = page.getByRole('button', { name: /1 of 3, page navigator/i });
  await expect(pill).toBeVisible();
  await expect(pill).toHaveAttribute('aria-expanded', 'false');

  // Open PageNavigator drawer at >= 744 pt (320 pt wide)
  await pill.click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await expect(drawer).toBeVisible();
  const drawerBox = await drawer.boundingBox();
  expect(drawerBox?.width).toBeCloseTo(320, 0);

  // Outlines tab hidden when no outline source is registered (N10)
  await expect(drawer.getByRole('tab', { name: 'Outlines' })).toHaveCount(0);
  await expect(drawer.getByRole('tab', { name: 'Pages' })).toBeVisible();
  await expect(drawer.getByRole('tab', { name: 'Bookmarks' })).toBeVisible();

  // Per-page menu via explicit ellipsis button: Move down present, NO Rotate row (N7)
  await drawer.getByRole('button', { name: 'Actions for page 1' }).click();
  await expect(page.getByRole('menuitem', { name: /Rotate/i })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Move down' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Move down' }).click();

  // Delete page 1 -> 2 pages remain; Undo restores to 3 pages
  await drawer.getByRole('button', { name: 'Actions for page 1' }).click();
  await page.getByRole('menuitem', { name: 'Delete page' }).click();
  await expect(page.getByRole('button', { name: /of 2, page navigator/i })).toBeVisible();

  // Escape closes the navigator drawer via closeTopOverlay()
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('button', { name: /of 3, page navigator/i })).toBeVisible();

  // Reopen and close via outside tap on canvas
  await page.getByRole('button', { name: /of 3, page navigator/i }).click();
  await expect(drawer).toBeVisible();
  await page.mouse.click(40, 200);
  await expect(drawer).toHaveCount(0);
});

test('[PAGE-3][PAGE-5][PAGE-6] Paper & template sheet, 5 D1 papers, 8 templates, custom size validation, +50% right margin & bookmarks', async ({
  page,
}, testInfo) => {
  await openEditor(page, 2);

  // Open PageNavigator -> Bookmark page 1 -> switch to Bookmarks tab
  await page.getByRole('button', { name: /1 of 2, page navigator/i }).click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await drawer.getByRole('button', { name: 'Actions for page 1' }).click();
  await page.getByRole('menuitem', { name: 'Bookmark page' }).click();
  await drawer.getByRole('tab', { name: 'Bookmarks' }).click();
  await expect(drawer.getByRole('button', { name: /1 of 2/i })).toBeVisible();

  // Open Paper & template sheet from navigator footer
  await drawer.getByRole('button', { name: 'Paper & template' }).click();
  const sheet = page.getByTestId('paper-template-sheet');
  await expect(sheet).toBeVisible();

  // Select Ivory paper and Grid template
  await sheet.getByRole('radio', { name: 'Ivory' }).click();
  await sheet.getByRole('radio', { name: 'Grid' }).click();

  // Custom size validation: enter invalid width (< 72 pt) -> inline alert
  await sheet.getByRole('radio', { name: 'Custom…' }).click();
  await sheet.getByLabel('Width').fill('10');
  await expect(sheet.getByRole('alert')).toBeVisible();
  await sheet.getByLabel('Width').fill('500');
  await expect(sheet.getByRole('alert')).toHaveCount(0);

  // Expand right margin (+50%)
  const marginSwitch = sheet.getByRole('switch', { name: 'Expand right margin (+50%)' });
  await expect(marginSwitch).toHaveAttribute('aria-checked', 'false');
  await marginSwitch.click();
  await expect(marginSwitch).toHaveAttribute('aria-checked', 'true');

  await shot(page, testInfo, 'B4/paper-template-sheet-light');

  // Close sheet
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('[PAGE-2] Left-hand mirror and Grid Manager sheet', async ({ page }, testInfo) => {
  await openEditor(page, 3);
  // Switch to left-handed mode via device settings hook
  await page.evaluate(async () => {
    const w = globalThis as unknown as {
      __nen?: {
        services?: { services?: { device?: { set(k: string, v: unknown): Promise<void> } } };
      };
    };
    await w.__nen?.services?.services?.device?.set('handedness', 'left');
  });

  await page.getByRole('button', { name: /1 of 3, page navigator/i }).click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await expect(drawer).toHaveAttribute('data-hand', 'left');
  const box = await drawer.boundingBox();
  expect(box?.x ?? 999).toBeLessThan(100);

  // Expand to Grid Manager
  await drawer.getByRole('button', { name: 'Expand to grid view' }).click();
  await expect(page.getByRole('button', { name: 'Back to drawer' })).toBeVisible();
  await shot(page, testInfo, 'B4/grid-manager-light');
});

test('[PAGE-1][PAGE-2] responsive layout, axe light/dark, reduced motion & screenshots @layout', async ({
  page,
}, testInfo) => {
  await openEditor(page, 3);

  // Landscape light (1180x820)
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.getByRole('button', { name: /1 of 3, page navigator/i }).click();
  await expect(page.getByTestId('page-navigator-drawer')).toBeVisible();
  await expectNoAxeViolations(page, { context: '[data-testid="page-navigator-drawer"]' });
  await shot(page, testInfo, 'B4/navigator-landscape-light');

  // Dark theme + reduced motion
  await setColorScheme(page, 'dark');
  await setReducedMotion(page, 'reduce');
  await expectNoAxeViolations(page, { context: '[data-testid="page-navigator-drawer"]' });
  await shot(page, testInfo, 'B4/navigator-landscape-dark');

  // Compact width (< 744 pt) switches PageNavigator from drawer to Sheet
  await setColorScheme(page, 'light');
  await setReducedMotion(page, 'no-preference');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('page-navigator-drawer')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Page navigator' })).toBeVisible();
  await shot(page, testInfo, 'B4/navigator-compact-light');
});
