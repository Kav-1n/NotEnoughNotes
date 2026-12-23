import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import {
  fingerDoubleTap,
  fingerHold,
  fingerPinchTimed,
  fingerSequence,
  fingerTap,
  IPAD_FINGERTIP_PT,
  pointerSequence,
  type TimedPointerStep,
  type TimedTouchStep,
  type TouchPoint,
} from './support/fingers.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { insertBoxAt, selectTextTool } from './support/text.ts';
import { expect, test, type Locator, type Page, type TestInfo } from './support/test.ts';

// B12 touch E2E (GEST-1, HIST-1, TXT-1): palm shield, the gesture recogniser and the router's touch guard, driven
// with synthetic pointer and touch events whose timestamps are set (`support/fingers.ts`), so time rules hold
// however slowly the browser runs. Points are relative to `.viewport` unless named client points.

interface ViewportSnapshot {
  readonly zoom: number;
  readonly fitWidth: boolean;
  readonly topPt: number;
}

interface GestureEventView {
  readonly kind: string;
  readonly actionId?: string;
  readonly detail?: Readonly<Record<string, unknown>>;
}

interface ActionCtx {
  readonly source: string;
  readonly point?: TouchPoint;
}

interface Invocation {
  readonly id: string;
  readonly source: string;
  readonly point: TouchPoint | null;
  /** `performance.now()` when the action was invoked. */
  readonly at: number;
}

interface NenHooks {
  readonly services: {
    readonly services: {
      readonly actions: {
        invoke: (id: string, ctx: ActionCtx, args?: unknown) => Promise<boolean>;
      };
      readonly prefs: {
        readonly accessor: { setGesture: (key: string, value: unknown) => void };
      };
      readonly device: {
        get: (key: string) => unknown;
        set: (key: string, value: unknown) => Promise<void>;
      };
    };
  };
  readonly editor: {
    snapshot: (topic: string) => unknown;
  };
}

interface SpyWindow {
  readonly __nen: NenHooks;
  readonly performance: { now(): number };
  __b12Invoked?: Invocation[];
}

/** Two fingertips 120 px apart, mid-canvas. */
const TWO: readonly TouchPoint[] = [
  { x: 320, y: 420 },
  { x: 440, y: 420 },
];
const THREE: readonly TouchPoint[] = [...TWO, { x: 560, y: 420 }];

const TIP_TEXT = 'Drawing with your finger? Turn on Draw with finger';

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

async function view(page: Page): Promise<ViewportSnapshot> {
  return page.evaluate(
    () =>
      (globalThis as unknown as SpyWindow).__nen.editor.snapshot('viewport') as ViewportSnapshot,
  );
}

/** The engine's last gesture event (`snapshot('gesture').last`, J8). */
async function lastGesture(page: Page): Promise<GestureEventView | null> {
  return page.evaluate(
    () =>
      (
        (globalThis as unknown as SpyWindow).__nen.editor.snapshot('gesture') as {
          readonly last: GestureEventView | null;
        }
      ).last,
  );
}

async function setDevice(page: Page, key: string, value: unknown): Promise<void> {
  await page.evaluate(
    async ([k, v]) => {
      await (globalThis as unknown as SpyWindow).__nen.services.services.device.set(k, v);
    },
    [key, value] as const,
  );
}

async function deviceValue(page: Page, key: string): Promise<unknown> {
  return page.evaluate(
    (k) => (globalThis as unknown as SpyWindow).__nen.services.services.device.get(k),
    key,
  );
}

async function setGesture(page: Page, key: string, value: unknown): Promise<void> {
  await page.evaluate(
    ([k, v]) => {
      (globalThis as unknown as SpyWindow).__nen.services.services.prefs.accessor.setGesture(k, v);
    },
    [key, value] as const,
  );
}

/** Logs every `actions.invoke` (id, source, client point, time) from here on; `invocations` reads the log. */
async function spyActions(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as SpyWindow;
    const actions = g.__nen.services.services.actions;
    const log: Invocation[] = [];
    g.__b12Invoked = log;
    const invoke = actions.invoke;
    actions.invoke = (id, ctx, args) => {
      log.push({ id, source: ctx.source, point: ctx.point ?? null, at: g.performance.now() });
      return invoke.call(actions, id, ctx, args);
    };
  });
}

async function invocations(page: Page): Promise<Invocation[]> {
  return page.evaluate(() => [...((globalThis as unknown as SpyWindow).__b12Invoked ?? [])]);
}

async function clearInvocations(page: Page): Promise<void> {
  await page.evaluate(() => {
    (globalThis as unknown as SpyWindow).__b12Invoked?.splice(0);
  });
}

async function pageNow(page: Page): Promise<number> {
  return page.evaluate(() => (globalThis as unknown as SpyWindow).performance.now());
}

/** A horizontal pen line at `y` (relative to the canvas), drawn in real time over about 64 ms. */
async function penLine(page: Page, y: number, x0 = 200, x1 = 420): Promise<void> {
  const points: PenStrokePoint[] = [];
  for (let i = 0; i <= 8; i++) points.push({ x: x0 + ((x1 - x0) * i) / 8, y, delayMs: i ? 8 : 0 });
  await drawPenStroke(page, canvas(page), points);
}

/** Past the 300 ms pen lockout and the router's pen-busy window, with margin, before finger input. */
async function settlePen(page: Page): Promise<void> {
  await page.waitForTimeout(600);
}

/** A 1-finger drag from `a` to `b` in `steps` moves `stepMs` apart, then a 100 ms rest before the lift. */
function drag1(a: TouchPoint, b: TouchPoint, steps = 12, stepMs = 16): TimedTouchStep[] {
  const seq: TimedTouchStep[] = [{ type: 'down', finger: 0, x: a.x, y: a.y, t: 0 }];
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    seq.push({
      type: 'move',
      finger: 0,
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      t: i * stepMs,
    });
  }
  seq.push({ type: 'up', finger: 0, x: b.x, y: b.y, t: steps * stepMs + 100 });
  return seq;
}

/** A 2-finger drag of fingers at `a` and `b` by `d`, one finger per event, then a 100 ms rest before the lift. */
function drag2(
  a: TouchPoint,
  b: TouchPoint,
  d: TouchPoint,
  steps = 12,
  stepMs = 16,
): TimedTouchStep[] {
  const seq: TimedTouchStep[] = [
    { type: 'down', finger: 0, x: a.x, y: a.y, t: 0 },
    { type: 'down', finger: 1, x: b.x, y: b.y, t: 1 },
  ];
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    seq.push(
      { type: 'move', finger: 0, x: a.x + d.x * f, y: a.y + d.y * f, t: i * stepMs },
      { type: 'move', finger: 1, x: b.x + d.x * f, y: b.y + d.y * f, t: i * stepMs + 0.5 },
    );
  }
  const lift = steps * stepMs + 100;
  seq.push(
    { type: 'up', finger: 1, x: b.x + d.x, y: b.y + d.y, t: lift },
    { type: 'up', finger: 0, x: a.x + d.x, y: a.y + d.y, t: lift + 0.5 },
  );
  return seq;
}

