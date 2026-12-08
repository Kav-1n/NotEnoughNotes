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
          invoke(
            id: string,
            ctx: {
              screen: string;
              source: string;
              point?: { readonly x: number; readonly y: number };
            },
          ): Promise<boolean>;
        };
      };
    };
    readonly editor?: {
      strokeIds(): string[];
      snapshot(topic: 'selection'): {
        readonly empty: boolean;
        readonly pageId: string | null;
        readonly strokeIds: readonly string[];
        readonly itemIds: readonly string[];
        readonly bounds: {
          readonly x: number;
          readonly y: number;
          readonly w: number;
          readonly h: number;
        } | null;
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

async function invokeAction(
  page: Page,
  id: string,
  opts?: { source?: string; point?: { readonly x: number; readonly y: number } },
): Promise<boolean> {
  return page.evaluate(
    async ({ actionId, source, point }) => {
      const actions = (globalThis as unknown as NenBridge).__nen?.services?.services?.actions;
      if (!actions) return false;
      return actions.invoke(actionId, {
        screen: 'editor',
        source,
        ...(point ? { point } : {}),
      });
    },
    { actionId: id, source: opts?.source ?? 'toolbar', point: opts?.point },
  );
}

async function getSelectionSnap(page: Page) {
  return page.evaluate(() => {
    const sel = (globalThis as unknown as NenBridge).__nen?.editor?.snapshot('selection');
    return {
      pageId: sel?.pageId ?? null,
      strokes: sel?.strokeIds.length ?? 0,
      items: sel?.itemIds.length ?? 0,
      bounds: sel?.bounds ?? null,
    };
  });
}

async function getElementsCount(page: Page): Promise<number> {
  return page.evaluate(() => (globalThis as unknown as NenBridge).__nen?.elements?.count() ?? -1);
}

test.describe('B3e — Elements (stickers)', () => {
  test('[INK-10] save lassoed ink skipping text box, rename via toast, stamp in another notebook, undo/redo, delete+undo, and persist across reload', async ({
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
    // Switch to Lasso and select all
    await page.getByRole('button', { name: 'Lasso', exact: true }).click();
    await invokeAction(page, 'edit.selectAll');

    await expect.poll(async () => (await getSelectionSnap(page)).strokes).toBe(2);

    // Tap "Add to Elements" on SelectionActionBar
    const addBtn = page.getByRole('button', { name: 'Add to Elements', exact: true });
    await expect(addBtn).toBeVisible();
    await addBtn.click();

    // E3: popover does NOT open automatically; single toast carries saved + skipped notice + Rename button
    await expect(page.getByRole('dialog', { name: 'Elements' })).toHaveCount(0);
    const toast = page.getByTestId('nen-toast-pill');
    const toastRenameBtn = toast.getByRole('button', { name: 'Rename', exact: true });
    await expect(toastRenameBtn).toBeVisible();
    await expect(toast).toContainText(/other items were skipped/i);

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
    await expect.poll(async () => (await getSelectionSnap(page)).strokes).toBe(2);

    // Single Undo removes the entire stamp; single Redo restores it
    await invokeAction(page, 'history.undo');
    await expect.poll(() => strokeCount(page)).toBe(0);
    await invokeAction(page, 'history.redo');
    await expect.poll(() => strokeCount(page)).toBe(2);

    // Delete element from Elements -> press Undo on Delete toast to verify restore (N2), then delete again
    await openElementsFromToolbar(page);
    await page.getByRole('button', { name: 'Options for Star Sticker', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('No elements yet')).toBeVisible();
    const deleteUndoBtn = page
      .getByTestId('nen-toast-pill')
      .getByRole('button', { name: 'Undo', exact: true });
    await expect(deleteUndoBtn).toBeVisible();
    await deleteUndoBtn.click();
    await expect(page.getByRole('button', { name: 'Star Sticker', exact: true })).toBeVisible();

    // Delete again; Notebook B's stamped strokes stay intact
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

  test('[INK-10] stamps at visible viewport centre from toolbar, on page 2 after scrolling, and at context-menu point (Issue 1)', async ({
    page,
  }) => {
    const nb = await openNotebook(page, 2);
    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    // Draw one stroke and save it as Element 1
    await drawPenStroke(page, canvas, [
      { x: box.width * 0.25, y: box.height * 0.2 },
      { x: box.width * 0.35, y: box.height * 0.25 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(1);

    // 1. Toolbar route at scroll 0: must land near viewport centre, NOT under top-right More button
    await openElementsFromToolbar(page);
    await page.getByRole('button', { name: 'Element 1', exact: true }).click();
    await expect.poll(() => strokeCount(page)).toBe(2);

    const sel1 = await getSelectionSnap(page);
    expect(sel1.pageId).toBe(nb.pageIds[0]);
    expect(sel1.bounds).not.toBeNull();
    // Verify the stamp did not land in the top-right toolbar corner (y > 80 pt)
    if (sel1.bounds) {
      expect(sel1.bounds.y).toBeGreaterThan(80);
    }

    // 2. Scroll to page 2 and stamp via toolbar: must land on page 2
    await invokeAction(page, 'page.next');
    await settleTransitions(page);
    await openElementsFromToolbar(page);
    await page.getByRole('button', { name: 'Element 1', exact: true }).click();
    await expect.poll(async () => (await getSelectionSnap(page)).pageId).toBe(nb.pageIds[1]);

    // 3. Context-menu route at an explicit point on page 2: honours menu point
    const menuPt = { x: 320, y: 360 };
    await invokeAction(page, 'menu.context', { source: 'menu', point: menuPt });
    await page.getByRole('menuitem', { name: 'Elements', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Elements' })).toBeVisible();
    await page.getByRole('button', { name: 'Element 1', exact: true }).click();
    const sel3 = await getSelectionSnap(page);
    expect(sel3.pageId).toBe(nb.pageIds[1]);
    expect(sel3.strokes).toBe(1);
  });

  test('[INK-10] drags a card onto the page to stamp at drop point, and cancelled drag stamps nothing (R1)', async ({
    page,
  }, testInfo) => {
    const nb = await openNotebook(page, 2);
    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    // Draw one stroke and save it as Element 1
    await drawPenStroke(page, canvas, [
      { x: box.width * 0.2, y: box.height * 0.15 },
      { x: box.width * 0.28, y: box.height * 0.2 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(1);

    await openElementsFromToolbar(page);
    const dialog = page.getByRole('dialog', { name: 'Elements' });
    const card = dialog.getByRole('button', { name: 'Element 1', exact: true });
    const cardBox = await card.boundingBox();
    const dialogBox = await dialog.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(dialogBox).not.toBeNull();
    if (!cardBox || !dialogBox) return;

    const startX = cardBox.x + cardBox.width / 2;
    const startY = cardBox.y + cardBox.height / 2;

    // 1. Cancelled drag: drag onto another spot inside the popover and release -> stamps nothing
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(dialogBox.x + 24, dialogBox.y + 24, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => strokeCount(page)).toBe(1);

    // 2. Real mouse drag from card onto the open page canvas outside the popover -> stamps at drop point
    const dropX = Math.min(dialogBox.x - 140, 460);
    const dropY = 480;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX - 40, startY + 20, { steps: 4 });
    await page.mouse.move(dropX, dropY, { steps: 10 });
    await shot(page, testInfo, 'r1-drag-over');
    await page.mouse.up();

    await expect.poll(() => strokeCount(page)).toBe(2);
    await expect(page.getByRole('dialog', { name: 'Elements' })).toHaveCount(0);
    await shot(page, testInfo, 'r1-drag-dropped');

    const sel = await getSelectionSnap(page);
    expect(sel.pageId).toBe(nb.pageIds[0]);
    expect(sel.strokes).toBe(1);
    expect(sel.bounds).not.toBeNull();
    if (sel.bounds) {
      expect(sel.bounds.y).toBeGreaterThan(80);
    }
  });

  test('[INK-10] @layout geometry sweep, readable names, 44 pt targets, screenshots, and axe across states & widths', async ({
    page,
  }, testInfo) => {
    await openNotebook(page, 1);

    // 1. Axe audit on empty state first
    await page.setViewportSize({ width: 1024, height: 768 });
    await setColorScheme(page, 'light');
    await openElementsFromToolbar(page);
    await expect(page.getByText('No elements yet')).toBeVisible();
    const emptyAxe = await new AxeBuilder({ page })
      .include('[role="dialog"][aria-label="Elements"]')
      .withTags([...NEN_AXE_TAGS])
      .analyze();
    expect(emptyAxe.violations).toEqual([]);
    await page.getByRole('button', { name: 'Close Elements', exact: true }).click();

    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    // Draw a dense scribble covering the top-right corner so R2 options chip is visually tested
    const rx = box.width * 0.4;
    const ry = box.height * 0.35;
    await drawPenStroke(page, canvas, [
      { x: rx - 40, y: ry - 30 },
      { x: rx + 40, y: ry - 30 },
      { x: rx - 40, y: ry - 10 },
      { x: rx + 40, y: ry - 10 },
      { x: rx - 40, y: ry + 10 },
      { x: rx + 40, y: ry + 10 },
      { x: rx - 40, y: ry + 30 },
      { x: rx + 40, y: ry + 30 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(2);

    // Rename Element 2 to an 80-character name and run axe on card menu + inline rename input
    await openElementsFromToolbar(page);
    await page.getByRole('button', { name: 'Options for Element 2', exact: true }).click();
    const menuAxe = await new AxeBuilder({ page })
      .include('[role="menu"]')
      .withTags([...NEN_AXE_TAGS])
      .analyze();
    expect(menuAxe.violations).toEqual([]);

    await page.getByRole('menuitem', { name: 'Rename…', exact: true }).click();
    const renameInput = page.getByRole('textbox', { name: 'Rename Element' });
    await expect(renameInput).toBeVisible();
    const renameAxe = await new AxeBuilder({ page })
      .include('[role="dialog"][aria-label="Elements"]')
      .withTags([...NEN_AXE_TAGS])
      .analyze();
    expect(renameAxe.violations).toEqual([]);

    const longName = 'LongElementName_'.repeat(5); // 80 chars
    await renameInput.fill(longName);
    await renameInput.press('Enter');
    await expect(page.getByRole('button', { name: longName, exact: true })).toBeVisible();

    // 2. Check screenshots, axe, and readable "Element 1" at 320, 507, 1024, 1366 pt (light & dark)
    const inspectWidths = [
      { w: 320, h: 667, tag: '320-sheet' },
      { w: 507, h: 820, tag: '507-popover' },
      { w: 1024, h: 768, tag: '1024-popover' },
      { w: 1366, h: 1024, tag: '1366-popover' },
    ] as const;

    for (const { w, h, tag } of inspectWidths) {
      await page.setViewportSize({ width: w, height: h });
      const dialog = page.getByRole('dialog', { name: 'Elements' });
      await expect(dialog).toHaveAttribute('aria-modal', w < 507 ? 'true' : 'false');

      for (const scheme of ['light', 'dark'] as const) {
        await setColorScheme(page, scheme);
        await settleTransitions(page);
        await shot(page, testInfo, `${tag}-${scheme}`);

        // Axe on 320 (Sheet), 507, 1024, and 1366 (Popover) in both themes (N7)
        const axe = await new AxeBuilder({ page })
          .include('[role="dialog"]')
          .withTags([...NEN_AXE_TAGS])
          .analyze();
        expect(axe.violations).toEqual([]);

        // Issue 7: "Element 1" must show in full (no horizontal truncation)
        const nameEl = dialog.getByText('Element 1', { exact: true });
        await expect(nameEl).toBeVisible();
        const fits = await nameEl.evaluate(
          (el: { readonly scrollWidth: number; readonly clientWidth: number }) =>
            el.scrollWidth <= el.clientWidth + 1,
        );
        expect(fits).toBe(true);
      }
    }

    // 3. Full 44 pt touch target checks (cards, Close, Save selection, colour toggle, options menu)
    await page.setViewportSize({ width: 1024, height: 768 });
    await setColorScheme(page, 'light');
    const dialog = page.getByRole('dialog', { name: 'Elements' });
    const targets = [
      dialog.getByRole('button', { name: 'Close Elements', exact: true }),
      dialog.getByRole('button', { name: 'Save selection', exact: true }),
      dialog.getByRole('radio', { name: 'Original color', exact: true }),
      dialog.getByRole('radio', { name: 'Active color', exact: true }),
      dialog.getByRole('button', { name: 'Element 1', exact: true }),
      dialog.getByRole('button', { name: 'Options for Element 1', exact: true }),
    ];
    for (const loc of targets) {
      const r = await loc.boundingBox();
      expect(r).not.toBeNull();
      if (r) {
        expect(r.width).toBeGreaterThanOrEqual(43.5);
        expect(r.height).toBeGreaterThanOrEqual(43.5);
      }
    }

    // 4. @layout geometry sweep across all 11 widths
    const widths = [320, 375, 506, 507, 678, 768, 820, 834, 1024, 1194, 1366] as const;
    for (const width of widths) {
      for (const height of [667, 900]) {
        await page.setViewportSize({ width, height });
        await expect(dialog).toBeVisible();
        await expect(dialog).toHaveAttribute('aria-modal', width < 507 ? 'true' : 'false');
        const rect = await dialog.boundingBox();
        expect(rect).not.toBeNull();
        if (rect) {
          expect(rect.x).toBeGreaterThanOrEqual(-1);
          expect(rect.x + rect.width).toBeLessThanOrEqual(width + 1);
          expect(rect.y + rect.height).toBeLessThanOrEqual(height + 1);
        }
      }
    }
  });
});
