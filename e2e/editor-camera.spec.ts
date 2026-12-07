import { openEditor } from './support/editor.ts';
import { fingerFling } from './support/fingers.ts';
import { expect, test, type Page, type TestInfo } from './support/test.ts';

interface ViewportSnapshot {
  readonly zoom: number;
  readonly fitWidth: boolean;
  readonly topPt: number;
}

/** The engine's viewport snapshot: it updates once the camera has settled. */
async function viewport(page: Page): Promise<ViewportSnapshot> {
  const snapshot = await page.evaluate(() =>
    (
      globalThis as unknown as {
        __nen?: { editor?: { snapshot(topic: 'viewport'): ViewportSnapshot } };
      }
    ).__nen?.editor?.snapshot('viewport'),
  );
  if (!snapshot) throw new Error('Missing editor hooks');
  return snapshot;
}

/** Touch checks run on the landscape touch projects (B1b-fix ruling 11). */
function touchProjects(testInfo: TestInfo): void {
  test.skip(
    testInfo.project.name === 'webkit-portrait',
    'Touch checks run on webkit-landscape and chromium-landscape',
  );
}

test('[GEST-1] pans the way two fingers move and keeps a fling going, without zooming', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page, 8);
  const before = await viewport(page);
  // Two fingers go 200 px up in 80 ms (one finger per event), then lift at 2.5 px/ms. The content follows them up,
  // so the view scrolls down about 190 px (the first step starts the gesture), and the fling carries on downwards.
  await fingerFling(
    page.locator('.viewport'),
    [
      { x: 300, y: 600 },
      { x: 420, y: 600 },
    ],
    { x: 0, y: -200 },
  );
  await expect
    .poll(async () => ((await viewport(page)).topPt - before.topPt) * before.zoom, {
      timeout: 10_000,
    })
    .toBeGreaterThan(300);
  const after = await viewport(page);
  expect(after.zoom).toBe(before.zoom);
  expect(after.fitWidth).toBe(before.fitWidth);
});

test('[GEST-1][PAGE-1] pans with a middle-button drag and scrolls with the wheel @desktop', async ({
  page,
}) => {
  await openEditor(page, 8);
  const rect = await page.locator('.viewport').boundingBox();
  if (!rect) throw new Error('Canvas is hidden');
  const before = await viewport(page);
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height * 0.75;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(x, y - 150, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  // The content follows the cursor 150 px up: the view scrolls down 150 px.
  await expect
    .poll(async () => Math.abs(((await viewport(page)).topPt - before.topPt) * before.zoom - 150))
    .toBeLessThan(2);
  const dragged = await viewport(page);
  await page.mouse.wheel(0, 240);
  // A wheel keeps the platform direction: a positive delta scrolls down.
  await expect
    .poll(async () => Math.abs(((await viewport(page)).topPt - dragged.topPt) * before.zoom - 240))
    .toBeLessThan(2);
  const after = await viewport(page);
  expect(after.zoom).toBe(before.zoom);
  expect(after.fitWidth).toBe(before.fitWidth);
});
