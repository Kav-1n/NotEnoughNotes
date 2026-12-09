import {
  appOrigin,
  connectFromSheet,
  EXPECTED_HTTP_ERRORS,
  expectOnDrive,
  expectSyncState,
  expectTitles,
  leakingSurfaces,
  liveRegion,
  newDevice,
  notebookCard,
  notebookTitles,
  openLibrary,
  openSyncPanel,
  seedNotebook,
  signIn,
  syncIndicator,
  syncNow,
  syncUntilSynced,
  syncView,
  tokenSurfaces,
  type Device,
} from './sync/app.ts';
import {
  ACCOUNT_A,
  ACCOUNT_B,
  createSyncWorld,
  DRIVE_SCOPE,
  E2E_CLIENT_ID,
} from './sync/routes.ts';
import { expect, test } from './support/test.ts';

/**
 * B11w [SYNC-2]: sign-in, two iPads converging, the first-run restore and the account switch (S7), against B11's
 * FakeDrive and a fake Google behind `context.route` (`e2e/sync/routes.ts`). Nothing reaches Google.
 */

test.describe('sign-in through the Library row', () => {
  // The service worker stays on here so Cache Storage is the real one when it is checked for tokens.
  test('signs in with the implicit token flow and leaves no token in the URL, history, console or caches', async ({
    page,
    context,
    baseURL,
  }) => {
    const world = await createSyncWorld({ origin: appOrigin(baseURL) });
    await world.connect(context);
    const consoleLines: string[] = [];
    page.on('console', (message) => {
      consoleLines.push(message.text());
    });
    const requestUrls: string[] = [];
    page.on('request', (request) => {
      requestUrls.push(request.url());
    });

    await openLibrary(page);
    expect((await syncView(page)).state).toBe('off');
    await signIn(page);

    expect(world.authorizeLog).toHaveLength(1);
    const params = world.authorizeLog.at(0)?.searchParams ?? new URLSearchParams();
    expect(params.get('client_id')).toBe(E2E_CLIENT_ID);
    expect(params.get('response_type')).toBe('token');
    expect(params.get('redirect_uri')).toBe(`${world.origin}/`);
    expect(params.get('prompt')).toBe('select_account');
    expect(params.get('login_hint')).toBeNull();
    expect(params.get('include_granted_scopes')).toBe('true');
    expect(params.get('scope')?.split(' ').sort()).toEqual([DRIVE_SCOPE, 'email', 'openid'].sort());
    expect(params.get('state')?.length ?? 0).toBeGreaterThanOrEqual(16);

    await expectSyncState(page, 'synced');
    await expect(syncIndicator(page)).toHaveAttribute('data-sync-state', 'synced');
    await expect(page.getByRole('button', { name: 'Synced, sync details' })).toBeVisible();
    expect((await syncView(page)).auth).toEqual({ status: 'verified', email: ACCOUNT_A.email });
    expect(world.rootFolder(ACCOUNT_A)).not.toBeNull();

    const secrets = world.tokens.map((issued) => issued.token);
    expect(secrets).toHaveLength(1);
    const surfaces = await tokenSurfaces(page);
    expect(surfaces.location).toBe(`${world.origin}/#/`);
    expect(leakingSurfaces(surfaces, secrets)).toEqual([]);
    const leakedLines = consoleLines.filter(
      (line) => line.includes('access_token') || secrets.some((secret) => line.includes(secret)),
    );
    expect(leakedLines).toHaveLength(0);
    // Only the landing navigation carries the fragment (Google puts it there); no request after it does.
    const landing = requestUrls.findIndex((url) => url.includes('access_token='));
    const later = requestUrls.slice(landing + 1);
    expect(later.filter((url) => secrets.some((secret) => url.includes(secret)))).toEqual([]);
    expect(world.escaped).toEqual([]);
  });
});

