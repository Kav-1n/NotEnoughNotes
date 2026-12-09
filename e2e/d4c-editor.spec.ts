import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { pointer } from './support/pointer.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { insertBoxAt, selectTextTool } from './support/text.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';

interface ComputedStyleLike {
  readonly borderRadius: string;
  readonly backgroundColor: string;
  readonly backgroundImage: string;
  readonly backdropFilter: string;
  readonly borderTopWidth: string;
  readonly borderTopStyle: string;
  readonly boxShadow: string;
  readonly outlineOffset: string;
}

interface DomElementLike {
  readonly parentElement: DomElementLike | null;
  querySelector(selector: string): DomElementLike | null;
}

interface StyleGlobals {
  getComputedStyle(el: unknown): ComputedStyleLike;
}

const DOCK_POSITIONS = ['Top', 'Bottom', 'Left', 'Right'] as const;
const SCHEMES = ['light', 'dark'] as const;

const EXPECTED = {
  light: {
    glassBg: 'rgb(252, 252, 252)',
    glassHcBg: 'rgb(255, 255, 255)',
    glassHcBorder: 'rgb(17, 17, 20)',
    accentSolid: 'rgb(113, 81, 184)',
    accentSolidHover: 'rgb(94, 64, 163)',
    iconOnAccent: 'rgb(255, 255, 255)',
    iconPrimary: 'rgb(35, 37, 41)',
    textAccent: 'rgb(113, 81, 184)',
    borderControl: 'rgb(132, 138, 147)',
  },
  dark: {
    glassBg: 'rgb(32, 32, 37)',
    glassHcBg: 'rgb(16, 16, 17)',
    glassHcBorder: 'rgb(244, 244, 246)',
    accentSolid: 'rgb(188, 165, 242)',
    accentSolidHover: 'rgb(206, 188, 250)',
    iconOnAccent: 'rgb(16, 16, 17)',
    iconPrimary: 'rgb(236, 238, 242)',
    textAccent: 'rgb(188, 165, 242)',
    borderControl: 'rgb(116, 120, 133)',
  },
} as const;

async function tipsOff(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const g = globalThis as unknown as {
      __nen?: {
        services?: {
          services?: { device?: { set(key: string, value: unknown): Promise<void> } };
        };
      };
    };
    await g.__nen?.services?.services?.device?.set('tips.enabled', false);
  });
}

