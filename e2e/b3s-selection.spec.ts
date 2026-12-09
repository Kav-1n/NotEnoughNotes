import { expectNoAxeViolations } from './support/axe.ts';
import { editorViewport, openEditor, strokeCount } from './support/editor.ts';
import { setColorScheme } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { hasAction, invokeAction, selectionSnapshot } from './support/selection.ts';
import { openEditorWithShape } from './support/shape.ts';
import { shot } from './support/shot.ts';
import { expect, test, type Page } from './support/test.ts';

const INK = [
  { x: 140, y: 200, pressure: 0.5 },
  { x: 200, y: 215, pressure: 0.6 },
  { x: 260, y: 200, pressure: 0.5 },
  { x: 300, y: 230, pressure: 0.5 },
];
const LOOP = [
  { x: 100, y: 150 },
  { x: 360, y: 150 },
  { x: 360, y: 300 },
  { x: 100, y: 300 },
  { x: 100, y: 152 },
];

async function inkAndSelect(page: Page): Promise<void> {
  await openEditor(page);
  const viewport = page.locator('.viewport');
  await drawPenStroke(page, viewport, INK, { mode: 'synthetic' });
  await expect.poll(() => strokeCount(page)).toBe(1);
  expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
  await drawPenStroke(page, viewport, LOOP, { mode: 'synthetic' });
  await expect.poll(async () => (await selectionSnapshot(page)).strokeIds.length).toBe(1);
}

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selection actions' });

test('[SEL-1] lasso selects ink, moves it with one undo step', async ({ page }, testInfo) => {
  await inkAndSelect(page);
  await expect(bar(page)).toBeVisible();
  await shot(page, testInfo, 'sel-bar');
  const before = (await selectionSnapshot(page)).bounds;
  const viewport = page.locator('.viewport');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 220, y: 215 },
      { x: 250, y: 235 },
      { x: 280, y: 255 },
    ],
    { mode: 'synthetic' },
  );
  await expect
    .poll(async () => (await selectionSnapshot(page)).bounds?.x ?? 0)
    .toBeGreaterThan((before?.x ?? 0) + 20);
  expect(await strokeCount(page)).toBe(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect
    .poll(async () => (await selectionSnapshot(page)).bounds?.x ?? 0)
    .toBeCloseTo(before?.x ?? 0, 0);
});

test('[SEL-2] duplicates, copies, pastes and deletes through the bar and keyboard', async ({
  page,
}) => {
  await inkAndSelect(page);
  await bar(page).getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect.poll(() => strokeCount(page)).toBe(2);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => strokeCount(page)).toBe(1);
  await invokeAction(page, 'edit.selectAll');
  await bar(page).getByRole('button', { name: 'Copy', exact: true }).click();
  await invokeAction(page, 'edit.paste');
  await expect.poll(() => strokeCount(page)).toBe(2);
  await bar(page).getByRole('button', { name: 'More selection actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await expect.poll(() => strokeCount(page)).toBe(1);
});

// B10 registers `selection.convertToText` (the coordinator allowed B10 to update these two SEL-3 cases).
test('[SEL-3] Convert to Text is offered for selected writing ink', async ({ page }) => {
  await inkAndSelect(page);
  expect(await hasAction(page, 'selection.convertToText')).toBe(true);
  const convert = bar(page).getByRole('button', { name: 'Convert to text' });
  await expect(convert).toBeVisible();
  await expect(convert).not.toHaveAttribute('aria-disabled', 'true');
});

test('[SEL-3] Convert to Text is disabled for a selection without writing strokes', async ({
  page,
}) => {
  await openEditorWithShape(page);
  expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
  await expect.poll(async () => (await selectionSnapshot(page)).strokeIds.length).toBe(1);
  const convert = bar(page).getByRole('button', { name: 'Convert to text' });
  await expect(convert).toBeVisible();
  await expect(convert).toHaveAttribute('aria-disabled', 'true');
});

test('[SEL-2] selection bar and its menu have no axe violations, light and dark', async ({
  page,
}) => {
  await inkAndSelect(page);
  await bar(page).getByRole('button', { name: 'More selection actions', exact: true }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await setColorScheme(page, 'dark');
  await expectNoAxeViolations(page);
});

test('[SEL-2] the bar stays inside the viewport @layout', async ({ page }) => {
  await inkAndSelect(page);
  const box = await bar(page).boundingBox();
  const vp = await editorViewport(page);
  expect(vp).toBeDefined();
  const size = page.viewportSize();
  expect(box).not.toBeNull();
  if (box && size) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height + 0.5);
  }
});
