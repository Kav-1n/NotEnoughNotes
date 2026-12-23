import AxeBuilder from '@axe-core/playwright';
import { NEN_AXE_TAGS } from './support/axe.ts';
import { openEditor, openNotebook, strokeCount } from './support/editor.ts';
import { fingerTap, palmContact } from './support/fingers.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';

type ModKey = 'Meta' | 'Control';

interface ProbeLayer {
  readonly layer: string;
  readonly rgba: readonly [number, number, number, number];
}

interface ProbeResult {
  readonly top: ProbeLayer | null;
  readonly layers: readonly ProbeLayer[];
}

interface ViewportSnap {
  readonly zoom: number;
  readonly fitWidth: boolean;
  readonly topPt: number;
}

interface PageSnap {
  readonly pageId: string | null;
  readonly index: number;
  readonly count: number;
}

interface SelectionSnap {
  readonly empty: boolean;
  readonly strokeIds: readonly string[];
}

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
    readonly editor?: {
      strokeIds(): string[];
      probe(x: number, y: number): ProbeResult;
      snapshot(topic: 'viewport'): ViewportSnap;
      snapshot(topic: 'page'): PageSnap;
      snapshot(topic: 'selection'): SelectionSnap;
    };
  };
}

interface GestureSnapshotView {
  readonly seq: number;
  readonly last: { readonly kind: string } | null;
}

/** Copied from `e2e/hf2-ink-sharpness.spec.ts:119` (HF3): the gesture topic's sequence counter. */
async function gestureSnapshot(page: Page): Promise<GestureSnapshotView> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: {
        editor?: { snapshot(topic: 'gesture'): GestureSnapshotView };
      };
    };
    return g.__nen?.editor?.snapshot('gesture') ?? { seq: 0, last: null };
  });
}

/** Copied from `e2e/hf2-ink-sharpness.spec.ts:130` (HF3): turns the draw-and-hold snap off for this page. */
async function disablePenSnap(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: {
        services?: {
          services?: {
            prefs?: { accessor?: { setGesture(key: string, value: unknown): void } };
          };
        };
      };
    };
    g.__nen?.services?.services?.prefs?.accessor?.setGesture('snap.enabled', false);
  });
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

async function getStrokeIds(page: Page): Promise<string[]> {
  return page.evaluate(() => (globalThis as unknown as NenBridge).__nen?.editor?.strokeIds() ?? []);
}

async function getSelectionStrokeIds(page: Page): Promise<string[]> {
  return page.evaluate(() => [
    ...((globalThis as unknown as NenBridge).__nen?.editor?.snapshot('selection').strokeIds ?? []),
  ]);
}

async function getCameraSnapshot(
  page: Page,
): Promise<{ readonly viewport: ViewportSnap; readonly pageId: string | null }> {
  return page.evaluate(() => {
    const ed = (globalThis as unknown as NenBridge).__nen?.editor;
    if (!ed) throw new Error('__nen.editor missing');
    return {
      viewport: ed.snapshot('viewport'),
      pageId: ed.snapshot('page').pageId,
    };
  });
}

async function probePoint(page: Page, clientX: number, clientY: number): Promise<ProbeResult> {
  return page.evaluate(
    ({ x, y }) => {
      const ed = (globalThis as unknown as NenBridge).__nen?.editor;
      if (!ed) throw new Error('__nen.editor missing');
      return ed.probe(x, y);
    },
    { x: clientX, y: clientY },
  );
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

/** Counts ink-dark pixels on the Zoom Box overview canvas (RGB luminance < 200 and alpha > 128). */
async function countOverviewDarkPixels(page: Page): Promise<number> {
  return page.evaluate(() => {
    const doc = (
      globalThis as unknown as { document: { querySelector(s: string): CanvasLike | null } }
    ).document;
    const c = doc.querySelector('[data-testid="zoom-box-overview"] canvas');
    if (!c || c.width === 0 || c.height === 0) return 0;
    const ctx = c.getContext('2d');
    if (!ctx) return 0;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] ?? 255;
      const g = d[i + 1] ?? 255;
      const b = d[i + 2] ?? 255;
      const a = d[i + 3] ?? 0;
      if (a > 128 && r + g + b < 540) dark += 1;
    }
    return dark;
  });
}

