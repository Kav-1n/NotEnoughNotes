import { expectNoAxeViolations } from './support/axe.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { createFolder, seedLibraryEntries, settleAnimations } from './support/library.ts';
import { setColorScheme, setReducedMotion } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady } from './support/test.ts';

test.describe('[LIB-1] @layout Library geometry, accessibility and drawers', () => {
  test('[LIB-1] @layout library is overflow-free, axe clean in light and dark, with accessible nav', async ({
    page,
  }, testInfo) => {
    await page.goto('./#/');
    await waitForAppReady(page);
    const folder = await createFolder(page, 'A reasonably long folder name for narrow widths');
    await seedLibraryEntries(page, [
      {
        title: 'A very long notebook title that must wrap at most two lines in the card',
        folder: null,
        starred: true,
      },
      { title: 'Short' },
    ]);
    await page.goto(`./#/?folder=${folder}`);
    await page.goto('./#/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectGeometryPass(page);
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'library-light');

    await setColorScheme(page, 'dark');
    await settleAnimations(page);
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'library-dark');
    await setColorScheme(page, 'light');
    await setReducedMotion(page, 'reduce');
    await expectGeometryPass(page);

    const width = page.viewportSize()?.width ?? 1024;
    if (width < 1024) {
      // Slide-over drawer: focus trap, Escape close, 44 pt targets.
      await page.getByRole('button', { name: 'Open sidebar' }).click();
      const drawer = page.getByRole('dialog', { name: 'Library navigation' });
      await expect(drawer).toBeVisible();
      await expectGeometryPass(page);
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
    } else {
      await expect(page.getByRole('navigation', { name: 'Library navigation' })).toBeVisible();
    }
  });

  test('[LIB-1] @layout 200% text keeps the library free of horizontal overflow', async ({
    page,
  }) => {
    await page.goto('./#/');
    await waitForAppReady(page);
    await seedLibraryEntries(page, [{ title: 'Scaled notebook' }]);
    await page.evaluate(() => {
      (
        globalThis as unknown as { document: { documentElement: { style: { fontSize: string } } } }
      ).document.documentElement.style.fontSize = '200%';
    });
    await expectGeometryPass(page);
  });
});
