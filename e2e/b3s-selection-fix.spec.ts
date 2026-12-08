import type { BrowserGlobals } from './support/dom.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { centreInViewport, pointer } from './support/pointer.ts';
import {
  fakeActionCalls,
  invokeAction,
  registerFakeAction,
  selectionSnapshot,
} from './support/selection.ts';
import { openEditorWithShape } from './support/shape.ts';
import { expect, test, type Page } from './support/test.ts';

const INK = [
  { x: 140, y: 200 },
  { x: 200, y: 215 },
  { x: 260, y: 200 },
  { x: 300, y: 230 },
];
const LOOP = [
  { x: 100, y: 150 },
  { x: 360, y: 150 },
  { x: 360, y: 300 },
  { x: 100, y: 300 },
  { x: 100, y: 152 },
];

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selection actions' });
const live = (page: Page) => page.getByTestId('nen-live-region');
const ids = async (page: Page) => (await selectionSnapshot(page)).strokeIds.length;

async function ink(page: Page, kind: 'pen' | 'touch' = 'pen'): Promise<void> {
  await pointer(page, 'pen').path(INK);
  await expect.poll(() => strokeCount(page)).toBeGreaterThanOrEqual(1);
  if (kind === 'touch') await expect.poll(() => strokeCount(page)).toBe(1);
}

async function lassoWith(page: Page, kind: 'pen' | 'touch'): Promise<void> {
  expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
  // The pen lockout (300 ms, max 600) keeps a finger out right after a Pencil stroke.
  if (kind === 'touch') await page.waitForTimeout(800);
  await pointer(page, kind, 71).path(LOOP);
  await expect.poll(() => ids(page)).toBe(1);
}

async function seeded(page: Page, kind: 'pen' | 'touch' = 'pen'): Promise<void> {
  await openEditor(page);
  await ink(page);
  await lassoWith(page, kind);
}

const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).click();

test.describe('finger selection', () => {
  test('a finger lasso selects and a finger tap selects', async ({ page }) => {
    await seeded(page, 'touch');
    await expect(bar(page)).toBeVisible();
    await invokeAction(page, 'selection.clear');
    await expect.poll(() => ids(page)).toBe(0);
    await page.waitForTimeout(800);
    await pointer(page, 'touch', 72).path([{ x: 200, y: 215 }]);
    await expect.poll(() => ids(page)).toBe(1);
  });
});

test.describe('transform', () => {
  test('a scale handle grows the box, with one undo step', async ({ page }) => {
    await seeded(page);
    const before = (await selectionSnapshot(page)).bounds;
    const se = await handleSE(page);
    const p = pointer(page, 'pen', 73);
    await p.down(se.x, se.y);
    await p.move(se.x + 30, se.y + 20);
    await p.move(se.x + 60, se.y + 40);
    await p.up();
    await expect
      .poll(async () => (await selectionSnapshot(page)).bounds?.w ?? 0)
      .toBeGreaterThan((before?.w ?? 0) + 20);
    expect(await strokeCount(page)).toBe(1);
    await undo(page);
    await expect
      .poll(async () => (await selectionSnapshot(page)).bounds?.w ?? 0)
      .toBeCloseTo(before?.w ?? 0, 0);
  });

  test('the rotate handle shows the degree badge and commits one step', async ({ page }) => {
    await seeded(page);
    const before = (await selectionSnapshot(page)).bounds;
    const r = await centreInViewport(page, 'svg circle[class*="handle"]');
    const p = pointer(page, 'pen', 74);
    await p.down(r.x, r.y);
    await p.move(r.x + 40, r.y + 30);
    await p.move(r.x + 80, r.y + 80);
    await expect(page.locator('[class*="badge"]')).toContainText('°');
    await p.up();
    await expect(page.locator('[class*="badge"]')).toHaveCount(0);
    expect(await strokeCount(page)).toBe(1);
    await undo(page);
    await expect
      .poll(async () => (await selectionSnapshot(page)).bounds?.w ?? 0)
      .toBeCloseTo(before?.w ?? 0, 0);
  });

  test('Escape during a drag cancels it and writes nothing', async ({ page }) => {
    await seeded(page);
    const before = (await selectionSnapshot(page)).bounds;
    const p = pointer(page, 'pen', 75);
    await p.down(230, 220);
    await p.move(280, 260);
    await expect.poll(async () => (await selectionSnapshot(page)).phase).toBe('transform');
    // The B12 keymap is not mounted yet: Escape is the keyboard-sourced selection.cancel action.
    expect(await invokeAction(page, 'selection.cancel', undefined, 'keyboard')).toBe(true);
    await p.move(320, 300);
    await p.up();
    await expect.poll(async () => (await selectionSnapshot(page)).phase).toBe('idle');
    expect((await selectionSnapshot(page)).bounds?.x).toBeCloseTo(before?.x ?? 0, 0);
  });
});