/** A 1-finger touch tap held `holdMs` (past the 75 ms arrival window, so it fires on the lift). */
async function touchTap(page: Page, at: TouchPoint, holdMs = 90): Promise<void> {
  await fingerSequence(canvas(page), [
    { type: 'down', finger: 0, x: at.x, y: at.y, t: 0 },
    { type: 'up', finger: 0, x: at.x, y: at.y, t: holdMs },
  ]);
}

/**
 * Spec item 9 on the finger-draw tip: the R10 geometry audit (44 pt targets, the 20 pt edge band), then axe and a
 * screenshot in light and in dark. A mouse rests on the toast's icon end first: action toasts pause on hover (U1
 * ToastPill), so its 8 s timer cannot end the checks early, and the pointer stays off its Draw button.
 */
async function checkTip(
  page: Page,
  testInfo: TestInfo,
  toast: Locator,
  name: string,
): Promise<void> {
  const box = await toast.boundingBox();
  if (!box) throw new Error('no tip toast');
  await page.mouse.move(box.x + box.height / 2, box.y + box.height / 2);
  await settleTransitions(page);
  await expectGeometryPass(page);
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await expect(toast).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, testInfo, `${name}-${scheme}`);
  }
  await setColorScheme(page, 'light');
}

/** Pen steps of a line from `a` to `b` starting at `t0`, `n` moves `stepMs` apart, lifted one step later. */
function penSteps(
  a: TouchPoint,
  b: TouchPoint,
  t0: number,
  n = 6,
  stepMs = 15,
): TimedPointerStep[] {
  const steps: TimedPointerStep[] = [
    { type: 'down', pointerType: 'pen', pointerId: 41, x: a.x, y: a.y, t: t0 },
  ];
  for (let i = 1; i <= n; i++) {
    steps.push({
      type: 'move',
      pointerType: 'pen',
      pointerId: 41,
      x: a.x + ((b.x - a.x) * i) / n,
      y: a.y + ((b.y - a.y) * i) / n,
      t: t0 + i * stepMs,
    });
  }
  steps.push({
    type: 'up',
    pointerType: 'pen',
    pointerId: 41,
    x: b.x,
    y: b.y,
    t: t0 + (n + 1) * stepMs,
  });
  return steps;
}

type TouchStartResult = 'prevented' | 'allowed';

/**
 * Dispatches a cancelable `touchstart` on the focused element (or `.viewport`) with `count` touches, the first at
 * client `x` (the others 60 px to its right), and reports whether a listener cancelled it. Where the `Touch`
 * constructor is missing or throws (WebKit defines `Touch` but its constructor is illegal), the event is a plain
 * `Event` carrying indexed `touches`, `targetTouches` and `changedTouches` lists.
 */
async function touchStartOn(
  page: Page,
  target: 'focused' | 'canvas',
  x: number,
  y: number,
  count: number,
): Promise<TouchStartResult> {
  return page.evaluate(
    ([where, cx, cy, n]) => {
      interface TouchLike {
        readonly identifier: number;
        readonly clientX: number;
        readonly clientY: number;
        readonly target: unknown;
      }
      const g = globalThis as unknown as {
        document: { activeElement: unknown; querySelector(s: string): unknown };
        Touch?: new (init: Record<string, unknown>) => TouchLike;
        TouchEvent?: new (type: string, init: Record<string, unknown>) => object;
        Event: new (type: string, init: Record<string, unknown>) => object;
      };
      const el = (
        where === 'focused' ? g.document.activeElement : g.document.querySelector('.viewport')
      ) as {
        dispatchEvent(ev: unknown): boolean;
      } | null;
      if (el === null) throw new Error('No touch target');
      const points = Array.from({ length: n }, (_, i) => ({
        identifier: 900 + i,
        clientX: cx + i * 60,
        clientY: cy,
        target: el,
      }));
      const real = (): object | null => {
        const TouchCtor = g.Touch;
        const TouchEventCtor = g.TouchEvent;
        if (TouchCtor === undefined || TouchEventCtor === undefined) return null;
        try {
          const touches = points.map((p) => new TouchCtor({ ...p, radiusX: 11, radiusY: 11 }));
          return new TouchEventCtor('touchstart', {
            bubbles: true,
            cancelable: true,
            composed: true,
            touches,
            targetTouches: touches,
            changedTouches: touches,
          });
        } catch {
          return null;
        }
      };
      let ev = real();
      if (ev === null) {
        ev = new g.Event('touchstart', { bubbles: true, cancelable: true, composed: true });
        // Indexed like a real TouchList (ProseMirror reads `touches[0]`), with `item()` too.
        const list = Object.assign([...points], { item: (i: number) => points[i] ?? null });
        Object.defineProperty(ev, 'touches', { value: list });
        Object.defineProperty(ev, 'targetTouches', { value: list });
        Object.defineProperty(ev, 'changedTouches', { value: list });
      }
      return el.dispatchEvent(ev) ? 'allowed' : 'prevented';
    },
    [target, x, y, count] as const,
  );
}

test('[GEST-1][HIST-1] a 2-finger tap undoes and a 3-finger tap redoes, each announced', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  const vp = canvas(page);
  await spyActions(page);
  await penLine(page, 300);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await settlePen(page);

  await fingerTap(vp, TWO);
  await expect.poll(() => strokeCount(page)).toBe(0);
  await expect(page.getByText('Undid stroke', { exact: true }).first()).toBeAttached();
  expect(await lastGesture(page)).toMatchObject({ kind: 'undo2', actionId: 'history.undo' });

  await fingerTap(vp, THREE);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await expect(page.getByText('Redid stroke', { exact: true }).first()).toBeAttached();
  expect(await lastGesture(page)).toMatchObject({ kind: 'redo3', actionId: 'history.redo' });

  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  const calls = (await invocations(page)).filter((c) => c.id.startsWith('history.'));
  expect(calls.map((c) => [c.id, c.source])).toEqual([
    ['history.undo', 'gesture'],
    ['history.redo', 'gesture'],
  ]);
  // J10: the action context carries the gesture's centroid in client px.
  expect(calls[0]?.point?.x).toBeCloseTo(box.x + 380, 0);
  expect(calls[0]?.point?.y).toBeCloseTo(box.y + 420, 0);
});

