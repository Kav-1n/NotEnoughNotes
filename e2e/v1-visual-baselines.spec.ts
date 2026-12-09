/**
 * V1 D4: Committed WebKit Visual Baselines (docs/task-specs/V1.md §4.3, R4).
 *
 * Update procedure (Nit 11, R7):
 *   1. Rebuild and regenerate changed Linux WebKit baselines through the shared server queue:
 *      /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" \
 *        -c 'timeout 2700 dbus-run-session -- sh -c "npm run build:e2e && npm run e2e:baselines:update -- --workers=2 && npm run e2e:baselines -- --workers=2"'
 *   2. Open and visually inspect every changed PNG; verify each file is < 250 KB and the full set
 *      is < 15 MB.
 *   3. Commit the updated PNGs in the same commit as the UI change that moved pixels.
 *
 * Each case is pinned to exactly one WebKit project (57 PNGs total: 45 webkit-landscape,
 * 4 webkit-portrait, 2 webkit-split, 6 webkit-slim). D3 automated craft/geometry/truncation gates
 * live in `e2e/v1-layout.spec.ts` so they run on both Chromium and WebKit.
 */
import {
  audioState,
  countRecChunks,
  installAudioTestMedia,
  startToolbarRecording,
} from './support/audio.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { expectImageCount, insertViaPicker, makeImage } from './support/images.ts';
import { createFolder, seedRealNotebook } from './support/library.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { invokeAction } from './support/selection.ts';
import {
  expect,
  test,
  waitForAppReady,
  type BrowserContext,
  type Locator,
  type Page,
} from './support/test.ts';
import { insertBoxAt, selectTextTool } from './support/text.ts';
import {
  appOrigin,
  EXPECTED_HTTP_ERRORS,
  expectOnDrive,
  expectSyncState,
  expireToken,
  openLibrary,
  openSyncPanel,
  seedNotebook as seedSyncNotebook,
  signIn,
  syncNow,
  syncView,
} from './sync/app.ts';
import { ACCOUNT_A, createSyncWorld, type SyncWorld } from './sync/routes.ts';

/** Deterministic wall-clock timestamp for V1 D4 visual baselines (docs/task-specs/V1.md §4.2). */
const BASELINE_FIXED_TIME = new Date('2026-12-06T14:30:00Z');
const BASELINE_FIXED_MS = BASELINE_FIXED_TIME.getTime();

interface SeedHooks {
  readonly __nen: {
    readonly services: {
      readonly services: {
        readonly docStore: { flush(): Promise<void> };
        readonly device: { set(key: string, value: unknown): Promise<void> };
        readonly library: {
          readonly doc: { transact(fn: () => void, origin: string): void };
          readonly accessor: {
            readonly notebooks: {
              create(input: object, origin: string): { readonly id: string };
              update(id: string, patch: object, origin: string): unknown;
            };
            readonly tags: { create(input: object): { readonly id: string } };
            trash(target: string | { kind: string; id: string }, origin: string): void;
          };
        };
      };
    };
  };
}

async function enterFocusMode(page: Page): Promise<void> {
  const focusBtn = page.getByRole('button', { name: 'Focus mode', exact: true }).first();
  if (await focusBtn.isVisible()) {
    await focusBtn.click();
    return;
  }
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Focus mode' }).click();
}

async function selectMoreItem(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name }).click();
  await settleTransitions(page);
}

/** Freezes `Date.now()` / `new Date()` while keeping timers and rAF running for WebKit stability. */
async function freezeBaselineClock(page: Page): Promise<void> {
  await page.clock.setFixedTime(BASELINE_FIXED_TIME);
}

/** Blurs the active element so non-focus-ring baseline shots never carry an unintended focus ring. */
async function blurActiveElement(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { activeElement?: { blur?: () => void } | null };
    };
    g.document.activeElement?.blur?.();
  });
}

/**
 * Waits for web fonts, all running finite CSS/Web animations (`V1.md:486`), and two rAF frames
 * before taking a deterministic visual baseline screenshot.
 */
