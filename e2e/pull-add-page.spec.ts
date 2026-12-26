import { openNotebook, strokeCount } from './support/editor.ts';
import {
  fingerPinchTimed,
  fingerSequence,
  pointerSequence,
  type TimedTouchStep,
  type TouchPoint,
} from './support/fingers.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { shot } from './support/shot.ts';
import { selectTextTool } from './support/text.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';

// NEN-PULL-ADD: at the end of the last page a finger pull that rests past the distance and lifts adds a page; a swipe,
// a glide, a short, sideways or withdrawn pull, the Pencil, a palm, a pinch, a cancel, a text box being edited and
// presentation mode never do.

interface NenHooks {
  readonly services: {
    readonly services: { readonly device: { set(key: string, value: unknown): Promise<void> } };
  };
  readonly editor: {
    snapshot(topic: 'page'): { readonly total: number; readonly index: number };
    snapshot(topic: 'viewport'): { readonly topPt: number };
  };
}

/** Long enough for the insert, its smooth scroll and any late tap or glide to have run. */
const SETTLE_MS = 900;

const canvas = (page: Page): Locator => page.locator('.viewport');
const card = (page: Page): Locator => page.getByTestId('add-page-end-card');
const sign = (page: Page): Locator => page.getByTestId('pull-add-sign');

function pages(page: Page): Promise<{ readonly total: number; readonly index: number }> {
  return page.evaluate(() =>
    (globalThis as unknown as { __nen: NenHooks }).__nen.editor.snapshot('page'),
  );
}

async function topPt(page: Page): Promise<number> {
  return page.evaluate(
    () => (globalThis as unknown as { __nen: NenHooks }).__nen.editor.snapshot('viewport').topPt,
  );
}

async function cameraStill(page: Page): Promise<void> {
  let last = Number.NaN;
  await expect
    .poll(async () => {
      const top = await topPt(page);
      const still = top === last;
      last = top;
      return still;
    })
    .toBe(true);
}

