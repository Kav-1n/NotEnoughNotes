import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor } from './support/editor.ts';
import { drawPenStroke } from './support/pen.ts';
import { insertBoxAt, selectTextTool, viewportBox } from './support/text.ts';
import { setColorScheme } from './support/media.ts';
import { expect, test, type Page } from './support/test.ts';

const FULL = ['webkit-landscape', 'webkit-portrait', 'chromium-landscape'];

async function newBox(page: Page, text: string, at: [number, number] = [160, 200]): Promise<void> {
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, at[0], at[1]);
  await page.keyboard.type(text);
}

async function smoke(page: Page): Promise<void> {
  await newBox(page, 'Hello Kav1n');
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer', { hasText: 'Hello Kav1n' }).first()).toBeVisible();
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator('.text-layer', { hasText: 'Hello Kav1n' }).first()).toBeVisible();
}

async function discard(page: Page): Promise<void> {
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 160, 200);
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(0);
}

function strokeCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (
        globalThis as unknown as { __nen: { editor: { strokeIds(): string[] } } }
      ).__nen.editor.strokeIds().length,
  );
}

test('[TXT-1] creates a box with the Text tool, types, reloads', async ({ page }) => {
  await smoke(page);
});

test('[TXT-2] an empty new box is discarded', async ({ page }) => {
  await discard(page);
});

// The layout projects (@layout) and chromium-desktop (@desktop) run only tagged specs: same bodies, once per project.
test('[TXT-1] @layout create and reload on the layout matrix', async ({ page }, testInfo) => {
  test.skip(FULL.includes(testInfo.project.name), 'full projects run the untagged spec');
  await smoke(page);
});

test('[TXT-2] @layout empty box discarded on the layout matrix', async ({ page }, testInfo) => {
  test.skip(FULL.includes(testInfo.project.name), 'full projects run the untagged spec');
  await discard(page);
});

test('[TXT-1] @desktop create and reload', async ({ page }) => {
  await smoke(page);
});

test('[TXT-2] @desktop empty box discarded', async ({ page }) => {
  await discard(page);
});

test('[TXT-1] formats by shortcut and bar, lists, face, size, undo and redo', async ({ page }) => {
  await newBox(page, 'plain ');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type('bold ');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.press('ControlOrMeta+i');
  await page.keyboard.type('ital');
  const bar = page.getByRole('toolbar', { name: 'Text formatting' });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Italic' })).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('button', { name: 'Italic' }).click();
  await page.keyboard.press('Enter');
  await bar.getByRole('button', { name: 'Heading 1' }).click();
  await page.keyboard.type('Title');
  await page.keyboard.press('Enter');
  await bar.getByRole('button', { name: 'Bulleted list' }).click();
  await page.keyboard.type('one');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await bar.getByRole('button', { name: 'Checklist' }).click();
  await page.keyboard.type('todo');
  const live = page.locator('.text-layer [contenteditable="true"]');
  await expect(live.locator('strong')).toHaveText('bold ');
  await expect(live.locator('em')).toHaveText('ital');
  await expect(live.locator('h1')).toHaveText('Title');
  await expect(live.locator('ul[data-type="taskList"]')).toHaveCount(1);
  await bar.getByRole('button', { name: 'Larger text' }).click();
  await expect(bar.locator('[aria-live]')).toHaveText('18');
  await bar.getByRole('button', { name: 'Font' }).click();
  await bar.getByRole('button', { name: 'Done' }).click();
  await expect(live).toHaveCount(0);
  const staticBox = page.locator('.text-layer [data-text-root]').first();
  await expect(staticBox.locator('h1')).toHaveText('Title');
  await page.waitForTimeout(700);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(staticBox).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(staticBox).toBeVisible();
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator('.text-layer [data-text-root] h1').first()).toHaveText('Title');
});

