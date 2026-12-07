import { openEditor } from './support/editor.ts';
import { expect, test, waitForAppReady } from './support/test.ts';

test('[APP-1][SYNC-1] closes an editor after a notebook is trashed and releases its viewport', async ({
  page,
}) => {
  const id = await openEditor(page);
  await page.evaluate(async (notebookId) => {
    const g = globalThis as unknown as {
      __nen: {
        services: {
          services: {
            library: { accessor: { notebooks: { trash(id: string): void } } };
            docStore: { flush(): Promise<void> };
          };
        };
      };
    };
    const services = g.__nen.services.services;
    services.library.accessor.notebooks.trash(notebookId);
    await services.docStore.flush();
  }, id);
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('.viewport')).toHaveCount(0);
  await expect(page.getByText('Notebook moved to Trash', { exact: true })).toBeAttached();
});

test('[SYNC-1] closes an editor when another tab permanently deletes the notebook', async ({
  page,
  context,
}) => {
  const id = await openEditor(page);
  const sibling = await context.newPage();
  try {
    await sibling.goto('./');
    await waitForAppReady(sibling);
    await sibling.evaluate(async (notebookId) => {
      const g = globalThis as unknown as {
        __nen: {
          services: {
            services: {
              library: {
                doc: { transact(fn: () => void, origin: string): void };
                accessor: { notebooks: { trash(id: string): void; markPurged(id: string): void } };
              };
              docStore: { flush(): Promise<void> };
            };
          };
        };
      };
      const { library, docStore } = g.__nen.services.services;
      library.doc.transact(() => {
        library.accessor.notebooks.trash(notebookId);
        library.accessor.notebooks.markPurged(notebookId);
      }, 'local');
      await docStore.flush();
    }, id);
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.locator('.viewport')).toHaveCount(0);
    await expect(page.getByText('Notebook permanently deleted', { exact: true })).toBeAttached();
  } finally {
    await sibling.close();
  }
});
