import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { fingerTap } from './support/fingers.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test, type Page } from './support/test.ts';

interface Canvas2DLike {
  getImageData(x: number, y: number, w: number, h: number): { readonly data: Uint8ClampedArray };
}

interface OverlayCanvasLike {
  readonly width: number;
  readonly height: number;
  getContext(type: '2d'): Canvas2DLike | null;
  getBoundingClientRect(): {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
}

interface ProbeTop {
  readonly layer: string;
  readonly rgba: readonly [number, number, number, number];
}

interface ActiveElLike {
  readonly tagName: string;
  getAttribute(name: string): string | null;
}

interface FrameGlobals {
  readonly document: {
    querySelector(selector: string): OverlayCanvasLike | null;
    readonly activeElement: ActiveElLike | null;
  };
  readonly navigator: {
    readonly platform?: string;
    readonly userAgent?: string;
  };
  readonly location: { hash: string };
  readonly __nen?: {
    readonly editor?: {
      strokeIds(): string[];
      snapshot(topic: 'tool'): { readonly activeId: string | null };
      probe(x: number, y: number): { readonly top: ProbeTop | null };
    };
    readonly services?: {
      readonly services: {
        readonly prefs: {
          readonly accessor: { setGesture(key: string, value: unknown): void };
        };
      };
    };
  };
  requestAnimationFrame(cb: () => void): number;
}

async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        (globalThis as unknown as FrameGlobals).requestAnimationFrame(() => {
          resolve();
        });
      }),
  );
}

function activeToolId(page: Page): Promise<string | null> {
  return page.evaluate(
    () => (globalThis as unknown as FrameGlobals).__nen?.editor?.snapshot('tool').activeId ?? null,
  );
}

function activeFocusItemId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      (globalThis as unknown as FrameGlobals).document.activeElement?.getAttribute(
        'data-item-id',
      ) ?? null,
  );
}

function probeTop(page: Page, x: number, y: number): Promise<ProbeTop | null> {
  return page.evaluate(
    ([px, py]) => (globalThis as unknown as FrameGlobals).__nen?.editor?.probe(px, py).top ?? null,
    [x, y] as const,
  );
}

/** Mirrors B12's `detectKeymapPlatform`: Meta on Apple platforms, Control elsewhere (ruling 3). */
async function keymapMod(page: Page): Promise<'Meta' | 'Control'> {
  return page.evaluate(() => {
    const nav = (globalThis as unknown as FrameGlobals).navigator;
    const raw = `${nav.platform ?? ''} ${nav.userAgent ?? ''}`;
    return /Mac|iPhone|iPad|iPod/i.test(raw) ? 'Meta' : 'Control';
  });
}

async function drawPenRow(
  page: Page,
  fx: number,
  fy: number,
): Promise<{ readonly x: number; readonly y: number }> {
  const viewport = page.locator('.viewport');
  const box = await viewport.boundingBox();
  if (!box) throw new Error('Missing viewport bounding box');
  const x0 = box.width * fx;
  const y0 = box.height * fy;
  const points: { readonly x: number; readonly y: number; readonly pressure: number }[] = [
    { x: x0, y: y0, pressure: 0.6 },
  ];
  for (let i = 1; i <= 12; i++) {
    points.push({ x: x0 + 14 * i, y: y0 + (i % 2), pressure: 0.6 });
  }
  const mode =
    page.context().browser()?.browserType().name() === 'chromium' ? 'trusted' : 'synthetic';
  await drawPenStroke(page, viewport, points, { mode });
  return { x: box.x + x0, y: box.y + y0 };
}