async function readPercentStyle(locator: Locator, prop: 'left' | 'top'): Promise<number> {
  const val = await locator.evaluate((el, p) => {
    const s = (el as unknown as { style: Record<string, string> }).style[p] ?? '0';
    return Number.parseFloat(s);
  }, prop);
  return Number.isFinite(val) ? val : 0;
}

async function runAxe(
  page: Page,
  opts: { readonly include?: string; readonly exclude?: string } = {},
): Promise<void> {
  await settleTransitions(page, 2_000).catch(() => undefined);
  let builder = new AxeBuilder({ page }).withTags([...NEN_AXE_TAGS]);
  if (opts.include) builder = builder.include(opts.include);
  if (opts.exclude) builder = builder.exclude(opts.exclude);
  const results = await builder.analyze();
  const formatted = results.violations.map((v) => {
    const targets = v.nodes.map((n) => n.target.join(' ')).join(', ');
    return `[${v.impact ?? 'unknown'}] ${v.id}: ${v.help} (targets: ${targets})`;
  });
  expect(formatted, `Axe violations:\n${formatted.join('\n')}`).toEqual([]);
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
      if (r.height >= 160) continue;
      const hitX = r.right > o.left + 1 && r.left < o.right - 1;
      const hitY = r.bottom > o.top + 1 && r.top < o.bottom - 1;
      if (hitX && hitY) return true;
    }
    return false;
  });
  expect(overlap).toBe(false);
}