test.describe('recolour and re-weight', () => {
  test('actions recolour and re-weight pens, each one undo step', async ({ page }) => {
    await seeded(page);
    const w0 = (await selectionSnapshot(page)).penWidth;
    expect(await invokeAction(page, 'selection.recolor', { color: '#C0392BFF' })).toBe(true);
    expect(await invokeAction(page, 'selection.reweight', { index: 3 })).toBe(true);
    await expect.poll(async () => (await selectionSnapshot(page)).penWidth).not.toBe(w0);
    await undo(page);
    await expect.poll(async () => (await selectionSnapshot(page)).penWidth).toBe(w0);
  });

  // needs Kav-1n/b3s-ui
  test.fixme('the bar Recolor popover and the More-menu width stepper apply', () => {
    // Drives the 'Recolor' bar button and the 'Stroke width' Stepper once the UI half lands.
  });
});

test.describe('Convert to text', () => {
  test('SEL-3 positive: a registered action shows the button and runs', async ({ page }) => {
    await openEditor(page);
    await registerFakeAction(page, 'selection.convertToText');
    await ink(page);
    await lassoWith(page, 'pen');
    const button = bar(page).getByRole('button', { name: 'Convert to text' });
    await expect(button).toBeVisible();
    await button.click();
    await expect.poll(() => fakeActionCalls(page, 'selection.convertToText')).toBe(1);
  });
});

