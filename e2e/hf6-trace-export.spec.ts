import { readFileSync } from 'node:fs';
import { expectNoAxeViolations } from './support/axe.ts';
import { openNotebook, strokeCount } from './support/editor.ts';
import { fingerPinch, IPAD_FINGERTIP_PT } from './support/fingers.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';

// HF6: Export ink trace in the note's own More menu. The trace ring lives in the mounted editor (R8, memory only) and
// Settings opens only from the Library, which unmounts it, so the row sits in the editor's More menu while the
// diagnostics HUD shows. A real note: HUD on, a pen stroke, a two-finger pinch, More > Export ink trace, then the
// download is parsed with `parseTrace`. Points are relative to `.viewport`.

type ModKey = 'Meta' | 'Control';

interface NenHooks {
  readonly services: {
    readonly services: {
      readonly device: { get: (key: string) => unknown };
      readonly keymap: {
        readonly platform: 'apple' | 'other';
        whenLoaded: () => Promise<unknown>;
      };
    };
  };
  readonly hud?: {
    setVisible: (on: boolean) => void;
    diagnostics: () => { readonly ringSize: number } | null;
  };
}

/** The parts of a saved trace (`NenTrace` in src/engine/traces/trace.ts) these checks read. */
interface TraceFile {
  readonly format: 'nentrace';
  readonly version: 1;
  readonly viewport: { readonly pageId: string | null; readonly zoom: number };
  readonly events: readonly TraceFileEvent[];
}

