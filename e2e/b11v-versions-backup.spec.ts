import fs from 'node:fs';
import { unzipSync } from 'fflate';
import { expectNoAxeViolations } from './support/axe.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { shot } from './support/shot.ts';
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
} from './support/test.ts';
import {
  appOrigin,
  expectSyncState,
  openLibrary,
  openSyncPanel,
  seedNotebook,
  signIn,
  syncUntilSynced,
} from './sync/app.ts';
import { createSyncWorld, type SyncWorld } from './sync/routes.ts';

/**
 * B11v [SYNC-4][SYNC-5]: version history and library backups in the app. Restore as copy from the sync popover's
 * Version history (a version on this iPad and one on Google Drive), Export backup from the popover footer, the backup
 * imported again through the Library's New menu without a duplicate id, a damaged backup refused with the library
 * unchanged, every popover label inside its pill, axe on the sheet and the popover in light and dark, and one @layout
 * pass at 320 pt. Google and Drive are the fakes in `e2e/sync/routes.ts`; service workers are blocked so the routes
 * see every request.
 */

test.use({ serviceWorkers: 'block' });

interface SnapshotNotebook {
  readonly notebookId: string;
  readonly title: string;
  readonly pages: readonly { readonly pageId: string; readonly strokeIds: readonly string[] }[];
}

/** What this spec reads from `window.__nen` (B11v's members are in `src/app/sync/versions/e2e.ts`). */
interface VersionsWindow {
  readonly __nen?: {
    readonly sync?: {
      createLocalVersion?(notebookId: string): Promise<{ readonly versionId: string } | null>;
      createDriveVersion?(
        notebookId: string,
      ): Promise<{ readonly status: 'created' | 'notReady'; readonly reason?: string }>;
    };
    readonly services?: {
      snapshot(): Promise<{ readonly notebooks: readonly SnapshotNotebook[] }>;
    };
  };
}

const BACKUP_NAME = /^NotEnoughNotes-Backup-\d{4}-\d{2}-\d{2}\.nenbackup$/;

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

/** Every notebook in the local library, as the services hook reads it. */
async function libraryNotebooks(page: Page): Promise<readonly SnapshotNotebook[]> {
  return page.evaluate(async () => {
    const services = (globalThis as unknown as VersionsWindow).__nen?.services;
    if (services === undefined) {
      throw new Error('Missing __nen.services');
    }
    return (await services.snapshot()).notebooks;
  });
}

function sortedTitles(notebooks: readonly SnapshotNotebook[]): readonly string[] {
  return notebooks.map((notebook) => notebook.title).sort();
}

function strokeCount(notebook: SnapshotNotebook): number {
  return notebook.pages.reduce((sum, page) => sum + page.strokeIds.length, 0);
}

/** Every notebook id and every page id in the library is unique. */
function expectUniqueIds(notebooks: readonly SnapshotNotebook[]): void {
  const notebookIds = notebooks.map((notebook) => notebook.notebookId);
  const pageIds = notebooks.flatMap((notebook) => notebook.pages.map((page) => page.pageId));
  expect(new Set(notebookIds).size, 'unique notebook ids').toBe(notebookIds.length);
  expect(new Set(pageIds).size, 'unique page ids').toBe(pageIds.length);
}

/** Takes a version of the notebook on this iPad now (the hook skips the edit and interval rules). */
async function createLocalVersion(page: Page, notebookId: string): Promise<void> {
  await page.waitForFunction(
    () =>
      typeof (globalThis as unknown as VersionsWindow).__nen?.sync?.createLocalVersion ===
      'function',
  );
  const version = await page.evaluate(async (id) => {
    const sync = (globalThis as unknown as VersionsWindow).__nen?.sync;
    if (sync?.createLocalVersion === undefined) {
      throw new Error('Missing __nen.sync.createLocalVersion');
    }
    return sync.createLocalVersion(id);
  }, notebookId);
  expect(version, 'a version on this iPad').not.toBeNull();
}

/** Asks for a Drive version at the next version step until one is written (a busy cycle answers notReady). */
async function createDriveVersion(page: Page, notebookId: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async (id) => {
          const sync = (globalThis as unknown as VersionsWindow).__nen?.sync;
          if (sync?.createDriveVersion === undefined) {
            throw new Error('Missing __nen.sync.createDriveVersion');
          }
          const result = await sync.createDriveVersion(id);
          return result.status === 'created' ? 'created' : `notReady:${result.reason ?? ''}`;
        }, notebookId),
      { timeout: 60_000, intervals: [500, 1_000, 2_000] },
    )
    .toBe('created');
}

function currentHash(page: Page): Promise<string> {
  return page.evaluate(
    () => (globalThis as unknown as { location: { hash: string } }).location.hash,
  );
}

function syncPanel(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Google Drive sync' });
}

interface PanelRect {
  readonly left: number;
  readonly right: number;
}

/** The parts of a DOM element and of `document` that the label check below reads in the page. */
interface PanelElement {
  readonly textContent: string | null;
  getBoundingClientRect(): PanelRect;
}

