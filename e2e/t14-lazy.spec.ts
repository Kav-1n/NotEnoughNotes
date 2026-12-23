import { openEditor } from './support/editor.ts';
import { invokeAction } from './support/selection.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

async function checkFirstFrame(page: Page) {
  const pen = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await expect(pen).toBeVisible();
  const [complete] = await Promise.all([
    page.evaluate(() => {
      const g = globalThis as unknown as {
        requestAnimationFrame(cb: () => void): void;
        document: {
          querySelector(selector: string): { querySelector(selector: string): unknown } | null;
        };
      };
      return new Promise<boolean>((resolve) => {
        const start = Date.now();
        const sample = () => {
          const dialog = g.document.querySelector('[role="dialog"]');
          if (!dialog && Date.now() - start < 10000) g.requestAnimationFrame(sample);
          else resolve(Boolean(dialog?.querySelector('[role="tabpanel"]')));
        };
        g.requestAnimationFrame(sample);
      });
    }),
    pen.click(),
  ]);
  expect(complete).toBe(true);
  await expect(page.getByRole('tab', { name: 'Color-blind safe' })).toBeVisible();
}

test('cold Pen options include the picker in the first dialog frame', async ({ page }) => {
  await openEditor(page);
  await checkFirstFrame(page);
});

test('one Library visit precaches cold editor panels for offline use', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Playwright WebKit aborts offline navigations before the service worker.',
  );
  await page.goto('./');
  await waitForAppReady(page);
  await page.evaluate(async () => {
    const g = globalThis as unknown as {
      navigator: { serviceWorker: { ready: Promise<unknown> } };
    };
    await g.navigator.serviceWorker.ready;
  });
  // Seed only after reload so navigation cannot cancel the outgoing Library's cover request.
  const failed: string[] = [];
  page.on('requestfailed', (request) => {
    if (request.url().includes('/assets/')) failed.push(request.url());
  });
  await context.setOffline(true);
  await page.reload();
  await waitForAppReady(page);
  const id = await page.evaluate(async () => {
    const g = globalThis as unknown as {
      __nen: {
        services: {
          seedNotebook(input: {
            pages: number;
            strokesPerPage: number;
            title: string;
          }): Promise<{ notebookId: string }>;
        };
      };
    };
    return (
      await g.__nen.services.seedNotebook({ pages: 3, strokesPerPage: 1, title: 'Offline panels' })
    ).notebookId;
  });
  await page.goto('./#/n/' + encodeURIComponent(id));
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await checkFirstFrame(page);
  await page.keyboard.press('Escape');
  const mod = await page.evaluate(async () => {
    const g = globalThis as unknown as {
      __nen: {
        services: { services: { keymap: { whenLoaded(): Promise<void>; platform: string } } };
      };
    };
    const keys = g.__nen.services.services.keymap;
    await keys.whenLoaded();
    return keys.platform === 'apple' ? 'Meta' : 'Control';
  });
  await page.keyboard.press(mod + '+f');
  await expect(page.locator('[data-find-bar="true"] input')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /1 of 3, page navigator/i }).click();
  await expect(page.locator('[data-page-id] img[src^="blob:"]').first()).toBeVisible();
  expect(failed).toEqual([]);
});

test.describe('image import code that does not load', () => {
  // A service worker would answer the chunk from its precache, past the route below.
  test.use({ serviceWorkers: 'block' });

  test('blames the app, not the picked file', async ({ page, errorGuard }) => {
    errorGuard.allowConsoleError(/status of 404/);
    let refused = 0;
    await page.route(/\/assets\/ingest-[^/]+\.js$/, (route) => {
      refused += 1;
      return route.fulfill({ status: 404, body: '' });
    });
    await openEditor(page);
    const chooser = page.waitForEvent('filechooser');
    const done = invokeAction(page, 'image.insert');
    await (
      await chooser
    ).setFiles({ name: 'holiday.png', mimeType: 'image/png', buffer: Buffer.from('unread') });
    const toast = page.getByTestId('nen-toast-pill');
    await expect(toast).toContainText(
      'Couldn\'t import "holiday.png" — part of the app didn\'t load. Try again, or reload NotEnoughNotes.',
    );
    await expect(toast).not.toContainText('damaged');
    await done;
    expect(refused).toBeGreaterThan(0);
  });
});
