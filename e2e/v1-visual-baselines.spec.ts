import { openEditor } from './support/editor.ts';
import {
  V1_SWEEP_WIDTHS,
  expectGeometryPass,
  findTruncatedControls,
  measureCanvasShare,
} from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { expect, test, type Page } from './support/test.ts';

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

test('[TOOL-1] [TOOL-2] V1 D3: 15-width sweep passes R8 resting canvas share, geometry, and zero truncation in light and dark', async ({
  page,
}) => {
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
}) => {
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
}) => {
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