interface TraceFileEvent {
  readonly kind: string;
  readonly pointerType: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Not a literal import: trace.ts type-imports the input router, which needs the DOM lib that the e2e typecheck
 * (`tsconfig.node.json`) lacks. Its runtime imports are type-only, so the module loads in Node as it is.
 */
const TRACE_MODULE = '../src/engine/traces/trace.ts';

/** The trace checks run on the landscape touch projects (the HUD spec's touch checks do the same). */
const TRACE_PROJECTS = ['chromium-landscape', 'webkit-landscape'];
const FILE_NAME = /^notenoughnotes-\d{8}-\d{6}\.nentrace\.json$/;

/** The app's own validator, `parseTrace` (it throws with a reason when the file is not a valid trace). */
async function loadParseTrace(): Promise<(json: unknown) => TraceFile> {
  const mod = (await import(TRACE_MODULE)) as { readonly parseTrace?: unknown };
  if (typeof mod.parseTrace !== 'function') {
    throw new Error('src/engine/traces/trace.ts no longer exports parseTrace.');
  }
  return mod.parseTrace as (json: unknown) => TraceFile;
}

function canvas(page: Page): Locator {
  return page.locator('.viewport');
}

function hud(page: Page): Locator {
  return page.getByRole('region', { name: 'Diagnostics' });
}

function moreMenu(page: Page): Locator {
  return page.getByRole('menu', { name: 'More options' });
}

function exportRow(page: Page): Locator {
  return page.getByRole('menuitem', { name: 'Export ink trace' });
}

async function openMore(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More options' }).click();
  await expect(moreMenu(page)).toBeVisible();
}

/** Loads the lazy keymap and returns the platform's command key. */
async function keymapMod(page: Page): Promise<ModKey> {
  return page.evaluate(async () => {
    const keymap = (globalThis as unknown as { __nen: NenHooks }).__nen.services.services.keymap;
    await keymap.whenLoaded();
    return keymap.platform === 'apple' ? 'Meta' : 'Control';
  });
}

async function deviceValue(page: Page, key: string): Promise<unknown> {
  return page.evaluate(
    (k) => (globalThis as unknown as { __nen: NenHooks }).__nen.services.services.device.get(k),
    key,
  );
}

/** Events the mounted editor's trace ring holds (`-1` without an editor). */
async function ringSize(page: Page): Promise<number> {
  return page.evaluate(
    () => (globalThis as unknown as { __nen: NenHooks }).__nen.hud?.diagnostics()?.ringSize ?? -1,
  );
}

/** A horizontal pen line at `y` (relative to the canvas), drawn in real time over about 64 ms. */
async function penLine(page: Page, y: number, x0 = 200, x1 = 420): Promise<void> {
  const points: PenStrokePoint[] = [];
  for (let i = 0; i <= 8; i++) points.push({ x: x0 + ((x1 - x0) * i) / 8, y, delayMs: i ? 8 : 0 });
  await drawPenStroke(page, canvas(page), points);
}

/** Runs `activate` (a tap or a key on the row) and returns the downloaded trace, parsed as the bench parses it. */
async function downloadTrace(page: Page, activate: () => Promise<void>): Promise<TraceFile> {
  const parseTrace = await loadParseTrace();
  const downloading = page.waitForEvent('download');
  await activate();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(FILE_NAME);
  return parseTrace(JSON.parse(readFileSync(await download.path(), 'utf8')));
}

function touchDowns(trace: TraceFile): TraceFileEvent[] {
  return trace.events.filter((e) => e.pointerType === 'touch' && e.kind === 'down');
}

function penKinds(trace: TraceFile): string[] {
  return trace.events.filter((e) => e.pointerType === 'pen').map((e) => e.kind);
}

test('[HF6] More > Export ink trace saves the open note’s ring: pen, finger sizes and the page, and keeps recording', async ({
  page,
}, testInfo) => {
  test.skip(
    !TRACE_PROJECTS.includes(testInfo.project.name),
    'Trace checks run on chromium-landscape and webkit-landscape',
  );
  const { pageIds } = await openNotebook(page);
  const mod = await keymapMod(page);

  // The HUD on through its device setting (⌥⇧⌘D writes `diagnostics.hud`, as Settings' switch does).
  await page.keyboard.press(`${mod}+Alt+Shift+KeyD`);
  await expect(hud(page)).toBeVisible();
  await expect.poll(() => deviceValue(page, 'diagnostics.hud')).toBe(true);

  await penLine(page, 300);
  await expect.poll(() => strokeCount(page)).toBe(1);

  // The row: its accessible name is the visible label, its target at least 44 × 44 pt, and axe stays clean. (Checked
  // before the pinch: once the zoom leaves fit width, the page pill's known B4 label mismatch would trip axe.)
  await openMore(page);
  const row = exportRow(page);
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeVisible();
  await expect(row).toBeEnabled();
  await expect(row).toHaveAccessibleName('Export ink trace');
  await expect(row).toContainText('Export ink trace');
  await expect(row.locator('svg')).toHaveCount(1);
  const box = await row.boundingBox();
  if (!box) throw new Error('no Export ink trace row box');
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(moreMenu(page)).toHaveCount(0);

  // Past the 300 ms pen lockout before the fingers land.
  await page.waitForTimeout(600);
  await fingerPinch(canvas(page), {
    center: { x: 380, y: 420 },
    startDistance: 140,
    endDistance: 240,
    steps: 8,
    width: IPAD_FINGERTIP_PT,
    height: IPAD_FINGERTIP_PT,
  });
  await expect.poll(() => ringSize(page)).toBeGreaterThan(0);
  const heldBefore = await ringSize(page);

  // A tap closes the menu and saves the ring.
  await openMore(page);
  await exportRow(page).scrollIntoViewIfNeeded();
  const first = await downloadTrace(page, () => exportRow(page).click());
  await expect(moreMenu(page)).toHaveCount(0);
  expect(first.viewport.pageId).toBe(pageIds[0]);
  expect(first.events.length).toBeGreaterThan(0);
  const fingers = touchDowns(first);
  expect(fingers).toHaveLength(2);
  for (const finger of fingers) {
    expect(finger.width).toBeCloseTo(IPAD_FINGERTIP_PT, 0);
    expect(finger.height).toBeCloseTo(IPAD_FINGERTIP_PT, 0);
  }
  expect(
    first.events.filter((e) => e.pointerType === 'touch' && e.kind === 'move').length,
  ).toBeGreaterThan(0);
  const pen = penKinds(first);
  expect(pen[0]).toBe('down');
  expect(pen).toContain('move');
  expect(pen.at(-1)).toBe('up');

  // Exporting neither stops nor clears the ring: it still holds every event, and keeps recording.
  expect(await ringSize(page)).toBe(heldBefore);
  await expect(hud(page)).toBeVisible();
  await penLine(page, 360);
  await expect.poll(() => strokeCount(page)).toBe(2);
  await expect.poll(() => ringSize(page)).toBeGreaterThan(heldBefore);

  // The keyboard reaches and runs the row like any other: End is the menu's last row (Help), Enter saves.
  await openMore(page);
  await page.keyboard.press('End');
  await expect(exportRow(page)).toBeFocused();
  const second = await downloadTrace(page, () => page.keyboard.press('Enter'));
  await expect(moreMenu(page)).toHaveCount(0);
  expect(second.viewport.pageId).toBe(pageIds[0]);
  expect(second.events.length).toBeGreaterThan(first.events.length);
  expect(touchDowns(second)).toHaveLength(2);
  expect(penKinds(second).filter((kind) => kind === 'down')).toHaveLength(2);

  // Hiding the HUD takes the row away again.
  await page.keyboard.press(`${mod}+Alt+Shift+KeyD`);
  await expect(hud(page)).toHaveCount(0);
  await openMore(page);
  await expect(page.getByRole('menuitem', { name: 'Gestures & shortcuts' })).toBeAttached();
  await expect(exportRow(page)).toHaveCount(0);
});

test('[HF6] with the diagnostics HUD off, the More menu has no Export ink trace row', async ({
  page,
}, testInfo) => {
  test.skip(
    !TRACE_PROJECTS.includes(testInfo.project.name),
    'Trace checks run on chromium-landscape and webkit-landscape',
  );
  await openNotebook(page);
  expect(await deviceValue(page, 'diagnostics.hud')).toBe(false);
  await expect(hud(page)).toHaveCount(0);
  await openMore(page);
  // The Help group is there (Gestures & shortcuts), without the diagnostics row.
  await expect(page.getByRole('menuitem', { name: 'Gestures & shortcuts' })).toBeAttached();
  await expect(exportRow(page)).toHaveCount(0);
});

test('[HF6] the row shows at every width: 1180 light and dark, 1366, and the compact sheet at 375', async ({
  page,
}, testInfo) => {
  test.skip(
    !TRACE_PROJECTS.includes(testInfo.project.name),
    'Trace checks run on chromium-landscape and webkit-landscape',
  );
  await openNotebook(page);
  await page.evaluate(() => {
    const hooks = (globalThis as unknown as { __nen: NenHooks }).__nen.hud;
    if (!hooks) throw new Error('Missing __nen.hud');
    hooks.setVisible(true);
  });
  await expect(hud(page)).toBeVisible();

  await openMore(page);
  await exportRow(page).scrollIntoViewIfNeeded();
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await expect(exportRow(page)).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, testInfo, `hf6-more-menu-1180x820-${scheme}`);
  }
  await setColorScheme(page, 'light');
  await page.keyboard.press('Escape');
  await expect(moreMenu(page)).toHaveCount(0);

  await page.setViewportSize({ width: 1366, height: 1024 });
  await openMore(page);
  await exportRow(page).scrollIntoViewIfNeeded();
  await expect(exportRow(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(moreMenu(page)).toHaveCount(0);

  // Compact (a narrow Split View): the menu is a sheet, and the row is there too.
  await page.setViewportSize({ width: 375, height: 820 });
  await openMore(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  const row = exportRow(page);
  await row.scrollIntoViewIfNeeded();
  await settleTransitions(page);
  await expect(row).toBeVisible();
  const box = await row.boundingBox();
  if (!box) throw new Error('no Export ink trace row box');
  expect(box.height).toBeGreaterThanOrEqual(44);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'hf6-more-menu-375x820-compact-light');
});
