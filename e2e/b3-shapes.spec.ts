import { openEditor, strokeCount } from './support/editor.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { expect, test, type Page } from './support/test.ts';

interface EditorBridge {
  readonly editor?: {
    strokeIds(): string[];
    snapshot(topic: 'tool' | 'toolSettings'): Record<string, unknown>;
    probe(
      x: number,
      y: number,
    ): { readonly top: { readonly rgba: readonly [number, number, number, number] } | null };
  };
  readonly services?: {
    readonly services: {
      readonly prefs: {
        readonly accessor: {
          get(key: string): unknown;
        };
      };
    };
  };
}

async function readSnapDelayMs(page: Page): Promise<number> {
  const val = await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: EditorBridge }).__nen;
    const g = nen?.services?.services.prefs.accessor.get('gestures') as
      { readonly 'snap.delayMs'?: number } | undefined;
    return g?.['snap.delayMs'];
  });
  if (typeof val !== 'number') {
    throw new Error(`Expected gestures['snap.delayMs'] to be a number, got ${String(val)}`);
  }
  return val;
}

async function hasInkNear(page: Page, x: number, y: number, halfSpan = 8): Promise<boolean> {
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

function circlePoints(cx: number, cy: number, r: number, steps = 36): PenStrokePoint[] {
  const out: PenStrokePoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (i / steps) * Math.PI * 2;
    out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, pressure: 0.5, delayMs: 6 });
  }
  return out;
}

function rectPoints(cx: number, cy: number, w: number, h: number): PenStrokePoint[] {
  const hw = w / 2;
  const hh = h / 2;
  const corners = [
    { x: cx + hw, y: cy },
    { x: cx + hw, y: cy + hh },
    { x: cx - hw, y: cy + hh },
    { x: cx - hw, y: cy - hh },
    { x: cx + hw, y: cy - hh },
    { x: cx + hw, y: cy },
  ];
  const out: PenStrokePoint[] = [];
  for (let s = 0; s < corners.length - 1; s++) {
    const a = corners[s];
    const b = corners[s + 1];
    if (!a || !b) continue;
    for (let i = s === 0 ? 0 : 1; i <= 8; i++) {
      const u = i / 8;
      out.push({
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        pressure: 0.5,
        delayMs: 6,
      });
    }
  }
  return out;
}

function trianglePoints(cx: number, cy: number, r: number): PenStrokePoint[] {
  const v0 = { x: cx, y: cy - r };
  const v1 = { x: cx + r * Math.cos(Math.PI / 6), y: cy + r * Math.sin(Math.PI / 6) };
  const v2 = { x: cx - r * Math.cos(Math.PI / 6), y: cy + r * Math.sin(Math.PI / 6) };
  const path = [v0, v1, v2, v0];
  const out: PenStrokePoint[] = [];
  for (let s = 0; s < path.length - 1; s++) {
    const a = path[s];
    const b = path[s + 1];
    if (!a || !b) continue;
    for (let i = s === 0 ? 0 : 1; i <= 8; i++) {
      const u = i / 8;
      out.push({
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        pressure: 0.5,
        delayMs: 6,
      });
    }
  }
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

test('[SHP-1] draw-and-hold snaps line, triangle, rectangle, and ellipse; adjust before lift resizes rectangle and ellipse; undo 1 restores raw and undo 2 removes', async ({
  page,
}) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');
  const delayMs = await readSnapDelayMs(page);
  const holdWait = delayMs + 90;

  // 1) Line draw-and-hold -> undo 1 restores raw (stroke count still 1), undo 2 removes (count 0)
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 140, y: 200, pressure: 0.5, delayMs: 8 },
      { x: 220, y: 204, pressure: 0.5, delayMs: 8 },
      { x: 300, y: 200, pressure: 0.5, delayMs: 8 },
      { x: 300, y: 200, pressure: 0.5, delayMs: holdWait },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  const undoBtn = page.getByRole('button', { name: 'Undo', exact: true }).first();
  await undoBtn.click();
  await expect.poll(() => strokeCount(page)).toBe(1);
  await undoBtn.click();
  await expect.poll(() => strokeCount(page)).toBe(0);

  // 2) Rectangle draw-and-hold + adjust before lift (drag right edge +40 px outward)
  const rect = rectPoints(240, 280, 120, 80);
  const rectLast = rect.at(-1);
  if (!rectLast) throw new Error('missing rect points');
  await drawPenStroke(
    page,
    viewport,
    [
      ...rect,
      { x: rectLast.x, y: rectLast.y, pressure: 0.5, delayMs: holdWait },
      { x: rectLast.x + 40, y: rectLast.y, pressure: 0.5, delayMs: 30 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);
  // B3-fix2 ruling 5: verify adjusted rectangle actually expanded right by +40 px
  await expect.poll(() => hasInkNear(page, rectLast.x + 38, rectLast.y, 10)).toBe(true);
  // Undo 1 restores raw (no ink at +38 px), undo 2 removes
  await undoBtn.click();
  await expect.poll(() => strokeCount(page)).toBe(1);
  await expect.poll(() => hasInkNear(page, rectLast.x + 38, rectLast.y, 6)).toBe(false);
  await undoBtn.click();
  await expect.poll(() => strokeCount(page)).toBe(0);

  // 3) Ellipse/circle draw-and-hold + adjust before lift (drag top edge -30 px upward)
  const circle = circlePoints(240, 300, 55);
  const circleLast = circle.at(-1);
  if (!circleLast) throw new Error('missing circle points');
  await drawPenStroke(
    page,
    viewport,
    [
      ...circle,
      { x: circleLast.x, y: circleLast.y, pressure: 0.5, delayMs: holdWait },
      { x: circleLast.x, y: circleLast.y - 30, pressure: 0.5, delayMs: 30 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);
  // B3-fix2 ruling 5: verify adjusted ellipse actually expanded upward by -30 px
  await expect.poll(() => hasInkNear(page, circleLast.x, circleLast.y - 28, 10)).toBe(true);

  // 4) Triangle draw-and-hold
  const tri = trianglePoints(240, 440, 50);
  const triLast = tri.at(-1);
  if (!triLast) throw new Error('missing triangle points');
  await drawPenStroke(
    page,
    viewport,
    [...tri, { x: triLast.x, y: triLast.y, pressure: 0.5, delayMs: holdWait }],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(2);
});

test('[SHP-2] shapes tool snaps immediately on lift without hold and keeps active pen style', async ({
  page,
}) => {
  await openEditor(page);
  const viewport = page.locator('.viewport');

  // Set Pen colour to Crimson (#BD2B45)
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  await page.getByRole('radio', { name: 'Crimson' }).click();
  await page.keyboard.press('Escape');

  // Switch to Shapes tool and draw a quick line with NO hold delay
  await selectTool(page, 'Shapes');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 140, y: 240, pressure: 0.6, delayMs: 6 },
      { x: 240, y: 242, pressure: 0.6, delayMs: 6 },
      { x: 340, y: 240, pressure: 0.6, delayMs: 6 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Rendered pixels on the line carry the Crimson red channel dominance (r > g + 40)
  const crimsonHit = await page.evaluate(() => {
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
    for (let y = 234; y <= 246; y++) {
      const c = nen.editor.probe(r.left + 240, r.top + y).top?.rgba;
      if (c && c[0] > c[1] + 40 && c[0] > 100) return true;
    }
    return false;
  });
  expect(crimsonHit).toBe(true);

  // Single undo removes the Shapes tool stroke (1 history.run)
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect.poll(() => strokeCount(page)).toBe(0);
});
