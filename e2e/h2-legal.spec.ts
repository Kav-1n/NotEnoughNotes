/**
 * H2: the public About, Privacy and Terms pages that Google's OAuth Branding page links to (`docs/notes/H2.md`).
 * They are static files in `public/` (`about.html`, `privacy.html`, `terms.html`, `legal.css`). Cloudflare Pages serves
 * an HTML file at its extension-less path and redirects `/privacy.html` to `/privacy` ("Route matching",
 * https://developers.cloudflare.com/pages/configuration/serving-pages/); `vite preview` serves the clean paths too,
 * so these tests open the exact URLs Google gets.
 *
 * - [H2-1] Each page under the `_headers` policy: 200 at its clean URL, the title and one `h1`, the links between the
 *   pages and to the app, the contact address and no placeholder, no script, no request to another origin, no console
 *   error and no CSP violation (the `errorGuard` fixture), and axe (WCAG 2.2 AA) in light and dark.
 * - [H2-2] About is a home page, not a login page: it describes the app, opens it, and links Privacy and Terms.
 * - [H2-3] Reflow at 320 px and at 200 % text size without horizontal scrolling; navigation targets of 44 x 44 or more.
 * - [H2-4] With the service worker in control, each URL shows its page and never the app shell, online and (Chromium)
 *   offline; on WebKit, the precache holds the pages (Playwright WebKit aborts offline navigations before the worker).
 * - [H2-5] Shots (`SHOTS=1 NEN_TASK=H2`): each page at 1180 x 820 and 320 x 800, light and dark.
 */
import { HTTP_SECURITY_HEADERS } from '../scripts/csp.ts';
import { expectNoAxeViolations } from './support/axe.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady, type BrowserContext, type Page } from './support/test.ts';

interface PublicPage {
  readonly slug: 'about' | 'privacy' | 'terms';
  readonly title: string;
  readonly h1: string;
  /** Privacy and Terms carry a "Last updated" date. */
  readonly dated: boolean;
}

const ABOUT: PublicPage = {
  slug: 'about',
  title: 'NotEnoughNotes: handwriting and PDF notes for iPad',
  h1: 'NotEnoughNotes',
  dated: false,
};
const PRIVACY: PublicPage = {
  slug: 'privacy',
  title: 'Privacy policy | NotEnoughNotes',
  h1: 'Privacy policy',
  dated: true,
};
const TERMS: PublicPage = {
  slug: 'terms',
  title: 'Terms of service | NotEnoughNotes',
  h1: 'Terms of service',
  dated: true,
};
const PAGES: readonly PublicPage[] = [ABOUT, PRIVACY, TERMS];

const CONTACT = 'kav1nraavii@gmail.com';
const PLACEHOLDER = 'PENDING-OWNER-INPUT';

/** The `_headers` lines as name/value pairs (as in `e2e/s1-security.spec.ts`). */
const HEADER_PAIRS = HTTP_SECURITY_HEADERS.map((line) => {
  const colon = line.indexOf(':');
  return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()] as const;
});

/**
 * Serves every same-origin response with the `_headers` policy (`vite preview` sends none), and aborts and records
 * every request to another origin. Returns the list of those foreign requests.
 */
async function serveWithHeaderPolicy(context: BrowserContext, origin: string): Promise<string[]> {
  const foreign: string[] = [];
  await context.route('**/*', async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== origin) {
      foreign.push(`${request.resourceType()} ${request.url()}`);
      await route.abort();
      return;
    }
    const fetched = await route.fetch().then(
      (response) => response,
      () => null,
    );
    if (fetched === null) {
      await route.continue().catch(() => undefined);
      return;
    }
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(fetched.headers())) {
      if (name === 'content-encoding' || name === 'content-length') continue;
      headers[name] = value;
    }
    for (const [name, value] of HEADER_PAIRS) headers[name] = value;
    await route.fulfill({ response: fetched, headers }).catch(() => undefined);
  });
  return foreign;
}

