import type { Browser, BrowserContext, ConsoleMessage } from '@playwright/test';
import { expect, test, waitForAppReady, type Page } from '../support/test.ts';
import type { SyncAccount, SyncWorld } from './routes.ts';

/**
 * Page helpers for the sync E2E specs (B11w), over the E2E-only `window.__nen.sync` hook
 * (`src/app/sync/e2eHooks.ts`) and the real UI. Every reader returns ids, states and counts only; none returns a
 * token.
 */

export type SyncStateName = 'off' | 'syncing' | 'synced' | 'offline' | 'reconnect' | 'error';
export type AuthStatusName = 'signedOut' | 'unverified' | 'verified' | 'reconnect';

export interface SyncStatusView {
  readonly account: { readonly email: string } | null;
  readonly lastSyncAt: number | null;
  readonly pendingChanges: number;
  readonly pendingFiles: number;
  readonly problem: { readonly code: string; readonly actions: readonly string[] } | null;
  readonly problems: readonly { readonly notebookId: string; readonly code: string }[];
}

export interface SyncDiagnostic {
  readonly at: number;
  readonly source: string;
  readonly code: string;
}

export interface SyncView {
  readonly state: SyncStateName;
  readonly auth: { readonly status: AuthStatusName; readonly email: string | null };
  readonly status: SyncStatusView;
}

interface NenSyncHook {
  status(): SyncStatusView;
  state(): SyncStateName;
  authState(): SyncView['auth'];
  syncNow(): Promise<void>;
  resolve(action: string): Promise<void>;
  expireToken(): Promise<boolean>;
  events(): readonly { readonly type: string; readonly notebookId: string }[];
  diagnostics(): readonly SyncDiagnostic[];
}

interface SeedResult {
  readonly notebookId: string;
  readonly pageIds: readonly string[];
}

interface SnapshotNotebook {
  readonly notebookId: string;
  readonly title: string;
  readonly pages: readonly { readonly pageId: string; readonly strokeIds: readonly string[] }[];
}

interface NenHooks {
  readonly sync?: NenSyncHook;
  readonly ready?: Promise<void>;
  readonly services?: {
    seedNotebook(input: {
      readonly pages: number;
      readonly strokesPerPage: number;
      readonly title?: string;
      readonly notebookId?: string;
      readonly pageId?: string;
    }): Promise<SeedResult>;
    snapshot(): Promise<{ readonly notebooks: readonly SnapshotNotebook[] }>;
  };
  readonly bridge?: {
    emitVisibility(state: 'visible' | 'hidden'): void;
    emitOnline(online: boolean): void;
  };
}

/** Status codes the fake answers on purpose (revoked tokens, a trashed folder, Drive full). */
export const EXPECTED_HTTP_ERRORS =
  /Failed to load resource: the server responded with a status of (?:400|401|403|404|409)/;
/** A request aborted while the context is offline. */
export const EXPECTED_OFFLINE_ERRORS = /Failed to load resource|net::ERR_INTERNET_DISCONNECTED/;

/** The app's origin from the fixture's `baseURL` (the fake Google's `redirect_uri` must sit on it). */
export function appOrigin(baseURL: string | undefined): string {
  if (baseURL === undefined) {
    throw new Error('playwright.config.ts sets baseURL.');
  }
  return new URL(baseURL).origin;
}

/** Waits until Drive holds a log or snapshot of `docId` for `account` (the push really happened). */
export async function expectOnDrive(
  world: SyncWorld,
  account: SyncAccount,
  docId: string,
  timeout = 30_000,
): Promise<void> {
  await expect
    .poll(() => world.docFiles(account, docId).length, {
      timeout,
      message: `${docId} on ${account.email}'s Drive`,
    })
    .toBeGreaterThan(0);
}

/** Waits until this document's `__nen.sync` exists (after boot step 6). */
export async function waitForSyncHook(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    Boolean((globalThis as unknown as { __nen?: NenHooks }).__nen?.sync),
  );
}

export async function syncView(page: Page): Promise<SyncView> {
  await waitForSyncHook(page);
  return page.evaluate(() => {
    const hook = (globalThis as unknown as { __nen: { sync: NenSyncHook } }).__nen.sync;
    return { state: hook.state(), auth: hook.authState(), status: hook.status() };
  });
}

