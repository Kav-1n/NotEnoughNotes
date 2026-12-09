import { INPUT_CONFIG } from '../../src/engine/input/config.ts';
import { expectNoAxeViolations } from '../support/axe.ts';
import { fingerPinchTimed, fingerTap } from '../support/fingers.ts';
import { setColorScheme } from '../support/media.ts';
import { drawPenStroke } from '../support/pen.ts';
import { shot } from '../support/shot.ts';
import { expect, test, waitForAppReady } from '../support/test.ts';

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const WELCOME_PAGE_W = 595;
const WELCOME_PAGE_H = 842;

// Mirrors src/app/onboarding/welcomeLayout.ts (train-12 8cbdda0 values, unchanged)
const PAGE1_PROTECTED: readonly Rect[] = [
  { x: 48, y: 120, w: 499, h: 94 }, // masthead (title + byline + sub)
  { x: 48, y: 262, w: 499, h: 160 }, // ex1Zone
  { x: 48, y: 494, w: 499, h: 160 }, // ex2Zone
];
const PAGE2_PROTECTED: readonly Rect[] = [
  { x: 48, y: 102, w: 499, h: 176 }, // ex3Zone
  { x: 48, y: 346, w: 499, h: 184 }, // ex4Zone
];
// Measured against train-12 8cbdda0 (welcomeLayout.ts 120 pt top reserve, no compact chrome inset at >= 600 px).
// Real rendered masthead title and first exercise prompt top edges must stay no lower than these baselines (+8 px).
const BASE_WELCOME_TOP_LIMITS: Readonly<
  Record<number, { readonly mastheadTop: number; readonly ex1PromptTop: number }>
> = {
  1180: { mastheadTop: 265, ex1PromptTop: 460 },
  820: { mastheadTop: 185, ex1PromptTop: 320 },
};
const BASE_TOP_TOLERANCE_PX = 8;

// Wait past the default post-pen palm handover window (same 250 ms value as PALM_KEY_RANGES['palm.handoverMs'].defaultValue;
// imported from zero-dependency src/engine/input/config.ts so tsconfig.node.json does not pull DOM types) plus 50 ms settle.
const POST_PEN_HANDOVER_WAIT_MS = INPUT_CONFIG.handoverMs.value + 50;

const EX1_ZONE: Rect = { x: 48, y: 262, w: 499, h: 160 };
const EX3_ZONE: Rect = { x: 48, y: 102, w: 499, h: 176 };
const EX4_ZONE: Rect = { x: 48, y: 346, w: 499, h: 184 };
const EX5_ZONE: Rect = { x: 48, y: 128, w: 499, h: 240 };

function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function pageRectToScreen(
  pageBox: { x: number; y: number; width: number; height: number },
  r: Rect,
): Rect {
  const sx = pageBox.width / WELCOME_PAGE_W;
  const sy = pageBox.height / WELCOME_PAGE_H;
  return {
    x: pageBox.x + r.x * sx,
    y: pageBox.y + r.y * sy,
    w: r.w * sx,
    h: r.h * sy,
  };
}

function parseRgba(css: string): { r: number; g: number; b: number; a: number } {
  const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/.exec(css);
  if (!m) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] === undefined ? 1 : Number(m[4]),
  };
}

function relativeLuminance(rgb: { r: number; g: number; b: number }): number {
  const toLin = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(rgb.r) + 0.7152 * toLin(rgb.g) + 0.0722 * toLin(rgb.b);
}

function contrastRatio(
  fg: { r: number; g: number; b: number },
  bg: { r: number; g: number; b: number },
): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

interface DomProbeGlobals {
  document: {
    documentElement: unknown;
    querySelector(sel: string): unknown;
    createElement(tag: string): { style: { color: string }; remove(): void };
    body: { appendChild(el: unknown): void };
  };
  getComputedStyle(el: unknown): {
    backgroundColor: string;
    color: string;
    borderTopColor: string;
  };
}

