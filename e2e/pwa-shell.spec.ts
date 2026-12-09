import fs from 'node:fs';
import path from 'node:path';
import { expectNoAxeViolations } from './support/axe.ts';
import { waitForAnimations } from './support/settle.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

interface PwaInstrumentation {
  skipWaitingSent: number;
  reloads: number;
  log: string[];
}

interface PwaTestWindow {
  __nen?: {
    ready: Promise<void>;
    services?: {
      services: { scheduler: { beginContact(): () => void }; docStore: { status(): string } };
      seedNotebook(input: {
        pages: number;
        strokesPerPage: number;
        title?: string;
      }): Promise<unknown>;
      snapshot(): Promise<{ notebooks: readonly { title: string }[] }>;
      failNextTx(name: string, count?: number): void;
      clearFaults(): void;
    };
    bridge?: { emitOnline(online: boolean): void };
    pwa?: {
      needRefresh(): void;
      siblingControllerChange(): void;
      preloadError(): boolean;
      instrument(onSkipWaiting?: () => void): PwaInstrumentation;
      mountCoachMark(): () => void;
      snapshot(): { needRefresh: boolean; dismissed: boolean };
    };
  };
  __pwaInst?: PwaInstrumentation | undefined;
  __statusAtSkip?: string | undefined;
  __pwaContact?: (() => void) | undefined;
  __preloadErrors?: { online: boolean; prevented: boolean }[] | undefined;
  navigator: { onLine: boolean };
}

/** The splash tests abort the JS bundle on purpose, so the browser logs the blocked loads. */
const BLOCKED_BUNDLE_ERROR =
  /Failed to load resource|Load failed|ERR_FAILED|Importing a module script failed/;

/**
 * Offline, the browser logs each fetch that fails, such as a lazy chunk the app asks for at idle. When that chunk is
 * the keymap's, the keymap logs the failure too and loads again on the next key (T9a).
 */
const OFFLINE_LOAD_ERROR =
  /Failed to load resource|net::ERR_INTERNET_DISCONNECTED|\[keymap\] load failed TypeError: (Importing a module script failed|Failed to fetch dynamically imported module)/;

/** The library sheet chunks (P1 slice B), which the Library fetches at idle after its first render. */
const SHEET_CHUNK = /\/assets\/(NewNotebookSheet|OperationSheet|SmartViewSheet)-[\w-]+\.js$/;

const ANOTHER_TAB = 'NotEnoughNotes was updated in another tab';

function isOnline(page: Page): Promise<boolean> {
  return page.evaluate(() => (globalThis as unknown as PwaTestWindow).navigator.onLine);
}

async function openApp(page: Page): Promise<void> {
  await page.goto('./');
  await waitForAppReady(page);
  await page.waitForFunction(() => Boolean((globalThis as unknown as PwaTestWindow).__nen?.pwa));
}

async function waitForSwActive(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const nav = (
      globalThis as unknown as {
        navigator: { serviceWorker: { ready: Promise<{ active: { state: string } | null }> } };
      }
    ).navigator;
    const reg = await nav.serviceWorker.ready;
    const deadline = Date.now() + 30_000;
    while (reg.active?.state !== 'activated' && Date.now() < deadline) {
      await new Promise<void>((r) => {
        setTimeout(r, 100);
      });
    }
  });
}