async function settleForBaseline(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const g = globalThis as unknown as {
      document: {
        fonts?: { readonly ready: Promise<unknown> };
        getAnimations?: () => readonly { readonly finished: Promise<unknown> }[];
      };
    };
    if (g.document.fonts) {
      await g.document.fonts.ready;
    }
    if (typeof g.document.getAnimations === 'function') {
      const finite = g.document
        .getAnimations()
        .filter((a) => {
          const effect = (
            a as unknown as {
              effect?: { getComputedTiming?: () => { iterations?: number } } | null;
            }
          ).effect;
          const iterations = effect?.getComputedTiming?.().iterations;
          return iterations !== Number.POSITIVE_INFINITY;
        })
        .map((a) => a.finished);
      await Promise.allSettled(finite);
    }
  });
  await settleTransitions(page);
}

/** Waits until every rendered ink tile canvas matches the active `devicePixelRatio`. */
async function waitForSharpInkTiles(page: Page): Promise<void> {
  await expect
    .poll(async () =>
      page.evaluate(() => {
        interface CanvasLike {
          readonly width: number;
          getBoundingClientRect(): { readonly width: number; readonly height: number };
        }
        const g = globalThis as unknown as {
          readonly devicePixelRatio: number;
          readonly document: { querySelectorAll(sel: string): Iterable<CanvasLike> };
        };
        const dpr = g.devicePixelRatio || 1;
        const tiles = Array.from(g.document.querySelectorAll('.viewport canvas.tile.ink'));
        if (tiles.length === 0) return false;
        return tiles.every((canvas) => {
          const rect = canvas.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          return Math.abs(canvas.width / rect.width - dpr) <= 0.05;
        });
      }),
    )
    .toBe(true);
}

function makeHandwritingLine(
  startX: number,
  y: number,
  length: number,
  amplitude: number,
  cycles: number,
  steps = 28,
): PenStrokePoint[] {
  const pts: PenStrokePoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = startX + length * t;
    const wave =
      Math.sin(t * Math.PI * 2 * cycles) * amplitude +
      Math.sin(t * Math.PI * 2 * (cycles * 2.3)) * (amplitude * 0.35);
    const pressure = 0.44 + 0.22 * Math.sin(t * Math.PI);
    pts.push({ x, y: y + wave, pressure });
  }
  return pts;
}

async function expectBaselineShot(
  page: Page,
  name: string,
  options?: {
    readonly mask?: Locator[];
    readonly maskColor?: string;
    readonly keepFocus?: boolean;
  },
): Promise<void> {
  if (!options?.keepFocus) {
    await blurActiveElement(page);
  }
  await settleForBaseline(page);
  const screenshotOpts: { readonly mask?: Locator[]; readonly maskColor?: string } = {
    ...(options?.mask ? { mask: options.mask } : {}),
    ...(options?.maskColor ? { maskColor: options.maskColor } : {}),
  };
  await expect(page).toHaveScreenshot(name, screenshotOpts);
}

/**
 * Seeds a deterministic populated Library with distinct timestamps (D4a-review.md:382) so card
 * order is identical on every run.
 */