test('[INK-1][INK-2] Pencil: Pen Type segment, Nib angle fountain-only, wet=committed, grain hole vs Ballpoint control, preset code 5', async ({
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

  // Set Pencil width to 12 pt via the Width slider so tilted Pencil shading produces wide grain
  // holes strictly inside the stroke interior (dy = -1..1).
  const widthSlider = page.getByRole('slider', { name: 'Width' });
  await expect(widthSlider).toBeVisible();
  await widthSlider.fill('12');

  // Save as preset 1 (tool code 5)
  await page.getByRole('button', { name: 'Save current', exact: true }).click();
  await shot(page, testInfo, 'pencil-popover-light');
  await page.keyboard.press('Escape');

  const box = await viewport.boundingBox();
  if (!box) throw new Error('viewport missing');

  // HF3 (the HF2 snap guard, from e2e/hf2-ink-sharpness.spec.ts): R1 compares wet with committed ink, and its 160 px
  // line is still a deliberate line for the draw-and-hold snap, which fires under any stall of 450 ms or more on a
  // loaded runner and replaces the stroke between the wet and the committed probes. Snap is not under test here.
  await disablePenSnap(page);
  const gestureBeforeR1 = await gestureSnapshot(page);

  // R1 (Pencil wet equals committed): hold Pencil down after last move, sample wet layer via
  // __nen.editor.probe(x, y), lift, and compare committed ink pixels at the same points.
  // Tolerance: <= 16 per RGB channel (anti-aliasing / subpixel DPR rounding between wet & tile).
  const WET_COMMIT_TOL = 16;
  const wetSamples = await page.evaluate(
    async ({ bx, by }) => {
      const g = globalThis as unknown as {
        document: { querySelector(s: string): EventTarget | null };
        PointerEvent: new (type: string, init: Record<string, unknown>) => Event;
        requestAnimationFrame(cb: () => void): number;
        __nen?: NenBridge['__nen'];
      };
      const vp = g.document.querySelector('.viewport');
      if (!vp || !g.__nen?.editor) throw new Error('viewport or __nen.editor missing');
      const mk = (type: string, x: number, y: number, buttons: number) =>
        new g.PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 51,
          pointerType: 'pen',
          isPrimary: true,
          clientX: bx + x,
          clientY: by + y,
          pressure: 0.25,
          tiltX: 60,
          tiltY: 15,
          buttons,
        });
      vp.dispatchEvent(mk('pointerdown', 160, 260, 1));
      for (let x = 175; x <= 320; x += 15) {
        vp.dispatchEvent(mk('pointermove', x, 260, 1));
      }
      await new Promise<void>((r) => g.requestAnimationFrame(() => g.requestAnimationFrame(r)));
      const pts: { x: number; y: number; rgba: readonly [number, number, number, number] }[] = [];
      for (let x = 190; x <= 290; x += 10) {
        const res = g.__nen.editor.probe(bx + x, by + 260);
        if (res.top?.layer === 'wet' && res.top.rgba[3] > 100) {
          pts.push({ x: bx + x, y: by + 260, rgba: res.top.rgba });
        }
      }
      vp.dispatchEvent(mk('pointerup', 320, 260, 0));
      return pts;
    },
    { bx: box.x, by: box.y },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);
  expect(wetSamples.length).toBeGreaterThan(0);
  expect((await gestureSnapshot(page)).seq, 'no draw-and-hold snap during R1').toBe(
    gestureBeforeR1.seq,
  );

  for (const ws of wetSamples) {
    await expect.poll(async () => (await probePoint(page, ws.x, ws.y)).top?.layer).toBe('ink');
    const committed = (await probePoint(page, ws.x, ws.y)).top;
    expect(committed).not.toBeNull();
    if (committed) {
      expect(Math.abs(committed.rgba[0] - ws.rgba[0])).toBeLessThanOrEqual(WET_COMMIT_TOL);
      expect(Math.abs(committed.rgba[1] - ws.rgba[1])).toBeLessThanOrEqual(WET_COMMIT_TOL);
      expect(Math.abs(committed.rgba[2] - ws.rgba[2])).toBeLessThanOrEqual(WET_COMMIT_TOL);
    }
  }

  // R1 (Grain hole with Ballpoint control): sample paper beside stroke, then sample strict
  // interior band (dy = -1..1, well inside a 12 pt stroke) away from ends.
  // Paper-match tolerance: <= 16 per RGB channel against adjacent paper colour.
  const PAPER_TOL = 16;
  const paperProbe = await probePoint(page, box.x + 240, box.y + 210);
  const paperRgb = paperProbe.top?.rgba ?? ([255, 255, 255, 255] as const);

  const pencilBody = await page.evaluate(
    ({ bx, by, paper, tol }) => {
      const ed = (globalThis as unknown as NenBridge).__nen?.editor;
      if (!ed) throw new Error('__nen.editor missing');
      let inkCount = 0;
      let paperHoleCount = 0;
      for (let x = 190; x <= 290; x += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          const top = ed.probe(bx + x, by + 260 + dy).top;
          if (!top) continue;
          const isPaper =
            top.layer === 'base' ||
            (Math.abs(top.rgba[0] - paper[0]) <= tol &&
              Math.abs(top.rgba[1] - paper[1]) <= tol &&
              Math.abs(top.rgba[2] - paper[2]) <= tol);
          if (isPaper) paperHoleCount += 1;
          else if (top.layer === 'ink') inkCount += 1;
        }
      }
      return { inkCount, paperHoleCount };
    },
    { bx: box.x, by: box.y, paper: paperRgb, tol: PAPER_TOL },
  );
  expect(pencilBody.inkCount).toBeGreaterThan(50);
  expect(pencilBody.paperHoleCount).toBeGreaterThan(0);

  // Control: 12 pt Ballpoint stroke at y = 340 has NO paper holes in the exact same dy = -1..1 band
  await penBtn.click();
  await page.getByRole('radio', { name: 'Ballpoint' }).click();
  await page.getByRole('slider', { name: 'Width' }).fill('12');
  await page.keyboard.press('Escape');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 160, y: 340, pressure: 0.7 },
      { x: 240, y: 340, pressure: 0.7 },
      { x: 320, y: 340, pressure: 0.7 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(2);
  const ballpointCentre = await page.evaluate(
    ({ bx, by, paper, tol }) => {
      const ed = (globalThis as unknown as NenBridge).__nen?.editor;
      if (!ed) throw new Error('__nen.editor missing');
      let inkCount = 0;
      let paperHoleCount = 0;
      for (let x = 190; x <= 290; x += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          const top = ed.probe(bx + x, by + 340 + dy).top;
          if (!top) continue;
          const isPaper =
            top.layer === 'base' ||
            (Math.abs(top.rgba[0] - paper[0]) <= tol &&
              Math.abs(top.rgba[1] - paper[1]) <= tol &&
              Math.abs(top.rgba[2] - paper[2]) <= tol);
          if (isPaper) paperHoleCount += 1;
          else if (top.layer === 'ink') inkCount += 1;
        }
      }
      return { inkCount, paperHoleCount };
    },
    { bx: box.x, by: box.y, paper: paperRgb, tol: PAPER_TOL },
  );
  expect(ballpointCentre.inkCount).toBeGreaterThan(200);
  expect(ballpointCentre.paperHoleCount).toBe(0);

  // Switch to Eraser, then apply Preset 1 (code 5) and verify Pencil is active
  await page.locator('#nen-main').focus();
  await page.keyboard.press('e');
  await page.keyboard.press('1');
  await penBtn.click();
  await expect(page.getByRole('radio', { name: 'Pencil' })).toHaveAttribute('aria-checked', 'true');
});

