import { openEditor } from './support/editor.ts';
import {
  V1_SWEEP_WIDTHS,
  expectGeometryPass,
  findTruncatedControls,
  measureCanvasShare,
} from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';

/**
 * V1 D3: Automated Visual Craft, Geometry, Truncation & Placeholder Gates.
 *
 * Kept separate from `e2e/v1-visual-baselines.spec.ts` (which is WebKit-only) so these layout
 * and craft checks run on both `chromium-landscape` and `webkit-landscape`.
 */

/**
 * Whole-word, case-insensitive rendered-text placeholder regex (PRD §10, V1 D3 item 3, R7).
 * Checks visible rendered text only (never input `placeholder` attributes or code comments).
 */
const RENDERED_PLACEHOLDER_RE = /\b(?:lorem|ipsum|coming soon|todos?|tbds?|placeholders?)\b/i;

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

async function setRootFontSize(page: Page, value: string): Promise<void> {
  await page.evaluate((size) => {
    const g = globalThis as unknown as {
      document: { documentElement: { style: { fontSize: string } } };
    };
    g.document.documentElement.style.fontSize = size;
  }, value);
  await settleTransitions(page);
}

/**
 * Verifies every button inside a segmented control (`radiogroup` or `tablist`) stays inside its
 * container, has zero horizontal text overflow, never overlaps a sibling button, and optionally
 * requires all buttons to share a single horizontal row (`singleRow: true`).
 */
async function expectSegmentedButtonsClean(
  container: Locator,
  context: string,
  options: { readonly singleRow?: boolean } = {},
): Promise<void> {
  const issues = await container.evaluate((el, singleRow) => {
    interface RectLike {
      readonly left: number;
      readonly right: number;
      readonly top: number;
      readonly bottom: number;
    }
    interface ElLike {
      readonly scrollWidth: number;
      readonly clientWidth: number;
      readonly textContent: string | null;
      getBoundingClientRect(): RectLike;
      querySelectorAll(sel: string): Iterable<ElLike>;
    }
    const root = el as unknown as ElLike;
    const rootRect = root.getBoundingClientRect();
    const btns = Array.from(root.querySelectorAll('button'));
    const rects = btns.map((b) => ({
      label: (b.textContent ?? '').trim(),
      rect: b.getBoundingClientRect(),
      scrollWidth: b.scrollWidth,
      clientWidth: b.clientWidth,
    }));
    const problems: string[] = [];
    if (singleRow && rects.length >= 2) {
      const firstTop = rects[0]?.rect.top ?? 0;
      const spread = Math.max(...rects.map((r) => Math.abs(r.rect.top - firstTop)));
      if (spread > 2) {
        problems.push(
          `expected single row, got tops=[${rects.map((r) => `${r.label}@${String(Math.round(r.rect.top))}`).join(', ')}]`,
        );
      }
    }
    for (const item of rects) {
      if (item.scrollWidth > item.clientWidth + 1) {
        problems.push(
          `overflow "${item.label}" (scrollWidth=${String(item.scrollWidth)} > clientWidth=${String(item.clientWidth)})`,
        );
      }
      if (item.rect.left < rootRect.left - 1 || item.rect.right > rootRect.right + 1) {
        problems.push(`clips container "${item.label}"`);
      }
    }
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        if (!a || !b) continue;
        const xOverlap = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
        const yOverlap = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
        if (xOverlap > 1 && yOverlap > 1) {
          problems.push(`overlap "${a.label}" & "${b.label}"`);
        }
      }
    }
    return problems;
  }, Boolean(options.singleRow));
  expect(issues, `${context}: ${issues.join('; ')}`).toEqual([]);
}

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

test('[TOOL-1] [INK-7] V1 D3 item 11: Pen, Study Tape, Highlighter, and Shapes popovers stay single-row at 100% and never overflow from 100% to 200% root text', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'webkit-landscape' && testInfo.project.name !== 'chromium-landscape',
    'D3 item 11 runs once on landscape.',
  );
  await openEditor(page);

  for (const rootScale of ['100%', '110%', '120%', '125%', '135%', '150%', '200%'] as const) {
    const isDefault = rootScale === '100%';
    await setRootFontSize(page, isDefault ? '' : rootScale);
    for (const vp of [
      { width: 1180, height: 820 },
      { width: 320, height: 800 },
    ] as const) {
      await page.setViewportSize(vp);
      await settleTransitions(page);

      // 1. Pen options sheet/popover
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
        `Pen options (${rootScale}) @ ${String(vp.width)}x${String(vp.height)} truncated: ${JSON.stringify(penTrunc)}`,
      ).toEqual([]);
      await expectSegmentedButtonsClean(
        penDialog.getByRole('radiogroup', { name: 'Pen type' }),
        `Pen type (${rootScale}) @ ${String(vp.width)}`,
        { singleRow: isDefault },
      );
      await expectSegmentedButtonsClean(
        penDialog.getByRole('tablist', { name: 'Color palette' }),
        `Pen color tabs (${rootScale}) @ ${String(vp.width)}`,
        { singleRow: isDefault },
      );
      await page.keyboard.press('Escape');
      await expect(penDialog).toBeHidden();

      // 2. Study Tape options sheet/popover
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
        `Study Tape options (${rootScale}) @ ${String(vp.width)}x${String(vp.height)} truncated: ${JSON.stringify(tapeTrunc)}`,
      ).toEqual([]);
      await expectSegmentedButtonsClean(
        tapeDialog.getByRole('tablist', { name: 'Color palette' }),
        `Study Tape color tabs (${rootScale}) @ ${String(vp.width)}`,
        { singleRow: isDefault },
      );
      await page.keyboard.press('Escape');
      await expect(tapeDialog).toBeHidden();

      // 3. Highlighter & Shapes popovers at 100% where the toolbar offers them
      if (isDefault) {
        const hlBtn = page.getByRole('button', { name: /^Highlighter\b/i }).first();
        if (await hlBtn.isVisible().catch(() => false)) {
          await hlBtn.click();
          await settleTransitions(page);
          const hlDialog = page.getByRole('dialog', { name: 'Highlighter options' });
          if (!(await hlDialog.isVisible().catch(() => false))) {
            await hlBtn.click();
          }
          await expect(hlDialog).toBeVisible();
          await expectSegmentedButtonsClean(
            hlDialog.getByRole('tablist', { name: 'Color palette' }),
            `Highlighter color tabs (100%) @ ${String(vp.width)}`,
            { singleRow: true },
          );
          await page.keyboard.press('Escape');
          await expect(hlDialog).toBeHidden();
        }

        const shapesBtn = page.getByRole('button', { name: /^Shapes\b/i }).first();
        if (await shapesBtn.isVisible().catch(() => false)) {
          await shapesBtn.click();
          await settleTransitions(page);
          const shapesDialog = page.getByRole('dialog', { name: 'Shapes options' });
          if (!(await shapesDialog.isVisible().catch(() => false))) {
            await shapesBtn.click();
          }
          await expect(shapesDialog).toBeVisible();
          const shapesTrunc = await findTruncatedControls(page);
          expect(
            shapesTrunc,
            `Shapes options (100%) @ ${String(vp.width)}x${String(vp.height)} truncated: ${JSON.stringify(shapesTrunc)}`,
          ).toEqual([]);
          await page.keyboard.press('Escape');
          await expect(shapesDialog).toBeHidden();
        }
      }
    }
  }
  await setRootFontSize(page, '');
});