test('[GEST-1][HIST-1] with a 2-finger double tap set, a single tap waits out the window and a double runs its action', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  const vp = canvas(page);
  await penLine(page, 260);
  await penLine(page, 340);
  await expect.poll(() => strokeCount(page)).toBe(2);
  await setGesture(page, 'touch.doubleTap2', 'history.redo');
  await spyActions(page);
  await settlePen(page);

  const before = await pageNow(page);
  await fingerTap(vp, TWO);
  await expect.poll(() => strokeCount(page)).toBe(1);
  const [single] = await invocations(page);
  expect(single?.id).toBe('history.undo');
  // The single tap only fires once its 300 ms double-tap window has closed.
  expect((single?.at ?? 0) - before).toBeGreaterThanOrEqual(250);

  await clearInvocations(page);
  await fingerSequence(vp, [
    { type: 'down', finger: 0, x: 320, y: 420, t: 0 },
    { type: 'down', finger: 1, x: 440, y: 420, t: 1 },
    { type: 'up', finger: 1, x: 440, y: 420, t: 40 },
    { type: 'up', finger: 0, x: 320, y: 420, t: 41 },
    { type: 'down', finger: 2, x: 324, y: 424, t: 150 },
    { type: 'down', finger: 3, x: 444, y: 424, t: 151 },
    { type: 'up', finger: 3, x: 444, y: 424, t: 190 },
    { type: 'up', finger: 2, x: 324, y: 424, t: 191 },
  ]);
  await expect.poll(() => strokeCount(page)).toBe(2);
  expect(await lastGesture(page)).toMatchObject({
    kind: 'undo2',
    actionId: 'history.redo',
    detail: { double: true },
  });
  // The double's first tap never fires the single action, even after the window.
  await page.waitForTimeout(450);
  expect(await strokeCount(page)).toBe(2);
  expect((await invocations(page)).map((c) => c.id)).toEqual(['history.redo']);
});

test('[GEST-1][HIST-1] a 2-finger hold repeats Undo until released, with the step count', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  for (let i = 0; i < 6; i++) await penLine(page, 160 + i * 50);
  await expect.poll(() => strokeCount(page)).toBe(6);
  await settlePen(page);

  await fingerHold(canvas(page), TWO, 1300);
  await expect.poll(() => strokeCount(page)).toBeLessThanOrEqual(4);
  await expect(page.getByText('Undid stroke', { exact: true }).first()).toBeAttached();
  const last = await lastGesture(page);
  expect(last).toMatchObject({ kind: 'undo2', actionId: 'history.undo', detail: { hold: true } });
  const count = Number(last?.detail?.count);
  expect(count).toBeGreaterThanOrEqual(2);
  expect(last?.detail?.label).toBe(`Undo ×${String(count)}`);
  expect(await strokeCount(page)).toBe(6 - count);
});

test('[GEST-1] a slow pinch-in below fit width stays; a fast one snaps back to fit width', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  const vp = canvas(page);
  await expect.poll(async () => (await view(page)).fitWidth).toBe(true);
  const fit = (await view(page)).zoom;
  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  const center = { x: box.width / 2, y: box.height / 2 };

  await fingerPinchTimed(vp, { center, startDistance: 360, endDistance: 180, restMs: 160 });
  await expect.poll(async () => (await view(page)).zoom).toBeLessThan(0.9 * fit);
  expect((await view(page)).fitWidth).toBe(false);
  expect((await lastGesture(page))?.kind).not.toBe('pinchFit');

  await fingerPinchTimed(vp, { center, startDistance: 360, endDistance: 300, restMs: 0 });
  await expect.poll(async () => (await view(page)).fitWidth).toBe(true);
  expect((await lastGesture(page))?.kind).toBe('pinchFit');
  expect((await view(page)).zoom).toBeCloseTo(fit, 3);
});

test('[GEST-1] one finger scrolls by default and never draws', async ({ page }, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page, 3);
  const top0 = (await view(page)).topPt;
  await fingerSequence(canvas(page), drag1({ x: 500, y: 620 }, { x: 500, y: 260 }));
  await expect.poll(async () => (await view(page)).topPt).toBeGreaterThan(top0 + 100);
  expect(await strokeCount(page)).toBe(0);
  expect(await lastGesture(page)).toMatchObject({ kind: 'drag1', detail: { mode: 'scroll' } });
});

// HF1: an iPad reports a fingertip 41.7 to 62.5 pt wide (2 × UITouch.majorRadius in WebKit), where the other tests use
// 22 pt. Before the fix every such contact was a palm (`size`), so nothing scrolled, panned or zoomed.
test('[GEST-1] at real iPad contact sizes one finger scrolls and two fingers pan and pinch, none a palm (HF1)', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page, 3);
  const vp = canvas(page);
  await expect.poll(async () => (await view(page)).fitWidth).toBe(true);
  const fit = (await view(page)).zoom;

  const top0 = (await view(page)).topPt;
  await fingerSequence(vp, drag1({ x: 500, y: 620 }, { x: 500, y: 260 }), {
    width: IPAD_FINGERTIP_PT,
    height: IPAD_FINGERTIP_PT,
  });
  await expect.poll(async () => (await view(page)).topPt).toBeGreaterThan(top0 + 100);
  expect(await lastGesture(page)).toMatchObject({ kind: 'drag1', detail: { mode: 'scroll' } });

  // Two 52 pt fingers go 360 px up: the content follows them, so the view scrolls down. A pan emits no gesture event,
  // so the last one stays the drag (a rejected touch would leave `palm`).
  const top1 = (await view(page)).topPt;
  await fingerSequence(vp, drag2({ x: 320, y: 620 }, { x: 440, y: 620 }, { x: 0, y: -360 }), {
    width: 52,
    height: 52,
  });
  await expect.poll(async () => (await view(page)).topPt).toBeGreaterThan(top1 + 100);
  expect((await lastGesture(page))?.kind).toBe('drag1');

  // A slow pinch-in of two 52 pt fingers zooms out below fit width and stays.
  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  await fingerPinchTimed(vp, {
    center: { x: box.width / 2, y: box.height / 2 },
    startDistance: 360,
    endDistance: 180,
    restMs: 160,
    width: 52,
    height: 52,
  });
  await expect.poll(async () => (await view(page)).zoom).toBeLessThan(0.9 * fit);
  expect((await lastGesture(page))?.kind).toBe('drag1');
  expect(await strokeCount(page)).toBe(0);
});