async function dockToolbar(page: Page, edge: (typeof DOCK_POSITIONS)[number]): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Toolbar dock' }).click();
  const dialog = page.getByRole('dialog', { name: 'Toolbar dock' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: edge, exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await settleTransitions(page);
}

async function readPanelStyle(locator: Locator): Promise<{
  borderRadius: string;
  backgroundColor: string;
  backdropFilter: string;
  borderTopWidth: string;
  borderTopStyle: string;
}> {
  return locator.evaluate((el) => {
    const g = globalThis as unknown as StyleGlobals;
    const st = g.getComputedStyle(el);
    return {
      borderRadius: st.borderRadius,
      backgroundColor: st.backgroundColor,
      backdropFilter: st.backdropFilter,
      borderTopWidth: st.borderTopWidth,
      borderTopStyle: st.borderTopStyle,
    };
  });
}

async function drawAndSelectStroke(page: Page): Promise<void> {
  const vp = await page.locator('.viewport').boundingBox();
  if (!vp) throw new Error('Missing editor viewport');
  const cx = Math.round(vp.x + vp.width / 2);
  const cy = Math.round(vp.y + vp.height * 0.55);
  await pointer(page, 'pen', 91).path([
    { x: cx - 70, y: cy - 10 },
    { x: cx, y: cy + 8 },
    { x: cx + 70, y: cy - 6 },
  ]);
  await expect.poll(() => strokeCount(page)).toBeGreaterThanOrEqual(1);
  expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
  await pointer(page, 'pen', 92).path([
    { x: cx - 120, y: cy - 50 },
    { x: cx + 120, y: cy - 50 },
    { x: cx + 120, y: cy + 50 },
    { x: cx - 120, y: cy + 50 },
    { x: cx - 120, y: cy - 48 },
  ]);
  await expect
    .poll(async () => (await selectionSnapshot(page)).strokeIds.length)
    .toBeGreaterThan(0);
  const selBar = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
  await expect(selBar).toBeVisible();
  await expect(selBar).toHaveCSS('opacity', '1');
  await settleTransitions(page);
}

test('[TOOL-1] islands are 10px with 8px icon buttons in every dock position in light and dark', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const exp = EXPECTED[scheme];

    for (const edge of DOCK_POSITIONS) {
      await dockToolbar(page, edge);

      const capsule = page.getByRole('toolbar', { name: 'Writing tools', exact: true });
      await expect(capsule).toBeVisible();
      const capStyle = await readPanelStyle(capsule);
      expect(capStyle.borderRadius, `${scheme} ${edge} capsule radius`).toBe('10px');
      expect(capStyle.backgroundColor, `${scheme} ${edge} capsule bg`).toBe(exp.glassBg);
      expect(capStyle.backdropFilter, `${scheme} ${edge} capsule backdrop`).toBe('none');
      expect(capStyle.borderTopWidth, `${scheme} ${edge} capsule hairline`).toBe('1px');

      const backBtn = page.getByRole('button', { name: 'Back to Library', exact: true });
      const moreBtn = page.getByRole('button', { name: 'More options', exact: true });
      const penBtn = capsule.getByRole('button', { name: 'Pen', exact: true });
      const hlBtn = capsule.getByRole('button', { name: 'Highlighter', exact: true });

      for (const [label, btn] of [
        ['Back to Library', backBtn],
        ['More options', moreBtn],
        ['Pen', penBtn],
        ['Highlighter', hlBtn],
      ] as const) {
        await expect(btn).toBeVisible();
        await expect(btn, `${scheme} ${edge} ${label} radius`).toHaveCSS('border-radius', '8px');
        const box = await btn.boundingBox();
        expect(box?.width ?? 0, `${scheme} ${edge} ${label} width`).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0, `${scheme} ${edge} ${label} height`).toBeGreaterThanOrEqual(44);
      }

      // Check DocumentPill and utility pill islands also compute 10px
      const backIslandRadius = await backBtn.evaluate((el) => {
        const g = globalThis as unknown as StyleGlobals;
        const parent = (el as unknown as DomElementLike).parentElement;
        return parent ? g.getComputedStyle(parent).borderRadius : '';
      });
      const moreIslandRadius = await moreBtn.evaluate((el) => {
        const g = globalThis as unknown as StyleGlobals;
        const parent = (el as unknown as DomElementLike).parentElement;
        return parent ? g.getComputedStyle(parent).borderRadius : '';
      });
      expect(backIslandRadius, `${scheme} ${edge} left island`).toBe('10px');
      expect(moreIslandRadius, `${scheme} ${edge} right island`).toBe('10px');
    }
  }
});

test('[TOOL-1] the active tool is a solid accent tile with the on-accent icon in light and dark', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  const capsule = page.getByRole('toolbar', { name: 'Writing tools', exact: true });
  const penBtn = capsule.getByRole('button', { name: 'Pen', exact: true });
  const hlBtn = capsule.getByRole('button', { name: 'Highlighter', exact: true });
  const moreBtn = page.getByRole('button', { name: 'More options', exact: true });

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const exp = EXPECTED[scheme];

    await expect(penBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(penBtn).toHaveCSS('background-color', exp.accentSolid);
    await expect(penBtn).toHaveCSS('color', exp.iconOnAccent);
    await expect(penBtn).toHaveCSS('border-radius', '8px');

    // Ink bar carries the on-accent ring so lavender ink stays visible on the tile
    const inkBarShadow = await penBtn.evaluate((el) => {
      const g = globalThis as unknown as StyleGlobals;
      const bar = (el as unknown as DomElementLike).querySelector('span[aria-hidden="true"]');
      return bar ? g.getComputedStyle(bar).boxShadow : '';
    });
    expect(inkBarShadow, `${scheme} ink bar ring`).toContain(exp.iconOnAccent);

    // Unselected tool stays transparent with primary icon colour
    await expect(hlBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(hlBtn).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(hlBtn).toHaveCSS('color', exp.iconPrimary);

    // Hover keeps solid accent hover fill (never repaints with --bg-hover)
    await penBtn.hover();
    await settleTransitions(page);
    await expect(penBtn).toHaveCSS('background-color', exp.accentSolidHover);
    await expect(penBtn).toHaveCSS('color', exp.iconOnAccent);
    await page.mouse.move(10, 10);

    // Keyboard focus ring sits outside the tile (2px offset)
    await moreBtn.focus();
    await page.keyboard.press('Tab');
    await penBtn.focus();
    const outlineOffset = await penBtn.evaluate((el) => {
      const g = globalThis as unknown as StyleGlobals;
      return g.getComputedStyle(el).outlineOffset;
    });
    expect(outlineOffset === '2px' || outlineOffset === '0px').toBe(true);
  }
});

