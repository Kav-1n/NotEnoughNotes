import { CSP_POLICY } from '../scripts/csp.ts';
import { expectNoAxeViolations } from './support/axe.ts';
import { waitForAnimations } from './support/settle.ts';
import { setColorScheme, setReducedMotion } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady } from './support/test.ts';

test('[APP-1] renders NotEnoughNotes branding, landmarks, and E2E ready hooks', async ({
  page,
}) => {
  await page.goto('./');
  await waitForAppReady(page);

  await expect(page).toHaveTitle('NotEnoughNotes');
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('main')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
  await expect(page.getByText('NotEnoughNotes')).toBeVisible();
  await expect(page.getByText('Made by Kav1n')).toBeVisible();

  const buildMeta = await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: { build: { version: string; mode: string } };
    };
    return g.__nen?.build ?? null;
  });
  expect(buildMeta).toEqual({ version: '0.1.0', mode: 'e2e' });
});

test('[APP-1] passes WCAG 2.2 AA axe checks in light, dark, and reduced-motion modes', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.goto('./');
  await waitForAppReady(page);
  await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
  await expectNoAxeViolations(page);

  const lightBg = await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { body: unknown };
      getComputedStyle: (el: unknown) => { backgroundColor: string };
    };
    return g.getComputedStyle(g.document.body).backgroundColor;
  });
  expect(lightBg).toBe('rgb(249, 250, 251)'); // #F9FAFB

  // System dark preference without data-theme
  await setColorScheme(page, 'dark');
  const darkBg = await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { body: unknown };
      getComputedStyle: (el: unknown) => { backgroundColor: string };
    };
    return g.getComputedStyle(g.document.body).backgroundColor;
  });
  expect(darkBg).toBe('rgb(16, 16, 17)'); // #101011
  await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
  await expectNoAxeViolations(page);

  // Explicit data-theme="light" overrides system dark
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { setAttribute: (k: string, v: string) => void } };
    };
    g.document.documentElement.setAttribute('data-theme', 'light');
  });
  const forcedLightBg = await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { body: unknown };
      getComputedStyle: (el: unknown) => { backgroundColor: string };
    };
    return g.getComputedStyle(g.document.body).backgroundColor;
  });
  expect(forcedLightBg).toBe('rgb(249, 250, 251)');

  // Reduced motion + explicit dark theme
  await setReducedMotion(page, 'reduce');
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { setAttribute: (k: string, v: string) => void } };
    };
    g.document.documentElement.setAttribute('data-theme', 'dark');
  });
  await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
  await expectNoAxeViolations(page);
});

test('[APP-1] enforces exact CSP meta policy and blocks inline script injection', async ({
  page,
  errorGuard,
}) => {
  await page.goto('./');

  const metaContent = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute('content');
  expect(metaContent).toBe(CSP_POLICY);

  const referrerContent = await page.locator('meta[name="referrer"]').getAttribute('content');
  expect(referrerContent).toBe('no-referrer');

  errorGuard.allowCspViolation('script-src');

  const executed = await page.evaluate(async () => {
    const g = globalThis as unknown as {
      __nenInlineExecuted?: boolean;
      document: {
        body: { appendChild: (el: unknown) => void };
        createElement: (tag: string) => { textContent: string };
      };
    };
    const script = g.document.createElement('script');
    script.textContent = 'globalThis.__nenInlineExecuted = true;';
    g.document.body.appendChild(script);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 100);
    });
    return Boolean(g.__nenInlineExecuted);
  });

  expect(executed).toBe(false);
  expect(errorGuard.cspViolations().length).toBeGreaterThanOrEqual(1);
  expect(errorGuard.cspViolations()[0]?.effectiveDirective).toContain('script-src');
});

test('[APP-1] registers service worker and precaches index.html', async ({ page }) => {
  await page.goto('./');
  await waitForAppReady(page);

  const precacheStatus = await page.evaluate(async () => {
    const g = globalThis as unknown as {
      navigator: {
        serviceWorker: {
          ready: Promise<{ active: { state: string } | null }>;
        };
      };
      caches: {
        keys: () => Promise<string[]>;
        open: (name: string) => Promise<{ keys: () => Promise<{ url: string }[]> }>;
      };
    };
    const reg = await g.navigator.serviceWorker.ready;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const cacheNames = await g.caches.keys();
      const precacheName = cacheNames.find((n) => n.includes('workbox-precache'));
      if (precacheName) {
        const cache = await g.caches.open(precacheName);
        const requests = await cache.keys();
        const hasIndex = requests.some((r) => r.url.includes('/index.html'));
        if (hasIndex && reg.active?.state === 'activated') {
          return {
            activeState: reg.active.state,
            hasIndex,
            cachedCount: requests.length,
          };
        }
      }
      await new Promise<void>((r) => {
        setTimeout(r, 150);
      });
    }
    return { activeState: reg.active?.state ?? 'none', hasIndex: false, cachedCount: 0 };
  });

  expect(precacheStatus.activeState).toBe('activated');
  expect(precacheStatus.hasIndex).toBe(true);
  expect(precacheStatus.cachedCount).toBeGreaterThan(10);
});

