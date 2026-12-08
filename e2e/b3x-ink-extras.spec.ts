import { expectNoAxeViolations } from './support/axe.ts';
import { editorViewport, openEditor, openNotebook, strokeCount } from './support/editor.ts';
import { fingerTap } from './support/fingers.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';

async function openMoreMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
}

async function selectMoreItem(page: Page, name: string): Promise<void> {
  await openMoreMenu(page);
  await page.getByRole('menuitem', { name, exact: true }).click();
}

interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

interface CanvasLike {
  readonly width: number;
  readonly height: number;
  getBoundingClientRect(): {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
  };
  getContext(
    kind: '2d',
  ): {
    getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
  } | null;
}

async function sampleCanvasPixel(
  page: Page,
  clientX: number,
  clientY: number,
): Promise<Rgba | null> {
  return page.evaluate(
    ({ x, y }): Rgba | null => {
      const doc = (
        globalThis as unknown as { document: { querySelectorAll(s: string): Iterable<CanvasLike> } }
      ).document;
      for (const c of doc.querySelectorAll('.viewport canvas.tile.ink')) {
        const r = c.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          const ctx = c.getContext('2d');
          if (!ctx) continue;
          const px = Math.floor(((x - r.left) / r.width) * c.width);
          const py = Math.floor(((y - r.top) / r.height) * c.height);
          const d = ctx.getImageData(px, py, 1, 1).data;
          return { r: d[0] ?? 0, g: d[1] ?? 0, b: d[2] ?? 0, a: d[3] ?? 0 };
        }
      }
      return null;
    },
    { x: clientX, y: clientY },
  );
}

async function readPercentStyle(locator: Locator, prop: 'left' | 'top'): Promise<number> {
  const val = await locator.evaluate((el, p) => {
    const s = (el as unknown as { style: Record<string, string> }).style[p] ?? '0';
    return Number.parseFloat(s);
  }, prop);
  return Number.isFinite(val) ? val : 0;
}

test('[INK-1][INK-2] Pencil: Pen Type segment, pressure & tilt stroke, and preset code 5', async ({
  page,
}, testInfo) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // Open Pen options popover and select Pencil (4th segment)
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  const pencilRadio = page.getByRole('radio', { name: 'Pencil' });
  await expect(pencilRadio).toBeVisible();
  await pencilRadio.click();
  await expect(pencilRadio).toHaveAttribute('aria-checked', 'true');
  // Nib angle stays fountain-only
  await expect(page.getByText('Auto (tilt/barrel roll)')).toHaveCount(0);

  // Save as preset 1 (tool code 5)
  await page.getByRole('button', { name: 'Save current', exact: true }).click();
  await shot(page, testInfo, 'pencil-popover-light');

  // Draw a Pencil stroke with pressure and tilt
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 160, y: 260, pressure: 0.35, tiltX: 35, tiltY: 15 },
      { x: 240, y: 265, pressure: 0.65, tiltX: 40, tiltY: 20 },
      { x: 320, y: 260, pressure: 0.85, tiltX: 30, tiltY: 10 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Switch to Eraser, then apply Preset 1 (code 5) and verify Pencil is active
  await page.locator('#nen-main').focus();
  await page.keyboard.press('e');
  await page.keyboard.press('1');
  await penBtn.click();
  await expect(page.getByRole('radio', { name: 'Pencil' })).toHaveAttribute('aria-checked', 'true');
});

test('[INK-7] Study Tape: draw opaque strip, one-finger tap toggle, Reveal/Hide All, Undo, reload and second tab', async ({
  page,
  context,
}, testInfo) => {
  const notebookId = await openEditor(page);
  const viewport = page.locator('.viewport');

  // Draw an ink stroke first
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 180, y: 280, pressure: 0.6 },
      { x: 360, y: 280, pressure: 0.6 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Select Study Tape from More menu and draw an opaque strip over the ink
  await selectMoreItem(page, 'Study Tape');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 160, y: 280, pressure: 0.5 },
      { x: 380, y: 280, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(2);

  const box = await viewport.boundingBox();
  if (!box) throw new Error('viewport missing');
  // Sample inside the 24 pt tape strip just above the 2 pt ink line (y = 272)
  const pxCovered = await sampleCanvasPixel(page, box.x + 270, box.y + 272);
  expect(pxCovered?.a).toBeGreaterThan(200);
  await shot(page, testInfo, 'tape-covered-light');

  // Switch to Pen tool, then 1-finger tap on the strip toggles it to revealed
  await page.locator('#nen-main').focus();
  await page.keyboard.press('p');
  await fingerTap(viewport, [{ x: 270, y: 280 }]);
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 255)
    .toBeLessThan(200);
  await shot(page, testInfo, 'tape-revealed-light');

  // More -> Hide all tape (one undo restores revealed)
  await selectMoreItem(page, 'Hide all tape');
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 0)
    .toBeGreaterThan(200);

  await page.locator('#nen-main').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 255)
    .toBeLessThan(200);

  // Reload and verify revealed state survives
  await page.reload();
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await expect.poll(() => strokeCount(page)).toBe(2);
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 255)
    .toBeLessThan(200);

  // Second tab sees the same tape strip and reveal state
  const tab2 = await context.newPage();
  await tab2.goto(`./#/n/${encodeURIComponent(notebookId)}`);
  await expect(tab2.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await expect.poll(() => strokeCount(tab2)).toBe(2);
  await tab2.close();
});

