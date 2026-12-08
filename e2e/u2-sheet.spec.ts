import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openEditor } from './support/editor.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { expect, test, type Page } from './support/test.ts';

interface SheetServicesBridge {
  readonly services?: {
    readonly services: {
      readonly actions: {
        invoke(
          id: string,
          ctx: { screen: 'editor'; source: 'keyboard' | 'toolbar' | 'menu' },
        ): Promise<unknown>;
      };
      readonly docStore: {
        open(id: string): Promise<{
          getMap(name: string): { set(k: string, v: unknown): void };
        }>;
        flush(): Promise<void>;
      };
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

async function clearHoverAndFocus(page: Page, blur = true): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate((shouldBlur) => {
    const g = globalThis as unknown as {
      document: { activeElement?: { blur?: () => void } | null };
    };
    if (shouldBlur) g.document.activeElement?.blur?.();
  }, blur);
  await settleTransitions(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as {
          requestAnimationFrame(cb: () => void): void;
        };
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
}

async function captureBar(page: Page, width: number, file: string): Promise<void> {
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
    await page.screenshot({ path: file, clip });
  }
}

test.describe('U2 real-size toolbar sheets', () => {
  test.skip(process.env.NEN_SHEETS !== '1', 'Opt-in sheet capture (set NEN_SHEETS=1)');
  test.use({ deviceScaleFactor: 2 });

  test('[TOOL-2] capture toolbar sheets across widths, themes, preset counts, and 1366 states', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const phase = process.env.NEN_SHEET_PHASE === 'before' ? 'before' : 'after';
    const outDir =
      process.env.NEN_SHEET_OUT ?? join(process.cwd(), 'docs/design/brand/sheets/U2', phase);
    mkdirSync(outDir, { recursive: true });

    await page.setViewportSize({ width: 1366, height: 820 });
    const notebookId = await openEditor(page);

    for (const theme of THEMES) {
      await setColorScheme(page, theme);
      await clearHoverAndFocus(page);

      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 820 });
        await clearHoverAndFocus(page);

        for (const count of COUNTS) {
          await setPresetCount(page, count);
          await clearHoverAndFocus(page);

          const file = join(outDir, `w${String(width)}-${theme}-p${String(count)}.png`);
          await captureBar(page, width, file);

          if (width === 375) {
            const moreBtn = page.getByRole('button', { name: 'More options', exact: true }).first();
            await moreBtn.click();
            const sheetDialog = page.getByRole('dialog').last();
            await expect(sheetDialog).toBeVisible();
            // Scroll the More card's tools/preset section so the add row (at P <= 3) and preset 4 (at P = 4) are visible.
            await page.evaluate(() => {
              const g = globalThis as unknown as {
                document: {
                  querySelector(s: string): {
                    scrollIntoView?(opts?: { block?: string }): void;
                  } | null;
                  querySelectorAll(s: string): ArrayLike<{
                    scrollHeight: number;
                    clientHeight: number;
                    scrollTop: number;
                  }>;
                };
              };
              const target =
                g.document.querySelector('[role="menuitem"][aria-label^="Preset 4"]') ??
                Array.from(
                  (
                    g.document as unknown as {
                      querySelectorAll(s: string): ArrayLike<{
                        textContent?: string | null;
                        scrollIntoView?(opts?: { block?: string }): void;
                      }>;
                    }
                  ).querySelectorAll('[role="menuitem"]'),
                ).find((el) => el.textContent?.includes('Save current pen as preset'));
              target?.scrollIntoView?.({ block: 'end' });
            });
            await clearHoverAndFocus(page);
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
            await clearHoverAndFocus(page);
          }
        }
      }
    }

    // 1366 state row in both themes (after phase only: selected, focus-visible, duplicate highlight, read-only)
    if (phase === 'after') {
      await page.setViewportSize({ width: 1366, height: 820 });
      await setPresetCount(page, 3);
      await setReducedMotion(page, 'reduce');

      for (const theme of THEMES) {
        await setColorScheme(page, theme);
        await clearHoverAndFocus(page);

        // 1) Selected state: apply preset 1
        await page.locator('[data-item-id="preset1"][data-preset-kind="filled"]').click();
        await clearHoverAndFocus(page);
        await captureBar(page, 1366, join(outDir, `state-selected-${theme}.png`));

        // 2) Focus-visible state: keyboard Tab/ArrowRight to preset 2
        await page.locator('[data-item-id="preset1"][data-preset-kind="filled"]').focus();
        await page.keyboard.press('ArrowRight');
        await page.mouse.move(0, 0);
        await settleTransitions(page);
        await captureBar(page, 1366, join(outDir, `state-focus-${theme}.png`));

        // 3) Duplicate highlight state: switch to Eraser (unselects preset 1), trigger duplicate save of preset 1
        await page.getByRole('button', { name: 'Eraser', exact: true }).first().click();
        await clearHoverAndFocus(page);
        await page.evaluate(async () => {
          const nen = (globalThis as unknown as { __nen?: SheetServicesBridge }).__nen;
          await nen?.services?.services.actions.invoke('preset.saveCurrent', {
            screen: 'editor',
            source: 'menu',
          });
        });
        await expect(page.locator('[data-item-id="preset1"]')).toHaveAttribute(
          'data-preset-feedback',
          'highlight',
        );
        await captureBar(page, 1366, join(outDir, `state-highlight-${theme}.png`));
      }

      // 4) Read-only state: mark notebook schema higher and reopen
      await page.evaluate(async (nbId) => {
        const nen = (globalThis as unknown as { __nen?: SheetServicesBridge }).__nen;
        const doc = await nen?.services?.services.docStore.open(`nb:${nbId}`);
        doc?.getMap('meta').set('schema', 99);
        await nen?.services?.services.docStore.flush();
      }, notebookId);
      await page.reload();
      await expect(page.locator('header[aria-label="Document controls"]').last()).toBeVisible();
      for (const theme of THEMES) {
        await setColorScheme(page, theme);
        await clearHoverAndFocus(page);
        await captureBar(page, 1366, join(outDir, `state-readonly-${theme}.png`));
      }
    }
  });
});