async function seedDeterministicLibrary(
  page: Page,
  options: { readonly includeTrashed?: boolean; readonly skipGoto?: boolean } = {},
): Promise<{ readonly mathNotebookId: string }> {
  if (!options.skipGoto) {
    await page.goto('./#/');
    await waitForAppReady(page);
  }
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  const fallFolderId = await createFolder(page, 'Fall 2026');
  await createFolder(page, 'Work & Projects');
  const mathNotebookId = await seedRealNotebook(page, 'MATH 204 — Lecture 14');

  await page.evaluate(
    async ({
      nbId,
      folderId,
      baseMs,
      includeTrashed,
    }: {
      nbId: string;
      folderId: string;
      baseMs: number;
      includeTrashed: boolean;
    }) => {
      const { services } = (globalThis as unknown as SeedHooks).__nen.services;
      services.library.doc.transact(() => {
        const calcTag = services.library.accessor.tags.create({ name: 'calculus' }).id;
        const bioTag = services.library.accessor.tags.create({ name: 'biology' }).id;
        const examTag = services.library.accessor.tags.create({ name: 'exam-prep' }).id;
        const meetTag = services.library.accessor.tags.create({ name: 'meetings' }).id;

        services.library.accessor.notebooks.update(
          nbId,
          {
            starred: true,
            pageCount: 8,
            tags: [calcTag],
            cover: { kind: 'page1' },
            createdAt: { ms: baseMs - 60_000, counter: 0, deviceId: 'v1-seed' },
            updatedAt: { ms: baseMs - 60_000, counter: 0, deviceId: 'v1-seed' },
          },
          'local',
        );

        const entries = [
          {
            title: 'BIO 302 — Cellular Respiration',
            folder: null,
            starred: false,
            pageCount: 14,
            tags: [bioTag],
            cover: { kind: 'palette', id: 'teal' },
          },
          {
            title: 'Linear Algebra — Ch. 6',
            folder: null,
            starred: true,
            pageCount: 11,
            tags: [examTag],
            cover: { kind: 'palette', id: 'obsidian' },
          },
          {
            title: 'Fall Ecology Fieldwork',
            folder: null,
            starred: false,
            pageCount: 6,
            tags: [bioTag],
            cover: { kind: 'palette', id: 'forest' },
          },
          {
            title: 'Product Roadmap Q4',
            folder: null,
            starred: false,
            pageCount: 9,
            tags: [meetTag],
            cover: { kind: 'palette', id: 'lavender' },
          },
          {
            title: 'Rosemary Focaccia',
            folder: null,
            starred: true,
            pageCount: 3,
            tags: [],
            cover: { kind: 'palette', id: 'ivory' },
          },
          {
            title: 'Seminar Readings',
            folder: folderId,
            starred: false,
            pageCount: 5,
            tags: [examTag],
            cover: { kind: 'page1' },
          },
        ];

        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          if (!entry) continue;
          const stamp = { ms: baseMs - (i + 2) * 3_600_000, counter: 0, deviceId: 'v1-seed' };
          services.library.accessor.notebooks.create(
            { ...entry, createdAt: stamp, updatedAt: stamp },
            'local',
          );
        }

        if (includeTrashed) {
          const trashedStamp = { ms: baseMs - 10 * 3_600_000, counter: 0, deviceId: 'v1-seed' };
          const oldDraft = services.library.accessor.notebooks.create(
            {
              title: 'Draft Lab Notes (Archived)',
              folder: null,
              starred: false,
              pageCount: 4,
              tags: [bioTag],
              cover: { kind: 'palette', id: 'indigo' },
              createdAt: trashedStamp,
              updatedAt: trashedStamp,
            },
            'local',
          );
          services.library.accessor.trash({ kind: 'notebook', id: oldDraft.id }, 'local');
        }
      }, 'local');
      await services.docStore.flush();
    },
    {
      nbId: mathNotebookId,
      folderId: fallFolderId,
      baseMs: BASELINE_FIXED_MS,
      includeTrashed: Boolean(options.includeTrashed),
    },
  );

  await expect(page.getByRole('link', { name: /^MATH 204/ })).toBeVisible();
  return { mathNotebookId };
}

/**
 * Opens a deterministic editor page with ink, highlighter, typed text box, and image.
 * Scales stroke & text coordinates to the active viewport so narrow widths (320 / 507) never clip
 * ink off the right edge and the centered image never overlaps the typed text box (nits 3 & 4).
 */