test.describe('pre-JS splash', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`[APP-1] pre-JS splash matches theme-color with a lavender 88x88 mark (${scheme})`, async ({
      page,
      errorGuard,
    }, testInfo) => {
      errorGuard.allowConsoleError(BLOCKED_BUNDLE_ERROR);
      errorGuard.allowPageError(BLOCKED_BUNDLE_ERROR);
      await setColorScheme(page, scheme);
      await settleTransitions(page);
      // Block the bundle so only index.html's inline splash can render.
      await page.route(/\/assets\/.*\.js$/, (route) => route.abort());
      await page.goto('./', { waitUntil: 'domcontentloaded' });
      const main = page.locator('main.nen-boot-splash');
      await expect(main).toBeVisible();
      await expect(main).toHaveAttribute('aria-label', 'NotEnoughNotes');
      await expect(main).not.toHaveAttribute('role', /.+/);
      await expect(page.getByRole('heading', { level: 1, name: 'NotEnoughNotes' })).toBeVisible();
      await expect(page.getByText('Made by Kav1n')).toBeVisible();
      await expect(main.locator('div[role="status"]')).toHaveAttribute('aria-live', 'polite');

      const expectedBg = scheme === 'light' ? 'rgb(249, 250, 251)' : 'rgb(16, 16, 17)';
      const metrics = await page.evaluate(() => {
        const g = globalThis as unknown as {
          getComputedStyle(el: unknown): { backgroundColor: string; borderRadius: string };
          document: { querySelector(s: string): unknown; body: unknown; documentElement: unknown };
        };
        const mark = g.document.querySelector('.nen-boot-mark') as {
          getBoundingClientRect(): { width: number; height: number };
        };
        const box = mark.getBoundingClientRect();
        return {
          bodyBg: g.getComputedStyle(g.document.body).backgroundColor,
          splashBg: g.getComputedStyle(g.document.querySelector('.nen-boot-splash'))
            .backgroundColor,
          radius: g.getComputedStyle(mark).borderRadius,
          width: box.width,
          height: box.height,
        };
      });
      expect(metrics.bodyBg).toBe(expectedBg);
      expect(metrics.splashBg).toBe(expectedBg);
      expect(metrics.radius).toBe('22px');
      expect([metrics.width, metrics.height]).toEqual([88, 88]);
      const themeColor = await page
        .locator(`meta[name="theme-color"][media="(prefers-color-scheme: ${scheme})"]`)
        .getAttribute('content');
      expect(themeColor?.toUpperCase()).toBe(scheme === 'light' ? '#F9FAFB' : '#101011');
      await shot(page, testInfo, `prejs-splash-${scheme}`);
    });
  }

  test('[APP-1] pre-JS splash honours reduced motion and has no inline script', async ({
    page,
    errorGuard,
  }) => {
    errorGuard.allowConsoleError(BLOCKED_BUNDLE_ERROR);
    errorGuard.allowPageError(BLOCKED_BUNDLE_ERROR);
    await setReducedMotion(page, 'reduce');
    await page.route(/\/assets\/.*\.js$/, (route) => route.abort());
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    const transition = await page.evaluate(() => {
      const g = globalThis as unknown as {
        getComputedStyle(el: unknown): { transitionDuration: string };
        document: { querySelector(s: string): unknown };
      };
      return g.getComputedStyle(g.document.querySelector('.nen-boot-splash')).transitionDuration;
    });
    expect(transition).toBe('0s');
    expect(await page.locator('script:not([src])').count()).toBe(0);
  });

  test('[APP-1] hands over to the React splash and Library with zero layout shift', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const g = globalThis as unknown as {
        __cls: number;
        PerformanceObserver: new (
          cb: (l: { getEntries(): { value: number; hadRecentInput: boolean }[] }) => void,
        ) => {
          observe(o: unknown): void;
        };
      };
      g.__cls = 0;
      try {
        new g.PerformanceObserver((list) => {
          for (const e of list.getEntries()) if (!e.hadRecentInput) g.__cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {
        // layout-shift is unsupported (WebKit): nothing to measure
      }
    });
    await openApp(page);
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
    const cls = await page.evaluate(() => (globalThis as unknown as { __cls: number }).__cls);
    // Measured 0.0002: the React Splash wordmark re-measures once when its web font swaps in (U1's Splash,
    // not the handover). Anything larger than that would be a real jump from the pre-JS markup.
    expect(cls).toBeLessThan(0.001);
  });
});