/** Wheels to where normal scrolling stops (the wheel never pulls). */
async function scrollToEnd(page: Page): Promise<void> {
  await canvas(page).evaluate((raw) => {
    const g = globalThis as unknown as {
      WheelEvent: new (type: string, init: Record<string, unknown>) => object;
    };
    const el = raw as unknown as {
      getBoundingClientRect(): { left: number; top: number; width: number; height: number };
      dispatchEvent(ev: object): boolean;
    };
    const rect = el.getBoundingClientRect();
    for (let i = 0; i < 12; i++) {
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
  await expect(card(page)).toBeVisible();
  await cameraStill(page);
}

async function open(page: Page, count = 1): Promise<void> {
  await openNotebook(page, count);
  await scrollToEnd(page);
}

/** A low point in the middle of the canvas, relative to it. */
async function start(page: Page): Promise<TouchPoint> {
  const box = await canvas(page).boundingBox();
  if (!box) throw new Error('no canvas');
  return { x: box.width / 2, y: box.height * 0.8 };
}

/** One finger down at `from` and up by `rise` pt in slow steps, still on the screen at the end. */
function dragUp(from: TouchPoint, rise: number, steps = 20, stepMs = 30): TimedTouchStep[] {
  const seq: TimedTouchStep[] = [{ type: 'down', finger: 0, x: from.x, y: from.y, t: 0 }];
  for (let i = 1; i <= steps; i++) {
    seq.push({ type: 'move', finger: 0, x: from.x, y: from.y - (rise * i) / steps, t: i * stepMs });
  }
  return seq;
}

const lift = (at: TouchPoint, t = 0): TimedTouchStep => ({
  type: 'up',
  finger: 0,
  x: at.x,
  y: at.y,
  t,
});

/** When a lift ends a `dragUp` of the default length after a rest long enough for the pull to be ready. */
const RESTED = 1000;

/** A whole pull: drag up, rest, lift. */
async function pull(page: Page, rise: number): Promise<void> {
  const from = await start(page);
  await fingerSequence(canvas(page), [
    ...dragUp(from, rise),
    lift({ x: from.x, y: from.y - rise }, RESTED),
  ]);
}

/** A swipe of `rise` pt over `ms`, lifting `restMs` after its last move. */
function swipe(from: TouchPoint, rise: number, ms: number, restMs = 0): TimedTouchStep[] {
  const steps = Math.round(ms / 16);
  return [
    ...dragUp(from, rise, steps, ms / steps),
    lift({ x: from.x, y: from.y - rise }, ms + restMs + 1),
  ];
}

/** Two fingers 200 pt apart pull up together, ending `spread` pt further apart than they started. */
async function twoFingerPull(page: Page, spread: number): Promise<void> {
  const mid = await start(page);
  const a = { x: mid.x - 100, y: mid.y };
  const b = { x: mid.x + 100, y: mid.y };
  const seq: TimedTouchStep[] = [
    { type: 'down', finger: 0, x: a.x, y: a.y, t: 0 },
    { type: 'down', finger: 1, x: b.x, y: b.y, t: 1 },
  ];
  for (let i = 1; i <= 20; i++) {
    const out = (spread * i) / 40;
    seq.push(
      { type: 'move', finger: 0, x: a.x - out, y: a.y - 13 * i, t: 30 * i },
      { type: 'move', finger: 1, x: b.x + out, y: b.y - 13 * i, t: 30 * i + 0.5 },
    );
  }
  seq.push(
    { type: 'up', finger: 1, x: b.x + spread / 2, y: b.y - 260, t: RESTED },
    { type: 'up', finger: 0, x: a.x - spread / 2, y: a.y - 260, t: RESTED + 2 },
  );
  await fingerSequence(canvas(page), seq);
}

async function drawWithOneFinger(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await (globalThis as unknown as { __nen: NenHooks }).__nen.services.services.device.set(
      'oneFingerMode',
      'draw',
    );
  });
}

/** The page count is `total` and stays so once everything pending has run. */
async function expectPages(page: Page, total: number): Promise<void> {
  await expect.poll(async () => (await pages(page)).total).toBe(total);
  await page.waitForTimeout(SETTLE_MS);
  expect((await pages(page)).total).toBe(total);
  await expect(sign(page)).toHaveCount(0);
}

/**
 * A Pencil stroke across the canvas while the pulling finger is still down; the finger lifts before the Pencil does.
 * Returns the `.world` transform just after the pen-down and in every later frame of the contact, whether ink shows
 * under each point of the stroke (wet, then committed), and the transform once the page has rested.
 */
async function penDuringPull(
  page: Page,
  finger: TouchPoint,
): Promise<{
  readonly atDown: string;
  readonly whileDown: readonly string[];
  readonly wet: readonly boolean[];
  readonly committed: readonly boolean[];
  readonly rest: string;
}> {
  return canvas(page).evaluate(async (raw, at) => {
    const g = globalThis as unknown as {
      document: { querySelector(selector: string): { style: { transform: string } } };
      PointerEvent: new (type: string, init: Record<string, unknown>) => object;
      requestAnimationFrame(cb: () => void): void;
      __nen: { editor: { probe(x: number, y: number): { top: { layer: string } | null } } };
    };
    const view = raw as unknown as {
      getBoundingClientRect(): { left: number; top: number; width: number };
      dispatchEvent(event: object): boolean;
    };
    const world = g.document.querySelector('.world');
    const box = view.getBoundingClientRect();
    const frame = () =>
      new Promise<void>((done) => {
        g.requestAnimationFrame(done);
      });
    const emit = (type: string, id: number, pointerType: string, x: number, y: number) => {
      const up = type === 'pointerup';
      view.dispatchEvent(
        new g.PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: id,
          pointerType,
          isPrimary: true,
          clientX: box.left + x,
          clientY: box.top + y,
          width: pointerType === 'touch' ? 22 : 1,
          height: pointerType === 'touch' ? 22 : 1,
          pressure: up ? 0 : 0.5,
          button: type === 'pointermove' ? -1 : 0,
          buttons: up ? 0 : 1,
        }),
      );
    };
    const points = [0, 1, 2, 3, 4].map((i) => ({ x: box.width / 2 - 120 + i * 60, y: 220 }));
    const whileDown: string[] = [];
    const frames = async (n: number) => {
      for (let i = 0; i < n; i++) {
        await frame();
        whileDown.push(world.style.transform);
      }
    };
    emit('pointerdown', 7, 'pen', points[0]?.x ?? 0, 220);
    const atDown = world.style.transform;
    for (const point of points.slice(1)) {
      await frames(2);
      emit('pointermove', 7, 'pen', point.x, point.y);
    }
    emit('pointerup', 101, 'touch', at.x, at.y);
    // Longer than a spring back (300 ms).
    await frames(30);
    /** A pen line is a few pixels thick: look up to 3 px either side of the pen's path. */
    const shows = (moved: number) =>
      points.map((p) =>
        [-3, -2, -1, 0, 1, 2, 3].some((dy) => {
          const layer = g.__nen.editor.probe(box.left + p.x, box.top + p.y + moved + dy).top?.layer;
          return layer === 'ink' || layer === 'wet';
        }),
      );
    const wet = shows(0);
    const translateY = () =>
      Number(/translate\([-.\d]+px(?:, ([-.\d]+)px)?\)/.exec(world.style.transform)?.[1] ?? 0);
    const held = translateY();
    emit('pointerup', 7, 'pen', points[4]?.x ?? 0, 220);
    let last = world.style.transform;
    for (let still = 0; still < 20;) {
      await frame();
      still = world.style.transform === last ? still + 1 : 0;
      last = world.style.transform;
    }
    // The spring back after the lift carries the stroke with the page.
    return { atDown, whileDown, wet, committed: shows(translateY() - held), rest: last };
  }, finger);
}

