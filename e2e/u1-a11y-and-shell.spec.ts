import { expectNoAxeViolations } from './support/axe.ts';
import { setColorScheme, setReducedMotion } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

async function goHash(page: Page, hash: string): Promise<void> {
  await page.evaluate((nextHash: string) => {
    const g = globalThis as unknown as {
      location: { hash: string };
    };
    g.location.hash = nextHash;
  }, hash);
  await page.waitForTimeout(40);
}

interface AxeFixtureEntry {
  readonly hash: string;
  readonly shotName?: string;
  readonly portraitCore?: boolean;
}

const AXE_GROUPS: readonly (readonly [string, readonly AxeFixtureEntry[]])[] = [
  [
    'core & brand',
    [
      { hash: '#/', shotName: 'library', portraitCore: true },
      { hash: '#/__gallery/primitives', shotName: 'primitives', portraitCore: true },
      { hash: '#/__gallery/paper', shotName: 'paper' },
      { hash: '#/__gallery/wordmark', shotName: 'wordmark' },
      { hash: '#/__gallery/splash?slow=1', shotName: 'splash-slow', portraitCore: true },
    ],
  ],
  [
    'overlays',
    [
      { hash: '#/__gallery/overlays/popover' },
      { hash: '#/__gallery/overlays/sheet', shotName: 'overlays-sheet', portraitCore: true },
      { hash: '#/__gallery/overlays/menu' },
      { hash: '#/__gallery/overlays/dialog', shotName: 'overlays-dialog', portraitCore: true },
      { hash: '#/__gallery/overlays/toast' },
      { hash: '#/__gallery/overlays/empty' },
      { hash: '#/__gallery/overlays/progress' },
    ],
  ],
  [
    'status surfaces',
    [
      { hash: '#/__gallery/status/save' },
      { hash: '#/__gallery/status/cant-save', shotName: 'status-cant-save', portraitCore: true },
      { hash: '#/__gallery/status/storage-almost-full' },
      { hash: '#/__gallery/status/update-ready' },
      { hash: '#/__gallery/status/read-only' },
      { hash: '#/__gallery/status/another-tab' },
      { hash: '#/__gallery/status/notice', portraitCore: true },
      { hash: '#/__gallery/status/storage-full', portraitCore: true },
    ],
  ],
  [
    'sync & toolbar',
    [
      { hash: '#/__gallery/status/reconnect' },
      { hash: '#/__gallery/status/sync', shotName: 'status-sync', portraitCore: true },
      { hash: '#/__gallery/toolbar', portraitCore: true },
      { hash: '#/__gallery/toolbar?focus=1', portraitCore: true },
    ],
  ],
];

for (const theme of ['light', 'dark'] as const) {
  for (const [label, groupFixtures] of AXE_GROUPS) {
    test(`[APP-1] passes WCAG 2.2 AA axe checks on ${label} (${theme})`, async ({
      page,
    }, testInfo) => {
      await setColorScheme(page, theme);
      await page.goto('./#/');
      await waitForAppReady(page);

      const fixtures =
        testInfo.project.name === 'webkit-portrait'
          ? groupFixtures.filter((f) => f.portraitCore === true)
          : groupFixtures;

      for (const fixture of fixtures) {
        await goHash(page, fixture.hash);

        // Exactly one main, one h1, and one app-wide polite live region
        await expect(page.locator('main')).toHaveCount(1, { timeout: 15000 });
        await expect(page.locator('h1')).toHaveCount(1, { timeout: 15000 });
        await expect(page.locator('[data-testid="nen-live-region"]')).toHaveCount(1);

        await expectNoAxeViolations(page);

        if (fixture.hash === '#/__gallery/primitives') {
          const search = page.getByRole('searchbox', { name: 'Search notebooks', exact: true });
          await expect(search).toBeVisible();
          await expect(search).toHaveAttribute('placeholder', 'Notes, ink, PDFs…');
        }

        if (fixture.shotName && testInfo.project.name !== 'chromium-landscape') {
          await shot(page, testInfo, `${fixture.shotName}-${theme}`);
        }
      }
    });
  }
}

