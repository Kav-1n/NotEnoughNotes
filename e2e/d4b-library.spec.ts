import { expectNoAxeViolations } from './support/axe.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { seedLibraryEntries, settleAnimations, trashEntry } from './support/library.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

interface ComputedBoxAndStyle {
  readonly left: number;
  readonly top: number;
  readonly height: number;
  readonly width: number;
  readonly vw: number;
  readonly vh: number;
  readonly borderRadius: string;
  readonly boxShadow: string;
  readonly borderRightWidth: string;
  readonly borderRightStyle: string;
  readonly borderRightColor: string;
  readonly backgroundColor: string;
  readonly backdropFilter: string;
  readonly navPaddingTop: string;
}

interface DomRectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface DomElementLike {
  tagName: string;
  textContent: string | null;
  parentElement: DomElementLike | null;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  getAttribute: (name: string) => string | null;
  getBoundingClientRect: () => DomRectLike;
  closest: (sel: string) => DomElementLike | null;
  contains: (other: unknown) => boolean;
  querySelectorAll: (sel: string) => Iterable<DomElementLike>;
}

interface GlobalDomLike {
  innerWidth: number;
  innerHeight: number;
  scrollTo: (x: number, y: number) => void;
  dispatchEvent: (ev: Event) => boolean;
  document: {
    activeElement: DomElementLike | null;
    documentElement: {
      scrollHeight: number;
      style: { fontSize: string };
      setAttribute: (k: string, v: string) => void;
      removeAttribute: (k: string) => void;
    };
    body: {
      appendChild: (el: unknown) => void;
      removeChild: (el: unknown) => void;
    };
    createElement: (tag: string) => {
      style: {
        color: string;
        fontSize: string;
        fontWeight: string;
        transitionDuration: string;
        borderRight: string;
        boxShadow: string;
      };
    };
    querySelector: (sel: string) => DomElementLike | null;
    querySelectorAll: (sel: string) => Iterable<DomElementLike>;
    elementFromPoint: (x: number, y: number) => DomElementLike | null;
  };
  getComputedStyle: (el: unknown) => {
    borderRadius: string;
    boxShadow: string;
    borderRightWidth: string;
    borderRightStyle: string;
    borderRightColor: string;
    borderTopColor: string;
    backgroundColor: string;
    backdropFilter: string;
    paddingTop: string;
    paddingBottom: string;
    color: string;
    fontSize: string;
    fontWeight: string;
    transitionDuration: string;
    display: string;
    visibility: string;
    opacity: string;
    getPropertyValue: (prop: string) => string;
  };
  __nen?: {
    pwa?: {
      needRefresh: () => void;
      mountCoachMark: () => void;
    };
    status?: {
      getState: () => {
        setSave: (state: 'idle' | 'saving' | 'saved' | 'error') => void;
      };
    };
    services?: {
      services: {
        docStore: { flush: () => Promise<void> };
        library: {
          doc: { transact: (fn: () => void, origin: string) => void };
          accessor: {
            folders: {
              create: (input: { name: string; parentId: string | null }) => { id: string };
              trash: (id: string, now: number, origin: string) => void;
            };
            tags: {
              list: () => readonly { id: string; name: string }[];
              create: (input: { name: string }) => { id: string };
            };
            notebooks: {
              create: (
                input: { title: string; starred?: boolean; folderId?: string | null },
                origin: string,
              ) => { id: string };
              addTag: (nbId: string, tagId: string) => void;
              trash: (id: string, now: number, origin: string) => void;
            };
          };
        };
      };
    };
  };
}

async function resolveCssProp(
  page: Page,
  prop: 'color' | 'fontSize' | 'fontWeight' | 'transitionDuration' | 'borderRight' | 'boxShadow',
  varExpr: string,
): Promise<string> {
  return page.evaluate(
    ({ p, expr }) => {
      const g = globalThis as unknown as GlobalDomLike;
      const probe = g.document.createElement('span');
      probe.style[p] = expr;
      g.document.body.appendChild(probe);
      const st = g.getComputedStyle(probe);
      const value =
        p === 'borderRight'
          ? `${st.borderRightWidth} ${st.borderRightStyle} ${st.borderRightColor}`
          : st[p];
      g.document.body.removeChild(probe);
      return value;
    },
    { p: prop, expr: varExpr },
  );
}

