import { openEditor, strokeCount } from './support/editor.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { expect, test, waitForAppReady, type Page, type TestInfo } from './support/test.ts';

/** A short Pencil stroke, in CSS px from the canvas's top-left. */
const STROKE: readonly PenStrokePoint[] = [
  { x: 130, y: 180, pressure: 0.4 },
  { x: 190, y: 200, pressure: 0.6 },
  { x: 260, y: 220, pressure: 0.5 },
];

/** A point the stroke passes through, and one well away from it. */
const ON_STROKE = { x: 190, y: 200 } as const;
const OFF_STROKE = { x: 190, y: 320 } as const;

/** Runs the test only on `projects` (B1b-fix ruling 11). */
function onlyOn(testInfo: TestInfo, projects: readonly string[], reason: string): void {
  test.skip(!projects.includes(testInfo.project.name), reason);
}

interface ProbeHooks {
  probe(x: number, y: number): { readonly top: { readonly layer: string } | null };
}

/** The top painted layer (`wet`, `ink` or `base`) of the editor's canvases at a client point. */
function editorLayerAt(page: Page, point: { x: number; y: number }): Promise<string | null> {
  return page.evaluate(
    ({ x, y }) =>
      (globalThis as unknown as { __nen?: { editor?: ProbeHooks } }).__nen?.editor?.probe(x, y).top
        ?.layer ?? null,
    point,
  );
}

/** The top painted layer of the harness's canvases at a client point. */
function harnessLayerAt(page: Page, point: { x: number; y: number }): Promise<string | null> {
  return page.evaluate(
    ({ x, y }) =>
      (
        globalThis as unknown as { __nen?: { harness?: Partial<ProbeHooks> } }
      ).__nen?.harness?.probe?.(x, y).top?.layer ?? null,
    point,
  );
}

/** Strokes on the harness's current page. */
function harnessStrokeCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (
        globalThis as unknown as { __nen?: { harness?: { strokeIds?: () => string[] } } }
      ).__nen?.harness?.strokeIds?.().length ?? -1,
  );
}

/** `point` (relative to the canvas) in client px. */
async function clientPoint(
  page: Page,
  canvas: string,
  point: { x: number; y: number },
): Promise<{ x: number; y: number }> {
  const box = await page.locator(canvas).first().boundingBox();
  if (!box) throw new Error(`Missing ${canvas}`);
  return { x: box.x + point.x, y: box.y + point.y };
}

test('[INK-1] a short cancelled Pencil contact rolls back even when its pen-down stalls the page', async ({
  page,
}, testInfo) => {
  onlyOn(
    testInfo,
    ['webkit-landscape', 'chromium-landscape'],
    'Pointer checks run on webkit-landscape and chromium-landscape',
  );
  await openEditor(page);
  // A cold canvas or a loaded machine can hold the main thread after the pen lands for longer than the 80 ms
  // short-cancel window. The contact's own event times stay short, as trusted input's do, so it still rolls back.
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      addEventListener(
        type: string,
        listener: () => void,
        options: { readonly capture: boolean; readonly once: boolean },
      ): void;
      performance: { now(): number };
    };
    g.addEventListener(
      'pointerdown',
      () => {
        const until = g.performance.now() + 150;
        while (g.performance.now() < until) {
          // Busy: the page does nothing else meanwhile.
        }
      },
      { capture: true, once: true },
    );
  });
  const viewport = page.locator('.viewport');
  const points = [
    { x: 130, y: 180 },
    { x: 160, y: 195 },
  ];
  await drawPenStroke(page, viewport, points, { terminal: 'cancel' });
  await expect.poll(() => strokeCount(page)).toBe(0);
  await drawPenStroke(page, viewport, points);
  await expect.poll(() => strokeCount(page)).toBe(1);
});