// HF4b: fingertips flatten during drags, pinches and taps (stepping up ~10.4 pt per UIKit majorRadius step up to
// 83.4 pt). Every gesture must work 10/10 times across landscape and portrait while palms (>= 93.8 on down, or
// growing 52.1 -> 104.2 within 100 ms) stay rejected.
test('[GEST-1] growing real-size fingers scroll, pan, pinch and tap 10x reliably while palms stay rejected (HF4b)', async ({
  page,
}) => {
  await openEditor(page, 4);
  const vp = canvas(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  const cx = Math.round(box.width / 2);
  const cy = Math.round(box.height / 2);
  const STEPS = [72.9, 72.9, 83.4, 83.4, 93.8] as const;

  const growingDrag1 = (fromY: number, toY: number): TimedTouchStep[] => {
    const out: TimedTouchStep[] = [
      { type: 'down', finger: 0, x: cx, y: fromY, t: 0, width: STEPS[0], height: STEPS[0] },
    ];
    for (let i = 1; i <= 4; i += 1) {
      const k = i / 4;
      const w = STEPS[i] ?? 93.8;
      out.push({
        type: 'move',
        finger: 0,
        x: cx,
        y: fromY + (toY - fromY) * k,
        t: i * 16,
        width: w,
        height: w,
      });
    }
    out.push({ type: 'up', finger: 0, x: cx, y: toY, t: 70, width: 93.8, height: 93.8 });
    return out;
  };

  const growingDrag2 = (fromY: number, toY: number): TimedTouchStep[] => {
    const x1 = cx - 60;
    const x2 = cx + 60;
    const out: TimedTouchStep[] = [
      { type: 'down', finger: 0, x: x1, y: fromY, t: 0, width: STEPS[0], height: STEPS[0] },
      { type: 'down', finger: 1, x: x2, y: fromY, t: 1, width: STEPS[0], height: STEPS[0] },
    ];
    for (let i = 1; i <= 4; i += 1) {
      const k = i / 4;
      const y = fromY + (toY - fromY) * k;
      const w = STEPS[i] ?? 93.8;
      out.push(
        { type: 'move', finger: 0, x: x1, y, t: i * 16, width: w, height: w },
        { type: 'move', finger: 1, x: x2, y, t: i * 16 + 1, width: w, height: w },
      );
    }
    out.push(
      { type: 'up', finger: 0, x: x1, y: toY, t: 70, width: 93.8, height: 93.8 },
      { type: 'up', finger: 1, x: x2, y: toY, t: 71, width: 93.8, height: 93.8 },
    );
    return out;
  };

  // 1. One-finger scroll x10 (down then up, 5 cycles = 10 scrolls).
  for (let i = 0; i < 10; i += 1) {
    const down = i % 2 === 0;
    const before = (await view(page)).topPt;
    await fingerSequence(vp, growingDrag1(down ? cy + 120 : cy - 120, down ? cy - 120 : cy + 120), {
      basePointerId: 400 + i * 2,
    });
    if (down) {
      await expect.poll(async () => (await view(page)).topPt).toBeGreaterThan(before + 40);
    } else {
      await expect.poll(async () => (await view(page)).topPt).toBeLessThan(before - 40);
    }
    expect((await lastGesture(page))?.kind).not.toBe('palm');
  }

  // 2. Two-finger pan x10 (down then up, 5 cycles = 10 pans).
  for (let i = 0; i < 10; i += 1) {
    const down = i % 2 === 0;
    const before = (await view(page)).topPt;
    await fingerSequence(vp, growingDrag2(down ? cy + 120 : cy - 120, down ? cy - 120 : cy + 120), {
      basePointerId: 450 + i * 2,
    });
    if (down) {
      await expect.poll(async () => (await view(page)).topPt).toBeGreaterThan(before + 40);
    } else {
      await expect.poll(async () => (await view(page)).topPt).toBeLessThan(before - 40);
    }
    expect((await lastGesture(page))?.kind).not.toBe('palm');
  }

  // 3. Two-finger pinch x10 (spread then pinch, 5 cycles = 10 pinches).
  for (let i = 0; i < 10; i += 1) {
    const zoomIn = i % 2 === 0;
    const before = (await view(page)).zoom;
    await fingerPinchTimed(vp, {
      center: { x: cx, y: cy },
      startDistance: zoomIn ? 160 : 320,
      endDistance: zoomIn ? 320 : 160,
      steps: 4,
      stepMs: 16,
      restMs: 100,
      widths: STEPS,
      basePointerId: 500 + i * 2,
    });
    if (zoomIn) {
      await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(before * 1.15);
    } else {
      await expect.poll(async () => (await view(page)).zoom).toBeLessThan(before * 0.9);
    }
    expect((await lastGesture(page))?.kind).not.toBe('palm');
  }

  // 4. Two-finger undo tap and three-finger redo tap x10 each with one finger at 83.4 pt.
  await spyActions(page);
  for (let i = 0; i < 10; i += 1) {
    await clearInvocations(page);
    await fingerSequence(
      vp,
      [
        { type: 'down', finger: 0, x: cx - 60, y: cy, t: 0, width: 52.1, height: 52.1 },
        { type: 'down', finger: 1, x: cx + 60, y: cy, t: 8, width: 83.4, height: 83.4 },
        { type: 'up', finger: 0, x: cx - 60, y: cy, t: 36, width: 52.1, height: 52.1 },
        { type: 'up', finger: 1, x: cx + 60, y: cy, t: 40, width: 83.4, height: 83.4 },
      ],
      { basePointerId: 550 + i * 4 },
    );
    await expect
      .poll(async () => (await invocations(page)).map((x) => x.id))
      .toContain('history.undo');
    expect((await lastGesture(page))?.kind).toBe('undo2');

    await clearInvocations(page);
    await fingerSequence(
      vp,
      [
        { type: 'down', finger: 0, x: cx - 80, y: cy, t: 0, width: 52.1, height: 52.1 },
        { type: 'down', finger: 1, x: cx, y: cy, t: 6, width: 72.9, height: 72.9 },
        { type: 'down', finger: 2, x: cx + 80, y: cy, t: 12, width: 83.4, height: 83.4 },
        { type: 'up', finger: 0, x: cx - 80, y: cy, t: 38, width: 52.1, height: 52.1 },
        { type: 'up', finger: 1, x: cx, y: cy, t: 40, width: 72.9, height: 72.9 },
        { type: 'up', finger: 2, x: cx + 80, y: cy, t: 42, width: 83.4, height: 83.4 },
      ],
      { basePointerId: 600 + i * 4 },
    );
    await expect
      .poll(async () => (await invocations(page)).map((x) => x.id))
      .toContain('history.redo');
    expect((await lastGesture(page))?.kind).toBe('redo3');
  }

  // Touch helper for the steps below, in one page call. Each event's `timeStamp` is set to `t` ms after a common start,
  // so the palm time rules (lockout, pen window, growth window) hold however slowly the browser runs. With `penLineY`
  // the same call first draws a pen line stamped 400 ms before the touch: past the 300 ms lockout and inside the 1500 ms
  // pen window, with no gap for a loaded machine to stretch. `paced` also waits the gaps in real time, so the grazing
  // buffer (50 ms) releases and the camera moves between events.
  const stampedTouch = async (
    pointerId: number,
    steps: readonly {
      readonly type: 'pointerdown' | 'pointermove' | 'pointerup';
      readonly x: number;
      readonly y: number;
      readonly size: number;
      readonly t: number;
    }[],
    options: { readonly penLineY?: number; readonly paced?: boolean } = {},
  ): Promise<void> => {
    await vp.evaluate(
      async (
        el,
        p: {
          id: number;
          left: number;
          top: number;
          paced: boolean;
          penLineY: number | null;
          steps: readonly {
            readonly type: 'pointerdown' | 'pointermove' | 'pointerup';
            readonly x: number;
            readonly y: number;
            readonly size: number;
            readonly t: number;
          }[];
        },
      ) => {
        const g = globalThis as unknown as {
          PointerEvent: new (type: string, init?: Record<string, unknown>) => object;
          performance: { now(): number };
        };
        const targetEl = el as unknown as { dispatchEvent: (ev: unknown) => boolean };
        const emit = (
          type: string,
          pointerType: 'pen' | 'touch',
          pointerId: number,
          x: number,
          y: number,
          size: number,
          timeStamp: number,
        ): void => {
          const pressed = type !== 'pointerup';
          const ev = new g.PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId,
            pointerType,
            isPrimary: true,
            clientX: p.left + x,
            clientY: p.top + y,
            width: size,
            height: size,
            pressure: pressed ? 0.5 : 0,
            button: type === 'pointermove' ? -1 : 0,
            buttons: pressed ? 1 : 0,
          });
          Object.defineProperty(ev, 'timeStamp', { value: timeStamp });
          targetEl.dispatchEvent(ev);
        };
        // Unpaced events are dispatched at once, so their stamps end now rather than start now.
        const start = g.performance.now() - (p.paced ? 0 : (p.steps.at(-1)?.t ?? 0));
        if (p.penLineY !== null) {
          const pen = start - 400;
          emit('pointerdown', 'pen', 1, 200, p.penLineY, 0.5, pen);
          for (let i = 1; i <= 8; i += 1) {
            emit('pointermove', 'pen', 1, 200 + (220 * i) / 8, p.penLineY, 0.5, pen + i);
          }
          emit('pointerup', 'pen', 1, 420, p.penLineY, 0.5, pen + 8);
        }
        let previous = 0;
        for (const s of p.steps) {
          const gap = s.t - previous;
          previous = s.t;
          if (p.paced && gap > 0) {
            await new Promise<void>((resolve) => {
              setTimeout(resolve, gap);
            });
          }
          emit(s.type, 'touch', p.id, s.x, s.y, s.size, start + s.t);
        }
      },
      {
        id: pointerId,
        left: box.x,
        top: box.y,
        paced: options.paced ?? false,
        penLineY: options.penLineY ?? null,
        steps,
      },
    );
  };

  // 5. Inside the pen window, a palm landing at 93.8 pt is rejected with no camera movement.
  const topBeforePalm = (await view(page)).topPt;
  await stampedTouch(
    700,
    [
      { type: 'pointerdown', x: cx, y: cy + 100, size: 93.8, t: 0 },
      { type: 'pointermove', x: cx, y: cy - 100, size: 93.8, t: 60 },
      { type: 'pointerup', x: cx, y: cy - 100, size: 93.8, t: 80 },
    ],
    { penLineY: 260 },
  );
  await expect
    .poll(async () => (await lastGesture(page))?.detail)
    .toMatchObject({ reason: 'size', pointerId: 700 });
  expect((await view(page)).topPt).toBeCloseTo(topBeforePalm, 1);

  // 6. Palm landing small at 52.1 pt and growing to 104.2 pt within 100 ms is rejected with no scroll.
  await stampedTouch(
    710,
    [
      { type: 'pointerdown', x: cx, y: cy + 100, size: 52.1, t: 0 },
      { type: 'pointermove', x: cx, y: cy, size: 72.9, t: 30 },
      { type: 'pointermove', x: cx, y: cy - 100, size: 104.2, t: 85 },
      { type: 'pointerup', x: cx, y: cy - 100, size: 104.2, t: 100 },
    ],
    { penLineY: 275 },
  );
  await expect
    .poll(async () => (await lastGesture(page))?.detail)
    .toMatchObject({ reason: 'size', pointerId: 710 });
  expect((await view(page)).topPt).toBeCloseTo(topBeforePalm, 1);

  // 7. Real-time post-window finger: lands at 83.4 pt, survives grazing + 150 ms window, flattens to 104.2 pt -> stays finger.
  const topBeforeLateFinger = (await view(page)).topPt;
  await stampedTouch(
    720,
    [
      { type: 'pointerdown', x: cx, y: cy + 120, size: 83.4, t: 0 },
      { type: 'pointermove', x: cx, y: cy + 80, size: 83.4, t: 75 },
      { type: 'pointermove', x: cx, y: cy + 20, size: 93.8, t: 75 },
      { type: 'pointermove', x: cx, y: cy - 80, size: 104.2, t: 190 },
      { type: 'pointerup', x: cx, y: cy - 80, size: 104.2, t: 290 },
    ],
    { paced: true },
  );
  await expect.poll(async () => (await view(page)).topPt).toBeGreaterThan(topBeforeLateFinger + 40);
  expect((await lastGesture(page))?.kind).not.toBe('palm');

  // T14b (HF4e review, HF4f finding 8): wait on the rollback itself, not on a timer. `snapshot('viewport')` lags the
  // camera by engine.ts's 120 ms SETTLE_MS debounce, so two equal snapshot samples can both be stale; the world
  // transform follows the camera on every drawn frame, so it is the live truth.
  const liveTy = (): Promise<number> =>
    page.evaluate(() => {
      const g = globalThis as unknown as {
        document: {
          querySelector(sel: string): { style: { transform: string } } | null;
        };
      };
      const tr = g.document.querySelector('.viewport .world')?.style.transform ?? '';
      return Number(/translate\([^,]+, ([-\d.e]+)px\)/.exec(tr)?.[1]);
    });
  const twoFrames = (): Promise<unknown> =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const g = globalThis as unknown as {
            requestAnimationFrame(cb: () => void): number;
          };
          g.requestAnimationFrame(() => {
            g.requestAnimationFrame(() => {
              resolve(null);
            });
          });
        }),
    );
  /** A "before" sample, taken while no camera change is near: the live camera, then the snapshot, hold still. */
  const idleTopPt = async (): Promise<{ topPt: number; ty: number }> => {
    let prevTy: number | undefined;
    await expect
      .poll(async () => {
        await twoFrames();
        const ty = await liveTy();
        const same = prevTy !== undefined && Math.abs(ty - prevTy) < 0.01;
        prevTy = ty;
        return same;
      })
      .toBe(true);
    let prevTop: number | undefined;
    await expect
      .poll(async () => {
        await twoFrames();
        const top = (await view(page)).topPt;
        const same = prevTop !== undefined && Math.abs(top - prevTop) < 0.01;
        prevTop = top;
        return same;
      })
      .toBe(true);
    return { topPt: prevTop ?? Number.NaN, ty: prevTy ?? Number.NaN };
  };
  /** After the rejected touch: the live camera is back, then the (debounced) snapshot is too. */
  const expectRolledBack = async (
    before: { topPt: number; ty: number },
    label: string,
  ): Promise<void> => {
    await expect
      .poll(async () => Math.abs((await liveTy()) - before.ty), {
        message: `${label}: live camera rolled back`,
        timeout: 5_000,
      })
      .toBeLessThan(2);
    try {
      await expect
        .poll(async () => Math.abs((await view(page)).topPt - before.topPt), { timeout: 5_000 })
        .toBeLessThan(2);
    } catch (error) {
      throw new Error(
        `${label} scroll not rolled back; lastGesture=${JSON.stringify(await lastGesture(page))}`,
        { cause: error },
      );
    }
  };

  // 8. Real-time slow palm inside the pen window: lands at 62.5 pt, releases past grazing, scrolls, then grows to 114.6 pt after 150 ms -> rejected & rolled back (R2).
  const beforeSlowPalm = await idleTopPt();
  await stampedTouch(
    730,
    [
      { type: 'pointerdown', x: cx, y: cy + 120, size: 62.5, t: 0 },
      { type: 'pointermove', x: cx, y: cy + 80, size: 72.9, t: 75 },
      { type: 'pointermove', x: cx, y: cy - 20, size: 93.8, t: 75 },
      { type: 'pointermove', x: cx, y: cy - 80, size: 114.6, t: 190 },
      { type: 'pointerup', x: cx, y: cy - 80, size: 114.6, t: 190 },
    ],
    { penLineY: 290, paced: true },
  );
  await expect
    .poll(async () => (await lastGesture(page))?.detail)
    .toMatchObject({ reason: 'size', pointerId: 730 });
  await expectRolledBack(beforeSlowPalm, 'case 8');

  // 9. Real-time early palm inside the pen window: lands at 62.5 pt, releases past grazing, scrolls,
  // then grows to 104.2 pt at ~105 ms (within 150 ms window) -> rejected & rolled back (R2).
  const beforeEarlyPalm = await idleTopPt();
  await stampedTouch(
    740,
    [
      { type: 'pointerdown', x: cx, y: cy + 120, size: 62.5, t: 0 },
      { type: 'pointermove', x: cx, y: cy + 80, size: 72.9, t: 75 },
      { type: 'pointermove', x: cx, y: cy - 20, size: 93.8, t: 75 },
      { type: 'pointermove', x: cx, y: cy - 80, size: 104.2, t: 105 },
      { type: 'pointerup', x: cx, y: cy - 80, size: 104.2, t: 105 },
    ],
    { penLineY: 310, paced: true },
  );
  await expect
    .poll(async () => (await lastGesture(page))?.detail)
    .toMatchObject({ reason: 'size', pointerId: 740 });
  await expectRolledBack(beforeEarlyPalm, 'case 9');
});