test('[SET-1] supports theme modes, reduced transparency, high contrast, and reduced motion', async ({
  page,
}, testInfo) => {
  await setColorScheme(page, 'light');
  await page.goto('./#/__gallery/toolbar?sync=synced');
  await waitForAppReady(page);
  await expect(page.locator('[aria-label="Writing tools"]')).toBeVisible();

  // Explicit dark -> light -> system theme switching updates data-theme & meta[name="theme-color"]
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: {
        theme?: { getState: () => { setTheme: (p: 'system' | 'light' | 'dark') => void } };
      };
    };
    g.__nen?.theme?.getState().setTheme('dark');
  });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute(
    'content',
    '#101011',
  );
  await expect(page.locator('meta[name="theme-color"]').nth(1)).toHaveAttribute(
    'content',
    '#101011',
  );

  await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: {
        theme?: { getState: () => { setTheme: (p: 'system' | 'light' | 'dark') => void } };
      };
    };
    g.__nen?.theme?.getState().setTheme('light');
  });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute(
    'content',
    '#F9FAFB',
  );
  await expect(page.locator('meta[name="theme-color"]').nth(1)).toHaveAttribute(
    'content',
    '#F9FAFB',
  );

  await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: {
        theme?: { getState: () => { setTheme: (p: 'system' | 'light' | 'dark') => void } };
      };
    };
    g.__nen?.theme?.getState().setTheme('system');
  });
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);

  // Reduced transparency via root attribute: toolbar becomes opaque with backdrop-filter: none
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { setAttribute: (k: string, v: string) => void } };
    };
    g.document.documentElement.setAttribute('data-reduce-transparency', 'true');
  });
  const rtStyle = await page.evaluate(() => {
    interface StyleLike {
      backdropFilter: string;
      backgroundColor: string;
    }
    const g = globalThis as unknown as {
      document: { querySelector: (sel: string) => unknown };
      getComputedStyle: (el: unknown) => StyleLike;
    };
    const capsule = g.document.querySelector('[aria-label="Writing tools"]');
    if (!capsule) return null;
    const st = g.getComputedStyle(capsule);
    return { backdropFilter: st.backdropFilter, backgroundColor: st.backgroundColor };
  });
  expect(rtStyle).not.toBeNull();
  expect(rtStyle?.backdropFilter).toBe('none');
  // Opaque rgb(...) without fractional alpha
  expect(rtStyle?.backgroundColor).toMatch(/^rgb\(/);
  await shot(page, testInfo, 'reduced-transparency');

  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { removeAttribute: (k: string) => void } };
    };
    g.document.documentElement.removeAttribute('data-reduce-transparency');
  });

  // High contrast via root attribute: 2px border on capsules
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { setAttribute: (k: string, v: string) => void } };
    };
    g.document.documentElement.setAttribute('data-contrast', 'more');
  });
  const hcBorder = await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { querySelector: (sel: string) => unknown };
      getComputedStyle: (el: unknown) => { borderTopWidth: string };
    };
    const capsule = g.document.querySelector('[aria-label="Writing tools"]');
    return capsule ? g.getComputedStyle(capsule).borderTopWidth : null;
  });
  expect(hcBorder).toBe('2px');
  await shot(page, testInfo, 'high-contrast');

  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { removeAttribute: (k: string) => void } };
    };
    g.document.documentElement.removeAttribute('data-contrast');
  });

  // Reduced motion: zero running transform/opacity animations and computed transitionProperty excludes transform & opacity
  await setReducedMotion(page, 'reduce');
  await page.waitForTimeout(150);
  const motionCheck = await page.evaluate(() => {
    interface KeyframeLike {
      transform?: unknown;
      opacity?: unknown;
    }
    interface EffectLike {
      getKeyframes?: () => KeyframeLike[];
    }
    interface AnimLike {
      playState: string;
      transitionProperty?: string;
      effect?: EffectLike | null;
    }
    const g = globalThis as unknown as {
      document: {
        getAnimations?: () => AnimLike[];
        querySelector: (sel: string) => unknown;
      };
      getComputedStyle: (el: unknown) => { transitionProperty: string; transitionDuration: string };
    };
    const runningTransformOrOpacity = (g.document.getAnimations?.() ?? []).filter((a) => {
      if (a.playState !== 'running') return false;
      if (a.transitionProperty === 'transform' || a.transitionProperty === 'opacity') return true;
      const frames = a.effect?.getKeyframes?.() ?? [];
      return frames.some((kf) => kf.transform !== undefined || kf.opacity !== undefined);
    });
    const btn = g.document.querySelector('button');
    const capsule = g.document.querySelector('[aria-label="Writing tools"]');
    const btnSt = btn ? g.getComputedStyle(btn) : null;
    const capSt = capsule ? g.getComputedStyle(capsule) : null;
    return {
      runningTransformOrOpacityCount: runningTransformOrOpacity.length,
      btnTransitionProperty: btnSt?.transitionProperty ?? '',
      capsuleTransitionProperty: capSt?.transitionProperty ?? '',
    };
  });
  expect(motionCheck.runningTransformOrOpacityCount).toBe(0);
  expect(motionCheck.btnTransitionProperty).not.toMatch(/\b(transform|opacity)\b/);
  expect(motionCheck.capsuleTransitionProperty).not.toMatch(/\b(transform|opacity)\b/);
});