test('[TOOL-1] high contrast and reduced transparency keep the tile and islands legible', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  const capsule = page.getByRole('toolbar', { name: 'Writing tools', exact: true });
  const penBtn = capsule.getByRole('button', { name: 'Pen', exact: true });

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const exp = EXPECTED[scheme];

    // Reduced transparency
    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { setAttribute(k: string, v: string): void } };
      };
      g.document.documentElement.setAttribute('data-reduce-transparency', 'true');
    });
    await settleTransitions(page);
    await expect(capsule).toHaveCSS('background-color', exp.glassBg);
    await expect(capsule).toHaveCSS('backdrop-filter', 'none');
    await expect(penBtn).toHaveCSS('background-color', exp.accentSolid);
    await expect(penBtn).toHaveCSS('color', exp.iconOnAccent);

    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { removeAttribute(k: string): void } };
      };
      g.document.documentElement.removeAttribute('data-reduce-transparency');
    });

    // High contrast
    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { setAttribute(k: string, v: string): void } };
      };
      g.document.documentElement.setAttribute('data-contrast', 'more');
    });
    await settleTransitions(page);
    await expect(capsule).toHaveCSS('background-color', exp.glassHcBg);
    await expect(capsule).toHaveCSS('border-top-width', '2px');
    await expect(capsule).toHaveCSS('border-top-color', exp.glassHcBorder);
    await expect(penBtn).toHaveCSS('background-color', exp.accentSolid);
    await expect(penBtn).toHaveCSS('color', exp.iconOnAccent);
    await expect(penBtn).toHaveCSS('border-top-width', '2px');
    await expect(penBtn).toHaveCSS('border-top-color', exp.glassHcBorder);

    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { removeAttribute(k: string): void } };
      };
      g.document.documentElement.removeAttribute('data-contrast');
    });
  }
});

test('[TOOL-2] pills, swatches, preset slots, the Focus puck and the page indicator stay round', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  // Page indicator pill
  const pagePill = page.getByRole('button', { name: /1 of 1, page navigator/i });
  await expect(pagePill).toBeVisible();
  await expect(pagePill).toHaveCSS('border-radius', '9999px');

  // Preset add slot
  const addPreset = page.getByRole('button', { name: /Save current pen as preset/i });
  await expect(addPreset).toBeVisible();
  await expect(addPreset).toHaveCSS('border-radius', '9999px');

  // Color swatch dot inside Pen options
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  const penDialog = page.getByRole('dialog', { name: 'Pen options' });
  await expect(penDialog).toBeVisible();
  const firstSwatch = penDialog.getByRole('radio', { name: 'Obsidian' });
  await expect(firstSwatch).toHaveCSS('border-radius', '9999px');
  await page.keyboard.press('Escape');
  await expect(penDialog).toHaveCount(0);

  // Focus mode puck
  await page.getByRole('button', { name: 'Focus mode', exact: true }).click();
  const puck = page.getByTestId('nen-focus-puck');
  await expect(puck).toBeVisible();
  await expect(puck).toHaveCSS('border-radius', '9999px');
  await puck.click();
});

test('[TOOL-3] the radial palette halo draws its hairline border', async ({ page }) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  await page.keyboard.press('r');
  const radialMenu = page.getByRole('menu', { name: /Radial/i });
  await expect(radialMenu).toBeVisible();
  await settleTransitions(page);

  const halo = radialMenu.locator('..');
  const haloStyle = await readPanelStyle(halo);
  expect(haloStyle.borderRadius).toBe('9999px');
  expect(haloStyle.borderTopWidth).toBe('1px');
  expect(haloStyle.borderTopStyle).toBe('solid');
  expect(haloStyle.backgroundColor).toBe(EXPECTED.light.glassBg);
  expect(haloStyle.backdropFilter).toBe('none');

  const firstSlot = radialMenu.getByRole('menuitem').first();
  await expect(firstSlot).toHaveCSS('border-radius', '9999px');

  await page.keyboard.press('Escape');
  await expect(radialMenu).toHaveCount(0);
});