test.describe('two iPads, one account', () => {
  test.use({ serviceWorkers: 'block' });

  let other: Device | null = null;
  test.afterEach(async () => {
    await other?.context.close();
    other = null;
  });

  test('converge both ways', async ({ page, context, browser, baseURL }) => {
    const world = await createSyncWorld({ origin: appOrigin(baseURL) });
    await world.connect(context);
    await openLibrary(page);
    await signIn(page);
    const lecture = await seedNotebook(page, 'Lecture notes');
    await syncNow(page);
    await expectOnDrive(world, ACCOUNT_A, `nb:${lecture.notebookId}`);
    await expectSyncState(page, 'synced');

    other = await newDevice(browser, world);
    await openLibrary(other.page);
    await signIn(other.page);
    await expectTitles(other.page, ['Lecture notes']);
    await expect(notebookCard(other.page, 'Lecture notes')).toBeVisible();

    const lab = await seedNotebook(other.page, 'Lab results');
    await syncNow(other.page);
    await expectOnDrive(world, ACCOUNT_A, `nb:${lab.notebookId}`);
    await expectTitles(page, ['Lab results', 'Lecture notes']);
    await expect(notebookCard(page, 'Lab results')).toBeVisible();
    await syncUntilSynced(other.page);

    expect(other.errors()).toEqual([]);
    expect(world.escaped).toEqual([]);
  });

  test('an empty iPad restores from the first-run Restore from Google Drive', async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    const world = await createSyncWorld({ origin: appOrigin(baseURL) });
    await world.connect(context);
    await openLibrary(page);
    await signIn(page);
    const journal = await seedNotebook(page, 'Travel journal', { pages: 2 });
    await syncNow(page);
    await expectOnDrive(world, ACCOUNT_A, `nb:${journal.notebookId}`);
    for (const pageId of journal.pageIds) {
      await expectOnDrive(world, ACCOUNT_A, `pg:${pageId}`);
    }

    other = await newDevice(browser, world);
    await openLibrary(other.page);
    await other.page.getByRole('button', { name: 'Restore from Google Drive' }).click();
    await expect(
      other.page.getByRole('dialog', { name: 'Sync with your Google Drive' }),
    ).toBeVisible();
    await connectFromSheet(other.page);
    await expectTitles(other.page, ['Travel journal']);
    await expect(notebookCard(other.page, 'Travel journal')).toBeVisible();
    await expect(other.page.getByRole('button', { name: 'Restore from Google Drive' })).toHaveCount(
      0,
    );
    await expectSyncState(other.page, 'synced');
    expect(other.errors()).toEqual([]);
    expect(world.escaped).toEqual([]);
  });
});

test.describe('switching Google accounts (S7)', () => {
  test.use({ serviceWorkers: 'block' });

  test('asks before merging: Cancel keeps sync off and writes nothing, Merge syncs into the new account', async ({
    page,
    context,
    baseURL,
    errorGuard,
  }) => {
    // The revoked token's last requests may answer 401.
    errorGuard.allowConsoleError(EXPECTED_HTTP_ERRORS);
    const world = await createSyncWorld({ origin: appOrigin(baseURL) });
    await world.connect(context);
    await openLibrary(page);
    await signIn(page);
    const garden = await seedNotebook(page, 'Garden plans');
    await syncNow(page);
    await expectOnDrive(world, ACCOUNT_A, `nb:${garden.notebookId}`);
    await expectSyncState(page, 'synced');

    // B13 mounts B14's install coach mark in Settings → Sync & storage. Outside the installed app it floats over the
    // Sync card's buttons (a known issue), so this test turns it off first.
    await page.evaluate(async () => {
      const nen = (
        globalThis as unknown as {
          __nen: {
            services: {
              services: { device: { set(key: string, value: unknown): Promise<void> } };
            };
          };
        }
      ).__nen;
      await nen.services.services.device.set('pwa.installDismissed', true);
    });
    // With B13's Sync settings link registered, the popover links to Settings → Sync, which holds Sign out.
    await openSyncPanel(page);
    await page.getByRole('button', { name: 'Sync settings' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Sign out of Google Drive?' });
    await confirm.getByRole('button', { name: 'Sign out' }).click();
    await expectSyncState(page, 'off');
    await expect.poll(() => world.revoked).toEqual([world.tokens.at(0)?.token]);
    expect(await notebookTitles(page)).toEqual(['Garden plans']);
    // Back to the Library, whose sidebar holds Turn on sync.
    await page.getByTestId('settings-done').click();

    world.nextAccount = ACCOUNT_B;
    const merge = page.getByRole('alertdialog', { name: 'Switch Google account?' });
    await signIn(page, null);
    await expect(merge).toBeVisible();
    await expect(merge).toContainText(
      `Merge this iPad's notes into ${ACCOUNT_B.email}'s Google Drive?`,
    );
    expect(world.authorizeLog.at(-1)?.searchParams.get('prompt')).toBe('select_account');
    await merge.getByRole('button', { name: 'Cancel' }).click();
    await expect(liveRegion(page)).toContainText('Sync is off. Your notes stay on this iPad.');
    await expectSyncState(page, 'off');
    expect(await notebookTitles(page)).toEqual(['Garden plans']);
    expect(world.liveFiles(ACCOUNT_B)).toEqual([]);

    await signIn(page, null);
    await expect(merge).toBeVisible();
    await merge.getByRole('button', { name: 'Merge' }).click();
    await expect(liveRegion(page)).toContainText(
      `Syncing with ${ACCOUNT_B.email}'s Google Drive. Nothing was deleted.`,
    );
    await syncUntilSynced(page);
    expect((await syncView(page)).auth).toEqual({ status: 'verified', email: ACCOUNT_B.email });
    // Adopting re-seeds every local doc into the new account's folder as a snapshot.
    await expectOnDrive(world, ACCOUNT_B, `nb:${garden.notebookId}`);
    for (const pageId of garden.pageIds) {
      await expectOnDrive(world, ACCOUNT_B, `pg:${pageId}`);
    }
    // Nothing was deleted: the first account's Drive still holds the notebook.
    expect(world.docFiles(ACCOUNT_A, `nb:${garden.notebookId}`).length).toBeGreaterThan(0);
    expect(await notebookTitles(page)).toEqual(['Garden plans']);
    expect(world.escaped).toEqual([]);
  });
});
