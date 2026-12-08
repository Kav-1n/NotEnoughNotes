import { expectNoAxeViolations } from './support/axe.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { settleAnimations } from './support/library.ts';
import { setColorScheme } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

async function seedTaggedNotebooks(
  page: Page,
  specs: readonly { title: string; starred: boolean; tagName: string }[],
): Promise<void> {
  await page.evaluate(async (list) => {
    const { services } = (
      globalThis as unknown as {
        __nen: {
          services: {
            services: {
              docStore: { flush(): Promise<void> };
              library: {
                doc: { transact(fn: () => void, origin: string): void };
                accessor: {
                  tags: {
                    list(): readonly { id: string; name: string }[];
                    create(input: { name: string }): { id: string };
                  };
                  notebooks: {
                    create(
                      input: { title: string; starred: boolean },
                      origin: string,
                    ): { id: string };
                    addTag(nbId: string, tagId: string): void;
                  };
                };
              };
            };
          };
        };
      }
    ).__nen.services;
    services.library.doc.transact(() => {
      for (const spec of list) {
        const existingTag = services.library.accessor.tags
          .list()
          .find((t) => t.name === spec.tagName);
        const tagId =
          existingTag?.id ?? services.library.accessor.tags.create({ name: spec.tagName }).id;
        const nb = services.library.accessor.notebooks.create(
          { title: spec.title, starred: spec.starred },
          'local',
        );
        services.library.accessor.notebooks.addTag(nb.id, tagId);
      }
    }, 'local');
    await services.docStore.flush();
  }, specs);
}