test('[GEST-1] Draw with finger draws with one finger; Nothing ignores it', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page, 3);
  const vp = canvas(page);
  await setDevice(page, 'oneFingerMode', 'draw');
  await fingerSequence(vp, drag1({ x: 300, y: 300 }, { x: 600, y: 360 }, 10));
  await expect.poll(() => strokeCount(page)).toBe(1);

  await setDevice(page, 'oneFingerMode', 'nothing');
  const top0 = (await view(page)).topPt;
  await fingerSequence(vp, drag1({ x: 500, y: 620 }, { x: 500, y: 260 }));
  await expect.poll(async () => (await lastGesture(page))?.kind).toBe('drag1');
  expect((await lastGesture(page))?.detail).toMatchObject({ mode: 'nothing' });
  expect(await strokeCount(page)).toBe(1);
  expect((await view(page)).topPt).toBe(top0);
});

test('[GEST-1] after a 1-finger drag with no Pencil seen, the tip offers Draw with finger', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page, 3);
  const vp = canvas(page);
  await fingerSequence(vp, drag1({ x: 500, y: 620 }, { x: 500, y: 260 }));
  const toast = page.getByTestId('nen-toast-pill');
  await expect(toast).toContainText(TIP_TEXT);
  await expect.poll(() => deviceValue(page, 'palm.fingerDrawTipShown')).toBe(true);
  await checkTip(page, testInfo, toast, 'finger-draw-tip');

  await toast.getByRole('button', { name: 'Draw' }).click();
  await expect.poll(() => deviceValue(page, 'oneFingerMode')).toBe('draw');
  await fingerSequence(vp, drag1({ x: 300, y: 300 }, { x: 600, y: 360 }, 10));
  await expect.poll(() => strokeCount(page)).toBe(1);
});

