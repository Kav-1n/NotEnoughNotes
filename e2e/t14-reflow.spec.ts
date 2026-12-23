import { openNotebook } from './support/editor.ts';
import { settleTransitions } from './support/media.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

async function setTextScale(page: Page, pct: number): Promise<void> {
  await page.evaluate((p) => {
    (
      globalThis as unknown as {
        document: { documentElement: { style: { fontSize: string } } };
      }
    ).document.documentElement.style.fontSize = `${String(p)}%`;
  }, pct);
  await settleTransitions(page);
}

async function resetTextScale(page: Page): Promise<void> {
  await page.evaluate(() => {
    (
      globalThis as unknown as {
        document: { documentElement: { style: { fontSize: string } } };
      }
    ).document.documentElement.style.fontSize = '';
  });
}

async function measureSheetBody(
  page: Page,
  dialog: ReturnType<Page['getByRole']>,
): Promise<{ overflow: number; scrollLeftAfterPan: number }> {
  const body = dialog.locator('[class*="sheetBody"]').first();
  await expect(body).toBeVisible();
  const box = await body.boundingBox();
  expect(box).not.toBeNull();
  const overflow = await body.evaluate((rawEl) => {
    const el = rawEl as unknown as { scrollWidth: number; clientWidth: number };
    return el.scrollWidth - el.clientWidth;
  });
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + Math.min(80, box.height / 2));
    await page.mouse.wheel(400, 0);
    await settleTransitions(page);
  }
  const scrollLeftAfterPan = await body.evaluate(
    (rawEl) => (rawEl as unknown as { scrollLeft: number }).scrollLeft,
  );
  return { overflow, scrollLeftAfterPan };
}

