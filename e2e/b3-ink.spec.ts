import { openEditor, strokeCount } from './support/editor.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { expect, test, type Page } from './support/test.ts';

interface ProbeResult {
  readonly top: {
    readonly layer: string;
    readonly rgba: readonly [number, number, number, number];
  } | null;
}

interface EditorBridge {
  readonly editor?: {
    strokeIds(): string[];
    snapshot(topic: 'tool' | 'toolSettings'): Record<string, unknown>;
    probe(x: number, y: number): ProbeResult;
  };
  readonly services?: {
    readonly services: {
      readonly prefs: {
        readonly accessor: {
          get(key: string): unknown;
        };
      };
      readonly docStore: {
        open(id: string): Promise<unknown>;
      };
    };
  };
}

async function selectTool(page: Page, name: string): Promise<void> {
  const btn = page.getByRole('button', { name, exact: true }).first();
  if (await btn.isVisible()) {
    await btn.click();
    return;
  }
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name }).click();
}

async function measureInkColumnHeight(
  page: Page,
  x: number,
  yCenter: number,
  halfSpan = 20,
): Promise<number> {
  return page.evaluate(
    ({ px, yc, span }) => {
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
      if (!nen?.editor || !vp) return 0;
      const r = vp.getBoundingClientRect();
      const bg = nen.editor.probe(r.left + px, r.top + yc - span).top?.rgba ?? [255, 255, 255, 255];
      let count = 0;
      for (let y = yc - span; y <= yc + span; y++) {
        const c = nen.editor.probe(r.left + px, r.top + y).top?.rgba ?? bg;
        const diff = Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]);
        if (diff > 30) count += 1;
      }
      return count;
    },
    { px: x, yc: yCenter, span: halfSpan },
  );
}

test('[INK-1] ballpoint, fountain, and fineliner produce distinct rendered widths under varying pressure', async ({
  page,
}) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // Set all 3 pens to a visible 4 pt width and draw identical low->high pressure strokes
  const heights: Record<string, number> = {};
  const penTypes = [
    { label: 'Ballpoint', y: 180 },
    { label: 'Fountain', y: 240 },
    { label: 'Fineliner', y: 300 },
  ] as const;

  for (let idx = 0; idx < penTypes.length; idx++) {
    const pt = penTypes[idx];
    if (!pt) continue;
    // Open Pen options (tap Pen when active)
    await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
    await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
    await page.getByRole('radio', { name: pt.label }).click();
    const widthSlider = page.getByRole('slider', { name: 'Width' });
    await widthSlider.fill('4');
    // Dismiss popover by pen-down on canvas and draw a pressure-varying stroke
    const points: PenStrokePoint[] = [];
    for (let i = 0; i <= 10; i++) {
      points.push({
        x: 140 + i * 20,
        y: pt.y,
        pressure: 0.15 + (i / 10) * 0.8,
        tiltX: 25,
        tiltY: 15,
      });
    }
    await drawPenStroke(page, viewport, points, { mode: 'synthetic' });
    await expect.poll(() => strokeCount(page)).toBe(idx + 1);
    // Measure at high-pressure end (x=320) vs low-pressure start (x=160)
    const startH = await measureInkColumnHeight(page, 160, pt.y);
    const endH = await measureInkColumnHeight(page, 320, pt.y);
    heights[`${pt.label}:start`] = startH;
    heights[`${pt.label}:end`] = endH;
  }

  // Fineliner is uniform width (start ≈ end); Fountain/Ballpoint vary more with pressure/nib
  expect(heights['Ballpoint:end']).toBeGreaterThan(0);
  expect(heights['Fountain:end']).toBeGreaterThan(0);
  expect(heights['Fineliner:end']).toBeGreaterThan(0);
  // Fineliner start vs end delta should be smaller than Fountain's pressure modulation
  const fineDelta = Math.abs((heights['Fineliner:end'] ?? 0) - (heights['Fineliner:start'] ?? 0));
  const fountainDelta = Math.abs((heights['Fountain:end'] ?? 0) - (heights['Fountain:start'] ?? 0));
  expect(fountainDelta).toBeGreaterThanOrEqual(fineDelta);
});

