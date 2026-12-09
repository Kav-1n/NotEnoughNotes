import { expectNoAxeViolations } from './support/axe.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { seedLibraryEntries, settleAnimations } from './support/library.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

interface ComputedBoxAndStyle {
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
}

interface GlobalDomLike {
  innerWidth: number;
  innerHeight: number;
  document: {
    documentElement: {
      setAttribute: (k: string, v: string) => void;
      removeAttribute: (k: string) => void;
    };
    body: {
      appendChild: (el: unknown) => void;
      removeChild: (el: unknown) => void;
    };
    createElement: (tag: string) => {
      style: { color: string; fontSize: string; borderRadius: string };
    };
    querySelector: (sel: string) => {
      parentElement: unknown;
      closest: (s: string) => unknown;
      getBoundingClientRect: () => { top: number; height: number; width: number };
    } | null;
    querySelectorAll: (sel: string) => Iterable<{
      tagName: string;
      textContent: string | null;
      getAttribute: (name: string) => string | null;
      getBoundingClientRect: () => {
        left: number;
        top: number;
        right: number;
        bottom: number;
        width: number;
        height: number;
      };
      contains: (other: unknown) => boolean;
    }>;
    elementFromPoint: (
      x: number,
      y: number,
    ) => {
      tagName: string;
      getAttribute: (name: string) => string | null;
      closest: (sel: string) => unknown;
    } | null;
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
    pwa?: { needRefresh: () => void };
    services?: {
      services: {
        docStore: { flush: () => Promise<void> };
        library: {
          doc: { transact: (fn: () => void, origin: string) => void };
          accessor: {
            tags: {
              list: () => readonly { id: string; name: string }[];
              create: (input: { name: string }) => { id: string };
            };
            notebooks: {
              create: (
                input: { title: string; starred: boolean },
                origin: string,
              ) => { id: string };
              addTag: (nbId: string, tagId: string) => void;
            };
          };
        };
      };
    };
  };
}

async function resolveCssColor(page: Page, varExpr: string): Promise<string> {
  return page.evaluate((expr) => {
    const g = globalThis as unknown as GlobalDomLike;
    const probe = g.document.createElement('span');
    probe.style.color = expr;
    g.document.body.appendChild(probe);
    const value = g.getComputedStyle(probe).color;
    g.document.body.removeChild(probe);
    return value;
  }, varExpr);
}

async function resolveCssFontSize(page: Page, varExpr: string): Promise<string> {
  return page.evaluate((expr) => {
    const g = globalThis as unknown as GlobalDomLike;
    const probe = g.document.createElement('span');
    probe.style.fontSize = expr;
    g.document.body.appendChild(probe);
    const value = g.getComputedStyle(probe).fontSize;
    g.document.body.removeChild(probe);
    return value;
  }, varExpr);
}