async function inspectPinnedSidebar(page: Page): Promise<ComputedBoxAndStyle | null> {
  return page.evaluate(() => {
    const g = globalThis as unknown as GlobalDomLike;
    const nav = g.document.querySelector('nav[aria-label="Library navigation"]');
    const panel = nav?.parentElement;
    if (!panel) return null;
    const rect = panel.getBoundingClientRect();
    const st = g.getComputedStyle(panel);
    const navSt = g.getComputedStyle(nav);
    return {
      left: rect.left,
      top: rect.top,
      height: rect.height,
      width: rect.width,
      vw: g.innerWidth,
      vh: g.innerHeight,
      borderRadius: st.borderRadius,
      boxShadow: st.boxShadow,
      borderRightWidth: st.borderRightWidth,
      borderRightStyle: st.borderRightStyle,
      borderRightColor: st.borderRightColor,
      backgroundColor: st.backgroundColor,
      backdropFilter: st.backdropFilter,
      navPaddingTop: navSt.paddingTop,
    };
  });
}

async function inspectOpenMenuPanel(
  page: Page,
  menuLabel: string,
): Promise<{
  readonly backgroundColor: string;
  readonly backdropFilter: string;
  readonly borderRadius: string;
} | null> {
  return page.evaluate((label) => {
    const g = globalThis as unknown as GlobalDomLike;
    const menu = g.document.querySelector(`[role="menu"][aria-label="${label}"]`);
    if (!menu) return null;
    const panel = menu.closest('[role="dialog"]') ?? menu;
    const st = g.getComputedStyle(panel);
    return {
      backgroundColor: st.backgroundColor,
      backdropFilter: st.backdropFilter,
      borderRadius: st.borderRadius,
    };
  }, menuLabel);
}

async function checkControlsClearOfStatusHost(
  page: Page,
  containerSelector: string,
): Promise<
  readonly {
    readonly label: string;
    readonly hitSelf: boolean;
    readonly hitStatusHost: boolean;
  }[]
> {
  return page.evaluate((sel) => {
    const g = globalThis as unknown as GlobalDomLike;
    const root = g.document.querySelector(sel);
    if (!root) return [];
    const controls = [...root.querySelectorAll('button, a[href], [role="button"]')];
    const results: {
      readonly label: string;
      readonly hitSelf: boolean;
      readonly hitStatusHost: boolean;
    }[] = [];
    for (const el of controls) {
      const st = g.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.bottom <= 0 || r.top >= g.innerHeight) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const topEl = g.document.elementFromPoint(cx, cy);
      const hitSelf =
        topEl !== null && ((topEl as unknown) === (el as unknown) || el.contains(topEl));
      const hitStatusHost = topEl?.closest('[data-testid="nen-status-host"]') !== null;
      results.push({
        label: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName,
        hitSelf,
        hitStatusHost,
      });
    }
    return results;
  }, containerSelector);
}

async function ensureUpdateBanner(page: Page): Promise<void> {
  await waitForAppReady(page);
  await page.evaluate(() => {
    const g = globalThis as unknown as GlobalDomLike;
    g.__nen?.pwa?.needRefresh();
  });
  await expect(page.getByTestId('nen-status-host').getByText('Update ready')).toBeVisible();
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
}

