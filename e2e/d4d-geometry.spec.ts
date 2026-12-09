import { openEditor, strokeCount } from './support/editor.ts';
import {
  auditPageGeometry,
  expectGeometryPass,
  measureCanvasShare,
  v1MinCanvasPctFor,
} from './support/geometry.ts';
import { seedRealNotebook, settleAnimations } from './support/library.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { waitForAnimations } from './support/settle.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

const SCHEMES = ['light', 'dark'] as const;
const DOCK_EDGES = ['Top', 'Bottom', 'Left', 'Right'] as const;
const PUCK_CORNERS = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const;

interface DomRectLike {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface DomStyleLike {
  readonly borderRadius: string;
  readonly boxShadow: string;
  readonly borderRightWidth: string;
  readonly paddingBottom: string;
  readonly scrollPaddingBottom: string;
  readonly overflowY: string;
}

interface DomElementLike {
  readonly tagName: string;
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly parentElement: DomElementLike | null;
  getBoundingClientRect(): DomRectLike;
  getAttribute(name: string): string | null;
  closest(sel: string): DomElementLike | null;
  querySelector(sel: string): DomElementLike | null;
  querySelectorAll(sel: string): Iterable<DomElementLike>;
  contains(other: unknown): boolean;
  focus(): void;
}

interface GlobalDomLike {
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly document: {
    readonly documentElement: DomElementLike & {
      scrollTop: number;
      readonly style: { fontSize: string; getPropertyValue(name: string): string };
    };
    readonly activeElement: DomElementLike | null;
    querySelector(sel: string): DomElementLike | null;
    querySelectorAll(sel: string): Iterable<DomElementLike>;
    elementFromPoint(x: number, y: number): DomElementLike | null;
  };
  getComputedStyle(el: DomElementLike): DomStyleLike;
  scrollTo(x: number, y: number): void;
  dispatchEvent(ev: Event): boolean;
  requestAnimationFrame(cb: () => void): number;
  readonly __nen?: {
    readonly pwa?: { needRefresh(): void };
    readonly status?: {
      getState(): {
        setSave(state: 'saved' | 'saving' | 'error'): void;
        setUpdateReady(ready: boolean): void;
      };
    };
    readonly services?: {
      readonly services?: {
        readonly actions?: {
          invoke(id: string, ctx: { readonly screen: string }): Promise<boolean> | boolean;
        };
        readonly device?: { set(key: string, value: unknown): Promise<void> };
        readonly docStore?: { flush(): Promise<void> };
        readonly library?: {
          readonly doc: { transact(fn: () => void, origin: string): void };
          readonly accessor: {
            readonly notebooks: {
              create(input: object, origin: string): { readonly id: string };
              trash(id: string, origin: string): unknown;
            };
          };
        };
      };
    };
  };
}

async function invokeAction(page: Page, actionId: string): Promise<boolean> {
  return page.evaluate(async (id) => {
    const g = globalThis as unknown as GlobalDomLike;
    const actions = g.__nen?.services?.services?.actions;
    if (!actions) return false;
    return actions.invoke(id, { screen: 'editor' });
  }, actionId);
}

async function tipsOff(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const g = globalThis as unknown as GlobalDomLike;
    await g.__nen?.services?.services?.device?.set('tips.enabled', false);
  });
}

async function flushFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as GlobalDomLike;
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
}

async function setRootTextPercent(page: Page, pct: number): Promise<void> {
  await page.evaluate((value) => {
    const g = globalThis as unknown as GlobalDomLike;
    g.document.documentElement.style.fontSize = `${String(value)}%`;
    g.dispatchEvent(new Event('resize'));
  }, pct);
  if (pct >= 150) {
    await expect(page.locator('html')).toHaveAttribute('data-large-text', 'true');
  } else {
    await expect(page.locator('html')).not.toHaveAttribute('data-large-text', /.+/);
  }
  await flushFrame(page);
}

async function ensureCantSaveBanner(page: Page): Promise<void> {
  await waitForAppReady(page);
  await page.evaluate(() => {
    const g = globalThis as unknown as GlobalDomLike;
    g.__nen?.status?.getState().setSave('error');
  });
  await expect(
    page.getByTestId('nen-status-host').getByText("Changes aren't saving to this iPad"),
  ).toBeVisible();
  await flushFrame(page);
}

