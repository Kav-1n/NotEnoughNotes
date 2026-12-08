import { expectNoAxeViolations } from './support/axe.ts';
import { expectGeometryPass } from './support/geometry.ts';
import {
  createFolder,
  seedLibraryEntries,
  settleAnimations,
  trashEntry,
} from './support/library.ts';
import { setColorScheme, setReducedMotion } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

async function checkLightAndDark(page: Page): Promise<void> {
  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'dark');
  await settleAnimations(page);
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'light');
  await settleAnimations(page);
}

test.describe('[LIB-1] @layout Library geometry, accessibility and drawers', () => {
  test('[LIB-1] @layout library with 3-level nested folders, drawer and open menu is overflow-free and axe clean', async ({
    page,
  }, testInfo) => {
    await page.goto('./#/');
    await waitForAppReady(page);
    const rootFolder = await createFolder(page, 'A reasonably long folder name for narrow widths');
    const childFolder = await createFolder(page, 'Child Folder', rootFolder);
    const grandFolder = await createFolder(page, 'Grandchild Folder', childFolder);
    await seedLibraryEntries(page, [
      {
        title: 'A very long notebook title that must wrap at most two lines in the card',
        folder: null,
        starred: true,
      },
      { title: 'Short', folder: grandFolder },
    ]);
    await page.goto(`./#/?folder=${rootFolder}`);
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
      // Slide-over drawer with 3-level nested folder tree: focus trap, Escape close, 44 pt targets, axe clean.
      await page.getByRole('button', { name: 'Open sidebar' }).click();
      const drawer = page.getByRole('dialog', { name: 'Library navigation' });
      await expect(drawer).toBeVisible();
      await checkLightAndDark(page);
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
    } else {
      await expect(page.getByRole('navigation', { name: 'Library navigation' })).toBeVisible();
    }

    // Open Library options menu: content width unchanged, passes R10 gate and axe in light & dark.
    const mainWidthBefore = (await page.locator('main').boundingBox())?.width ?? 0;
    await page.getByRole('button', { name: 'Library options' }).click();
    await expect(page.getByRole('menu', { name: 'Library options' })).toBeVisible();
    const mainWidthAfter = (await page.locator('main').boundingBox())?.width ?? 0;
    expect(Math.abs(mainWidthAfter - mainWidthBefore)).toBeLessThanOrEqual(1);
    await shot(page, testInfo, 'library-menu-light');
    await checkLightAndDark(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: 'Library options' })).toHaveCount(0);
  });

  test('[LIB-1] @layout Trash, New Notebook sheet, and Rename/Tags/Delete dialogs pass R10 and axe in light and dark', async ({
    page,
  }) => {
    await page.goto('./#/');
    await waitForAppReady(page);
    const activeFolder = await createFolder(page, 'Semester');
    const trashedFolder = await createFolder(page, 'OldFolder');
    const [activeNb, trashedNb] = await seedLibraryEntries(page, [
      { title: 'Calculus' },
      { title: 'TrashedNote' },
    ]);
    await trashEntry(page, { kind: 'notebook', id: trashedNb ?? '' });
    await trashEntry(page, { kind: 'folder', id: trashedFolder });
    expect(activeNb).toBeTruthy();

    // 1. #/trash with trashed notebook + folder
    await page.goto('./#/trash');
    await expect(page.getByRole('heading', { level: 1, name: 'Trash' })).toBeVisible();
    await checkLightAndDark(page);

    // 2. New Notebook sheet
    await page.goto('./#/');
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New notebook' }).click();
    await expect(page.getByRole('heading', { name: 'New notebook' })).toBeVisible();
    await checkLightAndDark(page);
    await page.getByRole('button', { name: 'Cancel' }).click();

    // 3. Rename dialog
    await page.getByRole('button', { name: 'Options for Calculus' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await expect(page.getByRole('heading', { name: 'Rename notebook' })).toBeVisible();
    await checkLightAndDark(page);
    await page.getByRole('button', { name: 'Cancel' }).click();

    // 4. Edit tags dialog
    await page.getByRole('button', { name: 'Options for Calculus' }).click();
    await page.getByRole('menuitem', { name: 'Edit tags' }).click();
    await expect(page.getByRole('heading', { name: /Edit tags/ })).toBeVisible();
    await checkLightAndDark(page);
    await page.getByRole('button', { name: 'Cancel' }).click();

    // 5. Delete folder dialog
    expect(activeFolder).toBeTruthy();
    await page.getByRole('button', { name: 'Options for Semester' }).click();
    await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await checkLightAndDark(page);
    await page.getByRole('button', { name: 'Cancel' }).click();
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
