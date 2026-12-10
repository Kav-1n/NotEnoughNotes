import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { fingerDrag } from './support/fingers.ts';
import { setColorScheme } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { expect, type Locator, type Page, test, waitForAppReady } from './support/test.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(ROOT_DIR, '.shots', 'C4');
const SHEET_DIR = path.join(SHOTS_DIR, 'sheet');

interface EvalWindow {
  readonly __nen: {
    readonly services: {
      readonly services: {
        readonly device: {
          get(key: string): unknown;
          set(key: string, value: unknown): Promise<void>;
        };
      };
    };
  };
  readonly document: {
    readonly documentElement: {
      style: { fontSize: string };
      setAttribute(name: string, value: string): void;
      removeAttribute(name: string): void;
    };
    querySelector(sel: string): {
      scrollIntoView(opts?: { block?: 'start' | 'center' | 'end' | 'nearest' }): void;
    } | null;
  };
  readonly PointerEvent: new (type: string, init?: Record<string, unknown>) => Event;
}

async function setDevice(page: Page, key: string, value: unknown): Promise<void> {
  await page.evaluate(
    async ([k, v]) => {
      await (globalThis as unknown as EvalWindow).__nen.services.services.device.set(k, v);
    },
    [key, value] as const,
  );
}

async function setRootTextSize(page: Page, fontSize: '' | '200%'): Promise<void> {
  await page.evaluate((size) => {
    (globalThis as unknown as EvalWindow).document.documentElement.style.fontSize = size;
  }, fontSize);
}

async function dispatchPenEvent(
  target: Locator,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  pt: { readonly x: number; readonly y: number },
  opts: {
    readonly pointerId?: number;
    readonly shiftKey?: boolean;
    readonly altKey?: boolean;
  } = {},
): Promise<void> {
  const box = await target.boundingBox();
  if (!box) throw new Error('Target viewport is not visible');
  const clientX = box.x + pt.x;
  const clientY = box.y + pt.y;
  const pointerId = opts.pointerId ?? 71;
  await target.evaluate(
    (el, payload) => {
      const Ctor = (globalThis as unknown as EvalWindow).PointerEvent;
      (el as unknown as { dispatchEvent(ev: unknown): boolean }).dispatchEvent(
        new Ctor(payload.type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: payload.pointerId,
          pointerType: 'pen',
          isPrimary: true,
          button: 0,
          buttons: payload.type === 'pointerup' || payload.type === 'pointercancel' ? 0 : 1,
          clientX: payload.clientX,
          clientY: payload.clientY,
          pressure: payload.type === 'pointerup' ? 0 : 0.5,
          width: 0.5,
          height: 0.5,
          shiftKey: payload.shiftKey,
          altKey: payload.altKey,
        }),
      );
    },
    {
      type,
      pointerId,
      clientX,
      clientY,
      shiftKey: opts.shiftKey ?? false,
      altKey: opts.altKey ?? false,
    },
  );
}

// Three well-spaced strokes so dragging stroke B near (232, 418) aligns vertically with A (x=230)
// and horizontally with C (y=420) without overlapping either.
const STROKE_A = [
  { x: 180, y: 200, pressure: 0.5 },
  { x: 280, y: 200, pressure: 0.5 },
];
const STROKE_C = [
  { x: 140, y: 380, pressure: 0.5 },
  { x: 140, y: 460, pressure: 0.5 },
];
const STROKE_B = [
  { x: 370, y: 310, pressure: 0.5 },
  { x: 450, y: 310, pressure: 0.5 },
  { x: 450, y: 370, pressure: 0.5 },
  { x: 370, y: 370, pressure: 0.5 },
];
const LOOP_B = [
  { x: 340, y: 280 },
  { x: 480, y: 280 },
  { x: 480, y: 400 },
  { x: 340, y: 400 },
  { x: 340, y: 282 },
];