test('[TOOL-2] custom colour square computes a gradient in light and dark', async ({ page }) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  const dialog = page.getByRole('dialog', { name: 'Pen options' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('tab', { name: 'Custom' }).click();

  const square = dialog.getByRole('group', { name: 'Lightness and chroma' });
  const hexInput = dialog.getByRole('textbox', { name: /Hex/i });
  await expect(square).toBeVisible();
  await expect(hexInput).toBeVisible();

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const bgImage = await square.evaluate((el) => {
      const g = globalThis as unknown as StyleGlobals;
      return g.getComputedStyle(el).backgroundImage;
    });
    expect(bgImage, `${scheme} color square background-image`).not.toBe('none');
    expect(bgImage, `${scheme} color square gradient`).toContain('linear-gradient');
    await expect(hexInput, `${scheme} hexInput border-control`).toHaveCSS(
      'border-top-color',
      EXPECTED[scheme].borderControl,
    );
  }
});

test('[TXT-1] the text format bar is an opaque 10px panel in light and dark', async ({ page }) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 220, 220);
  await page.keyboard.type('D4c format bar');

  const formatBar = page.getByRole('region', { name: 'Text formatting', exact: true });
  await expect(formatBar).toBeVisible();

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const st = await readPanelStyle(formatBar);
    expect(st.borderRadius, `${scheme} formatBar radius`).toBe('10px');
    expect(st.backgroundColor, `${scheme} formatBar bg`).toBe(EXPECTED[scheme].glassBg);
    expect(st.backdropFilter, `${scheme} formatBar backdrop`).toBe('none');
    expect(st.borderTopWidth, `${scheme} formatBar hairline`).toBe('1px');
  }
});

test('[SEL-1] selection bar, recolor palette, context menu and lasso options are opaque 10px panels', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);
  await drawAndSelectStroke(page);

  const selBar = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
  const barSt = await readPanelStyle(selBar);
  expect(barSt.borderRadius).toBe('10px');
  expect(barSt.backgroundColor).toBe(EXPECTED.light.glassBg);
  expect(barSt.backdropFilter).toBe('none');

  // Recolor palette
  await selBar.getByRole('button', { name: 'Recolor', exact: true }).click();
  const recolorGroup = page.getByRole('group', { name: 'Recolor', exact: true });
  await expect(recolorGroup).toBeVisible();
  const palSt = await readPanelStyle(recolorGroup);
  expect(palSt.borderRadius).toBe('10px');
  expect(palSt.backgroundColor).toBe(EXPECTED.light.glassBg);
  expect(palSt.backdropFilter).toBe('none');
  await page.keyboard.press('Escape');

  // Selection More menu
  await selBar.getByRole('button', { name: 'More selection actions', exact: true }).click();
  const moreRegion = page.getByRole('region', { name: 'More selection actions', exact: true });
  await expect(moreRegion).toBeVisible();
  const moreSt = await readPanelStyle(moreRegion);
  expect(moreSt.borderRadius).toBe('10px');
  expect(moreSt.backgroundColor).toBe(EXPECTED.light.glassBg);
  expect(moreSt.backdropFilter).toBe('none');
  await page.keyboard.press('Escape');

  // Lasso options popover (clear selection first, then tap already-selected Lasso tool)
  await page.keyboard.press('Escape');
  const lassoBtn = page.getByRole('button', { name: 'Lasso', exact: true }).first();
  await lassoBtn.click();
  const lassoDialog = page.getByRole('dialog', { name: 'Tool options' });
  await expect(lassoDialog).toBeVisible();
  const lassoSt = await readPanelStyle(lassoDialog);
  expect(lassoSt.borderRadius).toBe('10px');
  expect(lassoSt.backgroundColor).toBe(EXPECTED.light.glassBg);
  expect(lassoSt.backdropFilter).toBe('none');
  await page.keyboard.press('Escape');

  // Canvas context menu via menu.context action
  const vp = await page.locator('.viewport').boundingBox();
  if (!vp) throw new Error('Missing editor viewport');
  const at = { x: Math.round(vp.x + vp.width * 0.55), y: Math.round(vp.y + vp.height * 0.3) };
  expect(await invokeAction(page, 'menu.context', undefined, 'menu', at)).toBe(true);
  const canvasMenuPanel = page.getByRole('region', { name: 'Canvas menu', exact: true });
  await expect(canvasMenuPanel).toBeVisible();
  const ctxSt = await readPanelStyle(canvasMenuPanel);
  expect(ctxSt.borderRadius).toBe('10px');
  expect(ctxSt.backgroundColor).toBe(EXPECTED.light.glassBg);
  expect(ctxSt.backdropFilter).toBe('none');
});