async function ensureUpdateBanner(page: Page): Promise<void> {
  await waitForAppReady(page);
  await page.evaluate(() => {
    const g = globalThis as unknown as GlobalDomLike;
    g.__nen?.status?.getState().setSave('saved');
    g.__nen?.pwa?.needRefresh();
  });
  await expect(page.getByTestId('nen-status-host').getByText('Update ready')).toBeVisible();
  await flushFrame(page);
}

async function dockToolbar(page: Page, edge: (typeof DOCK_EDGES)[number]): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Toolbar dock' }).click();
  const dialog = page.getByRole('dialog', { name: 'Toolbar dock' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: edge, exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await settleTransitions(page);
}

async function inspectPinnedSidebar(page: Page): Promise<{
  readonly left: number;
  readonly top: number;
  readonly height: number;
  readonly vh: number;
  readonly borderRadius: string;
  readonly boxShadow: string;
  readonly borderRightWidth: string;
  readonly markTop: number | null;
} | null> {
  return page.evaluate(() => {
    const g = globalThis as unknown as GlobalDomLike;
    const nav = g.document.querySelector('nav[aria-label="Library navigation"]');
    const panel = nav?.parentElement;
    if (!panel) return null;
    const rect = panel.getBoundingClientRect();
    const cs = g.getComputedStyle(panel);
    const mark = panel.querySelector('[data-wordmark-variant]');
    return {
      left: rect.left,
      top: rect.top,
      height: rect.height,
      vh: g.innerHeight,
      borderRadius: cs.borderRadius,
      boxShadow: cs.boxShadow,
      borderRightWidth: cs.borderRightWidth,
      markTop: mark ? mark.getBoundingClientRect().top : null,
    };
  });
}

async function seedLibraryNotebooks(
  page: Page,
  liveCount: number,
  trashCount: number,
): Promise<void> {
  await page.evaluate(
    async ({ live, trashed }: { live: number; trashed: number }) => {
      const services = (globalThis as unknown as GlobalDomLike).__nen?.services?.services;
      if (!services?.library || !services.docStore) {
        throw new Error('Library services unavailable');
      }
      services.library.doc.transact(() => {
        for (let i = 1; i <= live; i += 1) {
          services.library?.accessor.notebooks.create(
            {
              title: `Band Grid ${String(i).padStart(2, '0')}`,
              folder: null,
              starred: false,
              pageCount: 1,
              tags: [],
              cover: { kind: 'palette', id: 'lavender' },
            },
            'local',
          );
        }
        for (let i = 1; i <= trashed; i += 1) {
          const created = services.library?.accessor.notebooks.create(
            {
              title: `Band Trash ${String(i).padStart(2, '0')}`,
              folder: null,
              starred: false,
              pageCount: 1,
              tags: [],
              cover: { kind: 'palette', id: 'teal' },
            },
            'local',
          );
          if (created) {
            services.library?.accessor.notebooks.trash(created.id, 'local');
          }
        }
      }, 'local');
      await services.docStore.flush();
    },
    { live: liveCount, trashed: trashCount },
  );
}

async function measureBandState(
  page: Page,
  containerSel: string,
): Promise<{
  readonly hostTop: number;
  readonly hostHeight: number;
  readonly expectedBand: number;
  readonly containerPadBottom: number;
  readonly rootScrollPadBottom: number;
  readonly publishedHeightVar: string;
}> {
  return page.evaluate((sel) => {
    const g = globalThis as unknown as GlobalDomLike;
    const host = g.document.querySelector('[data-testid="nen-status-host"]');
    const container = g.document.querySelector(sel);
    if (!host || !container) {
      throw new Error(`Missing host (${String(Boolean(host))}) or container "${sel}"`);
    }
    const hostRect = host.getBoundingClientRect();
    const expectedBand = g.innerHeight - hostRect.top + 16;
    const containerPadBottom = Number.parseFloat(g.getComputedStyle(container).paddingBottom);
    const rootScrollPadBottom = Number.parseFloat(
      g.getComputedStyle(g.document.documentElement).scrollPaddingBottom,
    );
    const publishedHeightVar = g.document.documentElement.style
      .getPropertyValue('--nen-status-height')
      .trim();
    return {
      hostTop: hostRect.top,
      hostHeight: hostRect.height,
      expectedBand,
      containerPadBottom,
      rootScrollPadBottom,
      publishedHeightVar,
    };
  }, containerSel);
}

test('[LIB-1] @layout flush sidebar and drawer pass R10 in light and dark, closed and open', async ({
  page,
}) => {
  const vw = page.viewportSize()?.width ?? 1180;
  await page.goto('./#/');
  await waitForAppReady(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await settleAnimations(page);

    if (vw >= 1024) {
      const info = await inspectPinnedSidebar(page);
      expect(info, `${scheme} pinned sidebar present at ${String(vw)}`).not.toBeNull();
      expect(info?.borderRadius).toBe('0px');
      expect(info?.boxShadow).toBe('none');
      expect(Math.abs(info?.left ?? -1)).toBeLessThanOrEqual(1);
      expect(Math.abs(info?.top ?? -1)).toBeLessThanOrEqual(1);
      expect(Math.abs((info?.height ?? 0) - (info?.vh ?? 0))).toBeLessThanOrEqual(2);
      expect(info?.borderRightWidth).toBe('1px');
      expect(info?.markTop ?? 0).toBeGreaterThanOrEqual(44);
      await expectGeometryPass(page);
    } else {
      const drawer = page.getByRole('dialog', { name: 'Library navigation' });
      await expect(drawer).toHaveCount(0);
      await expectGeometryPass(page);

      await page.getByRole('button', { name: 'Open sidebar' }).click();
      await expect(drawer).toBeVisible();
      await settleTransitions(page);
      await settleAnimations(page);
      await expectGeometryPass(page);

      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
      await settleTransitions(page);
      await expectGeometryPass(page);
    }
  }
});

test('[GEST-1][TOOL-1] @layout capsule at each edge, Focus puck in each corner and radial halo pass R10 and the canvas share floors', async ({
  page,
}) => {
  const vw = page.viewportSize()?.width ?? 1180;
  await setColorScheme(page, 'light');
  await openEditor(page);
  await tipsOff(page);
  await settleTransitions(page);

  const minRest = v1MinCanvasPctFor(vw, 'resting');
  const restLight = await measureCanvasShare(page, 'resting');
  expect(
    restLight.passed,
    `light resting canvas ${restLight.canvasPct.toFixed(2)}% >= ${String(minRest)}%`,
  ).toBe(true);
  expect(restLight.audit.errors, restLight.audit.errors.join('\n')).toEqual([]);

  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  const restDark = await measureCanvasShare(page, 'resting');
  expect(
    restDark.passed,
    `dark resting canvas ${restDark.canvasPct.toFixed(2)}% >= ${String(minRest)}%`,
  ).toBe(true);
  expect(restDark.audit.errors, restDark.audit.errors.join('\n')).toEqual([]);

  // Capsule docked at each edge in light and dark
  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    for (const edge of DOCK_EDGES) {
      await dockToolbar(page, edge);
      await expectGeometryPass(page);
    }
  }
  await dockToolbar(page, 'Top');

  // Focus Mode: puck in each safe corner meets >= 95% canvas share and R10
  await setColorScheme(page, 'light');
  await settleTransitions(page);
  await invokeAction(page, 'view.focusToggle');
  await expect(page.getByRole('button', { name: 'Show toolbar' })).toBeVisible();

  for (const corner of PUCK_CORNERS) {
    await page.evaluate(async (c) => {
      const g = globalThis as unknown as GlobalDomLike;
      await g.__nen?.services?.services?.device?.set('toolbar.puckCorner', c);
    }, corner);
    await settleTransitions(page);
    const focusReport = await measureCanvasShare(page, 'focus');
    expect(
      focusReport.passed,
      `focus (${corner}) canvas ${focusReport.canvasPct.toFixed(2)}% >= 95%`,
    ).toBe(true);
    expect(focusReport.audit.errors, focusReport.audit.errors.join('\n')).toEqual([]);
  }

  await page.getByRole('button', { name: 'Show toolbar' }).click();
  await expect(page.getByRole('toolbar', { name: 'Writing tools' })).toBeVisible();

  // Radial halo passes R10 in light and dark
  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await invokeAction(page, 'palette.radial');
    const radial = page.getByRole('menu', { name: /Radial/i });
    await expect(radial).toBeVisible();
    await waitForAnimations(page);
    await expectGeometryPass(page);
    await page.keyboard.press('Escape');
    await expect(radial).toHaveCount(0);
  }
});

