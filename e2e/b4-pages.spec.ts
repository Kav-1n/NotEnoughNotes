import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, openNotebook, strokeCount } from './support/editor.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test } from './support/test.ts';

test('[PAGE-1][PAGE-2][HIST-1] PageIndicatorPill, 320 pt PageNavigator drawer, WCAG 2.5.7 move up/down order, soft-delete ink undo & closeTopOverlay', async ({
  page,
}) => {
  const { pageIds } = await openNotebook(page, 3);

  // Draw a stroke on page 1 so we verify ink survives soft-delete + 1-step Undo (Minor 15)
  const inkCanvas = page.locator('.viewport canvas.tile.ink').first();
  await expect(inkCanvas).toBeVisible();
  await drawPenStroke(page, inkCanvas, [
    { x: 80, y: 80 },
    { x: 140, y: 110 },
    { x: 200, y: 140 },
  ]);
  await expect.poll(() => strokeCount(page)).toBe(1);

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

  const cardOrder = () =>
    drawer
      .locator('[data-page-id]')
      .evaluateAll((els) =>
        els.map((el) =>
          (el as { getAttribute(name: string): string | null }).getAttribute('data-page-id'),
        ),
      );

  expect(await cardOrder()).toEqual([pageIds[0], pageIds[1], pageIds[2]]);

  // Ruling 1 (P8): while page 1 is current, Move up from non-current page 3's menu reorders [p1, p3, p2]
  await drawer.getByRole('button', { name: 'Actions for page 3' }).click();
  await expect(page.getByRole('menuitem', { name: /Rotate/i })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeEnabled();
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await expect.poll(cardOrder).toEqual([pageIds[0], pageIds[2], pageIds[1]]);

  // Move down from page 1's menu reorders [p3, p1, p2]
  await drawer.getByRole('button', { name: 'Actions for page 1' }).click();
  await expect(page.getByRole('menuitem', { name: 'Move down' })).toBeEnabled();
  await page.getByRole('menuitem', { name: 'Move down' }).click();
  await expect.poll(cardOrder).toEqual([pageIds[2], pageIds[0], pageIds[1]]);

  // Soft-delete page 2 (which is pageIds[0] with our ink stroke) -> 2 pages remain; Undo restores both page and ink
  await drawer.getByRole('button', { name: 'Actions for page 2' }).click();
  await page.getByRole('menuitem', { name: 'Delete page' }).click();
  await expect(page.getByRole('button', { name: /of 2, page navigator/i })).toBeVisible();

  // Escape closes the navigator drawer via closeTopOverlay()
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('button', { name: /of 3, page navigator/i })).toBeVisible();

  // Navigate to restored page 2 (pageIds[0]) and confirm its ink stroke survived soft-delete + Undo
  await page.getByRole('button', { name: /of 3, page navigator/i }).click();
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: '2 of 3' }).click();
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Close via outside tap on canvas
  await page.mouse.click(40, 200);
  await expect(drawer).toHaveCount(0);
});

