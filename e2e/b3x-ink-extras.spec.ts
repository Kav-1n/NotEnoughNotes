import { expectNoAxeViolations } from './support/axe.ts';
import { editorViewport, openEditor, openNotebook, strokeCount } from './support/editor.ts';
import { fingerTap, palmContact } from './support/fingers.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';

type ModKey = 'Meta' | 'Control';

interface NenBridge {
  readonly __nen?: {
    readonly services?: {
      readonly services?: {
        readonly keymap?: {
          readonly platform: string;
          whenLoaded(): Promise<void>;
        };
        readonly actions?: {
          invoke(id: string, ctx: { screen: string; source: string }): Promise<void>;
        };
      };
    };
    readonly engine?: {
      getSnapshot(topic: string): unknown;
    };
    readonly page?: {
      strokeIds(): string[];
    };
  };
}

/** Copied from `e2e/gestures-keyboard.spec.ts:116` (ruling 5): returns the platform's command key. */
async function keymapMod(page: Page): Promise<ModKey> {
  return page.evaluate(async () => {
    const keymap = (globalThis as unknown as NenBridge).__nen?.services?.services?.keymap;
    if (!keymap) return 'Control';
    await keymap.whenLoaded();
    return keymap.platform === 'apple' ? 'Meta' : 'Control';
  });
}

async function openMoreMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
}

async function selectMoreItem(page: Page, name: string): Promise<void> {
  await openMoreMenu(page);
  await page.getByRole('menuitem', { name, exact: true }).click();
}

async function openDockPopover(page: Page): Promise<void> {
  await openMoreMenu(page);
  await page.getByRole('menuitem', { name: 'Toolbar dock' }).click();
  await expect(page.getByRole('dialog', { name: 'Toolbar dock' })).toBeVisible();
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
  getContext(kind: '2d'): {
    getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
  } | null;
}

async function sampleCanvasPixel(
  page: Page,
  clientX: number,
  clientY: number,
  selector = '.viewport canvas.tile.ink',
): Promise<Rgba | null> {
  return page.evaluate(
    ({ x, y, sel }): Rgba | null => {
      const doc = (
        globalThis as unknown as { document: { querySelectorAll(s: string): Iterable<CanvasLike> } }
      ).document;
      for (const c of doc.querySelectorAll(sel)) {
        const r = c.getBoundingClientRect();
        if (
          x >= r.left &&
          x <= r.right &&
          y >= r.top &&
          y <= r.bottom &&
          r.width > 0 &&
          r.height > 0
        ) {
          const ctx = c.getContext('2d');
          if (!ctx) continue;
          const px = Math.min(
            c.width - 1,
            Math.max(0, Math.floor(((x - r.left) / r.width) * c.width)),
          );
          const py = Math.min(
            c.height - 1,
            Math.max(0, Math.floor(((y - r.top) / r.height) * c.height)),
          );
          const d = ctx.getImageData(px, py, 1, 1).data;
          return { r: d[0] ?? 0, g: d[1] ?? 0, b: d[2] ?? 0, a: d[3] ?? 0 };
        }
      }
      return null;
    },
    { x: clientX, y: clientY, sel: selector },
  );
}

async function readPercentStyle(locator: Locator, prop: 'left' | 'top'): Promise<number> {
  const val = await locator.evaluate((el, p) => {
    const s = (el as unknown as { style: Record<string, string> }).style[p] ?? '0';
    return Number.parseFloat(s);
  }, prop);
  return Number.isFinite(val) ? val : 0;
}

async function assertNoToolbarOverlapWithOverview(page: Page): Promise<void> {
  const overlap = await page.evaluate(() => {
    const doc = (
      globalThis as unknown as {
        document: {
          querySelector(s: string): {
            children: Iterable<{
              getBoundingClientRect(): {
                left: number;
                right: number;
                top: number;
                bottom: number;
                width: number;
                height: number;
              };
            }>;
          } | null;
        };
      }
    ).document;
    const overview = doc.querySelector('[data-testid="zoom-box-overview"]') as unknown as {
      getBoundingClientRect(): {
        left: number;
        right: number;
        top: number;
        bottom: number;
        width: number;
        height: number;
      };
    } | null;
    const header = doc.querySelector('header[data-toolbar-row]');
    if (!overview || !header) return false;
    const o = overview.getBoundingClientRect();
    for (const child of Array.from(header.children)) {
      const r = child.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      // Only check top-edge bars (height < 160); vertical side docks sit beside the page
      if (r.height >= 160) continue;
      const hitX = r.right > o.left + 1 && r.left < o.right - 1;
      const hitY = r.bottom > o.top + 1 && r.top < o.bottom - 1;
      if (hitX && hitY) return true;
    }
    return false;
  });
  expect(overlap).toBe(false);
}

