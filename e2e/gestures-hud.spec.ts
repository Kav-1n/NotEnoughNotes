import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { fingerTap, type TouchPoint } from './support/fingers.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady, type Locator, type Page } from './support/test.ts';

// B12 diagnostics HUD and scribble-to-erase E2E (INK-9, INK-6, HIST-1): the ⌥⇧⌘D toggle and its device setting, the
// session-only `?hud=1` flag, a HUD that never takes input from the canvas, its touch details, and a scribble that
// erases the ink under it in one Undo step while cursive loops are kept. Points are relative to `.viewport`.

type ModKey = 'Meta' | 'Control';

interface HitEl {
  closest: (selector: string) => HitEl | null;
}

interface NenHooks {
  readonly services: {
    readonly services: {
      readonly device: { get: (key: string) => unknown };
      readonly prefs: {
        readonly accessor: { get: (key: string) => Readonly<Record<string, unknown>> };
      };
      readonly keymap: {
        readonly platform: 'apple' | 'other';
        whenLoaded: () => Promise<unknown>;
      };
    };
  };
  readonly editor?: { snapshot: (topic: string) => unknown };
  readonly hud?: {
    setVisible: (on: boolean) => void;
    visible: () => boolean;
  };
}

interface HudWindow {
  readonly __nen: NenHooks;
  readonly document: {
    elementFromPoint: (x: number, y: number) => HitEl | null;
    querySelector: (selector: string) => HitEl | null;
  };
  getComputedStyle: (el: HitEl) => { readonly pointerEvents: string };
}

/** The full touch projects; `@layout` bodies run only on the layout matrix (B5 convention). */
const FULL = ['webkit-landscape', 'webkit-portrait', 'chromium-landscape'];

/** Two fingertips 120 px apart, mid-canvas. */
const TWO: readonly TouchPoint[] = [
  { x: 320, y: 420 },
  { x: 440, y: 420 },
];

function canvas(page: Page): Locator {
  return page.locator('.viewport');
}

function hud(page: Page): Locator {
  return page.getByRole('region', { name: 'Diagnostics' });
}

/** Loads the lazy keymap and returns the platform's command key. */
async function keymapMod(page: Page): Promise<ModKey> {
  return page.evaluate(async () => {
    const keymap = (globalThis as unknown as HudWindow).__nen.services.services.keymap;
    await keymap.whenLoaded();
    return keymap.platform === 'apple' ? 'Meta' : 'Control';
  });
}

async function deviceValue(page: Page, key: string): Promise<unknown> {
  return page.evaluate(
    (k) => (globalThis as unknown as HudWindow).__nen.services.services.device.get(k),
    key,
  );
}

/** The engine's active tool id (`snapshot('tool').activeId`, as B3's specs read it). */
async function activeToolId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      (
        (globalThis as unknown as HudWindow).__nen.editor?.snapshot('tool') as
          { readonly activeId?: string } | undefined
      )?.activeId ?? null,
  );
}

/** Shows the HUD through the e2e-only hook (a session force; the device setting is not written). */
async function forceHud(page: Page): Promise<void> {
  await page.evaluate(() => {
    const hooks = (globalThis as unknown as HudWindow).__nen.hud;
    if (!hooks) throw new Error('Missing __nen.hud');
    hooks.setVisible(true);
  });
  await expect(hud(page)).toBeVisible();
}

/** A horizontal pen line at `y` (relative to the canvas), drawn in real time over about 64 ms. */
async function penLine(page: Page, y: number, x0 = 200, x1 = 420): Promise<void> {
  const points: PenStrokePoint[] = [];
  for (let i = 0; i <= 8; i++) points.push({ x: x0 + ((x1 - x0) * i) / 8, y, delayMs: i ? 8 : 0 });
  await drawPenStroke(page, canvas(page), points);
}

/** A handwritten-looking word: a wavy line 100 px wide at y 300. */
function word(): PenStrokePoint[] {
  const points: PenStrokePoint[] = [];
  for (let i = 0; i <= 20; i++) {
    points.push({ x: 230 + i * 5, y: 300 + 8 * Math.sin(i * 0.9), delayMs: i ? 8 : 0 });
  }
  return points;
}