function originOf(baseURL: string | undefined): string {
  if (baseURL === undefined) throw new Error('baseURL is not set (playwright.config.ts).');
  return new URL(baseURL).origin;
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { scrollWidth: number } };
      innerWidth: number;
    };
    return g.document.documentElement.scrollWidth - g.innerWidth;
  });
}

async function setRootFontSize(page: Page, size: string): Promise<void> {
  await page.evaluate((value) => {
    (
      globalThis as unknown as { document: { documentElement: { style: { fontSize: string } } } }
    ).document.documentElement.style.fontSize = value;
  }, size);
}

async function isControlled(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      (globalThis as unknown as { navigator: { serviceWorker: { controller: unknown } } }).navigator
        .serviceWorker.controller !== null,
  );
}

/** As in `e2e/pwa-shell.spec.ts`: waits until the registration's worker is activated. */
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

/** The page is the public page itself, styled, and not the app shell. */
async function expectPublicPage(page: Page, legal: PublicPage): Promise<void> {
  await expect(page).toHaveTitle(legal.title);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveText(legal.h1);
  await expect(page.locator('#root')).toHaveCount(0);
  await expect(page.locator('.nen-boot-splash')).toHaveCount(0);
  // legal.css applied: the header is the surface colour and the page is not unstyled.
  const headerBg = await page
    .locator('.site-header')
    .evaluate(
      (el) =>
        (
          globalThis as unknown as { getComputedStyle(e: unknown): { backgroundColor: string } }
        ).getComputedStyle(el).backgroundColor,
    );
  expect(['rgb(255, 255, 255)', 'rgb(34, 33, 41)']).toContain(headerBg);
}