test.describe('T14j reflow at 320 pt and 200 % text & SegmentedControl D1', () => {
  test('[APP-1][TOOL-1] @layout @slim-only 1a-1d: Paper stepper, Pen swatches & Custom tab, and Export Format reflow cleanly at 320 pt and 200 % text', async ({
    page,
  }) => {
    await openNotebook(page, 2);
    try {
      await setTextScale(page, 200);

      // 1a. Paper & template: "Line spacing" stepper fits without sideways scroll and keeps >= 44 pt buttons
      await page
        .getByRole('button', { name: /More options/i })
        .first()
        .click();
      await page.getByRole('menuitem', { name: /Paper & template/i }).click();
      const paperDlg = page.getByRole('dialog', { name: 'Paper & template' });
      await expect(paperDlg).toBeVisible();
      const paperRes = await measureSheetBody(page, paperDlg);
      expect
        .soft(paperRes.overflow, '1a Paper & template (200%) overflow <= 1 px')
        .toBeLessThanOrEqual(1);
      expect
        .soft(paperRes.scrollLeftAfterPan, '1a Paper & template (200%) scrollLeft stays 0')
        .toBe(0);

      const stepperBtns = paperDlg.locator('[class*="stepperBtn"]');
      expect(await stepperBtns.count()).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < (await stepperBtns.count()); i += 1) {
        const b = await stepperBtns.nth(i).boundingBox();
        expect(b, `1a stepper button ${String(i)} visible`).not.toBeNull();
        if (b) {
          expect(b.width, `1a stepper button ${String(i)} width >= 44`).toBeGreaterThanOrEqual(
            43.5,
          );
          expect(b.height, `1a stepper button ${String(i)} height >= 44`).toBeGreaterThanOrEqual(
            43.5,
          );
        }
      }
      await page.keyboard.press('Escape');
      await expect(paperDlg).toHaveCount(0);

      // 1b & 1c. Pen options: Curated 6x44 swatch grid and Custom color tab both have 0 overflow
      await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
      const penDlg = page.getByRole('dialog', { name: /Pen/i });
      await expect(penDlg).toBeVisible();
      const penCuratedRes = await measureSheetBody(page, penDlg);
      expect
        .soft(penCuratedRes.overflow, '1b Pen curated (200%) overflow <= 1 px')
        .toBeLessThanOrEqual(1);
      expect
        .soft(penCuratedRes.scrollLeftAfterPan, '1b Pen curated (200%) scrollLeft stays 0')
        .toBe(0);

      const swatches = penDlg.locator('[class*="swatchGrid"] [role="radio"]');
      const swatchCount = await swatches.count();
      expect(swatchCount).toBe(12);
      for (let i = 0; i < swatchCount; i += 1) {
        const b = await swatches.nth(i).boundingBox();
        expect(b).not.toBeNull();
        if (b) {
          expect(b.width, `1b swatch ${String(i)} width >= 44`).toBeGreaterThanOrEqual(43.5);
          expect(b.height, `1b swatch ${String(i)} height >= 44`).toBeGreaterThanOrEqual(43.5);
        }
      }

      // 1c. Custom color tab at 200%
      await penDlg.getByRole('tab', { name: /Custom/i }).click();
      await settleTransitions(page);
      const penCustomRes = await measureSheetBody(page, penDlg);
      expect
        .soft(penCustomRes.overflow, '1c Pen custom (200%) overflow <= 1 px')
        .toBeLessThanOrEqual(1);
      expect
        .soft(penCustomRes.scrollLeftAfterPan, '1c Pen custom (200%) scrollLeft stays 0')
        .toBe(0);
      const saveColorBtn = penDlg.getByRole('button', { name: /Save custom color/i });
      const saveBox = await saveColorBtn.boundingBox();
      expect(saveBox).not.toBeNull();
      if (saveBox) {
        expect(saveBox.height, '1c Save custom color height >= 44').toBeGreaterThanOrEqual(43.5);
      }
      await page.keyboard.press('Escape');
      await expect(penDlg).toHaveCount(0);

      // 1d. Export sheet, Format: "NotEnoughNotes notebook (.nen)" wraps between words, never mid-word
      await page
        .getByRole('button', { name: /More options/i })
        .first()
        .click();
      await page.getByRole('menuitem', { name: /Share & export/i }).click();
      const exportDlg = page.getByRole('dialog', { name: 'Export & share' });
      await expect(exportDlg).toBeVisible();
      const exportRes = await measureSheetBody(page, exportDlg);
      expect(exportRes.overflow, '1d Export (200%) overflow <= 1 px').toBeLessThanOrEqual(1);
      expect(exportRes.scrollLeftAfterPan, '1d Export (200%) scrollLeft stays 0').toBe(0);

      const nenRadio = exportDlg.getByRole('radio', { name: /NotEnoughNotes notebook/i });
      await nenRadio.scrollIntoViewIfNeeded();
      await expect(nenRadio).toBeVisible();
      const wordLineCounts = await nenRadio.evaluate((rawRadio) => {
        const doc = (
          globalThis as unknown as {
            document: {
              createTreeWalker(root: unknown, whatToShow: number): { nextNode(): unknown };
              createRange(): {
                setStart(node: unknown, offset: number): void;
                setEnd(node: unknown, offset: number): void;
                getClientRects(): ArrayLike<{ top: number; height: number }>;
              };
            };
          }
        ).document;
        const span = (rawRadio as unknown as { querySelector(s: string): unknown }).querySelector(
          'span',
        );
        if (!span) return null;
        // Collect all text nodes inside the label span so we can locate each word across <wbr> boundaries.
        const textNodes: { node: unknown; text: string; start: number }[] = [];
        const walker = doc.createTreeWalker(span, 4 /* NodeFilter.SHOW_TEXT */);
        let full = '';
        let n = walker.nextNode();
        while (n) {
          const t = (n as { nodeValue: string | null }).nodeValue ?? '';
          textNodes.push({ node: n, text: t, start: full.length });
          full += t;
          n = walker.nextNode();
        }
        const locate = (idx: number, isEnd: boolean): { node: unknown; offset: number } => {
          for (const entry of textNodes) {
            const limit = entry.start + entry.text.length;
            if (isEnd ? idx <= limit : idx < limit) {
              return { node: entry.node, offset: idx - entry.start };
            }
          }
          const last = textNodes[textNodes.length - 1];
          return { node: last?.node, offset: last?.text.length ?? 0 };
        };
        const words = ['NotEnough', 'Notes', 'notebook', '(.nen)'];
        const counts: Record<string, number> = {};
        for (const w of words) {
          const pos = full.indexOf(w);
          if (pos < 0) {
            counts[w] = -1;
            continue;
          }
          const startPos = locate(pos, false);
          const endPos = locate(pos + w.length, true);
          const range = doc.createRange();
          range.setStart(startPos.node, startPos.offset);
          range.setEnd(endPos.node, endPos.offset);
          const rects = Array.from(range.getClientRects()).filter((r) => r.height > 0);
          const distinctLines = new Set(rects.map((r) => Math.round(r.top / 4)));
          counts[w] = distinctLines.size;
        }
        return { full, counts };
      });
      expect(wordLineCounts).not.toBeNull();
      expect(wordLineCounts?.full.trim()).toBe('NotEnoughNotes notebook (.nen)');
      for (const word of ['NotEnough', 'Notes', 'notebook', '(.nen)']) {
        expect
          .soft(
            wordLineCounts?.counts[word],
            `1d "${word}" must stay on 1 line (no mid-word break)`,
          )
          .toBe(1);
      }
      await page.keyboard.press('Escape');
      await expect(exportDlg).toHaveCount(0);
    } finally {
      await resetTextScale(page);
    }
  });

  test('[APP-1] @layout @slim-only 1e: Settings compact header shows section titles in full at 320 pt and 200 % text', async ({
    page,
  }) => {
    await page.goto('./#/settings/general');
    await waitForAppReady(page);
    // The PWA install card floats over Back on Sync & storage and appears at a random moment, so turn it off.
    await page.evaluate(async () => {
      const { __nen } = globalThis as unknown as {
        __nen: {
          services: { services: { device: { set(key: string, value: unknown): Promise<void> } } };
        };
      };
      await __nen.services.services.device.set('pwa.installDismissed', true);
    });
    try {
      await setTextScale(page, 200);

      for (const section of [
        { id: 'general', title: 'General & appearance' },
        { id: 'sync', title: 'Sync & storage' },
        { id: 'pencil', title: 'Pencil & touch' },
      ] as const) {
        const navBtn = page.getByTestId(`settings-nav-${section.id}`);
        await expect(navBtn).toBeVisible();
        await navBtn.click();
        await settleTransitions(page);

        const header = page.locator('[class*="stackHeader"]').first();
        await expect(header).toBeVisible();
        const heading = header.locator('h2').first();
        await expect(heading).toHaveText(section.title);

        const metrics = await header.evaluate((rawHdr) => {
          interface Rect {
            left: number;
            right: number;
            top: number;
            bottom: number;
            width: number;
            height: number;
          }
          interface El {
            scrollWidth: number;
            clientWidth: number;
            getBoundingClientRect(): Rect;
            querySelector(s: string): El | null;
          }
          const hdr = rawHdr as unknown as El;
          const back = hdr.querySelector('[data-testid="settings-stack-back"]');
          const h2 = hdr.querySelector('h2');
          const done = hdr.querySelector('[data-testid="settings-done"]');
          const hr = hdr.getBoundingClientRect();
          const br = back?.getBoundingClientRect() ?? null;
          const tr = h2?.getBoundingClientRect() ?? null;
          const dr = done?.getBoundingClientRect() ?? null;
          const overlaps = (a: Rect | null, b: Rect | null): boolean => {
            if (!a || !b) return false;
            return (
              a.left < b.right - 0.5 &&
              a.right > b.left + 0.5 &&
              a.top < b.bottom - 0.5 &&
              a.bottom > b.top + 0.5
            );
          };
          return {
            titleOverflowX: h2 ? h2.scrollWidth - h2.clientWidth : -1,
            titleRightOverHeader: tr ? tr.right - hr.right : -1,
            backOverlapsTitle: overlaps(br, tr),
            doneOverlapsTitle: overlaps(dr, tr),
            backSize: br ? { w: br.width, h: br.height } : null,
            doneSize: dr ? { w: dr.width, h: dr.height } : null,
          };
        });

        expect
          .soft(
            metrics.titleOverflowX,
            `1e Settings/${section.title} title must not clip horizontally`,
          )
          .toBeLessThanOrEqual(1);
        expect(
          metrics.titleRightOverHeader,
          `1e Settings/${section.title} title stays inside header`,
        ).toBeLessThanOrEqual(1);
        expect(metrics.backOverlapsTitle, `1e Settings/${section.title} back != title`).toBe(false);
        expect(metrics.doneOverlapsTitle, `1e Settings/${section.title} done != title`).toBe(false);
        expect(metrics.backSize?.w ?? 0).toBeGreaterThanOrEqual(43.5);
        expect(metrics.backSize?.h ?? 0).toBeGreaterThanOrEqual(43.5);
        expect(metrics.doneSize?.w ?? 0).toBeGreaterThanOrEqual(43.5);
        expect(metrics.doneSize?.h ?? 0).toBeGreaterThanOrEqual(43.5);

        await page.getByTestId('settings-stack-back').click();
        await settleTransitions(page);
      }

      // 1f: Toolbar radial slot button stays inside its pane at 320 pt and 200%
      const toolbarNav = page.getByTestId('settings-nav-toolbar');
      await expect(toolbarNav).toBeVisible();
      await toolbarNav.click();
      await settleTransitions(page);
      const toolbarPane = page.getByTestId('settings-pane-toolbar');
      await expect(toolbarPane).toBeVisible();
      const slotOverflow = await toolbarPane.evaluate((rawPane) => {
        const pane = rawPane as unknown as {
          getBoundingClientRect(): { right: number };
          querySelectorAll(s: string): ArrayLike<{
            textContent: string | null;
            getBoundingClientRect(): { right: number };
          }>;
        };
        const pr = pane.getBoundingClientRect();
        let maxOver = 0;
        for (const btn of Array.from(pane.querySelectorAll('button'))) {
          const over = btn.getBoundingClientRect().right - pr.right;
          if (over > maxOver) maxOver = over;
        }
        return maxOver;
      });
      expect(
        slotOverflow,
        '1f Toolbar slot buttons stay inside pane at 320 pt 200%',
      ).toBeLessThanOrEqual(1);

      // 1f: Document behind Settings has no sideways overflow from Library shell
      const docOverflow = await page.evaluate(() => {
        const de = (
          globalThis as unknown as {
            document: { documentElement: { scrollWidth: number; clientWidth: number } };
          }
        ).document.documentElement;
        return de.scrollWidth - de.clientWidth;
      });
      expect(docOverflow, '1f Document overflow behind Settings <= 1 px').toBeLessThanOrEqual(1);
    } finally {
      await resetTextScale(page);
    }
  });

  test('[APP-1] @layout @slim-only 1f: Settings drop-downs stay inside their rows at 320 pt and 300 % text', async ({
    page,
  }) => {
    await page.goto('./#/settings/general');
    await waitForAppReady(page);
    await page.getByTestId('settings-nav-general').click();
    const selects = page.locator('select[class*="selectInput"]');
    await expect(selects.first()).toBeVisible();
    try {
      await setTextScale(page, 300);
      for (const select of await selects.all()) {
        const overRow = await select.evaluate((rawEl) => {
          interface El {
            closest(s: string): El | null;
            getBoundingClientRect(): { right: number };
          }
          const el = rawEl as unknown as El;
          const row = el.closest('[class*="row" i]');
          return row ? el.getBoundingClientRect().right - row.getBoundingClientRect().right : null;
        });
        expect.soft(overRow, 'select stays inside its row').not.toBeNull();
        expect.soft(overRow ?? 0, 'select stays inside its row').toBeLessThanOrEqual(1);
      }
    } finally {
      await resetTextScale(page);
    }
  });

  test('[APP-1] @layout D1: SegmentedControl re-measures on text-size change with frozen container and raises no ResizeObserver loop error', async ({
    page,
  }) => {
    await page.goto('./#/settings/pencil');
    await waitForAppReady(page);
    const navBtn = page.getByTestId('settings-nav-pencil');
    if (await navBtn.isVisible().catch(() => false)) {
      await navBtn.click();
      await settleTransitions(page);
    }

    const group = page.getByRole('radiogroup', { name: 'Writing hand' });
    await expect(group).toBeVisible();

    try {
      // Freeze both width (260 px) and height of the measuring container & group so neither
      // resizes on a text-size change. Zero out body letter-spacing so the unpinned sentinel
      // (not inherited letter-spacing) must drive the re-measure, and verify zero pageerror.
      await group.evaluate((rawGroup) => {
        interface StyleEl {
          style: {
            width: string;
            maxWidth: string;
            minWidth: string;
            height: string;
            maxHeight: string;
            minHeight: string;
            overflow: string;
            letterSpacing: string;
          };
          parentElement: StyleEl | null;
        }
        const doc = (globalThis as unknown as { document: { body: StyleEl } }).document;
        doc.body.style.letterSpacing = '0px';
        const g = rawGroup as unknown as StyleEl;
        g.style.height = '120px';
        g.style.maxHeight = '120px';
        g.style.minHeight = '120px';
        let cur = g.parentElement;
        while (cur && cur !== doc.body) {
          cur.style.width = '260px';
          cur.style.maxWidth = '260px';
          cur.style.minWidth = '260px';
          cur.style.height = '160px';
          cur.style.maxHeight = '160px';
          cur.style.minHeight = '160px';
          cur.style.overflow = 'hidden';
          cur = cur.parentElement;
        }
      });
      await settleTransitions(page);

      // Step text size up until stacked, then down until unstacked: both must re-measure cleanly
      // with zero pageerror (the E2E fixture fails on any ResizeObserver loop error).
      await setTextScale(page, 200);
      await expect(group).toHaveAttribute('data-stacked', 'true');

      await setTextScale(page, 90);
      await expect(group).not.toHaveAttribute('data-stacked', 'true');

      await setTextScale(page, 200);
      await expect(group).toHaveAttribute('data-stacked', 'true');
    } finally {
      await resetTextScale(page);
    }
  });
});

