/**
 * B3s anatomy (B3s-fix ruling 16, app part; 04-selection-objects §1 and §1.1; components.md D2.1).
 * The selection bar, its Recolor palette row, its More menu, the Move to page picker, the rotate badge and the canvas
 * menu, at the iPad landscape and portrait sizes, each checked with axe in light and in dark:
 * - the bar stays clear of the selection box and of every drawn handle's 44 × 44 pt hit zone, and fades out (letting
 *   pointers through) while a transform runs;
 * - the palette is one row above or below the bar, never inline in it, and the More menu never covers the bar or (at
 *   these sizes) the selection box, whose previews its Steppers drive;
 * - Escape closes only the open popup; the selection stays.
 * With `SHOTS=1 NEN_TASK=B3s` each state is saved to `.shots/B3s/` (not committed) for the visual review against
 * `docs/design/shots/D2-editor-lasso-light-1180x820.png`.
 */
import { expectNoAxeViolations } from './support/axe.ts';
import type { BrowserGlobals } from './support/dom.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { pointer } from './support/pointer.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { shot } from './support/shot.ts';
import { expect, test, type Locator, type Page, type TestInfo } from './support/test.ts';

interface Pt {
  readonly x: number;
  readonly y: number;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const SIZES = [
  { name: 'landscape', width: 1180, height: 820 },
  { name: 'portrait', width: 820, height: 1180 },
] as const;
const SCHEMES = ['light', 'dark'] as const;

/** The engine's hit zone around each drawn handle (`HANDLE_ZONE_PT`; 04 §1.1). */
const HANDLE_ZONE = 44;
/** The palette row and the More menu keep this gap from the bar (8 pt, `space.2`), less half a pixel of rounding. */
const ROW_GAP = 7.5;

const bar = (page: Page): Locator =>
  page.getByRole('toolbar', { name: 'Selection actions', exact: true });
const recolorButton = (page: Page): Locator =>
  bar(page).getByRole('button', { name: 'Recolor', exact: true });
const palette = (page: Page): Locator => page.getByRole('group', { name: 'Recolor', exact: true });
const moreButton = (page: Page): Locator =>
  bar(page).getByRole('button', { name: 'More selection actions', exact: true });
const moreMenu = (page: Page): Locator =>
  page.getByRole('menu', { name: 'More selection actions', exact: true });
/** The More popup as drawn: the menu and its Stepper group share one glass panel (U1 `ContextMenu`). */
const morePanel = (page: Page): Locator =>
  page.getByRole('region', { name: 'More selection actions', exact: true });
const pagePicker = (page: Page): Locator =>
  page.getByRole('dialog', { name: 'Move to page', exact: true });
const canvasMenu = (page: Page): Locator =>
  page.getByRole('menu', { name: 'Canvas menu', exact: true });

async function rectOf(locator: Locator): Promise<Box> {
  const r = await locator.boundingBox();
  if (r === null) throw new Error('the element is not rendered');
  return r;
}

function overlaps(a: Box, b: Box): boolean {
  const e = 0.5; // sub-pixel rounding
  return (
    a.x < b.x + b.width - e &&
    b.x < a.x + a.width - e &&
    a.y < b.y + b.height - e &&
    b.y < a.y + a.height - e
  );
}

const fmt = (r: Box): string =>
  `{x ${r.x.toFixed(1)}, y ${r.y.toFixed(1)}, w ${r.width.toFixed(1)}, h ${r.height.toFixed(1)}}`;

function expectInsideWindow(r: Box, size: { width: number; height: number }, what: string): void {
  expect(r.x, `${what} ${fmt(r)} starts left of the window`).toBeGreaterThanOrEqual(0);
  expect(r.y, `${what} ${fmt(r)} starts above the window`).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width, `${what} ${fmt(r)} ends right of the window`).toBeLessThanOrEqual(
    size.width,
  );
  expect(r.y + r.height, `${what} ${fmt(r)} ends below the window`).toBeLessThanOrEqual(
    size.height,
  );
}

/** A handwritten-looking word and its underline around `c` (`.viewport` px). */
function inkAround(c: Pt): Pt[][] {
  const word = Array.from({ length: 25 }, (_, i) => ({
    x: c.x - 120 + i * 10,
    y: c.y - 12 + Math.round(Math.sin(i / 1.5) * 14),
  }));
  const underline = [
    { x: c.x - 115, y: c.y + 26 },
    { x: c.x - 40, y: c.y + 30 },
    { x: c.x + 40, y: c.y + 27 },
    { x: c.x + 118, y: c.y + 31 },
  ];
  return [word, underline];
}

function loopAround(c: Pt): Pt[] {
  return [
    { x: c.x - 160, y: c.y - 60 },
    { x: c.x + 160, y: c.y - 60 },
    { x: c.x + 160, y: c.y + 60 },
    { x: c.x - 160, y: c.y + 60 },
    { x: c.x - 160, y: c.y - 58 },
  ];
}

