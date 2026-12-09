import {
  audioState,
  countRecChunks,
  installAudioTestMedia,
  startToolbarRecording,
} from './support/audio.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import {
  V1_SWEEP_WIDTHS,
  expectGeometryPass,
  findTruncatedControls,
  measureCanvasShare,
} from './support/geometry.ts';
import { expectImageCount, insertViaPicker, makeImage } from './support/images.ts';
import { createFolder, seedRealNotebook } from './support/library.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { invokeAction } from './support/selection.ts';
import { expect, test, waitForAppReady, type Locator, type Page } from './support/test.ts';
import { insertBoxAt, selectTextTool } from './support/text.ts';

/**
 * Whole-word, case-insensitive rendered-text placeholder regex (PRD §10, V1 D3 item 3, R7).
 * Checks visible rendered text only (never input `placeholder` attributes or code comments).
 */
const RENDERED_PLACEHOLDER_RE = /\b(?:lorem|ipsum|coming soon|todos?|tbds?|placeholders?)\b/i;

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

async function readVisibleRenderedText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { body: { innerText?: string; textContent?: string | null } };
    };
    return g.document.body.innerText ?? g.document.body.textContent ?? '';
  });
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

/**
 * Waits for web fonts, all running CSS/Web animations (`V1.md:486`), and two rAF frames before
 * taking a deterministic visual baseline screenshot.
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
  options?: { readonly mask?: Locator[] },
): Promise<void> {
  await settleForBaseline(page);
  await expect(page).toHaveScreenshot(name, options);
}

/**
 * Seeds a deterministic populated Library with distinct timestamps (D4a-review.md:382) so card
 * order is identical on every run.
 */
async function seedDeterministicLibrary(
  page: Page,
  options: { readonly includeTrashed?: boolean } = {},
): Promise<{ readonly mathNotebookId: string }> {
  await page.goto('./#/');
  await waitForAppReady(page);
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

/** Opens a deterministic editor page with ink, highlighter, typed text box, and image. */
async function openSeededEditor(page: Page): Promise<void> {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // 1. Sample Ballpoint handwriting strokes
  await drawPenStroke(page, viewport, makeHandwritingLine(260, 190, 260, 7, 5), {
    mode: 'synthetic',
  });
  await drawPenStroke(page, viewport, makeHandwritingLine(260, 235, 320, 6, 7), {
    mode: 'synthetic',
  });
  await expect.poll(() => strokeCount(page)).toBe(2);

  // 2. Sample Highlighter stroke
  await invokeAction(page, 'tool.select:highlighter');
  await drawPenStroke(page, viewport, makeHandwritingLine(260, 275, 220, 2, 2, 16), {
    mode: 'synthetic',
  });
  await expect.poll(() => strokeCount(page)).toBe(3);

  // 3. Sample typed text box
  await selectTextTool(page);
  const editable = await insertBoxAt(page, 260, 320);
  await editable.fill('Eigenvalues & Spectral Theorem');

  // 4. Sample image
  await insertViaPicker(page, [await makeImage(page, { width: 220, height: 140 })]);
  await expectImageCount(page, 1);

  // Deselect image and return to Pen tool so resting shots have no selection box
  await invokeAction(page, 'selection.clear');
  await expect(page.getByRole('toolbar', { name: 'Selection actions', exact: true })).toHaveCount(
    0,
  );
  await invokeAction(page, 'tool.select:pen');
  await waitForSharpInkTiles(page);
}

// ============================================================================
// V1 D3: Automated Visual Craft, Geometry, Truncation & Placeholder Gates
// ============================================================================

test('[TOOL-1] [TOOL-2] V1 D3: 15-width sweep passes R8 resting canvas share, geometry, and zero truncation in light and dark', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'webkit-landscape' && testInfo.project.name !== 'chromium-landscape',
    'D3 sweep runs once on landscape.',
  );
  await openEditor(page);

  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    for (const width of V1_SWEEP_WIDTHS) {
      const height = width < 744 ? 800 : 820;
      await page.setViewportSize({ width, height });
      await settleTransitions(page);

      const share = await measureCanvasShare(page, 'resting');
      expect(
        share.passed,
        `${scheme} resting @ ${String(width)}x${String(height)}: canvas=${share.canvasPct.toFixed(2)}% < ${String(share.minCanvasPct)}%`,
      ).toBe(true);
      expect(
        share.audit.errors,
        `${scheme} resting geometry @ ${String(width)}x${String(height)}:\n${share.audit.errors.join('\n')}`,
      ).toEqual([]);

      const truncated = await findTruncatedControls(page);
      expect(
        truncated,
        `${scheme} resting truncation @ ${String(width)}x${String(height)}: ${JSON.stringify(truncated)}`,
      ).toEqual([]);
    }
  }
});

