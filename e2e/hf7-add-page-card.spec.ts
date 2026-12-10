import { openNotebook, strokeCount } from './support/editor.ts';
import {
  IPAD_FINGERTIP_PT,
  fingerPinchTimed,
  fingerSequence,
  fingerTap,
  palmContact,
  pointerSequence,
  type TimedTouchStep,
  type TouchPoint,
} from './support/fingers.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';

// HF7: the "Add new page" end card sits inside the canvas viewport, where the input router prevents every touchstart
// (so iPadOS sends no click after a finger tap) and captures the pen. The engine now presses canvas controls itself
// from a finger tap (any one-finger mode) or a Pencil tap, and drops the platform click that may follow.

interface NenHooks {
  readonly services: {
    readonly services: { readonly device: { set(key: string, value: unknown): Promise<void> } };
  };
  readonly editor: {
    snapshot(topic: 'page'): { readonly total: number };
    snapshot(topic: 'viewport'): { readonly zoom: number; readonly topPt: number };
    contactCount(): number;
  };
}

type OneFingerMode = 'scroll' | 'draw' | 'nothing';

/** Long enough for a pending engine tap (75 ms), the page insert and the 700 ms click window to have run. */
const SETTLE_MS = 900;

function card(page: Page): Locator {
  return page.getByTestId('add-page-end-card');
}

function addButton(page: Page): Locator {
  return card(page).getByRole('button', { name: 'Add new page', exact: true });
}

function templateButton(page: Page): Locator {
  return card(page).getByRole('button', { name: 'Choose template…', exact: true });
}

function totalPages(page: Page): Promise<number> {
  return page.evaluate(
    () => (globalThis as unknown as { __nen: NenHooks }).__nen.editor.snapshot('page').total,
  );
}

function viewport(page: Page): Promise<{ readonly zoom: number; readonly topPt: number }> {
  return page.evaluate(() =>
    (globalThis as unknown as { __nen: NenHooks }).__nen.editor.snapshot('viewport'),
  );
}

function liveContacts(page: Page): Promise<number> {
  return page.evaluate(() =>
    (globalThis as unknown as { __nen: NenHooks }).__nen.editor.contactCount(),
  );
}

async function setOneFingerMode(page: Page, mode: OneFingerMode): Promise<void> {
  await page.evaluate(async (value) => {
    await (globalThis as unknown as { __nen: NenHooks }).__nen.services.services.device.set(
      'oneFingerMode',
      value,
    );
  }, mode);
}

/** Wheels the camera to the end of the note, where the card shows, and waits for the camera to settle. */
async function scrollToCard(page: Page): Promise<void> {
  await page.locator('.viewport').evaluate((raw) => {
    const g = globalThis as unknown as {
      WheelEvent: new (type: string, init: Record<string, unknown>) => unknown;
    };
    const el = raw as unknown as {
      getBoundingClientRect(): { left: number; top: number; width: number; height: number };
      dispatchEvent(ev: unknown): boolean;
    };
    const rect = el.getBoundingClientRect();
    for (let i = 0; i < 8; i++) {
      el.dispatchEvent(
        new g.WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaY: 1200,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
        }),
      );
    }
  });
  await expect(addButton(page)).toBeInViewport({ ratio: 1 });
  let last = Number.NaN;
  await expect
    .poll(async () => {
      const top = (await viewport(page)).topPt;
      const still = top === last;
      last = top;
      return still;
    })
    .toBe(true);
}

/** The centre of `target`, relative to its box (the helpers dispatch on the target itself). */
async function centreOf(target: Locator): Promise<TouchPoint> {
  const box = await target.boundingBox();
  if (!box) throw new Error('control not visible');
  return { x: box.width / 2, y: box.height / 2 };
}

/** The page total reaches `expected` and stays there once every pending tap, insert and click window has run. */
async function expectPages(page: Page, expected: number): Promise<void> {
  await expect.poll(() => totalPages(page)).toBe(expected);
  await page.waitForTimeout(SETTLE_MS);
  expect(await totalPages(page)).toBe(expected);
}

async function open(page: Page): Promise<void> {
  await openNotebook(page, 1);
  await scrollToCard(page);
  expect(await totalPages(page)).toBe(1);
}

