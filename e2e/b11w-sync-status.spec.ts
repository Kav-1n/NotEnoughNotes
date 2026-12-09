import {
  addStrokes,
  appOrigin,
  emitVisibility,
  ensureSidebar,
  EXPECTED_HTTP_ERRORS,
  EXPECTED_OFFLINE_ERRORS,
  expectOnDrive,
  expectSyncState,
  expectTitles,
  expireToken,
  leakingSurfaces,
  liveRegion,
  newDevice,
  notebookCard,
  openInEditor,
  openLibrary,
  openSyncPanel,
  reconnectControl,
  seedNotebook,
  signIn,
  syncDiagnostics,
  syncIndicator,
  syncNow,
  syncUntilSynced,
  syncView,
  tokenSurfaces,
  waitForEditor,
  type Device,
} from './sync/app.ts';
import { ACCOUNT_A, createSyncWorld, type SyncWorld } from './sync/routes.ts';
import { editorViewport } from './support/editor.ts';
import { fingerPinch } from './support/fingers.ts';
import { trashEntry } from './support/library.ts';
import { expect, test, waitForAppReady, type BrowserContext, type Page } from './support/test.ts';

/**
 * B11w [SYNC-3]: what the sync status shows and offers. Offline and back, the hour running out (silent renewal or
 * Reconnect), a quarantined file, the folder in Drive's trash, Drive full, push on hide, the moved-to-Trash toast and
 * the Library row while sync is off, against B11's FakeDrive and the fake Google in `e2e/sync/routes.ts`. Nothing
 * reaches Google. Service workers are blocked because `context.route` does not see their fetches; the sign-in spec
 * keeps the service worker on for its Cache Storage check.
 */

test.use({ serviceWorkers: 'block' });

/** A fresh world, the Library open and ACCOUNT_A signed in with nothing waiting. */
async function signedInWorld(
  page: Page,
  context: BrowserContext,
  baseURL: string | undefined,
): Promise<SyncWorld> {
  const world = await createSyncWorld({ origin: appOrigin(baseURL) });
  await world.connect(context);
  await openLibrary(page);
  await signIn(page);
  await expectSyncState(page, 'synced');
  return world;
}

function currentHash(page: Page): Promise<string> {
  return page.evaluate(
    () => (globalThis as unknown as { location: { hash: string } }).location.hash,
  );
}

interface Camera {
  readonly zoom: number;
  readonly topPt: number;
}

async function camera(page: Page): Promise<Camera | null> {
  return (await editorViewport(page)) ?? null;
}

/** Spreads two fingers on the canvas and returns the camera once the zoom has grown. */
async function zoomIn(page: Page): Promise<Camera> {
  const before = await camera(page);
  await fingerPinch(page.locator('.viewport'), {
    center: { x: 300, y: 360 },
    startDistance: 90,
    endDistance: 175,
  });
  await expect.poll(async () => (await camera(page))?.zoom ?? 0).toBeGreaterThan(before?.zoom ?? 0);
  const after = await camera(page);
  if (after === null) {
    throw new Error('The editor closed during the pinch.');
  }
  return after;
}

/** Arms `__nenBeforeSignIn` so a later `waitForFunction` can only pass in a document loaded after it. */
async function markDocument(page: Page): Promise<void> {
  await page.evaluate(() => {
    (globalThis as unknown as { __nenBeforeSignIn?: boolean }).__nenBeforeSignIn = true;
  });
}

/** Waits (across navigations) for a document that shows `route` with the given auth status. */
async function waitForRouteAndAuth(
  page: Page,
  route: string,
  status: 'verified' | 'reconnect',
  options: { readonly newDocument?: boolean } = {},
): Promise<void> {
  await page.waitForFunction(
    (expected) => {
      const g = globalThis as unknown as {
        location: { hash: string };
        __nenBeforeSignIn?: boolean;
        __nen?: { sync?: { authState(): { status: string } } };
      };
      return (
        (!expected.newDocument || g.__nenBeforeSignIn !== true) &&
        g.location.hash === expected.route &&
        g.__nen?.sync?.authState().status === expected.status
      );
    },
    { route, status, newDocument: options.newDocument ?? false },
    { timeout: 30_000 },
  );
}

/**
 * Event times for the hand-off note, relative to the first mark. Names only: never a URL (the landing URL carries
 * the token fragment).
 */