test('[TOOL-2] V1 D3: Focus Mode passes >= 95% canvas share and zero clipping across all 15 widths', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'webkit-landscape' && testInfo.project.name !== 'chromium-landscape',
    'D3 Focus Mode sweep runs once on landscape.',
  );
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);
  await enterFocusMode(page);
  await settleTransitions(page);

  for (const width of V1_SWEEP_WIDTHS) {
    const height = width < 744 ? 800 : 820;
    await page.setViewportSize({ width, height });
    await settleTransitions(page);

    const share = await measureCanvasShare(page, 'focus');
    expect(
      share.passed,
      `focus @ ${String(width)}x${String(height)}: canvas=${share.canvasPct.toFixed(2)}% < ${String(share.minCanvasPct)}%`,
    ).toBe(true);
    expect(
      share.audit.errors,
      `focus geometry @ ${String(width)}x${String(height)}:\n${share.audit.errors.join('\n')}`,
    ).toEqual([]);

    const truncated = await findTruncatedControls(page);
    expect(
      truncated,
      `focus truncation @ ${String(width)}x${String(height)}: ${JSON.stringify(truncated)}`,
    ).toEqual([]);
  }
});

test('[LIB-1] [SET-1] V1 D3: Library geometry/truncation sweep and rendered-text placeholder scan across routes (R7)', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'webkit-landscape' && testInfo.project.name !== 'chromium-landscape',
    'D3 Library/placeholder sweep runs once on landscape.',
  );
  await page.goto('/#/');
  await page.waitForSelector('main');

  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    for (const width of [320, 507, 744, 1024, 1180, 1366] as const) {
      await page.setViewportSize({ width, height: width < 744 ? 800 : 820 });
      await settleTransitions(page);
      await expectGeometryPass(page);
      const truncated = await findTruncatedControls(page);
      expect(
        truncated,
        `library ${scheme} @ ${String(width)}: ${JSON.stringify(truncated)}`,
      ).toEqual([]);
    }
  }

  // R7 rendered-text placeholder scan across Library views, Settings sections, and Editor
  await page.setViewportSize({ width: 1180, height: 820 });
  await setColorScheme(page, 'light');
  const routes: readonly { readonly hash: string; readonly heading: string }[] = [
    { hash: '/#/', heading: 'All notebooks' },
    { hash: '/#/starred', heading: 'Starred' },
    { hash: '/#/recent', heading: 'Recent' },
    { hash: '/#/trash', heading: 'Trash' },
    { hash: '/#/settings/general', heading: 'General & appearance' },
    { hash: '/#/settings/gestures', heading: 'Gestures' },
    { hash: '/#/settings/toolbar', heading: 'Toolbar & presets' },
    { hash: '/#/settings/sync', heading: 'Sync & storage' },
    { hash: '/#/settings/about', heading: 'About' },
  ];

  for (const route of routes) {
    await page.goto(route.hash);
    await expect(
      page.getByRole('heading', { name: route.heading }).first(),
      `Expected heading "${route.heading}" to be visible on ${route.hash}`,
    ).toBeVisible();
    await settleTransitions(page);
    const text = await readVisibleRenderedText(page);
    const match = RENDERED_PLACEHOLDER_RE.exec(text);
    expect(
      match,
      `Placeholder token ${JSON.stringify(match?.[0])} found on ${route.hash}`,
    ).toBeNull();
  }

  await openEditor(page);
  await settleTransitions(page);
  const editorText = await readVisibleRenderedText(page);
  expect(RENDERED_PLACEHOLDER_RE.exec(editorText)).toBeNull();

  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await settleTransitions(page);
  const moreText = await readVisibleRenderedText(page);
  expect(RENDERED_PLACEHOLDER_RE.exec(moreText)).toBeNull();
});

test('[TOOL-1] [INK-7] V1 D3 item 11: Pen and Study Tape options popovers have zero truncated controls at 1180x820 and 320x800', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'webkit-landscape' && testInfo.project.name !== 'chromium-landscape',
    'D3 item 11 runs once on landscape.',
  );
  await openEditor(page);

  for (const vp of [
    { width: 1180, height: 820 },
    { width: 320, height: 800 },
  ] as const) {
    await page.setViewportSize(vp);
    await settleTransitions(page);

    const penBtn = page.getByRole('button', { name: /^Pen\b/i }).first();
    await penBtn.click();
    await settleTransitions(page);
    const penDialog = page.getByRole('dialog', { name: 'Pen options' });
    if (!(await penDialog.isVisible().catch(() => false))) {
      await penBtn.click();
    }
    await expect(penDialog).toBeVisible();
    await settleTransitions(page);
    const penTrunc = await findTruncatedControls(page);
    expect(
      penTrunc,
      `Pen options @ ${String(vp.width)}x${String(vp.height)} truncated: ${JSON.stringify(penTrunc)}`,
    ).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(penDialog).toBeHidden();

    await selectMoreItem(page, 'Study Tape');
    const tapeDialog = page.getByRole('dialog', { name: 'Study Tape' });
    if (!(await tapeDialog.isVisible().catch(() => false))) {
      await selectMoreItem(page, 'Study Tape');
    }
    await expect(tapeDialog).toBeVisible();
    await settleTransitions(page);
    const tapeTrunc = await findTruncatedControls(page);
    expect(
      tapeTrunc,
      `Study Tape options @ ${String(vp.width)}x${String(vp.height)} truncated: ${JSON.stringify(tapeTrunc)}`,
    ).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(tapeDialog).toBeHidden();
  }
});