async function inspectPinnedSidebar(page: Page): Promise<ComputedBoxAndStyle | null> {
  return page.evaluate(() => {
    const g = globalThis as unknown as GlobalDomLike;
    const nav = g.document.querySelector('nav[aria-label="Library navigation"]');
    const panel = nav?.parentElement;
    if (!panel) return null;
    const rect = (
      panel as { getBoundingClientRect: () => { top: number; height: number; width: number } }
    ).getBoundingClientRect();
    const st = g.getComputedStyle(panel);
    return {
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
        expect(Math.abs(info?.top ?? -1)).toBeLessThanOrEqual(1);
        expect(Math.abs((info?.height ?? 0) - vp.height)).toBeLessThanOrEqual(1);
        expect(info?.borderRightWidth).toBe('1px');
        expect(info?.borderRightStyle).toBe('solid');
        const expectedDivider = await resolveCssColor(page, 'var(--border-subtle)');
        expect(info?.borderRightColor).toBe(expectedDivider);
        // Opaque rgb(...) without alpha channel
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

      const radius = await drawer.evaluate((el) => {
        const g = globalThis as unknown as GlobalDomLike;
        return g.getComputedStyle(el).borderRadius;
      });
      expect(radius).toBe('0px');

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

      // Library options menu
      await page.getByRole('button', { name: 'Library options' }).click();
      await expect(page.getByRole('menu', { name: 'Library options' })).toBeVisible();
      const libMenu = await inspectOpenMenuPanel(page, 'Library options');
      expect(libMenu).not.toBeNull();
      expect(libMenu?.backgroundColor).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
      expect(libMenu?.backdropFilter).toBe('none');
      expect(libMenu?.borderRadius).toBe('10px');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu', { name: 'Library options' })).toHaveCount(0);

      // Notebook card options menu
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
    await dialog.getByLabel('Name').fill('Recent Calc');
    await dialog.getByRole('button', { name: 'calculus' }).click();
    await dialog.getByRole('radio', { name: 'Last edited' }).click();
    await dialog.getByRole('radio', { name: 'Custom' }).click();

    const dateInput = dialog.locator('input[type="date"]').first();
    await expect(dateInput).toBeVisible();

    const expectedBorder = await resolveCssColor(page, 'var(--border-control)');
    const expectedFootnote = await resolveCssFontSize(page, 'var(--text-footnote-size)');
    const expectedSubhead = await resolveCssFontSize(page, 'var(--text-subhead-size)');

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
    expect(groupLabelStyle.fontWeight).toBe('500');

    // Fill dates and save so we can verify the filter pill and sidebar smart-view row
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
    expect(rowTransition).toBe('0.175s');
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

      // High contrast
      await page.evaluate(() => {
        const g = globalThis as unknown as GlobalDomLike;
        g.document.documentElement.setAttribute('data-contrast', 'more');
      });
      const hcSidebar = await inspectPinnedSidebar(page);
      const expectedHcBorder = await resolveCssColor(page, 'var(--glass-hc-border)');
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

      // Reduced transparency
      await page.evaluate(() => {
        const g = globalThis as unknown as GlobalDomLike;
        g.document.documentElement.setAttribute('data-reduce-transparency', 'true');
      });
      const rtSidebar = await inspectPinnedSidebar(page);
      const expectedRtBg = await resolveCssColor(page, 'var(--glass-rt-bg)');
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

  test('[APP-1][SET-2] Library, sheet, menus and sync settings pass axe WCAG 2.2 AA in light and dark at 1180×820 and 820×1180', async ({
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

        // 1. Library main view
        await page.goto('./#/');
        await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
        await expectNoAxeViolations(page);

        // 2. Library options menu
        await page.getByRole('button', { name: 'Library options' }).click();
        await expect(page.getByRole('menu', { name: 'Library options' })).toBeVisible();
        await expectNoAxeViolations(page);
        await page.keyboard.press('Escape');

        // 3. New notebook sheet
        await page.getByRole('button', { name: 'New', exact: true }).click();
        await page.getByRole('menuitem', { name: 'New notebook' }).click();
        await expect(page.getByRole('heading', { name: 'New notebook' })).toBeVisible();
        await expectNoAxeViolations(page);
        await page.getByRole('button', { name: 'Cancel' }).click();

        // 4. Sync settings
        await page.goto('./#/settings/sync');
        await expect(page.getByTestId('settings-local-storage')).toBeVisible();
        await expectNoAxeViolations(page);
      }
    }
  });

  test('[APP-1] safety banner in status host never covers Library header controls at 820x1180 and 1180x820', async ({
    page,
  }) => {
    await page.goto('./#/');
    await waitForAppReady(page);

    await page.evaluate(() => {
      const g = globalThis as unknown as GlobalDomLike;
      g.__nen?.pwa?.needRefresh();
    });
    await expect(page.getByTestId('nen-status-host').getByText('Update ready')).toBeVisible();

    for (const vp of [
      { width: 820, height: 1180 },
      { width: 1180, height: 820 },
    ] as const) {
      await page.setViewportSize(vp);
      await settleAnimations(page);

      const hits = await page.evaluate(() => {
        const g = globalThis as unknown as GlobalDomLike;
        const header = g.document.querySelector('[data-base-outlet] header');
        if (!header) return null;
        const controls = [
          ...(
            header as unknown as {
              querySelectorAll: GlobalDomLike['document']['querySelectorAll'];
            }
          ).querySelectorAll('button, a[href], [role="button"]'),
        ];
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
      });

      expect(hits).not.toBeNull();
      expect(hits?.length ?? 0).toBeGreaterThan(0);
      for (const h of hits ?? []) {
        expect(h.hitStatusHost, `header control "${h.label}" covered by status host`).toBe(false);
        expect(h.hitSelf, `header control "${h.label}" not reachable at center`).toBe(true);
      }

      await expectGeometryPass(page);
    }
  });
});
