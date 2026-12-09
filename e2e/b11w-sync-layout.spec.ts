import { expectNoAxeViolations } from './support/axe.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test, type Locator, type Page, type TestInfo } from './support/test.ts';
import {
  appOrigin,
  connectFromSheet,
  ensureSidebar,
  EXPECTED_OFFLINE_ERRORS,
  expectOnDrive,
  expectSyncState,
  expireToken,
  openInEditor,
  openLibrary,
  openTurnOnSync,
  reconnectControl,
  seedNotebook,
  signIn,
  syncNow,
} from './sync/app.ts';
import { ACCOUNT_A, createSyncWorld, type SyncWorld } from './sync/routes.ts';

/**
 * B11w [SYNC-3] @layout: the sync status control at every width of the matrix, in B9's Library (sidebar row, header
 * chip or icon) and U1's editor DocumentPill (chip or icon, or the compact More sheet's row), with the popover it
 * opens, the Turn on sync row and DriveConnectSheet. Each state passes the R10 geometry gate and axe in light and
 * dark. Google and Drive are the fakes in `e2e/sync/routes.ts`; service workers are blocked so the routes see every
 * request.
 */

test.use({ serviceWorkers: 'block' });

type LibraryPresentation = 'moreRow' | 'chipFull' | 'icon';
type PillPresentation = 'chipFull' | 'chipShort' | 'icon';

/**
 * B9's Library (`src/app/library/index.tsx`): the sidebar row where the sidebar is pinned (1024 pt and wider), the
 * header chip from 744 pt, the header icon below.
 */
function libraryPresentation(width: number): LibraryPresentation {
  if (width >= 1024) {
    return 'moreRow';
  }
  return width >= 744 ? 'chipFull' : 'icon';
}

/**
 * U1's DocumentPill (`overflowFor`, Amendment 4): the full chip from 1366 pt, the short chip from 912, the icon from
 * 507; below 507 the status is the first row of the More sheet (`null`).
 */
function pillPresentation(width: number): PillPresentation | null {
  if (width >= 1366) {
    return 'chipFull';
  }
  if (width >= 912) {
    return 'chipShort';
  }
  return width >= 507 ? 'icon' : null;
}

function viewportWidth(page: Page): number {
  const size = page.viewportSize();
  if (size === null) {
    throw new Error('playwright.config.ts gives every project a viewport.');
  }
  return size.width;
}

/** The sync status controls a user can see now (a closed drawer shows none). */
function visibleIndicators(page: Page): Locator {
  return page.locator('button[data-sync-state]').filter({ visible: true });
}

function syncPanel(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Google Drive sync' });
}

/** B9's overlay sidebar below 1024 pt. */
function libraryDrawer(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Library navigation' });
}

/** Wholly inside the viewport and, for a control, at least 44 × 44 pt. */
async function expectOnScreen(
  page: Page,
  target: Locator,
  options: { readonly control: boolean },
): Promise<void> {
  const box = await target.boundingBox();
  const size = page.viewportSize();
  if (box === null || size === null) {
    throw new Error('The element has no box on screen.');
  }
  if (options.control) {
    expect(box.width, 'touch target width').toBeGreaterThanOrEqual(44);
    expect(box.height, 'touch target height').toBeGreaterThanOrEqual(44);
  }
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width + 0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height + 0.5);
}

/** The R10 geometry gate, then axe in light and dark (screenshots with `SHOTS=1`). */
async function checkLightAndDark(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await settleTransitions(page);
  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, `${name}-light`);
  await setColorScheme(page, 'dark');
  await expectNoAxeViolations(page);
  await shot(page, testInfo, `${name}-dark`);
  await setColorScheme(page, 'light');
  await settleTransitions(page);
}

/** Opens the popover from `control`, checks it, closes it with Escape and expects focus back on `control`. */
async function checkPanel(
  page: Page,
  control: Locator,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  await control.click();
  const panel = syncPanel(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByText('avery@example.com')).toBeVisible();
  await expectOnScreen(page, panel, { control: false });
  await checkLightAndDark(page, testInfo, name);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(control).toBeFocused();
}

async function connectedWorld(page: Page, baseURL: string | undefined): Promise<SyncWorld> {
  const world = await createSyncWorld({ origin: appOrigin(baseURL) });
  await world.connect(page.context());
  return world;
}

