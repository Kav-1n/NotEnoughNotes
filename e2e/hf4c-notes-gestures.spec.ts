import { openEditor, openNotebook, strokeCount } from './support/editor.ts';
import {
  fingerPinchTimed,
  fingerSequence,
  pointerSequence,
  type TimedTouchStep,
  type TouchPoint,
} from './support/fingers.ts';
import { expectImageCount, imageItems, insertViaPicker, makeImage } from './support/images.ts';
import { pageClientBox, ptToClient } from './support/pdf.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { insertBoxAt, selectTextTool } from './support/text.ts';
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

interface SpyWindow {
  readonly __nen: {
    readonly services: {
      readonly services: {
        readonly actions: {
          invoke: (
            id: string,
            ctx: { source: string; point?: TouchPoint },
            args?: unknown,
          ) => Promise<boolean>;
        };
        readonly device: {
          set: (key: string, value: unknown) => Promise<void>;
        };
      };
    };
    readonly editor: {
      snapshot: (topic: string) => unknown;
    };
  };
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

async function invoke(page: Page, id: string): Promise<void> {
  await page.evaluate(
    (actionId) =>
      (globalThis as unknown as SpyWindow).__nen.services.services.actions.invoke(actionId, {
        source: 'menu',
      }),
    id,
  );
}

async function penLine(page: Page, y: number, x0 = 200, x1 = 380): Promise<void> {
  const pts: PenStrokePoint[] = [];
  for (let i = 0; i <= 6; i += 1) pts.push({ x: x0 + ((x1 - x0) * i) / 6, y, delayMs: i ? 8 : 0 });
  await drawPenStroke(page, canvas(page), pts);
}

function tap3Seq(x: number, y: number, w0: number, w1: number, w2: number): TimedTouchStep[] {
  return [
    { type: 'down', finger: 0, x: x - 60, y, t: 0, width: w0, height: w0 },
    { type: 'down', finger: 1, x, y, t: 5, width: w1, height: w1 },
    { type: 'down', finger: 2, x: x + 60, y, t: 10, width: w2, height: w2 },
    { type: 'up', finger: 0, x: x - 60, y, t: 40, width: w0, height: w0 },
    { type: 'up', finger: 1, x, y, t: 42, width: w1, height: w1 },
    { type: 'up', finger: 2, x: x + 60, y, t: 44, width: w2, height: w2 },
  ];
}

test('[GEST-1] HF4c rank 3 & 5: down-rejected finger and held pointercancel do not invert taps or scroll, while resting palm > 75 ms allows pinch', async ({
  page,
}) => {
  await openEditor(page, 3);
  const vp = canvas(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no viewport box');
  const cx = Math.round(box.width / 2);
  const cy = Math.round(box.height / 2);

  await penLine(page, cy - 60);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await page.waitForTimeout(400);

  // Rank 3 (Finding 5): 3-finger tap with one 93.8 pt finger must NOT invert into undo2.
  await fingerSequence(vp, tap3Seq(cx, cy, 62.5, 72.9, 93.8), { basePointerId: 500 });
  await page.waitForTimeout(200);
  expect(await strokeCount(page)).toBe(1);
  expect((await lastGesture(page))?.kind).not.toBe('undo2');

  // Rank 3: pinch with a 93.8 pt thumb must NOT become a 1-finger scroll.
  const top0 = (await view(page)).topPt;
  await pointerSequence(vp, [
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 520,
      x: cx - 60,
      y: cy + 80,
      t: 0,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 521,
      x: cx + 60,
      y: cy + 80,
      t: 4,
      width: 93.8,
      height: 93.8,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 520,
      x: cx - 60,
      y: cy - 80,
      t: 60,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 521,
      x: cx + 60,
      y: cy - 80,
      t: 62,
      width: 93.8,
      height: 93.8,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 520,
      x: cx - 60,
      y: cy - 80,
      t: 180,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 521,
      x: cx + 60,
      y: cy - 80,
      t: 182,
      width: 93.8,
      height: 93.8,
    },
  ]);
  await page.waitForTimeout(220);
  expect((await view(page)).topPt).toBeCloseTo(top0, 1);

  // Rank 5: held pointercancel on 1 finger of a 3-finger tap must NOT invert into undo2.
  await pointerSequence(vp, [
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 540,
      x: cx - 60,
      y: cy,
      t: 0,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 541,
      x: cx,
      y: cy,
      t: 4,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 542,
      x: cx + 60,
      y: cy,
      t: 8,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'cancel',
      pointerType: 'touch',
      pointerId: 542,
      x: cx + 60,
      y: cy,
      t: 20,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 540,
      x: cx - 60,
      y: cy,
      t: 40,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 541,
      x: cx,
      y: cy,
      t: 42,
      width: 62.5,
      height: 62.5,
    },
  ]);
  await page.waitForTimeout(200);
  expect(await strokeCount(page)).toBe(1);
  expect((await lastGesture(page))?.kind).not.toBe('undo2');

  // Rank 3 guard: a 114.6 pt palm (> 112 pt relaxed cap, HF4d) resting > 75 ms BEFORE a pinch never cancels the pinch.
  const z0 = (await view(page)).zoom;
  await pointerSequence(vp, [
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 560,
      x: cx + 180,
      y: cy + 100,
      t: 0,
      width: 114.6,
      height: 114.6,
    },
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 561,
      x: cx - 70,
      y: cy,
      t: 100,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 562,
      x: cx + 70,
      y: cy,
      t: 102,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 561,
      x: cx - 120,
      y: cy,
      t: 130,
      width: 72.9,
      height: 72.9,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 562,
      x: cx + 120,
      y: cy,
      t: 131,
      width: 72.9,
      height: 72.9,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 561,
      x: cx - 170,
      y: cy,
      t: 160,
      width: 72.9,
      height: 72.9,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 562,
      x: cx + 170,
      y: cy,
      t: 161,
      width: 72.9,
      height: 72.9,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 561,
      x: cx - 170,
      y: cy,
      t: 280,
      width: 72.9,
      height: 72.9,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 562,
      x: cx + 170,
      y: cy,
      t: 281,
      width: 72.9,
      height: 72.9,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 560,
      x: cx + 180,
      y: cy + 100,
      t: 320,
      width: 114.6,
      height: 114.6,
    },
  ]);
  await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(z0 * 1.15);
});