test('[APP-1] manifest, metas and service worker precache', async ({ page, request }) => {
  await openApp(page);
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifestHref).toBeTruthy();
  const manifest = (await (
    await request.get(new URL(manifestHref ?? '', page.url()).href)
  ).json()) as {
    display: string;
    description: string;
    icons: { sizes: string; purpose?: string }[];
  };
  expect(manifest.display).toBe('standalone');
  expect(manifest.description).toContain('Works without a connection');
  expect(manifest.description).toContain('Made by Kav1n');
  expect(manifest.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512')).toBe(true);

  expect(await page.locator('meta[name="referrer"]').getAttribute('content')).toBe('no-referrer');
  const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
  expect(viewport).toContain('viewport-fit=cover');
  expect(viewport).not.toMatch(/user-scalable|maximum-scale/);

  await waitForSwActive(page);
  const precache = await page.evaluate(async () => {
    const g = globalThis as unknown as {
      caches: {
        keys(): Promise<string[]>;
        open(n: string): Promise<{ keys(): Promise<{ url: string }[]> }>;
        match(u: string): Promise<unknown>;
      };
      fetch(u: string): Promise<{ text(): Promise<string> }>;
    };
    const swText = await (await g.fetch('./sw.js')).text();
    const urls = [...swText.matchAll(/\{\s*url\s*:\s*"([^"]+)"\s*,/g)].map((m) => m[1] ?? '');
    const name = (await g.caches.keys()).find((n) => n.includes('workbox-precache')) ?? '';
    const cached = (await (await g.caches.open(name)).keys()).map((r) => r.url);
    return {
      expected: urls.length,
      cachedAll: urls.every((u) => cached.some((c) => c.includes(u.split('?')[0] ?? u))),
    };
  });
  expect(precache.expected).toBeGreaterThan(10);
  expect(precache.cachedAll).toBe(true);
});

test('[APP-1] Google API requests never touch Cache Storage', async ({
  page,
  context,
  errorGuard,
}) => {
  errorGuard.allowConsoleError(/googleapis|Access-Control|access control|Failed to load resource/);
  errorGuard.allowPageError(/googleapis|access control|Load failed/);
  // The CSP `connect-src` allow-list (Drive origins only) refuses these two before any worker or cache sees them.
  errorGuard.allowCspViolation(/accounts\.google\.com|googleusercontent\.com/);
  await context.route(
    /https:\/\/(www\.googleapis\.com|oauth2\.googleapis\.com|accounts\.google\.com|lh3\.googleusercontent\.com)\/.*/,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: '{}',
      }),
  );
  await openApp(page);
  await waitForSwActive(page);
  await page.reload();
  await waitForAppReady(page);
  const result = await page.evaluate(async () => {
    const g = globalThis as unknown as {
      fetch(u: string): Promise<{ status: number }>;
      caches: {
        keys(): Promise<string[]>;
        open(n: string): Promise<{ keys(): Promise<{ url: string }[]> }>;
      };
    };
    const statuses: number[] = [];
    for (const u of [
      'https://www.googleapis.com/drive/v3/about',
      'https://oauth2.googleapis.com/token',
      'https://accounts.google.com/o/oauth2/v2/auth',
      'https://lh3.googleusercontent.com/a/avatar',
    ]) {
      statuses.push(
        await g.fetch(u).then(
          (r) => r.status,
          () => -1,
        ),
      );
    }
    const urls: string[] = [];
    for (const n of await g.caches.keys()) {
      for (const r of await (await g.caches.open(n)).keys()) urls.push(r.url);
    }
    return {
      statuses,
      google: urls.filter((u) =>
        /googleapis\.com|accounts\.google\.com|googleusercontent\.com/.test(u),
      ),
    };
  });
  expect(result.statuses).toHaveLength(4);
  expect(result.google).toEqual([]);
});