test('[APP-1] offline reload renders shell from service worker precache', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit',
    'Playwright WebKit on Windows aborts navigations at network layer when context.setOffline(true) is active.',
  );

  await page.goto('./');
  await waitForAppReady(page);
  await page.evaluate(async () => {
    const g = globalThis as unknown as {
      navigator: {
        serviceWorker: {
          ready: Promise<{ active: { state: string } | null }>;
        };
      };
    };
    const reg = await g.navigator.serviceWorker.ready;
    const deadline = Date.now() + 30_000;
    while (reg.active?.state !== 'activated' && Date.now() < deadline) {
      await new Promise<void>((r) => {
        setTimeout(r, 100);
      });
    }
  });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();

  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
    await expect(page.getByText('Made by Kav1n')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test(
  '[APP-1] @layout shell fits viewport without horizontal overflow and passes axe',
  { tag: '@layout' },
  async ({ page }, testInfo) => {
    await setColorScheme(page, 'light');
    await page.goto('./');
    await waitForAppReady(page);

    const metrics = await page.evaluate(() => {
      const g = globalThis as unknown as {
        innerWidth: number;
        document: { documentElement: { scrollWidth: number } };
      };
      return {
        innerWidth: g.innerWidth,
        scrollWidth: g.document.documentElement.scrollWidth,
      };
    });
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);

    const header = page.getByRole('banner');
    await expect(header).toBeVisible();
    const headerBox = await header.boundingBox();
    expect(headerBox).not.toBeNull();
    if (!headerBox) {
      throw new Error('Expected header bounding box.');
    }
    expect(headerBox.height).toBeGreaterThanOrEqual(44);
    expect(headerBox.x).toBeGreaterThanOrEqual(0);
    expect(headerBox.x + headerBox.width).toBeLessThanOrEqual(metrics.innerWidth + 1);

    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
    await expect(page.getByText('NotEnoughNotes')).toBeVisible();
    await expect(page.getByText('Made by Kav1n')).toBeVisible();

    await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'shell-light');

    await setColorScheme(page, 'dark');
    await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'shell-dark');
  },
);

test(
  '[APP-1] @desktop keyboard navigation shows visible focus ring and passes axe',
  { tag: '@desktop' },
  async ({ page }, testInfo) => {
    await setColorScheme(page, 'light');
    await page.goto('./');
    await waitForAppReady(page);

    const skipLink = page.getByRole('link', { name: 'Skip to notebooks' });
    await expect(skipLink).toBeAttached();

    await page.bringToFront();
    await page.evaluate(() => {
      const g = globalThis as unknown as {
        focus: () => void;
        document: {
          activeElement?: { blur?: () => void } | null;
          body: {
            tabIndex: number;
            focus: () => void;
            removeAttribute: (attr: string) => void;
          };
        };
      };
      g.document.activeElement?.blur?.();
      g.focus();
      g.document.body.tabIndex = -1;
      g.document.body.focus();
      g.document.body.removeAttribute('tabindex');
    });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const g = globalThis as unknown as { document: { hasFocus: () => boolean } };
          return g.document.hasFocus();
        }),
      )
      .toBe(true);

    // First Tab focuses the accessible skip link with a visible focus ring
    await page.keyboard.press('Tab');
    await expect(skipLink).toBeFocused();

    const focusOutline = await skipLink.evaluate((el) => {
      const g = globalThis as unknown as {
        getComputedStyle: (target: unknown) => { outlineStyle: string; outlineWidth: string };
      };
      const style = g.getComputedStyle(el);
      return {
        outlineStyle: style.outlineStyle,
        outlineWidthPx: Number.parseFloat(style.outlineWidth),
      };
    });
    expect(focusOutline.outlineStyle).toBe('solid');
    expect(focusOutline.outlineWidthPx).toBeGreaterThanOrEqual(2);

    // Enter activates skip link and focuses the programmatic main target (tabindex="-1")
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();

    await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'desktop-focus');
  },
);