/** The selection box and the 44 × 44 hit zone around each drawn handle and the rotate pill (client px). */
function overlayGeometry(page: Page): Promise<{ box: Box; zones: Box[] }> {
  return page.evaluate((zone) => {
    const g = globalThis as unknown as BrowserGlobals;
    const layer = 'div[aria-hidden="true"] > svg';
    const outline = g.document.querySelector(`${layer} > polygon[class*="box"]`);
    if (outline === null) throw new Error('no selection box');
    const b = outline.getBoundingClientRect();
    const zones = Array.from(g.document.querySelectorAll(`${layer} > [class*="handle"]`)).map(
      (el) => {
        const r = el.getBoundingClientRect();
        const cx = r.x + r.width / 2;
        const cy = r.y + r.height / 2;
        return { x: cx - zone / 2, y: cy - zone / 2, width: zone, height: zone };
      },
    );
    return { box: { x: b.x, y: b.y, width: b.width, height: b.height }, zones };
  }, HANDLE_ZONE);
}

async function barSettled(page: Page): Promise<void> {
  await expect(bar(page)).toBeVisible();
  await expect(bar(page)).toHaveCSS('opacity', '1');
  await settleTransitions(page);
}

/** Opens a two-page notebook at `size`, writes two strokes and lassoes them with the Pencil. */
async function inkAndSelect(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await openEditor(page, 2);
  const vp = await rectOf(page.locator('.viewport'));
  const c = { x: Math.round(vp.width / 2), y: Math.round(vp.height * 0.6) };
  for (const [i, stroke] of inkAround(c).entries()) {
    await pointer(page, 'pen', 61 + i).path(stroke);
    await expect.poll(() => strokeCount(page)).toBe(i + 1);
  }
  expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
  await pointer(page, 'pen', 70).path(loopAround(c));
  await expect.poll(async () => (await selectionSnapshot(page)).strokeIds.length).toBe(2);
  await barSettled(page);
}

async function check(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, name);
}

async function barState(page: Page, testInfo: TestInfo, tag: string, size: Box): Promise<Box> {
  const { box, zones } = await overlayGeometry(page);
  expect(zones, 'eight scale handles and the rotate pill').toHaveLength(9);
  const b = await rectOf(bar(page));
  expectInsideWindow(b, size, 'the bar');
  expect(overlaps(b, box), `the bar ${fmt(b)} covers the selection box ${fmt(box)}`).toBe(false);
  for (const z of zones) {
    expect(overlaps(b, z), `the bar ${fmt(b)} covers the handle zone ${fmt(z)}`).toBe(false);
  }
  await check(page, testInfo, `${tag}-bar`);
  return b;
}

/** A rotate drag: the degree badge replaces the pill and the bar fades out; selection.cancel writes nothing. */
async function rotateState(page: Page, testInfo: TestInfo, tag: string): Promise<void> {
  const before = (await selectionSnapshot(page)).bounds;
  const pill = await page.evaluate(() => {
    const g = globalThis as unknown as BrowserGlobals;
    const vp = g.document.querySelector('.viewport')?.getBoundingClientRect();
    const el = g.document.querySelector('div[aria-hidden="true"] > svg > circle[class*="handle"]');
    if (!vp || !el) throw new Error('no rotate pill');
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2 - vp.x, y: r.y + r.height / 2 - vp.y };
  });
  const p = pointer(page, 'pen', 80);
  await p.down(pill.x, pill.y);
  await p.move(pill.x + 30, pill.y + 10);
  await p.move(pill.x + 60, pill.y + 30);
  await expect(page.locator('div[aria-hidden="true"] > [class*="badge"]')).toContainText('°');
  await expect(bar(page)).toHaveCSS('opacity', '0');
  await expect(bar(page)).toHaveCSS('pointer-events', 'none');
  await shot(page, testInfo, `${tag}-rotate`);
  // The B12 keymap is not mounted yet: Escape during a drag is the keyboard-sourced selection.cancel.
  expect(await invokeAction(page, 'selection.cancel', undefined, 'keyboard')).toBe(true);
  await p.up();
  await expect.poll(async () => (await selectionSnapshot(page)).phase).toBe('idle');
  expect((await selectionSnapshot(page)).bounds).toEqual(before);
  await barSettled(page);
}

async function paletteState(
  page: Page,
  testInfo: TestInfo,
  tag: string,
  barRect: Box,
): Promise<void> {
  await recolorButton(page).click();
  await expect(palette(page)).toBeVisible();
  await expect(recolorButton(page)).toHaveAttribute('aria-expanded', 'true');
  // One row outside the bar (04 §1), never inline in it.
  await expect(bar(page).getByRole('group')).toHaveCount(0);
  const row = await rectOf(palette(page));
  const clear =
    row.y + row.height <= barRect.y - ROW_GAP || row.y >= barRect.y + barRect.height + ROW_GAP;
  expect(clear, `the palette ${fmt(row)} is not one row beside the bar ${fmt(barRect)}`).toBe(true);
  const { zones } = await overlayGeometry(page);
  for (const z of zones) {
    expect(overlaps(row, z), `the palette ${fmt(row)} covers the handle zone ${fmt(z)}`).toBe(
      false,
    );
  }
  await check(page, testInfo, `${tag}-palette`);
  await recolorButton(page).click();
  await expect(palette(page)).toBeHidden();
}