test('[INK-1][SYNC-1] a stroke drawn in one tab shows in the other tab’s open editor, and back', async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, ['chromium-landscape'], 'Two-tab checks run on chromium-landscape');
  const id = await openEditor(page);
  const other = await page.context().newPage();
  const otherErrors: string[] = [];
  other.on('pageerror', (error) => {
    otherErrors.push(`${error.name}: ${error.message}`);
  });
  try {
    await other.goto(`./#/n/${encodeURIComponent(id)}`);
    await waitForAppReady(other);
    await expect(other.locator('.viewport canvas.tile.ink').first()).toBeVisible();
    await other.waitForFunction(() =>
      Boolean((globalThis as unknown as { __nen?: { editor?: unknown } }).__nen?.editor),
    );
    expect(await strokeCount(other)).toBe(0);

    await drawPenStroke(page, page.locator('.viewport'), STROKE);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await expect.poll(() => strokeCount(other)).toBe(1);
    // The other tab paints it where it was drawn: both tabs show the page at the same place.
    const onStroke = await clientPoint(other, '.viewport', ON_STROKE);
    await expect.poll(() => editorLayerAt(other, onStroke)).toBe('ink');

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => strokeCount(page)).toBe(0);
    await expect.poll(() => strokeCount(other)).toBe(0);
    await expect.poll(() => editorLayerAt(other, onStroke)).not.toBe('ink');

    await drawPenStroke(other, other.locator('.viewport'), STROKE);
    await expect.poll(() => strokeCount(other)).toBe(1);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await expect
      .poll(async () => editorLayerAt(page, await clientPoint(page, '.viewport', ON_STROKE)))
      .toBe('ink');
    expect(otherErrors).toEqual([]);
  } finally {
    await other.close();
  }
});

interface RecordedTrace {
  readonly format: string;
  readonly version: number;
  readonly events: readonly {
    readonly kind: string;
    readonly pointerType: string;
    readonly x: number;
    readonly y: number;
  }[];
}

test('[INK-1] a trace recorded on the harness replays into the same stroke', async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, ['chromium-landscape'], 'Harness checks run on chromium-landscape');
  const canvas = '[data-testid="ink-harness-surface"] .viewport';
  await page.goto('./harness.html');
  await waitForAppReady(page);
  await expect(page.locator(canvas)).toBeVisible();
  await page.evaluate(() => {
    const { __nen } = globalThis as unknown as {
      __nen: { harness: { trace?: { start(): void } } };
    };
    if (!__nen.harness.trace) throw new Error('Missing harness trace hooks');
    __nen.harness.trace.start();
  });
  await drawPenStroke(page, page.locator(canvas), STROKE);
  await expect.poll(() => harnessStrokeCount(page)).toBe(1);
  const json = await page.evaluate(() => {
    const { __nen } = globalThis as unknown as {
      __nen: { harness: { trace?: { stop(): unknown } } };
    };
    return JSON.stringify(__nen.harness.trace?.stop() ?? null);
  });
  const trace = JSON.parse(json) as RecordedTrace | null;
  if (!trace) throw new Error('The harness recorded no trace');
  expect(trace.format).toBe('nentrace');
  expect(trace.version).toBe(1);
  expect(trace.events.map((e) => e.kind)).toEqual(['down', 'move', 'move', 'up']);
  expect(new Set(trace.events.map((e) => e.pointerType))).toEqual(new Set(['pen']));
  // Positions are relative to the canvas, so a trace replays on any screen.
  expect(trace.events[0]?.x).toBeCloseTo(130, 0);
  expect(trace.events[0]?.y).toBeCloseTo(180, 0);

  // A fresh notebook: its first page is blank.
  await page.goto('./harness.html?pages=100');
  await waitForAppReady(page);
  await expect(page.locator(canvas)).toBeVisible();
  expect(await harnessStrokeCount(page)).toBe(0);
  const injected = await page.evaluate(async (input) => {
    const { __nen } = globalThis as unknown as {
      __nen: { harness: { trace?: { replay(trace: unknown, paced?: boolean): Promise<number> } } };
    };
    if (!__nen.harness.trace) throw new Error('Missing harness trace hooks');
    return __nen.harness.trace.replay(JSON.parse(input), true);
  }, json);
  expect(injected).toBe(trace.events.length);
  await expect.poll(() => harnessStrokeCount(page)).toBe(1);
  await expect
    .poll(async () => harnessLayerAt(page, await clientPoint(page, canvas, ON_STROKE)))
    .toBe('ink');
  expect(await harnessLayerAt(page, await clientPoint(page, canvas, OFF_STROKE))).not.toBe('ink');
});