test('[APP-1] offline cold start reaches ready and keeps locally authored notes', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  await openApp(page);
  await waitForSwActive(page);
  if (browserName !== 'chromium') {
    // Playwright WebKit aborts offline navigations before the SW: assert control + precache + offline transition.
    await page.reload();
    await waitForAppReady(page);
    const controlled = await page.evaluate(
      () =>
        (globalThis as unknown as { navigator: { serviceWorker: { controller: unknown } } })
          .navigator.serviceWorker.controller !== null,
    );
    expect(controlled).toBe(true);
    const hasIndex = await page.evaluate(async () => {
      const g = globalThis as unknown as {
        caches: { match(u: string, o: { ignoreSearch: boolean }): Promise<unknown> };
      };
      return (await g.caches.match('./index.html', { ignoreSearch: true })) !== undefined;
    });
    expect(hasIndex).toBe(true);
    await page.evaluate(() => {
      (globalThis as unknown as PwaTestWindow).__nen?.bridge?.emitOnline(false);
    });
    return;
  }

  await page.reload(); // the first load is not controlled (clientsClaim: false)
  await waitForAppReady(page);
  await context.setOffline(true);
  try {
    const started = Date.now();
    await page.reload();
    await waitForAppReady(page);
    const elapsed = Date.now() - started;
    testInfo.annotations.push({ type: 'offline-cold-start-ms', description: String(elapsed) });

    const hasServices = await page.evaluate(async () => {
      const hooks = (globalThis as unknown as PwaTestWindow).__nen?.services;
      if (!hooks) return false;
      await hooks.seedNotebook({ pages: 1, strokesPerPage: 2, title: 'Written offline' });
      return true;
    });
    test.skip(!hasServices, 'storage hooks unavailable');
    await page.reload();
    await waitForAppReady(page);
    const titles = await page.evaluate(async () => {
      const snap = await (globalThis as unknown as PwaTestWindow).__nen?.services?.snapshot();
      return snap?.notebooks.map((n) => n.title) ?? [];
    });
    expect(titles).toContain('Written offline');
  } finally {
    await context.setOffline(false);
  }
});