test.describe('[SYNC-3] @layout sync status in the Library', () => {
  test('[SYNC-3] @layout the Library sync control fits off, synced, offline and in Reconnect, light and dark', async ({
    page,
    context,
    baseURL,
    errorGuard,
  }, testInfo) => {
    // Requests in flight when the network drops fail in the console.
    errorGuard.allowConsoleError(EXPECTED_OFFLINE_ERRORS);
    const width = viewportWidth(page);
    const world = await connectedWorld(page, baseURL);
    await openLibrary(page);

    // Off: only the quiet Turn on sync row (in the drawer below 1024 pt), then DriveConnectSheet.
    await ensureSidebar(page);
    const turnOn = page.getByRole('button', { name: 'Turn on sync' });
    await expect(turnOn).toBeVisible();
    await expectOnScreen(page, turnOn, { control: true });
    await expect(visibleIndicators(page)).toHaveCount(0);
    await checkLightAndDark(page, testInfo, 'library-sync-off');
    await openTurnOnSync(page);
    const sheet = page.getByRole('dialog', { name: 'Sync with your Google Drive' });
    // Below 1024 pt the row sits in B9's drawer, which stacks above sheets: it closes before the sheet shows.
    await expect(libraryDrawer(page)).toHaveCount(0);
    await expectOnScreen(page, sheet, { control: false });
    await checkLightAndDark(page, testInfo, 'drive-connect-sheet');
    await connectFromSheet(page);
    await expectSyncState(page, 'synced');

    const indicator = visibleIndicators(page);
    await expect(indicator).toHaveCount(1);
    await expect(indicator).toHaveAttribute('data-sync-presentation', libraryPresentation(width));
    await expect(indicator).toHaveAttribute('aria-label', 'Synced, sync details');
    await expectOnScreen(page, indicator, { control: true });
    await checkLightAndDark(page, testInfo, 'library-synced');
    await checkPanel(page, indicator, testInfo, 'library-sync-panel');
    if (width < 1024) {
      // The drawer carries the same row: it closes the drawer and opens the details at the header control.
      await ensureSidebar(page);
      const row = libraryDrawer(page).locator('button[data-sync-state]');
      await expect(row).toHaveAttribute('data-sync-presentation', 'moreRow');
      await expectOnScreen(page, row, { control: true });
      await row.click();
      await expect(libraryDrawer(page)).toHaveCount(0);
      const panel = syncPanel(page);
      await expect(panel).toBeVisible();
      await expectOnScreen(page, panel, { control: false });
      await expectGeometryPass(page);
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
    }

    await context.setOffline(true);
    await expectSyncState(page, 'offline');
    await seedNotebook(page, 'Offline notes');
    await expect(indicator).toHaveAttribute(
      'aria-label',
      /^Offline · (?:1 change|\d+ changes) saved on this iPad, sync details$/,
    );
    await expectOnScreen(page, indicator, { control: true });
    await checkLightAndDark(page, testInfo, 'library-offline');
    // T9a: a chunk that failed to load while offline is not a new version, so no another-tab banner.
    await expect(page.locator('[data-safety-banner="anotherTab"]')).toHaveCount(0);
    await context.setOffline(false);
    await expectSyncState(page, 'synced');

    // The hour ran out. Header widths show U1's ReconnectChip (it signs in, so it is not pressed here); the sidebar
    // row keeps the indicator, which opens the details with the Reconnect card.
    expect(await expireToken(page)).toBe(true);
    await expectSyncState(page, 'reconnect');
    if (width >= 1024) {
      await expect(indicator).toHaveAttribute('data-sync-state', 'reconnect');
      await expectOnScreen(page, indicator, { control: true });
      await checkLightAndDark(page, testInfo, 'library-reconnect');
      await checkPanel(page, indicator, testInfo, 'library-sync-panel-reconnect');
    } else {
      const reconnect = reconnectControl(page);
      await expect(reconnect).toBeVisible();
      await expectOnScreen(page, reconnect, { control: true });
      await checkLightAndDark(page, testInfo, 'library-reconnect');
    }
    expect(world.escaped).toEqual([]);
  });
});

test.describe('[SYNC-3] @layout sync status in the editor', () => {
  test('[SYNC-3] @layout the editor sync chip (or compact More row) fits and opens the popover, light and dark', async ({
    page,
    baseURL,
  }, testInfo) => {
    const width = viewportWidth(page);
    const world = await connectedWorld(page, baseURL);
    await openLibrary(page);
    await signIn(page);
    const notes = await seedNotebook(page, 'Field sketches');
    await syncNow(page);
    await expectOnDrive(world, ACCOUNT_A, `nb:${notes.notebookId}`);
    await expectSyncState(page, 'synced');
    await openInEditor(page, notes.notebookId);

    const presentation = pillPresentation(width);
    const more = page.getByRole('button', { name: /^More options/ });
    const statusRow = page.locator('[data-more-status-row] button[data-sync-state]');
    if (presentation === null) {
      // Below 507 pt the DocumentPill has no chip; the More sheet's first row carries the status.
      await expect(visibleIndicators(page)).toHaveCount(0);
      await more.click();
      await expect(statusRow).toBeVisible();
      await expect(statusRow).toHaveAttribute('data-sync-presentation', 'moreRow');
      await expect(statusRow).toHaveAttribute('aria-label', 'Synced, sync details');
      await expectOnScreen(page, statusRow, { control: true });
      await checkLightAndDark(page, testInfo, 'editor-more-row');
      await statusRow.click();
      const panel = syncPanel(page);
      await expect(panel).toBeVisible();
      await expectOnScreen(page, panel, { control: false });
      await checkLightAndDark(page, testInfo, 'editor-sync-panel');
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
    } else {
      const chip = visibleIndicators(page);
      await expect(chip).toHaveCount(1);
      await expect(chip).toHaveAttribute('data-sync-presentation', presentation);
      await expect(chip).toHaveAttribute('aria-label', 'Synced, sync details');
      await expectOnScreen(page, chip, { control: true });
      await checkLightAndDark(page, testInfo, 'editor-synced');
      await checkPanel(page, chip, testInfo, 'editor-sync-panel');
    }

    // The hour ran out: U1's ReconnectChip in the pill, or the More button's badge and row below 507 pt.
    expect(await expireToken(page)).toBe(true);
    await expectSyncState(page, 'reconnect');
    if (presentation === null) {
      await expect(page.getByRole('button', { name: /^More options/ })).toHaveAccessibleName(
        /Reconnect Google Drive/,
      );
      if (!(await statusRow.isVisible())) {
        await more.click();
      }
      await expect(statusRow).toHaveAttribute('data-sync-state', 'reconnect');
      await expectOnScreen(page, statusRow, { control: true });
      await checkLightAndDark(page, testInfo, 'editor-more-row-reconnect');
    } else {
      const reconnect = reconnectControl(page);
      await expect(reconnect).toBeVisible();
      await expectOnScreen(page, reconnect, { control: true });
      await checkLightAndDark(page, testInfo, 'editor-reconnect');
    }
    expect(world.escaped).toEqual([]);
  });
});