export async function syncDiagnostics(page: Page): Promise<readonly string[]> {
  await waitForSyncHook(page);
  return page.evaluate(() =>
    (globalThis as unknown as { __nen: { sync: NenSyncHook } }).__nen.sync
      .diagnostics()
      .map((entry) => `${entry.source}:${entry.code}`),
  );
}

/** Starts a cycle and does not wait for it (a failing cycle resolves through the status, not a throw). */
export async function syncNow(page: Page): Promise<void> {
  await waitForSyncHook(page);
  await page.evaluate(() => {
    void (globalThis as unknown as { __nen: { sync: NenSyncHook } }).__nen.sync
      .syncNow()
      .catch(() => undefined);
  });
}

export async function resolveProblem(page: Page, action: string): Promise<void> {
  await page.evaluate(async (name) => {
    await (globalThis as unknown as { __nen: { sync: NenSyncHook } }).__nen.sync.resolve(name);
  }, action);
}

export async function expireToken(page: Page): Promise<boolean> {
  await waitForSyncHook(page);
  return page.evaluate(() =>
    (globalThis as unknown as { __nen: { sync: NenSyncHook } }).__nen.sync.expireToken(),
  );
}

/** Polls until the chips show `state` (and, for `synced`, nothing waits to upload). */
export async function expectSyncState(
  page: Page,
  state: SyncStateName,
  timeout = 30_000,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const view = await syncView(page);
        if (state !== 'synced') {
          return view.state;
        }
        const pending = view.status.pendingChanges + view.status.pendingFiles;
        return pending === 0 ? view.state : `${view.state} (${String(pending)} pending)`;
      },
      { timeout, message: `sync state ${state}` },
    )
    .toBe(state);
}

/** Runs a cycle until the chips show `synced` with nothing pending. */
export async function syncUntilSynced(page: Page, timeout = 30_000): Promise<void> {
  await syncNow(page);
  await expectSyncState(page, 'synced', timeout);
}

export async function seedNotebook(
  page: Page,
  title: string,
  options: { readonly pages?: number; readonly strokesPerPage?: number } = {},
): Promise<SeedResult> {
  await waitForAppReady(page);
  return page.evaluate(
    async (input) => {
      const services = (globalThis as unknown as { __nen: NenHooks }).__nen.services;
      if (services === undefined) {
        throw new Error('Missing __nen.services');
      }
      return services.seedNotebook(input);
    },
    { title, pages: options.pages ?? 1, strokesPerPage: options.strokesPerPage ?? 0 },
  );
}

/** Adds fake strokes to an existing page (a new `pg:` log on the next push). Never render these in an editor. */
export async function addStrokes(
  page: Page,
  target: { readonly notebookId: string; readonly pageId: string },
  strokes: number,
): Promise<void> {
  await page.evaluate(
    async (input) => {
      const services = (globalThis as unknown as { __nen: NenHooks }).__nen.services;
      if (services === undefined) {
        throw new Error('Missing __nen.services');
      }
      await services.seedNotebook({ ...input, pages: 1 });
    },
    { ...target, strokesPerPage: strokes },
  );
}

/** Pulls until the local library holds exactly `titles`. */
export async function expectTitles(page: Page, titles: readonly string[]): Promise<void> {
  await expect
    .poll(
      async () => {
        await syncNow(page);
        return notebookTitles(page);
      },
      { timeout: 30_000, intervals: [500, 1_000, 2_000] },
    )
    .toEqual([...titles].sort());
}

/** A notebook's card in the Library grid. */
export function notebookCard(page: Page, title: string) {
  return page.locator('article', { hasText: title });
}

/** Notebook titles in the local library, sorted. */
export async function notebookTitles(page: Page): Promise<readonly string[]> {
  return page.evaluate(async () => {
    const services = (globalThis as unknown as { __nen: NenHooks }).__nen.services;
    if (services === undefined) {
      throw new Error('Missing __nen.services');
    }
    const snapshot = await services.snapshot();
    return snapshot.notebooks.map((notebook) => notebook.title).sort();
  });
}

