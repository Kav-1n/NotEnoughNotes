import AxeBuilder from '@axe-core/playwright';
import { NEN_AXE_TAGS } from './support/axe.ts';
import { openNotebook, strokeCount } from './support/editor.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test, type Page } from './support/test.ts';

interface NenBridge {
  readonly __nen?: {
    readonly services?: {
      seedNotebook(input: {
        pages: number;
        strokesPerPage: number;
        title: string;
      }): Promise<{ notebookId: string; pageIds: readonly string[] }>;
      readonly services?: {
        readonly actions?: {
          invoke(id: string, ctx: { screen: string; source: string }): Promise<boolean>;
        };
      };
    };
    readonly editor?: {
      strokeIds(): string[];
      snapshot(topic: 'selection'): {
        readonly empty: boolean;
        readonly strokeIds: readonly string[];
        readonly itemIds: readonly string[];
      };
    };
    readonly elements?: {
      open(): void;
      count(): number;
      stampFirst(): boolean;
    };
  };
}

async function openElementsFromToolbar(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Elements', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Elements' })).toBeVisible();
}

async function invokeAction(page: Page, id: string): Promise<boolean> {
  return page.evaluate(async (actionId) => {
    const actions = (globalThis as unknown as NenBridge).__nen?.services?.services?.actions;
    if (!actions) return false;
    return actions.invoke(actionId, { screen: 'editor', source: 'toolbar' });
  }, id);
}

async function getSelectionCounts(
  page: Page,
): Promise<{ readonly strokes: number; readonly items: number }> {
  return page.evaluate(() => {
    const sel = (globalThis as unknown as NenBridge).__nen?.editor?.snapshot('selection');
    return {
      strokes: sel?.strokeIds.length ?? 0,
      items: sel?.itemIds.length ?? 0,
    };
  });
}

async function getElementsCount(page: Page): Promise<number> {
  return page.evaluate(() => (globalThis as unknown as NenBridge).__nen?.elements?.count() ?? -1);
}