function createTimeline() {
  let start: number | null = null;
  const marks: string[] = [];
  return {
    mark(name: string): void {
      const now = Date.now();
      start ??= now;
      marks.push(`${name} +${String(now - start)} ms`);
    },
    text: (): string => marks.join('; '),
  };
}

/** Starts a cycle and polls the status until `done` holds (a problem may need more than one cycle to surface). */
async function syncUntil(
  page: Page,
  done: (view: Awaited<ReturnType<typeof syncView>>) => boolean,
  message: string,
  timeout = 30_000,
): Promise<void> {
  await expect
    .poll(
      async () => {
        await syncNow(page);
        return done(await syncView(page));
      },
      { timeout, message, intervals: [500, 1_000, 2_000] },
    )
    .toBe(true);
}

function problemCard(page: Page, id: string) {
  return page
    .getByRole('dialog', { name: 'Google Drive sync' })
    .locator(`[data-sync-problem="${id}"]`);
}

async function closeSyncPanel(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Google Drive sync' })).toHaveCount(0);
}

test.describe('offline and back', () => {
  test('goes offline with the count of saved changes, then syncs them when the network returns', async ({
    page,
    context,
    baseURL,
    errorGuard,
  }) => {
    // A request in flight when the network drops fails in the console.
    errorGuard.allowConsoleError(EXPECTED_OFFLINE_ERRORS);
    const world = await signedInWorld(page, context, baseURL);

    await context.setOffline(true);
    await expectSyncState(page, 'offline');
    await expect(liveRegion(page)).toContainText('Offline.');
    await expect(syncIndicator(page)).toHaveAttribute('aria-label', 'Offline, sync details');

    const offline = await seedNotebook(page, 'Offline notes');
    await expect(syncIndicator(page)).toHaveAttribute(
      'aria-label',
      /^Offline · (?:1 change|\d+ changes) saved on this iPad, sync details$/,
    );
    expect((await syncView(page)).status.pendingChanges).toBeGreaterThan(0);
    expect(world.docFiles(ACCOUNT_A, `nb:${offline.notebookId}`)).toEqual([]);

    await context.setOffline(false);
    await expectSyncState(page, 'synced');
    await expect(syncIndicator(page)).toHaveAttribute('aria-label', 'Synced, sync details');
    await expectOnDrive(world, ACCOUNT_A, `nb:${offline.notebookId}`);
    await expect(liveRegion(page)).not.toContainText('Sync needs attention');
    expect(world.escaped).toEqual([]);
    // T9a: a chunk that failed to load while offline is not a new version, so no another-tab banner.
    await expect(page.locator('[data-safety-banner="anotherTab"]')).toHaveCount(0);
  });
});

/**
 * WebKit logs a load that a navigation cancels as a JavaScript error, which Playwright reports as a `pageerror`:
 * "Cannot load <url> due to access control checks." Both tests below leave the page (a reload, then the trip to Google
 * and back). As the page hides, the scheduler runs its pending waits at once, so the search client can start its
 * lazy runtime chunk just before the navigation cancels it, and a token request can still be in flight. The old page
 * is gone by then and each test checks what the new page does, so only these two cancelled loads are allowed
 * (train 10 CI; docs/KNOWN_ISSUES.md).
 */
const NAVIGATION_CANCELLED_LOAD =
  /^(?:Cannot load http: \/+localhost:\d+\/(?:\S+\/)?assets\/[\w.-]+\.js|Fetch API cannot load https: \/+oauth2\.googleapis\.com\/token) due to access control checks\.$/;