test.describe('[ONB-1] Clean first run, overlay geometry, rotation, synthetic exercises, keyboard run, Skip, and Reopen', () => {
  test.use({ firstRun: true });

  test('[ONB-1] overlay clears masthead & zones at 320/820/1180, dark pill contrast, rotation no-op, and all 5 exercises via synthetic input (Rulings 1, 2, 4, 8)', async ({
    page,
  }, testInfo) => {
    await setColorScheme(page, 'light');
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto('./');
    await waitForAppReady(page);

    await expect(page).toHaveURL(/#\/n\/Welcome000000001/);
    const overlay = page.getByTestId('welcome-overlay');
    const pill = page.getByTestId('welcome-progress-pill');
    await expect(overlay).toBeVisible();
    await expect(pill).toContainText('0 of 5 done');

    // Ruling 2 + V1 (:546, :568): closed overlay intersects neither masthead, visible zones, nor page indicator;
    // at 320x820 masthead title and open panel also clear the top toolbar capsule.
    const sizes = [
      { width: 1180, height: 820, tag: '1180x820' },
      { width: 820, height: 1180, tag: '820x1180' },
      { width: 375, height: 820, tag: '375x820' },
      { width: 320, height: 820, tag: '320x820' },
    ] as const;

    for (const sz of sizes) {
      await page.setViewportSize({ width: sz.width, height: sz.height });
      // Wait a frame for fit-width camera re-fit
      await page.waitForTimeout(150);

      const overlayBox = await overlay.boundingBox();
      const page1Box = await page.getByRole('group', { name: 'Page 1 of 3' }).boundingBox();
      const indicatorBox = await page
        .locator('button[aria-label*="page navigator"]')
        .first()
        .boundingBox();
      expect(overlayBox).not.toBeNull();
      expect(page1Box).not.toBeNull();
      expect(indicatorBox).not.toBeNull();
      if (overlayBox && page1Box && indicatorBox) {
        const ovRect: Rect = {
          x: overlayBox.x,
          y: overlayBox.y,
          w: overlayBox.width,
          h: overlayBox.height,
        };
        const indRect: Rect = {
          x: indicatorBox.x,
          y: indicatorBox.y,
          w: indicatorBox.width,
          h: indicatorBox.height,
        };
        expect(
          rectsIntersect(ovRect, indRect),
          `closed overlay intersects page indicator at ${sz.tag}`,
        ).toBe(false);
        for (const r of PAGE1_PROTECTED) {
          const sr = pageRectToScreen(page1Box, r);
          expect(
            rectsIntersect(ovRect, sr),
            `closed overlay ${JSON.stringify(ovRect)} intersects page 1 protected rect ${JSON.stringify(sr)} (page1=${JSON.stringify(page1Box)}) at ${sz.tag}`,
          ).toBe(false);
        }
        const page2Box = await page.getByRole('group', { name: 'Page 2 of 3' }).boundingBox();
        if (page2Box) {
          for (const r of PAGE2_PROTECTED) {
            const sr = pageRectToScreen(page2Box, r);
            expect(
              rectsIntersect(ovRect, sr),
              `closed overlay intersects page 2 zone at ${sz.tag}`,
            ).toBe(false);
          }
        }
        const baseLimits = BASE_WELCOME_TOP_LIMITS[sz.width];
        if (baseLimits) {
          const mastheadDom = await page
            .getByText('NotEnoughNotes', { exact: true })
            .first()
            .boundingBox();
          const ex1PromptDom = await page
            .getByText('1. Write your name with Apple Pencil')
            .first()
            .boundingBox();
          expect(mastheadDom).not.toBeNull();
          expect(ex1PromptDom).not.toBeNull();
          if (mastheadDom && ex1PromptDom) {
            expect(
              mastheadDom.y,
              `rendered masthead top (${mastheadDom.y.toFixed(1)}px) sank below train-12 baseline (${String(baseLimits.mastheadTop)}+${String(BASE_TOP_TOLERANCE_PX)}px) at ${sz.tag}`,
            ).toBeLessThanOrEqual(baseLimits.mastheadTop + BASE_TOP_TOLERANCE_PX);
            expect(
              ex1PromptDom.y,
              `rendered ex1 prompt top (${ex1PromptDom.y.toFixed(1)}px) sank below train-12 baseline (${String(baseLimits.ex1PromptTop)}+${String(BASE_TOP_TOLERANCE_PX)}px) at ${sz.tag}`,
            ).toBeLessThanOrEqual(baseLimits.ex1PromptTop + BASE_TOP_TOLERANCE_PX);
          }
        }
        if (sz.width === 320) {
          const tbBox = await page.locator('[role="toolbar"]').first().boundingBox();
          const mastheadDom = await page
            .getByText('NotEnoughNotes', { exact: true })
            .first()
            .boundingBox();
          expect(tbBox).not.toBeNull();
          expect(mastheadDom).not.toBeNull();
          if (tbBox && mastheadDom) {
            const tbRect: Rect = { x: tbBox.x, y: tbBox.y, w: tbBox.width, h: tbBox.height };
            const mastheadScreen: Rect = {
              x: mastheadDom.x,
              y: mastheadDom.y,
              w: mastheadDom.width,
              h: mastheadDom.height,
            };
            expect(
              rectsIntersect(tbRect, mastheadScreen),
              `toolbar capsule intersects Welcome masthead title at ${sz.tag}`,
            ).toBe(false);
          }
        }
      }

      await shot(page, testInfo, `B13/welcome-closed-${sz.tag}-light`);
      await pill.click();
      const panel = page.getByTestId('welcome-exercises-panel');
      await expect(panel).toBeVisible();
      if (sz.width === 320) {
        const panelBox = await panel.boundingBox();
        const tbBox = await page.locator('[role="toolbar"]').first().boundingBox();
        expect(panelBox).not.toBeNull();
        expect(tbBox).not.toBeNull();
        if (panelBox && tbBox) {
          expect(
            rectsIntersect(
              { x: panelBox.x, y: panelBox.y, w: panelBox.width, h: panelBox.height },
              { x: tbBox.x, y: tbBox.y, w: tbBox.width, h: tbBox.height },
            ),
            `open Welcome panel intersects toolbar capsule at ${sz.tag}`,
          ).toBe(false);
        }
      }
      await shot(page, testInfo, `B13/welcome-open-${sz.tag}-light`);
      await pill.click();
      await expect(panel).toBeHidden();
    }

    // V1 (:546): left-handed (.containerLeft) compact overlay also clears B4's page indicator
    await page.setViewportSize({ width: 320, height: 820 });
    await page.evaluate(async () => {
      const nen = (
        globalThis as unknown as {
          __nen?: {
            services?: { services: { device: { set: (k: string, v: unknown) => Promise<void> } } };
          };
        }
      ).__nen;
      await nen?.services?.services.device.set('handedness', 'left');
    });
    await expect(overlay).toHaveAttribute('data-hand', 'left');
    await page.waitForTimeout(150);
    const leftOvBox = await overlay.boundingBox();
    const leftIndBox = await page
      .locator('button[aria-label*="page navigator"]')
      .first()
      .boundingBox();
    expect(leftOvBox).not.toBeNull();
    expect(leftIndBox).not.toBeNull();
    if (leftOvBox && leftIndBox) {
      expect(
        rectsIntersect(
          { x: leftOvBox.x, y: leftOvBox.y, w: leftOvBox.width, h: leftOvBox.height },
          { x: leftIndBox.x, y: leftIndBox.y, w: leftIndBox.width, h: leftIndBox.height },
        ),
        'left-handed compact overlay intersects page indicator at 320x820',
      ).toBe(false);
    }
    await page.evaluate(async () => {
      const nen = (
        globalThis as unknown as {
          __nen?: {
            services?: { services: { device: { set: (k: string, v: unknown) => Promise<void> } } };
          };
        }
      ).__nen;
      await nen?.services?.services.device.set('handedness', 'right');
    });

    // Ruling 4: resizing from 1180x820 -> 820x1180 never ticks ex5
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.waitForTimeout(150);
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.waitForTimeout(150);
    await expect(pill).toContainText('0 of 5 done');

    // Ruling 1: dark theme pill contrast on hover (chromium) and after tap (webkit-portrait)
    await setColorScheme(page, 'dark');
    await shot(page, testInfo, 'B13/welcome-closed-820x1180-dark');
    await pill.hover();
    await shot(page, testInfo, 'B13/welcome-dark-pill-hover');
    const hoveredColors = await page.evaluate(() => {
      const g = globalThis as unknown as DomProbeGlobals;
      const el = g.document.querySelector('[data-testid="welcome-progress-pill"]');
      if (!el) return null;
      const st = g.getComputedStyle(el);
      return { bg: st.backgroundColor, fg: st.color };
    });
    expect(hoveredColors).not.toBeNull();
    if (hoveredColors) {
      const bg = parseRgba(hoveredColors.bg);
      const fg = parseRgba(hoveredColors.fg);
      expect(bg.a).toBe(1);
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    }

    // Tap pill in dark mode and verify background alpha 1 and >= 4.5:1 contrast
    await pill.click();
    await expect(page.getByTestId('welcome-exercises-panel')).toBeVisible();
    await shot(page, testInfo, 'B13/welcome-dark-pill-tapped');
    const tappedColors = await page.evaluate(() => {
      const g = globalThis as unknown as DomProbeGlobals;
      const el = g.document.querySelector('[data-testid="welcome-progress-pill"]');
      if (!el) return null;
      const st = g.getComputedStyle(el);
      return { bg: st.backgroundColor, fg: st.color };
    });
    if (tappedColors) {
      const bg = parseRgba(tappedColors.bg);
      const fg = parseRgba(tappedColors.fg);
      expect(bg.a).toBe(1);
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    }
    await expectNoAxeViolations(page);
    await setColorScheme(page, 'light');
    await expectNoAxeViolations(page);

    // Back to 1180x820 for synthetic 5-exercise run
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.waitForTimeout(150);

    // Ruling 2 & 8: with panel open, a pen stroke on visible part of ex1 zone collapses panel AND draws (completing ex1)
    const canvas = page.getByRole('group', { name: 'Notebook canvas' });
    const canvasBox = await canvas.boundingBox();
    const p1Box = await page.getByRole('group', { name: 'Page 1 of 3' }).boundingBox();
    expect(canvasBox).not.toBeNull();
    expect(p1Box).not.toBeNull();
    if (canvasBox && p1Box) {
      const ex1Screen = pageRectToScreen(p1Box, EX1_ZONE);
      const relX = ex1Screen.x - canvasBox.x + 40;
      const relY = ex1Screen.y - canvasBox.y + ex1Screen.h / 2;
      await drawPenStroke(page, canvas, [
        { x: relX, y: relY, pressure: 0.5 },
        { x: relX + 40, y: relY + 10, pressure: 0.6, delayMs: 12 },
        { x: relX + 80, y: relY - 5, pressure: 0.55, delayMs: 12 },
      ]);
    }
    await expect(page.getByTestId('welcome-exercises-panel')).toBeHidden();
    await expect(pill).toContainText('1 of 5 done');

    // Ruling 1: verify done exercise row border & icon match --status-success
    await pill.click();
    const doneRowCheck = await page.evaluate(() => {
      const g = globalThis as unknown as DomProbeGlobals;
      const probe = g.document.createElement('div');
      probe.style.color = 'var(--status-success)';
      g.document.body.appendChild(probe);
      const expected = g.getComputedStyle(probe).color;
      probe.remove();
      const row = g.document.querySelector('[data-testid="welcome-ex-ex1"]');
      const icon = g.document.querySelector('[data-testid="welcome-ex-ex1"] svg');
      return {
        expected,
        border: row ? g.getComputedStyle(row).borderTopColor : null,
        iconColor: icon ? g.getComputedStyle(icon).color : null,
      };
    });
    expect(doneRowCheck.border).toBe(doneRowCheck.expected);
    expect(doneRowCheck.iconColor).toBe(doneRowCheck.expected);
    await pill.click();

    // ex2: 2-finger tap for Undo (wait past post-pen palm handover window)
    await page.waitForTimeout(POST_PEN_HANDOVER_WAIT_MS);
    if (canvasBox && p1Box) {
      const ex1Screen = pageRectToScreen(p1Box, EX1_ZONE);
      const cx = ex1Screen.x - canvasBox.x + ex1Screen.w / 2;
      const cy = ex1Screen.y - canvasBox.y + ex1Screen.h / 2;
      await fingerTap(canvas, [
        { x: cx - 30, y: cy },
        { x: cx + 30, y: cy },
      ]);
    }
    await expect(pill).toContainText('2 of 5 done');

    // Navigate to Page 2 for ex3 (scribble erase) & ex4 (draw & hold circle)
    await page.locator('#nen-main').focus();
    await page.keyboard.press('PageDown');
    await expect(page.getByRole('button', { name: /2 of 3, page navigator/ })).toBeVisible();
    await page.waitForTimeout(450);
    await shot(page, testInfo, 'B13/welcome-zones-typo-page2');

    const p2Box = await page.getByRole('group', { name: 'Page 2 of 3' }).boundingBox();
    expect(p2Box).not.toBeNull();
    if (canvasBox && p2Box) {
      // ex3: dense 14-leg zigzag scribble spanning the full seeded typo in ex3Zone
      const ex3Screen = pageRectToScreen(p2Box, EX3_ZONE);
      const tx = ex3Screen.x - canvasBox.x + ex3Screen.w * 0.22;
      const ty = ex3Screen.y - canvasBox.y + ex3Screen.h * 0.5;
      const legW = (ex3Screen.w * 0.56) / 14;
      const halfH = ex3Screen.h * 0.34;
      const scribblePts: { x: number; y: number; pressure: number; delayMs: number }[] = [
        { x: tx, y: ty - halfH, pressure: 0.6, delayMs: 0 },
      ];
      for (let leg = 0; leg < 14; leg++) {
        const x0 = tx + leg * legW;
        const fromY = leg % 2 === 0 ? ty - halfH : ty + halfH;
        const toY = leg % 2 === 0 ? ty + halfH : ty - halfH;
        for (let s = 1; s <= 4; s++) {
          scribblePts.push({
            x: x0 + (legW * s) / 4,
            y: fromY + ((toY - fromY) * s) / 4,
            pressure: 0.6,
            delayMs: 8,
          });
        }
      }
      await drawPenStroke(page, canvas, scribblePts);
      await expect(pill).toContainText('3 of 5 done');

      // Scroll slightly down on Page 2 so ex4Zone is fully centered in the 820px viewport
      await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
      await page.mouse.wheel(0, 260);
      await page.waitForTimeout(250);
      const p2BoxAfterScroll = await page.getByRole('group', { name: 'Page 2 of 3' }).boundingBox();
      expect(p2BoxAfterScroll).not.toBeNull();
      if (p2BoxAfterScroll) {
        // ex4: draw a circle in ex4Zone and hold >= 500 ms for shape snap
        const ex4Screen = pageRectToScreen(p2BoxAfterScroll, EX4_ZONE);
        const cx = ex4Screen.x - canvasBox.x + ex4Screen.w / 2;
        const cy = ex4Screen.y - canvasBox.y + ex4Screen.h / 2;
        const r = Math.min(ex4Screen.w, ex4Screen.h) * 0.28;
        const pts: { x: number; y: number; pressure: number; delayMs?: number }[] = [];
        const steps = 20;
        for (let i = 0; i <= steps; i++) {
          const theta = (i / steps) * Math.PI * 2;
          pts.push({
            x: cx + Math.cos(theta) * r,
            y: cy + Math.sin(theta) * r,
            pressure: 0.55,
            ...(i > 0 ? { delayMs: 10 } : {}),
          });
        }
        // Hold at end for 550 ms so hold-to-snap triggers
        pts.push({ x: cx + r, y: cy, pressure: 0.55, delayMs: 550 });
        await drawPenStroke(page, canvas, pts);
        await expect(pill).toContainText('4 of 5 done');
      }
    }

    // Navigate to Page 3 for ex5 (two-finger pinch in ex5Zone); wait past palm penLockoutMs after ex4's pen stroke
    await page.locator('#nen-main').focus();
    await page.keyboard.press('PageDown');
    await expect(page.getByRole('button', { name: /3 of 3, page navigator/ })).toBeVisible();
    await page.waitForTimeout(900);
    const p3Box = await page.getByRole('group', { name: 'Page 3 of 3' }).boundingBox();
    expect(p3Box).not.toBeNull();
    if (canvasBox && p3Box) {
      const ex5Screen = pageRectToScreen(p3Box, EX5_ZONE);
      const cx = ex5Screen.x - canvasBox.x + ex5Screen.w / 2;
      const cy = Math.min(
        canvasBox.height - 80,
        Math.max(120, ex5Screen.y - canvasBox.y + ex5Screen.h / 2),
      );
      await fingerPinchTimed(canvas, {
        center: { x: cx, y: cy },
        startDistance: 90,
        endDistance: 220,
        steps: 8,
        stepMs: 20,
        restMs: 120,
      });
    }
    await expect(pill).toContainText('5 of 5 done');
    await expect(page.getByTestId('welcome-skip-cta')).toContainText('Start writing');
  });

  test('[ONB-1] keyboard-only parity run (ex3 -> ex2 -> ex4 -> ex5), Skip hides overlay across reload, and Help Reopen restores it (Rulings 5, 8, 11)', async ({
    page,
  }) => {
    await page.goto('./');
    await waitForAppReady(page);

    await expect(page).toHaveURL(/#\/n\/Welcome000000001/);
    const pill = page.getByTestId('welcome-progress-pill');
    await pill.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('welcome-exercises-panel')).toBeVisible();

    // Keyboard order: ex3 (deletes typo), ex2 (undoes deletion, ex3 stays done), ex4 (selects shape), ex5 (zoomIn)
    for (const ex of ['ex3', 'ex2', 'ex4', 'ex5'] as const) {
      const btn = page.getByTestId(`welcome-parity-${ex}`);
      await btn.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId(`welcome-ex-${ex}`)).toHaveAttribute('data-done', 'true');
    }
    await expect(pill).toContainText('4 of 5 done');

    // Ruling 11: Skip navigates to Library; after reload + opening Welcome from Library, overlay stays hidden
    await page.getByTestId('welcome-skip-cta').click();
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();

    await page.reload();
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();

    await page.getByText('Welcome to NotEnoughNotes').first().click();
    await expect(page).toHaveURL(/#\/n\/Welcome000000001/);
    await expect(page.getByTestId('welcome-overlay')).toBeHidden();

    // Reopen Welcome from Settings -> Help clears onboarding.completed and shows overlay again
    await page.goto('./#/settings/help');
    await waitForAppReady(page);
    await page.getByTestId('settings-help-reopen-welcome').click();
    await expect(page).toHaveURL(/#\/n\/Welcome000000001/);
    await expect(page.getByTestId('welcome-overlay')).toBeVisible();
  });
});

// Mirrors TIP_QUIET_MS in src/app/onboarding/tips.ts (T11c; tips.test.ts pins its value): a tip shows only once the
// live region has been quiet this long, so each check that no tip shows waits that long plus a second, then looks
// once. toBeHidden() would retry until the tip's toast closes itself after 3.5 s, so it could never fail.
const TIP_QUIET_MS = 1_500;

test.describe('[ONB-2] Contextual one-time tips', () => {
  test('[ONB-2] shows once on trigger and never on second trigger (Ruling 8)', async ({ page }) => {
    // 1. Trigger once -> shows; second trigger -> shows nothing
    await page.goto('./#/');
    await waitForAppReady(page);

    await page.keyboard.press('k');
    const toast = page.getByTestId('nen-toast-pill');
    await expect(toast).toContainText('Tip: Press ⌘/ anytime for keyboard shortcuts');
    // Wait for toast to auto-dismiss or dismiss it, then press again -> nothing shows
    await page.reload();
    await waitForAppReady(page);
    await page.keyboard.press('k');
    await page.waitForTimeout(TIP_QUIET_MS + 1_000);
    expect(await toast.isVisible()).toBe(false);
  });

  test('[ONB-2] never shows while a pen contact is held', async ({ page }) => {
    await page.goto('./#/');
    await waitForAppReady(page);

    // Hold a synthetic pen contact on documentElement -> keydown while contact is held must not show toast
    await page.evaluate(() => {
      const PointerEventCtor = (
        globalThis as unknown as {
          PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
        }
      ).PointerEvent;
      const docEl = (
        globalThis as unknown as {
          document: { documentElement: { dispatchEvent(ev: unknown): boolean } };
        }
      ).document.documentElement;
      docEl.dispatchEvent(
        new PointerEventCtor('pointerdown', {
          bubbles: true,
          pointerId: 77,
          pointerType: 'pen',
          clientX: 200,
          clientY: 200,
          pressure: 0.5,
        }),
      );
    });
    await page.keyboard.press('k');
    await page.waitForTimeout(TIP_QUIET_MS + 1_000);
    expect(await page.getByTestId('nen-toast-pill').isVisible()).toBe(false);

    // Release pen contact -> tip now shows after the 150 ms idle gate and 1.5 s quiet window
    await page.evaluate(() => {
      const PointerEventCtor = (
        globalThis as unknown as {
          PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
        }
      ).PointerEvent;
      const docEl = (
        globalThis as unknown as {
          document: { documentElement: { dispatchEvent(ev: unknown): boolean } };
        }
      ).document.documentElement;
      docEl.dispatchEvent(
        new PointerEventCtor('pointerup', {
          bubbles: true,
          pointerId: 77,
          pointerType: 'pen',
          clientX: 200,
          clientY: 200,
          pressure: 0,
        }),
      );
    });
    await expect(page.getByTestId('nen-toast-pill')).toContainText(
      'Tip: Press ⌘/ anytime for keyboard shortcuts',
    );
  });

  test('[ONB-2] never shows when the tips switch is off', async ({ page }) => {
    // Its own test (T11c): tips.shown starts empty, so only the tips-off guard can stop the tip.
    // Turn tips off in Settings -> General, reload, trigger -> nothing shows
    await page.goto('./#/settings/general');
    await waitForAppReady(page);
    const tipsSwitch = page.locator('[data-testid="settings-row-tips"] [role="switch"]');
    await expect(tipsSwitch).toHaveAttribute('aria-checked', 'true');
    await tipsSwitch.click();
    await expect(tipsSwitch).toHaveAttribute('aria-checked', 'false');

    await page.goto('./#/');
    await page.reload();
    await waitForAppReady(page);
    await page.keyboard.press('k');
    await page.waitForTimeout(TIP_QUIET_MS + 1_000);
    expect(await page.getByTestId('nen-toast-pill').isVisible()).toBe(false);
  });
});