test('[LIB-1] pinned sidebar at 1024, 1112 and 1180 pt and drawer open/close transition pass R10', async ({
  page,
}) => {
  await setReducedMotion(page, 'no-preference');
  await page.goto('./#/');
  await waitForAppReady(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  const pinnedViewports = [
    { width: 1024, height: 768 },
    { width: 1112, height: 834 },
    { width: 1180, height: 820 },
  ] as const;

  for (const vp of pinnedViewports) {
    await page.setViewportSize(vp);
    for (const scheme of SCHEMES) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);
      const info = await inspectPinnedSidebar(page);
      expect(info, `pinned at ${String(vp.width)} (${scheme})`).not.toBeNull();
      expect(Math.abs(info?.left ?? -1)).toBeLessThanOrEqual(1);
      expect(Math.abs(info?.top ?? -1)).toBeLessThanOrEqual(1);
      expect(info?.markTop ?? 0).toBeGreaterThanOrEqual(44);
      await expectGeometryPass(page);
    }
  }

  // Drawer open/close transition at 820x1180: sample while moving as well as at rest
  await page.setViewportSize({ width: 820, height: 1180 });
  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await expectGeometryPass(page);

    const openBtn = page.getByRole('button', { name: 'Open sidebar' });
    await openBtn.click();

    // Sample while opening (immediately + 60 ms)
    const openMid1 = await auditPageGeometry(page);
    expect(openMid1.overflow, `${scheme} drawer open-mid1 overflow`).toBe(0);
    await page.waitForTimeout(60);
    const openMid2 = await auditPageGeometry(page);
    expect(openMid2.overflow, `${scheme} drawer open-mid2 overflow`).toBe(0);

    // Rest (open)
    const drawer = page.getByRole('dialog', { name: 'Library navigation' });
    await expect(drawer).toBeVisible();
    await settleTransitions(page);
    await settleAnimations(page);
    await expectGeometryPass(page);

    // Sample while closing (immediately + 60 ms)
    await page.keyboard.press('Escape');
    const closeMid1 = await auditPageGeometry(page);
    expect(closeMid1.overflow, `${scheme} drawer close-mid1 overflow`).toBe(0);
    await page.waitForTimeout(60);
    const closeMid2 = await auditPageGeometry(page);
    expect(closeMid2.overflow, `${scheme} drawer close-mid2 overflow`).toBe(0);

    // Rest (closed)
    await expect(drawer).toHaveCount(0);
    await settleTransitions(page);
    await expectGeometryPass(page);
  }
});