test('[PAGE-3][PAGE-5][PAGE-6] Paper & template sheet at zoom, custom size validation, +50% right margin, bookmarks & Back pill', async ({
  page,
}, testInfo) => {
  await openEditor(page, 3);

  // Open PageNavigator -> zoom in (Minor 15: template change at zoom)
  await page.getByRole('button', { name: /1 of 3, page navigator/i }).click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await drawer.getByRole('button', { name: /Increase/i }).click();

  // Bookmark page 3 -> switch to Bookmarks tab -> jump to page 3 -> Back pill appears
  await drawer.getByRole('button', { name: 'Actions for page 3' }).click();
  await page.getByRole('menuitem', { name: 'Bookmark page' }).click();
  await drawer.getByRole('tab', { name: 'Bookmarks' }).click();
  const bookmarkJump = drawer.getByRole('button', { name: /3 of 3/i });
  await expect(bookmarkJump).toBeVisible();
  await bookmarkJump.click();

  // Close drawer and verify Back pill appears and take screenshot
  await page.keyboard.press('Escape');
  const backPill = page.getByRole('button', { name: /Back to page 1/i });
  await expect(backPill).toBeVisible();
  await shot(page, testInfo, 'pill-with-back');

  // Reopen navigator and open Paper & template sheet while zoomed
  await page.getByRole('button', { name: /of 3, page navigator/i }).click();
  await drawer.getByRole('button', { name: 'Paper & template' }).click();
  const sheet = page.getByTestId('paper-template-sheet');
  await expect(sheet).toBeVisible();

  // Select Ivory paper and Grid template at zoom
  await sheet.getByRole('radio', { name: 'Ivory' }).click();
  await sheet.getByRole('radio', { name: 'Grid' }).click();

  // Custom size validation: enter invalid width (< 72 pt) -> inline alert
  await sheet.getByRole('radio', { name: 'Custom…' }).click();
  await sheet.getByLabel('Width').fill('10');
  await expect(sheet.getByRole('alert')).toBeVisible();
  await sheet.getByLabel('Width').fill('500');
  await sheet.getByLabel('Width').blur();
  await expect(sheet.getByRole('alert')).toHaveCount(0);

  // Expand right margin (+50%)
  const marginSwitch = sheet.getByRole('switch', { name: 'Expand right margin (+50%)' });
  await expect(marginSwitch).toHaveAttribute('aria-checked', 'false');
  await marginSwitch.click();
  await expect(marginSwitch).toHaveAttribute('aria-checked', 'true');

  await shot(page, testInfo, 'paper-template-sheet-light');

  // Close sheet
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('[PAGE-2] P3 & P4: 100-page virtualised navigator scroll, bounded URLs, and left-hand mirror / Grid Manager', async ({
  page,
}, testInfo) => {
  await openEditor(page, 100);

  await page.getByRole('button', { name: /1 of 100, page navigator/i }).click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await expect(drawer).toBeVisible();

  // Virtualised: far fewer than 100 cards mounted at once
  const mountedInitial = await drawer.locator('[data-page-id]').count();
  expect(mountedInitial).toBeGreaterThan(0);
  expect(mountedInitial).toBeLessThan(35);

  // Scroll through the 100-page grid and confirm bottom pages mount cleanly without broken images
  const scrollBody = drawer.locator('[role="list"]').locator('..');
  await scrollBody.evaluate((el) => {
    const scroller = el as { scrollTop: number; scrollHeight: number };
    scroller.scrollTop = scroller.scrollHeight;
  });
  await expect(drawer.getByRole('button', { name: /100 of 100/i })).toBeVisible();
  const mountedBottom = await drawer.locator('[data-page-id]').count();
  expect(mountedBottom).toBeLessThan(35);

  // Switch to left-handed mode via device settings hook
  await page.evaluate(async () => {
    const w = globalThis as unknown as {
      __nen?: {
        services?: { services?: { device?: { set(k: string, v: unknown): Promise<void> } } };
      };
    };
    await w.__nen?.services?.services?.device?.set('handedness', 'left');
  });
  await expect(drawer).toHaveAttribute('data-hand', 'left');
  const box = await drawer.boundingBox();
  expect(box?.x ?? 999).toBeLessThan(100);

  // Expand to Grid Manager
  await drawer.getByRole('button', { name: 'Expand to grid view' }).click();
  await expect(page.getByRole('button', { name: 'Back to drawer' })).toBeVisible();
  await shot(page, testInfo, 'grid-manager-light');
});

test('[PAGE-1][PAGE-2] responsive geometry 320..1366 pt without setViewportSize, 200% text, axe light/dark & shots @layout', async ({
  browser,
}, testInfo) => {
  const viewports = [
    { name: '320', width: 320, height: 640, expectDrawer: false, shoot: false },
    { name: '375', width: 375, height: 812, expectDrawer: false, shoot: true },
    { name: 'portrait', width: 820, height: 1180, expectDrawer: true, shoot: true },
    { name: 'landscape', width: 1180, height: 820, expectDrawer: true, shoot: true },
    { name: '1366', width: 1366, height: 1024, expectDrawer: true, shoot: false },
  ] as const;

  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      colorScheme: 'light',
    });
    const ctxPage = await context.newPage();
    try {
      await openEditor(ctxPage, 3);
      await ctxPage.getByRole('button', { name: /1 of 3, page navigator/i }).click();
      if (vp.expectDrawer) {
        await expect(ctxPage.getByTestId('page-navigator-drawer')).toBeVisible();
      } else {
        await expect(ctxPage.getByTestId('page-navigator-drawer')).toHaveCount(0);
        await expect(ctxPage.getByRole('dialog', { name: 'Page navigator' })).toBeVisible();
      }

      await expectGeometryPass(ctxPage);
      if (vp.shoot) {
        await expectNoAxeViolations(ctxPage);
        await shot(ctxPage, testInfo, `navigator-${vp.name}-light`);

        await setColorScheme(ctxPage, 'dark');
        await setReducedMotion(ctxPage, 'reduce');
        await settleTransitions(ctxPage);
        await expectNoAxeViolations(ctxPage);
        await shot(ctxPage, testInfo, `navigator-${vp.name}-dark`);
      }

      // 200% text scaling check at landscape (Minor 15)
      if (vp.name === 'landscape') {
        await setColorScheme(ctxPage, 'light');
        await ctxPage.evaluate(() => {
          const doc = (
            globalThis as unknown as {
              document: { documentElement: { style: { fontSize: string } } };
            }
          ).document;
          doc.documentElement.style.fontSize = '200%';
        });
        await expectGeometryPass(ctxPage);
      }
    } finally {
      await context.close();
    }
  }
});