test.describe('the hour runs out', () => {
  test.beforeEach(({ errorGuard }) => {
    errorGuard.allowPageError(NAVIGATION_CANCELLED_LOAD);
  });

  test('renews silently at the next start and comes back to the same page and zoom', async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    const world = await signedInWorld(page, context, baseURL);
    const sketches = await seedNotebook(page, 'Field sketches', { pages: 3 });
    await syncNow(page);
    await expectOnDrive(world, ACCOUNT_A, `nb:${sketches.notebookId}`);
    const route = await openInEditor(page, sketches.notebookId);
    const zoomed = await zoomIn(page);

    expect(await expireToken(page)).toBe(true);
    await expectSyncState(page, 'reconnect');
    // Work that waits for the renewed token.
    const expedition = await seedNotebook(page, 'Expedition log');
    expect(world.authorizeLog).toHaveLength(1);

    const timeline = createTimeline();
    let authorizing = false;
    let landed = false;
    page.on('request', (request) => {
      if (
        !authorizing &&
        request.isNavigationRequest() &&
        request.url().startsWith('https://accounts.google.com/')
      ) {
        authorizing = true;
        timeline.mark('authorize (prompt=none) requested');
      }
    });
    page.on('framenavigated', (frame) => {
      if (
        authorizing &&
        !landed &&
        frame === page.mainFrame() &&
        new URL(frame.url()).origin === world.origin
      ) {
        landed = true;
        timeline.mark('back on the app');
      }
    });

    timeline.mark('reload');
    await page.reload({ waitUntil: 'commit' });
    await waitForRouteAndAuth(page, route, 'verified');
    timeline.mark('token verified');
    await waitForAppReady(page);
    await waitForEditor(page);
    await expect.poll(async () => (await camera(page))?.zoom ?? 0).toBeCloseTo(zoomed.zoom, 2);
    expect((await camera(page))?.topPt ?? Number.NaN).toBeCloseTo(zoomed.topPt, 0);
    timeline.mark('editor restored (same page and zoom)');
    await expectSyncState(page, 'synced');
    await expectOnDrive(world, ACCOUNT_A, `nb:${expedition.notebookId}`);
    timeline.mark('synced');

    expect(landed).toBe(true);
    const silent = world.authorizeLog.filter((url) => url.searchParams.get('prompt') === 'none');
    expect(silent).toHaveLength(1);
    expect(silent.at(0)?.searchParams.get('login_hint')).toBe(ACCOUNT_A.email);
    expect(world.tokens.map((issued) => issued.silent)).toEqual([false, true]);
    expect(await currentHash(page)).toBe(route);
    const secrets = world.tokens.map((issued) => issued.token);
    expect(leakingSurfaces(await tokenSurfaces(page), secrets)).toEqual([]);
    testInfo.annotations.push({ type: 'renewal timeline', description: timeline.text() });
    expect(world.escaped).toEqual([]);
  });

  test('shows Reconnect when Google wants the user, and Reconnect comes back to the same page', async ({
    page,
    context,
    baseURL,
  }) => {
    const world = await signedInWorld(page, context, baseURL);
    const sketches = await seedNotebook(page, 'Field sketches', { pages: 3 });
    await syncNow(page);
    await expectOnDrive(world, ACCOUNT_A, `nb:${sketches.notebookId}`);
    const route = await openInEditor(page, sketches.notebookId);

    expect(await expireToken(page)).toBe(true);
    await expectSyncState(page, 'reconnect');
    const expedition = await seedNotebook(page, 'Expedition log');
    world.silent = 'login_required';

    let authorizing = false;
    let landed = false;
    page.on('request', (request) => {
      if (
        request.isNavigationRequest() &&
        request.url().startsWith('https://accounts.google.com/')
      ) {
        authorizing = true;
      }
    });
    page.on('framenavigated', (frame) => {
      if (
        authorizing &&
        frame === page.mainFrame() &&
        new URL(frame.url()).origin === world.origin
      ) {
        landed = true;
      }
    });
    await page.reload({ waitUntil: 'commit' });
    await expect
      .poll(() => landed, { timeout: 30_000, message: 'back from the silent attempt' })
      .toBe(true);
    await waitForRouteAndAuth(page, route, 'reconnect');
    await waitForAppReady(page);
    await waitForEditor(page);

    const silent = world.authorizeLog.filter((url) => url.searchParams.get('prompt') === 'none');
    expect(silent).toHaveLength(1);
    expect(silent.at(0)?.searchParams.get('login_hint')).toBe(ACCOUNT_A.email);
    expect(world.tokens).toHaveLength(1);
    expect((await syncView(page)).state).toBe('reconnect');

    const reconnect = reconnectControl(page);
    await expect(reconnect).toBeVisible();
    await markDocument(page);
    await reconnect.click();
    await waitForRouteAndAuth(page, route, 'verified', { newDocument: true });
    await waitForAppReady(page);
    await waitForEditor(page);

    const interactive = world.authorizeLog.at(-1)?.searchParams;
    expect(interactive?.get('login_hint')).toBe(ACCOUNT_A.email);
    expect(interactive?.get('prompt')).toBeNull();
    expect(
      world.authorizeLog.filter((url) => url.searchParams.get('prompt') === 'none'),
    ).toHaveLength(1);
    expect(world.tokens.map((issued) => issued.silent)).toEqual([false, false]);
    await expectSyncState(page, 'synced');
    await expectOnDrive(world, ACCOUNT_A, `nb:${expedition.notebookId}`);
    expect(await currentHash(page)).toBe(route);
    expect(world.escaped).toEqual([]);
  });
});

