import { readFile } from 'node:fs/promises';
import { createFakeGoogle, type FakeGoogle } from '../../src/app/sync/sp1/testing/fakeGoogle.ts';
import { expect, test, type Page } from '../support/test.ts';

/**
 * The SP1a check page, end to end in Chromium on the laptop's URL (`http://localhost:5878/?sp1=1`), with a fake
 * Google behind `page.route`: the same three button presses the laptop bot makes, then the report. Nothing reaches
 * Google; any request to another host is aborted and fails the test. Config: `playwright.sp1.config.ts`.
 */

const GOOGLE_PAGE_ORIGIN = 'https://accounts.google.com';
const GOOGLE_PAGE = /^https:\/\/accounts\.google\.com\//;
const GOOGLE_API = /^https:\/\/(?:www|oauth2)\.googleapis\.com\//;
const FORWARDED_HEADERS = [
  'authorization',
  'content-type',
  'content-range',
  'range',
  'dpop',
  'x-upload-content-type',
  'x-upload-content-length',
];

interface ReportCheck {
  readonly id: string;
  readonly outcome: string;
  readonly note: string | null;
}

interface Report {
  readonly report: string;
  readonly commit: string;
  readonly origin: string;
  readonly summary: Readonly<Record<string, number>>;
  readonly checks: readonly ReportCheck[];
  readonly cspViolations: readonly unknown[];
}

function baseOrigin(): string {
  const base = test.info().project.use.baseURL;
  if (base === undefined) {
    throw new Error('The SP1 config sets baseURL.');
  }
  return new URL(base).origin;
}

/** Sends Google's pages and APIs to the fake, and aborts (and records) a request to any other host. */
async function connectFakeGoogle(
  page: Page,
  fake: FakeGoogle,
  origin: string,
  escaped: string[],
): Promise<void> {
  await page.route(GOOGLE_PAGE, async (route) => {
    await route.fulfill({
      status: 302,
      headers: { location: fake.authorize(route.request().url()) },
    });
  });
  await page.route(GOOGLE_API, async (route) => {
    const request = route.request();
    const all = await request.allHeaders();
    const headers = new Headers();
    for (const name of FORWARDED_HEADERS) {
      const value = all[name];
      if (value !== undefined) {
        headers.set(name, value);
      }
    }
    const method = request.method();
    const body = method === 'GET' || method === 'HEAD' ? null : request.postDataBuffer();
    const response = await fake.handle(new Request(request.url(), { method, headers, body }));
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
  await page.route(
    (url) =>
      url.origin !== origin && url.origin !== GOOGLE_PAGE_ORIGIN && !GOOGLE_API.test(url.href),
    async (route) => {
      escaped.push(new URL(route.request().url()).host);
      await route.abort();
    },
  );
}

test('SP1a: the three passes run on the laptop URL against a fake Google and the report holds no secret', async ({
  page,
  errorGuard,
}) => {
  // The checks provoke Google errors on purpose (revoked tokens, a duplicate id, a deleted folder).
  errorGuard.allowConsoleError(
    /Failed to load resource: the server responded with a status of (?:400|401|403|404|409)/,
  );
  const origin = baseOrigin();
  const fake = createFakeGoogle({ origin });
  const escaped: string[] = [];
  await connectFakeGoogle(page, fake, origin, escaped);
  const main = (state: string) => page.locator(`main[data-sp1-state="${state}"]`);

  await page.goto('/?sp1=1');
  await expect(main('ready')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'SP1a check' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('sp1-ready.png'), fullPage: true });

  await page.getByRole('button', { name: 'Start sign-in (pass 1 of 3)' }).click();
  await expect(main('waitPass2')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Start pass 2 of 3: code + PKCE sign-in' }).click();
  await expect(main('waitPass3')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Start pass 3 of 3: sign in again' }).click();
  await expect(main('done')).toBeVisible({ timeout: 60_000 });

  const prompts = fake.authorizeRequests.map((url) => url.searchParams.get('prompt'));
  expect(prompts.slice(0, 4)).toEqual(['select_account', 'none', 'consent', 'none']);
  expect(fake.authorizeRequests).toHaveLength(5);

  const text = await page.getByLabel('Report (JSON)').inputValue();
  const report = JSON.parse(text) as Report;
  const outcomes = Object.fromEntries(report.checks.map((check) => [check.id, check.outcome]));
  expect(outcomes).toMatchObject({
    'drive.headers': 'passed',
    'pkce.dpop': 'info',
    cleanup: 'passed',
  });
  expect(report.summary).toEqual({ passed: 22, failed: 0, skipped: 0, info: 1, total: 23 });
  expect(report.report).toBe('nen-sp1a');
  expect(report.origin).toBe(origin);
  expect(report.commit).toMatch(/^[0-9a-f]{7,12}$/);
  expect(report.cspViolations).toEqual([]);
  expect(errorGuard.cspViolations()).toEqual([]);
  // Booleans only: a failure must not print a token, code or id.
  const leaked = fake.secrets().filter((secret) => text.includes(secret)).length;
  expect(leaked).toBe(0);
  expect(escaped).toEqual([]);
  expect(fake.liveFileCount()).toBe(0);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download report' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`nen-sp1a-report-${report.commit}.json`);
  expect(await readFile(await file.path(), 'utf8')).toBe(text);
  await page.screenshot({ path: test.info().outputPath('sp1-done.png'), fullPage: true });
});
