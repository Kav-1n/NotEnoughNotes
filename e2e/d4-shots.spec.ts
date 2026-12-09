import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { strokeCount } from './support/editor.ts';
import { createFolder, seedRealNotebook, settleAnimations } from './support/library.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

const SPEC_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SPEC_DIR, '..');

function resolveLabel(): string | null {
  const raw = process.env.D4_SHOTS?.trim();
  if (!raw) {
    return null;
  }
  if (!/^[A-Za-z0-9_-]+$/.test(raw)) {
    throw new Error(`Invalid D4_SHOTS="${raw}": use only letters, digits, '-' or '_'.`);
  }
  return raw;
}

async function waitForSettledUi(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const g = globalThis as unknown as {
      document: { fonts?: { ready: Promise<unknown> } };
    };
    if (g.document.fonts) {
      await g.document.fonts.ready;
    }
  });
  await settleAnimations(page);
}

/**
 * Waits until every rendered ink tile canvas has its backing store redrawn at the current
 * `devicePixelRatio` (preventing stretched pre-resize rasters in editor screenshots).
 */
async function waitForSharpInkTiles(page: Page): Promise<void> {
  await expect
    .poll(async () =>
      page.evaluate(() => {
        interface CanvasLike {
          readonly width: number;
          getBoundingClientRect(): { readonly width: number; readonly height: number };
        }
        const g = globalThis as unknown as {
          readonly devicePixelRatio: number;
          readonly document: { querySelectorAll(sel: string): Iterable<CanvasLike> };
        };
        const dpr = g.devicePixelRatio || 1;
        const tiles = Array.from(g.document.querySelectorAll('.viewport canvas.tile.ink'));
        if (tiles.length === 0) return false;
        return tiles.every((canvas) => {
          const rect = canvas.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          return Math.abs(canvas.width / rect.width - dpr) <= 0.05;
        });
      }),
    )
    .toBe(true);
}

/** Generates a natural-looking handwritten wave line of pen samples. */
function makeHandwritingLine(
  startX: number,
  y: number,
  length: number,
  amplitude: number,
  cycles: number,
  steps = 36,
): PenStrokePoint[] {
  const pts: PenStrokePoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = startX + length * t;
    const wave =
      Math.sin(t * Math.PI * 2 * cycles) * amplitude +
      Math.sin(t * Math.PI * 2 * (cycles * 2.3)) * (amplitude * 0.35);
    const pressure = 0.42 + 0.25 * Math.sin(t * Math.PI);
    pts.push({ x, y: y + wave, pressure });
  }
  return pts;
}

interface SeedHooks {
  readonly __nen: {
    readonly services: {
      readonly services: {
        readonly docStore: { flush(): Promise<void> };
        readonly library: {
          readonly doc: { transact(fn: () => void, origin: string): void };
          readonly accessor: {
            readonly notebooks: {
              create(input: object, origin: string): { readonly id: string };
              update(id: string, patch: object, origin: string): unknown;
            };
            readonly tags: { create(input: object): { readonly id: string } };
          };
        };
      };
    };
  };
}