test('[APP-1] Splash shows no indicator fast, shimmer rail when slow, and static label under reduced motion', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await setReducedMotion(page, 'no-preference');
  await page.goto('./#/__gallery/splash');
  await waitForAppReady(page);

  // Wait >= 450 ms: shimmer rail appears
  await expect(page.getByTestId('nen-splash-rail')).toBeVisible({ timeout: 2000 });

  // Slow fixture shows rail immediately
  await goHash(page, '#/__gallery/splash?slow=1');
  await expect(page.getByTestId('nen-splash-rail')).toBeVisible();

  // Reduced motion swaps shimmer rail for static "Opening library…" text
  await setReducedMotion(page, 'reduce');
  await expect(page.getByTestId('nen-splash-rail')).toBeHidden();
  await expect(page.getByTestId('nen-splash-reduced-label')).toBeVisible();
  await expect(page.getByTestId('nen-splash-reduced-label')).toHaveText('Opening library…');
});

test('[APP-1] Router deep links, deterministic Back, unregistered redirects, and __nen.bridge smoke', async ({
  page,
}) => {
  await page.goto('./#/');
  await waitForAppReady(page);

  // Unregistered deep-link routes redirect cleanly to #/ without console errors
  // B9 registers #/trash and B13 #/settings, so only still-unregistered or legacy path shapes redirect.
  for (const deepHash of [
    '#/folder/f-1',
    '#/search?q=calc',
    '#/notebook/nb-1',
    '#/notebook/nb-1/p/3',
    '#/not-a-real-route',
  ]) {
    await goHash(page, deepHash);
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
  }

  // Navigating between registered routes (#/ -> #/__gallery/wordmark -> Back) returns cleanly
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: { router?: { navigate: (r: { kind: 'gallery'; fixture: string }) => void } };
    };
    g.__nen?.router?.navigate({ kind: 'gallery', fixture: 'wordmark' });
  });
  await expect(page.getByRole('heading', { level: 1, name: 'About' })).toBeVisible({
    timeout: 15000,
  });

  await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: { router?: { back: () => void } };
    };
    g.__nen?.router?.back();
  });
  await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();

  // E2E bridge smoke: caps, visibility emitter, and pen-active palm guard
  const bridgeSmoke = await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { getAttribute: (k: string) => string | null } };
      __nen?: {
        bridge?: {
          kind: string;
          caps: { coalescedEvents: boolean };
          onVisibility: (cb: (s: 'visible' | 'hidden') => void) => () => void;
          emitVisibility: (s: 'visible' | 'hidden') => void;
          setPenActive: (active: boolean) => void;
        };
      };
    };
    const b = g.__nen?.bridge;
    if (!b) return null;
    const seen: string[] = [];
    const unsub = b.onVisibility((s) => {
      seen.push(s);
    });
    b.emitVisibility('hidden');
    b.emitVisibility('visible');
    unsub();

    b.setPenActive(true);
    const activeAttr = g.document.documentElement.getAttribute('data-pen-active');
    b.setPenActive(false);
    const inactiveAttr = g.document.documentElement.getAttribute('data-pen-active');

    return {
      kind: b.kind,
      hasBooleanCap: typeof b.caps.coalescedEvents === 'boolean',
      seen,
      activeAttr,
      inactiveAttr,
    };
  });

  expect(bridgeSmoke).toEqual({
    kind: 'web',
    hasBooleanCap: true,
    seen: ['hidden', 'visible'],
    activeAttr: 'true',
    inactiveAttr: null,
  });
});