async function openSeededEditor(page: Page): Promise<void> {
  await openEditor(page);
  const viewport = page.locator('.viewport');
  const vp = page.viewportSize() ?? { width: 1180, height: 820 };
  const isNarrow = vp.width <= 540;
  const leftX = isNarrow ? Math.round(vp.width * 0.14) : Math.round(vp.width * 0.24);
  const line1W = isNarrow
    ? Math.round(vp.width * 0.56)
    : Math.min(260, Math.round(vp.width * 0.26));
  const line2W = isNarrow
    ? Math.round(vp.width * 0.66)
    : Math.min(320, Math.round(vp.width * 0.31));
  const hlW = isNarrow ? Math.round(vp.width * 0.48) : Math.min(220, Math.round(vp.width * 0.22));
  const imgSize = isNarrow ? { width: 160, height: 100 } : { width: 220, height: 130 };

  // 1. Sample Ballpoint handwriting strokes (upper section of page)
  await drawPenStroke(page, viewport, makeHandwritingLine(leftX, 145, line1W, 6, 5), {
    mode: 'synthetic',
  });
  await drawPenStroke(page, viewport, makeHandwritingLine(leftX, 185, line2W, 5, 6), {
    mode: 'synthetic',
  });
  await expect.poll(() => strokeCount(page)).toBe(2);

  // 2. Sample Highlighter stroke
  await invokeAction(page, 'tool.select:highlighter');
  await drawPenStroke(page, viewport, makeHandwritingLine(leftX, 222, hlW, 2, 2, 16), {
    mode: 'synthetic',
  });
  await expect.poll(() => strokeCount(page)).toBe(3);

  // 3. Sample typed text box (well above the viewport-centered image)
  await selectTextTool(page);
  const editable = await insertBoxAt(page, leftX, 252);
  await editable.fill('Eigenvalues & Spectral Theorem');

  // 4. Sample image (lands near viewport center, below the text box)
  await insertViaPicker(page, [await makeImage(page, imgSize)]);
  await expectImageCount(page, 1);

  // Deselect image and return to Pen tool so resting shots have no selection box
  await invokeAction(page, 'selection.clear');
  await expect(page.getByRole('toolbar', { name: 'Selection actions', exact: true })).toHaveCount(
    0,
  );
  await invokeAction(page, 'tool.select:pen');
  await waitForSharpInkTiles(page);
}

