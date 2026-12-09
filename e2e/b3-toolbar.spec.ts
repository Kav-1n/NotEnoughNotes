import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor } from './support/editor.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { waitForAnimations } from './support/settle.ts';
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
      readonly device: {
        get(key: string): unknown;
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
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const btn = page.getByRole('button', { name: new RegExp(`^${escaped}(, locked)?$`) }).first();
  if (await btn.isVisible()) {
    await btn.click();
    return;
  }
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${escaped}(, locked)?$`) }).click();
}

async function openDockPopover(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Toolbar dock' }).click();
  await expect(page.getByRole('dialog', { name: 'Toolbar dock' })).toBeVisible();
}

async function waitTwoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as {
          requestAnimationFrame(cb: () => void): number;
        };
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
}

test('[TOOL-1] four toolbar docks via popover and drag-to-dock keep 72x44 zone and 20pt bands clear; seeded dock/order/hidden survive reload', async ({
  page,
}) => {
  await openEditor(page);

  const readDock = () =>
    page.evaluate(() => {
      const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
      const tb = nen?.services?.services.prefs.accessor.get('toolbar') as
        { readonly dock?: string } | undefined;
      return tb?.dock;
    });

  // B3-fix2 ruling 5: drag blank toolbar capsule background > 24pt toward bottom edge to dock Bottom
  const vp = page.viewportSize() ?? { width: 1180, height: 820 };
  await page.evaluate(
    ({ vh }) => {
      interface DomEl {
        getBoundingClientRect(): { left: number; top: number; width: number; height: number };
        dispatchEvent(ev: unknown): boolean;
      }
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init: Record<string, unknown>) => unknown;
        document: { querySelector(s: string): DomEl | null };
      };
      const bar = g.document.querySelector('[role="toolbar"]');
      if (!bar) throw new Error('missing toolbar');
      const r = bar.getBoundingClientRect();
      const startX = r.left + 2;
      const startY = r.top + 2;
      const init = (x: number, y: number, buttons: number) => ({
        bubbles: true,
        cancelable: true,
        pointerId: 42,
        pointerType: 'touch',
        button: 0,
        buttons,
        clientX: x,
        clientY: y,
        isPrimary: true,
      });
      bar.dispatchEvent(new g.PointerEvent('pointerdown', init(startX, startY, 1)));
      bar.dispatchEvent(new g.PointerEvent('pointermove', init(startX, startY + 60, 1)));
      bar.dispatchEvent(new g.PointerEvent('pointermove', init(startX, vh - 40, 1)));
      bar.dispatchEvent(new g.PointerEvent('pointerup', init(startX, vh - 40, 0)));
    },
    { vh: vp.height },
  );
  await expect.poll(readDock).toBe('bottom');

  for (const dock of ['Bottom', 'Left', 'Right', 'Top'] as const) {
    await openDockPopover(page);
    await page.getByRole('radio', { name: dock, exact: true }).click();
    await page.keyboard.press('Escape');

    // Verify persisted dock value
    const expected = dock.toLowerCase();
    await expect.poll(readDock).toBe(expected);

    // Check toolbar stays outside top-left 72x44 zone AND respects 20pt edge bands (ruling 5)
    const toolbarBox = await page.getByRole('toolbar').first().boundingBox();
    expect(toolbarBox).not.toBeNull();
    if (toolbarBox) {
      const overlapsTopLeft = toolbarBox.x < 72 && toolbarBox.y < 44;
      expect(overlapsTopLeft).toBe(false);
      if (expected === 'left') {
        expect(toolbarBox.x).toBeGreaterThanOrEqual(19.5);
      } else if (expected === 'right') {
        expect(toolbarBox.x + toolbarBox.width).toBeLessThanOrEqual(vp.width - 19.5);
      } else if (expected === 'bottom') {
        expect(toolbarBox.y + toolbarBox.height).toBeLessThanOrEqual(vp.height - 19.5);
      } else if (expected === 'top') {
        expect(toolbarBox.y).toBeGreaterThanOrEqual(19.5);
      }
    }
  }

  // Seed prefs.toolbar = left with custom order (eraser before pen) and hidden (shapes), flush IDB, reload
  await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
    nen?.services?.services.prefs.accessor.set('toolbar', {
      dock: 'left',
      order: ['eraser', 'pen', 'highlighter', 'lasso', 'shapes', 'text', 'image'],
      hidden: ['shapes'],
    });
    await nen?.services?.services.docStore.flush();
  });
  await page.reload();
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  expect(await readDock()).toBe('left');

  // Verify custom order (Eraser precedes Pen in left vertical toolbar) and hidden Shapes moved to More
  const toolbar = page.getByRole('toolbar').first();
  const eraserBox = await toolbar
    .getByRole('button', { name: 'Eraser', exact: true })
    .boundingBox();
  const penBox = await toolbar.getByRole('button', { name: 'Pen', exact: true }).boundingBox();
  expect(eraserBox).not.toBeNull();
  expect(penBox).not.toBeNull();
  if (eraserBox && penBox) {
    expect(eraserBox.y).toBeLessThan(penBox.y);
  }
  await expect(toolbar.getByRole('button', { name: /^Shapes(, locked)?$/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /^Shapes(, locked)?$/ })).toBeVisible();
  await page.keyboard.press('Escape');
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

  // B3-fix2 ruling 5: verify puck actually sits in bottom-right quadrant after clicking Bottom right
  const vp = page.viewportSize() ?? { width: 1180, height: 820 };
  const brBox = await exitFocus.boundingBox();
  expect(brBox).not.toBeNull();
  if (brBox) {
    expect(brBox.x + brBox.width / 2).toBeGreaterThan(vp.width / 2);
    expect(brBox.y + brBox.height / 2).toBeGreaterThan(vp.height / 2);
  }

  // Drag the puck to the bottom-left corner and verify toolbar.puckCorner updates
  await exitFocus.evaluate((rawEl) => {
    const el = rawEl as unknown as {
      getBoundingClientRect(): { left: number; top: number; width: number; height: number };
      dispatchEvent(ev: unknown): boolean;
    };
    const g = globalThis as unknown as {
      PointerEvent: new (type: string, init: Record<string, unknown>) => unknown;
    };
    const r = el.getBoundingClientRect();
    const sx = r.left + r.width / 2;
    const sy = r.top + r.height / 2;
    const init = (x: number, y: number, buttons: number) => ({
      bubbles: true,
      cancelable: true,
      pointerId: 55,
      pointerType: 'touch',
      button: 0,
      buttons,
      clientX: x,
      clientY: y,
      isPrimary: true,
    });
    el.dispatchEvent(new g.PointerEvent('pointerdown', init(sx, sy, 1)));
    el.dispatchEvent(new g.PointerEvent('pointermove', init(sx - 40, sy, 1)));
    el.dispatchEvent(new g.PointerEvent('pointermove', init(40, sy, 1)));
    el.dispatchEvent(new g.PointerEvent('pointerup', init(40, sy, 0)));
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
        return nen?.services?.services.device.get('toolbar.puckCorner');
      }),
    )
    .toBe('bottomLeft');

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

  // B3-fix2 ruling 5: open radial by long-press on Focus Mode puck at top-left edge,
  // and verify radial stays inside 20pt edge bands and outside top-left 72x44 zone
  await openDockPopover(page);
  await page.getByRole('radio', { name: 'Top left', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    const nen = (globalThis as unknown as { __nen?: ServicesBridge }).__nen;
    await nen?.services?.services.actions.invoke('view.focusToggle', {
      screen: 'editor',
      source: 'keyboard',
    });
  });
  const puck = page.getByRole('button', { name: 'Show toolbar', exact: true });
  await expect(puck).toBeVisible();
  await puck.evaluate((rawEl) => {
    const el = rawEl as unknown as {
      getBoundingClientRect(): { left: number; top: number; width: number; height: number };
      dispatchEvent(ev: unknown): boolean;
    };
    const g = globalThis as unknown as {
      PointerEvent: new (type: string, init: Record<string, unknown>) => unknown;
    };
    const r = el.getBoundingClientRect();
    el.dispatchEvent(
      new g.PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerId: 61,
        pointerType: 'touch',
        button: 0,
        buttons: 1,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
        isPrimary: true,
      }),
    );
  });
  await expect(radial).toBeVisible({ timeout: 2000 });
  await settleTransitions(page);
  await waitForAnimations(page);
  const vp = page.viewportSize() ?? { width: 1180, height: 820 };
  // The menu sits inside the halo's 1 px border (2 px under high contrast); measure the halo that placement clamps.
  const radialBox = await radial.locator('xpath=..').boundingBox();
  expect(radialBox).not.toBeNull();
  if (radialBox) {
    expect(radialBox.x).toBeGreaterThanOrEqual(19.5);
    expect(radialBox.y).toBeGreaterThanOrEqual(19.5);
    expect(radialBox.x + radialBox.width).toBeLessThanOrEqual(vp.width - 19.5);
    expect(radialBox.y + radialBox.height).toBeLessThanOrEqual(vp.height - 19.5);
    expect(radialBox.x < 72 && radialBox.y < 44).toBe(false);
    // B3-fix3 ruling 3: top-left puck opens radial clamped right below 72x44 zone at (20 ± 1, 44 ± 1)
    expect(Math.abs(radialBox.x - 20)).toBeLessThanOrEqual(1);
    expect(Math.abs(radialBox.y - 44)).toBeLessThanOrEqual(1);
  }
  await page.keyboard.press('Escape');
  await expect(radial).toHaveCount(0);
});

async function checkBothThemes(page: Page): Promise<void> {
  await setColorScheme(page, 'light');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'light');
  await settleTransitions(page);
}

test('[TOOL-1][TOOL-2] axe passes in light and dark on pen, highlighter, and eraser popovers', async ({
  page,
}) => {
  await openEditor(page);

  // 1) Pen options popover
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  await checkBothThemes(page);
  await page.keyboard.press('Escape');

  // 2) Highlighter options popover
  await selectTool(page, 'Highlighter');
  await selectTool(page, 'Highlighter');
  await expect(page.getByRole('dialog', { name: 'Highlighter options' })).toBeVisible();
  await checkBothThemes(page);
  await page.keyboard.press('Escape');

  // 3) Eraser options popover
  await selectTool(page, 'Eraser');
  await selectTool(page, 'Eraser');
  await expect(page.getByRole('dialog', { name: 'Eraser options' })).toBeVisible();
  await checkBothThemes(page);
  await page.keyboard.press('Escape');
});

test('[TOOL-1][TOOL-2] axe passes in light and dark on shapes popover, dock popover, and radial', async ({
  page,
}) => {
  await openEditor(page);

  // 4) Shapes options popover
  await selectTool(page, 'Shapes');
  await selectTool(page, 'Shapes');
  await expect(page.getByRole('dialog', { name: 'Shapes options' })).toBeVisible();
  await checkBothThemes(page);
  await page.keyboard.press('Escape');

  // 5) Dock popover
  await openDockPopover(page);
  await checkBothThemes(page);
  await page.keyboard.press('Escape');

  // 6) Radial palette
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Open radial palette' }).click();
  await expect(page.getByRole('menu', { name: 'Open radial palette' })).toBeVisible();
  await checkBothThemes(page);
  await page.keyboard.press('Escape');
});

test('[TOOL-1] all layout widths (320, 507, 744, 834, 1024, 1366) in portrait and landscape have zero horizontal overflow', async ({
  page,
}) => {
  await openEditor(page);

  const viewports: readonly (readonly [number, number])[] = [
    [320, 568],
    [507, 1024],
    [744, 1133],
    [1133, 744],
    [834, 1194],
    [1194, 834],
    [1024, 1366],
    [1366, 1024],
  ];
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height });
    await waitTwoFrames(page);
    const noOverflow = await page.evaluate(() => {
      const doc = (
        globalThis as unknown as {
          document: { documentElement: { scrollWidth: number; clientWidth: number } };
        }
      ).document;
      return doc.documentElement.scrollWidth <= doc.documentElement.clientWidth;
    });
    expect(noOverflow, `overflow at ${String(width)}x${String(height)}`).toBe(true);
  }
});

test('[TOOL-1] 744pt, 834pt, compact 375pt sheet, and 320pt puck-corner >= 44pt targets have zero overflow and pass axe @layout', async ({
  page,
}) => {
  await openEditor(page);

  for (const width of [744, 834] as const) {
    await page.setViewportSize({ width, height: 1024 });
    await waitTwoFrames(page);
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

  // B3-fix2 ruling 6: at 320pt width, every puck-corner button in DockPopover is >= 44x44 pt
  await page.setViewportSize({ width: 320, height: 640 });
  await openDockPopover(page);
  const cornerRadios = page
    .getByRole('radiogroup', { name: 'Focus puck corner' })
    .getByRole('radio');
  await expect(cornerRadios).toHaveCount(5);
  for (let i = 0; i < 5; i++) {
    const box = await cornerRadios.nth(i).boundingBox();
    expect(box, `puck corner button ${String(i)}`).not.toBeNull();
    if (box) {
      expect(box.width, `puck corner ${String(i)} width`).toBeGreaterThanOrEqual(44);
      expect(box.height, `puck corner ${String(i)} height`).toBeGreaterThanOrEqual(44);
    }
  }
  await page.keyboard.press('Escape');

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