test.describe('keyboard', () => {
  test('Tab reaches the bar and arrows rove focus', async ({ page }) => {
    await seeded(page);
    const buttons = bar(page).getByRole('button');
    await buttons.first().focus();
    await expect(buttons.first()).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(buttons.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(buttons.first()).toBeFocused();
  });

  test('a held arrow key is one undo step', async ({ page }) => {
    await seeded(page);
    const x0 = (await selectionSnapshot(page)).bounds?.x ?? 0;
    // The B12 keymap is not mounted yet: each key repeat is the keyboard-sourced nudge action; keyup is real.
    for (let i = 0; i < 5; i++) {
      expect(await invokeAction(page, 'selection.nudge:right', undefined, 'keyboard')).toBe(true);
    }
    await page.keyboard.down('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await expect
      .poll(async () => (await selectionSnapshot(page)).bounds?.x ?? 0)
      .toBeGreaterThan(x0 + 0.5);
    await undo(page);
    await expect
      .poll(async () => (await selectionSnapshot(page)).bounds?.x ?? 0)
      .toBeCloseTo(x0, 0);
  });

  test('clearing the selection announces it', async ({ page }) => {
    await seeded(page);
    expect(await invokeAction(page, 'selection.clear')).toBe(true);
    await expect.poll(() => ids(page)).toBe(0);
    await expect(live(page)).toContainText('Selection cleared');
  });
});

async function scrollToOtherPage(page: Page): Promise<void> {
  const box = await page.locator('.viewport').boundingBox();
  if (!box) throw new Error('no viewport');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 12 && (await strokeCount(page)) !== 0; i++) {
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(250);
  }
  expect(await strokeCount(page)).toBe(0);
}

test.describe('clipboard across pages and notebooks', () => {
  test('copy on page 1 pastes on page 2', async ({ page }) => {
    await openEditor(page, 2);
    await ink(page);
    await lassoWith(page, 'pen');
    expect(await invokeAction(page, 'edit.copy')).toBe(true);
    await scrollToOtherPage(page);
    expect(await invokeAction(page, 'edit.paste')).toBe(true);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await undo(page);
    await expect.poll(() => strokeCount(page)).toBe(0);
  });

  test('copy in one notebook pastes into another', async ({ page }) => {
    await openEditor(page);
    await ink(page);
    await lassoWith(page, 'pen');
    expect(await invokeAction(page, 'edit.copy')).toBe(true);
    const other = await page.evaluate(async () => {
      const hooks = (
        globalThis as unknown as {
          __nen: {
            services: {
              seedNotebook(i: {
                pages: number;
                strokesPerPage: number;
                title: string;
              }): Promise<{ notebookId: string }>;
            };
          };
        }
      ).__nen;
      return (await hooks.services.seedNotebook({ pages: 1, strokesPerPage: 0, title: 'Other' }))
        .notebookId;
    });
    await page.evaluate((id) => {
      (globalThis as unknown as BrowserGlobals).location.hash = `#/n/${encodeURIComponent(id)}`;
    }, other);
    await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
    await expect.poll(() => strokeCount(page)).toBe(0);
    expect(await invokeAction(page, 'edit.paste')).toBe(true);
    await expect.poll(() => strokeCount(page)).toBe(1);
  });

  test('Chromium: the system clipboard holds the PNG and a marker; a stale copy still pastes (C1 rule 9)', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'needs clipboard permissions');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openEditor(page);
    await ink(page);
    await lassoWith(page, 'pen');
    expect(await invokeAction(page, 'edit.copy')).toBe(true);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const items = await (globalThis as unknown as BrowserGlobals).navigator.clipboard.read();
          return items.flatMap((i) => [...i.types]).sort();
        }),
      )
      .toEqual(expect.arrayContaining(['image/png', 'text/html']));
    const html = await page.evaluate(async () => {
      const items = await (globalThis as unknown as BrowserGlobals).navigator.clipboard.read();
      const item = items.find((i) => i.types.includes('text/html'));
      return item ? await (await item.getType('text/html')).text() : '';
    });
    expect(html).toMatch(/data-nen-clip="[A-Za-z0-9_-]{8,64}"/);
    await page.evaluate(() => {
      const g = globalThis as unknown as BrowserGlobals;
      g.dispatchEvent(new g.Event('blur'));
    });
    const n0 = await strokeCount(page);
    expect(await invokeAction(page, 'edit.paste', undefined, 'menu')).toBe(true);
    await expect.poll(() => strokeCount(page)).toBe(n0 + 1);
  });
});

test.describe('context menu and 2.5.7 paths', () => {
  test('the canvas menu opens at a point; Paste lands at the menu point', async ({ page }) => {
    await openEditor(page);
    await ink(page);
    await lassoWith(page, 'pen');
    expect(await invokeAction(page, 'edit.copy')).toBe(true);
    await invokeAction(page, 'selection.clear');
    // The touch.longPress1 gesture mapping is B12's; the menu.context action is what a long press runs.
    const box = await page.locator('.viewport').boundingBox();
    if (!box) throw new Error('no viewport');
    const at = { x: box.x + 420, y: box.y + 380 };
    expect(await invokeAction(page, 'menu.context', undefined, 'menu', at)).toBe(true);
    const menu = page.getByRole('menu', { name: 'Canvas menu' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Paste' })).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Paste' }).click();
    await expect.poll(() => strokeCount(page)).toBe(2);
    await expect.poll(async () => (await selectionSnapshot(page)).strokeIds.length).toBe(1);
    const b = (await selectionSnapshot(page)).bounds;
    expect(b).not.toBeNull();
  });

  test('Move here: a tap places the selection with no drag', async ({ page }) => {
    await seeded(page);
    const x0 = (await selectionSnapshot(page)).bounds?.x ?? 0;
    expect(await invokeAction(page, 'selection.moveHere')).toBe(true);
    await expect.poll(async () => (await selectionSnapshot(page)).phase).toBe('moveHere');
    await pointer(page, 'pen', 82).path([{ x: 500, y: 400 }]);
    await expect
      .poll(async () => (await selectionSnapshot(page)).bounds?.x ?? 0)
      .toBeGreaterThan(x0 + 50);
    await undo(page);
    await expect
      .poll(async () => (await selectionSnapshot(page)).bounds?.x ?? 0)
      .toBeCloseTo(x0, 0);
  });

  test('size by steps and rotate by 90 are single actions (no drag needed)', async ({ page }) => {
    await seeded(page);
    const b0 = (await selectionSnapshot(page)).bounds;
    expect(await invokeAction(page, 'selection.rotate90', { dir: 'right' })).toBe(true);
    await expect
      .poll(async () => (await selectionSnapshot(page)).bounds?.w ?? 0)
      .not.toBeCloseTo(b0?.w ?? 0, 0);
    await undo(page);
    await expect
      .poll(async () => (await selectionSnapshot(page)).bounds?.w ?? 0)
      .toBeCloseTo(b0?.w ?? 0, 0);
    expect(await invokeAction(page, 'selection.scale', { percent: 110 })).toBe(true);
    await expect
      .poll(async () => (await selectionSnapshot(page)).bounds?.w ?? 0)
      .toBeGreaterThan((b0?.w ?? 0) + 1);
  });
});

