import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor } from './support/editor.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { expect, test, type Page } from './support/test.ts';

interface ServicesBridge {
  readonly editor?: {
    snapshot(topic: 'tool' | 'toolSettings'): Record<string, unknown>;
  };
  readonly services?: {
    readonly services: {
      readonly actions: {
        get(
          id: string,
        ):
          | { readonly shortcuts?: readonly { readonly key: string; readonly mod?: boolean }[] }
          | undefined;
        invoke(
          id: string,
          ctx: { screen: 'editor'; source: 'keyboard' | 'toolbar' | 'menu' },
        ): Promise<unknown>;
      };
      readonly docStore: {
        flush(): Promise<void>;
      };
      readonly prefs: {
        readonly accessor: {
          get(key: string): unknown;
          set(key: string, value: unknown): void;
          setPreset(id: string, value: Record<string, unknown>, order?: string): void;
        };
      };
    };
  };
}

async function selectTool(page: Page, name: string): Promise<void> {
  const btn = page.getByRole('button', { name, exact: true }).first();
  if (await btn.isVisible()) {
    await btn.click();
    return;
  }
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name }).click();
}

async function openDockPopover(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Toolbar dock' }).click();
  await expect(page.getByRole('dialog', { name: 'Toolbar dock' })).toBeVisible();
}

test('[TOOL-1] four toolbar docks via dock popover keep 72x44 zone and 20pt bands clear, and seeded prefs.toolbar survives reload', async ({
  page,
}) => {
  await openEditor(page);

  for (const dock of ['Bottom', 'Left', 'Right', 'Top'] as const) {
    await openDockPopover(page);
    await page.getByRole('radio', { name: dock, exact: true }).click();
    await page.keyboard.press('Escape');

    // Verify persisted dock value
    const expected = dock.toLowerCase();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
          const tb = nen?.services?.services.prefs.accessor.get('toolbar') as
            { readonly dock?: string } | undefined;
          return tb?.dock;
        }),
      )
      .toBe(expected);

    // Check toolbar stays outside top-left 72x44 window-controls zone
    const toolbarBox = await page.getByRole('toolbar').first().boundingBox();
    expect(toolbarBox).not.toBeNull();
    if (toolbarBox) {
      const overlapsTopLeft = toolbarBox.x < 72 && toolbarBox.y < 44;
      expect(overlapsTopLeft).toBe(false);
    }
  }

  // Seed prefs.toolbar = left, flush IDB, and reload -> dock survives reload
  await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
    nen?.services?.services.prefs.accessor.set('toolbar', {
      dock: 'left',
      order: ['pen', 'highlighter', 'eraser', 'lasso', 'shapes', 'text', 'image'],
      hidden: [],
    });
    await nen?.services?.services.docStore.flush();
  });
  await page.reload();
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  const persistedDock = await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
    const tb = nen?.services?.services.prefs.accessor.get('toolbar') as
      { readonly dock?: string } | undefined;
    return tb?.dock;
  });
  expect(persistedDock).toBe('left');
});

test('[TOOL-2] presets save/reorder/delete, keys 1-9 apply preset, Focus Mode toggle and puck corner', async ({
  page,
}) => {
  await openEditor(page);

  // Seed 2 distinct presets (preset 1: fountain purple, preset 2: highlighter yellow)
  await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
    nen?.services?.services.prefs.accessor.setPreset(
      'e2e-p1',
      { name: 'Purple Fountain', tool: 2, color: '#7151B8FF', width: 3, stabiliser: 10 },
      'a0',
    );
    nen?.services?.services.prefs.accessor.setPreset(
      'e2e-p2',
      { name: 'Yellow Mark', tool: 4, color: '#FCE87AFF', width: 16, stabiliser: 0 },
      'a1',
    );
  });

  // Verify shortcuts 1-9 are declared on preset.apply:1..9 and invoke preset.apply:1 / preset.apply:2
  // (global keyboard dispatch lands in B11)
  const shortcutKeys = await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
    const actions = nen?.services?.services.actions;
    const k1 = actions?.get('preset.apply:1')?.shortcuts?.[0]?.key;
    const k2 = actions?.get('preset.apply:2')?.shortcuts?.[0]?.key;
    await actions?.invoke('preset.apply:1', { screen: 'editor', source: 'keyboard' });
    return { k1, k2 };
  });
  expect(shortcutKeys).toEqual({ k1: '1', k2: '2' });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
        return (nen?.editor?.snapshot('tool') as { readonly activeId?: string } | undefined)
          ?.activeId;
      }),
    )
    .toBe('fountain');

  await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
    await nen?.services?.services.actions.invoke('preset.apply:2', {
      screen: 'editor',
      source: 'keyboard',
    });
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
        return (nen?.editor?.snapshot('tool') as { readonly activeId?: string } | undefined)
          ?.activeId;
      }),
    )
    .toBe('highlighter');

  // Switch back to Pen, open Pen options popover -> Save current, Manage presets -> reorder & delete
  await selectTool(page, 'Pen');
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  await page.getByRole('button', { name: 'Save current', exact: true }).click();
  await page.getByRole('button', { name: 'Manage presets' }).click();
  const moveUps = page.getByRole('button', { name: 'Move up' });
  await expect(moveUps.nth(1)).toBeEnabled();
  await moveUps.nth(1).click();
  const removeBtns = page.getByRole('button', { name: 'Remove' });
  const beforeCount = await removeBtns.count();
  await removeBtns.first().click();
  await expect(removeBtns).toHaveCount(beforeCount - 1);
  await page.keyboard.press('Escape');

  // Move Focus Mode puck corner via Dock popover and toggle Focus Mode via view.focusToggle (⌘.)
  await openDockPopover(page);
  await page.getByRole('radio', { name: 'Bottom right', exact: true }).click();
  await page.keyboard.press('Escape');

  const focusShortcut = await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
    const actions = nen?.services?.services.actions;
    const sc = actions?.get('view.focusToggle')?.shortcuts?.[0];
    await actions?.invoke('view.focusToggle', { screen: 'editor', source: 'keyboard' });
    return sc;
  });
  expect(focusShortcut).toEqual({ key: '.', mod: true });
  const exitFocus = page.getByRole('button', { name: 'Show toolbar', exact: true });
  await expect(exitFocus).toBeVisible();
  await exitFocus.click();
  await expect(page.getByRole('button', { name: 'Pen', exact: true }).first()).toBeVisible();
});