// The layout projects (@layout) run only tagged specs: the tip's geometry, axe and screenshots once per layout project.
test('[GEST-1] @layout @layout-only the finger-draw tip fits the layout matrix and passes R10 and axe', async ({
  page,
}, testInfo) => {
  await openEditor(page, 3);
  const vp = canvas(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  // Canvas-relative points, so the drag stays on the canvas at 320 pt too.
  const x = box.width / 2;
  await fingerSequence(vp, drag1({ x, y: box.height * 0.75 }, { x, y: box.height * 0.35 }));
  const toast = page.getByTestId('nen-toast-pill');
  await expect(toast).toContainText(TIP_TEXT);
  const size = page.viewportSize();
  const tip = await toast.boundingBox();
  if (!size || !tip) throw new Error('no tip box');
  expect(tip.x).toBeGreaterThanOrEqual(0);
  expect(tip.x + tip.width).toBeLessThanOrEqual(size.width + 0.5);
  expect(tip.y + tip.height).toBeLessThanOrEqual(size.height + 0.5);
  await checkTip(page, testInfo, toast, 'finger-draw-tip');
});

test('[GEST-1] an empty-canvas double tap zooms in around the tap, and the next one returns to fit width', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  const vp = canvas(page);
  await expect.poll(async () => (await view(page)).fitWidth).toBe(true);
  const fit = (await view(page)).zoom;

  await fingerDoubleTap(vp, { x: 400, y: 300 });
  await expect.poll(async () => (await view(page)).zoom).toBeCloseTo(2 * fit, 2);
  expect((await view(page)).fitWidth).toBe(false);
  expect((await lastGesture(page))?.kind).toBe('doubleTap1');

  await fingerDoubleTap(vp, { x: 400, y: 300 });
  await expect.poll(async () => (await view(page)).fitWidth).toBe(true);
  expect((await view(page)).zoom).toBeCloseTo(fit, 3);
});