async function sampleOverlayRedPixels(
  page: Page,
  centerClient: { readonly x: number; readonly y: number },
  radiusCss = 24,
): Promise<{ readonly redCount: number; readonly totalNonEmpty: number }> {
  return page.evaluate(
    ({ cx, cy, r }) => {
      const g = globalThis as unknown as FrameGlobals;
      const canvas = g.document.querySelector('.overlay canvas');
      if (!canvas || canvas.width === 0 || canvas.height === 0) {
        return { redCount: 0, totalNonEmpty: 0 };
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return { redCount: 0, totalNonEmpty: 0 };
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return { redCount: 0, totalNonEmpty: 0 };
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const x0 = Math.max(0, Math.floor((cx - rect.left - r) * scaleX));
      const y0 = Math.max(0, Math.floor((cy - rect.top - r) * scaleY));
      const x1 = Math.min(canvas.width, Math.ceil((cx - rect.left + r) * scaleX));
      const y1 = Math.min(canvas.height, Math.ceil((cy - rect.top + r) * scaleY));
      if (x1 <= x0 || y1 <= y0) return { redCount: 0, totalNonEmpty: 0 };
      const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
      let redCount = 0;
      let totalNonEmpty = 0;
      for (let i = 0; i < data.length; i += 4) {
        const rr = data[i] ?? 0;
        const gg = data[i + 1] ?? 0;
        const bb = data[i + 2] ?? 0;
        const aa = data[i + 3] ?? 0;
        if (aa > 10) {
          totalNonEmpty++;
          if (rr > 180 && gg < 110 && bb < 110) {
            redCount++;
          }
        }
      }
      return { redCount, totalNonEmpty };
    },
    { cx: centerClient.x, cy: centerClient.y, r: radiusCss },
  );
}

async function openMoreMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
}

test('[APP-4] present hides chrome and points with a fading laser', async ({ page }, testInfo) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');
  const box = await viewport.boundingBox();
  if (!box) throw new Error('Missing viewport bounding box');

  // More -> Present
  await openMoreMenu(page);
  await page.getByRole('menuitemcheckbox', { name: 'Present' }).click();

  // Editing chrome disappears; focus puck reads "Exit presentation" and laser is active.
  await expect(page.getByRole('button', { name: 'Pen', exact: true })).toHaveCount(0);
  const puck = page.getByTestId('nen-focus-puck');
  await expect(puck).toBeVisible();
  await expect(puck).toHaveAttribute('aria-label', 'Exit presentation');
  await expect.poll(() => activeToolId(page)).toBe('laser');

  // Drag with a mouse pointer and sample overlay pixels mid-drag.
  const startX = box.x + box.width * 0.3;
  const startY = box.y + box.height * 0.35;
  const endX = box.x + box.width * 0.65;
  const endY = box.y + box.height * 0.55;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    await page.mouse.move(startX + (endX - startX) * t, startY + (endY - startY) * t);
  }
  await nextFrame(page);

  const midSample = await sampleOverlayRedPixels(page, { x: endX, y: endY });
  expect(midSample.redCount).toBeGreaterThan(10);

  // Capture light-theme presentation screenshot with visible laser trail.
  await shot(page, testInfo, 'present-trail-light');

  // Also capture dark-theme presentation screenshot with visible laser trail.
  if (process.env.SHOTS === '1') {
    await page.mouse.up();
    await setColorScheme(page, 'dark');
    await settleTransitions(page, 1_000).catch(() => undefined);
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      await page.mouse.move(startX + (endX - startX) * t, startY + (endY - startY) * t);
    }
    await nextFrame(page);
    await shot(page, testInfo, 'present-trail-dark');
    await setColorScheme(page, 'light');
    await settleTransitions(page, 1_000).catch(() => undefined);
  }

  // Lift and wait ~1.2 s for the 900 ms trail to fade completely.
  await page.mouse.up();
  await page.waitForTimeout(1_200);
  await nextFrame(page);

  const afterSample = await sampleOverlayRedPixels(page, { x: endX, y: endY }, 60);
  expect(afterSample.totalNonEmpty).toBe(0);

  // Nothing written to document or undo stack (read after frame).
  await nextFrame(page);
  expect(await strokeCount(page)).toBe(0);
  await puck.click();
  await expect(page.getByRole('button', { name: 'Undo', exact: true }).first()).toBeDisabled();
});