async function openEraserOptions(page: Page): Promise<void> {
  const eraser = page.getByRole('button', { name: 'Eraser', exact: true }).first();
  await eraser.click();
  await eraser.click();
  await expect(page.getByRole('radiogroup', { name: 'Eraser' })).toBeVisible();
}

async function openExportSheet(page: Page): Promise<void> {
  // Wide toolbars show Share & export as its own button; narrow ones keep it under More options.
  const direct = page.getByRole('button', { name: 'Share & export', exact: true });
  if (await direct.isVisible()) {
    await direct.click();
  } else {
    await page
      .getByRole('button', { name: /More options/i })
      .first()
      .click();
    await page.getByRole('menuitem', { name: /Share & export/i }).click();
  }
  await expect(page.getByRole('dialog', { name: 'Export & share' })).toBeVisible();
}

/** Counts `data-stacked` changes on every segmented control while nothing else is happening. */
async function stackFlips(page: Page): Promise<number> {
  await settleTransitions(page);
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const g = globalThis as unknown as {
          document: { body: unknown };
          MutationObserver: new (cb: (records: unknown[]) => void) => {
            observe(target: unknown, options: object): void;
            disconnect(): void;
          };
          setTimeout(cb: () => void, ms: number): void;
        };
        let count = 0;
        const observer = new g.MutationObserver((records) => {
          count += records.length;
        });
        observer.observe(g.document.body, {
          subtree: true,
          attributes: true,
          attributeFilter: ['data-stacked'],
        });
        g.setTimeout(() => {
          observer.disconnect();
          resolve(count);
        }, 800);
      }),
  );
}

