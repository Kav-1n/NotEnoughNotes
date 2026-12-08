import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openEditor } from './support/editor.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { expect, test, type Page } from './support/test.ts';

interface SheetServicesBridge {
  readonly services?: {
    readonly services: {
      readonly prefs: {
        readonly accessor: {
          get(key: string): unknown;
          setPreset(id: string, value: Record<string, unknown>, order?: string): void;
          deletePreset(id: string): void;
        };
      };
    };
  };
}

interface PresetSeed {
  readonly id: string;
  readonly order: string;
  readonly value: {
    readonly tool: number;
    readonly color: string;
    readonly width: number;
    readonly stabiliser: number;
    readonly nibAngle?: number | 'auto';
  };
}

// Includes two Ballpoint presets in different colours & widths (Obsidian 1.5, Cobalt Blue 3.0).
const SEED_PRESETS: readonly PresetSeed[] = [
  {
    id: 'sheet-p1',
    order: 'a0',
    value: { tool: 1, color: '#191820FF', width: 1.5, stabiliser: 20 },
  },
  {
    id: 'sheet-p2',
    order: 'a1',
    value: { tool: 1, color: '#1D5EC4FF', width: 3.0, stabiliser: 20 },
  },
  {
    id: 'sheet-p3',
    order: 'a2',
    value: { tool: 2, color: '#7151B8FF', width: 2.5, stabiliser: 35, nibAngle: 45 },
  },
  {
    id: 'sheet-p4',
    order: 'a3',
    value: { tool: 4, color: '#FCE87AFF', width: 16.0, stabiliser: 0 },
  },
];

const WIDTHS = [375, 661, 776, 1000, 1366] as const;
const THEMES = ['light', 'dark'] as const;
const COUNTS = [0, 1, 3, 4] as const;

async function setPresetCount(page: Page, count: number): Promise<void> {
  await page.evaluate(
    ({ presets, targetCount }) => {
      const nen = (globalThis as unknown as { __nen?: SheetServicesBridge }).__nen;
      const accessor = nen?.services?.services.prefs.accessor;
      if (!accessor) throw new Error('Missing prefs accessor');
      const existing = accessor.get('presets') as readonly { readonly id: string }[] | undefined;
      for (const p of existing ?? []) {
        accessor.deletePreset(p.id);
      }
      for (let i = 0; i < targetCount; i++) {
        const seed = presets[i];
        if (seed) accessor.setPreset(seed.id, seed.value, seed.order);
      }
    },
    { presets: SEED_PRESETS, targetCount: count },
  );
}

test.describe('U2 real-size toolbar sheets', () => {
  test.skip(process.env.NEN_SHEETS !== '1', 'Opt-in sheet capture (set NEN_SHEETS=1)');
  test.use({ deviceScaleFactor: 2 });

  test('[TOOL-2] capture toolbar sheets across widths, themes, and preset counts', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const phase = process.env.NEN_SHEET_PHASE === 'before' ? 'before' : 'after';
    const outDir = join(process.cwd(), 'docs/design/brand/sheets/U2', phase);
    mkdirSync(outDir, { recursive: true });

    await page.setViewportSize({ width: 1366, height: 820 });
    await openEditor(page);

    for (const theme of THEMES) {
      await setColorScheme(page, theme);
      await settleTransitions(page);

      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 820 });
        await settleTransitions(page);

        for (const count of COUNTS) {
          await setPresetCount(page, count);
          await settleTransitions(page);

          // Clear any stray focus ring from prior More close and wait one frame for layout.
          await page.evaluate(
            () =>
              new Promise<void>((resolve) => {
                const g = globalThis as unknown as {
                  document: { activeElement?: { blur?: () => void } | null };
                  requestAnimationFrame(cb: () => void): void;
                };
                g.document.activeElement?.blur?.();
                g.requestAnimationFrame(() => {
                  resolve();
                });
              }),
          );

          const chromeHeader = page.locator('header[aria-label="Document controls"]').last();
          await expect(chromeHeader).toBeVisible();
          const box = await chromeHeader.boundingBox();
          expect(box).not.toBeNull();
          if (box) {
            const padY = 12;
            const clip = {
              x: Math.max(0, Math.floor(box.x - 8)),
              y: Math.max(0, Math.floor(box.y - padY)),
              width: Math.min(width, Math.ceil(box.width + 16)),
              height: Math.min(
                820 - Math.max(0, Math.floor(box.y - padY)),
                Math.ceil(box.height + padY * 2),
              ),
            };
            const file = join(outDir, `w${String(width)}-${theme}-p${String(count)}.png`);
            await page.screenshot({ path: file, clip });
          }

          if (width === 375) {
            const moreBtn = page.getByRole('button', { name: 'More options', exact: true }).first();
            await moreBtn.click();
            const sheetDialog = page.getByRole('dialog').last();
            await expect(sheetDialog).toBeVisible();
            await settleTransitions(page);
            const sheetBox = await sheetDialog.boundingBox();
            if (sheetBox) {
              const clip = {
                x: Math.max(0, Math.floor(sheetBox.x)),
                y: Math.max(0, Math.floor(sheetBox.y)),
                width: Math.min(width, Math.ceil(sheetBox.width)),
                height: Math.min(
                  820 - Math.max(0, Math.floor(sheetBox.y)),
                  Math.ceil(sheetBox.height),
                ),
              };
              const moreFile = join(outDir, `w375-${theme}-p${String(count)}-more.png`);
              await page.screenshot({ path: moreFile, clip });
            }
            await page.keyboard.press('Escape');
            await expect(sheetDialog).toHaveCount(0);
          }
        }
      }
    }
  });
});