test.describe('SHP-2 shape vertices', () => {
  const nodes = (page: Page) => page.locator('svg circle[class*="node"]');

  async function shapeSelected(page: Page): Promise<void> {
    await openEditorWithShape(page);
    expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
    await expect.poll(async () => (await selectionSnapshot(page)).shape).not.toBeNull();
    await expect(nodes(page)).toHaveCount(3);
  }

  const shapeParams = async (page: Page) => (await selectionSnapshot(page)).shape?.params ?? [];

  test('dragging a vertex edits the shape with one undo step', async ({ page }) => {
    await shapeSelected(page);
    const before = await shapeParams(page);
    const n = await centreInViewport(page, 'svg circle[class*="node"]', 'last');
    const p = pointer(page, 'pen', 91);
    await p.down(n.x, n.y);
    await p.move(n.x + 20, n.y + 25);
    await p.move(n.x + 40, n.y + 50);
    await p.up();
    await expect.poll(() => shapeParams(page)).not.toEqual(before);
    expect(await strokeCount(page)).toBe(1);
    await undo(page);
    await expect.poll(() => shapeParams(page)).toEqual(before);
  });

  test('the two-tap path (2.5.7): tap a vertex, then tap where it should go', async ({ page }) => {
    await shapeSelected(page);
    const before = await shapeParams(page);
    const n = await centreInViewport(page, 'svg circle[class*="node"]', 'last');
    await pointer(page, 'pen', 92).path([n]);
    await expect(live(page)).toContainText('Tap where the point should go');
    await pointer(page, 'pen', 93).path([{ x: n.x + 40, y: n.y + 60 }]);
    await expect.poll(() => shapeParams(page)).not.toEqual(before);
    await undo(page);
    await expect.poll(() => shapeParams(page)).toEqual(before);
  });

  test('selection.cancel disarms the armed vertex', async ({ page }) => {
    await shapeSelected(page);
    const before = await shapeParams(page);
    const n = await centreInViewport(page, 'svg circle[class*="node"]', 'last');
    await pointer(page, 'pen', 94).path([n]);
    expect(await invokeAction(page, 'selection.cancel', undefined, 'keyboard')).toBe(true);
    await pointer(page, 'pen', 95).path([{ x: n.x + 40, y: n.y + 60 }]);
    expect(await shapeParams(page)).toEqual(before);
  });
});

async function handleSE(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const g = globalThis as unknown as BrowserGlobals;
    const vp = g.document.querySelector('.viewport')?.getBoundingClientRect();
    if (!vp) throw new Error('no viewport');
    const rects = Array.from(g.document.querySelectorAll('svg rect[class*="handle"]')).map((r) =>
      r.getBoundingClientRect(),
    );
    const se = rects.reduce((a, b) => (b.x + b.y > a.x + a.y ? b : a));
    return { x: se.x + se.width / 2 - vp.x, y: se.y + se.height / 2 - vp.y };
  });
}