// ============================================================================
// V1 D4: Committed WebKit Visual Baselines (docs/task-specs/V1.md §4.3, R4)
// Each case is pinned to exactly one WebKit project (49 PNGs total).
// ============================================================================

test.describe('V1 D4 WebKit visual baselines — webkit-landscape (1180x820)', () => {
  test.beforeEach(({ browserName }, testInfo) => {
    test.skip(
      browserName !== 'webkit' || testInfo.project.name !== 'webkit-landscape',
      'Pinned to webkit-landscape.',
    );
  });

  test('[LIB-1] baseline: Library Grid (light & dark)', async ({ page }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await seedDeterministicLibrary(page);
    await expectBaselineShot(page, 'library-grid-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'library-grid-dark.png');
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
    await expectBaselineShot(page, 'text-format-bar-light.png');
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

    // RecordingPill (paused so elapsed & level meter are frozen)
    await setColorScheme(page, 'light');
    await startToolbarRecording(page);
    await expect(page.getByTestId('nen-recording-pill')).toBeVisible();
    await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);
    await page.getByTestId('nen-recording-pause-resume').click();
    await expect.poll(async () => (await audioState(page)).kind).toBe('paused');
    await expectBaselineShot(page, 'audio-recording-pill-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'audio-recording-pill-dark.png');

    // Stop recording -> open AudioPlayerBar -> pause for deterministic playback bar
    await page.getByTestId('nen-recording-stop').click();
    await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByTestId('nen-audio-player')).toBeVisible();
    const pausePlayBtn = page.getByRole('button', { name: 'Pause', exact: true });
    if (await pausePlayBtn.isVisible().catch(() => false)) {
      await pausePlayBtn.click();
    }
    await setColorScheme(page, 'light');
    await expectBaselineShot(page, 'audio-player-bar-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'audio-player-bar-dark.png');
  });

  test('[SYNC-1] [SYNC-2] baseline: SyncPopover (reconnect & error) & VersionHistorySheet (light & dark)', async ({
    page,
  }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await page.goto('./#/__gallery/status/sync');
    await waitForAppReady(page);
    await expectBaselineShot(page, 'sync-popover-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'sync-popover-dark.png');

    await setColorScheme(page, 'light');
    await seedDeterministicLibrary(page);
    await page.goto('./#/settings/sync');
    await expect(page.getByRole('heading', { name: 'Sync & storage' })).toBeVisible();
    const dismissInstallHint = page.getByRole('button', { name: "Don't show again" });
    if (await dismissInstallHint.isVisible().catch(() => false)) {
      await dismissInstallHint.click();
    }
    await page.getByRole('button', { name: 'Version history' }).click();
    await expect(page.getByRole('dialog', { name: 'Version history' })).toBeVisible();
    await expectBaselineShot(page, 'version-history-sheet-light.png');

    await setColorScheme(page, 'dark');
    await expectBaselineShot(page, 'version-history-sheet-dark.png');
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
    await expectBaselineShot(page, 'settings-gestures-light.png');

    await setColorScheme(page, 'dark');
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

  test('[A11Y-1] baseline: Reduced Transparency & High Contrast (light & dark)', async ({
    page,
  }) => {
    await freezeBaselineClock(page);
    await setColorScheme(page, 'light');
    await openSeededEditor(page);

    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: {
          documentElement: { setAttribute(k: string, v: string): void };
        };
      };
      g.document.documentElement.setAttribute('data-reduce-transparency', 'true');
    });
    await expectBaselineShot(page, 'a11y-reduced-transparency-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'a11y-reduced-transparency-dark.png');

    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: {
          documentElement: {
            removeAttribute(k: string): void;
            setAttribute(k: string, v: string): void;
          };
        };
      };
      g.document.documentElement.removeAttribute('data-reduce-transparency');
      g.document.documentElement.setAttribute('data-contrast', 'more');
    });
    await setColorScheme(page, 'light');
    await waitForSharpInkTiles(page);
    await expectBaselineShot(page, 'a11y-high-contrast-light.png');

    await setColorScheme(page, 'dark');
    await waitForSharpInkTiles(page);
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
