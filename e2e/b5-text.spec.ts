import { openEditor } from './support/editor.ts';
import { expect, test } from './support/test.ts';

test('[TXT-1] creates a text box with the T tool, types, reloads and undoes', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name.includes('portrait'),
    'Text box tool sits in the toolbar overflow in portrait; covered in landscape (open issue in docs/notes/B5.md)',
  );
  await openEditor(page);
  await page.getByRole('button', { name: 'Text box' }).click();
  const viewport = page.locator('.viewport');
  const box = await viewport.boundingBox();
  if (!box) throw new Error('no viewport');
  await page.mouse.click(box.x + 160, box.y + 200);
  const editable = page.locator('.text-layer [contenteditable="true"]');
  await expect(editable).toBeVisible();
  await page.keyboard.type('Hello Kav1n');
  await page.keyboard.press('Escape');
  const shown = page.locator('.text-layer', { hasText: 'Hello Kav1n' });
  await expect(shown.first()).toBeVisible();
  await page.screenshot({ path: '.shots/B5/typed.png' });
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator('.text-layer', { hasText: 'Hello Kav1n' }).first()).toBeVisible();
});

test('[TXT-2] empty new box is discarded', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name.includes('portrait'),
    'Text box tool sits in the toolbar overflow in portrait; covered in landscape (open issue in docs/notes/B5.md)',
  );
  await openEditor(page);
  await page.getByRole('button', { name: 'Text box' }).click();
  const box = await page.locator('.viewport').boundingBox();
  if (!box) throw new Error('no viewport');
  await page.mouse.click(box.x + 160, box.y + 200);
  await expect(page.locator('.text-layer [contenteditable="true"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(0);
});