test('[LIB-1][TOOL-1] 200% text keeps the sidebar, drawer and islands free of overflow', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.goto('./#/');
  await waitForAppReady(page);
  const nbId = await seedRealNotebook(page, 'Large Text Check');
  await setRootTextPercent(page, 200);

  const viewports = [
    { width: 744, height: 1133 },
    { width: 1024, height: 768 },
    { width: 1180, height: 820 },
  ] as const;

  for (const vp of viewports) {
    await page.setViewportSize(vp);
    await page.goto('./#/');
    await waitForAppReady(page);
    await setRootTextPercent(page, 200);
    await expectGeometryPass(page);

    const openSidebarBtn = page.getByRole('button', { name: 'Open sidebar' });
    if ((await openSidebarBtn.count()) > 0 && (await openSidebarBtn.isVisible())) {
      await openSidebarBtn.click();
      const drawer = page.getByRole('dialog', { name: 'Library navigation' });
      await expect(drawer).toBeVisible();
      await expectGeometryPass(page);
      const drawerOverflow = await drawer.evaluate((el) => {
        const node = el as unknown as DomElementLike;
        return { scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
      });
      expect(drawerOverflow.scrollWidth).toBeLessThanOrEqual(drawerOverflow.clientWidth + 1);
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
    } else {
      const sidebarOverflow = await page.evaluate(() => {
        const g = globalThis as unknown as GlobalDomLike;
        const nav = g.document.querySelector('nav[aria-label="Library navigation"]');
        const sb = nav?.parentElement;
        if (!sb) return null;
        return { scrollWidth: sb.scrollWidth, clientWidth: sb.clientWidth };
      });
      expect(sidebarOverflow).not.toBeNull();
      expect(sidebarOverflow?.scrollWidth ?? 999).toBeLessThanOrEqual(
        (sidebarOverflow?.clientWidth ?? 0) + 1,
      );
    }

    // Editor islands at 200% text
    await page.goto(`./#/n/${encodeURIComponent(nbId)}`);
    await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
    await setRootTextPercent(page, 200);
    await expectGeometryPass(page);

    const islandOverflows = await page.evaluate(() => {
      const g = globalThis as unknown as GlobalDomLike;
      const results: {
        label: string;
        scrollWidth: number;
        clientWidth: number;
        right: number;
        vw: number;
      }[] = [];
      for (const el of g.document.querySelectorAll('[role="toolbar"]')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        results.push({
          label: el.getAttribute('aria-label') ?? 'toolbar',
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          right: r.right,
          vw: g.innerWidth,
        });
      }
      return results;
    });
    expect(islandOverflows.length).toBeGreaterThan(0);
    for (const isl of islandOverflows) {
      expect(isl.scrollWidth, `${isl.label} @ ${String(vp.width)}`).toBeLessThanOrEqual(
        isl.clientWidth + 1,
      );
      expect(isl.right, `${isl.label} right @ ${String(vp.width)}`).toBeLessThanOrEqual(isl.vw + 1);
    }
  }
});