test('[GEST-1][TXT-1] HF4c rank 4: 2-finger pinch on a focused text box zooms without disturbing caret or selection', async ({
  page,
}) => {
  await openEditor(page, 2);
  const vp = canvas(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no viewport box');
  const cx = Math.round(box.width / 2);
  const cy = Math.round(box.height / 2);

  await selectTextTool(page);
  const editable = await insertBoxAt(page, cx, cy);
  await editable.pressSequentially('Pinch over focused text');
  const edBox = await editable.boundingBox();
  if (!edBox) throw new Error('no editable box');

  // Record DOM selection (caret offset & collapsed state) before the pinch.
  const readSelection = () =>
    page.evaluate(() => {
      interface DomSelection {
        readonly isCollapsed: boolean;
        readonly anchorOffset: number;
        readonly focusOffset: number;
        toString(): string;
      }
      const sel = (globalThis as unknown as { getSelection(): DomSelection | null }).getSelection();
      return {
        isCollapsed: sel?.isCollapsed ?? null,
        anchorOffset: sel?.anchorOffset ?? null,
        focusOffset: sel?.focusOffset ?? null,
        text: sel?.toString() ?? '',
      };
    });
  const selBefore = await readSelection();

  // 1-finger tap inside focused text box stays native (no camera movement).
  const z0 = (await view(page)).zoom;
  const top0 = (await view(page)).topPt;
  await pointerSequence(editable, [
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 601,
      x: edBox.width / 2,
      y: edBox.height / 2,
      t: 0,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 601,
      x: edBox.width / 2 + 24,
      y: edBox.height / 2,
      t: 20,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 601,
      x: edBox.width / 2 + 24,
      y: edBox.height / 2,
      t: 50,
      width: 62.5,
      height: 62.5,
    },
  ]);
  await page.waitForTimeout(180);
  expect((await view(page)).topPt).toBeCloseTo(top0, 1);
  expect((await view(page)).zoom).toBeCloseTo(z0, 3);

  // 2-finger pinch starting inside the focused text box with a pre-moved finger 1 zooms without changing
  // caret/selection (HF4c rank 4, fix round 1 findings 4 & 7).
  const f1x0 = Math.max(8, edBox.width / 2 - 60);
  const f1x1 = Math.min(edBox.width - 8, f1x0 + 40);
  const f2x0 = Math.min(edBox.width - 8, f1x1 + 50);
  const fy = edBox.height / 2;
  await pointerSequence(editable, [
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 610,
      x: f1x0,
      y: fy,
      t: 0,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 610,
      x: f1x1,
      y: fy,
      t: 16,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 611,
      x: f2x0,
      y: fy,
      t: 32,
      width: 72.9,
      height: 72.9,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 610,
      x: f1x1 - 20,
      y: fy,
      t: 96,
      width: 72.9,
      height: 72.9,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 611,
      x: f2x0 + 30,
      y: fy,
      t: 98,
      width: 83.4,
      height: 83.4,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 610,
      x: f1x1 - 45,
      y: fy,
      t: 114,
      width: 83.4,
      height: 83.4,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 611,
      x: f2x0 + 65,
      y: fy,
      t: 116,
      width: 83.4,
      height: 83.4,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 610,
      x: f1x1 - 70,
      y: fy,
      t: 132,
      width: 83.4,
      height: 83.4,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 611,
      x: f2x0 + 100,
      y: fy,
      t: 134,
      width: 83.4,
      height: 83.4,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 610,
      x: f1x1 - 70,
      y: fy,
      t: 160,
      width: 83.4,
      height: 83.4,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 611,
      x: f2x0 + 100,
      y: fy,
      t: 162,
      width: 83.4,
      height: 83.4,
    },
  ]);
  await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(z0 * 1.15);
  expect(await readSelection()).toEqual(selBefore);

  await invoke(page, 'tool.select:ballpoint');
});