export async function emitVisibility(page: Page, state: 'visible' | 'hidden'): Promise<void> {
  await page.evaluate((next) => {
    const bridge = (globalThis as unknown as { __nen: NenHooks }).__nen.bridge;
    if (bridge === undefined) {
      throw new Error('Missing __nen.bridge');
    }
    bridge.emitVisibility(next);
  }, state);
}

/** The visible sync status control in whichever presentation this width shows (sidebar row, chip or icon). */
export function syncIndicator(page: Page) {
  return page.locator('button[data-sync-state]').filter({ visible: true }).first();
}

export function reconnectControl(page: Page) {
  return page.getByRole('button', { name: /^Reconnect,? Google Drive$/ });
}

export function liveRegion(page: Page) {
  return page.getByTestId('nen-live-region');
}

/** Opens the Library sidebar when this width keeps it in a drawer. */
export async function ensureSidebar(page: Page): Promise<void> {
  const open = page.getByRole('button', { name: 'Open sidebar' });
  if (await open.isVisible()) {
    await open.click();
  }
}

/** Opens DriveConnectSheet from the Library's Turn on sync row (in the drawer below 1024 pt). */
export async function openTurnOnSync(page: Page): Promise<void> {
  const row = page.getByRole('button', { name: 'Turn on sync' });
  if (!(await row.isVisible())) {
    await ensureSidebar(page);
  }
  await row.click();
  await expect(page.getByRole('dialog', { name: 'Sync with your Google Drive' })).toBeVisible();
}

/** Opens the sync popover from the Library (the sidebar row at ≥1024 pt, the header control below). */
export async function openSyncPanel(page: Page): Promise<void> {
  const indicator = syncIndicator(page);
  if (!(await indicator.isVisible())) {
    await ensureSidebar(page);
  }
  await indicator.click();
  await expect(page.getByRole('dialog', { name: 'Google Drive sync' })).toBeVisible();
}

/**
 * Presses Connect Google Drive in the open sheet and waits for the round trip through the fake Google: a new
 * document, then `verified` (or the given auth status; `null`: any). `waitForFunction` survives the navigations.
 */
export async function connectFromSheet(
  page: Page,
  expected: AuthStatusName | null = 'verified',
): Promise<void> {
  await page.evaluate(() => {
    (globalThis as unknown as { __nenBeforeSignIn?: boolean }).__nenBeforeSignIn = true;
  });
  await page.getByRole('button', { name: 'Connect Google Drive' }).click();
  await page.waitForFunction(
    (status) => {
      const g = globalThis as unknown as { __nenBeforeSignIn?: boolean; __nen?: NenHooks };
      const hook = g.__nen?.sync;
      return (
        g.__nenBeforeSignIn !== true &&
        hook !== undefined &&
        (status === null || hook.authState().status === status)
      );
    },
    expected,
    { timeout: 30_000 },
  );
  await waitForAppReady(page);
}

/** Library → Turn on sync → Connect Google Drive → signed in (`world.nextAccount`). */
export async function signIn(
  page: Page,
  expected: AuthStatusName | null = 'verified',
): Promise<void> {
  await openTurnOnSync(page);
  await connectFromSheet(page, expected);
}

export interface Device {
  readonly context: BrowserContext;
  readonly page: Page;
  /** Unexpected `console.error` lines and page errors so far (the fixture's error guard covers only `page`). */
  readonly errors: () => readonly string[];
}