/** Signs ACCOUNT_A in against FakeDrive so real SyncPopover and Library sync chip can be captured. */
async function signedInSyncWorld(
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

test.describe('V1 D4 WebKit visual baselines — webkit-landscape (1180x820)', () => {
  test.beforeEach(({ browserName }, testInfo) => {
    test.skip(
      browserName !== 'webkit' || testInfo.project.name !== 'webkit-landscape',
      'Pinned to webkit-landscape.',
    );
  });

  test.describe('signed-in Library & SyncPopover baselines', () => {
    // Block service workers so FakeDrive routes intercept every fetch (same as e2e/b11w-sync-status.spec.ts).
    test.use({ serviceWorkers: 'block' });

    test('[LIB-1] [SYNC-1] baseline: Library Grid signed-in with synced status chip (light & dark)', async ({
      page,
      context,
      baseURL,
    }) => {
      await freezeBaselineClock(page);
      await setColorScheme(page, 'light');
      await signedInSyncWorld(page, context, baseURL);
      await seedDeterministicLibrary(page, { skipGoto: true });
      await syncNow(page);
      await expectSyncState(page, 'synced');
      await expectBaselineShot(page, 'library-grid-light.png');

      await setColorScheme(page, 'dark');
      await expectBaselineShot(page, 'library-grid-dark.png');
    });

    test('[SYNC-1] baseline: real SyncPopover (reconnect) (light & dark)', async ({
      page,
      context,
      baseURL,
      errorGuard,
    }) => {
      errorGuard.allowConsoleError(EXPECTED_HTTP_ERRORS);
      await freezeBaselineClock(page);
      await setColorScheme(page, 'light');
      const world = await signedInSyncWorld(page, context, baseURL);
      const seeded = await seedSyncNotebook(page, 'MATH 204 — Lecture 14');
      await syncNow(page);
      await expectOnDrive(world, ACCOUNT_A, `nb:${seeded.notebookId}`);
      await expectSyncState(page, 'synced');

      expect(await expireToken(page)).toBe(true);
      await expectSyncState(page, 'reconnect');
      await openSyncPanel(page);
      const syncDialog = page.getByRole('dialog', { name: 'Google Drive sync' });
      await expect(syncDialog).toBeVisible();
      await expectBaselineShot(page, 'sync-popover-reconnect-light.png');

      await setColorScheme(page, 'dark');
      await expectBaselineShot(page, 'sync-popover-reconnect-dark.png');
    });

    test('[SYNC-1] [SYNC-2] baseline: real SyncPopover (error) & VersionHistorySheet (light & dark)', async ({
      page,
      context,
      baseURL,
      errorGuard,
    }) => {
      errorGuard.allowConsoleError(EXPECTED_HTTP_ERRORS);
      await freezeBaselineClock(page);
      await setColorScheme(page, 'light');
      const world = await signedInSyncWorld(page, context, baseURL);
      const seeded = await seedSyncNotebook(page, 'MATH 204 — Lecture 14');
      await syncNow(page);
      await expectOnDrive(world, ACCOUNT_A, `nb:${seeded.notebookId}`);
      await expectSyncState(page, 'synced');

      const root = world.rootFolder(ACCOUNT_A);
      if (root === null) {
        throw new Error('Expected Drive root folder after sign-in.');
      }
      world.drive.adminTrash(ACCOUNT_A.sub, root.id, true);
      await syncUntil(
        page,
        (view) => view.state === 'error' && view.status.problem?.code === 'sync.folderTrashed',
        'folder-trashed error state',
      );
      await openSyncPanel(page);
      const syncDialog = page.getByRole('dialog', { name: 'Google Drive sync' });
      await expect(syncDialog).toBeVisible();
      await expectBaselineShot(page, 'sync-popover-error-light.png');

      await setColorScheme(page, 'dark');
      await expectBaselineShot(page, 'sync-popover-error-dark.png');

      // VersionHistorySheet (suppress Safari install coach mark via device pref so idle timer cannot race)
      await page.keyboard.press('Escape');
      await expect(syncDialog).toHaveCount(0);
      await page.evaluate(async () => {
        const { services } = (globalThis as unknown as SeedHooks).__nen.services;
        await services.device.set('pwa.installDismissed', true);
      });
      await setColorScheme(page, 'light');
      await page.goto('./#/settings/sync');
      await expect(page.getByRole('heading', { name: 'Sync & storage' })).toBeVisible();
      await page.getByRole('button', { name: 'Version history' }).click();
      await expect(page.getByRole('dialog', { name: 'Version history' })).toBeVisible();
      await expectBaselineShot(page, 'version-history-sheet-light.png');

      await setColorScheme(page, 'dark');
      await expectBaselineShot(page, 'version-history-sheet-dark.png');
    });
  });

  test('[LIB-1] baseline: Library Empty State & Trash View (light & dark)', async ({ page }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await page.goto('./#/');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
    await expectBaselineShot(page, 'library-empty-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'library-empty-dark.png');

    await setColorScheme(page, 'light');
    await seedDeterministicLibrary(page, { includeTrashed: true });
    await page.goto('./#/trash');
    await expect(page.getByRole('heading', { level: 1, name: 'Trash' })).toBeVisible();
    await expectBaselineShot(page, 'library-trash-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'library-trash-dark.png');
  });

  test('[INK-1] [TOOL-1] baseline: Editor Resting Writing (light & dark)', async ({ page }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await openSeededEditor(page);
    await expectBaselineShot(page, 'editor-resting-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'editor-resting-dark.png');
  });

  test('[TOOL-2] baseline: Editor Focus Mode & Left Vertical Rail (light & dark)', async ({
    page,
  }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await openSeededEditor(page);
    await enterFocusMode(page);
    await expectBaselineShot(page, 'editor-focus-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'editor-focus-dark.png');

    // Exit Focus Mode, switch to left-handed + left vertical dock rail via Toolbar dock popover
    await invokeAction(page, 'view.focusToggle');
    await page.evaluate(async () => {
      const { services } = (globalThis as unknown as SeedHooks).__nen.services;
      await services.device.set('handedness', 'left');
    });
    await selectMoreItem(page, 'Toolbar dock');
    await expect(page.getByRole('dialog', { name: 'Toolbar dock' })).toBeVisible();
    await page.getByRole('radio', { name: 'Left', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Toolbar dock' })).toHaveCount(0);
    await setColorScheme(page, 'light');
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'editor-left-rail-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'editor-left-rail-dark.png');
  });

  test('[TOOL-1] [INK-4] baseline: ToolOptionsPopover (Pen) & RadialQuickMenu (light & dark)', async ({
    page,
  }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await openEditor(page);
    const penBtn = page.getByRole('button', { name: /^Pen\b/i }).first();
    await penBtn.click();
    const penDialog = page.getByRole('dialog', { name: 'Pen options' });
    if (!(await penDialog.isVisible().catch(() => false))) {
      await penBtn.click();
    }
    await expect(penDialog).toBeVisible();
    await expectBaselineShot(page, 'tool-options-pen-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'tool-options-pen-dark.png');

    await page.keyboard.press('Escape');
    await expect(penDialog).toBeHidden();

    await setColorScheme(page, 'light');
    await selectMoreItem(page, 'Open radial palette');
    const radial = page.getByRole('menu', { name: 'Open radial palette' });
    await expect(radial).toBeVisible();
    await expectBaselineShot(page, 'radial-quick-menu-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'radial-quick-menu-dark.png');
  });

  test('[SEL-1] [TXT-1] baseline: SelectionActionBar & TextFormatBar (light)', async ({ page }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await openEditor(page);
    const viewport = page.locator('.viewport');
    await drawPenStroke(page, viewport, makeHandwritingLine(280, 240, 260, 8, 5), {
      mode: 'synthetic',
    });
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await expect(
      page.getByRole('toolbar', { name: 'Selection actions', exact: true }),
    ).toBeVisible();
    await expectBaselineShot(page, 'selection-action-bar-light.png');

    await page.keyboard.press('Escape');
    await selectTextTool(page);
    const editable = await insertBoxAt(page, 280, 320);
    await editable.fill('Fourier Transform Notes');
    await expect(page.getByRole('toolbar', { name: 'Text formatting', exact: true })).toBeVisible();
    await expectBaselineShot(page, 'text-format-bar-light.png', { keepFocus: true });
  });

  test('[PAGE-1] [TPL-1] baseline: PageNavigator drawer & PaperTemplateSheet (light & dark)', async ({
    page,
  }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await openEditor(page);
    await page.getByTestId('page-indicator-wrap').getByRole('button').first().click();
    await expect(page.getByRole('dialog', { name: 'Page navigator' })).toBeVisible();
    await expectBaselineShot(page, 'page-navigator-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'page-navigator-dark.png');

    await page.keyboard.press('Escape');
    await setColorScheme(page, 'light');
    await invokeAction(page, 'page.paperTemplate');
    await expect(page.getByRole('dialog', { name: 'Paper & template' })).toBeVisible();
    await expectBaselineShot(page, 'paper-template-sheet-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'paper-template-sheet-dark.png');
  });

  test('[INK-7] [AUD-1] [AUD-2] baseline: StudyTape + ZoomBox, RecordingPill, AudioPlayerBar (light & dark)', async ({
    page,
  }) => {
    await freezeBaselineClock(page);
    await installAudioTestMedia(page);
    await setColorScheme(page, 'light');
    await openEditor(page);

    // Study Tape + ZoomBox open
    await selectMoreItem(page, 'Study Tape');
    await drawPenStroke(
      page,
      page.locator('.viewport'),
      makeHandwritingLine(280, 210, 220, 0, 1, 14),
      {
        mode: 'synthetic',
      },
    );
    await selectMoreItem(page, 'Zoom box');
    await expect(page.getByTestId('zoom-box-overview')).toBeVisible();
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'study-tape-zoom-box-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'study-tape-zoom-box-dark.png');

    // Close ZoomBox before audio shots
    await selectMoreItem(page, 'Zoom box');
    await expect(page.getByTestId('zoom-box-overview')).toHaveCount(0);

    // RecordingPill (paused so level meter is idle; timer masked to surface colour because
    // MediaRecorder chunk cadence uses wall-clock performance.now() and varies across loads).
    await setColorScheme(page, 'light');
    await startToolbarRecording(page);
    await expect(page.getByTestId('nen-recording-pill')).toBeVisible();
    await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);
    await page.getByTestId('nen-recording-pause-resume').click();
    await expect.poll(async () => (await audioState(page)).kind).toBe('paused');
    await expectBaselineShot(page, 'audio-recording-pill-light.png', {
      mask: [page.getByTestId('nen-recording-timer')],
      maskColor: '#fcfcfc',
    });

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'audio-recording-pill-dark.png', {
      mask: [page.getByTestId('nen-recording-timer')],
      maskColor: '#202025',
    });

    // Stop recording -> open AudioPlayerBar -> pause for deterministic playback bar
    await page.getByTestId('nen-recording-stop').click();
    await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByTestId('nen-audio-player')).toBeVisible();
    const pausePlayBtn = page.getByRole('button', { name: 'Pause', exact: true });
    if (await pausePlayBtn.isVisible().catch(() => false)) {
      await pausePlayBtn.click();
    }
    const audioMasks = [
      page.getByTestId('nen-audio-selector'),
      page.getByTestId('nen-audio-time'),
      page.getByTestId('nen-audio-scrubber'),
    ];
    await setColorScheme(page, 'light');
    await expectBaselineShot(page, 'audio-player-bar-light.png', {
      mask: audioMasks,
      maskColor: '#fcfcfc',
    });

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'audio-player-bar-dark.png', {
      mask: audioMasks,
      maskColor: '#202025',
    });
  });

  test('[SET-1] baseline: Settings 2-pane General & Gestures Test Pad (light & dark)', async ({
    page,
  }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await page.goto('./#/settings/general');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'General & appearance' })).toBeVisible();
    await expectBaselineShot(page, 'settings-general-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'settings-general-dark.png');

    await setColorScheme(page, 'light');
    await page.goto('./#/settings/gestures');
    await expect(page.getByRole('heading', { name: 'Gestures' })).toBeVisible();
    await page.getByTestId('gesture-test-pad').scrollIntoViewIfNeeded();
    await expectBaselineShot(page, 'settings-gestures-light.png');

    await setColorScheme(page, 'dark');
    await page.getByTestId('gesture-test-pad').scrollIntoViewIfNeeded();
    await expectBaselineShot(page, 'settings-gestures-dark.png');
  });

  test('[ONB-1] baseline: Welcome Notebook with onboarding pill (light)', async ({ page }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await page.goto('./#/settings/help');
    await waitForAppReady(page);
    await page.getByTestId('settings-help-reopen-welcome').click();
    await expect(page).toHaveURL(/#\/n\//);
    await expect(page.getByTestId('welcome-overlay')).toBeVisible();
    await expectBaselineShot(page, 'onboarding-welcome-light.png');
  });

  test('[A11Y-1] baseline: Reduced Transparency (PaperSheet & ZoomBox) & High Contrast (light & dark)', async ({
    page,
  }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await openSeededEditor(page);

    // Enable Reduced Transparency through the app device setting so themeStore preserves it across scheme switches.
    await page.evaluate(async () => {
      const { services } = (globalThis as unknown as SeedHooks).__nen.services;
      await services.device.set('appearance.reduceTransparency', true);
    });
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-reduce-transparency', 'true');

    // 1. Paper & template sheet over seeded content (opaque --bg-scrim under RT)
    await invokeAction(page, 'page.paperTemplate');
    await expect(page.getByRole('dialog', { name: 'Paper & template' })).toBeVisible();
    await expect(html).toHaveAttribute('data-reduce-transparency', 'true');
    await expectBaselineShot(page, 'a11y-rt-paper-sheet-light.png');

    await setColorScheme(page, 'dark');
    await expect(html).toHaveAttribute('data-reduce-transparency', 'true');
    await expectBaselineShot(page, 'a11y-rt-paper-sheet-dark.png');

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Paper & template' })).toHaveCount(0);

    // 2. ZoomBox pane under RT
    await setColorScheme(page, 'light');
    await selectMoreItem(page, 'Zoom box');
    await expect(page.getByTestId('zoom-box-overview')).toBeVisible();
    await waitForSharpInkTiles(page);
    await expect(html).toHaveAttribute('data-reduce-transparency', 'true');
    await expectBaselineShot(page, 'a11y-rt-zoom-box-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
    await expect(html).toHaveAttribute('data-reduce-transparency', 'true');
    await expectBaselineShot(page, 'a11y-rt-zoom-box-dark.png');

    // Close ZoomBox and turn RT off before High Contrast
    await selectMoreItem(page, 'Zoom box');
    await expect(page.getByTestId('zoom-box-overview')).toHaveCount(0);
    await page.evaluate(async () => {
      const { services } = (globalThis as unknown as SeedHooks).__nen.services;
      await services.device.set('appearance.reduceTransparency', false);
      const g = globalThis as unknown as {
        document: { documentElement: { setAttribute(k: string, v: string): void } };
      };
      g.document.documentElement.setAttribute('data-contrast', 'more');
    });
    await setColorScheme(page, 'light');
    await waitForSharpInkTiles(page);
    await expect(html).toHaveAttribute('data-contrast', 'more');
    await expectBaselineShot(page, 'a11y-high-contrast-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
    await expect(html).toHaveAttribute('data-contrast', 'more');
    await expectBaselineShot(page, 'a11y-high-contrast-dark.png');
  });
});

test.describe('V1 D4 WebKit visual baselines — webkit-portrait (820x1180)', () => {
  test.beforeEach(({ browserName }, testInfo) => {
    test.skip(
      browserName !== 'webkit' || testInfo.project.name !== 'webkit-portrait',
      'Pinned to webkit-portrait.',
    );
  });

  test('[LIB-1] baseline: Library Grid portrait (light & dark)', async ({ page }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await seedDeterministicLibrary(page);
    await expectBaselineShot(page, 'library-grid-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'library-grid-dark.png');
  });

  test('[INK-1] [TOOL-1] baseline: Editor Resting Writing portrait (light & dark)', async ({
    page,
  }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await openSeededEditor(page);
    await expectBaselineShot(page, 'editor-resting-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'editor-resting-dark.png');
  });
});

test.describe('V1 D4 WebKit visual baselines — webkit-split (507x1180)', () => {
  test('[INK-1] [TOOL-1] @layout @split-only baseline: Editor Resting Writing split (light & dark)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'webkit-split', 'Pinned to webkit-split.');
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await openSeededEditor(page);
    await expectBaselineShot(page, 'editor-resting-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'editor-resting-dark.png');
  });
});

test.describe('V1 D4 WebKit visual baselines — webkit-slim (320x800)', () => {
  test('[LIB-1] @layout @slim-only baseline: Library Grid slim (light & dark)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'webkit-slim', 'Pinned to webkit-slim.');
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await seedDeterministicLibrary(page);
    await expectBaselineShot(page, 'library-grid-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'library-grid-dark.png');
  });

  test('[INK-1] [TOOL-1] @layout @slim-only baseline: Editor Resting Writing slim (light & dark)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'webkit-slim', 'Pinned to webkit-slim.');
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await openSeededEditor(page);
    await expectBaselineShot(page, 'editor-resting-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'editor-resting-dark.png');
  });

  test('[SET-1] @layout @slim-only baseline: Settings 1-pane stack slim (light & dark)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'webkit-slim', 'Pinned to webkit-slim.');
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await page.goto('./#/settings/general');
    await waitForAppReady(page);
    const generalBtn = page.getByRole('button', { name: 'General & appearance' });
    await expect(generalBtn).toBeVisible();
    await generalBtn.click();
    await expect(page.getByRole('heading', { name: 'General & appearance' })).toBeVisible();
    await expect(page.getByText('Reduce transparency')).toBeVisible();
    await expectBaselineShot(page, 'settings-general-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'settings-general-dark.png');
  });
});
