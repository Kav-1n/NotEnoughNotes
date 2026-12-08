import { expect, type Locator, type Page } from './test.ts';

/** Selects the Text box tool as a user would: the toolbar button, or the More menu where the toolbar overflows. */
export async function selectTextTool(page: Page): Promise<void> {
  const direct = page.getByRole('button', { name: 'Text box' });
  if (await direct.isVisible()) {
    await direct.click();
    return;
  }
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Text box' }).click();
  await expect(page.getByRole('menu', { name: 'More options' })).toHaveCount(0);
}

export async function viewportBox(
  page: Page,
): Promise<{ x: number; y: number; w: number; h: number }> {
  const box = await page.locator('.viewport').boundingBox();
  if (!box) throw new Error('no viewport');
  return { x: box.x, y: box.y, w: box.width, h: box.height };
}

/** Tap with the Text tool active, then wait for the live editor. */
export async function insertBoxAt(page: Page, dx: number, dy: number): Promise<Locator> {
  const v = await viewportBox(page);
  await page.mouse.click(v.x + dx, v.y + dy);
  const editable = page.locator('.text-layer [contenteditable="true"]');
  await expect(editable).toBeVisible();
  return editable;
}