test('[APP-1] the docked banner band follows the measured banner height at 100, 150 and 200% text', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.goto('./#/');
  await waitForAppReady(page);
  await tipsOff(page);
  await seedLibraryNotebooks(page, 24, 12);

  // 1. Dynamic tracking across text-size changes and banner-kind changes while shown
  const matrix = [
    { width: 320, height: 800, pcts: [100, 150, 200] },
    { width: 600, height: 900, pcts: [147.5] },
    { width: 820, height: 1180, pcts: [100, 150, 200] },
    { width: 1180, height: 820, pcts: [100, 150, 200] },
  ] as const;

  for (const route of ['./#/', './#/trash'] as const) {
    await page.goto(route);
    await ensureCantSaveBanner(page);

    for (const row of matrix) {
      await page.setViewportSize({ width: row.width, height: row.height });
      for (const pct of row.pcts) {
        await setRootTextPercent(page, pct);
        await expect
          .poll(async () => {
            const m = await measureBandState(page, '#main-content');
            return Math.abs(m.containerPadBottom - m.expectedBand);
          })
          .toBeLessThanOrEqual(1);

        const state = await measureBandState(page, '#main-content');
        expect(
          state.publishedHeightVar,
          `--nen-status-height set on ${route} ${String(row.width)} @ ${String(pct)}%`,
        ).toMatch(/^\d+px$/);
        expect(
          Math.abs(state.containerPadBottom - state.expectedBand),
          `#main-content padding matches measured band on ${route} ${String(row.width)} @ ${String(pct)}%`,
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(state.rootScrollPadBottom - state.containerPadBottom),
          `root scroll-padding matches band on ${route} ${String(row.width)} @ ${String(pct)}%`,
        ).toBeLessThanOrEqual(1);

        // Last row at maximum scroll sits clear above the banner
        const lastClear = await page.evaluate(() => {
          const g = globalThis as unknown as GlobalDomLike;
          g.scrollTo(0, g.document.documentElement.scrollHeight);
          const host = g.document.querySelector('[data-testid="nen-status-host"]');
          const items = [...g.document.querySelectorAll('#main-content li')];
          const last = items[items.length - 1];
          if (!host || !last) return null;
          return {
            lastBottom: last.getBoundingClientRect().bottom,
            hostTop: host.getBoundingClientRect().top,
          };
        });
        expect(lastClear).not.toBeNull();
        expect(
          lastClear?.lastBottom ?? 9999,
          `last row clear on ${route} ${String(row.width)} @ ${String(pct)}%`,
        ).toBeLessThanOrEqual((lastClear?.hostTop ?? 0) + 1);

        // Tab walk keeps focused controls clear of the banner
        await page.evaluate(() => {
          const g = globalThis as unknown as GlobalDomLike;
          g.scrollTo(0, 0);
          const first = g.document.querySelector('#main-content a, #main-content button');
          first?.focus();
        });
        let steps = 0;
        while (steps < 120) {
          const check = await page.evaluate(() => {
            const g = globalThis as unknown as GlobalDomLike;
            const active = g.document.activeElement;
            const main = g.document.querySelector('#main-content');
            const host = g.document.querySelector('[data-testid="nen-status-host"]');
            if (!active || !main || !main.contains(active) || !host) {
              return { inMain: false, overlaps: false, label: '' };
            }
            const r = active.getBoundingClientRect();
            const h = host.getBoundingClientRect();
            const overlaps =
              r.width > 0 &&
              r.height > 0 &&
              r.bottom > h.top + 1 &&
              r.top < h.bottom - 1 &&
              r.right > h.left + 1 &&
              r.left < h.right - 1;
            return {
              inMain: true,
              overlaps,
              label: active.getAttribute('aria-label') ?? active.tagName,
            };
          });
          if (!check.inMain) break;
          expect(
            check.overlaps,
            `focused "${check.label}" clear of banner on ${route} ${String(row.width)} @ ${String(pct)}% (step ${String(steps)})`,
          ).toBe(false);
          await page.keyboard.press('Tab');
          steps += 1;
        }
        expect(steps).toBeGreaterThan(0);
      }
    }

    // Banner-kind switch while shown updates the band dynamically at 320x800 @ 100%
    await page.setViewportSize({ width: 320, height: 800 });
    await setRootTextPercent(page, 100);
    await ensureCantSaveBanner(page);
    const cantSaveState = await measureBandState(page, '#main-content');
    await ensureUpdateBanner(page);
    await expect
      .poll(async () => {
        const m = await measureBandState(page, '#main-content');
        return Math.abs(m.containerPadBottom - m.expectedBand);
      })
      .toBeLessThanOrEqual(1);
    const updateState = await measureBandState(page, '#main-content');
    expect(updateState.hostHeight).toBeLessThan(cantSaveState.hostHeight);
    expect(updateState.containerPadBottom).toBeLessThan(cantSaveState.containerPadBottom);
    expect(Math.abs(updateState.containerPadBottom - updateState.expectedBand)).toBeLessThanOrEqual(
      1,
    );
  }

  // 2. Settings sheet (.detailBody) follows the measured band (+ 20px --space-5 base padding) at 820x1180 and 1180x820
  await page.setViewportSize({ width: 1180, height: 820 });
  await setRootTextPercent(page, 100);
  await page.goto('./#/settings/sync');
  await expect(page.getByTestId('settings-local-storage')).toBeVisible();
  await ensureCantSaveBanner(page);

  for (const vp of [
    { width: 820, height: 1180 },
    { width: 1180, height: 820 },
  ] as const) {
    await page.setViewportSize(vp);
    for (const pct of [100, 150] as const) {
      await setRootTextPercent(page, pct);
      await expect
        .poll(async () => {
          const m = await measureBandState(page, '[class*="detailBody"]');
          return Math.abs(m.containerPadBottom - (m.expectedBand + 20));
        })
        .toBeLessThanOrEqual(1);
    }
  }
});