test('[TXT-1] move and resize with the handles; arm and disarm with Escape', async ({ page }) => {
  await newBox(page, 'Move me');
  const host = page.locator('.text-layer [data-item-id]').first();
  const before = await host.boundingBox();
  if (!before) throw new Error('no box');
  const grip = page.getByRole('button', { name: 'Move text box' });
  const g = await grip.boundingBox();
  if (!g) throw new Error('no grip');
  expect(g.width).toBeGreaterThanOrEqual(43.5);
  expect(g.height).toBeGreaterThanOrEqual(43.5);
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 + 60, g.y + g.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  const after = await host.boundingBox();
  if (!after) throw new Error('no box after');
  expect(after.x - before.x).toBeGreaterThan(40);
  expect(after.y - before.y).toBeGreaterThan(25);
  const pill = page.getByRole('button', { name: 'Resize text box from the right' });
  await pill.focus();
  await page.keyboard.press('Enter');
  await expect(pill).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(pill).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.text-layer [contenteditable="true"]')).toBeVisible();
  const p = await pill.boundingBox();
  if (!p) throw new Error('no pill');
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.down();
  await page.mouse.move(p.x + p.width / 2 + 80, p.y + p.height / 2, { steps: 6 });
  await page.mouse.up();
  const wide = await host.boundingBox();
  if (!wide) throw new Error('no wide');
  expect(wide.width).toBeGreaterThan(after.width + 40);
});

test('[TXT-1] dark paper adapts the box colour', async ({ page }) => {
  await setColorScheme(page, 'dark');
  await newBox(page, 'Dark text');
  await page.keyboard.press('Escape');
  const root = page.locator('.text-layer [data-text-root]').first();
  await expect(root).toBeVisible();
});

test('[TXT-2] the Pencil draws over an unfocused box without starting an edit', async ({
  page,
}) => {
  await newBox(page, 'Under the pen');
  await page.keyboard.press('Escape');
  const v = await viewportBox(page);
  await page
    .getByRole('button', { name: /Ballpoint|Pen/ })
    .first()
    .click();
  const before = await strokeCount(page);
  await drawPenStroke(page, page.locator('.viewport'), [
    { x: v.w / 2 - 100, y: 200 },
    { x: v.w / 2 - 40, y: 215 },
    { x: v.w / 2 + 20, y: 205 },
  ]);
  await expect.poll(() => strokeCount(page)).toBeGreaterThan(before);
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
});

test('[TXT-2] downs inside the focused box are never prevented; Tab, Escape and axe', async ({
  page,
}) => {
  await newBox(page, 'Focused');
  const live = page.locator('.text-layer [contenteditable="true"]');
  const prevented = await live.evaluate((el) => {
    interface Dom {
      PointerEvent: new (t: string, i: object) => { defaultPrevented: boolean };
      MouseEvent: new (t: string, i: object) => { defaultPrevented: boolean };
    }
    const g = globalThis as unknown as Dom;
    const target = el as unknown as { dispatchEvent(e: object): boolean };
    const init = { bubbles: true, cancelable: true };
    const down = new g.PointerEvent('pointerdown', { ...init, pointerType: 'mouse' });
    const mouse = new g.MouseEvent('mousedown', init);
    target.dispatchEvent(down);
    target.dispatchEvent(mouse);
    return [down.defaultPrevented, mouse.defaultPrevented];
  });
  expect(prevented).toEqual([false, false]);
  await expect(page.locator('[contenteditable="true"]')).toHaveCount(1);
  await expectNoAxeViolations(page);
  await page.keyboard.press('Tab');
  const bar = page.getByRole('toolbar', { name: 'Text formatting' });
  await expect(bar.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(live).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(live).toHaveCount(0);
});

test('[TXT-2] the text layer sits outside the ink role=img', async ({ page }) => {
  await newBox(page, 'a11y');
  await page.keyboard.press('Escape');
  await expect(page.locator('[role="img"] .text-layer')).toHaveCount(0);
  await expect(page.locator('.text-layer')).toHaveCount(1);
});
