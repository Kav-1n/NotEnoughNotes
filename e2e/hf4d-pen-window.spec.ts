import { openEditor, strokeCount } from './support/editor.ts';
import {
  fingerPinchTimed,
  fingerSequence,
  fingerTap,
  type TimedTouchStep,
  type TouchPoint,
} from './support/fingers.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';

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

interface SelectionSnapshot {
  readonly empty: boolean;
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  } | null;
}

interface NenHooks {
  readonly services: {
    readonly services: {
      readonly actions: {
        invoke: (
          id: string,
          ctx: { readonly source: string; readonly point?: TouchPoint },
        ) => Promise<boolean>;
      };
    };
  };
  readonly editor: {
    snapshot: (topic: string) => unknown;
  };
}

function canvas(page: Page): Locator {
  return page.locator('.viewport');
}

async function view(page: Page): Promise<ViewportSnapshot> {
  return page.evaluate(
    () =>
      (globalThis as unknown as { __nen: NenHooks }).__nen.editor.snapshot(
        'viewport',
      ) as ViewportSnapshot,
  );
}

async function lastGesture(page: Page): Promise<GestureEventView | null> {
  return page.evaluate(
    () =>
      (
        (globalThis as unknown as { __nen: NenHooks }).__nen.editor.snapshot('gesture') as {
          last: GestureEventView | null;
        }
      ).last,
  );
}

async function selectionSnapshot(page: Page): Promise<SelectionSnapshot> {
  return page.evaluate(
    () =>
      (globalThis as unknown as { __nen: NenHooks }).__nen.editor.snapshot(
        'selection',
      ) as SelectionSnapshot,
  );
}

async function penLine(page: Page, y: number): Promise<void> {
  const box = await canvas(page).boundingBox();
  if (!box) throw new Error('no canvas');
  const cx = Math.round(box.width / 2);
  const points: PenStrokePoint[] = [];
  for (let i = 0; i <= 8; i += 1) {
    points.push({ x: cx - 70 + (140 * i) / 8, y, delayMs: i ? 8 : 0 });
  }
  await drawPenStroke(page, canvas(page), points);
}

