import { fingerDrag, fingerHold, fingerPinch, fingerTap, palmContact } from './support/fingers.ts';
import { drawPenStroke } from './support/pen.ts';
import { expect, test, type Page } from './support/test.ts';

interface RecordedSample {
  readonly type: string;
  readonly pointerId: number;
  readonly pointerType: string;
  readonly isPrimary: boolean;
  readonly isTrusted: boolean;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly width: number;
  readonly height: number;
}

async function readHarnessEvents(page: Page): Promise<RecordedSample[]> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: { harness?: { events: RecordedSample[] } };
    };
    return [...(g.__nen?.harness?.events ?? [])];
  });
}

async function clearHarnessEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: { harness?: { clearEvents: () => void } };
    };
    g.__nen?.harness?.clearEvents();
  });
}

test('[APP-1] synthetic pen and multi-finger helpers record pointer events on harness', async ({
  page,
}) => {
  await page.goto('./harness.html');
  await page.evaluate(async () => {
    const g = globalThis as unknown as { __nen?: { ready: Promise<void> } };
    await g.__nen?.ready;
  });

  const surface = page.getByTestId('ink-harness-surface');
  await expect(surface).toBeVisible();

  const touchAction = await surface.evaluate((el) => {
    const g = globalThis as unknown as {
      getComputedStyle: (target: unknown) => { touchAction: string };
    };
    return g.getComputedStyle(el).touchAction;
  });
  expect(touchAction).toBe('none');

  // 1. Synthetic Apple Pencil stroke with pressure, tilt, twist, coalesced & predicted samples
  await drawPenStroke(
    page,
    surface,
    [
      {
        x: 120,
        y: 140,
        pressure: 0.35,
        tiltX: 14,
        tiltY: -8,
        twist: 30,
        altitudeAngle: 1.0,
        azimuthAngle: 0.7,
      },
      {
        x: 180,
        y: 165,
        pressure: 0.72,
        tiltX: 16,
        tiltY: -10,
        twist: 32,
        altitudeAngle: 0.95,
        azimuthAngle: 0.75,
        coalesced: [
          { x: 140, y: 148, pressure: 0.5 },
          { x: 160, y: 156, pressure: 0.62 },
        ],
        predicted: [{ x: 195, y: 172, pressure: 0.7 }],
      },
      { x: 240, y: 190, pressure: 0.4, tiltX: 12, tiltY: -6, twist: 35 },
    ],
    { mode: 'synthetic', pointerId: 55 },
  );

  const penEvents = await readHarnessEvents(page);
  const penDown = penEvents.find((e) => e.type === 'pointerdown');
  const penMoves = penEvents.filter((e) => e.type === 'pointermove');
  const penUp = penEvents.find((e) => e.type === 'pointerup');

  expect(penDown?.pointerType).toBe('pen');
  expect(penDown?.pointerId).toBe(55);
  expect(penDown?.pressure).toBeCloseTo(0.35, 2);
  expect(penDown?.tiltX).toBe(14);
  expect(penDown?.twist).toBe(30);
  expect(penMoves.length).toBe(2);
  expect(penMoves[0]?.pressure).toBeCloseTo(0.72, 2);
  expect(penUp?.pointerType).toBe('pen');

  // 2. Multi-finger touch gestures (2-finger tap, 1-finger hold, 2-finger drag, pinch, and palm contact)
  await clearHarnessEvents(page);
  await fingerTap(surface, [
    { x: 200, y: 200 },
    { x: 260, y: 200 },
  ]);
  const tapEvents = await readHarnessEvents(page);
  expect(
    tapEvents.filter((e) => e.type === 'pointerdown' && e.pointerType === 'touch'),
  ).toHaveLength(2);
  expect(tapEvents.some((e) => e.isPrimary)).toBe(true);
  expect(tapEvents.some((e) => !e.isPrimary)).toBe(true);

  await clearHarnessEvents(page);
  await fingerHold(surface, [{ x: 300, y: 300 }], 25);
  await fingerDrag(
    surface,
    [
      { x: 320, y: 320 },
      { x: 370, y: 320 },
    ],
    { x: 40, y: -30 },
    { steps: 3 },
  );
  await fingerPinch(surface, {
    center: { x: 400, y: 350 },
    startDistance: 80,
    endDistance: 160,
    steps: 3,
  });
  await palmContact(surface, { x: 500, y: 500 });

  const touchEvents = await readHarnessEvents(page);
  const palmDown = touchEvents.find((e) => e.type === 'pointerdown' && e.width >= 60);
  expect(palmDown).toBeDefined();
  expect(palmDown?.pointerType).toBe('touch');
  expect(palmDown?.height).toBeGreaterThanOrEqual(80);
});

test('[APP-1] trusted CDP pen helper dispatches isTrusted pen events in Chromium', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Trusted CDP Input.dispatchMouseEvent pen mode is Chromium-only (ADR-0007 §5).',
  );

  await page.goto('./harness.html');
  await page.evaluate(async () => {
    const g = globalThis as unknown as { __nen?: { ready: Promise<void> } };
    await g.__nen?.ready;
  });

  const surface = page.getByTestId('ink-harness-surface');
  await expect(surface).toBeVisible();

  await drawPenStroke(
    page,
    surface,
    [
      { x: 150, y: 150, pressure: 0.45, tiltX: 20, tiltY: -15, twist: 60 },
      { x: 220, y: 195, pressure: 0.8, tiltX: 22, tiltY: -12, twist: 62 },
      { x: 290, y: 230, pressure: 0.3, tiltX: 18, tiltY: -10, twist: 64 },
    ],
    { mode: 'trusted' },
  );

  const events = await readHarnessEvents(page);
  const down = events.find((e) => e.type === 'pointerdown');
  const move = events.find((e) => e.type === 'pointermove');
  const up = events.find((e) => e.type === 'pointerup');

  expect(down?.pointerType).toBe('pen');
  expect(down?.isTrusted).toBe(true);
  expect(down?.pressure).toBeCloseTo(0.45, 1);
  expect(move?.pointerType).toBe('pen');
  expect(move?.isTrusted).toBe(true);
  expect(up?.pointerType).toBe('pen');
  expect(up?.isTrusted).toBe(true);
});