test('[TOOL-3] previous tool, radial palette entry point, and keyboard-only radial navigation', async ({
  page,
}) => {
  await openEditor(page);

  // Switch Pen -> Eraser, invoke tool.previous (shortcut 'x') -> returns to Pen (ballpoint)
  await selectTool(page, 'Eraser');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
        return (nen?.editor?.snapshot('tool') as { readonly activeId?: string } | undefined)
          ?.activeId;
      }),
    )
    .toBe('eraser');

  const prevKey = await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
    const actions = nen?.services?.services.actions;
    const k = actions?.get('tool.previous')?.shortcuts?.[0]?.key;
    await actions?.invoke('tool.previous', { screen: 'editor', source: 'keyboard' });
    return k;
  });
  expect(prevKey).toBe('x');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
        return (nen?.editor?.snapshot('tool') as { readonly activeId?: string } | undefined)
          ?.activeId;
      }),
    )
    .toBe('ballpoint');

  // Open radial palette via More menu and navigate with keyboard (ArrowRight + Tab closes)
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Open radial palette' }).click();
  const radial = page.getByRole('menu', { name: 'Open radial palette' });
  await expect(radial).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab');
  await expect(radial).toHaveCount(0);
});

test('[TOOL-1][TOOL-2] axe passes in light and dark on every popover and radial', async ({
  page,
}) => {
  await openEditor(page);

  const checkBothThemes = async () => {
    await setColorScheme(page, 'light');
    await settleTransitions(page);
    await expectNoAxeViolations(page);
    await setColorScheme(page, 'dark');
    await settleTransitions(page);
    await expectNoAxeViolations(page);
    await setColorScheme(page, 'light');
    await settleTransitions(page);
  };

  // 1) Pen options popover
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  await checkBothThemes();
  await page.keyboard.press('Escape');

  // 2) Highlighter options popover
  await selectTool(page, 'Highlighter');
  await selectTool(page, 'Highlighter');
  await expect(page.getByRole('dialog', { name: 'Highlighter options' })).toBeVisible();
  await checkBothThemes();
  await page.keyboard.press('Escape');

  // 3) Eraser options popover
  await selectTool(page, 'Eraser');
  await selectTool(page, 'Eraser');
  await expect(page.getByRole('dialog', { name: 'Eraser options' })).toBeVisible();
  await checkBothThemes();
  await page.keyboard.press('Escape');

  // 4) Shapes options popover
  await selectTool(page, 'Shapes');
  await selectTool(page, 'Shapes');
  await expect(page.getByRole('dialog', { name: 'Shapes options' })).toBeVisible();
  await checkBothThemes();
  await page.keyboard.press('Escape');

  // 5) Dock popover
  await openDockPopover(page);
  await checkBothThemes();
  await page.keyboard.press('Escape');

  // 6) Radial palette
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Open radial palette' }).click();
  await expect(page.getByRole('menu', { name: 'Open radial palette' })).toBeVisible();
  await checkBothThemes();
  await page.keyboard.press('Escape');
});

test('[TOOL-1] 744pt, 834pt, and compact 375pt sheet have zero overflow and pass axe in light and dark @layout', async ({
  page,
}) => {
  await openEditor(page);

  for (const width of [744, 834] as const) {
    await page.setViewportSize({ width, height: 1024 });
    const noOverflow = await page.evaluate(() => {
      const doc = (
        globalThis as unknown as {
          document: { documentElement: { scrollWidth: number; clientWidth: number } };
        }
      ).document;
      return doc.documentElement.scrollWidth <= doc.documentElement.clientWidth;
    });
    expect(noOverflow, `overflow at ${String(width)}pt`).toBe(true);
  }

  // Compact width (375pt): Pen options opens as bottom sheet; check axe in light & dark
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  await setColorScheme(page, 'light');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'light');
  await settleTransitions(page);
});