test('[GEST-1] HF4c rank 6: staggered 2-finger tap (60 ms stagger) fires undo2 instead of tap1', async ({
  page,
}) => {
  // Install Playwright fake clock before page load so we can pause and step the stagger deterministically
  // without real setTimeout lateness under CPU load (HF4c finding 7).
  await page.clock.install();
  await openEditor(page, 2);
  const vp = canvas(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no viewport box');
  const cx = Math.round(box.width / 2);
  const cy = Math.round(box.height / 2);

  await penLine(page, cy - 60);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await page.waitForTimeout(400);

  const dispatchAt = (type: string, id: number, px: number, py: number, primary: boolean) =>
    vp.evaluate(
      (el, arg) => {
        const g = globalThis as unknown as {
          PointerEvent: new (type: string, init?: Record<string, unknown>) => object;
          performance: { now(): number };
        };
        const targetEl = el as unknown as { dispatchEvent: (ev: unknown) => boolean };
        const ev = new g.PointerEvent(arg.type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: arg.id,
          pointerType: 'touch',
          isPrimary: arg.primary,
          clientX: arg.px,
          clientY: arg.py,
          width: 62.5,
          height: 62.5,
          pressure: arg.type === 'pointerup' ? 0 : 0.5,
          button: 0,
          buttons: arg.type === 'pointerup' ? 0 : 1,
        });
        Object.defineProperty(ev, 'timeStamp', { value: g.performance.now() });
        targetEl.dispatchEvent(ev);
      },
      { type, id, px, py, primary },
    );

  // Pause clock and step exact intervals: finger 1 down at 0, finger 2 down at 60,
  // finger 1 up at 85 (before finger 2's grazing buffer ends at 110), finger 2 up at 120.
  const seenGestures: string[] = [];
  let lastSeq = await page.evaluate(
    () =>
      (
        (globalThis as unknown as SpyWindow).__nen.editor.snapshot('gesture') as {
          readonly seq?: number;
        }
      ).seq ?? 0,
  );
  const recordGesture = async (): Promise<void> => {
    const snap = await page.evaluate(
      () =>
        (globalThis as unknown as SpyWindow).__nen.editor.snapshot('gesture') as {
          readonly seq?: number;
          readonly last: GestureEventView | null;
        },
    );
    const seq = snap.seq ?? 0;
    if (seq !== lastSeq && snap.last !== null) {
      lastSeq = seq;
      seenGestures.push(`${String(seq)}:${snap.last.kind}`);
    }
  };

  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 500);
  await dispatchAt('pointerdown', 701, box.x + cx - 45, box.y + cy, true);
  await page.clock.runFor(60);
  await recordGesture();
  await dispatchAt('pointerdown', 702, box.x + cx + 45, box.y + cy, false);
  await page.clock.runFor(25);
  await recordGesture();
  await dispatchAt('pointerup', 701, box.x + cx - 45, box.y + cy, true);
  await page.clock.runFor(35);
  await recordGesture();
  await dispatchAt('pointerup', 702, box.x + cx + 45, box.y + cy, false);
  for (let step = 0; step < 10; step += 1) {
    await page.clock.runFor(25);
    await recordGesture();
  }
  await page.clock.resume();

  await expect
    .poll(() => strokeCount(page), {
      message: `expected undo2 to remove stroke; gestures seen: [${seenGestures.join(', ')}]`,
    })
    .toBe(0);
  expect((await lastGesture(page))?.kind, `gestures seen: [${seenGestures.join(', ')}]`).toBe(
    'undo2',
  );
});