test('[INK-7] Study Tape: options shots (light/dark), draw opaque strip, tap toggle, Reveal/Hide All + Undo, ink pixels compared, reload & 2nd tab reveal state', async ({
  page,
  context,
}, testInfo) => {
  const notebookId = await openEditor(page);
  const mod = await keymapMod(page);
  const viewport = page.locator('.viewport');

  // Draw an ink stroke first and record its RGB before tape covers it (R1 Reveal check)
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

  // Ruling 4 (n7): open Study Tape options as a user does (More -> Study Tape to select,
  // then More -> Study Tape again while active to open the options panel), assert visible with no `if`,
  // and take light & dark shots.
  await selectMoreItem(page, 'Study Tape');
  await selectMoreItem(page, 'Study Tape');
  const tapeDialog = page.getByRole('dialog', { name: 'Study Tape' });
  await expect(tapeDialog).toBeVisible();
  await expect(tapeDialog.getByText('Tap a strip to reveal or hide it.')).toBeVisible();
  await shot(page, testInfo, 'tape-options-light');
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await shot(page, testInfo, 'tape-options-dark');
  await setColorScheme(page, 'light');
  await settleTransitions(page);
  await page.keyboard.press('Escape');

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

  // Switch to Pen tool, wait past the palm shield's 300 ms pen-lockout window (penLockoutMs),
  // then 1-finger tap on the strip toggles it to revealed
  await page.locator('#nen-main').focus();
  await page.keyboard.press('p');
  await expect(page.getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.waitForTimeout(350);
  await fingerTap(viewport, [{ x: 270, y: 280 }]);
  await expect
    .poll(async () => (await sampleCanvasPixel(page, box.x + 270, box.y + 272))?.a ?? 255)
    .toBeLessThan(200);

  // R1 (Reveal): compare ink pixel after reveal against inkBeforeTape.
  // Tolerance: <= 64 per RGB channel (revealed strip composites #7151B8 at alpha 0x4D = 30.2%
  // over obsidian #191820 ink, shifting B by ~46, R by ~26, G by ~17) and alpha >= 200.
  const REVEAL_INK_TOL = 64;
  const inkAfterReveal = await sampleCanvasPixel(page, box.x + 270, box.y + 280);
  expect(inkAfterReveal).not.toBeNull();
  if (inkBeforeTape && inkAfterReveal) {
    expect(inkAfterReveal.a).toBeGreaterThan(200);
    expect(Math.abs(inkAfterReveal.r - inkBeforeTape.r)).toBeLessThanOrEqual(REVEAL_INK_TOL);
    expect(Math.abs(inkAfterReveal.g - inkBeforeTape.g)).toBeLessThanOrEqual(REVEAL_INK_TOL);
    expect(Math.abs(inkAfterReveal.b - inkBeforeTape.b)).toBeLessThanOrEqual(REVEAL_INK_TOL);
  }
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

test('[INK-7] Study Tape: stroke & precise erase preserve ink id while removing strip id; lasso Study Tape & Handwriting filters select exact ids', async ({
  page,
}) => {
  await openEditor(page);
  const mod = await keymapMod(page);
  const viewport = page.locator('.viewport');

  // Draw ink stroke, record its exact id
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
  const [inkId] = await getStrokeIds(page);
  expect(inkId).toBeTruthy();

  // Draw covered Study Tape strip over it, record its exact id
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
  const idsWithTape = await getStrokeIds(page);
  const tapeId = idsWithTape.find((id) => id !== inkId);
  expect(tapeId).toBeTruthy();

  // R1 (Erase): Stroke eraser started OUTSIDE the strip removes tapeId and keeps exact inkId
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
  await expect.poll(() => getStrokeIds(page)).toEqual([inkId]);

  // Undo restores the tape strip
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(() => strokeCount(page)).toBe(2);

  // R1 (Erase): Precise eraser started outside cuts tapeId (tapeId gone) and keeps exact inkId
  const eraserBtn = page.getByRole('button', { name: 'Eraser', exact: true }).first();
  if ((await eraserBtn.getAttribute('aria-pressed')) !== 'true') {
    await eraserBtn.click();
  }
  await eraserBtn.click();
  await page.getByRole('radio', { name: 'Precise' }).click();
  await page.keyboard.press('Escape');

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
  if (!inkId || !tapeId) throw new Error('expected inkId and tapeId');
  await expect
    .poll(async () => {
      const ids = await getStrokeIds(page);
      return ids.includes(inkId) && !ids.includes(tapeId);
    })
    .toBe(true);
  await page.locator('#nen-main').focus();
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(() => strokeCount(page)).toBe(2);

  // R1 (Lasso filters): draw a real lasso loop around both strokes and verify selected ids via __nen
  const lassoLoop = [
    { x: 130, y: 230, pressure: 0.5 },
    { x: 410, y: 230, pressure: 0.5 },
    { x: 410, y: 330, pressure: 0.5 },
    { x: 130, y: 330, pressure: 0.5 },
    { x: 130, y: 230, pressure: 0.5 },
  ];

  // Study Tape off, Handwriting on -> selects inkId only (NOT tapeId)
  const lassoBtn = page.getByRole('button', { name: 'Lasso', exact: true }).first();
  await lassoBtn.click();
  await lassoBtn.click();
  const studyTapeSwitch = page.getByRole('switch', { name: 'Study Tape' });
  const handwritingSwitch = page.getByRole('switch', { name: 'Handwriting' });
  await expect(studyTapeSwitch).toHaveAttribute('aria-checked', 'true');
  await studyTapeSwitch.click();
  await expect(studyTapeSwitch).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');

  await drawPenStroke(page, viewport, lassoLoop, { mode: 'synthetic' });
  await expect.poll(() => getSelectionStrokeIds(page)).toEqual([inkId]);

  // Clear selection, turn Study Tape on and Handwriting off -> selects tapeId only (NOT inkId)
  await page.keyboard.press('Escape');
  await expect.poll(() => getSelectionStrokeIds(page)).toEqual([]);

  await lassoBtn.click();
  await studyTapeSwitch.click();
  await expect(studyTapeSwitch).toHaveAttribute('aria-checked', 'true');
  await handwritingSwitch.click();
  await expect(handwritingSwitch).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');

  await drawPenStroke(page, viewport, lassoLoop, { mode: 'synthetic' });
  await expect.poll(() => getSelectionStrokeIds(page)).toEqual([tapeId]);
});

test('[INK-8] Zoom Box: the frame sits on the overview before its first draw', async ({ page }) => {
  await openNotebook(page, 1);
  // Hold the overview's 60 ms redraw debounce, so the pane is certainly undrawn when it is first measured.
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      setTimeout: (handler: () => void, ms?: number) => number;
      releaseRedraws?: () => void;
    };
    const original = g.setTimeout.bind(globalThis);
    let release = (): void => undefined;
    const released = new Promise<void>((done) => {
      release = done;
    });
    g.releaseRedraws = () => {
      release();
    };
    g.setTimeout = (handler, ms) =>
      original(
        ms === 60
          ? () => {
              void released.then(handler);
            }
          : handler,
        ms,
      );
  });
  await selectMoreItem(page, 'Zoom box');
  const frame = page.getByTestId('zoom-box-frame');
  await expect(frame).toBeVisible();
  const canvas = page.getByTestId('zoom-box-overview').locator('canvas');
  const drawn = () => canvas.evaluate((el) => (el as unknown as { width: number }).width !== 300);

  const early = await frame.boundingBox();
  const earlyCanvas = await canvas.boundingBox();
  expect(await drawn(), 'measured before the first draw').toBe(false);
  await page.evaluate(() => {
    (globalThis as unknown as { releaseRedraws: () => void }).releaseRedraws();
  });
  await expect.poll(drawn).toBe(true);
  const later = await frame.boundingBox();
  const laterCanvas = await canvas.boundingBox();
  if (!early || !later || !earlyCanvas || !laterCanvas) throw new Error('overview missing');

  for (const side of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(later[side] - early[side]), `frame ${side}`).toBeLessThan(1.5);
    expect(Math.abs(laterCanvas[side] - earlyCanvas[side]), `overview ${side}`).toBeLessThan(1.5);
  }
});

