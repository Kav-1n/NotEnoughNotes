import { openEditor } from './support/editor.ts';
import {
  fingerSequence,
  IPAD_FINGERTIP_PT,
  palmContact,
  type TouchPoint,
} from './support/fingers.ts';
import { insertBoxAt, selectTextTool } from './support/text.ts';
import { expect, test, type Locator, type Page, type TestInfo } from './support/test.ts';

// T14h (TXT-1, GEST-1, HIST-1): while a text box is edited and its move grip or a resize pill is armed, the next quick
// single touch on the page places the box, read from raw document pointer events. A touch the palm shield judges a
// palm, or a relaxed touch (HF4d: it may scroll or pan, never tap), never places it and is otherwise ignored: the box
// stays and the handle stays armed. A finger tap the shield accepts places it, and one Undo puts it back. Touches are
// synthetic pointer events with set contact sizes and timestamps (`support/fingers.ts`); points are relative to
// `.viewport`.

interface GestureEventView {
  readonly kind: string;
  readonly detail?: Readonly<Record<string, unknown>>;
}

interface NenHooks {
  readonly editor: {
    snapshot: (topic: string) => unknown;
  };
}

/** Touch checks run on the landscape touch projects (B1b-fix ruling 11). */
function touchProjects(testInfo: TestInfo): void {
  test.skip(
    testInfo.project.name === 'webkit-portrait',
    'Touch checks run on webkit-landscape and chromium-landscape',
  );
}

function canvas(page: Page): Locator {
  return page.locator('.viewport');
}

/** The engine's last gesture event (`snapshot('gesture').last`, J8). */
async function lastGesture(page: Page): Promise<GestureEventView | null> {
  return page.evaluate(
    () =>
      (
        (globalThis as unknown as { __nen: NenHooks }).__nen.editor.snapshot('gesture') as {
          readonly last: GestureEventView | null;
        }
      ).last,
  );
}

/** Two animation frames and a short pause: long enough for a wrongly placed box to have moved on screen. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as { requestAnimationFrame: (cb: () => void) => number };
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
  await page.waitForTimeout(150);
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function boxOf(target: Locator): Promise<Box> {
  const box = await target.boundingBox();
  if (!box) throw new Error('no box');
  return box;
}

/** A text box being edited, with the handle named `handleName` armed from the keyboard (focus, Enter). */
async function armedBox(
  page: Page,
  handleName: string,
): Promise<{ host: Locator; handle: Locator; before: Box }> {
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 160, 200);
  await page.keyboard.type('Move me');
  const hosts = page.locator('.text-layer [data-item-id]');
  await expect(hosts).toHaveCount(1);
  const host = hosts.first();
  const before = await boxOf(host);
  const handle = page.getByRole('button', { name: handleName });
  await handle.focus();
  await page.keyboard.press('Enter');
  await expect(handle).toHaveAttribute('aria-pressed', 'true');
  return { host, handle, before };
}

/** A resting palm (115 × 125, past the 112 pt relaxed cap) taps `at`; the shield reports it as a size palm. */
async function palmTap(page: Page, at: TouchPoint): Promise<void> {
  await palmContact(canvas(page), at);
  await expect.poll(async () => (await lastGesture(page))?.kind).toBe('palm');
  expect((await lastGesture(page))?.detail).toMatchObject({ reason: 'size', pointerId: 301 });
}

/** A one-touch tap held 90 ms, `size` pt wide: a fingertip, or a flat finger the shield lets through relaxed. */
async function touchTap(
  page: Page,
  at: TouchPoint,
  size: number,
  pointerId: number,
): Promise<void> {
  await fingerSequence(
    canvas(page),
    [
      { type: 'down', finger: 0, x: at.x, y: at.y, t: 0 },
      { type: 'up', finger: 0, x: at.x, y: at.y, t: 90 },
    ],
    { basePointerId: pointerId, width: size, height: size },
  );
}

/** The box has not moved or changed size, its edit is still live and `handle` is still armed. */
async function expectUnplaced(
  page: Page,
  host: Locator,
  handle: Locator,
  before: Box,
): Promise<void> {
  await settle(page);
  const now = await boxOf(host);
  expect(now.x).toBeCloseTo(before.x, 0);
  expect(now.y).toBeCloseTo(before.y, 0);
  expect(now.width).toBeCloseTo(before.width, 0);
  await expect(handle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.text-layer [contenteditable="true"]')).toBeVisible();
}

test('[TXT-1][GEST-1][HIST-1] T14h: a palm or a relaxed touch never moves an armed text box; a finger tap does, in one Undo step', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  const { host, handle, before } = await armedBox(page, 'Move text box');
  const target = { x: 520, y: 460 };

  // The side of the hand brushes the page: the shield rejects it as a palm, and the box stays with its grip armed.
  await palmTap(page, target);
  await expectUnplaced(page, host, handle, before);

  // A flat finger (93.8 pt) outside the pen window survives only as a relaxed touch: it may scroll, never place.
  await touchTap(page, target, 93.8, 320);
  await expectUnplaced(page, host, handle, before);

  // A fingertip tap places the box there and disarms the grip.
  await touchTap(page, target, IPAD_FINGERTIP_PT, 101);
  await expect.poll(async () => (await boxOf(host)).y).toBeGreaterThan(before.y + 100);
  expect((await boxOf(host)).x).toBeGreaterThan(before.x + 100);
  await expect(handle).toHaveAttribute('aria-pressed', 'false');

  // One Undo puts it back.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await boxOf(host)).y).toBeCloseTo(before.y, 0);
  expect((await boxOf(host)).x).toBeCloseTo(before.x, 0);
});

test('[TXT-1][GEST-1][HIST-1] T14h: a palm or a relaxed touch never sets the width of a text box with its resize pill armed; a finger tap does, in one Undo step', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  const { host, handle, before } = await armedBox(page, 'Resize text box from the right');
  const view = await boxOf(canvas(page));
  // 150 px right of the box's right edge, level with its middle: on the same page.
  const target = {
    x: before.x + before.width + 150 - view.x,
    y: before.y + before.height / 2 - view.y,
  };

  await palmTap(page, target);
  await expectUnplaced(page, host, handle, before);

  // A flat finger (93.8 pt) is only a relaxed touch: it never sets the width either.
  await touchTap(page, target, 93.8, 320);
  await expectUnplaced(page, host, handle, before);

  await touchTap(page, target, IPAD_FINGERTIP_PT, 101);
  await expect.poll(async () => (await boxOf(host)).width).toBeGreaterThan(before.width + 100);
  await expect(handle).toHaveAttribute('aria-pressed', 'false');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await boxOf(host)).width).toBeCloseTo(before.width, 0);
  const back = await boxOf(host);
  expect(back.x).toBeCloseTo(before.x, 0);
  expect(back.y).toBeCloseTo(before.y, 0);
});