test.describe('B3e — Elements (stickers)', () => {
  test('[INK-10] save lassoed ink skipping text box, rename via toast, stamp in another notebook, undo/redo, delete, and persist across reload', async ({
    page,
  }) => {
    await openNotebook(page, 1);

    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    // Draw two ink strokes on Notebook A (points are relative to canvas)
    const rx = box.width * 0.4;
    const ry = box.height * 0.35;
    await drawPenStroke(page, canvas, [
      { x: rx - 40, y: ry - 20 },
      { x: rx, y: ry + 20 },
      { x: rx + 40, y: ry - 20 },
    ]);
    await drawPenStroke(page, canvas, [
      { x: rx - 35, y: ry + 30 },
      { x: rx + 35, y: ry + 30 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(2);

    // Insert a text box on the same page so selection includes non-ink
    await page.getByRole('button', { name: 'Text box', exact: true }).click();
    await page.mouse.click(box.x + rx + 80, box.y + ry);
    await page.keyboard.type('Skip me');
    // Exit text editing by switching to Lasso and selecting all
    await page.getByRole('button', { name: 'Lasso', exact: true }).click();
    await invokeAction(page, 'edit.selectAll');

    await expect.poll(async () => (await getSelectionCounts(page)).strokes).toBe(2);

    // Tap "Add to Elements" on SelectionActionBar
    const addBtn = page.getByRole('button', { name: 'Add to Elements', exact: true });
    await expect(addBtn).toBeVisible();
    await addBtn.click();

    // E3: popover does NOT open automatically; single toast carries saved + skipped notice + Rename button
    await expect(page.getByRole('dialog', { name: 'Elements' })).toHaveCount(0);
    const toast = page.getByTestId('nen-toast-pill');
    const toastRenameBtn = toast.getByRole('button', { name: 'Rename', exact: true });
    await expect(toastRenameBtn).toBeVisible();
    await expect(toast).toContainText(/text boxes and images were skipped/i);

    // Click Rename on toast -> opens Elements popover with inline rename input focused
    await toastRenameBtn.click();
    await expect(page.getByRole('dialog', { name: 'Elements' })).toBeVisible();
    const renameInput = page.getByRole('textbox', { name: 'Rename Element' });
    await expect(renameInput).toBeVisible();
    await renameInput.fill('Star Sticker');
    await renameInput.press('Enter');
    await expect(page.getByRole('button', { name: 'Star Sticker', exact: true })).toBeVisible();

    // Close Elements popover
    await page.getByRole('button', { name: 'Close Elements', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Elements' })).toHaveCount(0);

    // Seed and switch to Notebook B
    const nbB = await page.evaluate(async () => {
      const services = (globalThis as unknown as NenBridge).__nen?.services;
      if (!services) throw new Error('Missing services hooks');
      return services.seedNotebook({ title: 'Notebook B', pages: 1, strokesPerPage: 0 });
    });
    await page.goto(`./#/n/${encodeURIComponent(nbB.notebookId)}`);
    await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
    await page.waitForFunction(() => Boolean((globalThis as unknown as NenBridge).__nen?.elements));
    await expect.poll(() => strokeCount(page)).toBe(0);

    // Open Elements and 1-tap stamp onto Notebook B
    await openElementsFromToolbar(page);
    await page.getByRole('button', { name: 'Star Sticker', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Elements' })).toHaveCount(0);

    // Stamped strokes appear and are selected
    await expect.poll(() => strokeCount(page)).toBe(2);
    await expect.poll(async () => (await getSelectionCounts(page)).strokes).toBe(2);

    // Single Undo removes the entire stamp; single Redo restores it
    await invokeAction(page, 'history.undo');
    await expect.poll(() => strokeCount(page)).toBe(0);
    await invokeAction(page, 'history.redo');
    await expect.poll(() => strokeCount(page)).toBe(2);

    // Delete element from Elements; Notebook B's stamped strokes stay intact
    await openElementsFromToolbar(page);
    await page.getByRole('button', { name: 'Options for Star Sticker', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('No elements yet')).toBeVisible();
    await expect.poll(() => strokeCount(page)).toBe(2);
    await page.getByRole('button', { name: 'Close Elements', exact: true }).click();

    // Save a fresh element and verify IndexedDB persistence across reload
    await invokeAction(page, 'edit.selectAll');
    await page.getByRole('button', { name: 'Add to Elements', exact: true }).click();
    await expect.poll(() => getElementsCount(page)).toBe(1);

    await page.reload();
    await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
    await page.waitForFunction(() => Boolean((globalThis as unknown as NenBridge).__nen?.elements));
    await expect.poll(() => getElementsCount(page)).toBe(1);
  });

  test('[INK-10] @layout geometry sweep, light/dark screenshots, and axe audit', async ({
    page,
  }, testInfo) => {
    await openNotebook(page, 1);

    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    // Draw a stroke and save two elements so the grid is populated
    const rx = box.width * 0.4;
    const ry = box.height * 0.35;
    await drawPenStroke(page, canvas, [
      { x: rx - 30, y: ry - 20 },
      { x: rx + 30, y: ry + 20 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(2);

    // Light & dark screenshots + axe audit on Popover (1180x820)
    await page.setViewportSize({ width: 1180, height: 820 });
    await setColorScheme(page, 'light');
    await openElementsFromToolbar(page);
    await settleTransitions(page);
    await shot(page, testInfo, 'popover-light');

    const lightAxe = await new AxeBuilder({ page })
      .include('[role="dialog"][aria-label="Elements"]')
      .withTags([...NEN_AXE_TAGS])
      .analyze();
    expect(lightAxe.violations).toEqual([]);

    await setColorScheme(page, 'dark');
    await settleTransitions(page);
    await shot(page, testInfo, 'popover-dark');

    const darkAxe = await new AxeBuilder({ page })
      .include('[role="dialog"][aria-label="Elements"]')
      .withTags([...NEN_AXE_TAGS])
      .analyze();
    expect(darkAxe.violations).toEqual([]);

    // Compact Sheet screenshots (375x812) in light & dark
    await page.setViewportSize({ width: 375, height: 812 });
    await setColorScheme(page, 'light');
    await settleTransitions(page);
    await expect(page.getByRole('dialog', { name: 'Elements' })).toBeVisible();
    await shot(page, testInfo, 'sheet-light');

    await setColorScheme(page, 'dark');
    await settleTransitions(page);
    await shot(page, testInfo, 'sheet-dark');

    // @layout width sweep across all 11 widths (both orientations / heights)
    await setColorScheme(page, 'light');
    const widths = [320, 375, 506, 507, 678, 768, 820, 834, 1024, 1194, 1366] as const;
    for (const width of widths) {
      for (const height of [667, 900]) {
        await page.setViewportSize({ width, height });
        const dialog = page.getByRole('dialog', { name: 'Elements' });
        await expect(dialog).toBeVisible();
        // Compact (< 507) uses Sheet (aria-modal="true"); medium+ (>= 507) uses Popover (aria-modal="false")
        await expect(dialog).toHaveAttribute('aria-modal', width < 507 ? 'true' : 'false');
        const rect = await dialog.boundingBox();
        expect(rect).not.toBeNull();
        if (rect) {
          expect(rect.x).toBeGreaterThanOrEqual(-1);
          expect(rect.x + rect.width).toBeLessThanOrEqual(width + 1);
          expect(rect.y + rect.height).toBeLessThanOrEqual(height + 1);
        }

        // Verify interactive touch targets inside the dialog are >= 44x44
        const menuBtns = dialog.locator('button[aria-haspopup="menu"]');
        const firstMenuBox = await menuBtns.first().boundingBox();
        expect(firstMenuBox).not.toBeNull();
        if (firstMenuBox) {
          expect(firstMenuBox.width).toBeGreaterThanOrEqual(43.5);
          expect(firstMenuBox.height).toBeGreaterThanOrEqual(43.5);
        }
      }
    }
  });
});