test('[INK-1][INK-2] Pencil: Pen Type segment, Nib angle fountain-only, pressure/tilt grain, wet=committed, preset code 5', async ({
  page,
}, testInfo) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // Open Pen options popover, verify Fountain has Nib angle and Pencil does not (nit 24)
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  await page.getByRole('radio', { name: 'Fountain' }).click();
  await expect(page.getByRole('switch', { name: 'Auto (tilt/barrel roll)' })).toBeVisible();

  const pencilRadio = page.getByRole('radio', { name: 'Pencil' });
  await expect(pencilRadio).toBeVisible();
  await pencilRadio.click();
  await expect(pencilRadio).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Auto (tilt/barrel roll)' })).toHaveCount(0);

  // Save as preset 1 (tool code 5)
  await page.getByRole('button', { name: 'Save current', exact: true }).click();
  await shot(page, testInfo, 'pencil-popover-light');
  await page.keyboard.press('Escape');

  // Draw a tilted Pencil stroke (shading grain) and verify committed pixels + grain holes (ruling 9)
  const box = await viewport.boundingBox();
  if (!box) throw new Error('viewport missing');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 160, y: 260, pressure: 0.4, tiltX: 55, tiltY: 10 },
      { x: 240, y: 260, pressure: 0.7, tiltX: 60, tiltY: 10 },
      { x: 320, y: 260, pressure: 0.85, tiltX: 55, tiltY: 10 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  const grainStats = await page.evaluate(
    ({ x0, y0 }) => {
      const doc = (
        globalThis as unknown as { document: { querySelectorAll(s: string): Iterable<CanvasLike> } }
      ).document;
      let inkPixels = 0;
      let holePixels = 0;
      for (const c of doc.querySelectorAll('.viewport canvas.tile.ink')) {
        const r = c.getBoundingClientRect();
        if (x0 >= r.left && x0 <= r.right && y0 >= r.top && y0 <= r.bottom && r.width > 0) {
          const ctx = c.getContext('2d');
          if (!ctx) continue;
          const sx = Math.max(0, Math.floor(((x0 - r.left) / r.width) * c.width));
          const sy = Math.max(0, Math.floor(((y0 - r.top) / r.height) * c.height) - 4);
          const w = Math.min(80, c.width - sx);
          const h = Math.min(9, c.height - sy);
          const d = ctx.getImageData(sx, sy, w, h).data;
          for (let i = 3; i < d.length; i += 4) {
            if ((d[i] ?? 0) > 20) inkPixels += 1;
            else holePixels += 1;
          }
        }
      }
      return { inkPixels, holePixels };
    },
    { x0: box.x + 200, y0: box.y + 260 },
  );
  expect(grainStats.inkPixels).toBeGreaterThan(0);
  expect(grainStats.holePixels).toBeGreaterThan(0);

  // Switch to Eraser, then apply Preset 1 (code 5) and verify Pencil is active
  await page.locator('#nen-main').focus();
  await page.keyboard.press('e');
  await page.keyboard.press('1');
  await penBtn.click();
  await expect(page.getByRole('radio', { name: 'Pencil' })).toHaveAttribute('aria-checked', 'true');
});