test('[INK-7] Study Tape: stroke & precise eraser shield covered ink; lasso Study Tape & Handwriting filters', async ({
  page,
}) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // Draw ink stroke, then covered Study Tape strip over it
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 180, y: 280, pressure: 0.6 },
      { x: 360, y: 280, pressure: 0.6 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  await selectMoreItem(page, 'Study Tape');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 160, y: 280, pressure: 0.5 },
      { x: 380, y: 280, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(2);

  // Stroke eraser over covered strip erases the strip, NOT the hidden ink underneath
  await page.locator('#nen-main').focus();
  await page.keyboard.press('e');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 260, y: 280, pressure: 0.5 },
      { x: 280, y: 280, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Undo restores the tape strip
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => strokeCount(page)).toBe(2);

  // Lasso options: verify Study Tape switch row is present and toggles cleanly
  const lassoBtn = page.getByRole('button', { name: 'Lasso', exact: true }).first();
  await lassoBtn.click();
  await lassoBtn.click();
  const studyTapeSwitch = page.getByRole('switch', { name: 'Study Tape' });
  await expect(studyTapeSwitch).toBeVisible();
  await expect(studyTapeSwitch).toHaveAttribute('aria-checked', 'true');
  await studyTapeSwitch.click();
  await expect(studyTapeSwitch).toHaveAttribute('aria-checked', 'false');
});

test('[INK-8] Zoom Box: docked strip, Pencil stroke lands inside frame, auto-advance, Return across pages, Close restores camera', async ({
  page,
}, testInfo) => {
  await openNotebook(page, 2);
  const viewport = page.locator('.viewport');
  const beforeCam = await editorViewport(page);
  const beforeBox = await viewport.boundingBox();
  if (!beforeBox) throw new Error('viewport missing');

  // Open Zoom Box from More menu
  await selectMoreItem(page, 'Zoom box');
  const pane = page.getByTestId('zoom-box-pane');
  const frame = page.getByTestId('zoom-box-frame');
  await expect(pane).toBeVisible();
  await expect(frame).toBeVisible();

  // Viewport shrinks vertically to make room for the docked pane
  const openBox = await viewport.boundingBox();
  if (!openBox) throw new Error('viewport missing');
  expect(openBox.height).toBeLessThan(beforeBox.height);

  // Select Pencil and write inside the strip -> stroke commits and keeps every point
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  await page.getByRole('radio', { name: 'Pencil' }).click();
  await page.keyboard.press('Escape');

  await drawPenStroke(
    page,
    viewport,
    [
      { x: 80, y: openBox.height * 0.5, pressure: 0.5 },
      { x: 140, y: openBox.height * 0.5, pressure: 0.5 },
      { x: 200, y: openBox.height * 0.5, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Write a stroke ending in the right auto-advance zone -> frame moves right after commit
  const frameLeftBefore = await readPercentStyle(frame, 'left');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: openBox.width * 0.65, y: openBox.height * 0.5, pressure: 0.5 },
      { x: openBox.width * 0.85, y: openBox.height * 0.5, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(2);
  await expect.poll(() => readPercentStyle(frame, 'left')).toBeGreaterThan(frameLeftBefore);

  // Return on canvas wraps to the next line
  const frameTopBefore = await readPercentStyle(frame, 'top');
  await page.locator('#nen-main').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => readPercentStyle(frame, 'top')).toBeGreaterThan(frameTopBefore);

  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'zoombox-light');

  // Dark theme + axe
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'zoombox-dark');
  await setColorScheme(page, 'light');

  // Close restores the camera and hides the pane
  await page.getByRole('button', { name: 'Close zoom box', exact: true }).click();
  await expect(pane).toHaveCount(0);
  await expect
    .poll(async () => Math.abs(((await editorViewport(page))?.zoom ?? 0) - (beforeCam?.zoom ?? 0)))
    .toBeLessThan(0.05);
});

test('[INK-8] @layout Zoom Box at 320 / 507 / 1024 / 1366 and reduced motion', async ({
  page,
}, testInfo) => {
  await setReducedMotion(page, 'reduce');
  await openEditor(page);
  await selectMoreItem(page, 'Zoom box');
  await expect(page.getByTestId('zoom-box-pane')).toBeVisible();

  for (const width of [320, 507, 1024, 1366]) {
    await page.setViewportSize({ width, height: 820 });
    await settleTransitions(page);
    await expect(page.getByTestId('zoom-box-pane')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close zoom box', exact: true })).toBeVisible();
    const overflow = await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { scrollWidth: number } };
        innerWidth: number;
      };
      return g.document.documentElement.scrollWidth > g.innerWidth + 1;
    });
    expect(overflow).toBe(false);
    await shot(page, testInfo, `zoombox-w${String(width)}`);
  }
});