test.describe('problems on Drive', () => {
  let other: Device | null = null;
  test.afterEach(async () => {
    await other?.context.close();
    other = null;
  });

  test('a corrupt file is quarantined: card badge, popover row and editor banner, and sync stays healthy', async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    test.slow();
    const world = await signedInWorld(page, context, baseURL);
    const notes = await seedNotebook(page, 'Field notes');
    const pageId = notes.pageIds.at(0);
    if (pageId === undefined) {
      throw new Error('The seeded notebook has no page.');
    }
    const pageDoc = `pg:${pageId}`;
    await syncNow(page);
    await expectOnDrive(world, ACCOUNT_A, pageDoc);
    await expectSyncState(page, 'synced');

    other = await newDevice(browser, world, [EXPECTED_HTTP_ERRORS, EXPECTED_OFFLINE_ERRORS]);
    const device = other;
    await openLibrary(device.page);
    await signIn(device.page);
    await expectTitles(device.page, ['Field notes']);
    await expectSyncState(device.page, 'synced');

    // The second iPad stays offline while the first uploads new ink, so it cannot fetch the file before it is
    // corrupted.
    await device.context.setOffline(true);
    await expectSyncState(device.page, 'offline');
    const known = new Set(world.docFiles(ACCOUNT_A, pageDoc).map((file) => file.id));
    await addStrokes(page, { notebookId: notes.notebookId, pageId }, 3);
    await syncNow(page);
    await expect
      .poll(() => world.docFiles(ACCOUNT_A, pageDoc).filter((file) => !known.has(file.id)).length, {
        timeout: 30_000,
        message: 'the new ink on Drive',
      })
      .toBeGreaterThan(0);
    for (const file of world.docFiles(ACCOUNT_A, pageDoc)) {
      if (!known.has(file.id)) {
        world.drive.injectFault({
          route: 'getMedia',
          fileId: file.id,
          fault: 'alter',
          times: Number.POSITIVE_INFINITY,
        });
      }
    }

    await device.context.setOffline(false);
    // Three re-downloads with backoff (§7.3) before the file is quarantined.
    await syncUntil(
      device.page,
      (view) =>
        view.status.problems.some(
          (problem) => problem.notebookId === notes.notebookId && problem.code === 'quarantined',
        ),
      'the page is quarantined',
      60_000,
    );
    const view = await syncView(device.page);
    expect(view.state).not.toBe('error');
    expect(view.status.problem).toBeNull();

    const title = 'Part of "Field notes" couldn\'t sync cleanly';
    await notebookCard(device.page, 'Field notes')
      .getByRole('button', { name: 'Sync issue', exact: true })
      .click();
    const popover = device.page.getByRole('dialog', { name: title });
    await expect(popover).toBeVisible();
    await expect(popover).toContainText(
      'Nothing on this iPad was lost. NotEnoughNotes will retry automatically.',
    );
    await expect(popover.getByRole('button', { name: 'Retry now' })).toBeVisible();
    await device.page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);

    // T9a: the another-tab banner would cover the header sync control; fail here rather than time out below.
    await expect(device.page.locator('[data-safety-banner="anotherTab"]')).toHaveCount(0);
    await openSyncPanel(device.page);
    const row = problemCard(device.page, `notebook:quarantined:${notes.notebookId}`);
    await expect(row).toBeVisible();
    await expect(row).toContainText(title);
    await closeSyncPanel(device.page);

    await openInEditor(device.page, notes.notebookId);
    const banner = device.page.getByRole('region', { name: title });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Retry now' })).toBeVisible();
    expect((await syncView(device.page)).state).not.toBe('error');

    expect(device.errors()).toEqual([]);
    expect(world.escaped).toEqual([]);
  });

  test('the folder in Drive’s trash offers Restore it and Use a new folder, and both resume sync', async ({
    page,
    context,
    baseURL,
    errorGuard,
  }) => {
    test.slow();
    errorGuard.allowConsoleError(EXPECTED_HTTP_ERRORS);
    const world = await signedInWorld(page, context, baseURL);
    const plans = await seedNotebook(page, 'Garden plans');
    await syncNow(page);
    await expectOnDrive(world, ACCOUNT_A, `nb:${plans.notebookId}`);
    await expectSyncState(page, 'synced');
    const firstRoot = world.rootFolder(ACCOUNT_A);
    if (firstRoot === null) {
      throw new Error('Signing in created no root folder.');
    }

    world.drive.adminTrash(ACCOUNT_A.sub, firstRoot.id, true);
    await syncUntil(
      page,
      (view) => view.state === 'error' && view.status.problem?.code === 'sync.folderTrashed',
      'the folder-trashed problem',
    );
    await expect(liveRegion(page)).toContainText(
      'Sync needs attention. Open sync details for actions.',
    );
    await openSyncPanel(page);
    const trashed = problemCard(page, 'engine:sync.folderTrashed');
    await expect(trashed).toContainText("Your NotEnoughNotes folder is in Google Drive's trash");
    await expect(trashed.getByRole('button', { name: 'Use a new folder' })).toBeVisible();
    await trashed.getByRole('button', { name: 'Restore it' }).click();
    await expectSyncState(page, 'synced');
    expect(world.rootFolder(ACCOUNT_A)).toMatchObject({ id: firstRoot.id, trashed: false });
    await expect(trashed).toHaveCount(0);
    await closeSyncPanel(page);

    world.drive.adminTrash(ACCOUNT_A.sub, firstRoot.id, true);
    await syncUntil(
      page,
      (view) => view.state === 'error' && view.status.problem?.code === 'sync.folderTrashed',
      'the folder-trashed problem again',
    );
    await openSyncPanel(page);
    await trashed.getByRole('button', { name: 'Use a new folder' }).click();
    await expectSyncState(page, 'synced');
    const secondRoot = world.rootFolder(ACCOUNT_A);
    expect(secondRoot?.id).not.toBe(firstRoot.id);
    expect(secondRoot?.trashed).toBe(false);
    // Only files outside the trashed folder count: the notebook was written again into the new one.
    await expectOnDrive(world, ACCOUNT_A, `nb:${plans.notebookId}`);
    for (const id of plans.pageIds) {
      await expectOnDrive(world, ACCOUNT_A, `pg:${id}`);
    }
    await closeSyncPanel(page);
    expect(world.escaped).toEqual([]);
  });

  test('Drive full links to Google storage and Try again resumes once there is space', async ({
    page,
    context,
    baseURL,
    errorGuard,
  }) => {
    errorGuard.allowConsoleError(EXPECTED_HTTP_ERRORS);
    const world = await signedInWorld(page, context, baseURL);
    world.drive.setQuota(ACCOUNT_A.sub, 0);
    const scans = await seedNotebook(page, 'Scanned receipts');
    await syncUntil(
      page,
      (view) => view.state === 'error' && view.status.problem?.code === 'sync.driveFull',
      'the Drive-full problem',
    );
    expect(world.docFiles(ACCOUNT_A, `nb:${scans.notebookId}`)).toEqual([]);

    await openSyncPanel(page);
    const full = problemCard(page, 'engine:sync.driveFull');
    await expect(full).toContainText('Your Google Drive is full');
    const manage = full.getByRole('link', { name: 'Manage Google Drive storage' });
    await expect(manage).toHaveAttribute('href', 'https://one.google.com/storage');
    await expect(manage).toHaveAttribute('target', '_blank');
    await expect(manage).toHaveAttribute('rel', /noopener/);

    world.drive.setQuota(ACCOUNT_A.sub, null);
    await full.getByRole('button', { name: 'Try again' }).click();
    await expectSyncState(page, 'synced');
    await expectOnDrive(world, ACCOUNT_A, `nb:${scans.notebookId}`);
    await expect(full).toHaveCount(0);
    await closeSyncPanel(page);
    expect(world.escaped).toEqual([]);
  });
});