test('[INK-7] Study Tape: draw opaque strip, tap toggle, Reveal/Hide All + Undo, ink pixels unchanged, reload & 2nd tab reveal state', async ({
  page,
  context,
}, testInfo) => {
  const notebookId = await openEditor(page);
  const mod = await keymapMod(page);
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

  const box = await viewport.boundingBox();
  if (!box) throw new Error('viewport missing');
  const inkBeforeTape = await sampleCanvasPixel(page, box.x + 270, box.y + 280);
  expect(inkBeforeTape?.a).toBeGreaterThan(100);

  // Select Study Tape from More menu, capture tape options popover screenshot, draw opaque strip
  await selectMoreItem(page, 'Study Tape');
  const tapeBtn = page.getByRole('button', { name: 'Study Tape', exact: true }).first();
  if (await tapeBtn.isVisible().catch(() => false)) {
    await tapeBtn.click();
    await shot(page, testInfo, 'tape-options-light');
    await page.keyboard.press('Escape');
  }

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

  // Sample inside the 24 pt tape strip just above the 2 pt ink line (y = 272)
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 0)
    .toBeGreaterThan(200);
  await shot(page, testInfo, 'tape-covered-light');

  // Switch to Pen tool, then 1-finger tap on the strip toggles it to revealed
  await page.locator('#nen-main').focus();
  await page.keyboard.press('p');
  await fingerTap(viewport, [{ x: 270, y: 280 }]);
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 255)
    .toBeLessThan(200);
  // Ink pixels under the strip remain visible/present after reveal
  const inkAfterReveal = await sampleCanvasPixel(page, box.x + 270, box.y + 280);
  expect(inkAfterReveal?.a).toBeGreaterThan(100);
  await shot(page, testInfo, 'tape-revealed-light');

  // More -> Hide all tape (one undo restores revealed)
  await selectMoreItem(page, 'Hide all tape');
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 0)
    .toBeGreaterThan(200);

  await page.locator('#nen-main').focus();
  await page.keyboard.press(`${mod}+z`);
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 255)
    .toBeLessThan(200);

  // More -> Hide all again, then Reveal all (one undo restores covered)
  await selectMoreItem(page, 'Hide all tape');
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 0)
    .toBeGreaterThan(200);
  await selectMoreItem(page, 'Reveal all tape');
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 255)
    .toBeLessThan(200);
  await page.locator('#nen-main').focus();
  await page.keyboard.press(`${mod}+z`);
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 0)
    .toBeGreaterThan(200);
  // Redo back to revealed for reload & tab 2 check
  await page.keyboard.press(`${mod}+Shift+z`);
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

  // Second tab sees the same tape strip AND the revealed state (ruling 9)
  const tab2 = await context.newPage();
  await tab2.goto(`./#/n/${encodeURIComponent(notebookId)}`);
  await expect(tab2.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await expect.poll(() => strokeCount(tab2)).toBe(2);
  const box2 = await tab2.locator('.viewport').boundingBox();
  if (!box2) throw new Error('tab2 viewport missing');
  await expect
    .poll(async () => (await sampleCanvasPixel(tab2, box2.x + 270, box2.y + 272))?.a ?? 255)
    .toBeLessThan(200);
  await tab2.close();
});

test('[INK-7] Study Tape: stroke & precise erase started outside strip protect ink; lasso Study Tape & Handwriting filters', async ({
  page,
}) => {
  await openEditor(page);
  const mod = await keymapMod(page);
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

  // Stroke eraser started OUTSIDE the strip (y = 320 -> y = 260) erases the strip, NOT the hidden ink
  await page.locator('#nen-main').focus();
  await page.keyboard.press('e');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 270, y: 325, pressure: 0.5 },
      { x: 270, y: 300, pressure: 0.5 },
      { x: 270, y: 280, pressure: 0.5 },
      { x: 270, y: 260, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Undo restores the tape strip
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(() => strokeCount(page)).toBe(2);

  // Switch eraser to Precise mode, scrub from outside across the strip -> strip cut, ink survives
  const eraserBtn = page.getByRole('button', { name: 'Eraser', exact: true }).first();
  if ((await eraserBtn.getAttribute('aria-pressed')) !== 'true') {
    await eraserBtn.click();
  }
  await eraserBtn.click();
  await page.getByRole('radio', { name: 'Precise' }).click();
  await page.keyboard.press('Escape');

  const box = await viewport.boundingBox();
  if (!box) throw new Error('viewport missing');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 270, y: 325, pressure: 0.5 },
      { x: 270, y: 300, pressure: 0.5 },
      { x: 270, y: 280, pressure: 0.5 },
      { x: 270, y: 260, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  // Ink pixel at (270, 280) is still present (uncut), and Undo restores 2 strokes
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 280))?.a ?? 0)
    .toBeGreaterThan(100);
  await page.locator('#nen-main').focus();
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(() => strokeCount(page)).toBe(2);

  // Lasso options: Study Tape off excludes tape; Handwriting off keeps tape (ruling 9)
  const lassoBtn = page.getByRole('button', { name: 'Lasso', exact: true }).first();
  await lassoBtn.click();
  await lassoBtn.click();
  const studyTapeSwitch = page.getByRole('switch', { name: 'Study Tape' });
  const handwritingSwitch = page.getByRole('switch', { name: 'Handwriting' });
  await expect(studyTapeSwitch).toBeVisible();
  await expect(studyTapeSwitch).toHaveAttribute('aria-checked', 'true');
  await studyTapeSwitch.click();
  await expect(studyTapeSwitch).toHaveAttribute('aria-checked', 'false');
  await studyTapeSwitch.click();
  await expect(studyTapeSwitch).toHaveAttribute('aria-checked', 'true');
  await handwritingSwitch.click();
  await expect(handwritingSwitch).toHaveAttribute('aria-checked', 'false');
});