test('[INK-8] Zoom Box: focus, Tab + Enter on controls (n6), frame stability, palm + auto-advance, Return twice & across pages, Close exact CameraState, Tab 2 overview redraw & contact gate, axe', async ({
  page,
  context,
}, testInfo) => {
  const { notebookId, pageIds } = await openNotebook(page, 2);
  const viewport = page.locator('.viewport');
  const beforeCam = await getCameraSnapshot(page);
  const beforeBox = await viewport.boundingBox();
  if (!beforeBox) throw new Error('viewport missing');

  // Open Zoom Box from More menu -> focus moves to pane <section> (ruling 17)
  await selectMoreItem(page, 'Zoom box');
  const pane = page.getByTestId('zoom-box-pane');
  const frame = page.getByTestId('zoom-box-frame');
  await expect(pane).toBeVisible();
  await expect(frame).toBeVisible();
  await expect(pane).toBeFocused();

  // R1 (Close exact CameraState when last frame is inside viewport): close immediately and compare
  // every CameraState field via __nen.editor.snapshot
  await page.getByRole('button', { name: 'Close zoom box', exact: true }).click();
  await expect(pane).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeFocused();
  await expect.poll(() => getCameraSnapshot(page)).toEqual(beforeCam);

  // Reopen Zoom Box for the rest of the checks
  await selectMoreItem(page, 'Zoom box');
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

  // Ruling 5 (n6) & Ruling 4: reach Move frame left by pressing Tab from the focused pane <section>,
  // assert focus, and press Enter -> Move frame left runs (NOT New line)
  const moveLeftBtn = pane.getByRole('button', { name: 'Move frame left', exact: true });
  const leftBeforeBack = await readPercentStyle(frame, 'left');
  await pane.focus();
  await page.keyboard.press('Tab');
  await expect(moveLeftBtn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => readPercentStyle(frame, 'left')).toBeLessThan(leftBeforeBack);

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

  // Tap Zoom in with pointer, press Enter -> New line runs (ruling 4)
  await zoomInBtn.click();
  await expect(pane).toContainText('350%');
  const top0 = await readPercentStyle(frame, 'top');
  await page.keyboard.press('Enter');
  await expect.poll(() => readPercentStyle(frame, 'top')).toBeGreaterThan(top0);
  const top1 = await readPercentStyle(frame, 'top');

  // R1 (Return twice): second Enter moves down one more line
  await page.keyboard.press('Enter');
  await expect.poll(() => readPercentStyle(frame, 'top')).toBeGreaterThan(top1);
  const top2 = await readPercentStyle(frame, 'top');

  // Previous line button moves back up (ruling 17)
  const prevLineBtn = pane.getByRole('button', { name: 'Previous line', exact: true });
  await expect(prevLineBtn).toBeEnabled();
  await prevLineBtn.click();
  await expect.poll(() => readPercentStyle(frame, 'top')).toBeLessThan(top2);

  // R1 (Axe): pane-scoped with nothing disabled AND full-page excluding only B4's page-indicator-wrap
  // (KNOWN_ISSUES B4PILL: the zoom suffix "1 of 2 · 350%" mismatches "1 of 2, page navigator").
  await runAxe(page, { include: '[data-testid="zoom-box-pane"]' });
  await runAxe(page, { exclude: '[data-testid="page-indicator-wrap"]' });
  await shot(page, testInfo, 'zoombox-light');

  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await runAxe(page, { include: '[data-testid="zoom-box-pane"]' });
  await runAxe(page, { exclude: '[data-testid="page-indicator-wrap"]' });
  await shot(page, testInfo, 'zoombox-dark');
  await setColorScheme(page, 'light');
  await settleTransitions(page);

  // R1 (Tab 2 overview redraw & contact gate): draw in tab 2 -> tab 1 overview redraws;
  // hold a pointer down on tab 1's page while tab 2 draws -> no redraw while held, one redraw after lift.
  const tab2 = await context.newPage();
  await tab2.goto(`./#/n/${encodeURIComponent(notebookId)}`);
  await expect(tab2.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  const darkBeforeTab2 = await countOverviewDarkPixels(page);
  await drawPenStroke(
    tab2,
    tab2.locator('.viewport'),
    [
      { x: 100, y: 380, pressure: 0.9 },
      { x: 350, y: 380, pressure: 0.9 },
      { x: 500, y: 380, pressure: 0.9 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => countOverviewDarkPixels(page)).toBeGreaterThan(darkBeforeTab2);
  const darkAfterFirstRemote = await countOverviewDarkPixels(page);

  // Hold a pen pointer down on tab 1's viewport while tab 2 draws another stroke
  await page.evaluate(
    ({ x, y }) => {
      const g = globalThis as unknown as {
        document: { querySelector(s: string): EventTarget | null };
        PointerEvent: new (type: string, init: Record<string, unknown>) => Event;
      };
      g.document.querySelector('.viewport')?.dispatchEvent(
        new g.PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          pointerId: 88,
          pointerType: 'pen',
          isPrimary: true,
          clientX: x,
          clientY: y,
          pressure: 0.5,
          buttons: 1,
        }),
      );
    },
    { x: openBox.x + 60, y: openBox.y + 60 },
  );
  await drawPenStroke(
    tab2,
    tab2.locator('.viewport'),
    [
      { x: 100, y: 480, pressure: 0.9 },
      { x: 350, y: 480, pressure: 0.9 },
      { x: 500, y: 480, pressure: 0.9 },
    ],
    { mode: 'synthetic' },
  );
  await page.waitForTimeout(300);
  // While held, overview did NOT redraw
  expect(await countOverviewDarkPixels(page)).toBe(darkAfterFirstRemote);

  // Lift pointer on tab 1 -> deferred overview redraw runs
  await page.evaluate(
    ({ x, y }) => {
      const g = globalThis as unknown as {
        document: { querySelector(s: string): EventTarget | null };
        PointerEvent: new (type: string, init: Record<string, unknown>) => Event;
      };
      g.document.querySelector('.viewport')?.dispatchEvent(
        new g.PointerEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          pointerId: 88,
          pointerType: 'pen',
          isPrimary: true,
          clientX: x,
          clientY: y,
          pressure: 0,
          buttons: 0,
        }),
      );
    },
    { x: openBox.x + 60, y: openBox.y + 60 },
  );
  await expect.poll(() => countOverviewDarkPixels(page)).toBeGreaterThan(darkAfterFirstRemote);
  await tab2.close();

  // R1 (Return across page break): press Enter in a bounded loop, waiting for each Enter to move
  // the camera before sending the next so slow WebKit ticks never queue extra Enters past line 1
  // of page 2.
  await page.bringToFront();
  await pane.focus();
  let onPage2 = false;
  for (let i = 0; i < 16; i++) {
    const before = await getCameraSnapshot(page);
    if (before.pageId === pageIds[1]) {
      onPage2 = true;
      break;
    }
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => {
        const after = await getCameraSnapshot(page);
        return (
          after.pageId !== before.pageId ||
          Math.abs(after.viewport.topPt - before.viewport.topPt) > 1
        );
      })
      .toBe(true);
  }
  expect(onPage2).toBe(true);
  await expect.poll(() => readPercentStyle(frame, 'top')).toBeLessThan(5);

  // Focus Close button and press Enter -> Close runs (ruling 4) and returns focus to More options (ruling 17)
  const closeBtn = pane.getByRole('button', { name: 'Close zoom box', exact: true });
  await closeBtn.focus();
  await page.keyboard.press('Enter');
  await expect(pane).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeFocused();
});

