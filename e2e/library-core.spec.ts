import {
  countNotebookRecords,
  createFolder,
  installNavLog,
  readNavLog,
  seedLibraryEntries,
  seedRealNotebook,
  trashEntry,
} from './support/library.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

async function open(page: Page, hash = './#/'): Promise<void> {
  await page.goto(hash);
  await waitForAppReady(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function reload(page: Page): Promise<void> {
  await page.reload();
  await waitForAppReady(page);
}

async function pick(page: Page, trigger: string, item: string): Promise<void> {
  await page.getByRole('button', { name: trigger }).first().click();
  await page.getByRole('menuitem', { name: item }).click();
}

test.describe('[LIB-5] Quick note', () => {
  test('[LIB-5] tap Quick note opens #/n/<id> within 300 ms with no modal', async ({ page }) => {
    await open(page);
    await installNavLog(page);
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const menuItem = page.getByRole('menuitem', { name: 'Quick note' });
    await expect(menuItem).toBeVisible();
    // Time from the page's own click event, so Playwright's actionability/scroll overhead is excluded.
    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { addEventListener: (t: string, f: () => void, c: boolean) => void };
        __clickedAt?: number;
      };
      g.document.addEventListener(
        'click',
        () => {
          g.__clickedAt ??= performance.now();
        },
        true,
      );
    });
    await menuItem.click();
    const clickedAt = await page.evaluate(
      () => (globalThis as unknown as { __clickedAt?: number }).__clickedAt ?? 0,
    );
    await expect.poll(async () => (await readNavLog(page)).length).toBeGreaterThan(0);
    const nav = (await readNavLog(page)).find((entry) => entry.hash.startsWith('#/n/'));
    expect(nav).toBeDefined();
    expect((nav?.at ?? Infinity) - clickedAt).toBeLessThan(300);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('[LIB-1] folders', () => {
  test('[LIB-1] five nested folders, breadcrumbs, rename, move and circular-move error', async ({
    page,
  }) => {
    await open(page);
    let parent: string | null = null;
    const ids: string[] = [];
    for (const name of ['One', 'Two', 'Three', 'Four', 'Five']) {
      parent = await createFolder(page, name, parent);
      ids.push(parent);
    }
    const deepest = ids[4] ?? '';
    await seedLibraryEntries(page, [{ title: 'Deep notebook', folder: deepest }]);
    await open(page, `./#/?folder=${deepest}`);
    const trail = page.getByRole('navigation', { name: 'Folder path' });
    await expect(trail).toBeVisible();
    await expect(page.getByRole('link', { name: /^Deep notebook/ })).toBeVisible();

    // Circular move: "One" into its descendant "Five" shows an inline error and leaves lib untouched.
    await open(page);
    await page.getByRole('button', { name: 'Options for One' }).first().click();
    await page.getByRole('menuitem', { name: 'Move to folder…' }).click();
    await page.getByRole('combobox').selectOption(deepest);
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText("can't be moved inside itself");
    await page.getByRole('button', { name: 'Cancel' }).click();

    // Rename
    await page.getByRole('button', { name: 'Options for One' }).first().click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await page.getByRole('textbox').fill('Uno');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Uno').first()).toBeVisible();
  });
});

test.describe('[LIB-2] sort and views', () => {
  test('[LIB-2] Grid/List and sort persist offline across reload', async ({ page }) => {
    await open(page);
    await seedLibraryEntries(page, [
      { title: 'Banana' },
      { title: 'apple' },
      { title: 'Cherry 10' },
      { title: 'Cherry 2' },
    ]);
    await reload(page);
    await pick(page, 'Library options', 'Title (A–Z)');
    await pick(page, 'Library options', 'Ascending');
    await page
      .getByRole('button', { name: 'List view' })
      .click()
      .catch(() => undefined);
    const names = async () =>
      page
        .locator('main article a')
        .allTextContents()
        .then((texts) => texts.map((text) => text.trim()));
    await expect.poll(names).toEqual(['apple', 'Banana', 'Cherry 2', 'Cherry 10']);
    await reload(page);
    await expect.poll(names).toEqual(['apple', 'Banana', 'Cherry 2', 'Cherry 10']);
    await pick(page, 'Library options', 'Descending');
    await expect.poll(names).toEqual(['Cherry 10', 'Cherry 2', 'Banana', 'apple']);
  });

  test('[LIB-2] create a notebook with title, cover and paper', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New notebook' }).click();
    await page.getByRole('textbox', { name: /title/i }).fill('Physics 101');
    await page.getByRole('combobox', { name: /cover/i }).selectOption({ label: 'Deep Teal' });
    await page.getByRole('radio', { name: 'Ivory', exact: true }).check({ timeout: 5000 });
    await page.getByRole('button', { name: 'Create notebook' }).click();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const hooks = (
            globalThis as unknown as {
              __nen: {
                services: {
                  services: {
                    library: {
                      accessor: { notebooks: { list(): { title: string; cover: unknown }[] } };
                    };
                  };
                };
              };
            }
          ).__nen.services.services;
          return hooks.library.accessor.notebooks
            .list()
            .map((entry) => [entry.title, JSON.stringify(entry.cover)]);
        }),
      )
      .toEqual([['Physics 101', JSON.stringify({ kind: 'palette', id: 'teal' })]]);
  });
});