test.describe('[PAGE-1][GEST-1] HF7: the add-page end card inside the canvas', () => {
  test('a finger tap presses "Add new page" exactly once in Scroll, Draw and Nothing modes and draws nothing', async ({
    page,
  }) => {
    await open(page);
    let expected = 1;
    const modes: readonly OneFingerMode[] = ['scroll', 'draw', 'nothing'];
    for (const [i, mode] of modes.entries()) {
      await setOneFingerMode(page, mode);
      await scrollToCard(page);
      const add = addButton(page);
      await fingerTap(add, [await centreOf(add)], {
        basePointerId: 110 + i,
        width: IPAD_FINGERTIP_PT,
        height: IPAD_FINGERTIP_PT,
      });
      expected += 1;
      await expectPages(page, expected);
      expect(await strokeCount(page)).toBe(0);
    }
    await expect.poll(() => liveContacts(page)).toBe(0);
    await expect(addButton(page)).toHaveAttribute('data-nen-canvas-control', '');
    await expect(templateButton(page)).toHaveAttribute('data-nen-canvas-control', '');
  });

  test('a real touchscreen tap presses "Add new page" once and opens "Choose template…"', async ({
    page,
  }) => {
    await open(page);
    const add = await addButton(page).boundingBox();
    if (!add) throw new Error('no add button');
    await page.touchscreen.tap(add.x + add.width / 2, add.y + add.height / 2);
    await expectPages(page, 2);

    await scrollToCard(page);
    const tpl = await templateButton(page).boundingBox();
    if (!tpl) throw new Error('no template button');
    await page.touchscreen.tap(tpl.x + tpl.width / 2, tpl.y + tpl.height / 2);
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await totalPages(page)).toBe(2);
  });

  test('in the Home Screen app (navigator.standalone) a finger tap and a Pencil tap each add one page', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const g = globalThis as unknown as { Navigator: { prototype: object } };
      Object.defineProperty(g.Navigator.prototype, 'standalone', {
        configurable: true,
        get: () => true,
      });
    });
    await open(page);
    const add = addButton(page);
    await fingerTap(add, [await centreOf(add)], {
      basePointerId: 130,
      width: IPAD_FINGERTIP_PT,
      height: IPAD_FINGERTIP_PT,
    });
    await expectPages(page, 2);

    await scrollToCard(page);
    const c = await centreOf(add);
    await pointerSequence(add, [
      { type: 'down', pointerType: 'pen', pointerId: 131, x: c.x, y: c.y, t: 0 },
      { type: 'up', pointerType: 'pen', pointerId: 131, x: c.x + 1, y: c.y, t: 70 },
    ]);
    await expectPages(page, 3);
    expect(await strokeCount(page)).toBe(0);
  });

  test('a slower deliberate finger tap (300 ms) still presses once; a hold to the long-press time does not', async ({
    page,
  }) => {
    await open(page);
    const add = addButton(page);
    const c = await centreOf(add);
    const tap = (holdMs: number): TimedTouchStep[] => [
      { type: 'down', finger: 0, x: c.x, y: c.y, t: 0 },
      { type: 'up', finger: 0, x: c.x + 2, y: c.y, t: holdMs },
    ];
    await fingerSequence(add, tap(300), { basePointerId: 140 });
    await expectPages(page, 2);

    await scrollToCard(page);
    await fingerSequence(add, tap(460), { basePointerId: 141 });
    await expectPages(page, 2);
  });

  test('a Pencil tap presses once and draws nothing; a Pencil drag or a Draw-mode finger drag from the card presses nothing and draws nothing', async ({
    page,
  }) => {
    await open(page);
    const add = addButton(page);
    const c = await centreOf(add);
    await pointerSequence(add, [
      { type: 'down', pointerType: 'pen', pointerId: 150, x: c.x, y: c.y, t: 0 },
      { type: 'up', pointerType: 'pen', pointerId: 150, x: c.x, y: c.y + 1, t: 80 },
    ]);
    await expectPages(page, 2);
    expect(await strokeCount(page)).toBe(0);

    // A drag that leaves the card upwards over the last page: no press and no stroke.
    await scrollToCard(page);
    const d = await centreOf(add);
    const drag = [
      { type: 'down' as const, x: d.x, y: d.y, t: 0 },
      { type: 'move' as const, x: d.x + 10, y: d.y - 40, t: 16 },
      { type: 'move' as const, x: d.x + 20, y: d.y - 100, t: 32 },
      { type: 'move' as const, x: d.x + 30, y: d.y - 160, t: 48 },
      { type: 'up' as const, x: d.x + 30, y: d.y - 160, t: 64 },
    ];
    await pointerSequence(
      add,
      drag.map((s) => ({ ...s, pointerType: 'pen' as const, pointerId: 151 })),
    );
    await expectPages(page, 2);
    expect(await strokeCount(page)).toBe(0);
    await expect.poll(() => liveContacts(page)).toBe(0);

    // One finger = Draw: the same drag with a fingertip presses nothing and draws nothing either.
    await setOneFingerMode(page, 'draw');
    await scrollToCard(page);
    const f = await centreOf(add);
    await fingerSequence(
      add,
      drag.map((s) => ({ ...s, x: f.x + (s.x - d.x), y: f.y + (s.y - d.y), finger: 0 })),
      { basePointerId: 152, width: IPAD_FINGERTIP_PT, height: IPAD_FINGERTIP_PT },
    );
    await expectPages(page, 2);
    expect(await strokeCount(page)).toBe(0);
    await expect.poll(() => liveContacts(page)).toBe(0);
  });

  test('a resting palm, a relaxed flat finger and a touch in the pen lockout press nothing', async ({
    page,
  }) => {
    await open(page);
    const add = addButton(page);
    const c = await centreOf(add);

    await palmContact(add, c, { pointerId: 160 });
    await expectPages(page, 1);

    // HF4d relaxed touch: a flat finger (104.2 pt) with no pen seen, outside the pen window, may scroll but never taps.
    await fingerTap(add, [c], { basePointerId: 161, width: 104.2, height: 104.2 });
    await expectPages(page, 1);

    // A Pencil drag on the card (no press), then a finger tap 60 ms after the pen lifts: inside the 300 ms lockout.
    await pointerSequence(add, [
      { type: 'down', pointerType: 'pen', pointerId: 162, x: c.x, y: c.y, t: 0 },
      { type: 'move', pointerType: 'pen', pointerId: 162, x: c.x + 40, y: c.y, t: 20 },
      { type: 'up', pointerType: 'pen', pointerId: 162, x: c.x + 40, y: c.y, t: 40 },
      { type: 'down', pointerType: 'touch', pointerId: 163, x: c.x, y: c.y, t: 100 },
      { type: 'up', pointerType: 'touch', pointerId: 163, x: c.x, y: c.y, t: 160 },
    ]);
    await expectPages(page, 1);
    expect(await strokeCount(page)).toBe(0);

    // Control: past the lockout, the same fingertip tap presses.
    await fingerTap(add, [c], {
      basePointerId: 164,
      width: IPAD_FINGERTIP_PT,
      height: IPAD_FINGERTIP_PT,
    });
    await expectPages(page, 2);
    await expect.poll(() => liveContacts(page)).toBe(0);
  });

  test('a one-finger scroll and a pinch that start on the card still move the camera and add no page', async ({
    page,
  }) => {
    await open(page);
    const add = addButton(page);
    const c = await centreOf(add);

    const before = await viewport(page);
    const scroll: TimedTouchStep[] = [{ type: 'down', finger: 0, x: c.x, y: c.y, t: 0 }];
    for (let i = 1; i <= 8; i++) {
      scroll.push({ type: 'move', finger: 0, x: c.x, y: c.y + i * 25, t: i * 16 });
    }
    scroll.push({ type: 'up', finger: 0, x: c.x, y: c.y + 200, t: 8 * 16 + 120 });
    await fingerSequence(add, scroll, { basePointerId: 170 });
    await expect.poll(async () => (await viewport(page)).topPt).toBeLessThan(before.topPt - 40);
    await expectPages(page, 1);

    await scrollToCard(page);
    const zoomBefore = (await viewport(page)).zoom;
    const p = await centreOf(add);
    await fingerPinchTimed(add, {
      center: p,
      startDistance: 60,
      endDistance: 180,
      steps: 4,
      stepMs: 18,
      restMs: 120,
      basePointerId: 180,
    });
    await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(zoomBefore * 1.15);
    await expectPages(page, 1);
    expect(await strokeCount(page)).toBe(0);
    await expect.poll(() => liveContacts(page)).toBe(0);
  });

  test('a mouse click, Enter, Space and element.click() each add exactly one page', async ({
    page,
  }) => {
    await open(page);
    await addButton(page).click();
    await expectPages(page, 2);

    await scrollToCard(page);
    await addButton(page).focus();
    await page.keyboard.press('Enter');
    await expectPages(page, 3);

    await scrollToCard(page);
    await addButton(page).focus();
    await page.keyboard.press('Space');
    await expectPages(page, 4);

    // A click with no contact before it (what VoiceOver activation sends).
    await scrollToCard(page);
    await addButton(page).evaluate((el) => {
      (el as unknown as { click(): void }).click();
    });
    await expectPages(page, 5);
  });

  test('a platform click right after the engine press is dropped', async ({ page }) => {
    await open(page);
    const add = addButton(page);
    await add.evaluate((raw) => {
      const w = globalThis as unknown as {
        MouseEvent: new (
          type: string,
          init: Record<string, unknown>,
        ) => { readonly defaultPrevented: boolean };
        __hf7: { reached: number; prevented: boolean | null };
      };
      const el = raw as unknown as {
        addEventListener(type: string, listener: () => void): void;
        dispatchEvent(ev: unknown): boolean;
      };
      w.__hf7 = { reached: 0, prevented: null };
      el.addEventListener('click', () => {
        w.__hf7.reached += 1;
        if (w.__hf7.reached !== 1) return;
        // What iPadOS may send after the touch: a platform click on the same control, just after the press.
        setTimeout(() => {
          const late = new w.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
          el.dispatchEvent(late);
          w.__hf7.prevented = late.defaultPrevented;
        }, 0);
      });
    });
    await fingerTap(add, [await centreOf(add)], {
      basePointerId: 190,
      width: IPAD_FINGERTIP_PT,
      height: IPAD_FINGERTIP_PT,
    });
    await expectPages(page, 2);
    const seen = await page.evaluate(
      () =>
        (globalThis as unknown as { __hf7: { reached: number; prevented: boolean | null } }).__hf7,
    );
    expect(seen).toEqual({ reached: 1, prevented: true });
  });
});