async function setupThreeStrokesAndSelectB(page: Page): Promise<Locator> {
  await openEditor(page);
  const viewport = page.locator('.viewport');
  await drawPenStroke(page, viewport, STROKE_A, { mode: 'synthetic' });
  await expect.poll(() => strokeCount(page)).toBe(1);
  await drawPenStroke(page, viewport, STROKE_C, { mode: 'synthetic' });
  await expect.poll(() => strokeCount(page)).toBe(2);
  await drawPenStroke(page, viewport, STROKE_B, { mode: 'synthetic' });
  await expect.poll(() => strokeCount(page)).toBe(3);

  expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
  await drawPenStroke(page, viewport, LOOP_B, { mode: 'synthetic' });
  await expect.poll(async () => (await selectionSnapshot(page)).strokeIds.length).toBe(1);
  return viewport;
}

test('[SEL-2][SET-1] alignment guides appear mid-drag, snap on lift, suspend with Shift, work with touch, and follow Settings toggle', async ({
  page,
}, testInfo) => {
  const captureShots = process.env.C4_SHOTS === '1' && testInfo.project.name === 'webkit-landscape';
  await setColorScheme(page, 'light');
  const viewport = await setupThreeStrokesAndSelectB(page);

  const guidesX = page.locator('line[data-guide-axis="x"]');
  const guidesY = page.locator('line[data-guide-axis="y"]');

  // 1. Mid-drag with pointer held down: move B from (410, 340) to (232, 418) -> snaps to A (x=230) and C (y=420)
  await dispatchPenEvent(viewport, 'pointerdown', { x: 410, y: 340 });
  await dispatchPenEvent(viewport, 'pointermove', { x: 232, y: 418 });

  await expect(guidesX).toHaveCount(1);
  await expect(guidesY).toHaveCount(1);
  const guideXClient = Number(await guidesX.first().getAttribute('x1'));
  const guideYClient = Number(await guidesY.first().getAttribute('y1'));
  await expectNoAxeViolations(page);

  if (captureShots) {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    fs.mkdirSync(SHEET_DIR, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS_DIR, 'guides-light-landscape.png') });
    await page.screenshot({ path: path.join(SHEET_DIR, 'after-01.png') });

    await setColorScheme(page, 'dark');
    await page.waitForTimeout(100);
    await expectNoAxeViolations(page);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'guides-dark-landscape.png') });

    await setColorScheme(page, 'light');
    await page.evaluate(() => {
      (globalThis as unknown as EvalWindow).document.documentElement.setAttribute(
        'data-contrast',
        'more',
      );
    });
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'guides-high-contrast-landscape.png') });
    await page.evaluate(() => {
      (globalThis as unknown as EvalWindow).document.documentElement.removeAttribute(
        'data-contrast',
      );
    });
  }

  // Lift -> guides clear and lifted selection lands on the exact vertical & horizontal guides (finding 8)
  await dispatchPenEvent(viewport, 'pointerup', { x: 232, y: 418 });
  await expect(guidesX).toHaveCount(0);
  await expect(guidesY).toHaveCount(0);
  const snappedBounds = (await selectionSnapshot(page)).bounds;
  if (snappedBounds === null) throw new Error('expected snapped bounds');
  const polyBox = await page.locator('svg polygon').first().boundingBox();
  if (polyBox === null) throw new Error('expected selection polygon box');
  expect(Math.abs(polyBox.x + polyBox.width / 2 - guideXClient)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(polyBox.y + polyBox.height / 2 - guideYClient)).toBeLessThanOrEqual(1.5);

  // 2. Shift suspends snapping during drag (move +3 px shy of snap, then +30 px right for the touch drag)
  await dispatchPenEvent(viewport, 'pointerdown', { x: 230, y: 420 }, { pointerId: 72 });
  await dispatchPenEvent(
    viewport,
    'pointermove',
    { x: 233, y: 423 },
    { pointerId: 72, shiftKey: true },
  );
  await expect(guidesX).toHaveCount(0);
  await expect(guidesY).toHaveCount(0);
  await dispatchPenEvent(
    viewport,
    'pointerup',
    { x: 233, y: 423 },
    { pointerId: 72, shiftKey: true },
  );
  const shiftedBounds = (await selectionSnapshot(page)).bounds;
  if (shiftedBounds === null) throw new Error('expected shifted bounds');
  expect(Math.abs(shiftedBounds.x - snappedBounds.x)).toBeGreaterThan(1);

  // Move +30 px right, wait past penLockoutMs (300 ms) and disable grazingMs for synchronous fingerDrag
  await dispatchPenEvent(viewport, 'pointerdown', { x: 233, y: 423 }, { pointerId: 74 });
  await dispatchPenEvent(
    viewport,
    'pointermove',
    { x: 263, y: 423 },
    { pointerId: 74, shiftKey: true },
  );
  await dispatchPenEvent(
    viewport,
    'pointerup',
    { x: 263, y: 423 },
    { pointerId: 74, shiftKey: true },
  );
  await setDevice(page, 'palm.grazingMs', 0);
  await page.waitForTimeout(350);

  // 3. Touch drag (fingerDrag) snaps cleanly onto A's x
  await fingerDrag(viewport, [{ x: 263, y: 423 }], { x: -31, y: -1 }, { steps: 6 });
  const touchBounds = (await selectionSnapshot(page)).bounds;
  if (touchBounds === null) throw new Error('expected touch bounds');
  expect(Math.abs(touchBounds.x - snappedBounds.x)).toBeLessThan(0.5);

  // 4. Settings -> Gestures toggle disables guides; Reset re-enables them
  await page.goto('./#/settings/gestures');
  await waitForAppReady(page);
  await expect(page.getByRole('heading', { name: 'Gestures', exact: true })).toBeVisible();
  const row = page.getByTestId('c4-row-smart-guides');
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeVisible();
  await expect(row).toContainText('Alignment guides');
  await expect(row).toContainText(
    "Snap selections to nearby content and the page's margins and center while dragging",
  );
  await expectNoAxeViolations(page);

  if (captureShots) {
    await page.screenshot({ path: path.join(SHEET_DIR, 'after-02.png') });
  }

  const toggle = row.getByRole('switch');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');

  // Verify dark mode axe on Settings -> Gestures
  await setColorScheme(page, 'dark');
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'light');

  if (captureShots) {
    await page.setViewportSize({ width: 320, height: 820 });
    await setRootTextSize(page, '200%');
    await page.evaluate(() => {
      (globalThis as unknown as EvalWindow).document
        .querySelector('[data-testid="c4-row-smart-guides"]')
        ?.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'settings-row-320-200pct-light.png') });

    await setColorScheme(page, 'dark');
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'settings-row-320-200pct-dark.png') });

    await setRootTextSize(page, '');
    await setColorScheme(page, 'light');
    await page.setViewportSize({ width: 1180, height: 820 });
  }

  // With smartGuides off, dragging in the editor emits no guides
  const viewport2 = await setupThreeStrokesAndSelectB(page);
  await setDevice(page, 'selection.smartGuides', false);
  await dispatchPenEvent(viewport2, 'pointerdown', { x: 410, y: 340 }, { pointerId: 73 });
  await dispatchPenEvent(viewport2, 'pointermove', { x: 232, y: 418 }, { pointerId: 73 });
  await expect(page.locator('line[data-guide-axis]')).toHaveCount(0);
  await dispatchPenEvent(viewport2, 'pointerup', { x: 232, y: 418 }, { pointerId: 73 });

  // Reset gestures to defaults re-enables Alignment guides
  await page.goto('./#/settings/gestures');
  await waitForAppReady(page);
  await page.getByTestId('b12-gestures-reset').click();
  await expect(page.getByTestId('c4-row-smart-guides').getByRole('switch')).toHaveAttribute(
    'aria-checked',
    'true',
  );
});