// HF4d: outside the 1500 ms pen window in Scroll mode, flat fingers up to 112 pt (104.2 pt step) scroll and pinch
// reliably 10x each, while inside the window 104.2 pt is rejected, palm-before-pen rolls back, and relaxed touches
// never trigger undo holds or move selections.
test('[GEST-1] HF4d: 104.2 pt and 93.8->104.2 pt scroll and pinch 10x outside the pen window, strict inside, rollback on pen arrival', async ({
  page,
}) => {
  await openEditor(page, 4);
  const vp = canvas(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  const cx = Math.round(box.width / 2);
  const cy = Math.round(box.height / 2);

  const drag1WithWidths = (
    fromY: number,
    toY: number,
    widths: readonly number[],
  ): TimedTouchStep[] => {
    const firstW = widths[0] ?? 104.2;
    const out: TimedTouchStep[] = [
      { type: 'down', finger: 0, x: cx, y: fromY, t: 0, width: firstW, height: firstW },
    ];
    for (let i = 1; i < widths.length; i += 1) {
      const k = i / (widths.length - 1);
      const w = widths[i] ?? firstW;
      out.push({
        type: 'move',
        finger: 0,
        x: cx,
        y: fromY + (toY - fromY) * k,
        t: i * 18,
        width: w,
        height: w,
      });
    }
    const lastW = widths[widths.length - 1] ?? firstW;
    out.push({
      type: 'up',
      finger: 0,
      x: cx,
      y: toY,
      t: widths.length * 18,
      width: lastW,
      height: lastW,
    });
    return out;
  };

  // 1. One-finger scroll x10 landing at 104.2 pt (no pen seen -> outside pen window).
  for (let i = 0; i < 10; i += 1) {
    const down = i % 2 === 0;
    const before = (await view(page)).topPt;
    await fingerSequence(
      vp,
      drag1WithWidths(
        down ? cy + 120 : cy - 120,
        down ? cy - 120 : cy + 120,
        [104.2, 104.2, 104.2, 104.2],
      ),
      { basePointerId: 100 + i * 2 },
    );
    if (down) {
      await expect.poll(async () => (await view(page)).topPt).toBeGreaterThan(before + 40);
    } else {
      await expect.poll(async () => (await view(page)).topPt).toBeLessThan(before - 40);
    }
    expect((await lastGesture(page))?.kind).not.toBe('palm');
  }

  // 2. One-finger scroll x10 stepping 93.8 -> 104.2 pt.
  for (let i = 0; i < 10; i += 1) {
    const down = i % 2 === 0;
    const before = (await view(page)).topPt;
    await fingerSequence(
      vp,
      drag1WithWidths(
        down ? cy + 120 : cy - 120,
        down ? cy - 120 : cy + 120,
        [93.8, 93.8, 104.2, 104.2],
      ),
      { basePointerId: 150 + i * 2 },
    );
    if (down) {
      await expect.poll(async () => (await view(page)).topPt).toBeGreaterThan(before + 40);
    } else {
      await expect.poll(async () => (await view(page)).topPt).toBeLessThan(before - 40);
    }
    expect((await lastGesture(page))?.kind).not.toBe('palm');
  }

  // 3. Two-finger pinch x10 landing at 104.2 pt.
  for (let i = 0; i < 10; i += 1) {
    const zoomIn = i % 2 === 0;
    const before = (await view(page)).zoom;
    await fingerPinchTimed(vp, {
      center: { x: cx, y: cy },
      startDistance: zoomIn ? 160 : 320,
      endDistance: zoomIn ? 320 : 160,
      steps: 4,
      stepMs: 18,
      widths: [104.2, 104.2, 104.2, 104.2, 104.2],
      basePointerId: 200 + i * 4,
    });
    if (zoomIn) {
      await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(before * 1.15);
    } else {
      await expect.poll(async () => (await view(page)).zoom).toBeLessThan(before * 0.85);
    }
    expect((await lastGesture(page))?.kind).not.toBe('palm');
  }

  // 4. Two-finger pinch x10 stepping 93.8 -> 104.2 pt.
  for (let i = 0; i < 10; i += 1) {
    const zoomIn = i % 2 === 0;
    const before = (await view(page)).zoom;
    await fingerPinchTimed(vp, {
      center: { x: cx, y: cy },
      startDistance: zoomIn ? 160 : 320,
      endDistance: zoomIn ? 320 : 160,
      steps: 4,
      stepMs: 18,
      widths: [93.8, 93.8, 104.2, 104.2, 104.2],
      basePointerId: 250 + i * 4,
    });
    if (zoomIn) {
      await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(before * 1.15);
    } else {
      await expect.poll(async () => (await view(page)).zoom).toBeLessThan(before * 0.85);
    }
    expect((await lastGesture(page))?.kind).not.toBe('palm');
  }

  // 5. After a pen stroke, a 104.2 pt landing inside the 1500 ms pen window is rejected as a size palm.
  // T14q (docs/notes/T14t.md, fix round 1): steps 1-4 leave the camera wherever the flings carried it, maybe still
  // gliding. A pen line at a fixed y could then land in the 24 pt gap between pages (no page: the stroke is dropped),
  // or on a page below the one at the top of the viewport, which `strokeCount` does not count. Either way it read 0.
  // So first scroll to the top with one large wheel step: it cancels any momentum (`camera.ts` panBy) and puts page 1,
  // the current page, under `cy - 60`. (Earlier touches are applied by now: step 4 waited for its last zoom. A wheel sent
  // while the palm shield still holds a touch, up to `grazingMs`, would run before that touch's fling.)
  // `snapshot('viewport')` follows 120 ms after the camera, hence the poll.
  await vp.evaluate((el) => {
    const g = globalThis as unknown as {
      WheelEvent: new (type: string, init: Record<string, unknown>) => unknown;
    };
    (el as unknown as { dispatchEvent: (ev: unknown) => boolean }).dispatchEvent(
      new g.WheelEvent('wheel', { deltaY: -1_000_000, bubbles: true, cancelable: true }),
    );
  });
  await expect.poll(async () => (await view(page)).topPt).toBe(0);
  await penLine(page, cy - 60);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await page.waitForTimeout(400); // past 300 ms lockout, inside 1500 ms pen window
  const topInWindow = (await view(page)).topPt;
  await fingerSequence(vp, drag1WithWidths(cy + 100, cy - 100, [104.2, 104.2, 104.2]), {
    basePointerId: 350,
  });
  await expect.poll(async () => (await lastGesture(page))?.kind).toBe('palm');
  expect((await lastGesture(page))?.detail).toMatchObject({ reason: 'size' });
  expect((await view(page)).topPt).toBeCloseTo(topInWindow, 1);

  // 6. Wait past the 1500 ms pen window, then palm-before-pen rolls back camera when pen lands within penArrivalMs.
  await page.waitForTimeout(1600);
  const topBeforeRollback = (await view(page)).topPt;
  await vp.evaluate(
    async (el, p: { left: number; top: number; cx: number; cy: number }) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
      };
      const targetEl = el as unknown as { dispatchEvent: (ev: unknown) => boolean };
      const fire = (
        type: string,
        pointerType: 'touch' | 'pen',
        pointerId: number,
        x: number,
        y: number,
        size: number,
      ) => {
        const pressed = type !== 'pointerup';
        targetEl.dispatchEvent(
          new g.PointerEvent(type, {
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
          }),
        );
      };
      const wait = (ms: number) =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, ms);
        });
      fire('pointerdown', 'touch', 400, p.cx, p.cy + 120, 104.2);
      await wait(70); // past 50 ms grazing buffer
      fire('pointermove', 'touch', 400, p.cx, p.cy + 80, 104.2);
      fire('pointermove', 'touch', 400, p.cx, p.cy - 40, 104.2);
      await wait(120); // still well inside 750 ms penArrivalMs
      fire('pointerdown', 'pen', 401, p.cx - 40, p.cy, 0.5);
      await wait(20);
      fire('pointerup', 'pen', 401, p.cx - 40, p.cy, 0.5);
      fire('pointerup', 'touch', 400, p.cx, p.cy - 40, 104.2);
    },
    { left: box.x, top: box.y, cx, cy },
  );
  await expect.poll(async () => (await lastGesture(page))?.kind).toBe('palm');
  expect((await lastGesture(page))?.detail).toMatchObject({ reason: 'pen' });
  await expect
    .poll(async () => Math.abs((await view(page)).topPt - topBeforeRollback))
    .toBeLessThan(2);
});