test('[INK-8] @layout Zoom Box at 320 / 507 / 1024 / 1366, 44 pt targets, toolbar clearance, docks, focus puck, and reduced motion', async ({
  page,
}, testInfo) => {
  await setReducedMotion(page, 'reduce');
  await openEditor(page);

  await selectMoreItem(page, 'Zoom box');
  const pane = page.getByTestId('zoom-box-pane');
  await expect(pane).toBeVisible();

  // R1 (Reduced motion): B3x defines no animation or transition; assert getAnimations({ subtree: true })
  // has no motion on the open Zoom Box pane and Study Tape options to guard future animations. Colour and
  // opacity cross-fades are not motion: the design system keeps them at 150 ms under reduced motion
  // (src/design/tokens.css), and at 320 pt the pointer left by the menu click rests on a palette tab, whose
  // hover colour fades in.
  const motionAnimations = (target: Locator): Promise<number> =>
    target.evaluate((el) => {
      const fades = [
        'color',
        'background-color',
        'border-color',
        'opacity',
        'box-shadow',
        'outline-color',
      ];
      const all = (
        el as unknown as { getAnimations(o: { subtree: boolean }): unknown[] }
      ).getAnimations({
        subtree: true,
      });
      return all.filter((a) => {
        const prop = (a as { transitionProperty?: string }).transitionProperty;
        return prop === undefined || !fades.includes(prop);
      }).length;
    });
  const paneAnimations = await motionAnimations(pane);
  expect(paneAnimations).toBe(0);

  await selectMoreItem(page, 'Study Tape');
  await selectMoreItem(page, 'Study Tape');
  const tapeDialog = page.getByRole('dialog', { name: 'Study Tape' });
  await expect(tapeDialog).toBeVisible();
  const tapeAnimations = await motionAnimations(tapeDialog);
  expect(tapeAnimations).toBe(0);
  await page.keyboard.press('Escape');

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
    const autoLabel = pane.getByText('Auto-advance', { exact: true });
    await expect(autoLabel).toBeVisible();
    const autoBox = await autoLabel.boundingBox();
    expect(autoBox?.width ?? 0).toBeGreaterThan(20);

    const controls = pane.locator('button, [role="switch"]');
    const count = await controls.count();
    for (let i = 0; i < count; i++) {
      const cBox = await controls.nth(i).boundingBox();
      expect(cBox?.width ?? 0).toBeGreaterThanOrEqual(43.5);
      expect(cBox?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    }

    await assertNoToolbarOverlapWithOverview(page);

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
  const penBtn320 = page.getByRole('button', { name: 'Pen', exact: true }).first();
  if ((await penBtn320.getAttribute('aria-pressed')) !== 'true') {
    await penBtn320.click();
  }
  await penBtn320.click();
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