test.describe('public pages', () => {
  test.use({ serviceWorkers: 'block' });

  for (const legal of PAGES) {
    test(`[H2-1] /${legal.slug}: 200, title, links, contact, policy, axe light and dark`, async ({
      page,
      context,
      baseURL,
    }) => {
      const foreign = await serveWithHeaderPolicy(context, originOf(baseURL));
      const response = await page.goto(`/${legal.slug}`);
      expect(response?.status()).toBe(200);
      expect(response?.headers()['content-type']).toContain('text/html');
      expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(new URL(page.url()).pathname).toBe(`/${legal.slug}`);
      await expectPublicPage(page, legal);

      // Landmarks: one banner, main and contentinfo; two labelled navigations.
      await expect(page.getByRole('banner')).toHaveCount(1);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');

      const site = page.getByRole('navigation', { name: 'Site' });
      await expect(site.getByRole('link', { name: 'About', exact: true })).toHaveAttribute(
        'href',
        '/about',
      );
      await expect(site.getByRole('link', { name: 'Privacy', exact: true })).toHaveAttribute(
        'href',
        '/privacy',
      );
      await expect(site.getByRole('link', { name: 'Terms', exact: true })).toHaveAttribute(
        'href',
        '/terms',
      );
      await expect(site.getByRole('link', { name: 'Open NotEnoughNotes' })).toHaveAttribute(
        'href',
        '/',
      );
      await expect(site.locator('[aria-current="page"]')).toHaveAttribute('href', `/${legal.slug}`);

      const footer = page.getByRole('navigation', { name: 'Footer' });
      await expect(footer.getByRole('link', { name: 'About', exact: true })).toHaveAttribute(
        'href',
        '/about',
      );
      await expect(footer.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute(
        'href',
        '/privacy',
      );
      await expect(footer.getByRole('link', { name: 'Terms of service' })).toHaveAttribute(
        'href',
        '/terms',
      );
      await expect(footer.getByRole('link', { name: 'Open the app' })).toHaveAttribute('href', '/');
      await expect(footer.locator('[aria-current="page"]')).toHaveAttribute(
        'href',
        `/${legal.slug}`,
      );

      // At 1180 px each navigation is one row of links on one centre line (a list-item margin once pushed every link
      // but the first down by 4 px).
      for (const nav of [site, footer]) {
        const centres = await nav.getByRole('link').evaluateAll((links) =>
          links.map((link) => {
            const box = (
              link as unknown as { getBoundingClientRect(): { top: number; height: number } }
            ).getBoundingClientRect();
            return box.top + box.height / 2;
          }),
        );
        expect(centres).toHaveLength(4);
        expect(Math.max(...centres) - Math.min(...centres), centres.join(', ')).toBeLessThanOrEqual(
          1,
        );
      }

      // The owner's contact address, as a mailto link whose text is the address; no placeholder anywhere.
      const contact = page
        .getByRole('contentinfo')
        .getByRole('link', { name: CONTACT, exact: true });
      await expect(contact).toHaveAttribute('href', `mailto:${CONTACT}`);
      for (const link of await page.locator('a[href^="mailto:"]').all()) {
        await expect(link).toHaveAttribute('href', `mailto:${CONTACT}`);
        await expect(link).toHaveText(CONTACT);
      }
      expect(await page.content()).not.toContain(PLACEHOLDER);

      if (legal.dated) {
        await expect(page.locator('main .updated')).toHaveText('Last updated 9 December 2026');
        await expect(page.locator('main time')).toHaveAttribute('datetime', '2026-12-09');
      }

      // No JavaScript at all, and no inline event handlers.
      await expect(page.locator('script')).toHaveCount(0);
      const handlers = await page.evaluate(() => {
        const doc = (
          globalThis as unknown as {
            document: { querySelectorAll(s: string): Iterable<{ getAttributeNames(): string[] }> };
          }
        ).document;
        return Array.from(doc.querySelectorAll('*')).flatMap((el) =>
          el.getAttributeNames().filter((name) => name.startsWith('on')),
        );
      });
      expect(handlers).toEqual([]);

      for (const scheme of ['light', 'dark'] as const) {
        await setColorScheme(page, scheme);
        await settleTransitions(page);
        await expectNoAxeViolations(page);
      }
      expect(foreign).toEqual([]);
    });
  }

  test('[H2-2] About is a home page: it describes the app, opens it and links Privacy and Terms', async ({
    page,
    context,
    baseURL,
  }) => {
    const foreign = await serveWithHeaderPolicy(context, originOf(baseURL));
    await page.goto('/about');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 2, name: 'What you can do' })).toBeVisible();
    await expect(main.getByText('Write with Apple Pencil.')).toBeVisible();
    await expect(main.getByText('Sync with your own Google Drive, if you want.')).toBeVisible();
    await expect(main.getByRole('link', { name: 'privacy policy' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    await expect(main.getByRole('link', { name: 'terms of service' })).toHaveAttribute(
      'href',
      '/terms',
    );
    // No form and no sign-in on the home page.
    await expect(page.locator('form, input, button')).toHaveCount(0);

    // Privacy, then Terms, then back to About by the brand link, then into the app.
    await page
      .getByRole('navigation', { name: 'Site' })
      .getByRole('link', { name: 'Privacy', exact: true })
      .click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expectPublicPage(page, PRIVACY);
    await page
      .getByRole('navigation', { name: 'Footer' })
      .getByRole('link', { name: 'Terms of service' })
      .click();
    await expect(page).toHaveURL(/\/terms$/);
    await expectPublicPage(page, TERMS);
    await page
      .getByRole('banner')
      .getByRole('link', { name: /NotEnoughNotes\s*Made by Kav1n/ })
      .click();
    await expect(page).toHaveURL(/\/about$/);
    await expectPublicPage(page, ABOUT);

    await main.getByRole('link', { name: 'Open NotEnoughNotes' }).click();
    await expect(page).toHaveURL(new URL('/', baseURL).href);
    await waitForAppReady(page);
    expect(foreign).toEqual([]);
  });

  test('[H2-3] reflows at 320 px and at 200 % text size; navigation targets are at least 44 x 44', async ({
    page,
  }) => {
    for (const legal of PAGES) {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(`/${legal.slug}`);
      await expectPublicPage(page, legal);
      expect(await horizontalOverflow(page), `/${legal.slug} at 320 px`).toBeLessThanOrEqual(0);

      const targets = page.locator('nav a, a.brand, .actions a, .site-footer p a');
      const count = await targets.count();
      expect(count).toBeGreaterThanOrEqual(9);
      for (let i = 0; i < count; i += 1) {
        const target = targets.nth(i);
        const box = await target.boundingBox();
        const label = `${await target.innerText()} on /${legal.slug}`;
        expect(box, label).not.toBeNull();
        expect(box?.width ?? 0, label).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0, label).toBeGreaterThanOrEqual(44);
      }

      // 200 % text size (WCAG 1.4.4) in portrait-like and landscape widths; 320 px reflow is checked above.
      for (const width of [640, 1180]) {
        await page.setViewportSize({ width, height: 820 });
        await setRootFontSize(page, '200%');
        expect(
          await horizontalOverflow(page),
          `/${legal.slug} at 200 % text, ${String(width)} px`,
        ).toBeLessThanOrEqual(0);
        await expect(page.locator('h1')).toBeInViewport();
        await setRootFontSize(page, '');
      }
    }
  });

  test('[H2-5] shots: each page at 1180 x 820 and 320 x 800, light and dark', async ({
    page,
  }, testInfo) => {
    test.skip(process.env.SHOTS !== '1', 'shots only with SHOTS=1');
    for (const legal of PAGES) {
      for (const [width, height] of [
        [1180, 820],
        [320, 800],
      ] as const) {
        await page.setViewportSize({ width, height });
        for (const scheme of ['light', 'dark'] as const) {
          await setColorScheme(page, scheme);
          await page.goto(`/${legal.slug}`);
          await expectPublicPage(page, legal);
          await settleTransitions(page);
          await shot(page, testInfo, `${legal.slug}-${String(width)}x${String(height)}-${scheme}`);
        }
      }
    }
  });
});

