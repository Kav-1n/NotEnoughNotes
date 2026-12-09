/**
 * Lasso tool options reached from the toolbar (B3s-fix2 ruling 6; `docs/notes/B3s-ui.md` open issue 14).
 *
 * B3 (toolbar, tool-options popover) and B3s (lasso panel, lasso engine) merged together in merge train 1, so this
 * spec drives the panel the way a user reaches it: tap Lasso in the toolbar, tap the selected Lasso again for its
 * tool options, and use the "Include in selection" switches.
 * - Every button and switch is pressed with a touch tap (`tap()`; the full-suite projects all have `hasTouch`), the
 *   lasso path is Apple Pencil input (`drawPenStroke`), and the keyboard test uses the keyboard only.
 * - Content is seeded only through the existing helpers: the seeded notebook (`openEditor`), one pen stroke
 *   (`drawPenStroke`) and one typed text box (`selectTextTool`, `insertBoxAt`, the keyboard).
 * - Selections are read the way the b3s E2Es read them (`selectionSnapshot`). The pre-reload check reads the saved
 *   `selection.lassoFilters` row from IndexedDB (read-only) so the reload never races the write.
 * - The toolbar lasso state is read from the Lasso button's icon: lucide-react's `lucide-lasso` or
 *   `lucide-lasso-select` svg class (`lasso-select` while a filter is off).
 * - The compact width (< 507 pt) is set with `page.setViewportSize` at 375 pt, as B3's own compact check does
 *   (`b3-toolbar.spec.ts`); none of the full-suite projects is compact.
 * - Bounding boxes are in CSS px, which are pt on these DPR 2 iPad projects.
 */
import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { EDGE_BAND_PX } from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { selectionSnapshot } from './support/selection.ts';
import { insertBoxAt, selectTextTool, viewportBox } from './support/text.ts';
import { expect, test, waitForAppReady, type Locator, type Page } from './support/test.ts';

const FILTERS_KEY = 'selection.lassoFilters';
const DESCRIPTION = 'Draw around ink, text, or images to transform or convert';
/** B3x adds Study Tape last (its own `tape.lassoFilter` key, on by default). */
const SWITCH_NAMES = ['Handwriting', 'Typed text', 'Images', 'Study Tape'] as const;
const MIN_TARGET_PT = 44;
/** Below this width the popover is the bottom sheet (components §2.1); 375 pt is B3's compact check width. */
const COMPACT = { width: 375, height: 812 } as const;
/** The compact sheet floats this far above the bottom edge (`--size-bottom-safe-min`). */
const BOTTOM_SAFE_PT = 24;

type SwitchName = (typeof SWITCH_NAMES)[number];
type SwitchStates = Readonly<Record<SwitchName, boolean>>;

const ALL_ON: SwitchStates = {
  Handwriting: true,
  'Typed text': true,
  Images: true,
  'Study Tape': true,
};
const TYPED_OFF: SwitchStates = { ...ALL_ON, 'Typed text': false };

/** One pen stroke (viewport px), as in `b3s-selection.spec.ts`. */
const INK: readonly PenStrokePoint[] = [
  { x: 140, y: 200, pressure: 0.5 },
  { x: 200, y: 215, pressure: 0.6 },
  { x: 260, y: 200, pressure: 0.5 },
  { x: 300, y: 230, pressure: 0.5 },
];
/** Where the text box goes (viewport px): under the stroke, so one loop can hold both. */
const TEXT_AT = { x: 160, y: 290 } as const;

interface EditorHooks {
  readonly editor?: { snapshot(topic: 'tool'): { readonly activeId?: string | null } };
}

interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Structural IndexedDB types for the browser side (the e2e tsconfig has no DOM lib). */
interface IdbRequestLike<T> {
  readonly result: T;
  readonly error: unknown;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
}
interface IdbDatabaseLike {
  transaction(
    store: string,
    mode: 'readonly',
  ): { objectStore(name: string): { get(key: string): IdbRequestLike<unknown> } };
  close(): void;
}
interface IdbFactoryLike {
  open(name: string): IdbRequestLike<IdbDatabaseLike>;
}

const lassoButton = (page: Page): Locator =>
  page.getByRole('button', { name: 'Lasso', exact: true });