async function expectFits(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const g = globalThis as unknown as {
      innerWidth: number;
      document: { documentElement: { scrollWidth: number } };
    };
    return g.document.documentElement.scrollWidth - g.innerWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe('update flow', () => {
  test('[APP-1] Update ready waits for pen contact and the 150 ms quiet window', async ({
    page,
  }, testInfo) => {
    await openApp(page);
    await page.evaluate(() => {
      const g = globalThis as unknown as PwaTestWindow;
      g.__pwaContact = g.__nen?.services?.services.scheduler.beginContact();
      g.__nen?.pwa?.needRefresh();
    });
    await page.waitForTimeout(300);
    await expect(page.getByTestId('nen-status-host').getByText('Update ready')).toHaveCount(0);
    await page.evaluate(() => {
      (globalThis as unknown as PwaTestWindow).__pwaContact?.();
    });
    await expect(page.getByTestId('nen-status-host').getByText('Update ready')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Later' })).toBeVisible();

    await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(page);
    await expectGeometryPass(page);
    await shot(page, testInfo, 'update-ready-light');
    await setColorScheme(page, 'dark');
    await settleTransitions(page);
    await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'update-ready-dark');
  });

  test('[APP-1] Later hides Update ready and it stays hidden', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      (globalThis as unknown as PwaTestWindow).__nen?.pwa?.needRefresh();
    });
    await page.getByRole('button', { name: 'Later' }).click();
    await expect(page.getByTestId('nen-status-host').getByText('Update ready')).toHaveCount(0);
    const dismissed = await page.evaluate(
      () => (globalThis as unknown as PwaTestWindow).__nen?.pwa?.snapshot().dismissed,
    );
    expect(dismissed).toBe(true);
  });

  test('[APP-1][D1] Reload flushes saved work before SKIP_WAITING and reloads once', async ({
    page,
  }) => {
    await openApp(page);
    await page.evaluate(async () => {
      const g = globalThis as unknown as PwaTestWindow;
      g.__pwaInst = g.__nen?.pwa?.instrument(() => {
        g.__statusAtSkip = g.__nen?.services?.services.docStore.status();
      });
      await g.__nen?.services?.seedNotebook({
        pages: 1,
        strokesPerPage: 3,
        title: 'Before update',
      });
      g.__nen?.pwa?.needRefresh();
    });
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect
      .poll(() =>
        page.evaluate(() => (globalThis as unknown as PwaTestWindow).__pwaInst?.log ?? []),
      )
      .toEqual(['skipWaiting']);
    expect(await page.evaluate(() => (globalThis as unknown as PwaTestWindow).__statusAtSkip)).toBe(
      'saved',
    );
    // `controlling` is replaced by the 2 s fallback timer: exactly one reload.
    await expect
      .poll(
        () => page.evaluate(() => (globalThis as unknown as PwaTestWindow).__pwaInst?.log ?? []),
        {
          timeout: 6_000,
        },
      )
      .toEqual(['skipWaiting', 'reload']);
  });

  test('[APP-1][D7] a failing flush aborts Reload and keeps Can’t save + Update ready reachable', async ({
    page,
  }, testInfo) => {
    await openApp(page);
    const hasIdb = await page.evaluate(() =>
      Boolean((globalThis as unknown as PwaTestWindow).__nen?.services),
    );
    test.skip(!hasIdb, `storage hooks unavailable in ${testInfo.project.name}`);
    await page.evaluate(() => {
      const g = globalThis as unknown as PwaTestWindow;
      g.__pwaInst = g.__nen?.pwa?.instrument();
      g.__nen?.pwa?.needRefresh();
    });
    await expect(page.getByTestId('nen-status-host').getByText('Update ready')).toBeVisible();
    await page.evaluate(() => {
      const hooks = (globalThis as unknown as PwaTestWindow).__nen?.services;
      hooks?.failNextTx('UnknownError', 10_000);
      void hooks?.seedNotebook({ pages: 1, strokesPerPage: 3, title: 'Unsaved' });
    });
    await page.evaluate(() => undefined);
    await page
      .getByRole('button', { name: 'Reload' })
      // Expected to fail or be ignored: the failing flush replaces the "Update ready" toast with the Can't-save
      // alert while this click is in flight (the Reload button detaches). The bounded timeout stops a WebKit
      // click that never completes under load (one run hung 116 s) from consuming the whole test; the asserts
      // below (alert, skipWaiting 0, reloads 0) are what check the behaviour.
      .click({ timeout: 5_000 })
      .catch(() => undefined);
    await expect(page.getByRole('alert')).toContainText("Changes aren't saving to this iPad", {
      timeout: 10_000,
    });
    await expect(page.getByRole('button', { name: 'Export notebook' })).toBeVisible();
    const inst = await page.evaluate(() => (globalThis as unknown as PwaTestWindow).__pwaInst);
    expect(inst?.skipWaitingSent).toBe(0);
    expect(inst?.reloads).toBe(0);
    await page.evaluate(() => {
      (globalThis as unknown as PwaTestWindow).__nen?.services?.clearFaults();
    });
    // The alert re-renders while the cleared fault is retried, so a Retry click can land on a node that is
    // being replaced (WebKit under load). Repeat click + effect until the recovery is visible.
    await expect(async () => {
      // Once Retry has landed the alert is replaced (maybe slowly): do not click again, just assert the effect.
      if ((await page.getByRole('alert').count()) > 0) {
        await page.getByRole('button', { name: 'Retry' }).click({ timeout: 3_000 });
      }
      await expect(page.getByTestId('nen-status-host').getByText('Update ready')).toBeVisible({
        timeout: 10_000, // recovery render is correct but slow under load
      });
    }).toPass({ timeout: 15_000 });
  });

  test('[APP-1] a sibling tab shows the updated-in-another-tab banner without reloading', async ({
    page,
    context,
  }, testInfo) => {
    await openApp(page);
    const sibling = await context.newPage();
    await openApp(sibling);
    await sibling.evaluate(() => {
      const g = globalThis as unknown as PwaTestWindow;
      g.__pwaInst = g.__nen?.pwa?.instrument();
      g.__nen?.pwa?.siblingControllerChange();
    });
    await expect(
      sibling.getByTestId('nen-status-host').getByText('NotEnoughNotes was updated in another tab'),
    ).toBeVisible();
    await sibling.waitForTimeout(500);
    const inst = await sibling.evaluate(() => (globalThis as unknown as PwaTestWindow).__pwaInst);
    expect(inst?.reloads).toBe(0);
    await waitForAnimations(sibling); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(sibling);
    await shot(sibling, testInfo, 'another-tab-light');
    await sibling.getByRole('button', { name: 'Reload' }).click();
    await expect
      .poll(() =>
        sibling.evaluate(() => (globalThis as unknown as PwaTestWindow).__pwaInst?.reloads),
      )
      .toBe(1);
    await sibling.close();
  });

  test('[APP-1] vite:preloadError prevents the default, shows the banner and never loops', async ({
    page,
  }) => {
    await openApp(page);
    const prevented = await page.evaluate(() => {
      const g = globalThis as unknown as PwaTestWindow;
      g.__pwaInst = g.__nen?.pwa?.instrument();
      const a = g.__nen?.pwa?.preloadError();
      const b = g.__nen?.pwa?.preloadError();
      return [a, b];
    });
    expect(prevented).toEqual([true, true]);
    await expect(
      page.getByTestId('nen-status-host').getByText('NotEnoughNotes was updated in another tab'),
    ).toBeVisible();
    await page.waitForTimeout(500);
    const reloads = await page.evaluate(
      () => (globalThis as unknown as PwaTestWindow).__pwaInst?.reloads,
    );
    expect(reloads).toBe(0);
  });

  test('[APP-1] offline, vite:preloadError is not prevented and shows no banner; online again, it does', async ({
    page,
    context,
    errorGuard,
  }) => {
    // T9a: offline, a failed chunk is the missing connection, not an update. Going offline can also fail a chunk the
    // app fetches at idle (the keymap, the library sheets, B7's modules), and those failures are logged.
    errorGuard.allowConsoleError(OFFLINE_LOAD_ERROR);
    await openApp(page);
    await page.evaluate(() => {
      const g = globalThis as unknown as PwaTestWindow;
      g.__pwaInst = g.__nen?.pwa?.instrument();
    });
    await context.setOffline(true);
    try {
      await expect.poll(() => isOnline(page)).toBe(false);
      const prevented = await page.evaluate(() => {
        const g = globalThis as unknown as PwaTestWindow;
        return [g.__nen?.pwa?.preloadError(), g.__nen?.pwa?.preloadError()];
      });
      expect(prevented).toEqual([false, false]);
      await page.waitForTimeout(1_000);
      await expect(page.getByTestId('nen-status-host').getByText(ANOTHER_TAB)).toHaveCount(0);
    } finally {
      await context.setOffline(false);
    }
    // Online, B14 §2 is unchanged: the event is prevented and the banner shows.
    await expect.poll(() => isOnline(page)).toBe(true);
    expect(
      await page.evaluate(() =>
        (globalThis as unknown as PwaTestWindow).__nen?.pwa?.preloadError(),
      ),
    ).toBe(true);
    await expect(page.getByTestId('nen-status-host').getByText(ANOTHER_TAB)).toBeVisible();
    const reloads = await page.evaluate(
      () => (globalThis as unknown as PwaTestWindow).__pwaInst?.reloads,
    );
    expect(reloads).toBe(0);
  });

  test(
    '[APP-1] @layout Update ready and Another tab banners fit every width',
    { tag: '@layout' },
    async ({ page }, testInfo) => {
      await openApp(page);
      await page.evaluate(() => {
        (globalThis as unknown as PwaTestWindow).__nen?.pwa?.needRefresh();
      });
      await expect(page.getByTestId('nen-status-host').getByText('Update ready')).toBeVisible();
      await expectFits(page);
      await expectGeometryPass(page);
      await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
      await expectNoAxeViolations(page);
      await shot(page, testInfo, 'update-ready-layout');

      // Dismiss `Update ready`, then the queued `Another tab` banner must fit too.
      await page.getByRole('button', { name: 'Later' }).click();
      await page.evaluate(() => {
        (globalThis as unknown as PwaTestWindow).__nen?.pwa?.siblingControllerChange();
      });
      await expect(
        page.getByTestId('nen-status-host').getByText('NotEnoughNotes was updated in another tab'),
      ).toBeVisible();
      await expectFits(page);
      await expectGeometryPass(page);
      await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
      await expectNoAxeViolations(page);
      await shot(page, testInfo, 'another-tab-layout');
    },
  );

  for (const scheme of ['light', 'dark'] as const) {
    test(
      `[APP-1] @layout InstallCoachMark fits every width and passes axe (${scheme})`,
      { tag: '@layout' },
      async ({ page }, testInfo) => {
        await openApp(page);
        await setColorScheme(page, scheme);
        await settleTransitions(page);
        await page.evaluate(() => {
          (globalThis as unknown as PwaTestWindow).__nen?.pwa?.mountCoachMark();
        });
        const card = page.getByTestId('nen-install-coach');
        await expect(card).toBeVisible();
        await settleTransitions(page);
        await expectFits(page);
        // 10-onboarding.md §4: top-right on regular/expanded, a bottom card on compact.
        const box = await card.boundingBox();
        const viewport = page.viewportSize();
        expect(box).not.toBeNull();
        expect(viewport).not.toBeNull();
        if (box !== null && viewport !== null) {
          const compact = await page.evaluate(
            () =>
              (
                globalThis as unknown as {
                  document: { documentElement: { dataset: Record<string, string | undefined> } };
                }
              ).document.documentElement.dataset.width === 'compact',
          );
          if (compact) expect(box.y + box.height).toBeGreaterThan(viewport.height / 2);
          else expect(box.y).toBeLessThan(viewport.height / 3);
        }
        await expectGeometryPass(page);
        await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
        await expectNoAxeViolations(page);
        await shot(page, testInfo, `install-coach-${scheme}`);
      },
    );
  }
});

