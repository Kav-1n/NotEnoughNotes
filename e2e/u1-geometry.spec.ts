import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

const ALL_15_VIEWPORTS: readonly (readonly [number, number])[] = [
  [320, 800],
  [375, 812],
  [414, 896],
  [506, 900],
  [507, 1180],
  [590, 1024],
  [744, 1133],
  [820, 1180],
  [834, 1194],
  [911, 1024],
  [912, 1024],
  [1024, 768],
  [1112, 834],
  [1180, 820],
  [1366, 1024],
];

async function goHash(page: Page, hash: string): Promise<void> {
  await page.evaluate((nextHash: string) => {
    const g = globalThis as unknown as {
      location: { hash: string };
    };
    g.location.hash = nextHash;
  }, hash);
  await page.waitForTimeout(40);
}

async function setViewportAndFlush(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as {
          requestAnimationFrame: (cb: () => void) => number;
        };
        g.requestAnimationFrame(() => {
          resolve();
        });
      }),
  );
}

test('[GEST-1][TOOL-1][TOOL-2] @layout passes R10 geometry, canvas share, sync presentation, skip-link no-overlap, and zero jitter', async ({
  page,
}, testInfo) => {
  await setColorScheme(page, 'light');
  await page.goto('./#/__gallery/toolbar?sync=synced');
  await waitForAppReady(page);
  await expect(page.locator('[aria-label="Writing tools"]')).toBeVisible({ timeout: 15000 });

  const vw = page.viewportSize()?.width ?? 1180;
  const minRestCanvas = vw >= 744 ? 90 : 85;

  // Resting light + dark geometry & honest canvas share
  await expectGeometryPass(page, { minCanvasPct: minRestCanvas });
  await shot(page, testInfo, 'toolbar-light');

  // Verify sync-slot presentation matches width class rule (Coordinator Amendment 4)
  if (vw >= 1366) {
    await expect(page.locator('[data-sync-presentation="chipFull"]').first()).toBeVisible();
  } else if (vw >= 912) {
    await expect(page.locator('[data-sync-presentation="chipShort"]').first()).toBeVisible();
  } else if (vw >= 507) {
    await expect(page.locator('[data-sync-presentation="icon"]').first()).toBeVisible();
  } else {
    // Compact: no top sync button; sync lives inside More sheet + badge on reconnect/error
    await expect(page.locator('[data-sync-state]')).toHaveCount(0);
  }

  // Focused skip link covers zero interactive controls (D3 re-check n1)
  await page.locator('.nen-skip-link').focus();
  await expectGeometryPass(page, { checkFocusedSkipLinkNoOverlap: true });
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { activeElement?: { blur?: () => void } | null };
    };
    g.document.activeElement?.blur?.();
  });

  // Zero horizontal jitter of center/right islands across sync states and 43-char title
  const readAnchorLefts = async (): Promise<{
    readonly center: number | null;
    readonly right: number | null;
  }> =>
    page.evaluate(() => {
      interface RectLike {
        left: number;
      }
      interface ElLike {
        getBoundingClientRect: () => RectLike;
      }
      const g = globalThis as unknown as {
        document: { querySelector: (sel: string) => ElLike | null };
      };
      const centerEl = g.document.querySelector('[aria-label="Writing tools"]');
      const rightEl = g.document.querySelector('[aria-label="Document actions"]');
      return {
        center: centerEl ? centerEl.getBoundingClientRect().left : null,
        right: rightEl ? rightEl.getBoundingClientRect().left : null,
      };
    });

  const baseline = await readAnchorLefts();
  for (const query of ['sync=reconnect', 'sync=error', 'title=long&sync=synced']) {
    await goHash(page, `#/__gallery/toolbar?${query}`);
    await expectGeometryPass(page, { minCanvasPct: minRestCanvas });
    const current = await readAnchorLefts();
    if (baseline.center !== null && current.center !== null) {
      expect(Math.abs(current.center - baseline.center)).toBeLessThanOrEqual(1);
    }
    if (baseline.right !== null && current.right !== null) {
      expect(Math.abs(current.right - baseline.right)).toBeLessThanOrEqual(1);
    }
  }

  // Compact More badge appears for reconnect/error and More sheet renders statusRow first
  if (vw < 507) {
    await goHash(page, '#/__gallery/toolbar?sync=reconnect');
    const moreBtn = page.getByRole('button', { name: /More options, Reconnect Google Drive/ });
    await expect(moreBtn).toBeVisible();
    await moreBtn.click();
    await expect(page.locator('[data-sync-presentation="moreRow"]')).toBeVisible();
    await page.keyboard.press('Escape');
  }

  // Amendment 7: Drag-to-dock Dragging state check (@layout) — drag tools capsule top padding > 24 pt
  await goHash(page, '#/__gallery/toolbar?sync=synced');
  const capsuleBox = await page.locator('[aria-label="Writing tools"]').boundingBox();
  if (capsuleBox) {
    // Grab top 1px padding strip of the pill (blank capsule background, never on a button)
    const startX = capsuleBox.x + capsuleBox.width / 2;
    const startY = capsuleBox.y + 1;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX, startY + 40, { steps: 4 });
    await expect(page.locator('[aria-label="Writing tools"]')).toHaveAttribute(
      'data-dock-dragging',
      'true',
    );
    await expect(page.locator('[data-dock-dropzone]')).toHaveCount(4);
    await page.mouse.up();
    await expect(page.locator('[aria-label="Writing tools"]')).not.toHaveAttribute(
      'data-dock-dragging',
      'true',
    );
  }

  // Dark theme resting geometry
  await setColorScheme(page, 'dark');
  await goHash(page, '#/__gallery/toolbar?sync=reconnect');
  await expectGeometryPass(page, { minCanvasPct: minRestCanvas });
  await shot(page, testInfo, 'toolbar-dark');

  // Focus Mode >= 95% canvas share (PRD TOOL-2)
  await setColorScheme(page, 'light');
  await goHash(page, '#/__gallery/toolbar?focus=1');
  await expectGeometryPass(page, { minCanvasPct: 95 });
  await shot(page, testInfo, 'focus-light');

  await setColorScheme(page, 'dark');
  await expectGeometryPass(page, { minCanvasPct: 95 });
  await shot(page, testInfo, 'focus-dark');
});

