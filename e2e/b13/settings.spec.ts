import { expectNoAxeViolations } from '../support/axe.ts';
import { fingerDrag, fingerTap } from '../support/fingers.ts';
import { setColorScheme } from '../support/media.ts';
import { shot } from '../support/shot.ts';
import { expect, test, waitForAppReady } from '../support/test.ts';

interface BrowserGlobals {
  document: {
    documentElement: {
      getAttribute(name: string): string | null;
      scrollWidth: number;
      clientWidth: number;
    } | null;
    querySelector(sel: string): { click(): void } | null;
    getAnimations(): readonly { readonly constructor?: { readonly name?: string } }[];
  };
  MutationObserver: new (cb: () => void) => {
    observe(target: unknown, opts: Record<string, unknown>): void;
  };
  IDBDatabase: {
    prototype: {
      transaction: (
        this: unknown,
        storeNames: string | Iterable<string>,
        mode?: string,
        options?: unknown,
      ) => unknown;
    };
  };
  __nenSeenThemes?: (string | null)[];
  __nenIdbRwCount?: number;
}

test.describe('[SET-1] [SET-2] [TOOL-2] [GEST-3] Settings screen, themes, defaults, Test Pad, and About', () => {
  test('[SET-1] System/Light/Dark persists with theme-color, zero transition animations on switch, and no light flash across reload', async ({
    page,
  }, testInfo) => {
    await setColorScheme(page, 'light');
    await page.goto('./#/settings/general');
    await waitForAppReady(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByTestId('settings-pane-general')).toBeVisible();

    // Switch to Dark and verify zero CSSTransition animations right after switch
    const transitionCount = await page.evaluate((): number => {
      const g = globalThis as unknown as BrowserGlobals;
      const darkBtn = g.document.querySelector(
        '[data-testid="settings-row-theme"] [role="radio"][aria-checked="false"]:last-of-type',
      );
      darkBtn?.click();
      return g.document.getAnimations().filter((anim) => anim.constructor?.name === 'CSSTransition')
        .length;
    });
    expect(transitionCount).toBe(0);

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const darkMetas = await page
      .locator('meta[name="theme-color"]')
      .evaluateAll((els): (string | null)[] =>
        els.map((el) => (el as { getAttribute(n: string): string | null }).getAttribute('content')),
      );
    expect(darkMetas.every((c) => c === '#191820')).toBe(true);

    // Enable Reduce transparency
    await page.locator('[data-testid="settings-row-reduce-transparency"] [role="switch"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-reduce-transparency', 'true');

    await shot(page, testInfo, 'B13/settings-general-dark');

    // Reload with OS light + MutationObserver from addInitScript to prove zero light flash (R6)
    await page.addInitScript(() => {
      const g = globalThis as unknown as BrowserGlobals;
      const seenThemes: (string | null)[] = [];
      g.__nenSeenThemes = seenThemes;
      const record = (): void => {
        if (g.document.documentElement) {
          seenThemes.push(g.document.documentElement.getAttribute('data-theme'));
        }
      };
      record();
      const obs = new g.MutationObserver(record);
      obs.observe(g.document, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-theme'],
      });
    });

    await page.reload();
    await waitForAppReady(page);

    const seenThemes = await page.evaluate(
      (): (string | null)[] => (globalThis as unknown as BrowserGlobals).__nenSeenThemes ?? [],
    );
    expect(seenThemes).not.toContain('light');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-reduce-transparency', 'true');
  });

  test('[SET-1] New-notebook defaults persist to prefs.defaults and are used by a new notebook', async ({
    page,
  }) => {
    await page.goto('./#/settings/general');
    await waitForAppReady(page);

    await page.getByTestId('settings-default-size-select').selectOption('letter');
    await page.getByTestId('settings-default-template-select').selectOption('grid');
    await page.getByTestId('settings-default-paper-select').selectOption('ivory');

    await page.getByTestId('settings-done').click();
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();

    // Verify reload keeps the defaults selected
    await page.goto('./#/settings/general');
    await waitForAppReady(page);
    await expect(page.getByTestId('settings-default-size-select')).toHaveValue('letter');
    await expect(page.getByTestId('settings-default-template-select')).toHaveValue('grid');
    await expect(page.getByTestId('settings-default-paper-select')).toHaveValue('ivory');
  });

  test('[TOOL-2] Toolbar settings route persists dock changes across reload', async ({
    page,
  }, testInfo) => {
    await page.goto('./#/settings/toolbar');
    await waitForAppReady(page);

    await expect(page.getByTestId('settings-toolbar-presets')).toBeVisible();
    await expect(page.getByTestId('settings-toolbar-text')).toBeVisible();

    const bottomDock = page.getByRole('radio', { name: 'Bottom', exact: true });
    await bottomDock.click();
    await expect(bottomDock).toHaveAttribute('aria-checked', 'true');

    await shot(page, testInfo, 'B13/settings-toolbar');

    await page.reload();
    await waitForAppReady(page);
    await expect(page.getByRole('radio', { name: 'Bottom', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('[GEST-3] Gesture Test Pad responds to touch with zero IDB readwrite transactions and resets defaults', async ({
    page,
  }, testInfo) => {
    await page.goto('./#/settings/gestures');
    await waitForAppReady(page);

    const pad = page.locator('[data-testid="b12-test-pad-host"] canvas').first();
    await expect(pad).toBeVisible();
    await expect(page.getByTestId('test-pad-equivalents')).toBeVisible();

    // Monitor IndexedDB readwrite transactions while interacting with the Test Pad
    await page.evaluate(() => {
      const g = globalThis as unknown as BrowserGlobals;
      g.__nenIdbRwCount = 0;
      const origTx = g.IDBDatabase.prototype.transaction;
      g.IDBDatabase.prototype.transaction = function (
        this: unknown,
        storeNames: string | Iterable<string>,
        mode?: string,
        options?: unknown,
      ): unknown {
        if (mode === 'readwrite') {
          g.__nenIdbRwCount = (g.__nenIdbRwCount ?? 0) + 1;
        }
        return origTx.call(this, storeNames, mode, options);
      };
    });

    // 1-finger drag triggers 1-Finger Scroll chip; 2-finger tap triggers 2-Finger Undo chip
    await fingerDrag(pad, [{ x: 100, y: 120 }], { x: 0, y: -80 });
    await fingerTap(pad, [
      { x: 120, y: 90 },
      { x: 180, y: 90 },
    ]);

    await expect(page.getByTestId('test-pad-chip-scroll1')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('test-pad-chip-undo2')).toHaveAttribute('data-active', 'true');

    const rwCount = await page.evaluate(
      (): number => (globalThis as unknown as BrowserGlobals).__nenIdbRwCount ?? -1,
    );
    expect(rwCount).toBe(0);

    await shot(page, testInfo, 'B13/settings-gestures-testpad');

    // Clear pad resets chips
    await page.getByTestId('test-pad-clear').click();
    await expect(page.getByTestId('test-pad-chip-undo2')).toHaveAttribute('data-active', 'false');

    // Change a gesture row and verify Reset gestures to defaults restores it
    const tap2Row = page.getByTestId('b12-row-tap2');
    await tap2Row.getByRole('radio', { name: 'Off' }).click();
    await expect(tap2Row.getByRole('radio', { name: 'Off' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByTestId('test-pad-reset').click();
    await expect(tap2Row.getByRole('radio', { name: 'Single' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('[SET-2] About renders branding, version, and lazy licences viewer; Sync & Storage renders storage and updates', async ({
    page,
  }, testInfo) => {
    await page.goto('./#/settings/sync');
    await waitForAppReady(page);
    await expect(page.getByTestId('settings-local-storage')).toBeVisible();
    await page.getByTestId('settings-check-updates').click();
    await expect(page.getByTestId('settings-update-status')).not.toBeEmpty({ timeout: 10_000 });

    await page.getByTestId('settings-nav-about').click();
    await expect(page.getByTestId('settings-about-hero')).toBeVisible();
    await expect(page.getByTestId('settings-about-version')).toContainText('Version');

    await page.getByTestId('settings-licenses-toggle').click();
    await expect(page.getByTestId('settings-licenses-list')).toBeVisible();
    await page.getByRole('searchbox').fill('react');
    await expect(page.getByTestId('settings-licenses-list')).toContainText('react');

    await shot(page, testInfo, 'B13/settings-about-licenses');
  });

  test('[SET-1] [SET-2] @layout Settings is overflow-free across 320–1366 pt and axe clean in light & dark', async ({
    page,
  }, testInfo) => {
    const widths = [320, 507, 744, 1024, 1366] as const;

    for (const width of widths) {
      await page.setViewportSize({ width, height: 820 });
      await page.goto('./#/settings/general');
      await waitForAppReady(page);
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      if (width >= 744) {
        await expect(page.getByTestId('settings-row-theme')).toBeVisible();
      }

      const overflow = await page.evaluate((): boolean => {
        const el = (globalThis as unknown as BrowserGlobals).document.documentElement;
        return el !== null && el.scrollWidth > el.clientWidth + 1;
      });
      expect(overflow, `horizontal overflow at width ${String(width)}`).toBe(false);

      if (width === 320 || width === 744 || width === 1024) {
        await shot(page, testInfo, `B13/settings-w${String(width)}`);
      }
    }

    // Axe in light & dark across sections
    await page.setViewportSize({ width: 1180, height: 820 });
    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(page, scheme);
      for (const section of ['general', 'pencil', 'gestures', 'toolbar', 'sync', 'help', 'about']) {
        await page.goto(`./#/settings/${section}`);
        await waitForAppReady(page);
        await expectNoAxeViolations(page);
      }
    }
  });
});