test.describe('with the service worker in control', () => {
  test('[H2-4] each URL shows its page, never the app shell, online and offline', async ({
    page,
    context,
    browserName,
  }) => {
    await page.goto('./');
    await waitForAppReady(page);
    await page.waitForFunction(() =>
      Boolean((globalThis as unknown as { __nen?: { pwa?: unknown } }).__nen?.pwa),
    );
    await waitForSwActive(page);
    await page.reload(); // the first load is not controlled (clientsClaim: false)
    await waitForAppReady(page);
    expect(await isControlled(page)).toBe(true);

    const visitAll = async (): Promise<void> => {
      for (const legal of PAGES) {
        const response = await page.goto(`/${legal.slug}`);
        expect(response?.status(), `/${legal.slug}`).toBe(200);
        if (browserName === 'chromium') {
          expect(response?.fromServiceWorker(), `/${legal.slug} from the worker`).toBe(true);
        }
        await expectPublicPage(page, legal);
        expect(await isControlled(page)).toBe(true);
      }
    };

    await visitAll();

    if (browserName !== 'chromium') {
      // Playwright WebKit aborts offline navigations before the service worker (as in pwa-shell's offline test), so
      // assert that the precache holds each page and the stylesheet instead.
      for (const file of ['about.html', 'privacy.html', 'terms.html', 'legal.css']) {
        const cached = await page.evaluate(async (url) => {
          const g = globalThis as unknown as {
            caches: { match(u: string, o: { ignoreSearch: boolean }): Promise<unknown> };
          };
          return (await g.caches.match(url, { ignoreSearch: true })) !== undefined;
        }, `/${file}`);
        expect(cached, file).toBe(true);
      }
      return;
    }

    await context.setOffline(true);
    try {
      await visitAll();
    } finally {
      await context.setOffline(false);
    }
  });
});