/** The `.world` transform as drawn: read after two frames, since a scroll shows only in the frame after it. */
const worldTransform = (page: Page): Promise<string> =>
  page.evaluate(async () => {
    const g = globalThis as unknown as {
      document: { querySelector(selector: string): { style: { transform: string } } };
      requestAnimationFrame(cb: () => void): void;
    };
    for (let i = 0; i < 2; i++)
      await new Promise<void>((done) => {
        g.requestAnimationFrame(done);
      });
    return g.document.querySelector('.world').style.transform;
  });

test.describe('[PAGE-1][GEST-1] pull past the last page to add a page', () => {
  test('a pull shows the sign, adds one page on release, goes to it, and one Undo removes it', async ({
    page,
  }, testInfo) => {
    await open(page);
    const from = await start(page);
    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);
      const half = dragUp(from, 80);
      await fingerSequence(canvas(page), half);
      await expect(sign(page)).toHaveText('Pull to add page');
      await expect(sign(page)).toHaveAttribute('aria-hidden', 'true');
      await expect(sign(page)).toBeInViewport({ ratio: 1 });
      await shot(page, testInfo, `pulling-${scheme}`);
      await fingerSequence(canvas(page), [
        { type: 'move', finger: 0, x: from.x, y: from.y - 260, t: 0 },
      ]);
      await expect(sign(page)).toHaveText('Release to add page');
      await expect(sign(page)).toBeInViewport({ ratio: 1 });
      await shot(page, testInfo, `release-${scheme}`);
      // Back down again, so this scheme adds nothing.
      await fingerSequence(canvas(page), [
        { type: 'move', finger: 0, x: from.x, y: from.y, t: 0 },
        lift(from, 200),
      ]);
      await expectPages(page, 1);
      await scrollToEnd(page);
    }

    await pull(page, 260);
    await expectPages(page, 2);
    expect((await pages(page)).index).toBe(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expectPages(page, 1);
  });

  // PEN-STOP meets the pull: the pull is older than the palm rule's arrival window, so the Pencil finds the page past
  // its end and holds it there.
  for (const [state, rise, text] of [
    ['pulling', 80, 'Pull to add page'],
    ['ready to release', 260, 'Release to add page'],
  ] as const) {
    test(`[PEN-STOP] the Pencil lands while ${state}: no page, the page stands still, ink under the tip`, async ({
      page,
    }) => {
      await open(page);
      const end = await worldTransform(page);
      // Not the top of the note: the scroll to its end has been drawn.
      expect(end).toContain(', -');
      const from = await start(page);
      await fingerSequence(canvas(page), dragUp(from, rise));
      await expect(sign(page)).toHaveText(text);
      // Past `penArrivalMs` (750 ms): a younger finger scroll is undone by the palm rule when the Pencil lands.
      await page.waitForTimeout(800);
      const pulled = await worldTransform(page);
      expect(pulled).not.toBe(end);

      const result = await penDuringPull(page, { x: from.x, y: from.y - rise });
      expect(result.atDown).toBe(pulled);
      expect(new Set(result.whileDown)).toEqual(new Set([pulled]));
      expect(result.wet).toEqual([true, true, true, true, true]);
      expect(result.committed).toEqual([true, true, true, true, true]);
      expect(result.rest).toBe(end);
      await expectPages(page, 1);
      expect(await strokeCount(page)).toBe(1);
    });
  }

  test('a short pull and a pull taken back add nothing', async ({ page }) => {
    await open(page);
    await pull(page, 100);
    await expectPages(page, 1);

    await scrollToEnd(page);
    const from = await start(page);
    await fingerSequence(canvas(page), [
      ...dragUp(from, 260),
      { type: 'move', finger: 0, x: from.x, y: from.y - 60, t: 700 },
      lift({ x: from.x, y: from.y - 60 }, 900),
    ]);
    await expectPages(page, 1);
  });

  test('a fast scroll and its glide add nothing, from above the end or at it', async ({ page }) => {
    await openNotebook(page, 3);
    const from = await start(page);
    const flick = (rise: number): TimedTouchStep[] => [
      ...dragUp(from, rise, 5, 16),
      lift({ x: from.x, y: from.y - rise }, 90),
    ];
    for (let i = 0; i < 4; i++) {
      await fingerSequence(canvas(page), flick(Math.min(from.y, 600)));
      await cameraStill(page);
    }
    await expectPages(page, 3);

    await scrollToEnd(page);
    await fingerSequence(canvas(page), flick(400));
    await expectPages(page, 3);
  });

  test('two fingers in Draw mode pull a page and draw nothing, even when they drift', async ({
    page,
  }) => {
    await open(page);
    await drawWithOneFinger(page);
    await twoFingerPull(page, 0);
    await expectPages(page, 2);

    await scrollToEnd(page);
    await twoFingerPull(page, 16);
    await expectPages(page, 3);
    expect(await strokeCount(page)).toBe(0);
  });

  test('two fingers that really zoom while pulling add nothing', async ({ page }) => {
    await open(page);
    await drawWithOneFinger(page);
    await twoFingerPull(page, 60);
    await expectPages(page, 1);
  });

  test('quick swipes at the end add nothing, one or four in a row', async ({ page }) => {
    await open(page);
    const from = await start(page);
    const rows: readonly (readonly [rise: number, ms: number, rest: number])[] = [
      [150, 160, 0],
      [250, 260, 0],
      [300, 150, 70],
      [300, 100, 0],
      // Past the line for longer than the dwell, but never slow.
      [600, 450, 0],
    ];
    for (const [rise, ms, rest] of rows) {
      await fingerSequence(canvas(page), swipe(from, rise, ms, rest));
      await expectPages(page, 1);
      await scrollToEnd(page);
    }
    for (let i = 0; i < 4; i++) await fingerSequence(canvas(page), swipe(from, 220, 230));
    await expectPages(page, 1);
  });

  test('a quick pull held 250 ms and a slow pull each add one page', async ({ page }) => {
    await open(page);
    const from = await start(page);
    await fingerSequence(canvas(page), swipe(from, 300, 150, 250));
    await expectPages(page, 2);

    await scrollToEnd(page);
    // 0.14 pt/ms, lifted without a rest.
    await fingerSequence(canvas(page), swipe(from, 260, 1800));
    await expectPages(page, 3);
  });

  test('a mostly sideways pan at the end adds nothing', async ({ page }) => {
    await open(page);
    const box = await canvas(page).boundingBox();
    if (!box) throw new Error('no canvas');
    const from = { x: box.width * 0.1, y: box.height * 0.8 };
    const to = { x: box.width * 0.9, y: from.y - 180 };
    const seq: TimedTouchStep[] = [{ type: 'down', finger: 0, x: from.x, y: from.y, t: 0 }];
    for (let i = 1; i <= 20; i++) {
      seq.push({
        type: 'move',
        finger: 0,
        x: from.x + ((to.x - from.x) * i) / 20,
        y: from.y + ((to.y - from.y) * i) / 20,
        t: 30 * i,
      });
    }
    await fingerSequence(canvas(page), [...seq, lift(to, RESTED)]);
    await expectPages(page, 1);
  });

  test('one slow long scroll that starts above the end adds nothing', async ({ page }) => {
    // Three pages: a single page fits a portrait screen whole, so its end could never be out of view.
    await open(page, 3);
    const box = await canvas(page).boundingBox();
    if (!box) throw new Error('no canvas');
    // Back up until the bottom of the last page is below the screen.
    const back = Math.round(box.height * 0.4) + 50;
    await canvas(page).evaluate((raw, deltaY) => {
      const g = globalThis as unknown as {
        WheelEvent: new (type: string, init: Record<string, unknown>) => object;
      };
      (raw as unknown as { dispatchEvent(ev: object): boolean }).dispatchEvent(
        new g.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY }),
      );
    }, -back);
    await cameraStill(page);
    const lastPage = await page.locator('.page').last().boundingBox();
    if (!lastPage) throw new Error('no last page');
    expect(lastPage.y + lastPage.height).toBeGreaterThan(box.y + box.height);
    const from = await start(page);
    const rise = back + 260;
    await fingerSequence(canvas(page), [
      ...dragUp(from, rise, 40, 50),
      lift({ x: from.x, y: from.y - rise }, 2500),
    ]);
    await expectPages(page, 3);
  });

  test('with reduced motion, pulling back cancels as the view shows it', async ({ page }) => {
    await open(page);
    await setReducedMotion(page);
    const from = await start(page);
    await fingerSequence(canvas(page), dragUp(from, 400));
    await expect(sign(page)).toHaveText('Release to add page');
    await fingerSequence(canvas(page), [
      { type: 'move', finger: 0, x: from.x, y: from.y - 180, t: 0 },
    ]);
    await expect(sign(page)).toHaveCount(0);
    await fingerSequence(canvas(page), [lift({ x: from.x, y: from.y - 180 }, 300)]);
    await expectPages(page, 1);
  });

  test('the Pencil, a palm, a pinch and a cancelled touch add nothing', async ({ page }) => {
    await open(page);
    const from = await start(page);

    // A palm: a contact far wider than a fingertip.
    await fingerSequence(
      canvas(page),
      [...dragUp(from, 260), lift({ ...from, y: from.y - 260 }, RESTED)],
      {
        width: 130,
        height: 130,
        basePointerId: 140,
      },
    );
    await expectPages(page, 1);

    await scrollToEnd(page);
    await fingerSequence(
      canvas(page),
      [...dragUp(from, 260), { type: 'cancel', finger: 0, x: from.x, y: from.y - 260, t: RESTED }],
      { basePointerId: 150 },
    );
    await expectPages(page, 1);

    await scrollToEnd(page);
    await fingerPinchTimed(canvas(page), {
      center: { x: from.x, y: from.y - 200 },
      startDistance: 80,
      endDistance: 320,
      steps: 20,
      stepMs: 30,
      restMs: 150,
    });
    await expectPages(page, 1);

    // The Pencil last: it draws, and touch is locked out for a moment after it.
    await scrollToEnd(page);
    await pointerSequence(
      canvas(page),
      [...dragUp(from, 260), lift({ ...from, y: from.y - 260 }, RESTED)].map((s) => ({
        type: s.type,
        pointerType: 'pen' as const,
        pointerId: 160,
        x: s.x,
        y: s.y,
        t: s.t,
      })),
    );
    await expectPages(page, 1);
  });

  test('a text box being edited blocks the pull', async ({ page }) => {
    await open(page);
    await selectTextTool(page);
    const box = await canvas(page).boundingBox();
    if (!box) throw new Error('no canvas');
    await page.mouse.click(box.x + box.width / 2, box.y + 120);
    await expect(page.locator('.text-layer [contenteditable="true"]')).toBeVisible();
    await pull(page, 260);
    await expectPages(page, 1);
  });

  test('presentation mode blocks the pull', async ({ page }) => {
    await openNotebook(page, 1);
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Present' }).click();
    await expect(page.getByTestId('nen-focus-puck')).toBeVisible();
    await scrollToEnd(page);
    const from = await start(page);
    await fingerSequence(canvas(page), dragUp(from, 260));
    await expect(sign(page)).toHaveCount(0);
    await fingerSequence(canvas(page), [lift({ x: from.x, y: from.y - 260 })]);
    await expectPages(page, 1);
  });

  test('the sign fits 320 pt at 200 % text, and still shows and works with reduced motion', async ({
    page,
  }, testInfo) => {
    await openNotebook(page, 1);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.evaluate(() => {
      (
        globalThis as unknown as { document: { documentElement: { style: { fontSize: string } } } }
      ).document.documentElement.style.fontSize = '200%';
    });
    await setReducedMotion(page);
    await scrollToEnd(page);
    const end = await topPt(page);
    const from = await start(page);
    await fingerSequence(canvas(page), dragUp(from, 260));
    await expect(sign(page)).toHaveText('Release to add page');
    await expect(sign(page).locator('> div')).toBeInViewport({ ratio: 1 });
    // No rubber band under reduced motion: the note stays put.
    expect(await topPt(page)).toBeCloseTo(end, 0);
    await shot(page, testInfo, 'release-320-200pct');
    await fingerSequence(canvas(page), [lift({ x: from.x, y: from.y - 260 })]);
    await expectPages(page, 2);
  });

  test('real touch events: a drag past the end adds one page', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('chromium'), 'CDP touch input is Chromium only');
    await open(page);
    const box = await canvas(page).boundingBox();
    if (!box) throw new Error('no canvas');
    const from = await start(page);
    const x = box.x + from.x;
    const y = box.y + from.y;
    const cdp = await page.context().newCDPSession(page);
    try {
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', dy: number): Promise<unknown> =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x, y: y - dy, id: 0, radiusX: 8, radiusY: 8 }],
        });
      await send('touchStart', 0);
      for (let i = 1; i <= 20; i++) {
        await page.waitForTimeout(20);
        await send('touchMove', 13 * i);
      }
      await expect(sign(page)).toHaveText('Release to add page');
      await page.waitForTimeout(300);
      await send('touchEnd', 0);
    } finally {
      await cdp.detach();
    }
    await expectPages(page, 2);
  });
});