/** A zigzag of 10 near-vertical legs (y 260 ↔ 340) across the word, 4 samples a leg, 8 ms apart. */
function zigzag(): PenStrokePoint[] {
  const points: PenStrokePoint[] = [{ x: 220, y: 260, delayMs: 0 }];
  for (let leg = 0; leg < 10; leg++) {
    const x0 = 220 + leg * 12;
    const fromY = leg % 2 === 0 ? 260 : 340;
    const toY = leg % 2 === 0 ? 340 : 260;
    for (let s = 1; s <= 4; s++) {
      points.push({ x: x0 + (12 * s) / 4, y: fromY + ((toY - fromY) * s) / 4, delayMs: 8 });
    }
  }
  return points;
}

/**
 * Cursive-like loops over the word: five coils that always turn the same way. The path is about 5.3 × its bounds
 * diagonal, so the length rule alone would take it for a scribble; only its one-way turning keeps it.
 */
function loops(): PenStrokePoint[] {
  const points: PenStrokePoint[] = [];
  const advance = 20 / (2 * Math.PI);
  for (let i = 0; i <= 80; i++) {
    const t = (i * Math.PI) / 8;
    points.push({
      x: 220 + advance * t - 25 * Math.sin(t),
      y: 300 - 25 * Math.cos(t),
      delayMs: i ? 8 : 0,
    });
  }
  return points;
}

test('[INK-9] ⌥⇧⌘D shows and hides the diagnostics HUD and saves the choice; the HUD never takes canvas input', async ({
  page,
}) => {
  await openEditor(page);
  const mod = await keymapMod(page);
  const panel = hud(page);
  await expect(panel).toHaveCount(0);
  expect(await deviceValue(page, 'diagnostics.hud')).toBe(false);

  await page.keyboard.press(`${mod}+Alt+Shift+KeyD`);
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-testid', 'diagnostics-hud');
  await expect.poll(() => deviceValue(page, 'diagnostics.hud')).toBe(true);
  await expect(panel.locator('dd[data-metric="pen"]')).toHaveText('No pen input yet');

  const box = await panel.boundingBox();
  if (!box) throw new Error('no HUD box');
  // Hit testing passes through the HUD to the canvas at its centre and near each corner.
  const probes = [
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { x: box.x + 6, y: box.y + 6 },
    { x: box.x + box.width - 6, y: box.y + 6 },
    { x: box.x + 6, y: box.y + box.height - 6 },
    { x: box.x + box.width - 6, y: box.y + box.height - 6 },
  ];
  const hits = await page.evaluate((points) => {
    const g = globalThis as unknown as HudWindow;
    const section = g.document.querySelector('[data-testid="diagnostics-hud"]');
    if (!section) throw new Error('no HUD');
    return {
      pointerEvents: g.getComputedStyle(section).pointerEvents,
      hits: points.map((p) => {
        const el = g.document.elementFromPoint(p.x, p.y);
        return {
          inHud: el?.closest('[data-testid="diagnostics-hud"]') != null,
          inCanvas: el?.closest('.viewport') != null,
        };
      }),
    };
  }, probes);
  expect(hits.pointerEvents).toBe('none');
  for (const hit of hits.hits) expect(hit).toEqual({ inHud: false, inCanvas: true });

  // A real mouse drag straight across the part of the HUD that covers the page draws on the page beneath it.
  const sheet = await page.getByRole('group', { name: 'Page 1 of 1' }).boundingBox();
  if (!sheet) throw new Error('no page box');
  const left = Math.max(box.x, sheet.x) + 12;
  const right = Math.min(box.x + box.width, sheet.x + sheet.width) - 12;
  const y = box.y + box.height / 2;
  expect(right - left).toBeGreaterThan(60);
  expect(y).toBeGreaterThan(sheet.y + 12);
  expect(y).toBeLessThan(sheet.y + sheet.height - 12);
  await page.mouse.move(left, y);
  await page.mouse.down();
  await page.mouse.move(right, y, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => strokeCount(page)).toBe(1);

  await page.keyboard.press(`${mod}+Alt+Shift+KeyD`);
  await expect(panel).toHaveCount(0);
  await expect.poll(() => deviceValue(page, 'diagnostics.hud')).toBe(false);
});