/**
 * The toolbar Lasso icon: lucide-react names each svg `lucide-<icon>`, and the toolbar shows `lasso-select` while any
 * lasso filter is off (the selection snapshot's `filtersActive`).
 */
async function expectLassoIcon(page: Page, icon: 'lasso' | 'lasso-select'): Promise<void> {
  const other = icon === 'lasso' ? 'lasso-select' : 'lasso';
  await expect(lassoButton(page).locator(`svg.lucide-${icon}`)).toHaveCount(1);
  await expect(lassoButton(page).locator(`svg.lucide-${other}`)).toHaveCount(0);
}

/** The lasso's options: B3's popover (or its compact sheet), titled "Tool options" for tools B3 does not own. */
const toolOptions = (page: Page): Locator => page.getByRole('dialog', { name: 'Tool options' });

const filterSwitch = (container: Locator, name: SwitchName): Locator =>
  container.getByRole('switch', { name, exact: true });

function activeToolId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      (globalThis as unknown as { __nen?: EditorHooks }).__nen?.editor?.snapshot('tool').activeId ??
      null,
  );
}

/** Picks Lasso in the toolbar if another tool is active, then taps the selected Lasso again for its options. */
async function openLassoOptions(page: Page): Promise<Locator> {
  const lasso = lassoButton(page);
  await expect(lasso).toBeEnabled();
  if ((await activeToolId(page)) !== 'lasso') {
    await lasso.tap();
  }
  await expect(lasso).toHaveAttribute('aria-pressed', 'true');
  await lasso.tap();
  const dialog = toolOptions(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The B3s lasso panel inside `container`: title, description, the filter group and its switches in order. */
async function expectLassoPanel(container: Locator, states: SwitchStates): Promise<void> {
  const panel = container.getByRole('region', { name: 'Lasso', exact: true });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Lasso', exact: true, level: 3 })).toBeVisible();
  await expect(panel.getByText(DESCRIPTION, { exact: true })).toBeVisible();
  const group = panel.getByRole('group', { name: 'Include in selection', exact: true });
  await expect(group).toBeVisible();
  const switches = group.getByRole('switch');
  await expect(switches).toHaveCount(SWITCH_NAMES.length);
  for (const [index, name] of SWITCH_NAMES.entries()) {
    const sw = switches.nth(index);
    await expect(sw).toHaveAccessibleName(name);
    await expect(sw).toHaveAttribute('aria-checked', String(states[name]));
    const box = await sw.boundingBox();
    expect(box, `${name} switch box`).not.toBeNull();
    expect(box?.width ?? 0, `${name} switch width`).toBeGreaterThanOrEqual(MIN_TARGET_PT);
    expect(box?.height ?? 0, `${name} switch height`).toBeGreaterThanOrEqual(MIN_TARGET_PT);
  }
}

/** Axe on the whole page with the options open, in light and then dark (back to light after). */
async function expectNoAxeViolationsLightAndDark(page: Page): Promise<void> {
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await expectNoAxeViolations(page);
  }
  await setColorScheme(page, 'light');
  await settleTransitions(page);
}

/** Taps an empty spot of the page well below the popover; B3's popover backdrop closes it. */
async function tapOutside(page: Page): Promise<void> {
  const v = await viewportBox(page);
  await page.touchscreen.tap(v.x + v.w / 2, v.y + v.h - 140);
}

/** Sets one switch with a tap, checks it took, and closes the popover with a tap outside it. */
async function setFilter(page: Page, name: SwitchName, on: boolean): Promise<void> {
  const dialog = await openLassoOptions(page);
  const sw = filterSwitch(dialog, name);
  await expect(sw).toHaveAttribute('aria-checked', String(!on));
  await sw.tap();
  await expect(sw).toHaveAttribute('aria-checked', String(on));
  await tapOutside(page);
  await expect(dialog).toHaveCount(0);
}

/** A closed lasso loop (viewport px) around `rect` with `margin` on every side, starting at its top-left corner. */
function loopAround(rect: Rect, margin = 48): PenStrokePoint[] {
  const left = rect.left - margin;
  const top = rect.top - margin;
  const right = rect.right + margin;
  const bottom = rect.bottom + margin;
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
    { x: left, y: top + 2 },
  ];
}