test('[PEN-STOP] a Pencil that lands as the pull is let go: the page is added and the view stays', async ({
  page,
}) => {
  await open(page);
  const from = await start(page);
  await fingerSequence(canvas(page), dragUp(from, 160));
  await expect(sign(page)).toContainText('Release to add page');
  // The lift and the Pencil in one script task, so the Pencil is down before the page is inserted.
  const moved = await canvas(page).evaluate(async (raw, at) => {
    const g = globalThis as unknown as {
      document: { querySelector(selector: string): { style: { transform: string } } };
      PointerEvent: new (type: string, init: Record<string, unknown>) => object;
      requestAnimationFrame(cb: () => void): void;
    };
    const view = raw as unknown as {
      getBoundingClientRect(): { left: number; top: number; width: number };
      dispatchEvent(event: object): boolean;
    };
    const box = view.getBoundingClientRect();
    const world = g.document.querySelector('.world');
    // The finger's last move is drawn before the view is read.
    for (let i = 0; i < 2; i++)
      await new Promise<void>((done) => {
        g.requestAnimationFrame(done);
      });
    const emit = (type: string, id: number, pointerType: string, x: number, y: number) => {
      view.dispatchEvent(
        new g.PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: id,
          pointerType,
          isPrimary: true,
          clientX: box.left + x,
          clientY: box.top + y,
          pressure: type === 'pointerup' ? 0 : 0.5,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
        }),
      );
    };
    // `fingerSequence` numbers finger 0 as pointer 101.
    emit('pointerup', 101, 'touch', at.x, at.y - 160);
    emit('pointerdown', 7, 'pen', box.width / 2, 220);
    const atDown = world.style.transform;
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      await new Promise<void>((done) => {
        g.requestAnimationFrame(done);
      });
      seen.add(world.style.transform);
    }
    emit('pointerup', 7, 'pen', box.width / 2, 220);
    return { atDown, seen: [...seen] };
  }, from);
  await expectPages(page, 2);
  expect(moved.seen).toEqual([moved.atDown]);
  expect(
    await canvas(page).evaluate(
      () =>
        (
          globalThis as unknown as {
            document: { querySelector(selector: string): { style: { transform: string } } };
          }
        ).document.querySelector('.world').style.transform,
    ),
  ).toBe(moved.atDown);
});