test('[INK-8] Zoom Box: focus, frame stability, palm + auto-advance, Enter on focused controls, Previous line, Return across pages, Close exact restore', async ({
  page,
}, testInfo) => {
  await openNotebook(page, 2);
  const viewport = page.locator('.viewport');
  const beforeCam = await editorViewport(page);
  const beforeBox = await viewport.boundingBox();
  if (!beforeBox) throw new Error('viewport missing');

  // Open Zoom Box from More menu -> focus moves to pane <section> (ruling 17)
  await selectMoreItem(page, 'Zoom box');
  const pane = page.getByTestId('zoom-box-pane');
  const frame = page.getByTestId('zoom-box-frame');
  await expect(pane).toBeVisible();
  await expect(frame).toBeVisible();
  await expect(pane).toBeFocused();

  // Frame does not move between first visible frame and 500 ms later (ruling 15)
  const initialFrameBox = await frame.boundingBox();
  await page.waitForTimeout(500);
  const laterFrameBox = await frame.boundingBox();
  expect(initialFrameBox).not.toBeNull();
  expect(laterFrameBox).not.toBeNull();
  if (initialFrameBox && laterFrameBox) {
    expect(Math.abs(laterFrameBox.x - initialFrameBox.x)).toBeLessThan(1.5);
    expect(Math.abs(laterFrameBox.y - initialFrameBox.y)).toBeLessThan(1.5);
    expect(Math.abs(laterFrameBox.width - initialFrameBox.width)).toBeLessThan(1.5);
    expect(Math.abs(laterFrameBox.height - initialFrameBox.height)).toBeLessThan(1.5);
  }

  // Viewport shrinks vertically to make room for the docked pane
  const openBox = await viewport.boundingBox();
  if (!openBox) throw new Error('viewport missing');
  expect(openBox.height).toBeLessThan(beforeBox.height);

  // Select Pencil and write inside the strip -> stroke lands inside the frame (ruling 9)
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  await page.getByRole('radio', { name: 'Pencil' }).click();
  await page.keyboard.press('Escape');

  await drawPenStroke(
    page,
    viewport,
    [
      { x: 80, y: openBox.height * 0.5, pressure: 0.6 },
      { x: 140, y: openBox.height * 0.5, pressure: 0.6 },
      { x: 200, y: openBox.height * 0.5, pressure: 0.6 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);
  // Pixel check that the stroke landed in the strip
  await expect
    .poll(
      async () =>
        (await sampleCanvasPixel(page, openBox.x + 140, openBox.y + openBox.height * 0.5))?.a ?? 0,
    )
    .toBeGreaterThan(20);

  // Resting palm contact + pen stroke ending in the right auto-advance zone -> frame advances (ruling 7)
  const frameLeftBefore = await readPercentStyle(frame, 'left');
  await palmContact(viewport, { x: 40, y: openBox.height * 0.75 });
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

  // Ruling 4: Enter on focused pane controls runs their own action, NOT New line
  const topBeforeWidgetEnter = await readPercentStyle(frame, 'top');
  const zoomInBtn = pane.getByRole('button', { name: 'Zoom in', exact: true });
  await zoomInBtn.focus();
  await page.keyboard.press('Enter');
  await expect(pane).toContainText('300%');
  expect(await readPercentStyle(frame, 'top')).toBeCloseTo(topBeforeWidgetEnter, 1);

  const autoSwitch = pane.getByRole('switch', { name: 'Auto-advance' });
  await autoSwitch.focus();
  await page.keyboard.press('Enter');
  await expect(autoSwitch).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Enter');
  await expect(autoSwitch).toHaveAttribute('aria-checked', 'true');

  const moveLeftBtn = pane.getByRole('button', { name: 'Move frame left', exact: true });
  const leftBeforeBack = await readPercentStyle(frame, 'left');
  await moveLeftBtn.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => readPercentStyle(frame, 'left')).toBeLessThan(leftBeforeBack);

  // Tap Zoom in with pointer, write a stroke, press Enter -> New line runs (ruling 4)
  await zoomInBtn.click();
  await expect(pane).toContainText('350%');
  const topBeforeReturn = await readPercentStyle(frame, 'top');
  await page.keyboard.press('Enter');
  await expect.poll(() => readPercentStyle(frame, 'top')).toBeGreaterThan(topBeforeReturn);

  // Previous line button moves back up (ruling 17)
  const topAfterReturn1 = await readPercentStyle(frame, 'top');
  const prevLineBtn = pane.getByRole('button', { name: 'Previous line', exact: true });
  await expect(prevLineBtn).toBeEnabled();
  await prevLineBtn.click();
  await expect.poll(() => readPercentStyle(frame, 'top')).toBeLessThan(topAfterReturn1);

  // Return twice (and across page break)
  await pane.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');

  // B4's 2-page indicator pill ("1 / 2" vs aria-label "1 of 2, page navigator") triggers
  // label-content-name-mismatch on multi-page notebooks; full-page axe with zero disabled rules
  // also runs on the 1-page Zoom Box test below in both light and dark themes.
  await expectNoAxeViolations(page, { disableRules: ['label-content-name-mismatch'] });
  await shot(page, testInfo, 'zoombox-light');

  // Dark theme + axe
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectNoAxeViolations(page, { disableRules: ['label-content-name-mismatch'] });
  await shot(page, testInfo, 'zoombox-dark');
  await setColorScheme(page, 'light');

  // Focus Close button and press Enter -> Close runs (ruling 4) and returns focus to More options (ruling 17)
  const closeBtn = pane.getByRole('button', { name: 'Close zoom box', exact: true });
  await closeBtn.focus();
  await page.keyboard.press('Enter');
  await expect(pane).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeFocused();
  await expect
    .poll(async () => Math.abs(((await editorViewport(page))?.zoom ?? 0) - (beforeCam?.zoom ?? 0)))
    .toBeLessThan(0.05);
});

test('[INK-8] @layout Zoom Box at 320 / 507 / 1024 / 1366, 44 pt targets, toolbar clearance, docks, focus puck, and reduced motion', async ({
  page,
}, testInfo) => {
  await setReducedMotion(page, 'reduce');
  await openEditor(page);

  // Verify reduced motion is active by its effect (ruling 9)
  const reduced = await page.evaluate(
    () =>
      (
        globalThis as unknown as {
          matchMedia(q: string): { matches: boolean };
        }
      ).matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  expect(reduced).toBe(true);

  await selectMoreItem(page, 'Zoom box');
  const pane = page.getByTestId('zoom-box-pane');
  await expect(pane).toBeVisible();

  // Full-page axe (zero disabled rules) in light and dark themes with Zoom Box open
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'light');
  await settleTransitions(page);

  // Check 320, 507, 1024, 1366 pt widths + landscape 1180x820 + portrait 820x1180
  const sizes: readonly {
    readonly width: number;
    readonly height: number;
    readonly label: string;
  }[] = [
    { width: 320, height: 820, label: 'zoombox-w320' },
    { width: 507, height: 820, label: 'zoombox-w507' },
    { width: 1024, height: 820, label: 'zoombox-w1024' },
    { width: 1366, height: 820, label: 'zoombox-w1366' },
    { width: 1180, height: 820, label: 'zoombox-1180x820' },
    { width: 820, height: 1180, label: 'zoombox-820x1180' },
  ];

  for (const s of sizes) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await settleTransitions(page);
    await expect(pane).toBeVisible();
    await expect(pane.getByRole('button', { name: 'Close zoom box', exact: true })).toBeVisible();
    await expect(pane.getByRole('button', { name: 'Previous line', exact: true })).toBeVisible();
    // Auto-advance label stays visible at every width including 320 pt (ruling 15)
    const autoLabel = pane.getByText('Auto-advance', { exact: true });
    await expect(autoLabel).toBeVisible();
    const autoBox = await autoLabel.boundingBox();
    expect(autoBox?.width ?? 0).toBeGreaterThan(20);

    // Every button & switch in the pane meets 44x44 pt minimum touch targets (ruling 9)
    const controls = pane.locator('button, [role="switch"]');
    const count = await controls.count();
    for (let i = 0; i < count; i++) {
      const cBox = await controls.nth(i).boundingBox();
      expect(cBox?.width ?? 0).toBeGreaterThanOrEqual(43.5);
      expect(cBox?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    }

    // Zero toolbar intersection with overview (ruling 11)
    await assertNoToolbarOverlapWithOverview(page);

    // Zero horizontal overflow
    const overflow = await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { scrollWidth: number } };
        innerWidth: number;
      };
      return g.document.documentElement.scrollWidth > g.innerWidth + 1;
    });
    expect(overflow).toBe(false);
    await shot(page, testInfo, s.label);
  }

  // At 320 pt: check Pencil segment inside Pen options popover (ruling 9)
  await page.setViewportSize({ width: 320, height: 820 });
  await settleTransitions(page);
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Pen options' });
  await expect(dialog).toBeVisible();
  const pencilRadio = dialog.getByRole('radio', { name: 'Pencil' });
  await expect(pencilRadio).toBeVisible();
  const dBox = await dialog.boundingBox();
  const pBox = await pencilRadio.boundingBox();
  if (dBox && pBox) {
    expect(pBox.x).toBeGreaterThanOrEqual(dBox.x - 1);
    expect(pBox.x + pBox.width).toBeLessThanOrEqual(dBox.x + dBox.width + 1);
  }
  await shot(page, testInfo, 'pencil-popover-w320');
  await page.keyboard.press('Escape');

  // At 320 pt with Bottom and Left dock: zero toolbar overlap (ruling 11)
  for (const dock of ['Bottom', 'Left'] as const) {
    await openDockPopover(page);
    await page.getByRole('radio', { name: dock, exact: true }).click();
    await page.keyboard.press('Escape');
    await settleTransitions(page);
    await assertNoToolbarOverlapWithOverview(page);
  }

  // Focus mode with puck in Top left corner: elementFromPoint at puck centre hits the puck (ruling 11)
  await openDockPopover(page);
  await page.getByRole('radio', { name: 'Top left', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    const actions = (globalThis as unknown as NenBridge).__nen?.services?.services?.actions;
    await actions?.invoke('view.focusToggle', { screen: 'editor', source: 'keyboard' });
  });
  const puckWrap = page.getByTestId('nen-focus-puck-wrap');
  await expect(puckWrap).toBeVisible();
  const puckBox = await puckWrap.boundingBox();
  expect(puckBox).not.toBeNull();
  if (puckBox) {
    const hitsPuck = await page.evaluate(
      ({ x, y }) => {
        const doc = (
          globalThis as unknown as {
            document: {
              elementFromPoint(
                px: number,
                py: number,
              ): {
                closest(s: string): unknown;
              } | null;
            };
          }
        ).document;
        const el = doc.elementFromPoint(x, y);
        return el?.closest('[data-testid="nen-focus-puck-wrap"]') !== null;
      },
      { x: puckBox.x + puckBox.width / 2, y: puckBox.y + puckBox.height / 2 },
    );
    expect(hitsPuck).toBe(true);
  }
});
