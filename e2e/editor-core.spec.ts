import { expectNoAxeViolations } from './support/axe.ts';
import { waitForAnimations, waitForEditorReady } from './support/settle.ts';
import { editorViewport, openEditor, strokeCount } from './support/editor.ts';
import { fingerPinch } from './support/fingers.ts';
import { drawPenStroke } from './support/pen.ts';
import { expect, test } from './support/test.ts';

test('[INK-1][INK-2][HIST-1] commits Pencil ink, undoes, redoes and reloads', async ({ page }) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 130, y: 180, pressure: 0.4 },
      { x: 190, y: 200, pressure: 0.6 },
      { x: 260, y: 220, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => strokeCount(page)).toBe(0);
  await expect(page.getByText('Undid stroke', { exact: true }).first()).toBeAttached();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(() => strokeCount(page)).toBe(1);
  await page.reload();
  await waitForEditorReady(page);
  await expect.poll(() => strokeCount(page), { timeout: 15_000 }).toBe(1); // slow WebKit reopen under load
});

test('[INK-1] rolls back a short cancelled Pencil contact and can draw again', async ({ page }) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');
  const points = [
    { x: 130, y: 180 },
    { x: 160, y: 195 },
  ];
  await drawPenStroke(page, viewport, points, { terminal: 'cancel' });
  await expect.poll(() => strokeCount(page)).toBe(0);
  await drawPenStroke(page, viewport, points);
  await expect.poll(() => strokeCount(page)).toBe(1);
});

test('[GEST-1][PAGE-1] pinches on the canvas and saves the zoom on reopen', async ({ page }) => {
  const id = await openEditor(page, 3);
  const before = await editorViewport(page);
  await fingerPinch(page.locator('.viewport'), {
    center: { x: 300, y: 360 },
    startDistance: 90,
    endDistance: 175,
  });
  await expect
    .poll(async () => (await editorViewport(page))?.zoom ?? 0)
    .toBeGreaterThan(before?.zoom ?? 0);
  const zoom = (await editorViewport(page))?.zoom ?? 0;
  await page.getByRole('button', { name: 'Back to Library', exact: true }).first().click();
  await expect(page.locator('.viewport')).toHaveCount(0);
  await page.goto(`./#/n/${encodeURIComponent(id)}`);
  await waitForEditorReady(page);
  await expect
    .poll(async () => (await editorViewport(page))?.zoom ?? 0, { timeout: 15_000 }) // slow WebKit reopen under load
    .toBeCloseTo(zoom, 2);
});

test('[APP-1][PAGE-1] editor has named landmarks and fits the viewport @layout', async ({
  page,
}) => {
  await openEditor(page);
  await expect(page.getByRole('main', { name: 'Notebook canvas' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Page 1 of 1' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Handwriting' })).toBeVisible();
  expect(
    await page.evaluate(() => {
      const doc = (
        globalThis as unknown as {
          document: { documentElement: { scrollWidth: number; clientWidth: number } };
        }
      ).document;
      return doc.documentElement.scrollWidth <= doc.documentElement.clientWidth;
    }),
  ).toBe(true);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to page' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main', { name: 'Notebook canvas' })).toBeFocused();
  await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
  await expectNoAxeViolations(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
  await expectNoAxeViolations(page);
});

test('[INK-1][PAGE-1] handles mouse drawing and wheel zoom @desktop', async ({ page }) => {
  await openEditor(page, 2);
  const view = page.locator('.viewport');
  const rect = await view.boundingBox();
  if (!rect) throw new Error('Canvas is hidden');
  const x = rect.x + rect.width / 3;
  const y = rect.y + rect.height / 3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 100, y + 25, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => strokeCount(page)).toBe(1);
  const before = (await editorViewport(page))?.zoom ?? 0;
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await editorViewport(page))?.zoom ?? 0).toBeGreaterThan(before);
});