test('[APP-4] exiting restores the prior tool, focus, and chrome; mid-drag leave cleans up', async ({
  page,
}, testInfo) => {
  const notebookId = await openEditor(page);

  // Select Highlighter before presenting so we verify non-default tool restoration.
  const hlBtn = page.getByRole('button', { name: 'Highlighter', exact: true }).first();
  if (await hlBtn.isVisible()) {
    await hlBtn.click();
  } else {
    await openMoreMenu(page);
    await page.getByRole('menuitem', { name: 'Highlighter' }).click();
  }
  await expect.poll(() => activeToolId(page)).toBe('highlighter');

  // Enter presentation via More -> Present.
  await openMoreMenu(page);
  await page.getByRole('menuitemcheckbox', { name: 'Present' }).click();
  const puck = page.getByTestId('nen-focus-puck');
  await expect(puck).toBeVisible();
  await expect(puck).toHaveAttribute('aria-label', 'Exit presentation');
  await expect.poll(() => activeToolId(page)).toBe('laser');

  // Exit via puck (focus puck first so browser focus lands on Focus toggle or More per ruling 1).
  await puck.focus();
  await page.keyboard.press('Enter');
  await expect(puck).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeVisible();
  await expect.poll(() => activeToolId(page)).toBe('highlighter');
  const focusedAfterExit = await activeFocusItemId(page);
  expect(['focus', 'more']).toContain(focusedAfterExit);

  // Draw a pen stroke immediately after exiting presentation and verify first-sample ink (ruling 6, probe B).
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  if (await penBtn.isVisible()) {
    await penBtn.click();
  } else {
    await openMoreMenu(page);
    await page.getByRole('menuitem', { name: 'Pen' }).click();
  }
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
  const firstSample = await drawPenRow(page, 0.25, 0.42);
  await nextFrame(page);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await expect
    .poll(async () => (await probeTop(page, firstSample.x, firstSample.y))?.layer)
    .toBe('ink');

  // Enter presentation again, leave editor in-app via location.hash mid-laser-drag (ruling 6, probe D).
  await openMoreMenu(page);
  await page.getByRole('menuitemcheckbox', { name: 'Present' }).click();
  await expect(puck).toBeVisible();
  const vpBox = await page.locator('.viewport').boundingBox();
  if (!vpBox) throw new Error('Missing viewport bounding box');
  const dragX = vpBox.x + vpBox.width * 0.3;
  const dragY = vpBox.y + vpBox.height * 0.4;
  await page.mouse.move(dragX, dragY);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(dragX + 20 * i, dragY + 4 * i);
  }
  await page.evaluate(() => {
    (globalThis as unknown as FrameGlobals).location.hash = '#/';
  });
  await expect(page.locator('.viewport')).toHaveCount(0);
  await expect(page.locator('.overlay')).toHaveCount(0);
  await expect(puck).toHaveCount(0);
  await page.mouse.up();

  // Reopen in-app: normal chrome, no puck, drawing tool restored, and pen drawing works immediately.
  await page.evaluate((id) => {
    (globalThis as unknown as FrameGlobals).location.hash = `#/n/${encodeURIComponent(id)}`;
  }, notebookId);
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await page.waitForFunction(() => Boolean((globalThis as unknown as FrameGlobals).__nen?.editor));
  await expect(puck).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeVisible();
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');

  const reopenSample = await drawPenRow(page, 0.25, 0.56);
  await nextFrame(page);
  await expect.poll(() => strokeCount(page)).toBe(2);
  await expect
    .poll(async () => (await probeTop(page, reopenSample.x, reopenSample.y))?.layer)
    .toBe('ink');

  // Optional narrow Split View width screenshot (507x820) when SHOTS=1.
  if (process.env.SHOTS === '1' && testInfo.project.name === 'chromium-landscape') {
    await page.setViewportSize({ width: 507, height: 820 });
    await openMoreMenu(page);
    await page.getByRole('menuitemcheckbox', { name: 'Present' }).click();
    await expect(puck).toBeVisible();
    const splitBox = await page.locator('.viewport').boundingBox();
    if (splitBox) {
      const sx = splitBox.x + splitBox.width * 0.25;
      const sy = splitBox.y + splitBox.height * 0.35;
      const ex = splitBox.x + splitBox.width * 0.7;
      const ey = splitBox.y + splitBox.height * 0.5;
      await page.mouse.move(sx, sy);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) {
        await page.mouse.move(sx + ((ex - sx) * i) / 8, sy + ((ey - sy) * i) / 8);
      }
      await nextFrame(page);
      await shot(page, testInfo, 'present-split-507-light');
      await page.mouse.up();
    }
  }
});