interface PanelDocument {
  createRange(): {
    selectNodeContents(node: PanelElement): void;
    getBoundingClientRect(): PanelRect;
  };
}

/**
 * Every pill in the open sync popover lies inside the popover, and every label inside its pill: the popover is at most
 * 320 pt wide, and three pills in one footer line cut "Version history" and "Export backup" short.
 */
async function expectPanelLabelsFit(page: Page): Promise<void> {
  await settleTransitions(page);
  const box = await syncPanel(page).boundingBox();
  expect(box, 'the sync popover box').not.toBeNull();
  const edges: PanelRect = { left: box?.x ?? 0, right: (box?.x ?? 0) + (box?.width ?? 0) };
  const cut = await syncPanel(page)
    .getByRole('button')
    .evaluateAll((raws, panel) => {
      const doc = (globalThis as unknown as { document: PanelDocument }).document;
      const misfits: string[] = [];
      for (const raw of raws) {
        const button = raw as unknown as PanelElement;
        const pill = button.getBoundingClientRect();
        const range = doc.createRange();
        range.selectNodeContents(button);
        const label = range.getBoundingClientRect();
        if (
          pill.left < panel.left - 0.5 ||
          pill.right > panel.right + 0.5 ||
          label.left < pill.left - 0.5 ||
          label.right > pill.right + 0.5
        ) {
          misfits.push(button.textContent ?? '');
        }
      }
      return misfits;
    }, edges);
  expect(cut, 'sync popover buttons cut short').toEqual([]);
}

function versionSheet(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Version history' });
}

function toast(page: Page): Locator {
  return page.getByTestId('nen-toast-pill');
}

/** Sync popover → Version history, with `title` chosen in the sheet's notebook selector. */
async function openVersionHistory(page: Page, title: string): Promise<Locator> {
  await openSyncPanel(page);
  await expectPanelLabelsFit(page);
  await syncPanel(page).getByRole('button', { name: 'Version history' }).click();
  await expect(syncPanel(page)).toHaveCount(0);
  const sheet = versionSheet(page);
  await expect(sheet).toBeVisible();
  await sheet.getByLabel('Notebook').selectOption({ label: title });
  return sheet;
}

function versionRows(sheet: Locator, section: 'local' | 'drive'): Locator {
  return sheet.locator(`[data-versions-section="${section}"] [data-version-row]`);
}

/** axe in light and dark (screenshots with `SHOTS=1`). */
async function checkLightAndDark(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, `${name}-light`);
  await setColorScheme(page, 'dark');
  await expectNoAxeViolations(page);
  await shot(page, testInfo, `${name}-dark`);
  await setColorScheme(page, 'light');
  await settleTransitions(page);
}

