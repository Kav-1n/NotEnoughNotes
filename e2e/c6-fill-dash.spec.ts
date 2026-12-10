/**
 * C6 fill and line style (SHP-4, INK-11), end to end: Auto-fill and the selection's Fill switch with Undo, fill hit
 * testing (a tap inside a filled shape selects it, the eraser ignores its inside), the pen popover's Line style row
 * drawing dashed and dotted Fineliner strokes, the More menu's Line style row by pointer and keyboard with Undo, and a
 * filled dashed rectangle on Night Slate paper and after a reload. Each check reads both the stored stroke (decoded by
 * the app's codec) and what the page shows (the base layer's fill tint and the ink layer's marks).
 */
import { lineStyleOf } from '../src/ink/dash.ts';
import { isFilled } from '../src/ink/fill.ts';
import type { StrokeData } from '../src/ink/types.ts';
import { openNotebook, strokeCount } from './support/editor.ts';
import {
  RECT,
  SHAPE_ID,
  fillSample,
  inViewport,
  inkAlphas,
  inkRuns,
  openEditorWithStyledShape,
  pagePoint,
  pageStrokes,
  samplePoints,
  waitForEditorStrokes,
} from './support/fillDash.ts';
import { setColorScheme } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { expect, test, type Locator, type Page, type TestInfo } from './support/test.ts';

/** Behaviour checks run on one engine; the checks of what the canvas draws also run on WebKit (Safari). */
const CHROMIUM = ['chromium-landscape'] as const;
const DRAWN = ['chromium-landscape', 'webkit-landscape'] as const;

function onlyOn(testInfo: TestInfo, projects: readonly string[]): void {
  test.skip(
    !projects.includes(testInfo.project.name),
    `C6 runs this on ${projects.join(' and ')}.`,
  );
}

function nth<T>(items: readonly T[], i: number): T {
  const item = items[i];
  if (item === undefined) throw new Error(`no item ${String(i)}`);
  return item;
}

/** Two animation frames: input handled this frame has been committed and drawn. */
async function frames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as {
          readonly requestAnimationFrame: (cb: () => void) => number;
        };
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
}

async function openPopover(page: Page, button: Locator, dialog: Locator): Promise<Locator> {
  await button.click();
  try {
    await expect(dialog).toBeVisible({ timeout: 1_500 });
  } catch {
    // The first tap only selected the tool; a tap on the active tool opens its options.
    await button.click();
    await expect(dialog).toBeVisible();
  }
  return dialog;
}

function openPenOptions(page: Page): Promise<Locator> {
  return openPopover(
    page,
    page.getByRole('button', { name: /^Pen\b/i }).first(),
    page.getByRole('dialog', { name: 'Pen options' }),
  );
}

function openShapesOptions(page: Page): Promise<Locator> {
  return openPopover(
    page,
    page.getByRole('button', { name: /^Shapes(, locked)?$/ }).first(),
    page.getByRole('dialog', { name: 'Shapes options' }),
  );
}

const moreButton = (page: Page): Locator =>
  page
    .getByRole('toolbar', { name: 'Selection actions', exact: true })
    .getByRole('button', { name: 'More selection actions', exact: true });

function linePoints(
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
  steps = 24,
): PenStrokePoint[] {
  const out: PenStrokePoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, pressure: 0.5, delayMs: 4 });
  }
  return out;
}

/** A rectangle traced from the middle of its right side, 8 samples per side (as in b3-shapes). */
function rectPoints(cx: number, cy: number, hw: number, hh: number): PenStrokePoint[] {
  const corners = [
    { x: cx + hw, y: cy },
    { x: cx + hw, y: cy + hh },
    { x: cx - hw, y: cy + hh },
    { x: cx - hw, y: cy - hh },
    { x: cx + hw, y: cy - hh },
    { x: cx + hw, y: cy },
  ];
  const out: PenStrokePoint[] = [];
  for (let s = 0; s < corners.length - 1; s += 1) {
    const a = nth(corners, s);
    const b = nth(corners, s + 1);
    for (let i = s === 0 ? 0 : 1; i <= 8; i += 1) {
      const u = i / 8;
      out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, pressure: 0.5, delayMs: 6 });
    }
  }
  return out;
}