test.describe('T14j review: stable and reachable layouts', () => {
  test('[APP-1][TOOL-1] B1: stacked segmented controls never flip layout on their own', async ({
    page,
  }) => {
    test.slow();
    await openNotebook(page, 1);
    const sweep = async (name: string, cases: readonly (readonly [number, number])[]) => {
      for (const [width, pct] of cases) {
        await page.setViewportSize({ width, height: 900 });
        await setTextScale(page, pct);
        expect
          .soft(await stackFlips(page), `${name} at ${String(width)} pt ${String(pct)}%`)
          .toBe(0);
      }
      await resetTextScale(page);
    };

    await openExportSheet(page);
    await sweep('Export', [
      [400, 100],
      [414, 100],
      [430, 100],
      [480, 125],
      [320, 200],
    ]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Export & share' })).toHaveCount(0);

    await page.setViewportSize({ width: 820, height: 900 });
    await openEraserOptions(page);
    await sweep('Eraser', [
      [320, 100],
      [320, 125],
      [340, 125],
      [350, 125],
      [350, 150],
      [820, 150],
      [430, 200],
      [450, 200],
    ]);
  });

  test('[APP-1] @layout @slim-only M2: segment icons stay beside their labels at normal text size', async ({
    page,
  }) => {
    await openNotebook(page, 1);
    const expectIconBeside = async (name: string): Promise<void> => {
      for (const radio of await page.getByRole('radiogroup', { name }).getByRole('radio').all()) {
        const icon = await radio.locator('svg').first().boundingBox();
        const label = await radio.locator('span').last().boundingBox();
        expect(
          (icon?.x ?? 0) + (icon?.width ?? 0),
          `${name} icon left of label`,
        ).toBeLessThanOrEqual((label?.x ?? 0) + 1);
      }
    };
    await openExportSheet(page);
    await expectIconBeside('Format');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Export & share' })).toHaveCount(0);
    await openEraserOptions(page);
    await expectIconBeside('Eraser');
  });

  test('[APP-1] @layout @slim-only M3: a long switch row keeps its switch beside the label', async ({
    page,
  }) => {
    await openNotebook(page, 1);
    await openEraserOptions(page);
    try {
      for (const pct of [100, 200]) {
        await setTextScale(page, pct);
        for (const toggle of await page.getByRole('switch').all()) {
          const sw = await toggle.boundingBox();
          const label = await toggle.locator('xpath=preceding-sibling::span[1]').boundingBox();
          expect(sw?.y ?? 0, `switch beside its label at ${String(pct)}%`).toBeLessThan(
            (label?.y ?? 0) + (label?.height ?? 0),
          );
        }
      }
    } finally {
      await resetTextScale(page);
    }
  });

  test('[APP-1] @layout @slim-only B2: the empty Library stays fully on screen at large text', async ({
    page,
  }) => {
    await page.goto('./');
    await waitForAppReady(page);
    const title = page.getByRole('heading', { name: 'Start your first notebook' });
    await expect(title).toBeVisible();
    try {
      for (const width of [320, 375]) {
        await page.setViewportSize({ width, height: 800 });
        for (const pct of [150, 200]) {
          await setTextScale(page, pct);
          const at = `at ${String(width)} pt ${String(pct)}%`;
          const actions = title.locator('xpath=..').getByRole('button');
          expect(await actions.count()).toBeGreaterThan(0);
          for (const el of [title, ...(await actions.all())]) {
            const box = await el.boundingBox();
            expect.soft(box?.x ?? -1, `left edge on screen ${at}`).toBeGreaterThanOrEqual(0);
            expect
              .soft((box?.x ?? 0) + (box?.width ?? 0), `right edge on screen ${at}`)
              .toBeLessThanOrEqual(width + 0.5);
          }
          const docOverflow = await page.evaluate(() => {
            const de = (
              globalThis as unknown as {
                document: { documentElement: { scrollWidth: number; clientWidth: number } };
              }
            ).document.documentElement;
            return de.scrollWidth - de.clientWidth;
          });
          expect.soft(docOverflow, `document does not pan ${at}`).toBeLessThanOrEqual(1);
        }
      }
    } finally {
      await resetTextScale(page);
    }
  });

  test('[APP-1][TOOL-1] @layout @slim-only R1: a re-measure keeps a scrolled tool sheet where it is', async ({
    page,
  }) => {
    await openNotebook(page, 1);
    await openEraserOptions(page);
    const body = page.locator('[class*="sheetBody"]').first();
    const scrollTop = (): Promise<number> =>
      body.evaluate((el) => (el as unknown as { scrollTop: number }).scrollTop);
    try {
      for (const [width, pct] of [
        [320, 100],
        [320, 200],
        [375, 150],
      ] as const) {
        await page.setViewportSize({ width, height: 800 });
        await setTextScale(page, pct);
        await body.evaluate((rawEl) => {
          const el = rawEl as unknown as { scrollTop: number; scrollHeight: number };
          el.scrollTop = el.scrollHeight;
        });
        const before = await scrollTop();
        expect(before, `sheet scrolls at ${String(width)} pt ${String(pct)}%`).toBeGreaterThan(0);
        // One point narrower and back: every segmented control measures again.
        await page.setViewportSize({ width: width - 1, height: 800 });
        await settleTransitions(page);
        await page.setViewportSize({ width, height: 800 });
        await settleTransitions(page);
        expect
          .soft(await scrollTop(), `scroll position kept at ${String(width)} pt ${String(pct)}%`)
          .toBeGreaterThanOrEqual(before - 2);
      }
    } finally {
      await resetTextScale(page);
    }
  });

  test('[APP-1] @layout @slim-only Slot 6: a long toolbar slot button stays on screen at 320 pt', async ({
    page,
  }) => {
    // Opened before the editor, so unregistered tools carry the longer "(unavailable)" label.
    await page.goto('./#/settings/toolbar');
    await waitForAppReady(page);
    const pane = page.getByTestId('settings-pane-toolbar');
    const nav = page.getByTestId('settings-nav-toolbar');
    await expect(nav.or(pane)).toBeVisible();
    if (await nav.isVisible()) await nav.click();
    await expect(pane).toBeVisible();
    await expect(pane.getByRole('button', { name: /unavailable/i }).first()).toBeVisible();
    for (const button of await pane.getByRole('button').all()) {
      const box = await button.boundingBox();
      expect
        .soft((box?.x ?? 0) + (box?.width ?? 0), `${await button.innerText()} right edge`)
        .toBeLessThanOrEqual(320.5);
    }
    const label = await pane.getByText('Slot 6', { exact: true }).boundingBox();
    expect(label?.height ?? 99, 'slot label stays on one line at 320 pt').toBeLessThan(24);
    // Where the long label already fits (375 pt), it stays on one line.
    await page.setViewportSize({ width: 375, height: 800 });
    await settleTransitions(page);
    const slot = await pane
      .getByRole('button', { name: /unavailable/i })
      .last()
      .boundingBox();
    expect(slot?.height ?? 0, 'slot button stays one line at 375 pt').toBeLessThanOrEqual(45);
    // Wide panes at 200 % text: a short radial button keeps its 44 pt height.
    try {
      await setTextScale(page, 200);
      for (const width of [820, 1180]) {
        await page.setViewportSize({ width, height: 800 });
        await settleTransitions(page);
        const reset = await pane
          .getByRole('button', { name: 'Reset to defaults', exact: true })
          .boundingBox();
        expect(
          reset?.height ?? 0,
          `radial button height at ${String(width)} pt`,
        ).toBeLessThanOrEqual(45);
      }
    } finally {
      await resetTextScale(page);
    }
  });
});

/** Opens a Settings section and returns how far its header title runs past its own box. */
async function titleCutOff(page: Page, section: string, scalePct: number): Promise<number> {
  await page.goto(`./#/settings/${section}`);
  await waitForAppReady(page);
  await setTextScale(page, scalePct);
  const pane = page.getByTestId(`settings-pane-${section}`);
  const nav = page.getByTestId(`settings-nav-${section}`);
  await expect(pane.or(nav).first()).toBeVisible();
  if ((await pane.count()) === 0) await nav.click();
  await expect(pane).toBeVisible();
  await settleTransitions(page);
  const title = page.locator('[class*="stackHeader"] h2, [class*="detailHeader"] h2');
  return title.evaluate((el) => {
    const box = el as unknown as { scrollWidth: number; clientWidth: number };
    return box.scrollWidth - box.clientWidth;
  });
}

const LONG_TITLES = ['general', 'toolbar', 'recognition'] as const;

test.describe('Leftovers 15: long Settings titles', () => {
  test('[APP-1] @layout @slim-only titles are shown in full at 200 % text on wider screens', async ({
    page,
  }) => {
    for (const width of [545, 700, 820]) {
      await page.setViewportSize({ width, height: 800 });
      for (const section of LONG_TITLES) {
        expect
          .soft(await titleCutOff(page, section, 200), `${section} at ${String(width)} pt`)
          .toBeLessThanOrEqual(1);
      }
    }
    await resetTextScale(page);
  });
});

test.describe('Leftovers 15: 320 pt at normal text size', () => {
  test('[APP-1] @layout @slim-only long Settings titles are shown in full at 320 pt', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    for (const section of LONG_TITLES) {
      expect.soft(await titleCutOff(page, section, 100), section).toBeLessThanOrEqual(1);
    }
  });

  test('[TOOL-1] @layout @slim-only Pen options do not pan sideways at 320 pt', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await openNotebook(page, 1);
    await openPenOptions(page);
    await settleTransitions(page);
    const dialog = page.getByRole('dialog', { name: /Pen/i });
    const result = await measureSheetBody(page, dialog);
    expect(result).toEqual({ overflow: 0, scrollLeftAfterPan: 0 });
    for (const swatch of await dialog.locator('[class*="swatchGrid"] [role="radio"]').all()) {
      const box = await swatch.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(43.5);
    }
  });
});