async function moreState(
  page: Page,
  testInfo: TestInfo,
  tag: string,
  barRect: Box,
  size: Box,
): Promise<void> {
  await moreButton(page).click();
  await expect(moreMenu(page)).toBeVisible();
  await expect(moreButton(page)).toHaveAttribute('aria-expanded', 'true');
  // A pen selection: the Stroke width Stepper shows a pen quick width (B3s-fix ruling 5).
  const width = page.getByRole('group', { name: 'Stroke width', exact: true });
  await expect(width).toBeVisible();
  await expect(width).toContainText(/\b[124] pt\b/);
  await expect(page.getByRole('group', { name: 'Size', exact: true })).toBeVisible();
  await expect(moreMenu(page).getByRole('menuitem', { name: 'Rotate left 90°' })).toBeVisible();
  const panel = await rectOf(morePanel(page));
  expectInsideWindow(panel, size, 'the More menu');
  expect(overlaps(panel, barRect), `the More menu ${fmt(panel)} covers the bar`).toBe(false);
  // One row beside the bar: a menu with no room on either side is capped and scrolls instead, away from the box while
  // that side shows half of it (both sizes here), so the Stroke width and Size previews stay in view.
  const beside =
    panel.y + panel.height <= barRect.y - ROW_GAP ||
    panel.y >= barRect.y + barRect.height + ROW_GAP;
  expect(beside, `the More menu ${fmt(panel)} is not one row beside the bar ${fmt(barRect)}`).toBe(
    true,
  );
  const { box } = await overlayGeometry(page);
  expect(overlaps(panel, box), `the More menu ${fmt(panel)} covers the selection ${fmt(box)}`).toBe(
    false,
  );
  await check(page, testInfo, `${tag}-more`);
}

async function pagePickerState(page: Page, testInfo: TestInfo, tag: string): Promise<void> {
  await moreMenu(page).getByRole('menuitem', { name: 'Move to page…', exact: true }).click();
  await expect(pagePicker(page)).toBeVisible();
  await expect(moreMenu(page)).toBeHidden();
  await expect(pagePicker(page).getByRole('group', { name: 'Page', exact: true })).toBeVisible();
  await expect(pagePicker(page).getByRole('button', { name: 'Move', exact: true })).toBeVisible();
  await check(page, testInfo, `${tag}-move-to-page`);
  await page.keyboard.press('Escape');
  await expect(pagePicker(page)).toBeHidden();
  expect((await selectionSnapshot(page)).strokeIds).toHaveLength(2);
  await barSettled(page);
}

async function canvasMenuStates(page: Page, testInfo: TestInfo, sizeName: string): Promise<void> {
  // Copy first, so Paste is live in the menu; then a long press on empty canvas (menu.context with its point).
  expect(await invokeAction(page, 'edit.copy')).toBe(true);
  expect(await invokeAction(page, 'selection.clear', undefined, 'keyboard')).toBe(true);
  await expect(bar(page)).toBeHidden();
  const vp = await rectOf(page.locator('.viewport'));
  const at = { x: Math.round(vp.x + vp.width * 0.55), y: Math.round(vp.y + vp.height * 0.3) };
  expect(await invokeAction(page, 'menu.context', undefined, 'menu', at)).toBe(true);
  await expect(canvasMenu(page)).toBeVisible();
  await expect(
    canvasMenu(page).getByRole('menuitem', { name: 'Paste', exact: true }),
  ).toBeEnabled();
  const panel = await rectOf(page.getByRole('region', { name: 'Canvas menu', exact: true }));
  // A right hand (the default): the menu opens to the left of the press point, down from it.
  expect(panel.x + panel.width, `the menu ${fmt(panel)} crosses the point`).toBeLessThanOrEqual(
    at.x + 1,
  );
  expect(panel.y).toBeGreaterThanOrEqual(at.y - 1);
  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await check(page, testInfo, `${sizeName}-${scheme}-context-menu`);
  }
  await page.keyboard.press('Escape');
  await expect(canvasMenu(page)).toBeHidden();
}

for (const size of SIZES) {
  test(`the selection bar, its popups and the canvas menu (${size.name}, light and dark)`, async ({
    page,
  }, testInfo) => {
    const windowBox = { x: 0, y: 0, width: size.width, height: size.height };
    await inkAndSelect(page, size);
    for (const scheme of SCHEMES) {
      await setColorScheme(page, scheme);
      await barSettled(page);
      const tag = `${size.name}-${scheme}`;
      const barRect = await barState(page, testInfo, tag, windowBox);
      await rotateState(page, testInfo, tag);
      await paletteState(page, testInfo, tag, barRect);
      await moreState(page, testInfo, tag, barRect, windowBox);
      await pagePickerState(page, testInfo, tag);
    }
    await canvasMenuStates(page, testInfo, size.name);
  });
}