test('[INK-9] ?hud=1 shows the HUD for the session without saving the setting', async ({
  page,
}) => {
  const id = await openEditor(page);
  await page.goto(`./?hud=1#/n/${id}`);
  await waitForAppReady(page);
  await expect(canvas(page)).toBeVisible();
  await expect(hud(page)).toBeVisible();
  expect(await deviceValue(page, 'diagnostics.hud')).toBe(false);
  expect(
    await page.evaluate(() => (globalThis as unknown as HudWindow).__nen.hud?.visible() ?? null),
  ).toBe(true);

  // Without the flag the next launch follows the (unchanged) setting.
  await page.goto(`./#/n/${id}`);
  await waitForAppReady(page);
  await expect(canvas(page)).toBeVisible();
  await expect(hud(page)).toHaveCount(0);
  expect(await deviceValue(page, 'diagnostics.hud')).toBe(false);
});

test('[INK-9][GEST-1] the HUD shows the pen pose, each touch with its claim, and the last gesture', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === 'webkit-portrait',
    'Touch checks run on webkit-landscape and chromium-landscape',
  );
  await openEditor(page);
  await forceHud(page);
  const panel = hud(page);
  await penLine(page, 300);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await expect(panel.locator('dd[data-metric="pen"]')).toContainText('pressure');
  // Past the 300 ms pen lockout before the fingers land.
  await page.waitForTimeout(600);

  await fingerTap(canvas(page), TWO);
  await expect(panel.locator('li[data-claim="gesture"]')).toHaveCount(2);
  await expect(panel.locator('p[data-metric="lastGesture"]')).toHaveText(
    'Last gesture: 2-Finger Undo',
  );
  await expect.poll(() => strokeCount(page)).toBe(0);
  // Lifted contacts stay listed for a moment, then clear; the last gesture stays.
  await expect(panel.locator('li[data-claim]')).toHaveCount(0, { timeout: 5_000 });
  await expect(panel.locator('p[data-metric="lastGesture"]')).toBeVisible();
});

test('[INK-6][HIST-1] a scribble over a word erases it in one Undo step; cursive loops over it are kept', async ({
  page,
}) => {
  await openEditor(page);
  const enabled = await page.evaluate(
    () =>
      (globalThis as unknown as HudWindow).__nen.services.services.prefs.accessor.get('gestures')[
        'scribbleErase.enabled'
      ],
  );
  expect(enabled).toBe(true);
  const vp = canvas(page);
  const tool = await activeToolId(page);
  expect(tool).not.toBeNull();

  await drawPenStroke(page, vp, word());
  await expect.poll(() => strokeCount(page)).toBe(1);
  await drawPenStroke(page, vp, zigzag());
  // The word is erased and the scribble itself leaves no ink.
  await expect.poll(() => strokeCount(page)).toBe(0);
  await page.waitForTimeout(300);
  expect(await strokeCount(page)).toBe(0);
  // The erase never touches the tool: the pen stays, and B3's eraser "Return to previous tool" is not tripped.
  expect(await activeToolId(page)).toBe(tool);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => strokeCount(page)).toBe(1);
  await expect(page.getByText('Undid scribble erase', { exact: true }).first()).toBeAttached();

  await drawPenStroke(page, vp, loops());
  await expect.poll(() => strokeCount(page)).toBe(2);
  await page.waitForTimeout(300);
  expect(await strokeCount(page)).toBe(2);
  expect(await activeToolId(page)).toBe(tool);
});

test('[INK-9] the HUD passes axe in light and dark', async ({ page }, testInfo) => {
  await openEditor(page);
  await penLine(page, 300);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await forceHud(page);
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await expectNoAxeViolations(page);
    await shot(page, testInfo, `hud-${scheme}`);
  }
});

// The layout projects (@layout) run only tagged specs: same checks, once per layout project.
test('[INK-9] @layout the HUD fits the layout matrix and passes R10 and axe', async ({
  page,
}, testInfo) => {
  test.skip(FULL.includes(testInfo.project.name), 'full projects run the untagged spec');
  await openEditor(page);
  await penLine(page, 300);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await forceHud(page);
  await settleTransitions(page);
  const size = page.viewportSize();
  const box = await hud(page).boundingBox();
  if (!size || !box) throw new Error('no HUD box');
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width + 0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height + 0.5);
  // It clears the top toolbar lane, including the compact lane under the window controls.
  const lane = await page.locator('header[data-toolbar-row]').boundingBox();
  if (!lane) throw new Error('no toolbar lane');
  expect(box.y).toBeGreaterThanOrEqual(lane.y + lane.height + 8);
  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'hud');
});