test('[GEST-1][TOOL-1] passes R10 geometry gate at all 15 widths in light and dark on toolbar and 375 pt library', async ({
  page,
}, testInfo) => {
  await setColorScheme(page, 'light');
  await page.goto('./#/__gallery/toolbar?sync=synced');
  await waitForAppReady(page);
  await expect(page.locator('[aria-label="Writing tools"]')).toBeVisible({ timeout: 15000 });

  // 1. Toolbar across all 15 widths in both light and dark (portrait project verifies portrait widths)
  const viewports =
    testInfo.project.name === 'webkit-portrait'
      ? ([
          [375, 812],
          [744, 1133],
          [820, 1180],
        ] as const)
      : ALL_15_VIEWPORTS;

  for (const theme of ['light', 'dark'] as const) {
    await setColorScheme(page, theme);
    for (const [w, h] of viewports) {
      await setViewportAndFlush(page, w, h);
      const minCanvas = w >= 744 ? 90 : 85;
      await expectGeometryPass(page, { minCanvasPct: minCanvas });
    }
  }

  // 2. D3 re-check m6: Library root at 375 pt displays "All notebooks" in full without clipping
  await setColorScheme(page, 'light');
  await setViewportAndFlush(page, 375, 812);
  await goHash(page, '#/');
  await expectGeometryPass(page);
  const headingFit = await page.evaluate(() => {
    interface HeadingLike {
      textContent: string | null;
      scrollWidth: number;
      clientWidth: number;
    }
    const g = globalThis as unknown as {
      document: { querySelector: (sel: string) => HeadingLike | null };
    };
    const h1 = g.document.querySelector('h1');
    if (!h1) return null;
    return {
      text: (h1.textContent ?? '').trim(),
      scrollWidth: h1.scrollWidth,
      clientWidth: h1.clientWidth,
    };
  });
  expect(headingFit).not.toBeNull();
  expect(headingFit?.text).toBe('All notebooks');
  expect(headingFit ? headingFit.scrollWidth <= headingFit.clientWidth + 1 : false).toBe(true);
  await shot(page, testInfo, 'library-375-light');

  await setColorScheme(page, 'dark');
  await expectGeometryPass(page);
  await shot(page, testInfo, 'library-375-dark');
});

const MATRIX_WIDTHS: readonly (readonly [number, number])[] = [
  [320, 800],
  [506, 900],
  [507, 1180],
  [744, 1133],
  [1024, 768],
  [1366, 1024],
];