/** The union (viewport px) of the stroke's points and the committed text box's rendered box. */
async function contentRect(page: Page, textBox: Locator): Promise<Rect> {
  const v = await viewportBox(page);
  const box = await textBox.boundingBox();
  if (!box) throw new Error('The text box has no box.');
  const xs = INK.map((p) => p.x);
  const ys = INK.map((p) => p.y);
  return {
    left: Math.min(...xs, box.x - v.x),
    top: Math.min(...ys, box.y - v.y),
    right: Math.max(...xs, box.x - v.x + box.width),
    bottom: Math.max(...ys, box.y - v.y + box.height),
  };
}

async function expectSelected(
  page: Page,
  expected: { readonly strokes: number; readonly items: number },
): Promise<void> {
  await expect
    .poll(async () => {
      const s = await selectionSnapshot(page);
      return { strokes: s.strokeIds.length, items: s.itemIds.length };
    })
    .toEqual(expected);
}

/** The saved `prefs` row for a device key, read straight from IndexedDB (`null` while none is saved). */
function savedDeviceSetting(page: Page, key: string): Promise<unknown> {
  return page.evaluate(
    (k) =>
      new Promise<unknown>((resolve, reject) => {
        const idb = (globalThis as unknown as { indexedDB: IdbFactoryLike }).indexedDB;
        const opening = idb.open('notenoughnotes');
        opening.onerror = () => {
          reject(new Error(`IndexedDB open failed: ${String(opening.error)}`));
        };
        opening.onsuccess = () => {
          const db = opening.result;
          const read = db.transaction('prefs', 'readonly').objectStore('prefs').get(k);
          read.onsuccess = () => {
            db.close();
            resolve(read.result ?? null);
          };
          read.onerror = () => {
            db.close();
            reject(new Error(`IndexedDB read failed: ${String(read.error)}`));
          };
        };
      }),
    key,
  );
}

test('tapping the selected Lasso opens its options: the panel, 44 pt switches and axe in light and dark', async ({
  page,
}) => {
  await openEditor(page);
  const lasso = lassoButton(page);
  await expect(lasso).toHaveAttribute('aria-haspopup', 'dialog');

  // The first tap only picks the tool; tapping the selected tool opens its options (B3).
  await lasso.tap();
  await expect(lasso).toHaveAttribute('aria-pressed', 'true');
  await expect(toolOptions(page)).toHaveCount(0);
  await lasso.tap();
  const dialog = toolOptions(page);
  await expect(dialog).toBeVisible();
  // The regular-width form is the anchored popover, not the compact sheet.
  await expect(dialog).toHaveAttribute('aria-modal', 'false');

  await expectLassoPanel(dialog, ALL_ON);
  await expectNoAxeViolationsLightAndDark(page);
});

test('the Typed text switch decides whether one lasso takes the text box, and keeps its state after a reload', async ({
  page,
}) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // Seed one stroke and one text box through the existing helpers.
  await drawPenStroke(page, viewport, INK, { mode: 'synthetic' });
  await expect.poll(() => strokeCount(page)).toBe(1);
  await selectTextTool(page);
  await insertBoxAt(page, TEXT_AT.x, TEXT_AT.y);
  await page.keyboard.type('Typed note');
  await page.keyboard.press('Escape');
  const textBox = page.locator('.text-layer [data-item-id]');
  await expect(textBox).toHaveCount(1);
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
  const loop = loopAround(await contentRect(page, textBox));
  await expectLassoIcon(page, 'lasso');

  // Typed text off: the toolbar shows the filtered lasso, and the lasso around both takes only the stroke.
  await setFilter(page, 'Typed text', false);
  await expectLassoIcon(page, 'lasso-select');
  await drawPenStroke(page, viewport, loop, { mode: 'synthetic' });
  await expectSelected(page, { strokes: 1, items: 0 });

  // Typed text back on: the plain lasso icon returns, and the same lasso takes both.
  await setFilter(page, 'Typed text', true);
  await expectLassoIcon(page, 'lasso');
  await drawPenStroke(page, viewport, loop, { mode: 'synthetic' });
  await expectSelected(page, { strokes: 1, items: 1 });

  // Off again (not the default), saved, then reload: the toolbar icon, the panel and the engine all keep it.
  await setFilter(page, 'Typed text', false);
  await expectLassoIcon(page, 'lasso-select');
  await expect
    .poll(() => savedDeviceSetting(page, FILTERS_KEY))
    .toEqual({ handwriting: true, typedText: false, images: true });
  await page.reload();
  await waitForAppReady(page);
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((globalThis as unknown as { __nen?: EditorHooks }).__nen?.editor),
  );
  await expectLassoIcon(page, 'lasso-select');
  const reopened = await openLassoOptions(page);
  await expectLassoPanel(reopened, TYPED_OFF);

  // The engine reads the same saved key: after the reload the lasso around both still takes only the stroke.
  await tapOutside(page);
  await expect(reopened).toHaveCount(0);
  await expect(textBox).toHaveCount(1);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await drawPenStroke(page, viewport, loopAround(await contentRect(page, textBox)), {
    mode: 'synthetic',
  });
  await expectSelected(page, { strokes: 1, items: 0 });
});