test.describe('D4b Library shell and flush sidebar', () => {
  test('[LIB-1] pinned sidebar is flush and full height at 1366, 1180 and 1024 pt in light and dark', async ({
    page,
  }) => {
    await page.goto('./#/');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const viewports = [
      { width: 1366, height: 1024 },
      { width: 1180, height: 820 },
      { width: 1024, height: 768 },
    ] as const;

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const scheme of ['light', 'dark'] as const) {
        await setColorScheme(page, scheme);
        await settleTransitions(page);
        await settleAnimations(page);

        const info = await inspectPinnedSidebar(page);
        expect(info).not.toBeNull();
        expect(info?.borderRadius).toBe('0px');
        expect(info?.boxShadow).toBe('none');
        expect(Math.abs(info?.left ?? -1)).toBeLessThanOrEqual(1);
        expect(Math.abs(info?.top ?? -1)).toBeLessThanOrEqual(1);
        expect(Math.abs((info?.height ?? 0) - vp.height)).toBeLessThanOrEqual(1);
        expect(info?.navPaddingTop).toBe('52px');
        expect(info?.borderRightWidth).toBe('1px');
        expect(info?.borderRightStyle).toBe('solid');
        const expectedDivider = await resolveCssProp(page, 'color', 'var(--border-subtle)');
        expect(info?.borderRightColor).toBe(expectedDivider);
        expect(info?.backgroundColor).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
        expect(info?.backdropFilter).toBe('none');

        await expectGeometryPass(page);
      }
    }
  });

  test('[LIB-1] below 1024 pt the sidebar is the unchanged drawer at 820, 507 and 320 pt', async ({
    page,
  }) => {
    await page.goto('./#/');
    await waitForAppReady(page);

    const viewports = [
      { width: 820, height: 1180 },
      { width: 507, height: 1180 },
      { width: 320, height: 800 },
    ] as const;

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await settleAnimations(page);
      await expectGeometryPass(page);

      await page.getByRole('button', { name: 'Open sidebar' }).click();
      const drawer = page.getByRole('dialog', { name: 'Library navigation' });
      await expect(drawer).toBeVisible();

      const drawerStyle = await drawer.evaluate((el) => {
        const g = globalThis as unknown as GlobalDomLike;
        const st = g.getComputedStyle(el);
        return {
          borderRadius: st.borderRadius,
          backgroundColor: st.backgroundColor,
          borderRight: `${st.borderRightWidth} ${st.borderRightStyle} ${st.borderRightColor}`,
          boxShadow: st.boxShadow,
        };
      });
      const expectedBg = await resolveCssProp(page, 'color', 'var(--bg-surface-elevated)');
      const expectedBorder = await resolveCssProp(page, 'borderRight', 'var(--glass-border)');
      const expectedShadow = await resolveCssProp(page, 'boxShadow', 'var(--shadow-lg)');

      expect(drawerStyle.borderRadius).toBe('0px');
      expect(drawerStyle.backgroundColor).toBe(expectedBg);
      expect(drawerStyle.borderRight).toBe(expectedBorder);
      expect(drawerStyle.boxShadow).toBe(expectedShadow);

      await settleAnimations(page);
      await expectGeometryPass(page);
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
    }
  });

  test('[LIB-2] notebook card menu and Library options menu are opaque with no backdrop in light and dark', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto('./#/');
    await waitForAppReady(page);
    await seedLibraryEntries(page, [{ title: 'Calculus Notes' }]);
    await expect(page.getByText('Calculus Notes')).toBeVisible();

    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);
      await settleAnimations(page);

      await page.getByRole('button', { name: 'Library options' }).click();
      await expect(page.getByRole('menu', { name: 'Library options' })).toBeVisible();
      const libMenu = await inspectOpenMenuPanel(page, 'Library options');
      expect(libMenu).not.toBeNull();
      expect(libMenu?.backgroundColor).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
      expect(libMenu?.backdropFilter).toBe('none');
      expect(libMenu?.borderRadius).toBe('10px');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu', { name: 'Library options' })).toHaveCount(0);

      await page.getByRole('button', { name: 'Options for Calculus Notes' }).click();
      await expect(page.getByRole('menu', { name: 'Options for Calculus Notes' })).toBeVisible();
      const cardMenu = await inspectOpenMenuPanel(page, 'Options for Calculus Notes');
      expect(cardMenu).not.toBeNull();
      expect(cardMenu?.backgroundColor).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
      expect(cardMenu?.backdropFilter).toBe('none');
      expect(cardMenu?.borderRadius).toBe('10px');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu', { name: 'Options for Calculus Notes' })).toHaveCount(0);
    }
  });

  test('[LIB-5] smart-view rows, date field and filter pills compute declared tokens', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await setReducedMotion(page, 'no-preference');
    await page.goto('./#/');
    await waitForAppReady(page);

    await page.evaluate(async () => {
      const g = globalThis as unknown as GlobalDomLike;
      const services = g.__nen?.services?.services;
      if (!services) return;
      services.library.doc.transact(() => {
        const tag = services.library.accessor.tags.create({ name: 'calculus' });
        const nb = services.library.accessor.notebooks.create(
          { title: 'Calc Smart', starred: true },
          'local',
        );
        services.library.accessor.notebooks.addTag(nb.id, tag.id);
      }, 'local');
      await services.docStore.flush();
    });

    await page.getByRole('button', { name: 'New smart view' }).click();
    const dialog = page.getByRole('dialog', { name: 'New smart view' });
    await expect(dialog).toBeVisible();

    const expectedBorder = await resolveCssProp(page, 'color', 'var(--border-control)');
    const expectedFootnote = await resolveCssProp(page, 'fontSize', 'var(--text-footnote-size)');
    const expectedSubhead = await resolveCssProp(page, 'fontSize', 'var(--text-subhead-size)');
    const expectedMedium = await resolveCssProp(page, 'fontWeight', 'var(--font-weight-medium)');
    const expectedMicroDur = await resolveCssProp(
      page,
      'transitionDuration',
      'var(--motion-micro-duration)',
    );

    // .hint is visible before any filter predicate is chosen
    const hintEl = dialog.locator('[class*="hint"]').first();
    await expect(hintEl).toBeVisible();
    const hintSize = await hintEl.evaluate((el) => {
      const g = globalThis as unknown as GlobalDomLike;
      return g.getComputedStyle(el).fontSize;
    });
    expect(hintSize).toBe(expectedFootnote);

    await dialog.getByLabel('Name').fill('Recent Calc');
    await dialog.getByRole('button', { name: 'calculus' }).click();
    await dialog.getByRole('radio', { name: 'Last edited' }).click();
    await dialog.getByRole('radio', { name: 'Custom' }).click();

    const dateInput = dialog.locator('input[type="date"]').first();
    await expect(dateInput).toBeVisible();

    const dateBorder = await dateInput.evaluate((el) => {
      const g = globalThis as unknown as GlobalDomLike;
      return g.getComputedStyle(el).borderTopColor;
    });
    expect(dateBorder).toBe(expectedBorder);

    const footerCountSize = await dialog.getByText(/matches/).evaluate((el) => {
      const g = globalThis as unknown as GlobalDomLike;
      return g.getComputedStyle(el).fontSize;
    });
    expect(footerCountSize).toBe(expectedFootnote);

    const groupLabelStyle = await dialog.getByText('Tags', { exact: true }).evaluate((el) => {
      const g = globalThis as unknown as GlobalDomLike;
      const st = g.getComputedStyle(el);
      return { fontSize: st.fontSize, fontWeight: st.fontWeight };
    });
    expect(groupLabelStyle.fontSize).toBe(expectedSubhead);
    expect(groupLabelStyle.fontWeight).toBe(expectedMedium);

    // Reversed custom date range triggers .error
    await dialog.locator('input[type="date"]').nth(0).fill('2026-12-31');
    await dialog.locator('input[type="date"]').nth(1).fill('2026-01-01');
    const errorEl = dialog.locator('[class*="error"]').first();
    await expect(errorEl).toBeVisible();
    const errorSize = await errorEl.evaluate((el) => {
      const g = globalThis as unknown as GlobalDomLike;
      return g.getComputedStyle(el).fontSize;
    });
    expect(errorSize).toBe(expectedFootnote);

    // Valid dates to save and check filter pill + sidebar smart-view row
    await dialog.locator('input[type="date"]').nth(0).fill('2026-01-01');
    await dialog.locator('input[type="date"]').nth(1).fill('2026-12-31');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect(page).toHaveURL(/#\/view\//);
    await expect(page.getByRole('heading', { level: 1, name: 'Recent Calc' })).toBeVisible();

    const filterPillRadius = await page
      .locator('main')
      .getByText('#calculus')
      .evaluate((el) => {
        const g = globalThis as unknown as GlobalDomLike;
        return g.getComputedStyle(el).borderRadius;
      });
    expect(Number.parseFloat(filterPillRadius)).toBeGreaterThanOrEqual(999);

    const rowTransition = await page
      .locator('nav[aria-label="Library navigation"] a[aria-current="page"]')
      .evaluate((el) => {
        const g = globalThis as unknown as GlobalDomLike;
        return g.getComputedStyle(el).transitionDuration;
      });
    expect(rowTransition).toBe(expectedMicroDur);
  });

  test('[SET-1] high contrast and reduced transparency keep the flush divider and opaque menus', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto('./#/');
    await waitForAppReady(page);

    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);

      // High contrast via data-contrast attribute
      await page.evaluate(() => {
        const g = globalThis as unknown as GlobalDomLike;
        g.document.documentElement.setAttribute('data-contrast', 'more');
      });
      const hcSidebar = await inspectPinnedSidebar(page);
      const expectedHcBorder = await resolveCssProp(page, 'color', 'var(--glass-hc-border)');
      expect(hcSidebar?.borderRightWidth).toBe('2px');
      expect(hcSidebar?.borderRightColor).toBe(expectedHcBorder);

      await page.getByRole('button', { name: 'Library options' }).click();
      const hcMenu = await inspectOpenMenuPanel(page, 'Library options');
      expect(hcMenu?.backgroundColor).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
      expect(hcMenu?.backdropFilter).toBe('none');
      await page.keyboard.press('Escape');

      await page.evaluate(() => {
        const g = globalThis as unknown as GlobalDomLike;
        g.document.documentElement.removeAttribute('data-contrast');
      });

      // High contrast via prefers-contrast: more media query (live iPadOS branch)
      await page.emulateMedia({ contrast: 'more' });
      const hcMediaSidebar = await inspectPinnedSidebar(page);
      expect(hcMediaSidebar?.borderRightWidth).toBe('2px');
      expect(hcMediaSidebar?.borderRightColor).toBe(expectedHcBorder);
      await page.emulateMedia({ contrast: 'no-preference' });

      // Reduced transparency
      await page.evaluate(() => {
        const g = globalThis as unknown as GlobalDomLike;
        g.document.documentElement.setAttribute('data-reduce-transparency', 'true');
      });
      const rtSidebar = await inspectPinnedSidebar(page);
      const expectedRtBg = await resolveCssProp(page, 'color', 'var(--glass-rt-bg)');
      expect(rtSidebar?.backgroundColor).toBe(expectedRtBg);
      expect(rtSidebar?.backdropFilter).toBe('none');

      await page.getByRole('button', { name: 'Library options' }).click();
      const rtMenu = await inspectOpenMenuPanel(page, 'Library options');
      expect(rtMenu?.backgroundColor).toBe(expectedRtBg);
      expect(rtMenu?.backdropFilter).toBe('none');
      await page.keyboard.press('Escape');

      await page.evaluate(() => {
        const g = globalThis as unknown as GlobalDomLike;
        g.document.documentElement.removeAttribute('data-reduce-transparency');
      });
    }
  });

  test('[APP-1][SET-2] Library, sheet, menus and sync settings pass axe in light and dark', async ({
    page,
  }) => {
    await page.goto('./#/');
    await waitForAppReady(page);
    await seedLibraryEntries(page, [{ title: 'Axe Notebook' }]);

    const viewports = [
      { width: 1180, height: 820 },
      { width: 820, height: 1180 },
    ] as const;

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const scheme of ['light', 'dark'] as const) {
        await setColorScheme(page, scheme);
        await settleTransitions(page);
        await settleAnimations(page);

        await page.goto('./#/');
        await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
        await expectNoAxeViolations(page);

        await page.getByRole('button', { name: 'Library options' }).click();
        await expect(page.getByRole('menu', { name: 'Library options' })).toBeVisible();
        await expectNoAxeViolations(page);
        await page.keyboard.press('Escape');

        await page.getByRole('button', { name: 'New', exact: true }).click();
        await page.getByRole('menuitem', { name: 'New notebook' }).click();
        await expect(page.getByRole('heading', { name: 'New notebook' })).toBeVisible();
        await expectNoAxeViolations(page);
        await page.getByRole('button', { name: 'Cancel' }).click();

        await page.goto('./#/settings/sync');
        await expect(page.getByTestId('settings-local-storage')).toBeVisible();
        await expectNoAxeViolations(page);
      }
    }
  });

  test('[APP-1] docked banner clears header, pinned sidebar, drawer and sits at bottom offset', async ({
    page,
  }) => {
    await page.goto('./#/');
    await waitForAppReady(page);

    await page.evaluate(() => {
      const g = globalThis as unknown as GlobalDomLike;
      g.__nen?.pwa?.needRefresh();
    });
    const host = page.getByTestId('nen-status-host');
    await expect(host.getByText('Update ready')).toBeVisible();

    for (const vp of [
      { width: 820, height: 1180 },
      { width: 1180, height: 820 },
      { width: 1024, height: 768 },
      { width: 1366, height: 1024 },
    ] as const) {
      await page.setViewportSize(vp);
      await settleAnimations(page);

      const hostBox = await host.boundingBox();
      expect(hostBox).not.toBeNull();
      // Host bottom gap equals --size-bottom-safe-min (24px)
      expect(Math.round(vp.height - ((hostBox?.y ?? 0) + (hostBox?.height ?? 0)))).toBe(24);

      const headerHits = await checkControlsClearOfStatusHost(page, '[data-base-outlet] header');
      expect(headerHits.length).toBeGreaterThan(0);
      for (const h of headerHits) {
        expect(h.hitStatusHost, `header control "${h.label}" covered at ${String(vp.width)}`).toBe(
          false,
        );
        expect(h.hitSelf, `header control "${h.label}" unreachable at ${String(vp.width)}`).toBe(
          true,
        );
      }

      if (vp.width >= 1024) {
        const sidebarRect = await page.evaluate(() => {
          const g = globalThis as unknown as GlobalDomLike;
          const nav = g.document.querySelector('nav[aria-label="Library navigation"]');
          const panel = nav?.parentElement;
          return panel ? panel.getBoundingClientRect().right : 0;
        });
        expect(
          hostBox?.x ?? 0,
          `banner host overlaps pinned sidebar at ${String(vp.width)}`,
        ).toBeGreaterThanOrEqual(sidebarRect);

        // Scroll sidebar nav to bottom so footer ("Turn on sync", "Settings") is checked against banner
        await page.evaluate(() => {
          const g = globalThis as unknown as GlobalDomLike;
          const nav = g.document.querySelector('nav[aria-label="Library navigation"]');
          if (nav) nav.scrollTop = nav.scrollHeight;
        });
        const sidebarHits = await checkControlsClearOfStatusHost(
          page,
          'nav[aria-label="Library navigation"]',
        );
        expect(sidebarHits.length).toBeGreaterThan(0);
        for (const h of sidebarHits) {
          expect(
            h.hitStatusHost,
            `sidebar control "${h.label}" covered at ${String(vp.width)}`,
          ).toBe(false);
        }
      } else {
        // Open drawer at 820 and verify no drawer control has the status host topmost
        await page.getByRole('button', { name: 'Open sidebar' }).click();
        await expect(page.getByRole('dialog', { name: 'Library navigation' })).toBeVisible();
        const drawerHits = await checkControlsClearOfStatusHost(
          page,
          '[role="dialog"][aria-label="Library navigation"]',
        );
        expect(drawerHits.length).toBeGreaterThan(0);
        for (const h of drawerHits) {
          expect(
            h.hitStatusHost,
            `drawer control "${h.label}" covered at ${String(vp.width)}`,
          ).toBe(false);
        }
        await page.keyboard.press('Escape');
      }

      await expectGeometryPass(page);
    }
  });

  test('[APP-1] docked banner reserves band so focus and last row stay clear in grid, Trash and Settings', async ({
    page,
  }) => {
    await page.goto('./#/');
    await waitForAppReady(page);

    // Seed enough notebooks so #/ and #/trash scroll across every width and text size
    const gridSeeds = Array.from({ length: 40 }, (_, i) => ({
      title: `Grid Note ${String(i + 1).padStart(2, '0')}`,
    }));
    await seedLibraryEntries(page, gridSeeds);
    const trashIds = await seedLibraryEntries(
      page,
      Array.from({ length: 12 }, (_, i) => ({
        title: `Trash Note ${String(i + 1).padStart(2, '0')}`,
      })),
    );
    for (const id of trashIds) {
      await trashEntry(page, { kind: 'notebook', id });
    }

    const host = page.getByTestId('nen-status-host');
    const cases = [
      { width: 320, height: 800, pct: 100 },
      { width: 320, height: 800, pct: 125 },
      { width: 320, height: 800, pct: 150 },
      { width: 320, height: 800, pct: 200 },
      { width: 600, height: 900, pct: 150 },
      { width: 600, height: 900, pct: 160 },
      { width: 600, height: 900, pct: 200 },
      { width: 820, height: 1180, pct: 145 },
      { width: 820, height: 1180, pct: 150 },
      { width: 820, height: 1180, pct: 200 },
      { width: 1180, height: 820, pct: 150 },
      { width: 1180, height: 820, pct: 200 },
    ] as const;

    for (const route of ['./#/', './#/trash'] as const) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await ensureCantSaveBanner(page);

      for (const c of cases) {
        const tag = `${route} ${String(c.width)}x${String(c.height)} @ ${String(c.pct)}%`;
        await page.setViewportSize({ width: c.width, height: c.height });
        await setRootTextPercent(page, c.pct);
        await settleAnimations(page);

        const hostBox = await host.boundingBox();
        expect(hostBox, `missing banner host on ${tag}`).not.toBeNull();
        const bannerRect = {
          left: hostBox?.x ?? 0,
          top: hostBox?.y ?? 0,
          right: (hostBox?.x ?? 0) + (hostBox?.width ?? 0),
          bottom: (hostBox?.y ?? 0) + (hostBox?.height ?? 0),
        };

        // Scroll to maximum and check the last list item clears the banner
        await page.evaluate(() => {
          const g = globalThis as unknown as GlobalDomLike;
          g.scrollTo(0, g.document.documentElement.scrollHeight);
        });
        await settleAnimations(page);

        const lastRowCheck = await page.evaluate((bTop) => {
          const g = globalThis as unknown as GlobalDomLike;
          const items = [...g.document.querySelectorAll('#main-content li')];
          const last = items[items.length - 1];
          if (!last) return null;
          const r = last.getBoundingClientRect();
          const btn = last.querySelectorAll('button, a[href]');
          const firstBtn = [...btn][0] ?? last;
          const br = firstBtn.getBoundingClientRect();
          const topEl = g.document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2);
          return {
            bottom: r.bottom,
            bannerTop: bTop,
            hitStatusHost: topEl?.closest('[data-testid="nen-status-host"]') !== null,
          };
        }, bannerRect.top);

        expect(lastRowCheck, `no list items on ${tag}`).not.toBeNull();
        expect(lastRowCheck?.bottom ?? Infinity, `last row covered on ${tag}`).toBeLessThanOrEqual(
          bannerRect.top + 1,
        );
        expect(lastRowCheck?.hitStatusHost, `last row hit status host on ${tag}`).toBe(false);

        // Tab through every control in #main-content until focus leaves #main-content
        await page.evaluate(() => {
          const g = globalThis as unknown as GlobalDomLike;
          g.scrollTo(0, 0);
          const main = g.document.querySelector('#main-content') as
            (DomElementLike & { focus: () => void }) | null;
          main?.focus();
        });

        let steps = 0;
        while (steps < 200) {
          steps++;
          await page.keyboard.press('Tab');
          const snap = await page.evaluate((b) => {
            const g = globalThis as unknown as GlobalDomLike;
            const active = g.document.activeElement;
            if (!active?.closest('#main-content')) return { inMain: false, intersects: false };
            const r = active.getBoundingClientRect();
            const intersects =
              r.bottom > b.top + 1 &&
              r.top < b.bottom - 1 &&
              r.right > b.left + 1 &&
              r.left < b.right - 1;
            return { inMain: true, intersects, bottom: r.bottom, top: r.top };
          }, bannerRect);

          if (!snap.inMain) break;
          if (snap.intersects) {
            // Wait for WebKit's async focus-scroll to settle before failing
            await expect
              .poll(
                async () =>
                  page.evaluate((b) => {
                    const g = globalThis as unknown as GlobalDomLike;
                    const active = g.document.activeElement;
                    if (!active?.closest('#main-content')) return { ok: true };
                    const r = active.getBoundingClientRect();
                    const intersects =
                      r.bottom > b.top + 1 &&
                      r.top < b.bottom - 1 &&
                      r.right > b.left + 1 &&
                      r.left < b.right - 1;
                    return {
                      ok: !intersects,
                      bottom: r.bottom,
                      top: r.top,
                      bannerTop: b.top,
                    };
                  }, bannerRect),
                {
                  timeout: 800,
                  message: `focused control intersects banner on ${tag} (step ${String(steps)})`,
                },
              )
              .toMatchObject({ ok: true });
          }
        }
        expect(steps, `Tab never left #main-content on ${tag}`).toBeLessThan(200);
      }
    }

    // Settings sheet over Library (Issue 8): .detailBody reserves the band at 100% and 150%
    for (const sc of [
      { width: 820, height: 1180, pct: 100 },
      { width: 820, height: 1180, pct: 150 },
      { width: 1180, height: 820, pct: 100 },
    ] as const) {
      await page.setViewportSize({ width: sc.width, height: sc.height });
      await page.goto('./#/settings/sync');
      await expect(page.getByTestId('settings-local-storage')).toBeVisible();
      await ensureCantSaveBanner(page);
      await setRootTextPercent(page, sc.pct);
      await settleAnimations(page);

      const hostBox = await host.boundingBox();
      const bannerTop = hostBox?.y ?? 0;

      const settingsCheck = await page.evaluate((bTop) => {
        const g = globalThis as unknown as GlobalDomLike;
        const body = g.document.querySelector('[class*="detailBody"]');
        if (!body) return null;
        const padBottom = Number.parseFloat(g.getComputedStyle(body).paddingBottom);
        body.scrollTop = body.scrollHeight;
        const targets = ['Check for updates', 'Request protection'];
        const buttons = [...body.querySelectorAll('button')];
        const checked: { label: string; bottom: number; hitStatusHost: boolean }[] = [];
        for (const btn of buttons) {
          const text = btn.textContent?.trim() ?? '';
          if (!targets.some((t) => text.includes(t))) continue;
          const r = btn.getBoundingClientRect();
          const topEl = g.document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          checked.push({
            label: text,
            bottom: r.bottom,
            hitStatusHost: topEl?.closest('[data-testid="nen-status-host"]') !== null,
          });
        }
        return { padBottom, bannerTop: bTop, checked };
      }, bannerTop);

      expect(settingsCheck).not.toBeNull();
      expect(settingsCheck?.padBottom ?? 0).toBeGreaterThan(80);
      expect(settingsCheck?.checked.length ?? 0).toBeGreaterThan(0);
      for (const c of settingsCheck?.checked ?? []) {
        expect(
          c.bottom,
          `Settings "${c.label}" covered at ${String(sc.width)} @ ${String(sc.pct)}%`,
        ).toBeLessThanOrEqual(bannerTop + 1);
        expect(c.hitStatusHost).toBe(false);
      }
    }
    await setRootTextPercent(page, 100);
  });

  test('[APP-1] Trash-restore toast stacks above the docked banner at 320, 820 and 1180 pt', async ({
    page,
  }) => {
    await page.goto('./#/');
    await waitForAppReady(page);
    const host = page.getByTestId('nen-status-host');

    for (const tc of [
      { width: 320, height: 800, pct: 100, cantSave: false },
      { width: 820, height: 1180, pct: 100, cantSave: false },
      { width: 820, height: 1180, pct: 150, cantSave: true },
      { width: 1180, height: 820, pct: 100, cantSave: false },
    ] as const) {
      await page.setViewportSize({ width: tc.width, height: tc.height });
      const label = `Restore Target ${String(tc.width)}-${String(tc.pct)}`;
      await page.evaluate(async (title) => {
        const g = globalThis as unknown as GlobalDomLike;
        const services = g.__nen?.services?.services;
        if (!services) return;
        services.library.doc.transact(() => {
          const f = services.library.accessor.folders.create({
            name: `Deleted ${title}`,
            parentId: null,
          });
          const nb = services.library.accessor.notebooks.create({ title, folderId: f.id }, 'local');
          services.library.accessor.notebooks.trash(nb.id, Date.now(), 'local');
          services.library.accessor.folders.trash(f.id, Date.now(), 'local');
        }, 'local');
        await services.docStore.flush();
      }, label);

      await page.goto('./#/trash');
      await expect(page.getByRole('heading', { level: 1, name: 'Trash' })).toBeVisible();
      await setRootTextPercent(page, tc.pct);
      await page.getByRole('button', { name: `Restore ${label}`, exact: true }).click();
      // Show the banner after Restore so docStore.flush() does not clear save === 'error'.
      if (tc.cantSave) {
        await ensureCantSaveBanner(page);
      } else {
        await ensureUpdateBanner(page);
      }

      const toast = page.getByTestId('nen-toast-pill');
      await expect(toast).toBeVisible();
      const toastBox = await toast.boundingBox();
      const hostBox = await host.boundingBox();
      expect(toastBox).not.toBeNull();
      expect(hostBox).not.toBeNull();
      expect(
        (toastBox?.y ?? 0) + (toastBox?.height ?? 0),
        `toast overlaps banner at ${String(tc.width)} @ ${String(tc.pct)}%`,
      ).toBeLessThanOrEqual((hostBox?.y ?? 0) + 1);
    }
    await setRootTextPercent(page, 100);
  });

  test('[APP-1] install hint shadow uses --shadow-lg and pressed menu shortcut uses --text-secondary', async ({
    page,
    context,
    browserName,
  }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto('./#/');
    await waitForAppReady(page);

    // Pressed menu shortcut contrast check (Chromium CDP forcePseudoState)
    if (browserName === 'chromium') {
      const [nbId] = await seedLibraryEntries(page, [{ title: 'Shortcut Check' }]);
      await page.goto(`./#/n/${nbId ?? ''}`);
      await expect(page.locator('main')).toBeVisible();
      await page.getByRole('button', { name: 'More' }).click();
      const radialItem = page.getByRole('menuitem', { name: /Open radial palette/ });
      await expect(radialItem).toBeVisible();

      const cdp = await context.newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');

      for (const scheme of ['light', 'dark'] as const) {
        await setColorScheme(page, scheme);
        await settleTransitions(page);
        const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
        await radialItem.evaluate((el) => {
          (el as unknown as { setAttribute: (k: string, v: string) => void }).setAttribute(
            'data-d4b-pressed-probe',
            'true',
          );
        });
        const { nodeId } = await cdp.send('DOM.querySelector', {
          nodeId: root.nodeId,
          selector: '[data-d4b-pressed-probe="true"]',
        });
        expect(nodeId).toBeGreaterThan(0);
        await cdp.send('CSS.forcePseudoState', {
          nodeId,
          forcedPseudoClasses: ['active'],
        });

        const expectedColor = await resolveCssProp(page, 'color', 'var(--text-secondary)');
        const actualColor = await radialItem.evaluate((el) => {
          const g = globalThis as unknown as GlobalDomLike;
          const shortcut = (
            el as unknown as { querySelector: (sel: string) => unknown }
          ).querySelector('[class*="menuShortcut"]');
          return shortcut ? g.getComputedStyle(shortcut).color : null;
        });
        expect(actualColor).toBe(expectedColor);

        await cdp.send('CSS.forcePseudoState', {
          nodeId,
          forcedPseudoClasses: [],
        });
      }
      await cdp.detach();
      await page.goto('./#/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }

    // Install hint shadow check (both engines, light and dark)
    await page.evaluate(() => {
      const g = globalThis as unknown as GlobalDomLike;
      g.__nen?.pwa?.mountCoachMark();
    });
    const coach = page.getByTestId('nen-install-coach');
    await expect(coach).toBeVisible();

    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);
      const expectedShadow = await resolveCssProp(page, 'boxShadow', 'var(--shadow-lg)');
      const actualShadow = await coach.evaluate((el) => {
        const g = globalThis as unknown as GlobalDomLike;
        return g.getComputedStyle(el).boxShadow;
      });
      expect(actualShadow).toBe(expectedShadow);
    }
  });
});