test('[APP-1] D4 visual refresh shots', async ({ page }, testInfo) => {
  const label = resolveLabel();
  test.skip(
    label === null || testInfo.project.name !== 'chromium-landscape',
    'Set D4_SHOTS=<label> on chromium-landscape to capture D4 visual refresh shots.',
  );
  if (label === null) {
    return;
  }

  const outDir = path.join(ROOT_DIR, '.shots', 'D4', label);
  fs.mkdirSync(outDir, { recursive: true });

  const saveShot = async (name: string): Promise<void> => {
    await waitForSettledUi(page);
    await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: false });
  };

  // Start in light theme at 1180x820 (iPad 11" landscape)
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('./#/');
  await waitForAppReady(page);
  await settleTransitions(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // Seed realistic folders, tags, and notebooks (no lorem)
  const fallFolderId = await createFolder(page, 'Fall 2026');
  await createFolder(page, 'Work & Projects');
  const mathNotebookId = await seedRealNotebook(page, 'MATH 204 — Lecture 14');

  await page.evaluate(
    async ({ nbId, folderId }: { nbId: string; folderId: string }) => {
      const { services } = (globalThis as unknown as SeedHooks).__nen.services;
      services.library.doc.transact(() => {
        const calcTag = services.library.accessor.tags.create({ name: 'calculus' }).id;
        const bioTag = services.library.accessor.tags.create({ name: 'biology' }).id;
        const examTag = services.library.accessor.tags.create({ name: 'exam-prep' }).id;
        const meetTag = services.library.accessor.tags.create({ name: 'meetings' }).id;

        services.library.accessor.notebooks.update(
          nbId,
          { starred: true, pageCount: 8, tags: [calcTag], cover: { kind: 'page1' } },
          'local',
        );

        const entries = [
          {
            title: 'BIO 302 — Cellular Respiration',
            folder: null,
            starred: false,
            pageCount: 14,
            tags: [bioTag],
            cover: { kind: 'palette', id: 'teal' },
          },
          {
            title: 'Linear Algebra — Ch. 6',
            folder: null,
            starred: true,
            pageCount: 11,
            tags: [examTag],
            cover: { kind: 'palette', id: 'obsidian' },
          },
          {
            title: 'Fall Ecology Fieldwork',
            folder: null,
            starred: false,
            pageCount: 6,
            tags: [bioTag],
            cover: { kind: 'palette', id: 'forest' },
          },
          {
            title: 'Product Roadmap Q4',
            folder: null,
            starred: false,
            pageCount: 9,
            tags: [meetTag],
            cover: { kind: 'palette', id: 'lavender' },
          },
          {
            title: 'Rosemary Focaccia',
            folder: null,
            starred: true,
            pageCount: 3,
            tags: [],
            cover: { kind: 'palette', id: 'ivory' },
          },
          {
            title: 'Seminar Readings',
            folder: folderId,
            starred: false,
            pageCount: 5,
            tags: [examTag],
            cover: { kind: 'page1' },
          },
        ];

        const baseMs = Date.now() - 60_000;
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          if (!entry) continue;
          services.library.accessor.notebooks.create(
            {
              ...entry,
              createdAt: { ms: baseMs - (i + 1) * 3_600_000, counter: 0, deviceId: 'd4-seed' },
            },
            'local',
          );
        }
      }, 'local');
      await services.docStore.flush();
    },
    { nbId: mathNotebookId, folderId: fallFolderId },
  );

  await expect(page.getByRole('link', { name: /^MATH 204/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Fall 2026/ }).first()).toBeVisible();

  // 1. Library light landscape (1180x820)
  await saveShot('library-light-1180x820');

  // 2. Library light expanded boundary (1024x768)
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByRole('navigation', { name: 'Library navigation' })).toBeVisible();
  await saveShot('library-light-1024x768');

  // 3. Library light portrait (820x1180)
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await saveShot('library-light-820x1180');

  // 4. Library drawer open in light portrait (820x1180)
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const drawer = page.getByRole('dialog', { name: 'Library navigation' });
  await expect(drawer).toBeVisible();
  await saveShot('library-drawer-light-820x1180');
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);

  // 5. Sheet light landscape (NewNotebookSheet with form controls, 1180x820)
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'New notebook' }).click();
  const sheetDialog = page.getByRole('dialog', { name: 'New notebook' });
  await expect(sheetDialog).toBeVisible();
  await sheetDialog.getByRole('textbox').fill('Organic Chemistry Notes');
  await saveShot('sheet-light-1180x820');

  // 6. Sheet dark landscape (1180x820)
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await saveShot('sheet-dark-1180x820');
  await sheetDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(sheetDialog).toHaveCount(0);

  // 7. Library dark landscape (1180x820)
  await saveShot('library-dark-1180x820');

  // Switch back to light before opening Editor
  await setColorScheme(page, 'light');
  await settleTransitions(page);

  // Open the seeded real notebook in the Editor
  await page.goto(`./#/n/${encodeURIComponent(mathNotebookId)}`);
  const inkCanvas = page.locator('.viewport canvas.tile.ink').first();
  await expect(inkCanvas).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((globalThis as unknown as { __nen?: { editor?: unknown } }).__nen?.editor),
  );

  // Draw a few lines of handwriting strokes on the page
  const viewport = page.locator('.viewport');
  const lines: readonly PenStrokePoint[][] = [
    makeHandwritingLine(320, 210, 260, 7, 6),
    makeHandwritingLine(320, 265, 380, 5, 11),
    makeHandwritingLine(320, 315, 340, 6, 9),
    makeHandwritingLine(320, 370, 290, 5, 8),
  ];
  for (const pts of lines) {
    await drawPenStroke(page, viewport, pts, { mode: 'synthetic' });
  }
  await expect.poll(() => strokeCount(page)).toBe(lines.length);

  // 8. Editor light landscape (1180x820, toolbar visible)
  await waitForSharpInkTiles(page);
  await saveShot('editor-light-1180x820');

  // 9. Tool options light landscape (Pen options popover open, 1180x820)
  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await expect(penBtn).toBeVisible();
  await penBtn.click();
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
  await waitForSharpInkTiles(page);
  await saveShot('tool-options-light-1180x820');

  // Close popover for compact and dark editor shots
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Pen options' })).toHaveCount(0);

  // 10. Editor light compact (320x800)
  await page.setViewportSize({ width: 320, height: 800 });
  await expect(inkCanvas).toBeVisible();
  await waitForSharpInkTiles(page);
  await saveShot('editor-light-320x800');

  // 11. Editor dark landscape (1180x820)
  await page.setViewportSize({ width: 1180, height: 820 });
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await waitForSharpInkTiles(page);
  await saveShot('editor-dark-1180x820');
});