async function onlyStroke(page: Page, pageId: string): Promise<StrokeData> {
  const stored = await pageStrokes(page, pageId);
  expect(stored).toHaveLength(1);
  return nth(stored, 0).stroke;
}

/** The seeded rectangle's fill tint as the page shows it (0 when unfilled). */
async function fillTint(page: Page, pageId: string): Promise<number> {
  return (await fillSample(page, pageId)).tint;
}

/** Marks drawn along the seeded rectangle's top edge, 12 pt in from each corner. */
async function topEdgeRuns(page: Page, pageId: string): Promise<number> {
  const y = RECT.cy - RECT.h / 2;
  const left = await pagePoint(page, pageId, RECT.cx - RECT.w / 2 + 12, y);
  const right = await pagePoint(page, pageId, RECT.cx + RECT.w / 2 - 12, y);
  return inkRuns(await inkAlphas(page, samplePoints(left, right, 600)));
}

test.describe('C6 fill and line style', () => {
  test('[SHP-4] Auto-fill fills a snapped rectangle; the Fill switch clears it and Undo brings it back', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    const { pageIds } = await openNotebook(page);
    const pageId = nth(pageIds, 0);

    const shapes = await openShapesOptions(page);
    const autoFill = shapes.getByRole('switch', { name: 'Auto-fill closed shapes' });
    await expect(autoFill).toHaveAttribute('aria-checked', 'false');
    await autoFill.click();
    await expect(autoFill).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(shapes).toBeHidden();

    const centre = await pagePoint(page, pageId, RECT.cx, RECT.cy);
    const corner = await pagePoint(page, pageId, RECT.cx + RECT.w / 2, RECT.cy + RECT.h / 2);
    const at = await inViewport(page, centre);
    await drawPenStroke(
      page,
      page.locator('.viewport'),
      rectPoints(at.x, at.y, corner.x - centre.x, corner.y - centre.y),
    );
    await expect.poll(() => strokeCount(page)).toBe(1);
    const drawn = await onlyStroke(page, pageId);
    expect(drawn.shape?.kind).toBe(4);
    expect(isFilled(drawn)).toBe(true);
    // The fill is an 18 % tint of the outline colour under white paper's multiply: present, and well short of opaque.
    await expect.poll(() => fillTint(page, pageId)).toBeGreaterThan(15);
    expect(await fillTint(page, pageId)).toBeLessThan(80);

    expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
    await expect.poll(async () => (await selectionSnapshot(page)).strokeIds.length).toBe(1);
    await moreButton(page).click();
    const fill = page.getByRole('switch', { name: 'Fill shape' });
    await expect(fill).toHaveAttribute('aria-checked', 'true');
    await fill.click();
    await expect(fill).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => isFilled(await onlyStroke(page, pageId))).toBe(false);
    await expect.poll(() => fillTint(page, pageId)).toBeLessThan(4);

    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
    await expect.poll(async () => isFilled(await onlyStroke(page, pageId))).toBe(true);
    await expect.poll(() => fillTint(page, pageId)).toBeGreaterThan(15);
  });

  test('[SHP-4] a tap inside a filled shape selects it; the eraser leaves its inside alone and erases at its edge', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    const { pageId } = await openEditorWithStyledShape(page, { filled: true, lineStyle: 'solid' });
    const before = await pageStrokes(page, pageId);

    expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
    const centre = await pagePoint(page, pageId, RECT.cx, RECT.cy);
    expect(await invokeAction(page, 'selection.selectAt', undefined, 'toolbar', centre)).toBe(true);
    await expect.poll(async () => (await selectionSnapshot(page)).strokeIds).toEqual([SHAPE_ID]);
    expect(await invokeAction(page, 'selection.clear')).toBe(true);
    await expect.poll(async () => (await selectionSnapshot(page)).empty).toBe(true);

    expect(await invokeAction(page, 'tool.select:eraser')).toBe(true);
    const viewport = page.locator('.viewport');
    const inside = [
      await inViewport(page, await pagePoint(page, pageId, RECT.cx - 70, RECT.cy - 30)),
      await inViewport(page, await pagePoint(page, pageId, RECT.cx + 70, RECT.cy + 30)),
    ] as const;
    await drawPenStroke(page, viewport, linePoints(inside[0], inside[1]));
    await frames(page);
    expect(await strokeCount(page)).toBe(1);
    expect(await pageStrokes(page, pageId)).toEqual(before);

    // The same eraser across the outline erases the shape, so the pass inside was a real eraser pass. The eraser hands
    // back to the previous tool after each pass (its default auto-deselect), so pick it again first.
    expect(await invokeAction(page, 'tool.select:eraser')).toBe(true);
    const across = [
      await inViewport(page, await pagePoint(page, pageId, RECT.cx, RECT.cy - RECT.h / 2 - 30)),
      await inViewport(page, await pagePoint(page, pageId, RECT.cx, RECT.cy - RECT.h / 2 + 30)),
    ] as const;
    await drawPenStroke(page, viewport, linePoints(across[0], across[1]));
    await expect.poll(() => strokeCount(page)).toBe(0);
  });

  test('[INK-11] the pen popover Line style row draws solid, dashed and dotted Fineliner strokes', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, DRAWN);
    const { pageIds } = await openNotebook(page);
    const pageId = nth(pageIds, 0);
    const viewport = page.locator('.viewport');
    const vp = await viewport.boundingBox();
    if (vp === null) throw new Error('no viewport');
    const x0 = 200;
    const x1 = 560;
    const lines = [
      { label: 'Solid', y: 240 },
      { label: 'Dashed', y: 340 },
      { label: 'Dotted', y: 440 },
    ] as const;

    for (const [i, line] of lines.entries()) {
      const dialog = await openPenOptions(page);
      if (i === 0) {
        const fineliner = dialog.getByRole('radio', { name: 'Fineliner' });
        await fineliner.click();
        await expect(fineliner).toHaveAttribute('aria-checked', 'true');
      }
      const style = dialog
        .getByRole('radiogroup', { name: 'Line style' })
        .getByRole('radio', { name: line.label });
      await style.click();
      await expect(style).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await drawPenStroke(page, viewport, linePoints({ x: x0, y: line.y }, { x: x1, y: line.y }));
      await expect.poll(() => strokeCount(page)).toBe(i + 1);
    }

    const meanY = (s: StrokeData): number =>
      s.samples.y.reduce((sum, v) => sum + v, 0) / s.samples.y.length;
    const stored = (await pageStrokes(page, pageId))
      .map((s) => s.stroke)
      .sort((a, b) => meanY(a) - meanY(b));
    expect(stored.map((s) => s.tool)).toEqual([3, 3, 3]);
    expect(stored.map((s) => lineStyleOf(s))).toEqual(['solid', 'dashed', 'dotted']);

    const runsAt = async (y: number): Promise<number> =>
      inkRuns(
        await inkAlphas(
          page,
          samplePoints({ x: vp.x + x0 + 12, y: vp.y + y }, { x: vp.x + x1 - 12, y: vp.y + y }, 700),
        ),
      );
    await expect.poll(() => runsAt(240)).toBe(1);
    await expect.poll(() => runsAt(340)).toBeGreaterThanOrEqual(8);
    const dashes = await runsAt(340);
    await expect.poll(() => runsAt(440)).toBeGreaterThanOrEqual(dashes * 2);
  });

  test('[INK-11] the More menu sets a selection’s line style by pointer and keyboard, and Undo restores each step', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, CHROMIUM);
    const { pageId } = await openEditorWithStyledShape(page, { filled: false, lineStyle: 'solid' });
    await expect.poll(() => topEdgeRuns(page, pageId)).toBe(1);

    expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
    await expect.poll(async () => (await selectionSnapshot(page)).strokeIds).toEqual([SHAPE_ID]);
    await moreButton(page).click();
    const group = page.getByRole('radiogroup', { name: 'Line style' });
    await expect(group.getByRole('radio', { name: 'Solid' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // An unfilled rectangle offers the Fill switch, off.
    await expect(page.getByRole('switch', { name: 'Fill shape' })).toHaveAttribute(
      'aria-checked',
      'false',
    );

    const dashed = group.getByRole('radio', { name: 'Dashed' });
    await dashed.click();
    await expect(dashed).toHaveAttribute('aria-checked', 'true');
    await expect.poll(async () => lineStyleOf(await onlyStroke(page, pageId))).toBe('dashed');

    await dashed.focus();
    await page.keyboard.press('ArrowRight');
    const dotted = group.getByRole('radio', { name: 'Dotted' });
    await expect(dotted).toHaveAttribute('aria-checked', 'true');
    await expect(dotted).toBeFocused();
    await expect.poll(async () => lineStyleOf(await onlyStroke(page, pageId))).toBe('dotted');

    await page.keyboard.press('Escape');
    expect(await invokeAction(page, 'selection.clear')).toBe(true);
    await expect.poll(() => topEdgeRuns(page, pageId)).toBeGreaterThanOrEqual(16);

    const undo = page.getByRole('button', { name: 'Undo', exact: true }).first();
    await undo.click();
    await expect.poll(async () => lineStyleOf(await onlyStroke(page, pageId))).toBe('dashed');
    await expect.poll(() => topEdgeRuns(page, pageId)).toBeGreaterThanOrEqual(8);
    await undo.click();
    await expect.poll(async () => lineStyleOf(await onlyStroke(page, pageId))).toBe('solid');
    await expect.poll(() => topEdgeRuns(page, pageId)).toBe(1);
  });

  test('[SHP-4] [INK-11] a filled dashed rectangle keeps its tint and dashes on Night Slate paper and after a reload', async ({
    page,
  }, testInfo) => {
    onlyOn(testInfo, DRAWN);
    await setColorScheme(page, 'dark');
    const { pageId } = await openEditorWithStyledShape(page, { filled: true, lineStyle: 'dashed' });
    expect(await invokeAction(page, 'page.paperTemplate')).toBe(true);
    const sheet = page.getByTestId('paper-template-sheet');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('radio', { name: 'Slate' }).click();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);

    // Night Slate paper beside the rectangle; inside it, the fill lightens the paper under the dark paper's screen.
    await expect
      .poll(async () => {
        const { paper } = await fillSample(page, pageId);
        return paper[3] === 255 && Math.max(paper[0], paper[1], paper[2]) < 90;
      })
      .toBe(true);
    await expect.poll(() => fillTint(page, pageId)).toBeGreaterThan(10);
    expect(await fillTint(page, pageId)).toBeLessThan(100);
    await expect.poll(() => topEdgeRuns(page, pageId)).toBeGreaterThanOrEqual(8);
    const runs = await topEdgeRuns(page, pageId);
    const before = await pageStrokes(page, pageId);
    const stroke = nth(before, 0).stroke;
    expect(isFilled(stroke)).toBe(true);
    expect(lineStyleOf(stroke)).toBe('dashed');

    await page.reload();
    await waitForEditorStrokes(page, 1);
    expect(await pageStrokes(page, pageId)).toEqual(before);
    await expect.poll(() => topEdgeRuns(page, pageId)).toBe(runs);
    await expect.poll(() => fillTint(page, pageId)).toBeGreaterThan(10);
  });
});