test('[INK-2] stabiliser smoothing reduces lateral variance of a jittery stroke', async ({
  page,
}) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  const jitterPoints = (yBase: number): PenStrokePoint[] => {
    const out: PenStrokePoint[] = [];
    for (let i = 0; i <= 20; i++) {
      const offset = i % 2 === 0 ? 12 : -12;
      out.push({ x: 120 + i * 10, y: yBase + offset, pressure: 0.5, delayMs: 8 });
    }
    return out;
  };

  // Stroke 1: stabiliser = 0
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  await page.getByRole('slider', { name: 'Smoothing' }).fill('0');
  await drawPenStroke(page, viewport, jitterPoints(200), { mode: 'synthetic' });
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Stroke 2: stabiliser = 90
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  await page.getByRole('slider', { name: 'Smoothing' }).fill('90');
  await drawPenStroke(page, viewport, jitterPoints(320), { mode: 'synthetic' });
  await expect.poll(() => strokeCount(page)).toBe(2);

  // Measure vertical ink envelope of the raw vs smoothed stroke across x = 150..290
  const measureEnvelope = async (yCenter: number): Promise<number> =>
    page.evaluate(
      ({ yc }) => {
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
        if (!nen?.editor || !vp) return 0;
        const r = vp.getBoundingClientRect();
        const bg = nen.editor.probe(r.left + 150, r.top + yc - 24).top?.rgba ?? [
          255, 255, 255, 255,
        ];
        let minY = yc + 24;
        let maxY = yc - 24;
        for (let x = 150; x <= 290; x += 5) {
          for (let y = yc - 22; y <= yc + 22; y++) {
            const c = nen.editor.probe(r.left + x, r.top + y).top?.rgba ?? bg;
            const diff = Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]);
            if (diff > 30) {
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        return Math.max(0, maxY - minY);
      },
      { yc: yCenter },
    );

  const rawEnv = await measureEnvelope(200);
  const smoothEnv = await measureEnvelope(320);
  expect(rawEnv).toBeGreaterThan(10);
  expect(smoothEnv).toBeLessThan(rawEnv);
});

test('[INK-3] highlighter draws behind pen ink, blends in light/dark, and hold-straight locks horizontal', async ({
  page,
}) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // 1) Draw a dark obsidian pen stroke at y=220
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 140, y: 220, pressure: 0.6 },
      { x: 240, y: 220, pressure: 0.6 },
      { x: 340, y: 220, pressure: 0.6 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  // 2) Select Highlighter and draw across the pen stroke (hold for snap.delayMs to lock horizontal)
  await selectTool(page, 'Highlighter');
  const delayMs = await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: EditorBridge }).__nen;
    const g = nen?.services?.services.prefs.accessor.get('gestures') as
      { readonly 'snap.delayMs'?: number } | undefined;
    return g?.['snap.delayMs'] ?? 450;
  });

  // Slightly angled (~3 deg) stroke held for delayMs -> locks to horizontal
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 140, y: 220, pressure: 0.5 },
      { x: 240, y: 225, pressure: 0.5 },
      { x: 340, y: 230, pressure: 0.5 },
      { x: 340, y: 230, pressure: 0.5, delayMs: delayMs + 80 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(2);

  // Behind-ink check on light paper: centre of pen stroke (240, 220) stays dark (lum < 120),
  // while adjacent highlighter band (240, 226) is yellow-tinted (r > b + 30)
  const lightProbe = await page.evaluate(() => {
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
    const r = vp?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return {
      ink: nen?.editor?.probe(r.left + 240, r.top + 220).top?.rgba ?? [255, 255, 255, 255],
      hl: nen?.editor?.probe(r.left + 240, r.top + 226).top?.rgba ?? [255, 255, 255, 255],
    };
  });
  expect(lightProbe.ink[0] + lightProbe.ink[1] + lightProbe.ink[2]).toBeLessThan(380);
  expect(lightProbe.hl[0] - lightProbe.hl[2]).toBeGreaterThan(20);

  // Dark paper: switch colour scheme to dark and reload -> dark paper renders and highlighter remains visible
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await expect
    .poll(async () =>
      page.evaluate(() => {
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
        const r = vp?.getBoundingClientRect() ?? { left: 0, top: 0 };
        const hl = nen?.editor?.probe(r.left + 240, r.top + 226).top?.rgba ?? [0, 0, 0, 0];
        return hl[3];
      }),
    )
    .toBeGreaterThan(0);
});