async function open(page: Page, hash = './#/'): Promise<void> {
  await page.goto(hash);
  await waitForAppReady(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function ensureSidebarVisible(page: Page): Promise<void> {
  const newBtn = page.getByRole('button', { name: 'New smart view' });
  if (await newBtn.isVisible()) return;
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(newBtn).toBeVisible();
}

test.describe('[LIB-5] Smart Views', () => {
  test('[LIB-5] create, live-update, edit, rename, reload offline, delete Smart View, and missing view empty state', async ({
    page,
    browserName,
  }) => {
    await open(page);
    await seedTaggedNotebooks(page, [
      { title: 'Calc Notes', starred: true, tagName: 'calculus' },
      { title: 'Other Notes', starred: false, tagName: 'history' },
    ]);

    await ensureSidebarVisible(page);
    await page.getByRole('button', { name: 'New smart view' }).click();

    const dialog = page.getByRole('dialog', { name: 'New smart view' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Name').fill('Calc Starred');
    await dialog.getByRole('button', { name: 'calculus' }).click();
    await dialog.getByRole('radio', { name: 'Starred only', exact: true }).click();
    await dialog.getByRole('radio', { name: 'Last edited' }).click();
    await dialog.getByRole('radio', { name: 'Last 7 days' }).click();
    await expect(dialog.getByText('1 notebook matches')).toBeVisible();
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect(page).toHaveURL(/#\/view\//);
    await expect(page.getByRole('heading', { level: 1, name: 'Calc Starred' })).toBeVisible();
    await expect(page.getByText('Calc Notes')).toBeVisible();
    await expect(page.getByText('Other Notes')).toHaveCount(0);

    // Live-create a second matching notebook
    await seedTaggedNotebooks(page, [{ title: 'Calc 2', starred: true, tagName: 'calculus' }]);
    await expect(page.getByText('Calc 2')).toBeVisible();
    await ensureSidebarVisible(page);
    await expect(page.locator('a[aria-current="page"]')).toContainText('2');
    const closeNav = page.getByRole('button', { name: 'Close sidebar' });
    if (await closeNav.isVisible()) {
      await closeNav.click();
    }

    // Edit filter
    await page.getByRole('button', { name: 'Edit filter' }).first().click();
    const editDialog = page.getByRole('dialog', { name: 'Edit filter' });
    await expect(editDialog).toBeVisible();
    await editDialog.getByRole('button', { name: 'Save' }).click();

    // Rename
    await page.getByRole('button', { name: 'Rename' }).click();
    const renameDialog = page.getByRole('dialog', { name: 'Rename smart view' });
    await renameDialog.getByLabel('Name').fill('Calculus Finals');
    await renameDialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Calculus Finals' })).toBeVisible();

    // Reload on #/view/<id> (offline via SW on Chromium; WebKit aborts navigations when context.setOffline(true))
    if (browserName !== 'webkit') {
      await page.evaluate(async () => {
        const nav = (
          globalThis as unknown as {
            navigator: { serviceWorker: { ready: Promise<unknown> } };
          }
        ).navigator;
        await nav.serviceWorker.ready;
      });
      await page.reload();
      await waitForAppReady(page);
      await page.context().setOffline(true);
    }
    try {
      await page.reload();
      await waitForAppReady(page);
      await expect(page.getByRole('heading', { level: 1, name: 'Calculus Finals' })).toBeVisible();
      await expect(page.getByText('Calc Notes')).toBeVisible();
      await expect(page.getByText('Calc 2')).toBeVisible();
    } finally {
      if (browserName !== 'webkit') {
        await page.context().setOffline(false);
      }
    }

    // Delete Smart View and verify underlying notebooks remain
    await page.getByRole('button', { name: 'Delete' }).click();
    const confirmDialog = page.getByRole('alertdialog', { name: 'Delete smart view?' });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Delete' }).click();

    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByText('Calc Notes')).toBeVisible();
    await expect(page.getByText('Calc 2')).toBeVisible();
    await expect(page.getByText('Other Notes')).toBeVisible();

    // Missing Smart View route renders R2 empty state
    await open(page, './#/view/missing-smart-view');
    await expect(
      page.getByText('This smart view may have been deleted on another device.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'All notebooks' }).click();
    await expect(page).toHaveURL(/#\/$/);
  });

  test(
    '[LIB-5] @layout Smart View screen and builder sheet fit 320pt+ without overflow and pass axe in light and dark',
    { tag: '@layout' },
    async ({ page }, testInfo) => {
      await open(page);
      await seedTaggedNotebooks(page, [
        { title: 'Calc Notes', starred: true, tagName: 'calculus' },
      ]);
      await ensureSidebarVisible(page);
      await page.getByRole('button', { name: 'New smart view' }).click();

      const sheet = page.getByRole('dialog', { name: 'New smart view' });
      await expect(sheet).toBeVisible();
      await sheet.getByLabel('Name').fill('Calc Starred');
      await sheet.getByRole('button', { name: 'calculus' }).click();
      await sheet.getByRole('radio', { name: 'Starred only', exact: true }).click();
      await sheet.getByRole('radio', { name: 'Last edited' }).click();
      await sheet.getByRole('radio', { name: 'Custom' }).click();
      await settleAnimations(page);

      await expectGeometryPass(page);
      await expectNoAxeViolations(page);
      await shot(page, testInfo, 'smart-view-sheet-light');

      await setColorScheme(page, 'dark');
      await settleAnimations(page);
      await expectNoAxeViolations(page);
      await shot(page, testInfo, 'smart-view-sheet-dark');

      await setColorScheme(page, 'light');
      await sheet.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Calc Starred' })).toBeVisible();
      await settleAnimations(page);

      await expectGeometryPass(page);
      await expectNoAxeViolations(page);
      await shot(page, testInfo, 'smart-view-light');

      await setColorScheme(page, 'dark');
      await settleAnimations(page);
      await expectNoAxeViolations(page);
      await shot(page, testInfo, 'smart-view-dark');

      // Scan delete confirmation alertdialog in dark and light
      await page.getByRole('button', { name: 'Delete' }).click();
      const deleteDialog = page.getByRole('alertdialog', { name: 'Delete smart view?' });
      await expect(deleteDialog).toBeVisible();
      await expectNoAxeViolations(page);
      await setColorScheme(page, 'light');
      await settleAnimations(page);
      await expectNoAxeViolations(page);
      await deleteDialog.getByRole('button', { name: 'Cancel' }).click();
    },
  );
});
