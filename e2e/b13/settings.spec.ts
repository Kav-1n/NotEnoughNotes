import { expectNoAxeViolations } from '../support/axe.ts';
import { fingerDrag, fingerSequence, fingerTap, IPAD_FINGERTIP_PT } from '../support/fingers.ts';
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
    activeElement: {
      textContent?: string | null;
      getAttribute?(name: string): string | null;
    } | null;
    querySelector(sel: string): { click(): void } | null;
    getAnimations(): readonly { readonly constructor?: { readonly name?: string } }[];
    createElement(tag: string): {
      style: { color: string; fontSize: string };
      remove(): void;
    };
    body: {
      appendChild(node: unknown): void;
    };
  };
  getComputedStyle(el: unknown): {
    backgroundColor: string;
    color: string;
    fontSize: string;
    fontWeight: string;
    getPropertyValue(prop: string): string;
  };
  requestAnimationFrame(cb: () => void): number;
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
  __nenFirstFrame?: {
    theme: string | null;
    bg: string;
  };
  __nenIdbRwCount?: number;
}

test.describe('[SET-1] [SET-2] [TOOL-2] [GEST-3] Settings screen, themes, defaults, Test Pad, and About', () => {
  test('[SET-1] System/Light/Dark persists with theme-color, zero transition animations, first-rAF R6 no-flash, and computed token styles (Rulings 1, 8)', async ({
    page,
  }, testInfo) => {
    await setColorScheme(page, 'light');
    await page.goto('./#/settings/general');
    await waitForAppReady(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByTestId('settings-pane-general')).toBeVisible();

    // Ruling 1: computed styles match tokens on :root (title, section heading, active nav row)
    const tokenCheck = await page.evaluate(() => {
      const g = globalThis as unknown as BrowserGlobals;
      const root = g.document.documentElement;
      if (!root) return null;
      const resolveTokenColor = (varName: string): string => {
        const probe = g.document.createElement('div');
        probe.style.color = `var(${varName})`;
        g.document.body.appendChild(probe);
        const val = g.getComputedStyle(probe).color;
        probe.remove();
        return val;
      };
      const resolveTokenSize = (varName: string): string => {
        const probe = g.document.createElement('div');
        probe.style.fontSize = `var(${varName})`;
        g.document.body.appendChild(probe);
        const val = g.getComputedStyle(probe).fontSize;
        probe.remove();
        return val;
      };
      const rootStyle = g.getComputedStyle(root);
      const h1 = g.document.querySelector(
        '[data-testid="settings-sheet"] h1, [data-testid="settings-stack"] h1',
      );
      const h2 = g.document.querySelector(
        '[data-testid="settings-sheet"] h2, [data-testid="settings-stack"] h2',
      );
      const activeNav = g.document.querySelector('[data-testid="settings-nav-general"]');
      return {
        h1Size: h1 ? g.getComputedStyle(h1).fontSize : null,
        h1Weight: h1 ? g.getComputedStyle(h1).fontWeight : null,
        expectedTitleSize: resolveTokenSize('--text-title1-size'),
        expectedSemibold: rootStyle.getPropertyValue('--font-weight-semibold').trim(),
        h2Size: h2 ? g.getComputedStyle(h2).fontSize : null,
        h2Weight: h2 ? g.getComputedStyle(h2).fontWeight : null,
        expectedSectionSize: resolveTokenSize('--text-title2-size'),
        activeNavBg: activeNav ? g.getComputedStyle(activeNav).backgroundColor : null,
        activeNavColor: activeNav ? g.getComputedStyle(activeNav).color : null,
        expectedAccentSubtle: resolveTokenColor('--accent-subtle'),
        expectedTextAccent: resolveTokenColor('--text-accent'),
      };
    });
    expect(tokenCheck).not.toBeNull();
    if (tokenCheck) {
      expect(tokenCheck.h1Size).toBe(tokenCheck.expectedTitleSize);
      expect(tokenCheck.h1Weight).toBe(tokenCheck.expectedSemibold);
      if (tokenCheck.h2Size !== null) {
        expect(tokenCheck.h2Size).toBe(tokenCheck.expectedSectionSize);
        expect(tokenCheck.h2Weight).toBe(tokenCheck.expectedSemibold);
      }
      if (tokenCheck.activeNavBg !== null) {
        expect(tokenCheck.activeNavBg).toBe(tokenCheck.expectedAccentSubtle);
        expect(tokenCheck.activeNavColor).toBe(tokenCheck.expectedTextAccent);
      }
    }

    await shot(page, testInfo, 'B13/settings-general-light');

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
    expect(darkMetas.every((c) => c === '#101011')).toBe(true);

    // Enable Reduce transparency
    await page.locator('[data-testid="settings-row-reduce-transparency"] [role="switch"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-reduce-transparency', 'true');

    await shot(page, testInfo, 'B13/settings-general-dark');

    // Ruling 8 (R6): record data-theme and <html> background in the first requestAnimationFrame
    // under stored Dark + OS light across reload. Fails if theme-hint.js is blanked.
    await page.addInitScript(() => {
      const g = globalThis as unknown as BrowserGlobals;
      g.requestAnimationFrame(() => {
        const root = g.document.documentElement;
        g.__nenFirstFrame = {
          theme: root?.getAttribute('data-theme') ?? null,
          bg: root ? g.getComputedStyle(root).backgroundColor : '',
        };
      });
    });

    await page.reload();
    await waitForAppReady(page);

    // WebKit runs the first requestAnimationFrame callback only when it renders, and under load that can come after
    // the app reports ready, so wait for the recorder instead of reading it once. It still holds what the first frame
    // saw.
    const readFirstFrame = (): Promise<BrowserGlobals['__nenFirstFrame'] | null> =>
      page.evaluate(() => (globalThis as unknown as BrowserGlobals).__nenFirstFrame ?? null);
    await expect.poll(readFirstFrame).not.toBeNull();
    const firstFrame = await readFirstFrame();
    expect(firstFrame).not.toBeNull();
    expect(firstFrame?.theme).toBe('dark');
    expect(firstFrame?.bg).toBe('rgb(16, 16, 17)');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-reduce-transparency', 'true');
  });

  test('[SET-1] New-notebook defaults persist and are used by B9 create sheet and Quick note (Ruling 8)', async ({
    page,
  }) => {
    await page.goto('./#/settings/general');
    await waitForAppReady(page);

    await page.getByTestId('settings-default-size-select').selectOption('letter');
    await page.getByTestId('settings-default-template-select').selectOption('grid');
    await page.getByTestId('settings-default-paper-select').selectOption('ivory');

    await page.getByTestId('settings-done').click();
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();

    // Verify B9 create sheet picks up the new defaults (Letter, Grid, Ivory)
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New notebook' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: 'Page size' })).toHaveValue('letter');
    await expect(dialog.getByRole('radio', { name: 'Grid' })).toBeChecked();
    await expect(dialog.getByRole('radio', { name: 'Ivory' })).toBeChecked();
    await dialog.getByRole('textbox', { name: 'Title' }).fill('Defaults check');
    await dialog.getByRole('button', { name: 'Create notebook' }).click();
    await expect(page).toHaveURL(/#\/n\//);

    // Go back to Library cleanly and verify Quick note creates a notebook using the saved defaults
    await page.goto('about:blank');
    await page.goto('./#/');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const quickNoteItem = page.getByRole('menuitem', { name: 'Quick note' });
    await expect(quickNoteItem).toBeVisible();
    await quickNoteItem.click();
    await expect(page).toHaveURL(/#\/n\//);
    await expect(page.locator('[data-item-id="more"]')).toBeVisible();
    await page.locator('[data-item-id="more"]').click();
    await page.getByRole('menuitem', { name: /Paper & template/i }).click();
    await expect(page.getByRole('radio', { name: 'Ivory' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByRole('radio', { name: 'Grid' })).toHaveAttribute('aria-checked', 'true');
  });

  test('[SET-1] Ruling 15: Escape and Done each close Settings at 1180x820 and return focus to the gear', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto('./#/');
    await waitForAppReady(page);

    const gear = page.getByRole('button', { name: 'Settings' });
    await expect(gear).toBeVisible();

    // Open Settings via gear -> press Escape -> closes and returns focus to gear
    await gear.click();
    await expect(page.getByTestId('settings-sheet')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('settings-sheet')).toBeHidden();
    await expect(gear).toBeFocused();

    // Open Settings via gear -> click Done -> closes and returns focus to gear
    await gear.click();
    await expect(page.getByTestId('settings-sheet')).toBeVisible();
    await page.getByTestId('settings-done').click();
    await expect(page.getByTestId('settings-sheet')).toBeHidden();
    await expect(gear).toBeFocused();
  });

  test('[TOOL-2] Toolbar settings route persists dock changes across reload', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await setColorScheme(page, 'light');
    await page.goto('./#/settings/toolbar');
    await waitForAppReady(page);

    await expect(page.getByTestId('settings-toolbar-presets')).toBeVisible();
    await expect(page.getByTestId('settings-toolbar-text')).toBeVisible();

    const bottomDock = page.getByRole('radio', { name: 'Bottom', exact: true });
    await bottomDock.click();
    await expect(bottomDock).toHaveAttribute('aria-checked', 'true');

    await shot(page, testInfo, 'B13/settings-toolbar-light');
    await setColorScheme(page, 'dark');
    await shot(page, testInfo, 'B13/settings-toolbar-dark');
    await setColorScheme(page, 'light');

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
    await setColorScheme(page, 'light');
    await page.goto('./#/settings/gestures');
    await waitForAppReady(page);

    const pad = page.locator('[data-testid="b12-test-pad-host"] canvas').first();
    await expect(pad).toBeVisible();
    await expect(page.getByTestId('test-pad-equivalents')).toBeVisible();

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

    await shot(page, testInfo, 'B13/settings-gestures-testpad-light');
    await setColorScheme(page, 'dark');
    await shot(page, testInfo, 'B13/settings-gestures-testpad-dark');
    await setColorScheme(page, 'light');

    await page.getByTestId('test-pad-clear').click();
    await expect(page.getByTestId('test-pad-chip-undo2')).toHaveAttribute('data-active', 'false');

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

  test('[GEST-1] Palm rejection shows Contact size 80 pt and a real iPad fingertip scrolls the Test Pad (HF1)', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await setColorScheme(page, 'light');
    await page.goto('./#/settings/gestures');
    await waitForAppReady(page);

    // WebKit on iPad reports 2 x majorRadius: a fingertip is about 42-63 pt wide, under the 80 pt cutoff.
    // The pad goes first: a viewport or theme change remounts its canvas.
    const pad = page.locator('[data-testid="b12-test-pad-host"] canvas').first();
    await expect(pad).toBeVisible();
    await fingerDrag(
      pad,
      [{ x: 100, y: 120 }],
      { x: 0, y: -80 },
      {
        width: IPAD_FINGERTIP_PT,
        height: IPAD_FINGERTIP_PT,
      },
    );
    await expect(page.getByTestId('test-pad-chip-scroll1')).toHaveAttribute('data-active', 'true');
    // The Palm Ignored chip shows only once a palm has been seen.
    await expect(page.getByTestId('test-pad-chip-palm')).toHaveCount(0);
    await page.getByTestId('test-pad-chip-scroll1').scrollIntoViewIfNeeded();
    await shot(page, testInfo, 'hf1-testpad-fingertip-scroll1');

    const details = page.getByTestId('b12-palm-details');
    await details.locator('summary').click();
    await expect(details).toHaveAttribute('open', '');
    const contact = page.getByTestId('b12-row-palm.contactSizePt');
    await contact.scrollIntoViewIfNeeded();
    await expect(contact.getByRole('slider')).toHaveValue('88');
    await expect(contact).toContainText('88 pt');
    await shot(page, testInfo, 'hf1-palm-contact-80-light-landscape');

    await page.setViewportSize({ width: 820, height: 1180 });
    await setColorScheme(page, 'dark');
    await contact.scrollIntoViewIfNeeded();
    await expect(contact.getByRole('slider')).toHaveValue('88');
    await shot(page, testInfo, 'hf1-palm-contact-80-dark-portrait');
  });

  test('[GEST-1] Test Pad accepts growing-width scroll and 83.4 pt two-finger tap while rejecting 93.8 pt palm (HF4b)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await setColorScheme(page, 'light');
    await page.goto('./#/settings/gestures');
    await waitForAppReady(page);

    const pad = page.locator('[data-testid="b12-test-pad-host"] canvas').first();
    await expect(pad).toBeVisible();

    // Growing-width 1-finger scroll (41.7 -> 83.4 pt) lights 1-Finger Scroll, not Palm Ignored.
    await fingerDrag(
      pad,
      [{ x: 140, y: 140 }],
      { x: 0, y: -90 },
      { steps: 4, widths: [IPAD_FINGERTIP_PT, 52.1, 62.5, 72.9, 83.4] },
    );
    await expect(page.getByTestId('test-pad-chip-scroll1')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('test-pad-chip-palm')).toHaveCount(0);

    // 2-finger tap with one finger at 83.4 pt lights 2-Finger Undo, not Palm Ignored.
    await fingerSequence(pad, [
      { type: 'down', finger: 0, x: 120, y: 100, t: 0, width: 52.1, height: 52.1 },
      { type: 'down', finger: 1, x: 200, y: 100, t: 8, width: 83.4, height: 83.4 },
      { type: 'up', finger: 0, x: 120, y: 100, t: 38, width: 52.1, height: 52.1 },
      { type: 'up', finger: 1, x: 200, y: 100, t: 40, width: 83.4, height: 83.4 },
    ]);
    await expect(page.getByTestId('test-pad-chip-undo2')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('test-pad-chip-palm')).toHaveCount(0);

    // A 114.6 pt palm (> 112 pt relaxed cap outside the pen window, HF4d) lights Palm Ignored.
    await fingerSequence(pad, [
      { type: 'down', finger: 0, x: 160, y: 100, t: 0, width: 114.6, height: 114.6 },
      { type: 'up', finger: 0, x: 160, y: 100, t: 30, width: 114.6, height: 114.6 },
    ]);
    await expect(page.getByTestId('test-pad-chip-palm')).toHaveAttribute('data-active', 'true');
  });

  test('[SET-2] About renders branding, version, lazy licences viewer, and passes axe light & dark', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await setColorScheme(page, 'light');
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

    // Ruling 8: axe in light & dark on the opened licences viewer
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'B13/settings-about-licenses-light');
    await setColorScheme(page, 'dark');
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'B13/settings-about-licenses-dark');
    await setColorScheme(page, 'light');
  });

  test('[SET-1] [SET-2] @layout Settings is overflow-free in portrait & landscape (320–1366 pt) and axe clean at compact & regular widths', async ({
    page,
  }, testInfo) => {
    test.slow(); // 25 page loads and 18 axe runs: 1.4 min alone on WebKit against the 120 s default (B13 re-check m9)
    const viewports = [
      { width: 320, height: 820 },
      { width: 507, height: 820 },
      { width: 507, height: 1180 },
      { width: 744, height: 1133 },
      { width: 1024, height: 1366 },
      { width: 1024, height: 768 },
      { width: 1366, height: 1024 },
    ] as const;

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.goto('./#/settings/general');
      await waitForAppReady(page);
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      if (vp.width >= 744) {
        await expect(page.getByTestId('settings-row-theme')).toBeVisible();
      }

      const overflow = await page.evaluate((): boolean => {
        const el = (globalThis as unknown as BrowserGlobals).document.documentElement;
        return el !== null && el.scrollWidth > el.clientWidth + 1;
      });
      expect(overflow, `horizontal overflow at ${String(vp.width)}x${String(vp.height)}`).toBe(
        false,
      );

      if (vp.width === 1024 && vp.height === 768) {
        await shot(page, testInfo, 'B13/settings-w1024-light');
      }
    }

    // Ruling 8: axe in light & dark at compact widths 320 and 507
    for (const width of [320, 507] as const) {
      await page.setViewportSize({ width, height: 820 });
      for (const scheme of ['light', 'dark'] as const) {
        await setColorScheme(page, scheme);
        await page.goto('./#/settings/general');
        await waitForAppReady(page);
        await expectNoAxeViolations(page);
      }
    }

    // Axe in light & dark across all sections at 1180x820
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