test('[GEST-1] palm-sized contacts are rejected; fingertips still tap', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  const vp = canvas(page);
  await penLine(page, 300);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await settlePen(page);

  await fingerTap(vp, TWO, { width: 96, height: 104.2 });
  await expect.poll(async () => (await lastGesture(page))?.kind).toBe('palm');
  expect((await lastGesture(page))?.detail).toMatchObject({ reason: 'size' });
  await page.waitForTimeout(400);
  expect(await strokeCount(page)).toBe(1);

  await fingerTap(vp, TWO);
  await expect.poll(() => strokeCount(page)).toBe(0);
});

test('[GEST-1] touches within 300 ms of the pen are locked out; a finger landing just before the pen is replayed as a palm', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  const vp = canvas(page);

  // A 2-finger tap 150 ms after the pen lifts: inside the lockout, so no Undo.
  await pointerSequence(vp, [
    ...penSteps({ x: 200, y: 300 }, { x: 420, y: 300 }, 0),
    { type: 'down', pointerType: 'touch', pointerId: 121, x: 320, y: 460, t: 255 },
    { type: 'down', pointerType: 'touch', pointerId: 122, x: 440, y: 460, t: 256 },
    { type: 'up', pointerType: 'touch', pointerId: 122, x: 440, y: 460, t: 300 },
    { type: 'up', pointerType: 'touch', pointerId: 121, x: 320, y: 460, t: 301 },
  ]);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await expect
    .poll(async () => (await lastGesture(page))?.detail)
    .toMatchObject({
      reason: 'lockout',
    });
  await page.waitForTimeout(400);
  expect(await strokeCount(page)).toBe(1);

  // With Draw with finger on, a finger that lands 20 ms before the pen is held for the 50 ms grazing window, then
  // dropped as the writing hand: only the pen draws.
  await setDevice(page, 'oneFingerMode', 'draw');
  await settlePen(page);
  const pen = penSteps({ x: 200, y: 520 }, { x: 420, y: 520 }, 20);
  await pointerSequence(
    vp,
    [
      { type: 'down', pointerType: 'touch', pointerId: 131, x: 520, y: 640, t: 0 },
      pen[0],
      { type: 'move', pointerType: 'touch', pointerId: 131, x: 560, y: 660, t: 30 },
      ...pen.slice(1, 4),
      { type: 'move', pointerType: 'touch', pointerId: 131, x: 600, y: 680, t: 80 },
      { type: 'up', pointerType: 'touch', pointerId: 131, x: 600, y: 680, t: 90 },
      ...pen.slice(4),
    ].filter((s): s is TimedPointerStep => s !== undefined),
  );
  await expect.poll(() => strokeCount(page)).toBe(2);
  expect((await lastGesture(page))?.detail).toMatchObject({ reason: 'pen', pointerId: 131 });
  await page.waitForTimeout(400);
  expect(await strokeCount(page)).toBe(2);
});

test('[GEST-1] a cancelled pen stroke that starts in a bottom corner is discarded; elsewhere it is kept', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  const vp = canvas(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  // Zoom to 2× fit width around the middle so a page lies under both bottom corners.
  await fingerDoubleTap(vp, { x: box.width / 2, y: box.height / 2 });
  await expect.poll(async () => (await view(page)).fitWidth).toBe(false);
  await settlePen(page);

  const inner = await page.evaluate(() => {
    const w = globalThis as unknown as { innerWidth: number; innerHeight: number };
    return { w: w.innerWidth, h: w.innerHeight };
  });
  // 20 px in from the bottom-right corner of the window, inside the 48 pt corner zone.
  const corner = { x: inner.w - 20 - box.x, y: inner.h - 20 - box.y };
  expect(corner.x).toBeLessThan(box.width);
  expect(corner.y).toBeLessThan(box.height);
  const fromCorner = (dx: number): PenStrokePoint[] =>
    [0, 1, 2, 3, 4].map((i) => ({
      x: corner.x - i * dx,
      y: corner.y - i * 30,
      delayMs: i ? 30 : 0,
    }));

  await drawPenStroke(page, vp, fromCorner(30), { terminal: 'cancel' });
  await page.waitForTimeout(300);
  expect(await strokeCount(page)).toBe(0);

  // The same stroke lifted normally is kept: the corner rule only applies to a cancel.
  await drawPenStroke(page, vp, fromCorner(30));
  await expect.poll(() => strokeCount(page)).toBe(1);

  // A cancel that is neither short (< 80 ms) nor from a corner commits the stroke.
  const middle: PenStrokePoint[] = [0, 1, 2, 3, 4].map((i) => ({
    x: box.width / 2 - 100 + i * 50,
    y: box.height / 2,
    delayMs: i ? 30 : 0,
  }));
  await drawPenStroke(page, vp, middle, { terminal: 'cancel' });
  await expect.poll(() => strokeCount(page)).toBe(2);
});

test('[GEST-1] touches in the 24 pt screen-edge band are ignored in the browser', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  const vp = canvas(page);
  await penLine(page, 300);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await settlePen(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  const innerWidth = await page.evaluate(
    () => (globalThis as unknown as { innerWidth: number }).innerWidth,
  );
  // The canvas spans the window, so these client points are real canvas touches.
  expect(box.x).toBeLessThanOrEqual(0.5);
  expect(box.x + box.width).toBeGreaterThanOrEqual(innerWidth - 0.5);

  await fingerTap(vp, [
    { x: 8 - box.x, y: 420 },
    { x: innerWidth - 8 - box.x, y: 420 },
  ]);
  await expect
    .poll(async () => (await lastGesture(page))?.detail)
    .toMatchObject({
      reason: 'edge',
    });
  await page.waitForTimeout(400);
  expect(await strokeCount(page)).toBe(1);

  // Just inside the band's edge (30 px) the same tap undoes.
  await fingerTap(vp, [
    { x: 30 - box.x, y: 420 },
    { x: innerWidth - 30 - box.x, y: 420 },
  ]);
  await expect.poll(() => strokeCount(page)).toBe(0);
});