test('[GEST-1] HF4c finding 7: 2-finger pinch across the gap between two pages zooms cleanly', async ({
  page,
}) => {
  await openEditor(page, 2);
  const vp = canvas(page);
  const box = await vp.boundingBox();
  if (!box) throw new Error('no viewport box');
  // Scroll down so the gap between page 1 and page 2 sits near the middle of the viewport.
  const cx = Math.round(box.width / 2);
  await pointerSequence(vp, [
    {
      type: 'down',
      pointerType: 'touch',
      pointerId: 750,
      x: cx,
      y: box.height * 0.85,
      t: 0,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 750,
      x: cx,
      y: box.height * 0.15,
      t: 80,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'move',
      pointerType: 'touch',
      pointerId: 750,
      x: cx,
      y: box.height * 0.05,
      t: 140,
      width: 62.5,
      height: 62.5,
    },
    {
      type: 'up',
      pointerType: 'touch',
      pointerId: 750,
      x: cx,
      y: box.height * 0.05,
      t: 160,
      width: 62.5,
      height: 62.5,
    },
  ]);
  await page.waitForTimeout(300);
  const z0 = (await view(page)).zoom;
  await fingerPinchTimed(vp, {
    center: { x: cx, y: Math.round(box.height / 2) },
    startDistance: 60,
    endDistance: 200,
    steps: 5,
    stepMs: 16,
    restMs: 100,
    widths: [62.5, 72.9, 83.4],
    basePointerId: 760,
  });
  await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(z0 * 1.15);
});

test('[GEST-1] HF4c finding 20: 2-finger pinch inside an unselected image zooms cleanly', async ({
  page,
}) => {
  const { pageIds } = await openNotebook(page, 1);
  const pageId = pageIds[0];
  if (pageId === undefined) throw new Error('no page id');
  await insertViaPicker(page, [await makeImage(page)]);
  await expectImageCount(page, 1);
  await invokeAction(page, 'selection.clear');
  await expect.poll(async () => (await selectionSnapshot(page)).itemIds).toEqual([]);

  const before = (await imageItems(page))[0];
  if (before === undefined) throw new Error('no image item');
  const vp = canvas(page);
  const vpBox = await vp.boundingBox();
  if (!vpBox) throw new Error('no viewport box');
  const pgBox = await pageClientBox(page, pageId);
  if (pgBox === null) throw new Error('no page box');

  const PAGE_PT = { w: 595.28, h: 841.89 } as const;
  const centerClient = ptToClient(
    pgBox,
    PAGE_PT,
    before.frame.x + before.frame.w / 2,
    before.frame.y + before.frame.h / 2,
  );
  const imgClientW = (before.frame.w * pgBox.width) / PAGE_PT.w;
  const startDistance = Math.min(60, Math.floor(imgClientW * 0.5));
  expect(startDistance).toBeGreaterThanOrEqual(20);
  const centerInVp = { x: centerClient.x - vpBox.x, y: centerClient.y - vpBox.y };

  const strokes0 = await strokeCount(page);
  const z0 = (await view(page)).zoom;
  await fingerPinchTimed(vp, {
    center: centerInVp,
    startDistance,
    endDistance: Math.max(startDistance + 80, 180),
    steps: 5,
    stepMs: 16,
    restMs: 100,
    widths: [62.5, 72.9, 83.4],
    basePointerId: 770,
  });
  await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(z0 * 1.15);
  const after = (await imageItems(page))[0];
  expect(after?.frame).toEqual(before.frame);
  expect(await strokeCount(page)).toBe(strokes0);
});