test('[INK-10] 320 pt Elements rename field keeps 3 px focus-ring clearance inside the Sheet scroller', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await openEditor(page);
  await tipsOff(page);

  const canvas = page.locator('.viewport canvas.tile.ink').first();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await drawPenStroke(page, canvas, [
    { x: box.width * 0.25, y: box.height * 0.25 },
    { x: box.width * 0.4, y: box.height * 0.35 },
  ]);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await invokeAction(page, 'edit.selectAll');
  await invokeAction(page, 'selection.saveAsElement');
  await invokeAction(page, 'selection.saveAsElement');
  await invokeAction(page, 'selection.saveAsElement');

  await page.setViewportSize({ width: 320, height: 800 });
  await invokeAction(page, 'elements.open');
  const dialog = page.getByRole('dialog', { name: 'Elements' });
  await expect(dialog).toBeVisible();

  for (const cardName of ['Element 1', 'Element 3'] as const) {
    await dialog.getByRole('button', { name: `Options for ${cardName}`, exact: true }).click();
    const menu = page.getByRole('menu', { name: `Options for ${cardName}`, exact: true });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Rename' }).click();
    const input = dialog.getByRole('textbox', { name: /Rename/i });
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();

    await expect
      .poll(async () =>
        input.evaluate((el) => {
          const g = globalThis as unknown as GlobalDomLike;
          const node = el as unknown as DomElementLike;
          const r = node.getBoundingClientRect();
          let sc: DomElementLike | null = node.parentElement;
          while (sc && !/(auto|scroll)/.test(g.getComputedStyle(sc).overflowY)) {
            sc = sc.parentElement;
          }
          if (!sc) return { ok: false, topMargin: -999, bottomMargin: -999 };
          const s = sc.getBoundingClientRect();
          const topMargin = r.top - 3 - s.top;
          const bottomMargin = s.bottom - (r.bottom + 3);
          return {
            ok: topMargin >= -0.5 && bottomMargin >= -0.5,
            topMargin,
            bottomMargin,
          };
        }),
      )
      .toMatchObject({ ok: true });

    await page.keyboard.press('Escape');
    await expect(input).toHaveCount(0);
  }
});