test.describe('leaving and other devices', () => {
  let other: Device | null = null;
  test.afterEach(async () => {
    await other?.context.close();
    other = null;
  });

  test('pushes on hide without waiting for the debounce', async ({ page, context, baseURL }) => {
    const world = await signedInWorld(page, context, baseURL);
    const list = await seedNotebook(page, 'Packing list');
    await emitVisibility(page, 'hidden');
    // No syncNow: only the hidden push can upload this inside the poll.
    await expectOnDrive(world, ACCOUNT_A, `nb:${list.notebookId}`);
    await expect
      .poll(() => syncDiagnostics(page), { message: 'the push-on-hide result' })
      .toContain('app:app.pushOnHide.pushed');
    await emitVisibility(page, 'visible');
    await syncUntilSynced(page);
    expect(world.escaped).toEqual([]);
  });

  test('a notebook moved to Trash on another iPad shows a toast whose Restore brings it back everywhere', async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    // The toast is for the iPad where the notebook was last edited (ADR-0004 §10: a local edit within 7 days), so
    // this iPad writes it and the second one moves it to Trash.
    const world = await signedInWorld(page, context, baseURL);
    const recipes = await seedNotebook(page, 'Recipes');
    await syncNow(page);
    await expectOnDrive(world, ACCOUNT_A, `nb:${recipes.notebookId}`);
    await expectSyncState(page, 'synced');

    other = await newDevice(browser, world);
    const device = other;
    await openLibrary(device.page);
    await signIn(device.page);
    await expectTitles(device.page, ['Recipes']);
    await expect(notebookCard(device.page, 'Recipes')).toBeVisible();

    await trashEntry(device.page, { kind: 'notebook', id: recipes.notebookId });
    await expect(notebookCard(device.page, 'Recipes')).toHaveCount(0);
    await syncUntilSynced(device.page);

    const toast = page
      .getByTestId('nen-toast-pill')
      .filter({ hasText: 'Recipes was moved to Trash on another device' });
    await expect
      .poll(
        async () => {
          await syncNow(page);
          return toast.count();
        },
        { timeout: 30_000, intervals: [500, 1_000, 2_000], message: 'the moved-to-Trash toast' },
      )
      .toBe(1);
    await expect(notebookCard(page, 'Recipes')).toHaveCount(0);
    await toast.getByRole('button', { name: 'Restore' }).click();
    await expect(notebookCard(page, 'Recipes')).toBeVisible();
    await syncUntilSynced(page);

    await expect
      .poll(
        async () => {
          await syncNow(device.page);
          return notebookCard(device.page, 'Recipes').count();
        },
        {
          timeout: 30_000,
          intervals: [500, 1_000, 2_000],
          message: 'Recipes back on the second iPad',
        },
      )
      .toBe(1);
    await expectSyncState(device.page, 'synced');
    // The iPad that moved it to Trash gets no toast of its own.
    await expect(
      device.page.getByTestId('nen-toast-pill').filter({ hasText: 'was moved to Trash' }),
    ).toHaveCount(0);
    expect(device.errors()).toEqual([]);
    expect(world.escaped).toEqual([]);
  });
});

test.describe('sync off', () => {
  test('the Library shows only the quiet Turn on sync row', async ({ page, context, baseURL }) => {
    const world = await createSyncWorld({ origin: appOrigin(baseURL) });
    await world.connect(context);
    await openLibrary(page);
    expect((await syncView(page)).state).toBe('off');
    await expect(page.getByRole('button', { name: 'Restore from Google Drive' })).toBeVisible();
    await ensureSidebar(page);
    await expect(page.getByRole('button', { name: 'Turn on sync' })).toBeVisible();
    await expect(page.locator('button[data-sync-state]')).toHaveCount(0);
    expect(world.authorizeLog).toEqual([]);
    expect(world.escaped).toEqual([]);
  });

  test('without a client id no sign-in entry shows anywhere', async ({ page }) => {
    await page.addInitScript(() => {
      (globalThis as unknown as { __nenE2eClientId?: string | null }).__nenE2eClientId = null;
    });
    await page.goto('./');
    await waitForAppReady(page);
    await ensureSidebar(page);
    await expect(page.getByRole('navigation').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Turn on sync' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Restore from Google Drive' })).toHaveCount(0);
    await expect(page.locator('button[data-sync-state]')).toHaveCount(0);
  });
});
