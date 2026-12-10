/**
 * C3 (SHP-3): ink-native arrows. A one-stroke arrow snaps with the Shape tool and with
 * draw-and-hold, the More menu's Arrowheads row toggles each head (pointer and keyboard), and the
 * tip handle re-aims a head. Heads are sized from the stroke's width: clamp(6 + 4 × width, 10, 48) pt.
 * The arrow kit is a lazy chunk (ruling 3): every test waits for it with `waitForArrowKit` first.
 */
import { arrowEndDirections, parseArrow, type ArrowHeads } from '../src/ink/shapes/arrow.ts';
import { SHAPE_KIND, type ShapeFit } from '../src/ink/types.ts';
import { ARROW_WIDTH, openEditorWithArrow, waitForArrowKit } from './support/arrow.ts';
import { expectNoAxeViolations } from './support/axe.ts';
import { editorViewport, openEditor, strokeCount } from './support/editor.ts';
import { setColorScheme } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { centreInViewport, pointer } from './support/pointer.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { expect, test, type Page } from './support/test.ts';

interface Pt {
  readonly x: number;
  readonly y: number;
}

interface EditorBridge {
  readonly editor?: {
    probe(
      x: number,
      y: number,
    ): { readonly top: { readonly rgba: readonly [number, number, number, number] } | null };
  };
  readonly services?: {
    readonly services: {
      readonly prefs: { readonly accessor: { get(key: string): unknown } };
    };
  };
}

/** Where the drawn arrows go (px from the viewport's top-left): left to right, so the head points right. */
const TAIL: Pt = { x: 160, y: 260 };
const TIP: Pt = { x: 440, y: 260 };
const NODE = 'svg circle[class*="node"]';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selection actions' });
const arrowRow = (page: Page) => page.getByRole('group', { name: 'Arrowheads', exact: true });
const startToggle = (page: Page) =>
  arrowRow(page).getByRole('button', { name: 'Start arrowhead', exact: true });
const endToggle = (page: Page) =>
  arrowRow(page).getByRole('button', { name: 'End arrowhead', exact: true });
const undo = (page: Page) =>
  page.getByRole('button', { name: 'Undo', exact: true }).first().click();

/** Ruling 2: the head length for a stroke width. */
const headFor = (width: number): number => Math.min(48, Math.max(10, 6 + 4 * width));

/** A one-stroke arrow as a hand draws it: tail to tip, out along one barb and back, out along the other. */
function arrowPath(tail: Pt, tip: Pt, barb = 36): PenStrokePoint[] {
  const len = Math.hypot(tip.x - tail.x, tip.y - tail.y);
  const back = { x: (tail.x - tip.x) / len, y: (tail.y - tip.y) / len };
  const barbEnd = (a: number): Pt => ({
    x: tip.x + barb * (back.x * Math.cos(a) - back.y * Math.sin(a)),
    y: tip.y + barb * (back.x * Math.sin(a) + back.y * Math.cos(a)),
  });
  const left = barbEnd(Math.PI / 6);
  const right = barbEnd(-Math.PI / 6);
  const out: PenStrokePoint[] = [];
  const run = (a: Pt, b: Pt, steps: number, first: boolean): void => {
    for (let i = first ? 0 : 1; i <= steps; i++) {
      const u = i / steps;
      out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, pressure: 0.5, delayMs: 6 });
    }
  };
  run(tail, tip, 28, true);
  run(tip, left, 6, false);
  run(left, tip, 6, false);
  run(tip, right, 6, false);
  return out;
}

