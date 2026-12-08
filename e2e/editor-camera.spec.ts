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

interface ZoomInputCounts {
  readonly seen: number;
  readonly cancelled: number;
}

/**
 * Counts, per event type, the zoom input that bubbles up to the window and how much of it arrived cancelled (a
 * cancelled touch move, `gesturechange` or ctrl-wheel is one the browser does not zoom the page on).
 */
async function watchZoomInput(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      addEventListener(
        type: string,
        listener: (e: { readonly type: string; readonly defaultPrevented: boolean }) => void,
        options: { readonly passive: boolean },
      ): void;
      __zoomInput?: Record<string, { seen: number; cancelled: number }>;
    };
    g.__zoomInput = {};
    for (const type of ['touchmove', 'gesturechange', 'wheel']) {
      g.addEventListener(
        type,
        (e) => {
          const counts = (g.__zoomInput ??= {});
          const entry = (counts[e.type] ??= { seen: 0, cancelled: 0 });
          entry.seen += 1;
          if (e.defaultPrevented) entry.cancelled += 1;
        },
        { passive: true },
      );
    }
  });
}

/** Reads and resets the counts of `watchZoomInput`. */
async function takeZoomInput(page: Page): Promise<Record<string, ZoomInputCounts>> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      __zoomInput?: Record<string, { seen: number; cancelled: number }>;
    };
    const out = g.__zoomInput ?? {};
    g.__zoomInput = {};
    return out;
  });
}

/**
 * Sends, at the centre of the first `selector` match, the input browsers zoom a page on: a two-finger touch move,
 * a WebKit `gesturechange` (scale 2) and a ctrl-wheel.
 */
async function sendZoomInput(page: Page, selector: string): Promise<void> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`Missing ${selector}`);
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.evaluate(({ x, y }) => {
    interface Target {
      dispatchEvent(ev: unknown): boolean;
    }
    const g = globalThis as unknown as {
      document: { body: Target; elementFromPoint(x: number, y: number): Target | null };
      Event: new (type: string, init?: Record<string, unknown>) => object;
      TouchEvent?: new (type: string, init?: Record<string, unknown>) => { touches?: unknown };
      Touch?: new (init: Record<string, unknown>) => object;
    };
    const target = g.document.elementFromPoint(x, y) ?? g.document.body;
    const init = { bubbles: true, cancelable: true, composed: true };
    const touchEvent = (type: string): object => {
      try {
        if (!g.TouchEvent || !g.Touch) throw new Error('No touch constructors');
        const Touch = g.Touch;
        const touches = [-40, 40].map(
          (dx, i) => new Touch({ identifier: i + 1, target, clientX: x + dx, clientY: y }),
        );
        return new g.TouchEvent(type, {
          ...init,
          touches,
          targetTouches: touches,
          changedTouches: touches,
        });
      } catch {
        // A browser without touch constructors still delivers the type to the page's listeners.
        const ev = new g.Event(type, init);
        Object.defineProperty(ev, 'touches', { value: { length: 2 } });
        return ev;
      }
    };
    const gestureEvent = (type: string, scale: number): object => {
      const ev = new g.Event(type, init);
      Object.defineProperties(ev, {
        scale: { value: scale },
        clientX: { value: x },
        clientY: { value: y },
      });
      return ev;
    };
    target.dispatchEvent(touchEvent('touchstart'));
    target.dispatchEvent(touchEvent('touchmove'));
    target.dispatchEvent(touchEvent('touchend'));
    target.dispatchEvent(gestureEvent('gesturestart', 1));
    target.dispatchEvent(gestureEvent('gesturechange', 2));
    target.dispatchEvent(gestureEvent('gestureend', 2));
  }, centre);
  await page.mouse.move(centre.x, centre.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
}

/** The computed `touch-action` of the element at the centre of `selector` and of each of its ancestors. */
async function touchActions(page: Page, selector: string): Promise<string[]> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`Missing ${selector}`);
  return page.evaluate(
    ({ x, y }) => {
      interface El {
        readonly parentElement: El | null;
      }
      const g = globalThis as unknown as {
        document: { elementFromPoint(x: number, y: number): El | null };
        getComputedStyle(el: El): { touchAction: string };
      };
      const out: string[] = [];
      for (let el = g.document.elementFromPoint(x, y); el; el = el.parentElement) {
        out.push(g.getComputedStyle(el).touchAction);
      }
      return out;
    },
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
}

test('[GEST-1] cancels browser zoom input on the canvas and leaves it alone in the library', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  // The page never turns off pinch-zoom for the whole app (ADR-0006 §7): the library keeps it.
  const meta = await page.locator('meta[name="viewport"]').getAttribute('content');
  expect(meta).not.toMatch(/user-scalable\s*=\s*(no|0)|maximum-scale/i);
  await watchZoomInput(page);
  const before = await viewport(page);
  expect(await touchActions(page, '.viewport')).toContain('none');
  await sendZoomInput(page, '.viewport');
  const editor = await takeZoomInput(page);
  for (const type of ['touchmove', 'gesturechange', 'wheel']) {
    expect(editor[type]?.seen ?? 0, type).toBeGreaterThan(0);
    expect(editor[type]?.cancelled, type).toBe(editor[type]?.seen);
  }
  // The canvas zooms itself instead.
  await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(before.zoom);

  await page.getByRole('button', { name: 'Back to Library', exact: true }).first().click();
  await expect(page.locator('.viewport')).toHaveCount(0);
  await expect(page.getByRole('main').first()).toBeVisible();
  for (const action of await touchActions(page, 'main')) {
    expect(['auto', 'manipulation']).toContain(action);
  }
  await sendZoomInput(page, 'main');
  const library = await takeZoomInput(page);
  for (const type of ['touchmove', 'gesturechange', 'wheel']) {
    expect(library[type]?.seen ?? 0, type).toBeGreaterThan(0);
    expect(library[type]?.cancelled, type).toBe(0);
  }
});

test('[GEST-1] a trusted two-finger pinch zooms the canvas, never the browser page', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'chromium-landscape',
    'Trusted touch input needs the Chromium DevTools protocol (B1b-fix ruling 11)',
  );
  await openEditor(page);
  await watchZoomInput(page);
  const before = await viewport(page);
  const box = await page.locator('.viewport').boundingBox();
  if (!box) throw new Error('Canvas is hidden');
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.synthesizePinchGesture', {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      scaleFactor: 2,
      relativeSpeed: 400,
      gestureSourceType: 'touch',
    });
  } finally {
    await cdp.detach();
  }
  await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(before.zoom * 1.5);
  const moves = (await takeZoomInput(page)).touchmove;
  expect(moves?.seen ?? 0).toBeGreaterThan(0);
  expect(moves?.cancelled).toBe(moves?.seen);
  expect(
    await page.evaluate(
      () => (globalThis as unknown as { visualViewport: { scale: number } }).visualViewport.scale,
    ),
  ).toBe(1);
});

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
