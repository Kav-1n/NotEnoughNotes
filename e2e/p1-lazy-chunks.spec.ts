import fs from 'node:fs';
import { unzipSync } from 'fflate';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

/**
 * P1 slice B: the library sheets, the export module and the startup GC modules are separate chunks. They must be
 * precached, open offline, behave exactly like a static import (title, focus inside, Escape closes, focus returns to the
 * opener) and the editor must show no raw catalogue key.
 */

interface Hooks {
  seedNotebook(input: {
    pages: number;
    strokesPerPage: number;
    title?: string;
    retain?: boolean;
  }): Promise<unknown>;
  failNextTx(name: string, count?: number): void;
  clearFaults(): void;
}
interface BrowserGlobal {
  __nen?: { services?: Hooks };
  navigator: { serviceWorker: { ready: Promise<{ active: { state: string } | null }> } };
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto('./#/');
  await waitForAppReady(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function waitForSwActive(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const reg = await (globalThis as unknown as BrowserGlobal).navigator.serviceWorker.ready;
    const deadline = Date.now() + 30_000;
    while (reg.active?.state !== 'activated' && Date.now() < deadline) {
      await new Promise<void>((r) => {
        setTimeout(r, 100);
      });
    }
  });
}

async function seed(page: Page, title: string): Promise<void> {
  await page.evaluate(async (name) => {
    const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
    if (!hooks) throw new Error('Missing window.__nen.services');
    await hooks.seedNotebook({ pages: 1, strokesPerPage: 2, title: name });
  }, title);
}

/** Every sheet: opens from its opener, shows its title, has focus inside, closes on Escape and returns focus. */
async function checkSheets(page: Page): Promise<void> {
  const openers: {
    name: string;
    open: () => Promise<void>;
    opener: () => ReturnType<Page['getByRole']>;
    dialog: string;
  }[] = [
    {
      name: 'New notebook',
      opener: () => page.getByRole('button', { name: 'New', exact: true }),
      open: async () => {
        await page.getByRole('button', { name: 'New', exact: true }).click();
        await page.getByRole('menuitem', { name: 'New notebook' }).click();
      },
      dialog: 'New notebook',
    },
    {
      name: 'Rename',
      opener: () => page.getByRole('button', { name: 'Options for Lazy One' }).first(),
      open: async () => {
        await page.getByRole('button', { name: 'Options for Lazy One' }).first().click();
        await page.getByRole('menuitem', { name: 'Rename' }).click();
      },
      dialog: 'Rename',
    },
    {
      name: 'Move',
      opener: () => page.getByRole('button', { name: 'Options for Lazy One' }).first(),
      open: async () => {
        await page.getByRole('button', { name: 'Options for Lazy One' }).first().click();
        await page.getByRole('menuitem', { name: 'Move to folder…' }).click();
      },
      dialog: 'Move',
    },
    {
      name: 'Tags',
      opener: () => page.getByRole('button', { name: 'Options for Lazy One' }).first(),
      open: async () => {
        await page.getByRole('button', { name: 'Options for Lazy One' }).first().click();
        await page.getByRole('menuitem', { name: 'Edit tags' }).click();
      },
      dialog: 'Edit tags',
    },
  ];
  for (const sheet of openers) {
    await sheet.open();
    const dialog = page.getByRole('dialog').filter({ hasText: sheet.dialog }).first();
    await expect(dialog, `${sheet.name} sheet opens`).toBeVisible();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const doc = (
              globalThis as unknown as {
                document: { activeElement: { closest(s: string): unknown } | null };
              }
            ).document;
            return Boolean(doc.activeElement?.closest('[role="dialog"]'));
          }),
        { message: `${sheet.name}: focus moves inside the sheet` },
      )
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(sheet.opener(), `${sheet.name}: focus returns to the opener`).toBeFocused();
  }

  // Smart view sheet (sidebar section, may need the sidebar opened on narrow widths).
  const newSmart = page.getByRole('button', { name: 'New smart view' });
  if (!(await newSmart.isVisible())) {
    await page.getByRole('button', { name: 'Open sidebar' }).click();
  }
  await newSmart.click();
  await expect(page.getByRole('dialog', { name: 'New smart view' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Focus return is not asserted here: showPanel() closes the sidebar drawer, so the opener is remounted. That is
  // today's behaviour with a static import too (checked in this task), not part of the lazy change.
}

test('[P1-B] lazy sheets open offline with the same focus behaviour, export runs, the editor shows no raw key', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  await openLibrary(page);
  await waitForSwActive(page);
  await page.reload(); // the first load is not controlled (clientsClaim: false)
  await waitForAppReady(page);
  await seed(page, 'Lazy One');
  await expect(page.getByRole('link', { name: /^Lazy One/ })).toBeVisible();

  // Give the idle warm-up time to fetch the sheet chunks, then go offline (Chromium only: Playwright WebKit aborts
  // offline navigations, see pwa-shell.spec.ts). Sheets already warmed or precached must open either way.
  await page.waitForTimeout(1500);
  const offline = browserName === 'chromium';
  if (offline) await context.setOffline(true);
  try {
    await checkSheets(page);
  } finally {
    if (offline) await context.setOffline(false);
  }

  // Export: the "Can't save" banner's Export notebook button imports the export module on first use.
  test.skip(
    !(await page.evaluate(() => Boolean((globalThis as unknown as BrowserGlobal).__nen?.services))),
    'storage hooks unavailable',
  );
  await page.evaluate(async () => {
    const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
    if (!hooks) throw new Error('Missing window.__nen.services');
    hooks.failNextTx('UnknownError', 10_000);
    await hooks.seedNotebook({ pages: 1, strokesPerPage: 3, title: 'Lazy Export', retain: true });
  });
  const banner = page.getByRole('alert');
  await expect(banner).toBeVisible({ timeout: 10_000 });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    banner.getByRole('button', { name: 'Export notebook' }).click(),
  ]);
  expect(['Lazy Export.nen', 'Lazy_Export.nen']).toContain(download.suggestedFilename());
  const path = await download.path();
  expect(path).toBeTruthy();
  if (path) {
    expect(unzipSync(new Uint8Array(fs.readFileSync(path)))['manifest.json']).toBeDefined();
  }
  await page.evaluate(() => {
    (globalThis as unknown as BrowserGlobal).__nen?.services?.clearFaults();
  });
  await page.reload();
  await waitForAppReady(page);

  // Open a notebook: a moved label (Pen) and a moved icon (an svg in the toolbar) render, and no raw key shows.
  await page.getByRole('link', { name: /^Lazy One/ }).click();
  const pen = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await expect(pen).toBeVisible({ timeout: 15_000 });
  await expect(pen.locator('svg')).toHaveCount(1);
  const raw = await page.evaluate(() => {
    const doc = (
      globalThis as unknown as {
        document: {
          querySelectorAll(s: string): ArrayLike<{
            getAttribute(n: string): string | null;
            textContent: string | null;
          }>;
        };
      }
    ).document;
    const rawKey = /^(editor|toolOptions|selection|text|export|pages|audio|color)\.[A-Za-z]+/;
    const hits: string[] = [];
    for (const el of Array.from(doc.querySelectorAll('button, [aria-label], h1, h2, label'))) {
      const text = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
      if (rawKey.test(text)) hits.push(text);
    }
    return hits;
  });
  expect(raw).toEqual([]);
  testInfo.annotations.push({ type: 'lazy-chunks', description: 'sheets, export, editor keys ok' });
});