test('[INK-4] dark paper renders obsidian ink at >= 4.5:1 contrast while keeping stored hex unchanged', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // Draw with default Obsidian (#191820FF) at 4pt so probing hits solid ink pixels
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  await page.getByRole('slider', { name: 'Width' }).fill('4');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 140, y: 220, pressure: 0.7 },
      { x: 240, y: 220, pressure: 0.7 },
      { x: 340, y: 220, pressure: 0.7 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  const result = await page.evaluate(() => {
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
    const r = vp?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const snap = nen?.editor?.snapshot('toolSettings') as
      { readonly styles?: Record<string, { readonly color?: string }> } | undefined;
    const storedColor = snap?.styles?.ballpoint?.color ?? '';
    const bg = nen?.editor?.probe(r.left + 140, r.top + 140).top?.rgba ?? [34, 33, 41, 255];
    const relLum = (rgba: readonly number[]): number => {
      const lin = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * lin(rgba[0] ?? 0) + 0.7152 * lin(rgba[1] ?? 0) + 0.0722 * lin(rgba[2] ?? 0);
    };
    const lBg = relLum(bg);
    let bestRatio = 1;
    for (let y = 212; y <= 228; y++) {
      const c = nen?.editor?.probe(r.left + 240, r.top + y).top?.rgba ?? bg;
      const lInk = relLum(c);
      const ratio = (Math.max(lBg, lInk) + 0.05) / (Math.min(lBg, lInk) + 0.05);
      if (ratio > bestRatio) bestRatio = ratio;
    }
    return { storedColor, bestRatio };
  });

  expect(result.storedColor).toBe('#191820FF');
  expect(result.bestRatio).toBeGreaterThanOrEqual(4.5);
});

test('[INK-5] eraser precise split, highlighter-only filter, and return-to-previous tool', async ({
  page,
}) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // 1) Draw a long pen stroke at y=220 and a highlighter stroke at y=280
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 120, y: 220, pressure: 0.5 },
      { x: 240, y: 220, pressure: 0.5 },
      { x: 360, y: 220, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  await selectTool(page, 'Highlighter');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 120, y: 280, pressure: 0.5 },
      { x: 240, y: 280, pressure: 0.5 },
      { x: 360, y: 280, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(2);

  // Switch to Pen so previous tool before Eraser is Pen
  await selectTool(page, 'Pen');

  // 2) Select Eraser and open Eraser options: set Precise mode + Highlighter only = false
  await selectTool(page, 'Eraser');
  await page.getByRole('button', { name: 'Eraser', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Eraser options' })).toBeVisible();
  await page.getByRole('radio', { name: 'Precise' }).click();

  // Cut across the middle of the pen stroke at x=240 -> splits into 2 pieces (total strokes: 3)
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 240, y: 205, pressure: 0.5 },
      { x: 240, y: 235, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(3);

  // 3) Enable Stroke mode + "Highlighter only" + "Return to previous tool after lifting"
  await page.getByRole('button', { name: 'Eraser', exact: true }).first().click();
  await page.getByRole('radio', { name: 'Stroke' }).click();
  await page.getByRole('switch', { name: 'Highlighter only' }).click();
  await page.getByRole('switch', { name: 'Return to previous tool after lifting' }).click();

  // Swipe across both the pen piece (y=220) and highlighter stroke (y=280) at x=160:
  // highlighter is erased (3 -> 2), pen piece stays, and active tool returns to Pen!
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 160, y: 210, pressure: 0.5 },
      { x: 160, y: 290, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(2);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const nen = (globalThis as unknown as { __nen?: EditorBridge }).__nen;
        return (nen?.editor?.snapshot('tool') as { readonly activeId?: string } | undefined)
          ?.activeId;
      }),
    )
    .toBe('ballpoint');
});
