import {
  countNotebookRecords,
  createFolder,
  installNavLog,
  readNavLog,
  seedLibraryEntries,
  seedRealNotebook,
  trashEntry,
} from './support/library.ts';
import { shot } from './support/shot.ts';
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
    // Budget ruling (T1, coordinator): the 300 ms budget is the FASTEST of three runs, each from a freshly
    // opened Library, so a CPU-load spike on one run cannot fail the test while a real regression (a modal, a
    // heavy import on the Quick note path) slows every run and still fails. Every run must open #/n/<id> with
    // no modal. Real-device timing stays with Q1 and H1.
    const elapsed: number[] = [];
    for (let run = 0; run < 3; run += 1) {
      // A fresh document each run: resets the in-page click timestamp and the navigation log.
      await page.goto('about:blank');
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
      elapsed.push((nav?.at ?? Infinity) - clickedAt);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    expect(Math.min(...elapsed), `Quick note open times (ms): ${elapsed.join(', ')}`).toBeLessThan(
      300,
    );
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
    await expect(page.getByRole('button', { name: 'Create notebook' })).toBeVisible();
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

  test('[LIB-2] notebook rename, move to folder, and duplicate', async ({ page }) => {
    await open(page);
    const targetFolder = await createFolder(page, 'Science');
    const origId = await seedRealNotebook(page, 'BioDraft');
    await reload(page);

    // Rename
    await pick(page, 'Options for BioDraft', 'Rename');
    await page.getByRole('textbox').fill('Biology');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('link', { name: /^Biology/ })).toBeVisible();

    // Duplicate
    await pick(page, 'Options for Biology', 'Duplicate');
    await expect(page.getByRole('link', { name: /^Biology copy/ })).toBeVisible();

    // Move original to Science folder; copy stays at root
    await page.getByRole('button', { name: 'Options for Biology', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Move to folder…' }).click();
    await page.getByRole('combobox').selectOption(targetFolder);
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await open(page, `./#/?folder=${targetFolder}`);
    await expect(page.getByRole('link', { name: /^Biology,/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Biology copy/ })).toHaveCount(0);
    expect(origId).toBeTruthy();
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

  test('[LIB-3] tags can be added, filtered, and removed', async ({ page }) => {
    await open(page);
    await seedLibraryEntries(page, [{ title: 'TaggedNote' }, { title: 'PlainNote' }]);
    await reload(page);

    await pick(page, 'Options for TaggedNote', 'Edit tags');
    await page.getByRole('textbox').fill('midterm');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/^#?midterm$/).first()).toBeVisible();

    // Filter via sidebar/tag route
    const width = page.viewportSize()?.width ?? 1024;
    if (width < 1024) {
      await page.getByRole('button', { name: 'Open sidebar' }).click();
    }
    await page
      .getByRole('navigation', { name: 'Library navigation' })
      .getByRole('button', { name: /midterm/i })
      .click();
    await expect(page.getByRole('link', { name: /^TaggedNote/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /^PlainNote/ })).toHaveCount(0);

    // Clear tag filter, then remove tag from the notebook
    await page.getByRole('button', { name: 'Clear tag filter' }).click();
    await expect(page.getByRole('link', { name: /^PlainNote/ })).toBeVisible();
    await pick(page, 'Options for TaggedNote', 'Edit tags');
    await page.getByRole('button', { name: '#midterm, remove tag' }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('main').getByText(/^#?midterm$/)).toHaveCount(0);
  });

  test('[LIB-3] Editor Back returns to nested folder, Starred, and #/ on cold deep link', async ({
    page,
  }) => {
    await open(page);
    const parent = await createFolder(page, 'Term');
    const nested = await createFolder(page, 'Lectures', parent);
    const inFolderId = await seedRealNotebook(page, 'Week1');
    const starredId = await seedRealNotebook(page, 'StarNote');
    await page.evaluate(
      async ({ fId, nId, sId }) => {
        const { services } = (
          globalThis as unknown as {
            __nen: {
              services: {
                services: {
                  docStore: { flush(): Promise<void> };
                  library: {
                    doc: { transact(fn: () => void, origin: string): void };
                    accessor: {
                      notebooks: {
                        move(id: string, folder: string | null): void;
                        update(id: string, patch: { starred: boolean }): void;
                      };
                    };
                  };
                };
              };
            };
          }
        ).__nen.services;
        services.library.doc.transact(() => {
          services.library.accessor.notebooks.move(nId, fId);
          services.library.accessor.notebooks.update(sId, { starred: true });
        }, 'local');
        await services.docStore.flush();
      },
      { fId: nested, nId: inFolderId, sId: starredId },
    );

    // 1. Nested folder -> open notebook -> Back returns to #/?folder=<nested>
    await open(page, `./#/?folder=${nested}`);
    await page.getByRole('link', { name: /^Week1/ }).click();
    await expect(page).toHaveURL(new RegExp(`#/n/${inFolderId}`));
    await page.getByRole('button', { name: 'Back to Library' }).click();
    await expect(page).toHaveURL(new RegExp(`#/?\\?folder=${nested}`));
    await expect(page.getByRole('heading', { level: 1, name: 'Lectures' })).toBeVisible();

    // 2. #/starred -> open notebook -> Back returns to #/starred
    await open(page, './#/starred');
    await page.getByRole('link', { name: /^StarNote/ }).click();
    await expect(page).toHaveURL(new RegExp(`#/n/${starredId}`));
    await page.getByRole('button', { name: 'Back to Library' }).click();
    await expect(page).toHaveURL(/#\/starred$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Starred' })).toBeVisible();

    // 3. Cold deep link #/n/<id> in a fresh tab (no prior Library history) -> Back lands on #/
    const coldPage = await page.context().newPage();
    try {
      await coldPage.goto(`./#/n/${inFolderId}`);
      await waitForAppReady(coldPage);
      await coldPage.getByRole('button', { name: 'Back to Library' }).click();
      await expect(coldPage).toHaveURL(/#\/$/);
      await expect(
        coldPage.getByRole('heading', { level: 1, name: 'All notebooks' }),
      ).toBeVisible();
    } finally {
      await coldPage.close();
    }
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
    // Wait for the virtualised list to settle (scroll position stable, target row rendered) before asserting.
    let lastPosition = '';
    await expect
      .poll(
        async () => {
          const position = await page.evaluate(() => {
            const g = globalThis as unknown as {
              scrollY: number;
              document: { querySelector(s: string): { scrollTop: number } | null };
            };
            return [g.scrollY, g.document.querySelector('main')?.scrollTop ?? 0].join(':');
          });
          const stable = position === lastPosition && position !== '0:0'; // moved, then still
          lastPosition = position;
          return stable;
        },
        { timeout: 15_000 }, // wheel -> virtual window render is correct but slow on WebKit under load
      )
      .toBe(true);
    await expect(page.getByRole('link', { name: /^Bulk 09\d\d/ }).first()).toBeVisible({
      timeout: 15_000,
    });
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

    await page.getByRole('button', { name: 'Delete now, Doomed' }).click();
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

  test('[SYNC-3] renders the three problem badges and opens the quarantine popover', async ({
    page,
  }) => {
    await open(page);
    const [roId, syncId, quarId] = await seedLibraryEntries(page, [
      { title: 'NewerNote' },
      { title: 'SyncFormatNote' },
      { title: 'QuarantinedNote' },
    ]);
    await page.evaluate(
      ({ ro, su, q }) => {
        const g = globalThis as unknown as {
          __nen?: {
            library?: {
              registerProblemSource: (src: {
                get(
                  id: string,
                ): { readOnly?: boolean; syncUpdate?: boolean; quarantined?: boolean } | undefined;
                subscribe(fn: () => void): () => void;
                retry?: (id: string) => void;
              }) => () => void;
            };
          };
        };
        const map = new Map([
          [ro, { readOnly: true }],
          [su, { syncUpdate: true }],
          [q, { quarantined: true }],
        ]);
        g.__nen?.library?.registerProblemSource({
          get: (id) => map.get(id),
          subscribe: () => () => undefined,
          retry: () => undefined,
        });
      },
      { ro: roId ?? '', su: syncId ?? '', q: quarId ?? '' },
    );

    await expect(page.getByText('Update to edit')).toBeVisible();
    await expect(page.getByText('Update to sync')).toBeVisible();
    const chip = page.getByRole('button', { name: /Sync issue/ });
    await expect(chip).toBeVisible();

    const initialViewport = page.viewportSize() ?? { width: 1180, height: 820 };
    try {
      // Medium+ width (1180x820): non-modal Popover anchored within 8 +/- 2 pt of the chip.
      await page.setViewportSize({ width: 1180, height: 820 });
      await expect(chip).toBeVisible();
      const chipBox = await chip.boundingBox();
      expect(chipBox).not.toBeNull();
      await chip.click();
      const pop = page.getByRole('dialog', {
        name: /Part of "QuarantinedNote" couldn't sync cleanly/i,
      });
      await expect(pop).toBeVisible();
      await expect(pop).toHaveAttribute('aria-modal', 'false');
      expect(await pop.getAttribute('data-sheet-detent')).toBeNull();
      const popBox = await pop.boundingBox();
      expect(popBox).not.toBeNull();
      if (chipBox && popBox) {
        const gapBelow = popBox.y - (chipBox.y + chipBox.height);
        expect(gapBelow).toBeGreaterThanOrEqual(6);
        expect(gapBelow).toBeLessThanOrEqual(10);
      }
      await expect(page.getByRole('button', { name: 'Retry now' })).toBeVisible();
      await page.getByRole('button', { name: 'Retry now' }).click();
      await expect(pop).toHaveCount(0);

      // Compact width (320x800): renders as a medium-detent Sheet.
      await page.setViewportSize({ width: 320, height: 800 });
      await chip.scrollIntoViewIfNeeded();
      await chip.click();
      await expect(pop).toBeVisible();
      await expect(pop).toHaveAttribute('data-sheet-detent', 'medium');
      await page.keyboard.press('Escape');
      await expect(pop).toHaveCount(0);
    } finally {
      await page.setViewportSize(initialViewport);
    }
  });

  test('[SYNC-3] flipped bottom-row card menu and quarantine popover stay within 8 +/- 2 pt of trigger at 1180x820', async ({
    page,
  }, testInfo) => {
    const initialViewport = page.viewportSize() ?? { width: 1180, height: 820 };
    try {
      await page.setViewportSize({ width: 1180, height: 820 });
      await open(page);
      // Seed 1 folder + 8 notebooks so the second row sits in the bottom band where popovers flip above.
      await createFolder(page, 'Archive');
      const ids = await seedLibraryEntries(page, [
        { title: 'Card 01' },
        { title: 'Card 02' },
        { title: 'Card 03' },
        { title: 'Card 04' },
        { title: 'Card 05' },
        { title: 'Card 06' },
        { title: 'Card 07' },
        { title: 'Card 08' },
      ]);
      const targetId = ids[7] ?? '';
      await page.evaluate((id) => {
        const g = globalThis as unknown as {
          __nen?: {
            library?: {
              registerProblemSource: (src: {
                get(k: string): { quarantined?: boolean } | undefined;
                subscribe(fn: () => void): () => void;
              }) => () => void;
            };
          };
        };
        g.__nen?.library?.registerProblemSource({
          get: (k) => (k === id ? { quarantined: true } : undefined),
          subscribe: () => () => undefined,
        });
      }, targetId);

      // Scroll Card 08's options button into the bottom flip band (y > 600 in 820 px viewport).
      const optBtn = page.getByRole('button', { name: 'Options for Card 08', exact: true });
      await optBtn.scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        const g = globalThis as unknown as {
          document: {
            querySelector: (
              s: string,
            ) => { getBoundingClientRect: () => { bottom: number } } | null;
          };
          scrollBy: (x: number, y: number) => void;
        };
        const btn = g.document.querySelector('button[aria-label="Options for Card 08"]');
        if (btn) {
          const delta = btn.getBoundingClientRect().bottom - 720;
          g.scrollBy(0, delta);
        }
      });
      const optBox = await optBtn.boundingBox();
      expect(optBox).not.toBeNull();
      expect((optBox?.y ?? 0) + (optBox?.height ?? 0)).toBeGreaterThan(600);

      // 1. Flipped card Options menu: bottom edge within 8 +/- 2 pt of trigger top.
      await optBtn.click();
      const menuDialog = page.getByRole('dialog', { name: 'Options for Card 08' });
      await expect(menuDialog).toBeVisible();
      const menuBox = await menuDialog.boundingBox();
      expect(menuBox).not.toBeNull();
      if (optBox && menuBox) {
        const gap = optBox.y - (menuBox.y + menuBox.height);
        expect(gap).toBeGreaterThanOrEqual(6);
        expect(gap).toBeLessThanOrEqual(10);
      }
      await page.keyboard.press('Escape');
      await expect(menuDialog).toHaveCount(0);

      // 2. Flipped quarantine popover: bottom edge within 8 +/- 2 pt of chip top.
      const chip = page.getByRole('button', { name: /Sync issue/ });
      const chipBox = await chip.boundingBox();
      expect(chipBox).not.toBeNull();
      await chip.click();
      const quarDialog = page.getByRole('dialog', {
        name: /Part of "Card 08" couldn't sync cleanly/i,
      });
      await expect(quarDialog).toBeVisible();
      await shot(page, testInfo, 'library-quarantine-1180-light');
      const quarBox = await quarDialog.boundingBox();
      expect(quarBox).not.toBeNull();
      if (chipBox && quarBox) {
        const gap = chipBox.y - (quarBox.y + quarBox.height);
        expect(gap).toBeGreaterThanOrEqual(6);
        expect(gap).toBeLessThanOrEqual(10);
      }
      await page.keyboard.press('Escape');
    } finally {
      await page.setViewportSize(initialViewport);
    }
  });

  test('[SYNC-3] popover respects 60vh cap on tall content and stays >= 24 pt above bottom from a mid-screen chip', async ({
    page,
  }) => {
    const initialViewport = page.viewportSize() ?? { width: 1180, height: 820 };
    try {
      await page.setViewportSize({ width: 1180, height: 820 });
      await open(page);
      const ids = await seedLibraryEntries(page, [
        { title: 'Tall 01' },
        { title: 'Tall 02' },
        { title: 'Tall 03' },
        { title: 'Tall 04' },
        { title: 'Tall 05' },
        { title: 'Tall 06' },
      ]);
      const midId = ids[4] ?? '';
      await page.evaluate((id) => {
        const g = globalThis as unknown as {
          __nen?: {
            library?: {
              registerProblemSource: (src: {
                get(k: string): { quarantined?: boolean } | undefined;
                subscribe(fn: () => void): () => void;
              }) => () => void;
            };
          };
        };
        g.__nen?.library?.registerProblemSource({
          get: (k) => (k === id ? { quarantined: true } : undefined),
          subscribe: () => () => undefined,
        });
      }, midId);

      // 1. Tall content inside Library options popover stays <= 0.6 * innerHeight (+1 pt tolerance).
      await page.getByRole('button', { name: 'Library options' }).click();
      const moreDialog = page.getByRole('dialog', { name: 'Library options' });
      await expect(moreDialog).toBeVisible();
      await page.evaluate(() => {
        const g = globalThis as unknown as {
          document: {
            querySelector: (s: string) => { appendChild: (el: unknown) => void } | null;
            createElement: (t: string) => { style: { height: string; flexShrink: string } };
          };
        };
        const dlg = g.document.querySelector('[role="dialog"][aria-label="Library options"]');
        if (dlg) {
          const spacer = g.document.createElement('div');
          spacer.style.height = '900px';
          spacer.style.flexShrink = '0';
          dlg.appendChild(spacer);
        }
      });
      const moreBox = await moreDialog.boundingBox();
      expect(moreBox).not.toBeNull();
      expect(moreBox?.height ?? Infinity).toBeLessThanOrEqual(0.6 * 820 + 1);
      await page.keyboard.press('Escape');
      await expect(moreDialog).toHaveCount(0);

      // 2. Below popover from a mid-screen chip (bottom ~460) with tall content ends >= 24 pt above window bottom.
      const chip = page.getByRole('button', { name: /Sync issue/ });
      await chip.scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        const g = globalThis as unknown as {
          document: {
            querySelector: (
              s: string,
            ) => { getBoundingClientRect: () => { bottom: number } } | null;
          };
          scrollBy: (x: number, y: number) => void;
        };
        for (const btn of (
          g.document as unknown as {
            querySelectorAll: (s: string) => Iterable<{
              textContent: string | null;
              getBoundingClientRect: () => { bottom: number };
            }>;
          }
        ).querySelectorAll('button')) {
          if (btn.textContent?.includes('Sync issue')) {
            const delta = btn.getBoundingClientRect().bottom - 460;
            g.scrollBy(0, delta);
            break;
          }
        }
      });
      await chip.click();
      const quarDialog = page.getByRole('dialog', {
        name: /Part of "Tall 05" couldn't sync cleanly/i,
      });
      await expect(quarDialog).toBeVisible();
      await page.evaluate(() => {
        const g = globalThis as unknown as {
          document: {
            querySelector: (s: string) => { appendChild: (el: unknown) => void } | null;
            createElement: (t: string) => { style: { height: string; flexShrink: string } };
          };
        };
        const dlg = g.document.querySelector('[role="dialog"][aria-modal="false"]');
        if (dlg) {
          const spacer = g.document.createElement('div');
          spacer.style.height = '900px';
          spacer.style.flexShrink = '0';
          dlg.appendChild(spacer);
        }
      });
      const quarBox = await quarDialog.boundingBox();
      expect(quarBox).not.toBeNull();
      expect((quarBox?.y ?? 0) + (quarBox?.height ?? 0)).toBeLessThanOrEqual(820 - 24 + 1);
      await page.keyboard.press('Escape');
    } finally {
      await page.setViewportSize(initialViewport);
    }
  });
});

test.describe('[LIB-1] [LIB-2] tree disclosure geometry and outside-tap focus return', () => {
  test('[LIB-1] 40+ char folder disclosure is >= 44x44, all tree rows are 44 pt, and tapping chevron toggles without navigating', async ({
    page,
  }) => {
    const initialViewport = page.viewportSize() ?? { width: 1180, height: 820 };
    try {
      await open(page);
      const longName = 'A very long academic semester folder name exceeding forty characters';
      const parentId = await createFolder(page, longName);
      const childId = await createFolder(page, 'Child Folder', parentId);
      await createFolder(page, 'Grandchild Folder', childId);
      await createFolder(page, 'Leaf Folder');

      for (const size of [
        { width: 1180, height: 820 },
        { width: 320, height: 800 },
      ]) {
        await page.setViewportSize(size);
        await open(page);
        if (size.width < 1024) {
          await page.getByRole('button', { name: 'Open sidebar' }).click();
        }
        const tree = page.getByRole('tree', { name: 'Folders' });
        await expect(tree).toBeVisible();

        // Every tree row (parent and leaf) is 44 +/- 1 pt tall, disclosures share one x,
        // and folder icons indent by 16 * (level - 1).
        const items = tree.getByRole('treeitem');
        const count = await items.count();
        expect(count).toBe(4);
        const disclosureXs: number[] = [];
        let level1IconX: number | null = null;
        for (let i = 0; i < count; i++) {
          const row = items.nth(i);
          const rowBox = await row.boundingBox();
          expect(rowBox).not.toBeNull();
          expect(rowBox?.height ?? 0).toBeGreaterThanOrEqual(43);
          expect(rowBox?.height ?? 0).toBeLessThanOrEqual(45);

          const level = Number(await row.getAttribute('aria-level'));
          const iconBox = await row.locator('svg').first().boundingBox();
          expect(iconBox).not.toBeNull();
          if (iconBox) {
            if (level === 1 && level1IconX === null) level1IconX = iconBox.x;
            if (level1IconX !== null) {
              expect(Math.abs(iconBox.x - (level1IconX + 16 * (level - 1)))).toBeLessThanOrEqual(1);
            }
          }

          const rowDisc = row.locator('span[aria-hidden="true"]');
          if ((await rowDisc.count()) > 0) {
            const box = await rowDisc.boundingBox();
            expect(box).not.toBeNull();
            if (box) disclosureXs.push(box.x);
          }
        }
        expect(disclosureXs.length).toBeGreaterThanOrEqual(2);
        const firstDiscX = disclosureXs[0] ?? 0;
        for (const x of disclosureXs) {
          expect(Math.abs(x - firstDiscX)).toBeLessThanOrEqual(1);
        }

        // Disclosure chevron on the 40+ char folder is >= 44x44 and toggles without navigating.
        const longRow = items.filter({ hasText: longName }).first();
        await expect(longRow).toHaveAttribute('aria-expanded', 'true');
        const disclosure = longRow.locator('span[aria-hidden="true"]');
        const discBox = await disclosure.boundingBox();
        expect(discBox).not.toBeNull();
        expect(discBox?.width ?? 0).toBeGreaterThanOrEqual(43.5);
        expect(discBox?.height ?? 0).toBeGreaterThanOrEqual(43.5);

        const hashBefore = await page.evaluate(
          () => (globalThis as unknown as { location: { hash: string } }).location.hash,
        );
        if (discBox) {
          await page.mouse.click(discBox.x + discBox.width / 2, discBox.y + discBox.height / 2);
        }
        await expect(longRow).toHaveAttribute('aria-expanded', 'false');
        const hashAfterCollapse = await page.evaluate(
          () => (globalThis as unknown as { location: { hash: string } }).location.hash,
        );
        expect(hashAfterCollapse).toBe(hashBefore);

        if (discBox) {
          await page.mouse.click(discBox.x + discBox.width / 2, discBox.y + discBox.height / 2);
        }
        await expect(longRow).toHaveAttribute('aria-expanded', 'true');
      }
    } finally {
      await page.setViewportSize(initialViewport);
    }
  });

  test('[LIB-2] outside tap on Library options menu returns focus to the trigger at 1180 and 320', async ({
    page,
  }, testInfo) => {
    const initialViewport = page.viewportSize() ?? { width: 1180, height: 820 };
    const useTouch = testInfo.project.use.hasTouch === true;
    try {
      await open(page);
      for (const size of [
        { width: 1180, height: 820 },
        { width: 320, height: 800 },
      ]) {
        await page.setViewportSize(size);
        const moreBtn = page.getByRole('button', { name: 'Library options' });
        await expect(moreBtn).toBeVisible();
        const tapX = size.width >= 1024 ? 360 : 160;
        const tapY = size.width >= 1024 ? 300 : 120;

        if (useTouch) {
          const btnBox = await moreBtn.boundingBox();
          expect(btnBox).not.toBeNull();
          if (btnBox) {
            await page.touchscreen.tap(btnBox.x + btnBox.width / 2, btnBox.y + btnBox.height / 2);
          }
          await expect(page.getByRole('menu', { name: 'Library options' })).toBeVisible();
          await page.touchscreen.tap(tapX, tapY);
        } else {
          await moreBtn.focus();
          await moreBtn.click();
          await expect(page.getByRole('menu', { name: 'Library options' })).toBeVisible();
          await page.mouse.click(tapX, tapY);
        }
        await expect(page.getByRole('menu', { name: 'Library options' })).toHaveCount(0);
        await expect(moreBtn).toBeFocused();
      }
    } finally {
      await page.setViewportSize(initialViewport);
    }
  });
});