test.describe('library sheets after an offline warm-up', () => {
  // No service worker, as on a first visit before the precache: the sheet chunks come from the network.
  test.use({ serviceWorkers: 'block' });

  test('[APP-1] a sheet warm-up that failed offline shows no banner, and the sheet opens once back online', async ({
    page,
    context,
    errorGuard,
  }) => {
    // T9a: the warm-up's chunk loads fail offline, and so does a cold open while still offline.
    errorGuard.allowConsoleError(OFFLINE_LOAD_ERROR);
    await page.addInitScript(() => {
      const g = globalThis as unknown as PwaTestWindow & {
        addEventListener(
          type: string,
          listener: (event: { defaultPrevented: boolean }) => void,
        ): void;
      };
      g.__preloadErrors = [];
      g.addEventListener('vite:preloadError', (event) => {
        const online = g.navigator.onLine;
        // Read `defaultPrevented` once every listener has run, including the app's.
        queueMicrotask(() => {
          g.__preloadErrors?.push({ online, prevented: event.defaultPrevented });
        });
      });
    });
    // Hold the warm-up's requests until the context is offline, then fail them: the warm-up fails offline whatever
    // the engine's idle timing (Chromium's requestIdleCallback can run before a test could go offline).
    const seen = new Set<string>();
    const held: (() => Promise<void>)[] = [];
    let offline = false;
    await page.route(SHEET_CHUNK, async (route) => {
      seen.add(SHEET_CHUNK.exec(route.request().url())?.[1] ?? '');
      const fail = () => route.abort('internetdisconnected');
      if (offline) await fail();
      else held.push(fail);
    });
    await openApp(page);
    await expect.poll(() => seen.size, { timeout: 15_000 }).toBe(3);
    let sheetFetched = false;
    page.on('response', (response) => {
      if (response.ok() && response.url().includes('/NewNotebookSheet-')) sheetFetched = true;
    });
    const preloadErrors = () =>
      page.evaluate(() => (globalThis as unknown as PwaTestWindow).__preloadErrors ?? []);
    await context.setOffline(true);
    try {
      offline = true;
      await expect.poll(() => isOnline(page)).toBe(false);
      for (const fail of held.splice(0)) await fail();
      await page.unroute(SHEET_CHUNK);
      // At least one event per sheet (New notebook, Rename and New folder, Move, Tags, the smart view sheet); another
      // lazy load that fails in the offline window adds its own.
      await expect.poll(async () => (await preloadErrors()).length).toBeGreaterThanOrEqual(5);
      const afterWarmUp = (await preloadErrors()).length;

      // A cold open while still offline gives up with the existing toast instead of an empty panel.
      await page.getByRole('button', { name: 'New', exact: true }).click();
      await page.getByRole('menuitem', { name: 'New notebook' }).click();
      await expect(
        page
          .getByTestId('nen-toast-pill')
          .filter({ hasText: 'Couldn’t complete the library action. Try again.' }),
      ).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const offlineErrors = await preloadErrors();
      expect(offlineErrors.length).toBeGreaterThan(afterWarmUp);
      expect(offlineErrors.filter((error) => error.online || error.prevented)).toEqual([]);
      expect(sheetFetched).toBe(false);
    } finally {
      await context.setOffline(false);
    }

    // Back online, the Library warms the sheets again; the sheet the failed tap asked for does not open by itself.
    await expect
      .poll(() => sheetFetched, { message: 'the Library fetches the sheet again', timeout: 15_000 })
      .toBe(true);
    await page.waitForTimeout(500);
    // The loads that succeed online raise no event, so the banner has nothing to report.
    expect((await preloadErrors()).filter((error) => error.online)).toEqual([]);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New notebook' }).click();
    await expect(page.getByRole('dialog').filter({ hasText: 'New notebook' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('nen-status-host').getByText(ANOTHER_TAB)).toHaveCount(0);
  });
});

test('[APP-1] real service worker: SKIP_WAITING promotes a waiting worker (Chromium)', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Waiting-worker simulation is only reliable on Chromium.');
  await openApp(page);
  await waitForSwActive(page);
  await page.reload();
  await waitForAppReady(page);
  // Playwright cannot intercept the worker script's own update fetch, so briefly append a comment to the served
  // `sw.js` on disk (byte-changed worker => the browser installs a second worker that waits), then restore it.
  const swPath = path.resolve('dist-e2e', 'sw.js');
  const original = fs.readFileSync(swPath, 'utf-8');
  fs.writeFileSync(swPath, `${original}\n// b14-e2e ${String(Date.now())}\n`);
  let found: boolean;
  try {
    found = await page.evaluate(async () => {
      const nav = (
        globalThis as unknown as {
          navigator: {
            serviceWorker: {
              getRegistration(): Promise<{ update(): Promise<void>; waiting: unknown } | undefined>;
            };
          };
        }
      ).navigator;
      const reg = await nav.serviceWorker.getRegistration();
      await reg?.update();
      const deadline = Date.now() + 20_000;
      while (reg?.waiting == null && Date.now() < deadline) {
        await new Promise<void>((r) => {
          setTimeout(r, 100);
        });
      }
      return reg?.waiting != null;
    });
  } finally {
    fs.writeFileSync(swPath, original);
  }
  expect(found).toBe(true);
  await expect(page.getByTestId('nen-status-host').getByText('Update ready')).toBeVisible({
    timeout: 10_000,
  });
  const navigated = page.waitForEvent('framenavigated', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Reload' }).click();
  await navigated;
  await waitForAppReady(page);
  const controllerState = await page.evaluate(
    () =>
      (
        globalThis as unknown as {
          navigator: { serviceWorker: { controller: { state: string } | null } };
        }
      ).navigator.serviceWorker.controller?.state,
  );
  expect(controllerState).toBe('activated');
});