test('[TOOL-1] F3: single roving tab stop per toolbar across widths & vertical dock (sync slot included)', async ({
  page,
}, testInfo) => {
  await setColorScheme(page, 'light');

  const configs: readonly {
    readonly width: number;
    readonly height: number;
    readonly hash: string;
  }[] =
    testInfo.project.name === 'webkit-portrait'
      ? [
          { width: 600, height: 1024, hash: '#/__gallery/toolbar?sync=synced' },
          { width: 820, height: 1180, hash: '#/__gallery/toolbar?sync=synced' },
        ]
      : [
          { width: 375, height: 812, hash: '#/__gallery/toolbar?sync=synced' },
          { width: 507, height: 1180, hash: '#/__gallery/toolbar?sync=synced' },
          { width: 600, height: 1024, hash: '#/__gallery/toolbar?sync=synced' },
          { width: 743, height: 1024, hash: '#/__gallery/toolbar?sync=synced' },
          { width: 820, height: 1180, hash: '#/__gallery/toolbar?sync=synced' },
          { width: 1024, height: 768, hash: '#/__gallery/toolbar?sync=synced' },
          { width: 1366, height: 1024, hash: '#/__gallery/toolbar?sync=synced' },
          { width: 1024, height: 768, hash: '#/__gallery/toolbar?sync=synced&dock=left' },
        ];

  for (let cfgIdx = 0; cfgIdx < configs.length; cfgIdx++) {
    const cfg = configs[cfgIdx];
    if (!cfg) continue;
    await page.setViewportSize({ width: cfg.width, height: cfg.height });
    // A new document reads the viewport at boot. A hash-only transition can commit before
    // WebKit delivers the resize, changing the toolbar row during keyboard traversal.
    await page.goto(`./?case=${String(cfgIdx)}${cfg.hash}`);
    await waitForAppReady(page);
    await expect(page.locator('[aria-label="Writing tools"]')).toBeVisible({ timeout: 15000 });

    const toolbarCount = await page.locator('[role="toolbar"]').count();
    expect(toolbarCount).toBeGreaterThanOrEqual(1);

    for (let tIdx = 0; tIdx < toolbarCount; tIdx++) {
      const bar = page.locator('[role="toolbar"]').nth(tIdx);
      const orientation = await bar.getAttribute('aria-orientation');
      const nextKey = orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight';

      // Verify exactly one tabindex="0" in each toolbar, placed on its first roving item in DOM order
      const initialState = await bar.evaluate((el: unknown) => {
        interface ElLike {
          tabIndex: number;
          getAttribute: (k: string) => string | null;
          querySelectorAll: (sel: string) => Iterable<ElLike>;
        }
        const root = el as ElLike;
        const roving = [...root.querySelectorAll('[data-roving-item="true"]')];
        const tabStops = [...root.querySelectorAll('button, [tabindex="0"]')].filter(
          (b) => b.tabIndex === 0,
        );
        return {
          rovingCount: roving.length,
          tabStopCount: tabStops.length,
          firstIsStop: roving.length > 0 && tabStops[0] === roving[0],
          rovingLabels: roving.map((r) => r.getAttribute('aria-label') ?? ''),
        };
      });
      expect(initialState.rovingCount).toBeGreaterThanOrEqual(1);
      expect(initialState.tabStopCount).toBe(1);
      expect(initialState.firstIsStop).toBe(true);

      // Focus first roving item and ArrowRight/ArrowDown through EVERY item in DOM order (sync included)
      const rovingItems = bar.locator('[data-roving-item="true"]');
      await rovingItems.first().focus();
      await expect(rovingItems.first()).toBeFocused();

      for (let i = 1; i < initialState.rovingCount; i++) {
        await page.keyboard.press(nextKey);
        await expect(rovingItems.nth(i)).toBeFocused();
      }

      // On Chromium, verify Tab out + Shift+Tab back returns directly to the active roving item
      if (
        testInfo.project.use.browserName === 'chromium' &&
        initialState.rovingCount >= 3 &&
        tIdx === 0
      ) {
        await page.keyboard.press('Home');
        await page.keyboard.press(nextKey);
        const remembered = rovingItems.nth(1);
        await expect(remembered).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(remembered).not.toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(remembered).toBeFocused();
      }
    }
  }
});