test('keyboard: Tab reaches each switch, Space toggles it, Escape closes and returns focus to Lasso', async ({
  page,
}) => {
  await openEditor(page);
  const lasso = lassoButton(page);
  await lasso.tap();
  await expect(lasso).toHaveAttribute('aria-pressed', 'true');

  // Open from the keyboard so the invoker is the focused Lasso button in every engine.
  await lasso.focus();
  await expect(lasso).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = toolOptions(page);
  await expect(dialog).toBeVisible();

  // B3's popover focuses its first control on open; Tab walks the switches in order and Space toggles each one.
  for (const [index, name] of SWITCH_NAMES.entries()) {
    if (index > 0) {
      await page.keyboard.press('Tab');
    }
    const sw = filterSwitch(dialog, name);
    await expect(sw).toBeFocused();
    await page.keyboard.press('Space');
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Space');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
  }
  await page.keyboard.press('Shift+Tab');
  await expect(filterSwitch(dialog, 'Images')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(filterSwitch(dialog, 'Typed text')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(filterSwitch(dialog, 'Handwriting')).toBeFocused();

  // Escape closes the popover and focus goes back to the button that opened it (B3's overlay stack).
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(lasso).toBeFocused();
  await expect(lasso).toHaveAttribute('aria-pressed', 'true');
});

test('at a compact width (375 pt) the options open as the bottom sheet with the same panel', async ({
  page,
}) => {
  await page.setViewportSize(COMPACT);
  await openEditor(page);
  const sheet = await openLassoOptions(page);
  await expect(sheet).toHaveAttribute('aria-modal', 'true');
  // Docked at the bottom (over the bottom safe band), the width between the edge bands, and the medium detent's
  // height, so the top half of the page stays visible. Polled while the sheet slides in.
  await expect
    .poll(async () => {
      const box = await sheet.boundingBox();
      if (!box) return null;
      const bottom = box.y + box.height;
      return {
        dockedAtBottom: bottom <= COMPACT.height && bottom >= COMPACT.height - 2 * BOTTOM_SAFE_PT,
        lowerHalf: box.y >= COMPACT.height / 2,
        fullWidth: box.width >= COMPACT.width - 2 * EDGE_BAND_PX - 1,
      };
    })
    .toEqual({ dockedAtBottom: true, lowerHalf: true, fullWidth: true });

  await expectLassoPanel(sheet, ALL_ON);
  await expectNoAxeViolationsLightAndDark(page);

  // TODO(D4c): docs/design/screens/03-tool-options.md line 11 (and line 94) asks for a `Done` 44×44 pt button on the
  // compact sheet; the Sheet primitive's default is an x labelled Close. Accepts either until D4c ships Done, then
  // tighten this to /^Done$/ (coordinator ruling, docs/notes/B3s-lasso-e2e.md).
  const dismiss = sheet.getByRole('button', { name: /^(Done|Close)$/ });
  const box = await dismiss.boundingBox();
  expect(box?.width ?? 0, 'sheet dismiss width').toBeGreaterThanOrEqual(MIN_TARGET_PT);
  expect(box?.height ?? 0, 'sheet dismiss height').toBeGreaterThanOrEqual(MIN_TARGET_PT);
  await dismiss.tap();
  await expect(sheet).toHaveCount(0);
});