/** A second iPad: a fresh context with this project's viewport, Google routed to `world`, service workers blocked. */
export async function newDevice(
  browser: Browser,
  world: SyncWorld,
  allow: readonly RegExp[] = [EXPECTED_HTTP_ERRORS],
): Promise<Device> {
  const use = test.info().project.use;
  const context = await browser.newContext({
    ...(use.baseURL === undefined ? {} : { baseURL: use.baseURL }),
    ...(use.viewport === undefined || use.viewport === null ? {} : { viewport: use.viewport }),
    ...(use.deviceScaleFactor === undefined ? {} : { deviceScaleFactor: use.deviceScaleFactor }),
    ...(use.hasTouch === undefined ? {} : { hasTouch: use.hasTouch }),
    serviceWorkers: 'block',
  });
  // region B13 first run: as in the fixture's context, skip the Welcome seed and its auto-open.
  await context.addInitScript(() => {
    (globalThis as unknown as { __nenSkipFirstRun?: boolean }).__nenSkipFirstRun = true;
  });
  // endregion B13 first run
  await world.connect(context);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (message: ConsoleMessage) => {
    if (message.type() === 'error' && !allow.some((pattern) => pattern.test(message.text()))) {
      errors.push(message.text());
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`${error.name}: ${error.message}`);
  });
  return { context, page, errors: () => errors };
}

/** Opens the Library and waits for boot (and the sync hook). */
export async function openLibrary(page: Page): Promise<void> {
  await page.goto('./');
  await waitForAppReady(page);
  await waitForSyncHook(page);
}

/** Waits until the editor shows ink tiles and its E2E hook. */
export async function waitForEditor(page: Page): Promise<void> {
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((globalThis as unknown as { __nen?: { editor?: unknown } }).__nen?.editor),
  );
}

/** Opens a notebook in the editor and returns the route (`#/n/<id>`) as the app wrote it. */
export async function openInEditor(page: Page, notebookId: string): Promise<string> {
  await page.goto(`./#/n/${encodeURIComponent(notebookId)}`);
  await waitForEditor(page);
  return page.evaluate(
    () => (globalThis as unknown as { location: { hash: string } }).location.hash,
  );
}

/**
 * Every place a token must never appear, as text per surface (location, history state and entries, Cache Storage,
 * Web Storage and the sync hook's status, auth state, events and diagnostics). History entries come from CDP, so
 * Chromium only; elsewhere that surface is empty.
 */
export async function tokenSurfaces(page: Page): Promise<Readonly<Record<string, string>>> {
  const inPage = await page.evaluate(async () => {
    interface WebStorage {
      readonly length: number;
      key(index: number): string | null;
      getItem(key: string): string | null;
    }
    const g = globalThis as unknown as {
      location: { href: string };
      history: { state: unknown };
      localStorage: WebStorage;
      sessionStorage: WebStorage;
      caches?: {
        keys(): Promise<string[]>;
        open(name: string): Promise<{ keys(): Promise<readonly { readonly url: string }[]> }>;
      };
      __nen?: NenHooks;
    };
    const storage = (store: WebStorage): string => {
      const lines: string[] = [];
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index);
        if (key !== null) {
          lines.push(`${key}=${store.getItem(key) ?? ''}`);
        }
      }
      return lines.join('\n');
    };
    const cached: string[] = [];
    if (g.caches !== undefined) {
      for (const name of await g.caches.keys()) {
        const cache = await g.caches.open(name);
        for (const request of await cache.keys()) {
          cached.push(`${name} ${request.url}`);
        }
      }
    }
    const hook = g.__nen?.sync;
    return {
      location: g.location.href,
      historyState: JSON.stringify(g.history.state ?? null),
      cacheStorage: cached.join('\n'),
      localStorage: storage(g.localStorage),
      sessionStorage: storage(g.sessionStorage),
      syncHook:
        hook === undefined
          ? ''
          : JSON.stringify({
              status: hook.status(),
              auth: hook.authState(),
              events: hook.events(),
              diagnostics: hook.diagnostics(),
            }),
    };
  });
  let historyEntries = '';
  if (test.info().project.use.browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const history = await cdp.send('Page.getNavigationHistory');
    historyEntries = history.entries.map((entry) => entry.url).join('\n');
    await cdp.detach();
  }
  return { ...inPage, historyEntries };
}

/** Names of the surfaces that hold any of `secrets` or an `access_token` parameter (never the secret itself). */
export function leakingSurfaces(
  surfaces: Readonly<Record<string, string>>,
  secrets: readonly string[],
): readonly string[] {
  return Object.entries(surfaces)
    .filter(
      ([, text]) =>
        text.includes('access_token') || secrets.some((secret) => text.includes(secret)),
    )
    .map(([name]) => name);
}