test('[GEST-1] HF4d: outside pen window, 104.2 pt 2-finger hold leaves history unchanged and 104.2 pt touch on selection leaves it in place', async ({
  page,
}) => {
  await openEditor(page, 2);
  const vp = canvas(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no canvas');
  const cx = Math.round(box.width / 2);
  const cy = Math.round(box.height / 2);

  // Draw two pen strokes, then wait > 1.5 s so the pen window is closed.
  await penLine(page, cy - 40);
  await penLine(page, cy + 40);
  await expect.poll(() => strokeCount(page)).toBe(2);
  await page.waitForTimeout(1650);

  // 1. Two-finger hold with 104.2 pt contacts for 800 ms leaves history unchanged (no undo).
  await vp.evaluate(
    async (el, p: { left: number; top: number; cx: number; cy: number }) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
      };
      const targetEl = el as unknown as { dispatchEvent: (ev: unknown) => boolean };
      const fire = (type: string, pointerId: number, x: number, y: number, isPrimary: boolean) => {
        const pressed = type !== 'pointerup';
        targetEl.dispatchEvent(
          new g.PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId,
            pointerType: 'touch',
            isPrimary,
            clientX: p.left + x,
            clientY: p.top + y,
            width: 104.2,
            height: 104.2,
            pressure: pressed ? 0.5 : 0,
            button: 0,
            buttons: pressed ? 1 : 0,
          }),
        );
      };
      fire('pointerdown', 501, p.cx - 60, p.cy, true);
      fire('pointerdown', 502, p.cx + 60, p.cy, false);
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 800);
      });
      fire('pointerup', 501, p.cx - 60, p.cy, true);
      fire('pointerup', 502, p.cx + 60, p.cy, false);
    },
    { left: box.x, top: box.y, cx, cy },
  );
  await page.waitForTimeout(150);
  expect(await strokeCount(page)).toBe(2);
  expect((await lastGesture(page))?.kind).not.toBe('undo2');

  // 2. Tap the first stroke with a normal fingertip to select it, then drag inside the selection with a 104.2 pt touch:
  // rejected as a size palm, leaving selection bounds and camera unchanged.
  await fingerTap(vp, [{ x: cx, y: cy - 40 }], { basePointerId: 515 });
  await expect.poll(async () => (await selectionSnapshot(page)).empty).toBe(false);
  const selBefore = await selectionSnapshot(page);
  expect(selBefore.bounds).not.toBeNull();
  const topBefore = (await view(page)).topPt;

  await fingerSequence(
    vp,
    [
      { type: 'down', finger: 0, x: cx, y: cy - 40, t: 0, width: 104.2, height: 104.2 },
      { type: 'move', finger: 0, x: cx + 90, y: cy - 100, t: 40, width: 104.2, height: 104.2 },
      { type: 'move', finger: 0, x: cx + 140, y: cy - 140, t: 80, width: 104.2, height: 104.2 },
      { type: 'up', finger: 0, x: cx + 140, y: cy - 140, t: 100, width: 104.2, height: 104.2 },
    ],
    { basePointerId: 520 },
  );
  await expect.poll(async () => (await lastGesture(page))?.kind).toBe('palm');
  expect((await lastGesture(page))?.detail).toMatchObject({ reason: 'size' });
  expect((await selectionSnapshot(page)).bounds).toEqual(selBefore.bounds);
  expect((await view(page)).topPt).toBeCloseTo(topBefore, 1);
});
