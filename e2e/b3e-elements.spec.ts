import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { NEN_AXE_TAGS } from './support/axe.ts';
import { openNotebook, strokeCount } from './support/editor.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test, type Page } from './support/test.ts';
import { selectTextTool } from './support/text.ts';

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
      snapshot(topic: 'viewport'): {
        readonly zoom: number;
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

    // Insert a text box on the same page so selection includes non-ink (the tool sits in More at portrait widths)
    await selectTextTool(page);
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
      // RC2-4: assert the stamped element is centred on the drop point within a few pixels
      const screenCenter = await page.evaluate(
        ({ pageId, bounds }) => {
          const g = globalThis as unknown as NenBridge & {
            readonly document: {
              querySelector(
                sel: string,
              ): { getBoundingClientRect(): { readonly x: number; readonly y: number } } | null;
            };
          };
          const zoom = g.__nen?.editor?.snapshot('viewport').zoom ?? 1;
          const pageEl = pageId ? g.document.querySelector(`[data-page-id="${pageId}"]`) : null;
          const rect = pageEl?.getBoundingClientRect();
          if (!rect) return null;
          return {
            x: rect.x + (bounds.x + bounds.w / 2) * zoom,
            y: rect.y + (bounds.y + bounds.h / 2) * zoom,
          };
        },
        { pageId: nb.pageIds[0], bounds: sel.bounds },
      );
      expect(screenCenter).not.toBeNull();
      if (screenCenter) {
        expect(Math.abs(screenCenter.x - dropX)).toBeLessThanOrEqual(4);
        expect(Math.abs(screenCenter.y - dropY)).toBeLessThanOrEqual(4);
      }
    }
  });

  test('[INK-10] @layout geometry sweep, readable names, 44 pt targets, screenshots, and axe across states & widths', async ({
    page,
  }, testInfo) => {
    test.slow();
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

    // Draw a dense hatched ink block filling the entire thumbnail (including top-trailing corner)
    // so the R2 / RC2-1 options surface chip sits directly over dense ink.
    const rx = box.width * 0.4;
    const ry = box.height * 0.35;
    const densePts: { x: number; y: number }[] = [];
    for (let i = 0; i <= 14; i++) {
      const y = ry - 36 + i * 5;
      if (i % 2 === 0) {
        densePts.push({ x: rx - 48, y }, { x: rx + 48, y });
      } else {
        densePts.push({ x: rx + 48, y }, { x: rx - 48, y });
      }
    }
    await drawPenStroke(page, canvas, densePts);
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

        // RC2-1: verify the options chip's computed background, border, radius, and >= 3:1 glyph contrast
        if (tag === '1024-popover') {
          const optBtn = dialog.getByRole('button', { name: 'Options for Element 1', exact: true });
          const chipStyle = await optBtn.evaluate((btn) => {
            const g = globalThis as unknown as {
              getComputedStyle(
                el: unknown,
                pseudo?: string | null,
              ): {
                readonly backgroundColor: string;
                readonly color: string;
                readonly borderTopStyle: string;
                readonly borderTopWidth: string;
                readonly borderTopLeftRadius: string;
              };
            };
            const corner = (btn as unknown as { readonly parentElement: unknown }).parentElement;
            if (!corner) return null;
            const before = g.getComputedStyle(corner, '::before');
            const fg = g.getComputedStyle(btn).color;
            const parseRgb = (css: string): [number, number, number, number] | null => {
              const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(css);
              if (!m) return null;
              return [
                Number(m[1]),
                Number(m[2]),
                Number(m[3]),
                m[4] === undefined ? 1 : Number(m[4]),
              ];
            };
            const relLum = (r: number, g: number, b: number): number => {
              const chan = [r, g, b].map((c) => {
                const s = c / 255;
                return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
              });
              return 0.2126 * (chan[0] ?? 0) + 0.7152 * (chan[1] ?? 0) + 0.0722 * (chan[2] ?? 0);
            };
            const bgRgb = parseRgb(before.backgroundColor);
            const fgRgb = parseRgb(fg);
            let contrast = 0;
            if (bgRgb && fgRgb) {
              const l1 = relLum(bgRgb[0], bgRgb[1], bgRgb[2]);
              const l2 = relLum(fgRgb[0], fgRgb[1], fgRgb[2]);
              contrast = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            }
            return {
              bgAlpha: bgRgb ? bgRgb[3] : 0,
              borderStyle: before.borderTopStyle,
              borderWidth: parseFloat(before.borderTopWidth),
              radius: parseFloat(before.borderTopLeftRadius),
              contrast,
            };
          });
          expect(chipStyle).not.toBeNull();
          if (chipStyle) {
            expect(chipStyle.bgAlpha).toBe(1);
            expect(chipStyle.borderStyle).toBe('solid');
            expect(chipStyle.borderWidth).toBeGreaterThanOrEqual(1);
            expect(chipStyle.radius).toBeGreaterThanOrEqual(100);
            expect(chipStyle.contrast).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }

    // RC2-1 / RC3-2: Reduce Transparency check.
    // 1. System-emulated prefers-reduced-transparency (Chromium, light only; system dark mode
    //    hits the D4 tokens.css:614 `:root` vs `:root:not([data-theme='light'])` specificity quirk).
    if (testInfo.project.name.startsWith('chromium')) {
      await page.setViewportSize({ width: 1024, height: 768 });
      const cdp = await page.context().newCDPSession(page);
      try {
        const dialog = page.getByRole('dialog', { name: 'Elements' });
        await setColorScheme(page, 'light');
        await cdp.send('Emulation.setEmulatedMedia', {
          features: [
            { name: 'prefers-color-scheme', value: 'light' },
            { name: 'prefers-reduced-transparency', value: 'reduce' },
          ],
        });
        await settleTransitions(page);
        await shot(page, testInfo, '1024-reduced-transparency-light');
        const rtInfo = await dialog.evaluate((el) => {
          const g = globalThis as unknown as {
            getComputedStyle(target: unknown): {
              readonly backgroundColor: string;
              readonly backdropFilter: string;
            };
            matchMedia(q: string): { readonly matches: boolean };
          };
          const cs = g.getComputedStyle(el);
          const bg = cs.backgroundColor;
          const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(bg);
          return {
            matches: g.matchMedia('(prefers-reduced-transparency: reduce)').matches,
            bg,
            backdrop: cs.backdropFilter,
            bgAlpha: m ? (m[4] === undefined ? 1 : Number(m[4])) : 0,
          };
        });
        expect(rtInfo.matches, JSON.stringify(rtInfo)).toBe(true);
        expect(rtInfo.bgAlpha, JSON.stringify(rtInfo)).toBe(1);
        expect(rtInfo.backdrop, JSON.stringify(rtInfo)).toBe('none');
        const rtAxe = await new AxeBuilder({ page })
          .include('[role="dialog"]')
          .withTags([...NEN_AXE_TAGS])
          .analyze();
        expect(rtAxe.violations).toEqual([]);
      } finally {
        await cdp.send('Emulation.setEmulatedMedia', { features: [] });
        await cdp.detach();
      }
    }

    // 2. In-app Reduce transparency setting (works in both light and dark, Chromium & WebKit):
    //    assert an opaque surface (alpha 1, no backdrop-filter) and 0 axe violations.
    await page.setViewportSize({ width: 1024, height: 768 });
    try {
      const dialog = page.getByRole('dialog', { name: 'Elements' });
      for (const scheme of ['light', 'dark'] as const) {
        await setColorScheme(page, scheme);
        await settleTransitions(page);
        await page.evaluate(() => {
          const g = globalThis as unknown as {
            readonly document: {
              readonly documentElement: { setAttribute(k: string, v: string): void };
            };
          };
          g.document.documentElement.setAttribute('data-reduce-transparency', 'true');
        });
        await settleTransitions(page);
        await shot(page, testInfo, `1024-inapp-rt-${scheme}`);
        const rtInfo = await dialog.evaluate((el) => {
          const g = globalThis as unknown as {
            getComputedStyle(target: unknown): {
              readonly backgroundColor: string;
              readonly backdropFilter: string;
            };
          };
          const cs = g.getComputedStyle(el);
          const bg = cs.backgroundColor;
          const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(bg);
          return {
            bg,
            backdrop: cs.backdropFilter,
            bgAlpha: m ? (m[4] === undefined ? 1 : Number(m[4])) : 0,
          };
        });
        expect(rtInfo.bgAlpha, JSON.stringify(rtInfo)).toBe(1);
        expect(rtInfo.backdrop, JSON.stringify(rtInfo)).toBe('none');
        const rtAxe = await new AxeBuilder({ page })
          .include('[role="dialog"]')
          .withTags([...NEN_AXE_TAGS])
          .analyze();
        expect(rtAxe.violations).toEqual([]);
      }
    } finally {
      await page.evaluate(() => {
        const g = globalThis as unknown as {
          readonly document: { readonly documentElement: { removeAttribute(k: string): void } };
        };
        g.document.documentElement.removeAttribute('data-reduce-transparency');
      });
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
        await expect
          .poll(async () => {
            const rect = await dialog.boundingBox();
            return (
              rect !== null &&
              rect.x >= -1 &&
              rect.x + rect.width <= width + 1 &&
              rect.y + rect.height <= height + 1
            );
          })
          .toBe(true);
      }
    }
  });

  test('[INK-10] .nenbackup import summary toast formats singular/plural element counts cleanly (RC2-2)', async ({
    page,
  }, testInfo) => {
    const nb = await openNotebook(page, 1);
    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    await drawPenStroke(page, canvas, [
      { x: box.width * 0.25, y: box.height * 0.25 },
      { x: box.width * 0.4, y: box.height * 0.35 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(2);

    // Export .nenbackup from Settings -> Sync & storage (works offline)
    await page.goto('/#/');
    // Settings sits in the sidebar, which portrait widths keep closed behind Open sidebar.
    const settingsBtn = page.getByRole('button', { name: 'Settings', exact: true });
    const openSidebarBtn = page.getByRole('button', { name: 'Open sidebar', exact: true });
    await expect(settingsBtn.or(openSidebarBtn).first()).toBeVisible({ timeout: 10_000 });
    if (!(await settingsBtn.isVisible())) {
      await openSidebarBtn.click();
    }
    await settingsBtn.click({ timeout: 10_000 });
    await page
      .getByRole('button', { name: 'Sync & storage', exact: true })
      .click({ timeout: 10_000 });
    const exportBtn = page.locator('[data-backup-action="export"]');
    await expect(exportBtn).toBeVisible({ timeout: 10_000 });
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10_000 }),
      exportBtn.click(),
    ]);
    const dlPath = await download.path();
    const buffer = fs.readFileSync(dlPath);
    const filename = download.suggestedFilename();

    // Delete Element 2 so importing the backup restores 1 element and skips 1 live element
    await page.goto(`/#/n/${encodeURIComponent(nb.notebookId)}`);
    await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible({
      timeout: 10_000,
    });
    await openElementsFromToolbar(page);
    await page
      .getByRole('button', { name: 'Options for Element 2', exact: true })
      .click({ timeout: 10_000 });
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click({ timeout: 10_000 });
    await expect.poll(() => getElementsCount(page)).toBe(1);

    // Import the backup in Library and verify the whole-sentence RC2-2 summary toast
    await page.goto('/#/');
    await page.getByRole('button', { name: 'New', exact: true }).click({ timeout: 10_000 });
    const chooser = page.waitForEvent('filechooser', { timeout: 10_000 });
    await page.getByRole('menuitem', { name: 'Import .nen notebook' }).click({ timeout: 10_000 });
    await (await chooser).setFiles({ name: filename, mimeType: 'application/zip', buffer });

    const toast = page.locator('[role="status"]');
    await expect(toast).toContainText('Imported 1 notebook and 1 element (1\u00A0skipped).', {
      timeout: 20_000,
    });
    await shot(page, testInfo, 'rc2-import-toast-light');
    await page.setViewportSize({ width: 320, height: 667 });
    await expect(toast).toBeVisible();
    await shot(page, testInfo, 'rc3-import-toast-320-light');
  });

  test('[INK-10] card options menu works inside Sheet at 320, 375, 506 pt and Popover at 507, 1024 pt (RC3-1)', async ({
    page,
  }, testInfo) => {
    await openNotebook(page, 1);
    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    await drawPenStroke(page, canvas, [
      { x: box.width * 0.25, y: box.height * 0.25 },
      { x: box.width * 0.4, y: box.height * 0.35 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(2);
    // The two "Saved ... to Elements" action toasts queue for >= 8 s each above the sheet; at 320 pt they cover the
    // menu's last row, so let them clear before the hit tests (KI: action toast over the card menu at 320 pt).
    await expect(page.getByTestId('nen-toast-pill')).toHaveCount(0, { timeout: 30_000 });

    const viewports = [
      { w: 320, h: 800, isSheet: true, snap: true },
      { w: 375, h: 800, isSheet: true, snap: true },
      { w: 506, h: 900, isSheet: true, snap: true },
      { w: 507, h: 900, isSheet: false, snap: false },
      { w: 1024, h: 768, isSheet: false, snap: true },
    ] as const;

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await setColorScheme(page, 'light');
      await openElementsFromToolbar(page);
      const dialog = page.getByRole('dialog', { name: 'Elements' });
      await expect(dialog).toHaveAttribute('aria-modal', vp.isSheet ? 'true' : 'false');

      const optBtn = dialog.getByRole('button', { name: 'Options for Element 1', exact: true });
      await optBtn.click();
      const menu = page.getByRole('menu', { name: 'Options for Element 1', exact: true });
      await expect(menu).toBeVisible();

      // Verify menu is inside the viewport with the 20 pt edge band
      const menuBox = await menu.boundingBox();
      expect(menuBox).not.toBeNull();
      if (menuBox) {
        expect(menuBox.x).toBeGreaterThanOrEqual(19);
        expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(vp.w - 19);
        expect(menuBox.y).toBeGreaterThanOrEqual(19);
        expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(vp.h - 19);
      }

      // Verify elementFromPoint at the centre of each menu item hits that item (not behind scrim)
      const items = menu.getByRole('menuitem');
      const itemCount = await items.count();
      expect(itemCount).toBe(5);
      for (let i = 0; i < itemCount; i++) {
        const item = items.nth(i);
        const r = await item.boundingBox();
        expect(r).not.toBeNull();
        if (r) {
          const hitSelf = await item.evaluate(
            (el, pt) => {
              const g = globalThis as unknown as {
                readonly document: {
                  elementFromPoint(x: number, y: number): unknown;
                };
              };
              const hit = g.document.elementFromPoint(pt.x, pt.y);
              return (
                hit === el || (el as unknown as { contains(n: unknown): boolean }).contains(hit)
              );
            },
            { x: r.x + r.width / 2, y: r.y + r.height / 2 },
          );
          expect(hitSelf, `menuitem ${String(i)} at ${String(vp.w)} pt`).toBe(true);
        }
      }

      if (vp.snap) {
        await settleTransitions(page);
        await shot(page, testInfo, `rc3-menu-${String(vp.w)}-light`);
        await setColorScheme(page, 'dark');
        await settleTransitions(page);
        await shot(page, testInfo, `rc3-menu-${String(vp.w)}-dark`);
        await setColorScheme(page, 'light');
      }

      // Escape closes only the menu and returns focus to the options trigger
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(dialog).toBeVisible();
      await expect(optBtn).toBeFocused();

      await dialog.getByRole('button', { name: /^Close( Elements)?$/ }).click();
      await expect(dialog).toHaveCount(0);
    }

    // Real touch/mouse clicks (no force) at 320 pt inside Sheet: Rename… and Delete + Undo
    await page.setViewportSize({ width: 320, height: 800 });
    await setColorScheme(page, 'light');
    await openElementsFromToolbar(page);
    const sheet = page.getByRole('dialog', { name: 'Elements' });
    await expect(sheet).toHaveAttribute('aria-modal', 'true');

    await sheet.getByRole('button', { name: 'Options for Element 1', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Rename…', exact: true }).click();
    const renameInput = page.getByRole('textbox', { name: 'Rename Element' });
    await expect(renameInput).toBeVisible();
    await expect(renameInput).toBeFocused();
    const renameBox = await renameInput.boundingBox();
    expect(renameBox).not.toBeNull();
    if (renameBox) {
      expect(renameBox.height).toBeGreaterThanOrEqual(43.5);
    }
    await shot(page, testInfo, 'rc3-rename-320-light');
    await renameInput.fill('Renamed Card');
    await renameInput.press('Enter');
    await expect(sheet.getByRole('button', { name: 'Renamed Card', exact: true })).toBeVisible();

    await sheet.getByRole('button', { name: 'Options for Renamed Card', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect.poll(() => getElementsCount(page)).toBe(1);
    const undoBtn = page
      .getByTestId('nen-toast-pill')
      .getByRole('button', { name: 'Undo', exact: true });
    await expect(undoBtn).toBeVisible({ timeout: 15_000 });
    await undoBtn.click();
    await expect.poll(() => getElementsCount(page)).toBe(2);
    await expect(sheet.getByRole('button', { name: 'Renamed Card', exact: true })).toBeVisible();
  });

  test('[INK-10] T10b RC3-3: 340 pt Elements popover keeps 20 pt right edge band at 507 pt', async ({
    page,
  }, testInfo) => {
    await openNotebook(page, 1);
    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    await drawPenStroke(page, canvas, [
      { x: box.width * 0.25, y: box.height * 0.25 },
      { x: box.width * 0.4, y: box.height * 0.35 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(1);

    await page.setViewportSize({ width: 1180, height: 820 });
    await setColorScheme(page, 'light');
    await openElementsFromToolbar(page);
    await page.setViewportSize({ width: 320, height: 800 });
    const dialog = page.getByRole('dialog', { name: 'Elements' });
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await page.setViewportSize({ width: 507, height: 820 });
    await expect(dialog).toHaveAttribute('aria-modal', 'false');
    await expect
      .poll(async () => {
        const rect = await dialog.boundingBox();
        return rect !== null && rect.x >= 19 && rect.x + rect.width <= 507 - 19;
      })
      .toBe(true);
    await shot(page, testInfo, 't11a-507-edge-band-light');
  });

  test('[INK-10] T11a Issue 1 & RC4-4: outside tap closes only card menu (no stamp) at 320, 506, and 1024 pt', async ({
    page,
  }) => {
    await openNotebook(page, 1);
    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    await drawPenStroke(page, canvas, [
      { x: box.width * 0.25, y: box.height * 0.25 },
      { x: box.width * 0.4, y: box.height * 0.35 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(2);

    // Reload once so prior save toasts do not sit over Card 2 at 320 pt.
    await page.reload();
    await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
    await expect.poll(() => strokeCount(page)).toBe(1);

    const widths = [
      { w: 320, h: 800, isSheet: true },
      { w: 506, h: 900, isSheet: true },
      { w: 1024, h: 768, isSheet: false },
    ] as const;

    for (const vp of widths) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await setColorScheme(page, 'light');
      await openElementsFromToolbar(page);
      const dialog = page.getByRole('dialog', { name: 'Elements' });
      await expect(dialog).toHaveAttribute('aria-modal', vp.isSheet ? 'true' : 'false');

      const optBtn1 = dialog.getByRole('button', { name: 'Options for Element 1', exact: true });
      await optBtn1.click();
      const menu1 = page.getByRole('menu', { name: 'Options for Element 1', exact: true });
      await expect(menu1).toBeVisible();

      // Issue 1: tapping another card closes ONLY the menu (does not stamp Element 2 or close dialog)
      const card2 = dialog.getByRole('button', { name: 'Element 2', exact: true });
      const card2Box = await card2.boundingBox();
      expect(card2Box).not.toBeNull();
      if (card2Box) {
        await page.mouse.click(card2Box.x + card2Box.width / 2, card2Box.y + card2Box.height / 2);
      }
      await expect(menu1).toHaveCount(0);
      await expect(dialog).toBeVisible();
      await expect.poll(() => strokeCount(page)).toBe(1);
      await expect(optBtn1).toBeFocused();

      // At 1024 pt, also verify tapping the heading outside the menu closes only the menu
      if (vp.w === 1024) {
        await optBtn1.click();
        await expect(menu1).toBeVisible();
        await dialog.getByRole('heading', { name: 'Elements' }).click();
        await expect(menu1).toHaveCount(0);
        await expect(dialog).toBeVisible();
        await expect(optBtn1).toBeFocused();
      }

      await dialog.getByRole('button', { name: /^Close( Elements)?$/ }).click();
      await expect(dialog).toHaveCount(0);
    }
  });

  test('[INK-10] T10b RC4-2: resize and Popover/Sheet switch close an open card menu', async ({
    page,
  }) => {
    await openNotebook(page, 1);
    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    await drawPenStroke(page, canvas, [
      { x: box.width * 0.25, y: box.height * 0.25 },
      { x: box.width * 0.4, y: box.height * 0.35 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(1);

    await page.setViewportSize({ width: 1024, height: 768 });
    await openElementsFromToolbar(page);
    const dialog = page.getByRole('dialog', { name: 'Elements' });
    const optBtn1 = dialog.getByRole('button', { name: 'Options for Element 1', exact: true });
    const menu1 = page.getByRole('menu', { name: 'Options for Element 1', exact: true });

    await optBtn1.click();
    await expect(menu1).toBeVisible();
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(menu1).toHaveCount(0);

    await optBtn1.click();
    await expect(menu1).toBeVisible();
    await page.setViewportSize({ width: 320, height: 800 });
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(menu1).toHaveCount(0);
  });

  test('[INK-10] T11a Issue 2, RC4-1 & RC4-3: 320 pt rename scrolls inside scroller, dismisses pending toast, Escape/Enter focus & unmount release', async ({
    page,
  }, testInfo) => {
    await openNotebook(page, 1);
    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    await drawPenStroke(page, canvas, [
      { x: box.width * 0.25, y: box.height * 0.25 },
      { x: box.width * 0.4, y: box.height * 0.35 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await invokeAction(page, 'selection.saveAsElement');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(3);

    // Open Elements fresh at 320x800 (RN5 flow that reproduces the WebKit cut-off without scrollIntoView)
    await page.setViewportSize({ width: 320, height: 800 });
    await setColorScheme(page, 'light');
    await openElementsFromToolbar(page);
    const dialog = page.getByRole('dialog', { name: 'Elements' });
    await expect(dialog).toHaveAttribute('aria-modal', 'true');

    const assertFieldInsideScrollerAndHittable = async (
      input: ReturnType<Page['getByRole']>,
    ): Promise<void> => {
      await expect
        .poll(async () => {
          return input.evaluate((el) => {
            interface RectLike {
              readonly left: number;
              readonly right: number;
              readonly top: number;
              readonly bottom: number;
              readonly width: number;
              readonly height: number;
            }
            interface ElLike {
              readonly parentElement: ElLike | null;
              getBoundingClientRect(): RectLike;
              closest(sel: string): ElLike | null;
            }
            const g = globalThis as unknown as {
              readonly document: { elementFromPoint(x: number, y: number): unknown };
              getComputedStyle(target: ElLike): { readonly overflowY: string };
            };
            const node = el as unknown as ElLike;
            const r = node.getBoundingClientRect();
            const dlg = node.closest('[role="dialog"]');
            if (!dlg || r.width === 0 || r.height === 0) return false;
            const d = dlg.getBoundingClientRect();
            let sc: ElLike | null = node.parentElement;
            while (sc && !/(auto|scroll)/.test(g.getComputedStyle(sc).overflowY)) {
              sc = sc.parentElement;
            }
            if (!sc) return false;
            const s = sc.getBoundingClientRect();
            const insideDialog = r.top >= d.top - 0.5 && r.bottom <= d.bottom + 0.5;
            const insideScroller = r.top >= s.top - 0.5 && r.bottom <= s.bottom + 0.5;
            const hitCenter =
              g.document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el;
            const hitBottomLeft = g.document.elementFromPoint(r.left + 4, r.bottom - 2) === el;
            const hitBottomRight = g.document.elementFromPoint(r.right - 4, r.bottom - 2) === el;
            return insideDialog && insideScroller && hitCenter && hitBottomLeft && hitBottomRight;
          });
        })
        .toBe(true);
    };

    const renameInput = page.getByRole('textbox', { name: 'Rename Element' });

    // 1. Rename first card (Element 1) -> inside scroller + hittable at centre & bottom corners; Escape cancels only rename
    const optBtn1 = dialog.getByRole('button', { name: 'Options for Element 1', exact: true });
    await optBtn1.scrollIntoViewIfNeeded();
    await optBtn1.click();
    await page.getByRole('menuitem', { name: 'Rename…', exact: true }).click();
    await expect(renameInput).toBeVisible();
    await expect(renameInput).toBeFocused();
    await assertFieldInsideScrollerAndHittable(renameInput);
    await shot(page, testInfo, 't11a-rename-320-card1-light');

    await renameInput.fill('Temp Draft');
    await renameInput.press('Escape');
    await expect(renameInput).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Element 1', exact: true })).toBeVisible();
    await expect(optBtn1).toBeFocused();

    // 2. Rename last card (Element 3) -> inside scroller + hittable at centre & bottom corners; Enter commits + focuses "…"
    const optBtn3 = dialog.getByRole('button', { name: 'Options for Element 3', exact: true });
    await optBtn3.scrollIntoViewIfNeeded();
    await optBtn3.click();
    await page.getByRole('menuitem', { name: 'Rename…', exact: true }).click();
    await expect(renameInput).toBeVisible();
    await expect(renameInput).toBeFocused();
    await assertFieldInsideScrollerAndHittable(renameInput);
    await shot(page, testInfo, 't11a-rename-320-card3-light');

    await renameInput.fill('Renamed Three');
    await renameInput.press('Enter');
    await expect(renameInput).toHaveCount(0);
    await expect(dialog).toBeVisible();
    const renamedOpt3 = dialog.getByRole('button', {
      name: 'Options for Renamed Three',
      exact: true,
    });
    await expect(renamedOpt3).toBeVisible();
    await expect(renamedOpt3).toBeFocused();

    // 3. Pending save toast check (Issue 6): prove a save toast is visible BEFORE Rename…, then dismissed to 0 once field opens
    await dialog.getByRole('button', { name: /^Close( Elements)?$/ }).click();
    await expect(dialog).toHaveCount(0);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(4);
    await openElementsFromToolbar(page);
    await expect(page.getByTestId('nen-toast-pill')).toBeVisible();

    const optBtn4 = dialog.getByRole('button', { name: 'Options for Element 4', exact: true });
    await optBtn4.scrollIntoViewIfNeeded();
    await optBtn4.click();
    await page.getByRole('menuitem', { name: 'Rename…', exact: true }).click();
    await expect(renameInput).toBeVisible();
    await expect(page.getByTestId('nen-toast-pill')).toHaveCount(0, { timeout: 2_000 });

    // 4. Escape owner released on unmount (Issue 6): close Sheet mid-rename, re-open, Escape closes dialog
    await dialog.getByRole('button', { name: /^Close( Elements)?$/ }).click();
    await expect(dialog).toHaveCount(0);
    await openElementsFromToolbar(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('[INK-10][PAGE-1] @layout Q2c M1: open Sheet menus (Elements card menu & Page navigator page menu) stay above active action toasts at 320 pt', async ({
    page,
  }) => {
    await openNotebook(page, 1);
    const canvas = page.locator('.viewport canvas.tile.ink').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    await drawPenStroke(page, canvas, [
      { x: box.width * 0.25, y: box.height * 0.25 },
      { x: box.width * 0.4, y: box.height * 0.35 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);

    await page.setViewportSize({ width: 320, height: 800 });
    await setColorScheme(page, 'light');

    const assertEveryMenuRowHittable = async (
      menu: ReturnType<Page['getByRole']>,
      label: string,
    ): Promise<void> => {
      const items = menu.getByRole('menuitem');
      const count = await items.count();
      expect(count, `${label} should have menu items`).toBeGreaterThan(0);
      for (let i = 0; i < count; i++) {
        const item = items.nth(i);
        await item.scrollIntoViewIfNeeded();
        const r = await item.boundingBox();
        expect(r, `${label} row ${String(i)} box`).not.toBeNull();
        if (r) {
          const hitSelf = await item.evaluate(
            (el, pt) => {
              const g = globalThis as unknown as {
                document: { elementFromPoint(x: number, y: number): unknown };
              };
              const hit = g.document.elementFromPoint(pt.x, pt.y);
              return (
                hit === el || (el as unknown as { contains(n: unknown): boolean }).contains(hit)
              );
            },
            { x: r.x + r.width / 2, y: r.y + r.height / 2 },
          );
          expect(hitSelf, `${label} menuitem ${String(i)} hit clear of toast at 320 pt`).toBe(true);
        }
      }
    };

    const notificationsToast = page
      .locator('section[aria-label="Notifications"]')
      .getByTestId('nen-toast-pill');

    const assertToastActionHittable = async (label: string): Promise<void> => {
      const flag = await page.evaluate(() =>
        (
          globalThis as unknown as {
            document: { documentElement: { getAttribute(k: string): string | null } };
          }
        ).document.documentElement.getAttribute('data-sheet-menu-open'),
      );
      expect(flag, `${label}: data-sheet-menu-open cleared after close`).toBeNull();
      const actionBtn = notificationsToast.getByRole('button').first();
      await expect(actionBtn).toBeVisible();
      const r = await actionBtn.boundingBox();
      expect(r, `${label}: toast action box`).not.toBeNull();
      if (r) {
        const hitSelf = await actionBtn.evaluate(
          (el, pt) => {
            const g = globalThis as unknown as {
              document: { elementFromPoint(x: number, y: number): unknown };
            };
            const hit = g.document.elementFromPoint(pt.x, pt.y);
            return hit === el || (el as unknown as { contains(n: unknown): boolean }).contains(hit);
          },
          { x: r.x + r.width / 2, y: r.y + r.height / 2 },
        );
        expect(hitSelf, `${label}: toast action hittable again after menu closes`).toBe(true);
      }
    };

    // 1. Trigger an action toast ("Saved Element 1 to Elements · Rename") and open Elements card menu while toast is visible
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(1);
    const toast = page.getByTestId('nen-toast-pill');
    await expect(toast).toBeVisible();

    await openElementsFromToolbar(page);
    const elDialog = page.getByRole('dialog', { name: 'Elements' });
    await expect(elDialog).toHaveAttribute('aria-modal', 'true');
    await elDialog.getByRole('button', { name: 'Options for Element 1', exact: true }).click();
    const cardMenu = page.getByRole('menu', { name: 'Options for Element 1', exact: true });
    await expect(cardMenu).toBeVisible();
    // C4: toast remains inside section[aria-label="Notifications"] while menu paints above it
    await expect(notificationsToast).toHaveCount(1);
    await assertEveryMenuRowHittable(cardMenu, 'Elements card menu');

    await page.keyboard.press('Escape');
    await expect(cardMenu).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(elDialog).toHaveCount(0);
    await assertToastActionHittable('After Elements card menu closes');

    // 2. Trigger a fresh action toast and open PageNavigator "Actions for page 1" while toast is visible
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
    await expect.poll(() => getElementsCount(page)).toBe(2);
    await expect(toast).toBeVisible();

    await page.getByTestId('page-indicator-wrap').getByRole('button').first().click();
    const navDialog = page.getByRole('dialog', { name: /Page navigator/i }).first();
    await expect(navDialog).toBeVisible();
    await expect(navDialog).toHaveAttribute('aria-modal', 'true');
    await navDialog.getByRole('button', { name: 'Actions for page 1', exact: true }).click();
    const pageMenu = page.getByRole('menu', { name: 'Actions for page 1', exact: true });
    await expect(pageMenu).toBeVisible();
    await expect(notificationsToast).toHaveCount(1);
    await assertEveryMenuRowHittable(pageMenu, 'Page navigator page menu');

    await page.keyboard.press('Escape');
    await expect(pageMenu).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(navDialog).toHaveCount(0);
    await assertToastActionHittable('After Page navigator menu closes');
  });
});