async function selectTool(page: Page, name: string): Promise<void> {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const btn = page.getByRole('button', { name: new RegExp(`^${escaped}(, locked)?$`) }).first();
  if (await btn.isVisible()) {
    await btn.click();
    return;
  }
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${escaped}(, locked)?$`) }).click();
}

async function readSnapDelayMs(page: Page): Promise<number> {
  const val = await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: EditorBridge }).__nen;
    const g = nen?.services?.services.prefs.accessor.get('gestures') as
      { readonly 'snap.delayMs'?: number } | undefined;
    return g?.['snap.delayMs'];
  });
  if (typeof val !== 'number') throw new Error(`snap.delayMs is ${String(val)}`);
  return val;
}

/** Whether any rendered pixel within `halfSpan` px of (x, y) differs from the paper. */
async function hasInkNear(page: Page, x: number, y: number, halfSpan = 6): Promise<boolean> {
  return page.evaluate(
    ({ px, py, span }) => {
      const nen = (globalThis as unknown as { __nen?: EditorBridge }).__nen;
      const vp = (
        globalThis as unknown as {
          document: {
            querySelector(
              s: string,
            ): { getBoundingClientRect(): { left: number; top: number } } | null;
          };
        }
      ).document.querySelector('.viewport');
      if (!nen?.editor || !vp) return false;
      const r = vp.getBoundingClientRect();
      const bg = nen.editor.probe(r.left + 40, r.top + 40).top?.rgba ?? [255, 255, 255, 255];
      for (let dy = -span; dy <= span; dy += 2) {
        for (let dx = -span; dx <= span; dx += 2) {
          const c = nen.editor.probe(r.left + px + dx, r.top + py + dy).top?.rgba ?? bg;
          const diff = Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]);
          if (diff > 30) return true;
        }
      }
      return false;
    },
    { px: x, py: y, span: halfSpan },
  );
}

/** The selected stroke's shape, selecting everything first when nothing is selected. */
async function selectedFit(page: Page): Promise<ShapeFit | null> {
  if ((await selectionSnapshot(page)).strokeIds.length !== 1) {
    await invokeAction(page, 'edit.selectAll');
  }
  const shape = (await selectionSnapshot(page)).shape ?? null;
  return shape === null ? null : { kind: shape.kind as ShapeFit['kind'], params: shape.params };
}

async function requireFit(page: Page): Promise<ShapeFit> {
  await expect.poll(() => selectedFit(page)).not.toBeNull();
  const fit = await selectedFit(page);
  if (fit === null) throw new Error('no shape selected');
  return fit;
}

/** The heads of the selected line, polyline or arrow (null: no such stroke selected). */
async function selectedHeads(page: Page): Promise<ArrowHeads | null> {
  const fit = await selectedFit(page);
  return fit === null ? null : (parseArrow(fit)?.heads ?? null);
}

/** One head's barb length: `[T, L, T, R, T]` ends an end head, `[S, R', S, L', S]` starts a start head. */
function barbLength(fit: ShapeFit, end: 'start' | 'end'): number {
  const p = fit.params;
  const n = p.length / 2;
  const [tip, barb] = end === 'end' ? [n - 1, n - 4] : [0, 1];
  return Math.hypot(
    (p[2 * barb] ?? 0) - (p[2 * tip] ?? 0),
    (p[2 * barb + 1] ?? 0) - (p[2 * tip + 1] ?? 0),
  );
}

/** The end head's two barb angles (degrees) from the reversed end segment. */
function endBarbAngles(fit: ShapeFit): readonly [number, number] {
  const p = fit.params;
  const n = p.length / 2;
  const at = (i: number): Pt => ({ x: p[2 * i] ?? 0, y: p[2 * i + 1] ?? 0 });
  const tip = at(n - 1);
  const inward = at(n - 6);
  const angle = (b: Pt): number => {
    const u = { x: inward.x - tip.x, y: inward.y - tip.y };
    const v = { x: b.x - tip.x, y: b.y - tip.y };
    return (Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * 180) / Math.PI;
  };
  return [angle(at(n - 4)), angle(at(n - 2))];
}

async function penWidth(page: Page): Promise<number> {
  const width = (await selectionSnapshot(page)).penWidth;
  if (typeof width !== 'number') throw new Error(`penWidth is ${String(width)}`);
  return width;
}

async function openMore(page: Page): Promise<void> {
  if ((await selectionSnapshot(page)).strokeIds.length !== 1) {
    expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
  }
  await bar(page).getByRole('button', { name: 'More selection actions', exact: true }).click();
  await expect(page.getByRole('menu')).toBeVisible();
}

test('[SHP-3] Shape tool snaps a one-stroke arrow on pointerup', async ({ page }) => {
  await openEditor(page);
  await waitForArrowKit(page);
  await selectTool(page, 'Shapes');
  await drawPenStroke(page, page.locator('.viewport'), arrowPath(TAIL, TIP), {
    mode: 'synthetic',
  });
  await expect.poll(() => strokeCount(page)).toBe(1);

  const fit = await requireFit(page);
  expect(fit.kind).toBe(SHAPE_KIND.polyline);
  const parts = parseArrow(fit);
  expect(parts?.heads).toEqual({ start: false, end: true });
  expect(parts?.shaft.kind).toBe(SHAPE_KIND.line);
  expect(arrowEndDirections(fit)?.end.x).toBeGreaterThan(0.99);
  expect(Math.abs(barbLength(fit, 'end') - headFor(await penWidth(page)))).toBeLessThanOrEqual(
    0.01,
  );

  // One history step: a single Undo removes the arrow.
  await invokeAction(page, 'selection.cancel', undefined, 'keyboard');
  await undo(page);
  await expect.poll(() => strokeCount(page)).toBe(0);
});

test('[SHP-1][SHP-3] hold-to-snap snaps an arrow and drag-adjust moves its tip', async ({
  page,
}) => {
  await openEditor(page);
  await waitForArrowKit(page);
  const viewport = page.locator('.viewport');
  const holdWait = (await readSnapDelayMs(page)) + 90;
  const path = arrowPath(TAIL, TIP);
  const last = path.at(-1);
  if (!last) throw new Error('empty arrow path');
  await drawPenStroke(
    page,
    viewport,
    [
      ...path,
      { x: last.x, y: last.y, pressure: 0.5, delayMs: holdWait },
      { x: last.x + 20, y: last.y, pressure: 0.5, delayMs: 15 },
      { x: last.x + 40, y: last.y, pressure: 0.5, delayMs: 30 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);
  // The tip followed the pen 40 px to the right of where it was drawn.
  await expect.poll(() => hasInkNear(page, TIP.x + 36, TIP.y, 4)).toBe(true);

  const fit = await requireFit(page);
  const parts = parseArrow(fit);
  expect(parts?.heads).toEqual({ start: false, end: true });
  const zoom = (await editorViewport(page))?.zoom ?? 1;
  const s = parts?.shaft.params ?? [];
  const shaftPx = Math.hypot((s[2] ?? 0) - (s[0] ?? 0), (s[3] ?? 0) - (s[1] ?? 0)) * zoom;
  expect(Math.abs(shaftPx - (TIP.x + 40 - TAIL.x))).toBeLessThanOrEqual(6);
  expect(Math.abs(barbLength(fit, 'end') - headFor(await penWidth(page)))).toBeLessThanOrEqual(
    0.01,
  );

  // Undo 1 restores the raw ink (the drawn tip, no adjust); Undo 2 removes it.
  await invokeAction(page, 'selection.cancel', undefined, 'keyboard');
  await undo(page);
  await expect.poll(() => hasInkNear(page, TIP.x + 36, TIP.y, 4)).toBe(false);
  expect(await strokeCount(page)).toBe(1);
  expect(await selectedFit(page)).toBeNull();
  await invokeAction(page, 'selection.cancel', undefined, 'keyboard');
  await undo(page);
  await expect.poll(() => strokeCount(page)).toBe(0);
});

test('[SHP-3] More menu toggles start and end arrowheads and Undo restores', async ({ page }) => {
  await openEditorWithArrow(page, { start: false, end: false });
  await openMore(page);
  await expect(arrowRow(page)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Size and style', exact: true })).toBeVisible();
  await expect(startToggle(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(endToggle(page)).toHaveAttribute('aria-pressed', 'false');

  await endToggle(page).click();
  await expect(endToggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => selectedHeads(page)).toEqual({ start: false, end: true });
  await startToggle(page).click();
  await expect(startToggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => selectedHeads(page)).toEqual({ start: true, end: true });
  const both = await requireFit(page);
  expect(Math.abs(barbLength(both, 'start') - headFor(ARROW_WIDTH))).toBeLessThanOrEqual(0.01);
  expect(Math.abs(barbLength(both, 'end') - headFor(ARROW_WIDTH))).toBeLessThanOrEqual(0.01);
  expect(await strokeCount(page)).toBe(1);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await undo(page);
  await expect.poll(() => selectedHeads(page)).toEqual({ start: false, end: true });
  await undo(page);
  await expect.poll(() => selectedHeads(page)).toEqual({ start: false, end: false });
  expect((await requireFit(page)).kind).toBe(SHAPE_KIND.line);
  expect(await strokeCount(page)).toBe(1);
});

test('[SHP-3] arrowhead toggles work by keyboard and expose their pressed state', async ({
  page,
}) => {
  await openEditorWithArrow(page, { start: false, end: true });
  await openMore(page);
  await expect(startToggle(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(endToggle(page)).toHaveAttribute('aria-pressed', 'true');

  await startToggle(page).focus();
  await expect(startToggle(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(startToggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => selectedHeads(page)).toEqual({ start: true, end: true });
  await expect(startToggle(page)).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(endToggle(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(endToggle(page)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => selectedHeads(page)).toEqual({ start: true, end: false });
  await expect(startToggle(page)).toHaveAttribute('aria-pressed', 'true');
});

test("[SHP-2][SHP-3] dragging an arrow's tip handle re-aims its head", async ({ page }) => {
  await openEditorWithArrow(page, { start: false, end: true });
  const before = await requireFit(page);
  // Only the shaft's two ends have handles; the barbs follow their tip.
  await expect(page.locator(NODE)).toHaveCount(2);
  const tail = await centreInViewport(page, NODE, 'first');
  const tip = await centreInViewport(page, NODE, 'last');
  expect(tip.x).toBeGreaterThan(tail.x + 100);

  const p = pointer(page, 'pen', 91);
  await p.down(tip.x, tip.y);
  await p.move(tip.x, tip.y + 30);
  await p.move(tip.x, tip.y + 60);
  await p.up();
  await expect.poll(async () => (await selectedFit(page))?.params).not.toEqual(before.params);

  const after = await requireFit(page);
  expect(parseArrow(after)?.heads).toEqual({ start: false, end: true });
  const aim = { x: tip.x - tail.x, y: tip.y + 60 - tail.y };
  const aimLen = Math.hypot(aim.x, aim.y);
  const end = arrowEndDirections(after)?.end;
  expect(end?.y).toBeGreaterThan(0.1);
  expect(Math.abs((end?.x ?? 0) - aim.x / aimLen)).toBeLessThan(0.02);
  expect(Math.abs((end?.y ?? 0) - aim.y / aimLen)).toBeLessThan(0.02);
  for (const angle of endBarbAngles(after)) expect(Math.abs(angle - 30)).toBeLessThan(0.1);
  expect(Math.abs(barbLength(after, 'end') - headFor(ARROW_WIDTH))).toBeLessThanOrEqual(0.01);
  expect(await strokeCount(page)).toBe(1);

  await undo(page);
  await expect.poll(async () => (await selectedFit(page))?.params).toEqual(before.params);
});

test('[SHP-3] the More menu with the Arrowheads row has no axe violations, light and dark', async ({
  page,
}) => {
  await openEditorWithArrow(page, { start: false, end: true });
  await openMore(page);
  await expect(arrowRow(page)).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await setColorScheme(page, 'dark');
  await openMore(page);
  await expect(arrowRow(page)).toBeVisible();
  await expectNoAxeViolations(page);
});