/** Library → New → Import .nen notebook, answering the file picker with `file`. */
async function importThroughLibrary(
  page: Page,
  file: { readonly name: string; readonly buffer: Buffer },
): Promise<void> {
  await page.getByRole('button', { name: 'New', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Import .nen notebook' }).click();
  await (
    await chooser
  ).setFiles({ name: file.name, mimeType: 'application/zip', buffer: file.buffer });
}

test.describe('[SYNC-4] version history', () => {
  test('[SYNC-4] restores a version on this iPad and one on Google Drive as copies, from the sync popover', async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    await signedInWorld(page, context, baseURL);
    const { notebookId, pageIds } = await seedNotebook(page, 'Field notes', { pages: 2 });
    await createLocalVersion(page, notebookId);
    await syncUntilSynced(page);
    await createDriveVersion(page, notebookId);

    let sheet = await openVersionHistory(page, 'Field notes');
    await expect(versionRows(sheet, 'local')).toHaveCount(1);
    await expect(versionRows(sheet, 'drive')).toHaveCount(1);
    await checkLightAndDark(page, testInfo, 'version-history');

    // Online: the Drive version becomes a new notebook next to the original.
    await versionRows(sheet, 'drive').getByRole('button', { name: 'Restore as copy' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(toast(page)).toContainText(/^Restored as “Field notes \(restored .+\)”/);
    let notebooks = await libraryNotebooks(page);
    expect(notebooks).toHaveLength(2);

    // From this iPad: a second copy, then the toast's Open shows it in the editor.
    sheet = await openVersionHistory(page, 'Field notes');
    await versionRows(sheet, 'local').getByRole('button', { name: 'Restore as copy' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(toast(page)).toContainText(/^Restored as “Field notes \(restored .+\)”/);
    notebooks = await libraryNotebooks(page);
    expect(notebooks).toHaveLength(3);
    expectUniqueIds(notebooks);

    const original = notebooks.find((notebook) => notebook.notebookId === notebookId);
    expect(original?.title).toBe('Field notes');
    expect(original?.pages.map((p) => p.pageId)).toEqual(pageIds);
    const copies = notebooks.filter((notebook) => notebook.notebookId !== notebookId);
    for (const copy of copies) {
      expect(copy.title).toMatch(/^Field notes \(restored .+\)$/);
      expect(copy.pages).toHaveLength(2);
    }
    const shown = new Set(copies.map((copy) => copy.notebookId));
    await toast(page).getByRole('button', { name: 'Open' }).click();
    await expect
      .poll(async () => {
        const match = /^#\/n\/(.+)$/.exec(await currentHash(page));
        return match?.[1] !== undefined && shown.has(decodeURIComponent(match[1]));
      })
      .toBe(true);
  });
});

test.describe('[SYNC-5] library backups', () => {
  test('[SYNC-5] exports a backup from the popover, imports it into the library again and refuses a damaged one', async ({
    page,
    context,
    baseURL,
    errorGuard,
  }, testInfo) => {
    await signedInWorld(page, context, baseURL);
    await seedNotebook(page, 'Lecture notes', { pages: 2, strokesPerPage: 3 });
    await seedNotebook(page, 'Recipes', { pages: 1, strokesPerPage: 2 });
    const before = await libraryNotebooks(page);
    expect(sortedTitles(before)).toEqual(['Lecture notes', 'Recipes']);

    await openSyncPanel(page);
    const exportButton = syncPanel(page).getByRole('button', { name: 'Export backup' });
    await expect(exportButton).toBeVisible();
    await expectPanelLabelsFit(page);
    await checkLightAndDark(page, testInfo, 'sync-panel-export');
    const [download] = await Promise.all([page.waitForEvent('download'), exportButton.click()]);
    const filename = download.suggestedFilename();
    expect(filename).toMatch(BACKUP_NAME);
    await expect(toast(page)).toHaveText(new RegExp(`Saved ${filename.replaceAll('.', '\\.')}`));
    const path = await download.path();
    const buffer = fs.readFileSync(path);
    const manifestEntry = unzipSync(new Uint8Array(buffer))['manifest.json'];
    if (manifestEntry === undefined) {
      throw new Error('The backup has no manifest.json');
    }
    const manifest = JSON.parse(new TextDecoder().decode(manifestEntry)) as {
      readonly format: string;
      readonly docs: readonly { readonly docId: string }[];
    };
    expect(manifest.format).toBe('nenbackup');
    for (const notebook of before) {
      expect(manifest.docs.map((doc) => doc.docId)).toContain(`nb:${notebook.notebookId}`);
    }

    // Imported into the populated library: new notebooks with new ids, the originals untouched.
    await importThroughLibrary(page, { name: filename, buffer });
    await expect(toast(page)).toContainText('Imported 2 notebooks.');
    const after = await libraryNotebooks(page);
    expect(sortedTitles(after)).toEqual(['Lecture notes', 'Lecture notes', 'Recipes', 'Recipes']);
    expectUniqueIds(after);
    for (const notebook of before) {
      expect(after).toContainEqual(notebook);
      const copy = after.find(
        (other) => other.title === notebook.title && other.notebookId !== notebook.notebookId,
      );
      expect(copy, `the imported ${notebook.title}`).toBeDefined();
      if (copy !== undefined) {
        expect(copy.pages).toHaveLength(notebook.pages.length);
        expect(strokeCount(copy)).toBe(strokeCount(notebook));
      }
    }

    // A damaged backup (cut short): refused with the file named, and the library unchanged.
    errorGuard.allowConsoleError(/BackupImportError|Backup import failed/);
    const damaged = buffer.subarray(0, buffer.length - 1024);
    await importThroughLibrary(page, { name: 'Damaged.nenbackup', buffer: damaged });
    await expect(toast(page)).toContainText(
      'Couldn\'t import "Damaged.nenbackup" — the file appears damaged or unsupported.',
    );
    expect(await libraryNotebooks(page)).toEqual(after);
  });
});

test.describe('[SYNC-4] @layout version history at 320 pt', () => {
  test('[SYNC-4] @layout the version history sheet fits 320 pt with 44 pt restore targets', async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'webkit-slim', 'V11: one @layout pass, at 320 pt');
    await signedInWorld(page, context, baseURL);
    const { notebookId } = await seedNotebook(
      page,
      'A notebook with a long title for a narrow window',
      {
        pages: 1,
      },
    );
    await createLocalVersion(page, notebookId);
    await createLocalVersion(page, notebookId);

    const sheet = await openVersionHistory(
      page,
      'A notebook with a long title for a narrow window',
    );
    await expect(versionRows(sheet, 'local')).toHaveCount(2);
    await settleTransitions(page);
    const overflow = await page.evaluate(() => {
      const root = (
        globalThis as unknown as {
          document: { documentElement: { scrollWidth: number; clientWidth: number } };
        }
      ).document.documentElement;
      return root.scrollWidth - root.clientWidth;
    });
    expect(overflow, 'horizontal overflow at 320 pt').toBeLessThanOrEqual(0);
    for (const button of await sheet.getByRole('button', { name: 'Restore as copy' }).all()) {
      const box = await button.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= 320.5).toBe(true);
    }
    await expectGeometryPass(page);
    await checkLightAndDark(page, testInfo, 'version-history-320');
  });
});