for (const [groupName, fixtures] of [
  [
    'overlays',
    [
      'overlays/popover',
      'overlays/sheet',
      'overlays/menu',
      'overlays/dialog',
      'overlays/toast',
      'overlays/empty',
      'overlays/progress',
    ],
  ],
  [
    'status',
    [
      'status/save',
      'status/cant-save',
      'status/storage-almost-full',
      'status/update-ready',
      'status/read-only',
      'status/another-tab',
      'status/notice',
      'status/storage-full',
      'status/reconnect',
      'status/sync',
    ],
  ],
] as const) {
  test(`[GEST-1][TOOL-1] passes R10 geometry gate across width classes in light and dark on ${groupName}`, async ({
    page,
  }, testInfo) => {
    await setColorScheme(page, 'light');
    await page.goto(`./#/__gallery/${fixtures[0]}`);
    await waitForAppReady(page);
    await expect(page.locator('main')).toBeVisible({ timeout: 15000 });

    const widths =
      testInfo.project.name === 'webkit-portrait'
        ? ([
            [375, 812],
            [820, 1180],
          ] as const)
        : MATRIX_WIDTHS;

    for (const fixture of fixtures) {
      await goHash(page, `#/__gallery/${fixture}`);
      for (const theme of ['light', 'dark'] as const) {
        await setColorScheme(page, theme);
        for (const [w, h] of widths) {
          await setViewportAndFlush(page, w, h);
          await expectGeometryPass(page);
          if (fixture === 'status/notice' && w === 320) {
            const resumeBanner = page.locator('[data-notice-id="b8.resume"]');
            await expect(resumeBanner).toBeVisible();
            const metrics = await resumeBanner.evaluate((el: unknown) => {
              interface Box {
                left: number;
                right: number;
                width: number;
                height: number;
              }
              interface ElLike {
                scrollWidth: number;
                clientWidth: number;
                getBoundingClientRect: () => Box;
                querySelectorAll: (sel: string) => Iterable<ElLike>;
              }
              const root = el as ElLike;
              const box = root.getBoundingClientRect();
              const buttons = [...root.querySelectorAll('button')].map((b) => {
                const r = b.getBoundingClientRect();
                return { width: r.width, height: r.height, left: r.left, right: r.right };
              });
              return {
                scrollWidth: root.scrollWidth,
                clientWidth: root.clientWidth,
                left: box.left,
                right: box.right,
                buttons,
              };
            });
            expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
            expect(metrics.left).toBeGreaterThanOrEqual(0);
            expect(metrics.right).toBeLessThanOrEqual(320 + 1);
            expect(metrics.buttons).toHaveLength(2);
            for (const btn of metrics.buttons) {
              expect(btn.width).toBeGreaterThanOrEqual(44);
              expect(btn.height).toBeGreaterThanOrEqual(44);
              expect(btn.left).toBeGreaterThanOrEqual(0);
              expect(btn.right).toBeLessThanOrEqual(320 + 1);
            }
          }
        }
      }
    }
  });
}

test('[GEST-1] handles 200% root font size at 744x1133, 1024x768, and 1180x820 without clipping', async ({
  page,
}, testInfo) => {
  await setColorScheme(page, 'light');
  await page.goto('./#/');
  await waitForAppReady(page);

  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { style: { fontSize: string } } };
    };
    g.document.documentElement.style.fontSize = '200%';
  });

  const LARGE_TEXT_VIEWPORTS: readonly (readonly [number, number])[] = [
    [744, 1133],
    [1024, 768],
    [1180, 820],
  ];

  for (const [w, h] of LARGE_TEXT_VIEWPORTS) {
    await setViewportAndFlush(page, w, h);

    // Library root: data-large-text set, zero overflow, R10 geometry clean
    await goHash(page, '#/');
    await expect(page.locator('html')).toHaveAttribute('data-large-text', 'true');
    await expectGeometryPass(page);
    if (w === 744) {
      await shot(page, testInfo, 'large-text-library-744');
    }

    // Toolbar: forces icon-only sync (no text chip) even at 1024 & 1180
    await goHash(page, '#/__gallery/toolbar?sync=reconnect');
    await expect(page.locator('[data-sync-presentation="chipShort"]')).toHaveCount(0);
    await expect(page.locator('[data-sync-presentation="chipFull"]')).toHaveCount(0);
    await expectGeometryPass(page);
    if (w === 1024) {
      await shot(page, testInfo, 'large-text-toolbar-1024');
    }
  }
});