test('[APP-4] laser as a tool and axe clean in light and dark', async ({ page }) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');
  const box = await viewport.boundingBox();
  if (!box) throw new Error('Missing viewport bounding box');

  // More -> Tools -> Laser pointer
  await openMoreMenu(page);
  const laserItem = page.getByRole('menuitem', { name: 'Laser pointer' });
  await expect(laserItem).toBeVisible();
  await laserItem.click();
  await expect.poll(() => activeToolId(page)).toBe('laser');

  // Draw with laser: red pixels appear, nothing is saved, Undo stays disabled.
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.45;
  await page.mouse.move(cx - 80, cy);
  await page.mouse.down();
  await page.mouse.move(cx, cy);
  await nextFrame(page);
  const sample = await sampleOverlayRedPixels(page, { x: cx, y: cy });
  expect(sample.redCount).toBeGreaterThan(10);
  await page.mouse.up();
  await nextFrame(page);
  expect(await strokeCount(page)).toBe(0);
  await expect(page.getByRole('button', { name: 'Undo', exact: true }).first()).toBeDisabled();

  // Tapping the checked Laser pointer row returns to the pen (no popover opened), and pen writes immediately.
  await openMoreMenu(page);
  await page.getByRole('menuitem', { name: 'Laser pointer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');

  const afterToggleSample = await drawPenRow(page, 0.25, 0.58);
  await nextFrame(page);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await expect
    .poll(async () => (await probeTop(page, afterToggleSample.x, afterToggleSample.y))?.layer)
    .toBe('ink');

  // Axe clean in light and dark with presentation off and presentation on.
  await setColorScheme(page, 'light');
  await expectNoAxeViolations(page);

  await openMoreMenu(page);
  await page.getByRole('menuitemcheckbox', { name: 'Present' }).click();
  await expect(page.getByTestId('nen-focus-puck')).toBeVisible();
  await expectNoAxeViolations(page);

  await setColorScheme(page, 'dark');
  await expectNoAxeViolations(page);

  await page.getByTestId('nen-focus-puck').click();
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeVisible();
  await expectNoAxeViolations(page);
});

test('[APP-4] K toggles laser pointer', async ({ page }) => {
  await openEditor(page);
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
  await page.keyboard.press('k');
  await expect.poll(() => activeToolId(page)).toBe('laser');
  await page.keyboard.press('k');
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
});

test('[APP-4] Cmd+. exits presentation mode', async ({ page }) => {
  await openEditor(page);
  await openMoreMenu(page);
  await page.getByRole('menuitemcheckbox', { name: 'Present' }).click();
  await expect(page.getByTestId('nen-focus-puck')).toBeVisible();
  const mod = await keymapMod(page);
  await page.keyboard.press(`${mod}+.`);
  await expect(page.getByTestId('nen-focus-puck')).toHaveCount(0);
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
});

test('[APP-4] Escape exits presentation mode', async ({ page }) => {
  await openEditor(page);
  await openMoreMenu(page);
  await page.getByRole('menuitemcheckbox', { name: 'Present' }).click();
  await expect(page.getByTestId('nen-focus-puck')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('nen-focus-puck')).toHaveCount(0);
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
});

test('[APP-4] 4-finger tap exits presentation mode', async ({ page }) => {
  await openEditor(page);
  // ADR-0006 §5: `touch.tap4` defaults to `none`. The 4-finger tap runs `view.focusToggle` only once the user turns on
  // Settings → "4-finger stationary tap for Focus mode", which stores this value (B12's `setTap4Focus`).
  await page.evaluate(() => {
    const prefs = (globalThis as unknown as FrameGlobals).__nen?.services?.services.prefs;
    if (!prefs) throw new Error('Missing __nen.services prefs hook');
    prefs.accessor.setGesture('touch.tap4', 'view.focusToggle');
  });
  await openMoreMenu(page);
  await page.getByRole('menuitemcheckbox', { name: 'Present' }).click();
  await expect(page.getByTestId('nen-focus-puck')).toBeVisible();
  await fingerTap(page.locator('.viewport'), [
    { x: 200, y: 260 },
    { x: 260, y: 260 },
    { x: 320, y: 260 },
    { x: 380, y: 260 },
  ]);
  await expect(page.getByTestId('nen-focus-puck')).toHaveCount(0);
  await expect.poll(() => activeToolId(page)).toBe('ballpoint');
});