test('[APP-1][TOOL-1] F4: More menu and item context menu pass WCAG 2.2 AA axe with zero violations', async ({
  page,
}, testInfo) => {
  const isChromium = testInfo.project.name === 'chromium-landscape';
  const matrix: readonly {
    readonly width: number;
    readonly height: number;
    readonly theme: 'light' | 'dark';
  }[] = isChromium
    ? [
        { width: 375, height: 812, theme: 'light' },
        { width: 375, height: 812, theme: 'dark' },
        { width: 600, height: 1024, theme: 'light' },
        { width: 600, height: 1024, theme: 'dark' },
        { width: 820, height: 1180, theme: 'light' },
        { width: 820, height: 1180, theme: 'dark' },
        { width: 1366, height: 1024, theme: 'light' },
        { width: 1366, height: 1024, theme: 'dark' },
      ]
    : [{ width: 820, height: 1180, theme: 'light' }];

  for (let entryIdx = 0; entryIdx < matrix.length; entryIdx++) {
    const entry = matrix[entryIdx];
    if (!entry) continue;
    await setColorScheme(page, entry.theme);
    await page.setViewportSize({ width: entry.width, height: entry.height });
    await page.goto(`./?case=f4-${String(entryIdx)}#/__gallery/toolbar?sync=synced`);
    await waitForAppReady(page);
    await expect(page.locator('[aria-label="Writing tools"]')).toBeVisible({ timeout: 15000 });
    const moreBtn = page.getByRole('button', { name: 'More options' });
    await expect(moreBtn).toBeVisible({ timeout: 15000 });
    await moreBtn.click();
    const menu = page.getByRole('menu', { name: 'More options' });
    await expect(menu).toBeVisible({ timeout: 15000 });
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  }

  // Amendment 5 item context menu open at 820 pt light -> zero axe violations
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto('./?case=f4-context#/__gallery/toolbar?sync=synced');
  await waitForAppReady(page);
  await expect(page.locator('[aria-label="Writing tools"]')).toBeVisible({ timeout: 15000 });
  const prevBtn = page.locator('[data-item-id="previousTool"]');
  await expect(prevBtn).toBeVisible({ timeout: 15000 });
  await prevBtn.focus();
  await page.keyboard.press('Shift+F10');
  await expect(page.getByTestId('nen-gallery-item-menu')).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
});

test('[APP-1][TOOL-1] @desktop keyboard-only pass: skip link, roving toolbar, overlay focus trap and Escape return', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.goto('./#/__gallery/toolbar?sync=synced');
  await waitForAppReady(page);
  await expect(page.locator('[aria-label="Writing tools"]')).toBeVisible();

  // 1. Skip link focuses on Tab and moves focus to #nen-main on Enter
  await page.keyboard.press('Tab');
  await expect(page.locator('.nen-skip-link')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#nen-main')).toBeFocused();

  // 2. Roving tabindex inside the writing tools toolbar (including Tab out & Shift+Tab return)
  const penBtn = page.locator('[data-item-id="pen"]');
  await penBtn.focus();
  await expect(penBtn).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const hlBtn = page.locator('[data-item-id="highlighter"]');
  await expect(hlBtn).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(hlBtn).not.toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(hlBtn).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(penBtn).toBeFocused();

  // 3. Overlay focus trap + destructive focus on Cancel + Escape closes and returns focus
  await goHash(page, '#/__gallery/overlays/dialog');
  const cancelBtn = page.getByRole('button', { name: 'Cancel' });
  await expect(cancelBtn).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