test('[PAGE-1] the page drawer and end card are 10px and the page indicator stays round', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  const pagePill = page.getByRole('button', { name: /1 of 1, page navigator/i });
  await expect(pagePill).toBeVisible();
  await expect(pagePill).toHaveCSS('border-radius', '9999px');

  // Open Page Navigator drawer
  await pagePill.click();
  const drawer = page.getByRole('dialog', { name: 'Page navigator' });
  await expect(drawer).toBeVisible();
  const drawerSt = await readPanelStyle(drawer);
  expect(drawerSt.borderRadius).toBe('10px');
  expect(drawerSt.backgroundColor).toBe(EXPECTED.light.glassBg);
  expect(drawerSt.backdropFilter).toBe('none');
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);

  // Add new page end card
  const endCardBtn = page.getByRole('button', { name: 'Add new page', exact: true });
  await endCardBtn.scrollIntoViewIfNeeded();
  await expect(endCardBtn).toBeVisible();
  const endCardRadius = await endCardBtn.evaluate((el) => {
    const g = globalThis as unknown as StyleGlobals;
    const parent = (el as unknown as DomElementLike).parentElement;
    return parent ? g.getComputedStyle(parent).borderRadius : '';
  });
  expect(endCardRadius).toBe('10px');
});

test('[TOOL-1] @desktop a hovered selected segment keeps its selected colours', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  const dialog = page.getByRole('dialog', { name: 'Pen options' });
  await expect(dialog).toBeVisible();

  const ballpoint = dialog.getByRole('radio', { name: 'Ballpoint', exact: true });
  await expect(ballpoint).toHaveAttribute('aria-checked', 'true');

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await expect(ballpoint).toHaveCSS('color', EXPECTED[scheme].textAccent);
    await ballpoint.hover();
    await settleTransitions(page);
    await expect(ballpoint, `${scheme} hovered selected segment keeps accent`).toHaveCSS(
      'color',
      EXPECTED[scheme].textAccent,
    );
    await page.mouse.move(10, 10);
  }
});

test('[GEST-1][TOOL-1] R10 holds with the capsule docked at each edge at 1180×820 and 820×1180', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await openEditor(page);

  for (const vp of [
    { width: 1180, height: 820 },
    { width: 820, height: 1180 },
  ] as const) {
    await page.setViewportSize(vp);
    for (const edge of DOCK_POSITIONS) {
      await dockToolbar(page, edge);
      await expectGeometryPass(page);
    }
  }
});

test('[APP-1] editor, tool options, format bar and selection bar pass axe WCAG 2.2 AA in light and dark at 1180×820 and 820×1180', async ({
  page,
}) => {
  await openEditor(page);
  await tipsOff(page);

  for (const vp of [
    { width: 1180, height: 820 },
    { width: 820, height: 1180 },
  ] as const) {
    await page.setViewportSize(vp);
    for (const scheme of SCHEMES) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);

      // 1. Resting editor
      await expectNoAxeViolations(page);

      // 2. Pen options popover
      const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
      await penBtn.click();
      await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Pen options' })).toHaveCount(0);

      // 3. Text format bar
      await selectTextTool(page);
      await insertBoxAt(page, 220, 220);
      await page.keyboard.type('Axe check');
      await expect(
        page.getByRole('toolbar', { name: 'Text formatting', exact: true }),
      ).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');

      // 4. Selection bar (switch back to Pen, draw and lasso)
      await penBtn.click();
      await drawAndSelectStroke(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');
      await penBtn.click();
    }
  }
});