test('[GEST-1] trusted CDP touches drive the recogniser (Chromium)', async ({ page }, testInfo) => {
  touchProjects(testInfo);
  test.skip(testInfo.project.name !== 'chromium-landscape', 'CDP touch input is Chromium only');
  await openEditor(page);
  const vp = canvas(page);
  await penLine(page, 300);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await settlePen(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  const cdp = await page.context().newCDPSession(page);
  try {
    const points = TWO.map((p, i) => ({
      x: box.x + p.x,
      y: box.y + p.y,
      id: i,
      radiusX: 8,
      radiusY: 8,
    }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
  await expect.poll(() => strokeCount(page)).toBe(0);
  expect(await lastGesture(page)).toMatchObject({ kind: 'undo2', actionId: 'history.undo' });
});

test('[GEST-1][TXT-1] a 1-finger tap selects at its client point, or inserts a text box with the Text tool', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  const vp = canvas(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  await spyActions(page);

  await touchTap(page, { x: 360, y: 280 });
  await expect
    .poll(async () => (await invocations(page)).map((c) => c.id))
    .toContain('selection.selectAt');
  const select = (await invocations(page)).find((c) => c.id === 'selection.selectAt');
  expect(select?.source).toBe('gesture');
  expect(select?.point?.x).toBeCloseTo(box.x + 360, 0);
  expect(select?.point?.y).toBeCloseTo(box.y + 280, 0);
  expect(await lastGesture(page)).toMatchObject({ kind: 'tap1', actionId: 'selection.selectAt' });

  await selectTextTool(page);
  await clearInvocations(page);
  await touchTap(page, { x: 300, y: 360 });
  await expect(page.locator('.text-layer [contenteditable="true"]')).toBeVisible();
  const insert = (await invocations(page)).find((c) => c.id === 'text.insertAt');
  expect(insert?.source).toBe('gesture');
  expect(insert?.point?.x).toBeCloseTo(box.x + 300, 0);
  expect(insert?.point?.y).toBeCloseTo(box.y + 360, 0);
  expect((await invocations(page)).some((c) => c.id === 'selection.selectAt')).toBe(false);
});

test('[GEST-1][TXT-1] an armed text-box handle owns the next 1-finger tap', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 160, 200);
  await page.keyboard.type('Move me');
  const host = page.locator('.text-layer [data-item-id]');
  await expect(host).toHaveCount(1);
  const before = await host.first().boundingBox();
  if (!before) throw new Error('no box');
  const grip = page.getByRole('button', { name: 'Move text box' });
  await grip.focus();
  await page.keyboard.press('Enter');
  await expect(grip).toHaveAttribute('aria-pressed', 'true');

  await spyActions(page);
  await touchTap(page, { x: 520, y: 460 });
  await expect
    .poll(async () => (await host.first().boundingBox())?.y ?? 0)
    .toBeGreaterThan(before.y + 100);
  await expect(host).toHaveCount(1);
  const ids = (await invocations(page)).map((c) => c.id);
  expect(ids).not.toContain('text.insertAt');
  expect(ids).not.toContain('selection.selectAt');
});

// KNOWN_ISSUES (B5): the unfocused toggle is B5's `ItemKind.onTap`, which B3s's `selection.selectAt` calls for the
// one-finger tap this recogniser reports.
test('[GEST-1][TXT-1] a 1-finger tap toggles a checkbox in an unfocused text box, in one Undo step', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 160, 200);
  await page.keyboard.type('[ ] buy milk');
  await page.keyboard.press('Escape');
  const live = page.locator('.text-layer [contenteditable="true"]');
  await expect(live).toHaveCount(0);
  const checkbox = page.locator('.text-layer [data-text-root] input[role="checkbox"]').first();
  await expect(checkbox).toHaveAttribute('aria-checked', 'false');
  await page
    .getByRole('button', { name: /Ballpoint|Pen/ })
    .first()
    .click();
  const vp = await canvas(page).boundingBox();
  const cb = await checkbox.boundingBox();
  if (!vp || !cb) throw new Error('no canvas or checkbox');

  await spyActions(page);
  await touchTap(page, { x: cb.x + cb.width / 2 - vp.x, y: cb.y + cb.height / 2 - vp.y });
  await expect(checkbox).toHaveAttribute('aria-checked', 'true');
  const select = (await invocations(page)).find((c) => c.id === 'selection.selectAt');
  expect(select?.source).toBe('gesture');
  // The box toggles in place: no edit starts and the finger draws nothing.
  await expect(live).toHaveCount(0);
  expect(await strokeCount(page)).toBe(0);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(checkbox).toHaveAttribute('aria-checked', 'false');
});

test('[GEST-1][TXT-1] over a focused text box one finger passes through, three fingers go to iPadOS and edge touches stay cancelled', async ({
  page,
}, testInfo) => {
  touchProjects(testInfo);
  await openEditor(page);
  await penLine(page, 520);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => strokeCount(page)).toBe(0);
  await selectTextTool(page);
  const editable = await insertBoxAt(page, 160, 200);
  await page.keyboard.type('Focused');
  await expect(editable).toBeFocused();
  const r = await editable.boundingBox();
  if (!r) throw new Error('no editable');
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;

  expect(await touchStartOn(page, 'focused', cx, cy, 1)).toBe('allowed');
  expect(await touchStartOn(page, 'focused', cx, cy, 2)).toBe('prevented');
  expect(await touchStartOn(page, 'focused', cx, cy, 3)).toBe('allowed');
  // ADR-0006 §2 rule 7: an edge touch is cancelled even over a focused box (Safari's tab swipe).
  expect(await touchStartOn(page, 'focused', 8, cy, 1)).toBe('prevented');
  expect(await touchStartOn(page, 'canvas', 400, 500, 1)).toBe('prevented');

  // A 3-finger tap while the box is edited belongs to iPadOS: no Redo.
  await spyActions(page);
  await settlePen(page);
  await fingerTap(canvas(page), THREE);
  await page.waitForTimeout(400);
  expect((await invocations(page)).map((c) => c.id)).not.toContain('history.redo');
  expect(await strokeCount(page)).toBe(0);
  await expect(editable).toBeFocused();
});
