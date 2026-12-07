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

/** Live contact tokens in the engine's router (`__nen.editor.contactCount()`). */
async function contactCount(page: Page): Promise<number> {
  const count = await page.evaluate(() =>
    (
      globalThis as unknown as { __nen?: { editor?: { contactCount(): number } } }
    ).__nen?.editor?.contactCount(),
  );
  if (count === undefined) throw new Error('Missing editor hooks');
  return count;
}

interface DomBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Two fingers go down on the canvas; the first lifts there and the second lifts over the editor chrome, outside
 * `.viewport` (a touch has no pointer capture, ADR-0006 §1).
 */
async function liftOneFingerOverChrome(page: Page): Promise<void> {
  await page.evaluate(() => {
    interface Target {
      getBoundingClientRect(): DomBox;
      dispatchEvent(ev: unknown): boolean;
    }
    const g = globalThis as unknown as {
      document: { querySelector(selector: string): Target | null };
      PointerEvent: new (type: string, init?: Record<string, unknown>) => object;
    };
    const canvas = g.document.querySelector('.viewport');
    const chrome = g.document.querySelector('header[role="banner"]');
    if (!canvas || !chrome) throw new Error('Missing editor elements');
    const emit = (el: Target, type: string, pointerId: number, x: number, y: number): void => {
      const down = type !== 'pointerup';
      el.dispatchEvent(
        new g.PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId,
          pointerType: 'touch',
          isPrimary: pointerId === 201,
          clientX: x,
          clientY: y,
          width: 22,
          height: 22,
          pressure: down ? 0.5 : 0,
          button: 0,
          buttons: down ? 1 : 0,
        }),
      );
    };
    const box = canvas.getBoundingClientRect();
    const bar = chrome.getBoundingClientRect();
    const x = box.x + 300;
    const y = box.y + 500;
    emit(canvas, 'pointerdown', 201, x, y);
    emit(canvas, 'pointerdown', 202, x + 120, y);
    emit(canvas, 'pointerup', 201, x, y);
    emit(chrome, 'pointerup', 202, bar.x + bar.width / 2, bar.y + bar.height / 2);
  });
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

test('[GEST-1] a finger that lifts over the toolbar ends, and the next two-finger pan works', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page, 8);
  const before = await viewport(page);
  await liftOneFingerOverChrome(page);
  // Both contacts ended: no scheduler token is left (B1b-fix ruling 7.1).
  await expect.poll(() => contactCount(page)).toBe(0);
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
    .toBeGreaterThan(150);
  expect(await contactCount(page)).toBe(0);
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