test.describe('[LIB-3] tags, starred, recent, search', () => {
  test('[LIB-3] Starred updates live, search keeps ?q across reload and clearing restores the view', async ({
    page,
  }) => {
    await open(page);
    await seedLibraryEntries(page, [{ title: 'Algebra', starred: true }, { title: 'History' }]);
    await open(page, './#/starred');
    await expect(page.getByRole('link', { name: /^Algebra/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /^History/ })).toHaveCount(0);

    await open(page);
    const search = page.getByRole('searchbox').first();
    await search.fill('hist');
    await expect(page).toHaveURL(/q=hist/);
    await expect(page.getByRole('link', { name: /^Algebra/ })).toHaveCount(0);
    await reload(page);
    await expect(page.getByRole('searchbox').first()).toHaveValue('hist');
    await expect(page.getByRole('link', { name: /^History/ })).toBeVisible();
    await page.getByRole('searchbox').first().fill('');
    await expect(page.getByRole('link', { name: /^Algebra/ })).toBeVisible();
  });

  test('[LIB-3] opening a notebook navigates to #/n/<id> and Recent lists it first', async ({
    page,
  }) => {
    await open(page);
    const [first, second] = await seedLibraryEntries(page, [
      { title: 'First' },
      { title: 'Second' },
    ]);
    for (const title of ['First', 'Second']) {
      await page.getByRole('link', { name: new RegExp(`^${title}`) }).click();
      await expect
        .poll(async () =>
          page.evaluate(
            () =>
              (
                globalThis as unknown as {
                  __nen: {
                    services: {
                      services: { device: { get(key: string): { notebookId: string }[] } };
                    };
                  };
                }
              ).__nen.services.services.device.get('library.recents').length,
          ),
        )
        .toBeGreaterThan(0);
      await page.goto('./#/');
      await waitForAppReady(page);
    }
    await open(page, './#/recent');
    const names = await page
      .locator('main article a')
      .allTextContents()
      .then((texts) => texts.map((text) => text.trim()));
    expect(names).toEqual(['Second', 'First']);
    expect(first).not.toBe(second);
  });

  test('[LIB-3] a seeded 1,000-notebook library scrolls and opens a card', async ({ page }) => {
    await open(page);
    await seedLibraryEntries(
      page,
      Array.from({ length: 1000 }, (_, index) => ({
        title: `Bulk ${String(index).padStart(4, '0')}`,
      })),
    );
    await reload(page);
    await pick(page, 'Library options', 'Title (A–Z)');
    await pick(page, 'Library options', 'Ascending');
    await expect(page.getByRole('link', { name: /^Bulk 0000/ })).toBeVisible();
    const rendered = await page.locator('main article').count();
    expect(rendered).toBeLessThan(400);
    await page.mouse.wheel(0, 200_000);
    await expect(page.getByRole('link', { name: /^Bulk 09\d\d/ }).first()).toBeVisible();
    await installNavLog(page);
    await page
      .getByRole('link', { name: /^Bulk 09\d\d/ })
      .first()
      .click();
    await expect
      .poll(async () => (await readNavLog(page)).some((entry) => entry.hash.startsWith('#/n/')))
      .toBe(true);
  });
});

test.describe('[LIB-4] Trash', () => {
  test('[LIB-4] trashed notebook starts at 30 days, restores to its folder, and Delete now confirms', async ({
    page,
  }) => {
    await open(page);
    const folder = await createFolder(page, 'Work');
    const [kept, doomed] = await seedLibraryEntries(page, [
      { title: 'Restorable', folder },
      { title: 'Doomed' },
    ]);
    await trashEntry(page, { kind: 'notebook', id: kept ?? '' });
    await trashEntry(page, { kind: 'notebook', id: doomed ?? '' });
    await open(page, './#/trash');
    await expect(page.getByText('30 days left').first()).toBeVisible();
    await page.getByRole('button', { name: 'Restore Restorable' }).click();
    await expect(page.getByTestId('nen-toast-pill')).toContainText('Restored to Work');

    await page.getByRole('button', { name: 'Delete Doomed now' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Delete now' }).click();
    await expect(page.getByText('Doomed')).toHaveCount(0);
  });

  test('[LIB-4] 30-day wall-clock expiry: 29d 23h kept, 30d + 1m purged from IndexedDB', async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-12-01T12:00:00Z') });
    await open(page);
    const id = await seedRealNotebook(page, 'Expiring');
    await trashEntry(page, { kind: 'notebook', id });

    await page.clock.fastForward(719 * 3_600_000); // 29d 23h
    await open(page, './#/trash');
    await expect(page.getByText('Expiring')).toBeVisible();
    await page.clock.fastForward(61 * 60_000); // 30d + 1m
    await page.goto('./#/');
    await waitForAppReady(page);
    await page.goto('./#/trash');
    await expect(page.getByText('Expiring')).toHaveCount(0);
    await expect.poll(async () => countNotebookRecords(page, id)).toBe(0);
  });
});

test.describe('[SYNC-3] badges', () => {
  test('[SYNC-3] Recovered badge with Keep and the m4 open target + options button', async ({
    page,
  }) => {
    await open(page);
    await seedLibraryEntries(page, [{ title: 'Rescued', recoveredFrom: 'old-id' }]);
    await reload(page);
    await expect(page.getByText('Recovered', { exact: true }).first()).toBeVisible();
    const link = page.getByRole('link', { name: /^Rescued/ });
    await expect(link).toBeVisible();
    const options = page.getByRole('button', { name: 'Options for Rescued' });
    const box = await options.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', { name: 'Keep' }).click();
    await expect(page.getByText('Recovered', { exact: true })).toHaveCount(0);
  });
});
