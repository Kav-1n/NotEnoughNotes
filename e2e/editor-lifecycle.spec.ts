import { openEditor, openNotebook, strokeCount } from './support/editor.ts';
import { drawPenStroke } from './support/pen.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

interface ClientPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Purges `notebookId` from a second tab of the same context, as a sibling device's sync would, and keeps that tab
 * open while `whileOpen` runs.
 */
async function purgeFromSibling(
  page: Page,
  notebookId: string,
  whileOpen: () => Promise<void>,
): Promise<void> {
  const sibling = await page.context().newPage();
  try {
    await sibling.goto('./');
    await waitForAppReady(sibling);
    await sibling.evaluate(async (id) => {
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
        library.accessor.notebooks.trash(id);
        library.accessor.notebooks.markPurged(id);
      }, 'local');
      await docStore.flush();
    }, notebookId);
    await whileOpen();
  } finally {
    await sibling.close();
  }
}

/** Ids of the page ops in IndexedDB (`ops` rows whose doc is a page, `pg:`), after a flush. */
function pageOpIds(page: Page): Promise<number[]> {
  return page.evaluate(async () => {
    interface Request<T> {
      readonly result: T;
      onsuccess: (() => void) | null;
      onerror: (() => void) | null;
    }
    interface Database {
      transaction(
        store: string,
        mode: 'readonly',
      ): { objectStore(name: string): { getAll(): Request<{ id: number; docId: string }[]> } };
      close(): void;
    }
    const g = globalThis as unknown as {
      indexedDB: { open(name: string): Request<Database> };
      __nen: { services: { services: { docStore: { flush(): Promise<void> } } } };
    };
    await g.__nen.services.services.docStore.flush();
    const settle = <T>(request: Request<T>): Promise<T> =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(new Error('IndexedDB request failed'));
        };
      });
    const db = await settle(g.indexedDB.open('notenoughnotes'));
    try {
      const rows = await settle(db.transaction('ops', 'readonly').objectStore('ops').getAll());
      return rows.filter((row) => row.docId.startsWith('pg:')).map((row) => row.id);
    } finally {
      db.close();
    }
  });
}

/**
 * Puts an Apple Pencil down on the canvas and moves it through `points` (client coordinates) without lifting.
 */
async function penDownAndMove(page: Page, points: readonly ClientPoint[]): Promise<void> {
  await page.evaluate((path) => {
    const g = globalThis as unknown as {
      document: { querySelector(selector: string): { dispatchEvent(ev: unknown): boolean } | null };
      PointerEvent: new (type: string, init?: Record<string, unknown>) => object;
    };
    const viewport = g.document.querySelector('.viewport');
    if (!viewport) throw new Error('Missing editor viewport');
    path.forEach((point, index) => {
      viewport.dispatchEvent(
        new g.PointerEvent(index === 0 ? 'pointerdown' : 'pointermove', {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 61,
          pointerType: 'pen',
          isPrimary: true,
          clientX: point.x,
          clientY: point.y,
          pressure: 0.5,
          button: index === 0 ? 0 : -1,
          buttons: 1,
        }),
      );
    });
  }, points);
}

/** Lifts the Pencil at `point` on whatever is under it now (the canvas may be gone). */
async function penUp(page: Page, point: ClientPoint): Promise<void> {
  await page.evaluate(({ x, y }) => {
    interface Target {
      dispatchEvent(ev: unknown): boolean;
    }
    const g = globalThis as unknown as {
      document: { body: Target; elementFromPoint(x: number, y: number): Target | null };
      PointerEvent: new (type: string, init?: Record<string, unknown>) => object;
    };
    (g.document.elementFromPoint(x, y) ?? g.document.body).dispatchEvent(
      new g.PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 61,
        pointerType: 'pen',
        isPrimary: true,
        clientX: x,
        clientY: y,
        button: 0,
        buttons: 0,
      }),
    );
  }, point);
}

/** The engine's current page: the one at the top of the viewport (`__nen.editor.snapshot('page')`). */
function currentPageId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      (
        globalThis as unknown as {
          __nen?: { editor?: { snapshot(topic: 'page'): { readonly pageId: string | null } } };
        }
      ).__nen?.editor?.snapshot('page').pageId ?? null,
  );
}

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
}) => {
  const id = await openEditor(page);
  await purgeFromSibling(page, id, async () => {
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.locator('.viewport')).toHaveCount(0);
    await expect(page.getByText('Notebook permanently deleted', { exact: true })).toBeAttached();
  });
});

test('[SYNC-1] discards a stroke still down when another tab permanently deletes the notebook', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'chromium-landscape',
    'Two-tab checks run on chromium-landscape (B1b-fix ruling 9)',
  );
  const id = await openEditor(page);
  const box = await page.locator('.viewport').boundingBox();
  if (!box) throw new Error('Missing editor viewport');
  const path = [
    { x: box.x + 130, y: box.y + 180 },
    { x: box.x + 190, y: box.y + 200 },
    { x: box.x + 260, y: box.y + 220 },
  ];
  const before = await pageOpIds(page);
  await penDownAndMove(page, path);
  const mid = path[1] ?? path[0];
  if (!mid) throw new Error('Missing stroke point');
  // The ink is wet: drawn on the wet layer, not yet committed to the page.
  await expect
    .poll(() =>
      page.evaluate(
        ({ x, y }) =>
          (
            globalThis as unknown as {
              __nen?: {
                editor?: { probe(x: number, y: number): { top: { layer: string } | null } };
              };
            }
          ).__nen?.editor?.probe(x, y).top?.layer ?? null,
        mid,
      ),
    )
    .toBe('wet');
  await purgeFromSibling(page, id, async () => {
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.locator('.viewport')).toHaveCount(0);
    await expect(page.getByText('Notebook permanently deleted', { exact: true })).toBeAttached();
  });
  await penUp(page, path[path.length - 1] ?? mid);
  const after = await pageOpIds(page);
  const newest = Math.max(0, ...before);
  expect(after.filter((opId) => opId > newest)).toEqual([]);
});

test('[PAGE-1][HIST-1] a ?page= link inside the open notebook scrolls there and keeps undo', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'chromium-landscape',
    'Route checks run on chromium-landscape (B1b-fix ruling 13)',
  );
  const { notebookId, pageIds } = await openNotebook(page, 3);
  const [first, , last] = pageIds;
  if (first === undefined || last === undefined) throw new Error('Missing seeded pages');
  await drawPenStroke(
    page,
    page.locator('.viewport'),
    [
      { x: 130, y: 180, pressure: 0.4 },
      { x: 190, y: 200, pressure: 0.6 },
      { x: 260, y: 220, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);
  const goToPage = (pageId: string) =>
    page.evaluate(
      (hash) => {
        (globalThis as unknown as { location: { hash: string } }).location.hash = hash;
      },
      `#/n/${encodeURIComponent(notebookId)}?page=${encodeURIComponent(pageId)}`,
    );
  await goToPage(last);
  await expect.poll(() => currentPageId(page)).toBe(last);
  // The same engine is still mounted, so the stroke's undo entry survived the route change.
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await goToPage(first);
  await expect.poll(() => currentPageId(page)).toBe(first);
  await expect.poll(() => strokeCount(page)).toBe(0);
});