async function openPenOptions(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: /Pen/i })).toBeVisible();
}

test.describe('T14j R3: the stacked state never feeds the measurement', () => {
  test('[APP-1][TOOL-1] @layout @slim-only Pen colour tabs end the same way whether widened to a width or opened there', async ({
    page,
  }) => {
    test.slow();
    await openNotebook(page, 1);
    const dialog = page.getByRole('dialog', { name: /Pen/i });
    const tabs = dialog.getByRole('tablist').first();
    const stacked = async (): Promise<boolean> => {
      await settleTransitions(page);
      return (await tabs.getAttribute('data-stacked')) === 'true';
    };
    const close = async (): Promise<void> => {
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    };
    try {
      for (const pct of [115, 130, 150]) {
        await setTextScale(page, pct);
        for (let width = 356; width <= 476; width += 8) {
          await page.setViewportSize({ width, height: 900 });
          await openPenOptions(page);
          const opened = await stacked();
          await close();
          await page.setViewportSize({ width: 320, height: 900 });
          await openPenOptions(page);
          await page.setViewportSize({ width, height: 900 });
          expect
            .soft(await stacked(), `widened to ${String(width)} pt at ${String(pct)}%`)
            .toBe(opened);
          await close();
        }
      }
    } finally {
      await resetTextScale(page);
    }
  });

  test('[APP-1][TOOL-1] @layout @slim-only a rule that only applies while stacked cannot make a control flip', async ({
    page,
  }) => {
    await openNotebook(page, 1);
    // A descendant rule, as a stylesheet would write it, that makes stacked segments much narrower.
    await page.addStyleTag({
      content: '[data-stacked] button { flex-direction: column !important; gap: 4px !important; }',
    });
    await openExportSheet(page);
    for (const [width, pct] of [
      [400, 100],
      [430, 100],
      [480, 125],
      [320, 200],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await setTextScale(page, pct);
      expect.soft(await stackFlips(page), `Export at ${String(width)} pt ${String(pct)}%`).toBe(0);
    }
    await resetTextScale(page);
  });
});

// Resizing is what raised "ResizeObserver loop completed with undelivered notifications". The fixture fails
// a test on any page error, so these need no listener of their own.
const RESIZE_WIDTHS = [320, 420, 480, 540, 700, 820, 700, 540, 480, 320];

test.describe('T14j: resizing at 200 % text raises no ResizeObserver loop error', () => {
  for (const section of ['help', 'about', 'general']) {
    test(`[APP-1] @layout @slim-only the Settings ${section} pane survives resizing`, async ({
      page,
    }) => {
      await page.goto(`./#/settings/${section}`);
      await waitForAppReady(page);
      const nav = page.getByTestId(`settings-nav-${section}`);
      const pane = page.getByTestId(`settings-pane-${section}`);
      // The route opens either the section list or the pane itself.
      await expect(nav.or(pane).first()).toBeVisible();
      if (!(await pane.isVisible())) await nav.click();
      await setTextScale(page, 200);
      for (const width of RESIZE_WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await settleTransitions(page);
        // Narrowing from the two-pane view drops back to the section list.
        if (!(await pane.isVisible())) await nav.click();
        await expect(pane).toBeVisible();
        await settleTransitions(page);
        const title = page.getByTestId('settings-stack').locator('header h2');
        // The header wraps its title below 16em (544 px at 200 %).
        if (width <= 540 && (await title.isVisible())) {
          const cut = await title.evaluate((raw) => {
            const el = raw as unknown as { scrollWidth: number; clientWidth: number };
            return el.scrollWidth - el.clientWidth;
          });
          expect.soft(cut, `title cut off at ${String(width)} pt`).toBeLessThanOrEqual(1);
        }
      }
      await resetTextScale(page);
    });
  }

  test('[APP-1][TOOL-1] @layout @slim-only the Pen options sheet survives resizing', async ({
    page,
  }) => {
    await openNotebook(page, 1);
    await openPenOptions(page);
    await setTextScale(page, 200);
    for (const width of RESIZE_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await settleTransitions(page);
      await expect(page.getByRole('dialog', { name: /Pen/i })).toBeVisible();
    }
    await resetTextScale(page);
  });
});

test.describe('TYPE-SCROLL: large-text layouts', () => {
  test('[APP-1] @layout @slim-only Settings navigation labels do not overlap at 744 to 1024 pt and 200 % text', async ({
    page,
  }) => {
    await page.goto('./#/settings/general');
    await waitForAppReady(page);
    await setTextScale(page, 200);
    for (const width of [744, 820, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await settleTransitions(page);
      // For each item: how far its contents run past its own box, sideways and downwards.
      const spill = await page.locator('[data-testid^="settings-nav-"]').evaluateAll((items) =>
        items.map((raw) => {
          interface Box {
            readonly left: number;
            readonly right: number;
            readonly top: number;
            readonly bottom: number;
          }
          const item = raw as unknown as {
            textContent: string;
            getBoundingClientRect(): Box;
            querySelectorAll(selector: string): Iterable<{ getBoundingClientRect(): Box }>;
          };
          const box = item.getBoundingClientRect();
          const parts = [...item.querySelectorAll('span')].map((el) => el.getBoundingClientRect());
          const past = parts.map((r) =>
            Math.max(
              box.left - r.left,
              r.right - box.right,
              box.top - r.top,
              r.bottom - box.bottom,
            ),
          );
          const wide = item as unknown as { scrollWidth: number; clientWidth: number };
          return {
            label: item.textContent,
            past: Math.max(...past, wide.scrollWidth - wide.clientWidth),
          };
        }),
      );
      expect(spill.length).toBeGreaterThan(5);
      // No word is split over two lines.
      const split = await page.locator('[data-testid^="settings-nav-"]').evaluateAll((items) =>
        items.flatMap((raw) => {
          const item = raw as unknown as {
            ownerDocument: {
              createRange(): {
                setStart(node: unknown, offset: number): void;
                setEnd(node: unknown, offset: number): void;
                getClientRects(): { readonly length: number };
              };
            };
            lastElementChild: { firstChild: { textContent: string } };
          };
          const node = item.lastElementChild.firstChild;
          return [...node.textContent.matchAll(/\S+/g)].flatMap((word) => {
            const range = item.ownerDocument.createRange();
            range.setStart(node, word.index);
            range.setEnd(node, word.index + word[0].length);
            return range.getClientRects().length > 1 ? [word[0]] : [];
          });
        }),
      );
      expect.soft(split, `split words at ${String(width)} pt`).toEqual([]);
      for (const { label, past } of spill)
        expect.soft(past, `${label} at ${String(width)} pt`).toBeLessThanOrEqual(1);
    }
    await resetTextScale(page);
  });

  test('[APP-1] @layout @slim-only the handwriting Download button stays inside its card at 320 pt and 200 % text', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('./#/settings/recognition');
    await waitForAppReady(page);
    await setTextScale(page, 200);
    const button = page.getByRole('button', { name: /^Download \(/ });
    await expect(button).toBeVisible();
    const card = (await page.locator('section[data-state]').boundingBox()) ?? { x: 0, width: 0 };
    const box = (await button.boundingBox()) ?? { x: -1, width: 0 };
    expect(box.x).toBeGreaterThanOrEqual(card.x);
    expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
    // And its label is not cut off inside it.
    const hidden = await button.evaluate((el) => {
      const e = el as unknown as { scrollWidth: number; clientWidth: number };
      return e.scrollWidth - e.clientWidth;
    });
    expect(hidden).toBeLessThanOrEqual(1);
    await resetTextScale(page);
  });
});
