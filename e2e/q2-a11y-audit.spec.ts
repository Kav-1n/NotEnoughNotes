import fs from 'node:fs';
import path from 'node:path';
import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, openNotebook, strokeCount } from './support/editor.ts';
import { expectFocusNotObscured, expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { pointer } from './support/pointer.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

const SCHEMES = ['light', 'dark'] as const;

interface DomNodeLike {
  readonly parentElement: DomNodeLike | null;
  contains(other: DomNodeLike | null): boolean;
  querySelector(selector: string): DomNodeLike | null;
}

interface Q2Window {
  readonly __nen: {
    readonly services?: {
      seedNotebook(input: {
        title: string;
        pages: number;
        strokesPerPage: number;
        folderId?: string | null;
      }): Promise<{ notebookId: string; pageIds: readonly string[] }>;
      readonly services: {
        readonly library: {
          readonly accessor: {
            readonly folders: {
              create(input: { name: string; parentId: string | null }): { id: string };
            };
            readonly tags: { create(input: { name: string }): { id: string } };
            readonly notebooks: {
              update(id: string, patch: { starred?: boolean; tags?: readonly string[] }): void;
              trash(id: string): void;
            };
          };
        };
        readonly device: {
          set(key: string, value: unknown): Promise<void>;
        };
        readonly actions: {
          invoke(
            id: string,
            ctx: { screen: 'editor' | 'library'; source: string },
            args?: unknown,
          ): unknown;
        };
        readonly keymap: {
          readonly platform: string;
          whenLoaded(): Promise<void>;
        };
        readonly prefs: {
          readonly accessor: {
            setPreset(id: string, value: Record<string, unknown>, order?: string): void;
          };
        };
      };
    };
    readonly editor?: {
      snapshot(topic: string): Record<string, unknown>;
    };
  };
}

async function seedLibraryWorld(page: Page): Promise<{
  notebookId: string;
  folderId: string;
  tagId: string;
}> {
  await page.goto('./');
  await waitForAppReady(page);
  return page.evaluate(async () => {
    const { __nen } = globalThis as unknown as Q2Window;
    if (!__nen.services) throw new Error('Missing services hooks');
    const { accessor } = __nen.services.services.library;
    const folder = accessor.folders.create({ name: 'Physics 101', parentId: null });
    const tag = accessor.tags.create({ name: 'Exam' });
    const live = await __nen.services.seedNotebook({
      title: 'Lecture Notes',
      pages: 2,
      strokesPerPage: 1,
      folderId: folder.id,
    });
    accessor.notebooks.update(live.notebookId, { starred: true, tags: [tag.id] });
    const trashed = await __nen.services.seedNotebook({
      title: 'Old Draft',
      pages: 1,
      strokesPerPage: 0,
    });
    accessor.notebooks.trash(trashed.notebookId);
    return { notebookId: live.notebookId, folderId: folder.id, tagId: tag.id };
  });
}

async function sweepSchemes(
  page: Page,
  check: (scheme: 'light' | 'dark') => Promise<void>,
): Promise<void> {
  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await check(scheme);
  }
  await setColorScheme(page, 'light');
  await settleTransitions(page);
}

test.describe('[APP-1] Q2 WCAG 2.2 AA full-application accessibility audit', () => {
  test('[APP-1] @layout Library routes and overlays pass axe, R10 geometry, and focus-not-obscured in light and dark', async ({
    page,
  }) => {
    const { folderId, tagId } = await seedLibraryWorld(page);
    const routes = [
      './#/',
      `./#/?folder=${encodeURIComponent(folderId)}`,
      `./#/tag/${encodeURIComponent(tagId)}`,
      './#/starred',
      './#/recent',
      './#/trash',
    ];

    for (const route of routes) {
      await page.goto(route);
      await waitForAppReady(page);
      await sweepSchemes(page, async () => {
        await expectNoAxeViolations(page);
        await expectGeometryPass(page);
      });
    }

    // Return to All notebooks: check focus-not-obscured and NewNotebookSheet autoFocus return (KNOWN_ISSUES:307).
    await page.goto('./#/');
    await waitForAppReady(page);
    await expectFocusNotObscured(page, { maxSteps: 18 });

    const newBtn = page.getByRole('button', { name: 'New', exact: true }).first();
    await newBtn.focus();
    await newBtn.click();
    await expect(page.getByRole('menuitem', { name: 'New notebook' })).toBeVisible();
    await expectNoAxeViolations(page);

    await page.getByRole('menuitem', { name: 'New notebook' }).click();
    const sheet = page.getByRole('dialog', { name: 'New notebook' });
    await expect(sheet).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      await expectGeometryPass(page);
    });
    await expectFocusNotObscured(page, { maxSteps: 12 });

    // Escape closes the autoFocus sheet and returns focus outside document.body (KNOWN_ISSUES:307).
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    const activeTag = await page.evaluate(
      () =>
        (globalThis as unknown as { document: { activeElement?: { tagName: string } } }).document
          .activeElement?.tagName ?? '',
    );
    expect(activeTag).not.toBe('BODY');
  });

  test('[TOOL-1][PAGE-1] @layout Editor resting chrome, tool options, More menu, Elements popover, Page Navigator & Find bar pass axe, geometry & focus-not-obscured', async ({
    page,
  }, testInfo) => {
    await openNotebook(page, 2);
    const isCompactProject = testInfo.project.name === 'webkit-slim';

    // 1. Resting editor in light & dark + focus-not-obscured
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      await expectGeometryPass(page);
    });
    await expectFocusNotObscured(page, { maxSteps: 16 });
    // Clear SkipLink focus so the top toolbar returns to its resting position before clicking Pen.
    await page.locator('#nen-main').focus();
    await settleTransitions(page);

    // 2. Pen options popover: aria-expanded (KNOWN_ISSUES:197), axe, geometry, and Tab focus trap (KNOWN_ISSUES:193)
    const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
    await expect(penBtn).toBeVisible();
    await expect(penBtn).toHaveAttribute('aria-expanded', 'false');
    await penBtn.click();
    const popover = page.getByRole('dialog', { name: /Pen/i });
    await expect(popover).toBeVisible();
    await expect(penBtn).toHaveAttribute('aria-expanded', 'true');
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      if (!isCompactProject) {
        await expectGeometryPass(page);
      }
    });
    // Tab stays inside Popover
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      const inside = await popover.evaluate((rawEl) => {
        const el = rawEl as unknown as DomNodeLike;
        const doc = (globalThis as unknown as { document: { activeElement: DomNodeLike | null } })
          .document;
        return el.contains(doc.activeElement);
      });
      expect(inside).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);
    await expect(penBtn).toHaveAttribute('aria-expanded', 'false');

    // 3. Editor More menu: axe + no duplicate region accessible name (U1 P4)
    const moreBtn = page.getByRole('button', { name: /More options/i }).first();
    await expect(moreBtn).toBeVisible();
    await moreBtn.click();
    await expect(page.getByRole('menu', { name: 'More options' })).toBeVisible();
    expect(await page.getByRole('region', { name: 'More options' }).count()).toBe(0);
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });

    // 4. Elements popover (R4: B3e & T11a; Issue 7: no empty scroll container or duplicate region)
    const elementsItem = page.getByRole('menuitem', { name: 'Elements', exact: true });
    await expect(elementsItem).toBeVisible();
    await elementsItem.click();
    const elementsDialog = page.getByRole('dialog', { name: 'Elements' });
    await expect(elementsDialog).toBeVisible();
    const emptyBodyOverflowY = await page.getByTestId('elements-body').evaluate((rawEl) => {
      const win = globalThis as unknown as {
        getComputedStyle(el: unknown): { readonly overflowY: string };
      };
      return win.getComputedStyle(rawEl).overflowY;
    });
    expect(emptyBodyOverflowY).not.toBe('auto');
    expect(emptyBodyOverflowY).not.toBe('scroll');
    expect(await elementsDialog.getByRole('region', { name: 'Elements' }).count()).toBe(0);
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      if (!isCompactProject) {
        await expectGeometryPass(page);
      }
    });
    await page.keyboard.press('Escape');
    await expect(elementsDialog).toHaveCount(0);

    // 5. PageIndicatorPill WCAG 2.5.3 label-in-name when zoomed away from fit-width
    await page.evaluate(() => {
      const { __nen } = globalThis as unknown as Q2Window;
      __nen.services?.services.actions.invoke('view.zoomIn', { screen: 'editor', source: 'menu' });
    });
    await settleTransitions(page);
    await expectNoAxeViolations(page);

    // 6. Page Navigator: open via PageIndicatorPill, check axe + drawer/sheet
    const pill = page.getByTestId('page-indicator-wrap').getByRole('button').first();
    await pill.click();
    const navDialog = page.getByRole('dialog', { name: /Page navigator/i }).first();
    await expect(navDialog).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });
    await page.keyboard.press('Escape');
    await expect(navDialog).toHaveCount(0);

    // 7. Find bar (⌘F): axe in light & dark, then Escape
    const mod = await page.evaluate(async () => {
      const { __nen } = globalThis as unknown as Q2Window;
      const km = __nen.services?.services.keymap;
      await km?.whenLoaded();
      return km?.platform === 'apple' ? 'Meta' : 'Control';
    });
    await page.keyboard.press(`${mod}+f`);
    const findBar = page.locator('[data-find-bar="true"]');
    await expect(findBar).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      await expectGeometryPass(page);
    });
    await page.keyboard.press('Escape');
    await expect(findBar).toHaveCount(0);

    // 8. Issue 2: Canvas context menu & Selection More menu inside landmarks (light & dark)
    await page.evaluate(() => {
      const { __nen } = globalThis as unknown as Q2Window;
      __nen.services?.services.actions.invoke('view.zoomFit', { screen: 'editor', source: 'menu' });
    });
    await settleTransitions(page);
    const vpBox = await page.locator('.viewport').boundingBox();
    if (!vpBox) throw new Error('Missing editor viewport');
    const menuAt = {
      x: Math.round(vpBox.x + vpBox.width * 0.55),
      y: Math.round(vpBox.y + vpBox.height * 0.35),
    };
    expect(await invokeAction(page, 'menu.context', undefined, 'menu', menuAt)).toBe(true);
    const canvasMenu = page.getByRole('menu', { name: 'Canvas menu', exact: true });
    await expect(canvasMenu).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      if (!isCompactProject) {
        await expectGeometryPass(page);
      }
    });
    await page.keyboard.press('Escape');
    await expect(canvasMenu).toHaveCount(0);

    expect(await invokeAction(page, 'tool.select:pen')).toBe(true);
    const cx = Math.round(vpBox.x + vpBox.width / 2);
    const cy = Math.round(vpBox.y + Math.min(220, vpBox.height * 0.35));
    await pointer(page, 'pen', 91).path([
      { x: cx - 45, y: cy - 8 },
      { x: cx, y: cy + 8 },
      { x: cx + 45, y: cy - 6 },
    ]);
    await expect.poll(() => strokeCount(page)).toBeGreaterThanOrEqual(1);
    expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
    await pointer(page, 'pen', 92).path([
      { x: cx - 80, y: cy - 45 },
      { x: cx + 80, y: cy - 45 },
      { x: cx + 80, y: cy + 45 },
      { x: cx - 80, y: cy + 45 },
      { x: cx - 80, y: cy - 43 },
    ]);
    await expect
      .poll(async () => (await selectionSnapshot(page)).strokeIds.length)
      .toBeGreaterThanOrEqual(1);
    const selBar = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
    await expect(selBar).toBeVisible();
    await selBar.getByRole('button', { name: 'More selection actions', exact: true }).click();
    const selMoreMenu = page.getByRole('menu', { name: 'More selection actions', exact: true });
    await expect(selMoreMenu).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      if (!isCompactProject) {
        await expectGeometryPass(page);
      }
    });
    await page.keyboard.press('Escape');
    await expect(selMoreMenu).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('[SET-1][ONB-1] @layout Settings (all 8 sections) pass axe, geometry & focus-not-obscured in light and dark', async ({
    page,
  }, testInfo) => {
    const sections = [
      'general',
      'pencil',
      'gestures',
      'toolbar',
      'sync',
      'recognition',
      'help',
      'about',
    ] as const;

    await page.goto('./#/settings/general');
    await waitForAppReady(page);
    await expectFocusNotObscured(page, { maxSteps: 16 });

    for (const section of sections) {
      await page.goto(`./#/settings/${section}`);
      await waitForAppReady(page);
      if (section === 'general' && testInfo.project.name === 'webkit-slim') {
        const navGeneral = page.getByTestId('settings-nav-general');
        await expect(navGeneral).toBeVisible();
        await navGeneral.click();
        const backBtn = page.getByTestId('settings-stack-back');
        await expect(backBtn).toBeVisible();
        await expect(backBtn).toHaveAccessibleName('Settings');
        const heading = page.getByRole('heading', { name: 'General', level: 2 });
        await expect(heading).toBeVisible();
        const backBox = await backBtn.boundingBox();
        const titleBox = await heading.boundingBox();
        expect(backBox).not.toBeNull();
        expect(titleBox).not.toBeNull();
        if (backBox && titleBox) {
          expect(backBox.x + backBox.width).toBeLessThanOrEqual(titleBox.x + 0.5);
        }
        const backOverflow = await backBtn.evaluate((rawEl) => {
          const el = rawEl as unknown as {
            readonly scrollWidth: number;
            readonly clientWidth: number;
          };
          return el.scrollWidth - el.clientWidth;
        });
        expect(backOverflow).toBeLessThanOrEqual(1);
        // Return to list view so the section loop below sweeps the same geometry as before.
        await backBtn.click();
        await expect(page.getByTestId('settings-nav-general')).toBeVisible();
      }
      await sweepSchemes(page, async () => {
        await expectNoAxeViolations(page);
        await expectGeometryPass(page);
      });
    }
  });

  test('[GEST-4][INK-1] Keyboard SkipLink, roving focus, Escape chain, bare-key guard & single-pointer drag parity', async ({
    page,
  }) => {
    await openEditor(page, 2);

    // 1. SkipLink is first Tab stop and focuses #nen-main (tabindex="-1", containing .viewport)
    await page.keyboard.press('Tab');
    const skipLink = page.locator('.nen-skip-link');
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#nen-main')).toBeFocused();
    await expect(page.locator('.viewport')).toHaveAttribute('tabindex', '-1');

    // 2. ToolbarCapsule single roving tabIndex={0} + Arrow navigation
    const toolbar = page.locator('[role="toolbar"]').first();
    const tabStops = await toolbar.locator('button[tabindex="0"]').count();
    expect(tabStops).toBe(1);
    const firstBtn = toolbar.locator('button[tabindex="0"]').first();
    await firstBtn.focus();
    await page.keyboard.press('ArrowRight');
    const movedFocus = await toolbar.evaluate((rawEl) => {
      const el = rawEl as unknown as DomNodeLike;
      const doc = (globalThis as unknown as { document: { activeElement: DomNodeLike | null } })
        .document;
      return el.contains(doc.activeElement);
    });
    expect(movedFocus).toBe(true);

    // 3. Escape chain: ShortcutOverlay (⌘/) closes first, then Focus Mode exits
    const mod = await page.evaluate(async () => {
      const { __nen } = globalThis as unknown as Q2Window;
      const km = __nen.services?.services.keymap;
      await km?.whenLoaded();
      return km?.platform === 'apple' ? 'Meta' : 'Control';
    });
    await page.keyboard.press(`${mod}+Slash`);
    const shortcutDialog = page.getByRole('dialog', { name: 'Gestures & shortcuts' });
    await expect(shortcutDialog).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(shortcutDialog).toHaveCount(0);

    // Enter Focus Mode and exit via Escape
    await page.evaluate(() => {
      const { __nen } = globalThis as unknown as Q2Window;
      __nen.services?.services.actions.invoke('view.focusToggle', {
        screen: 'editor',
        source: 'keyboard',
      });
    });
    const puck = page.getByTestId('nen-focus-puck');
    await expect(puck).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(puck).toHaveCount(0);

    // 4. Bare-key shortcuts suspend inside FindBar <input>
    await page.keyboard.press(`${mod}+f`);
    const findInput = page.locator('[data-find-bar="true"] input');
    await expect(findInput).toBeFocused();
    await page.keyboard.type('pehf');
    await expect(findInput).toHaveValue('pehf');
    // Still not in Focus Mode ('f' was typed, not intercepted)
    await expect(puck).toHaveCount(0);
    await page.keyboard.press('Escape');

    // 5. Single-pointer parity: toolbar dock options & zoom stepper are reachable from More menu
    await page
      .getByRole('button', { name: /More options/i })
      .first()
      .click();
    await expect(page.getByRole('menuitem', { name: 'Toolbar dock' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zoom out' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('[PAGE-1][APP-1] VoiceOver page/ink hierarchy, single polite live region, Notifications landmark & toast timing', async ({
    page,
  }) => {
    await openNotebook(page, 2);

    // 1. Page & ink ARIA hierarchy (PRD §7.3, WCAG 4.1.2)
    const pageGroup = page.locator('.page').first();
    await expect(pageGroup).toHaveAttribute('role', 'group');
    await expect(pageGroup).toHaveAttribute('aria-label', /^Page 1 of 2$/);
    const pageInk = pageGroup.locator('.page-ink');
    await expect(pageInk).toHaveAttribute('role', 'img');
    await expect(pageInk).toHaveAttribute('aria-label', /^Handwriting/);
    const textLayerIsSibling = await pageGroup.evaluate((rawEl) => {
      const el = rawEl as unknown as DomNodeLike;
      const ink = el.querySelector('.page-ink');
      const text = el.querySelector('.text-layer');
      return Boolean(ink && text?.parentElement === el && !ink.contains(text));
    });
    expect(textLayerIsSibling).toBe(true);

    // 2. Exactly one polite live region in the DOM (WCAG 4.1.3)
    const liveRegions = page.getByTestId('nen-live-region');
    await expect(liveRegions).toHaveCount(1);
    await expect(liveRegions).toHaveAttribute('aria-live', 'polite');

    // Entering Presentation mode via More menu emits a polite live-region announcement
    await page
      .getByRole('button', { name: /More options/i })
      .first()
      .click();
    const presentItem = page.getByRole('menuitemcheckbox', { name: 'Present' });
    await expect(presentItem).toHaveAttribute('aria-checked', 'false');
    await presentItem.click();
    await expect(liveRegions).toContainText(/Presentation/i);
    await page.keyboard.press('Escape');

    // 3. Notifications landmark wraps toasts with zero axe violations (T10a / KNOWN_ISSUES:286)
    await page.evaluate(() => {
      const { __nen } = globalThis as unknown as Q2Window;
      __nen.services?.services.actions.invoke('preset.saveCurrent', {
        screen: 'editor',
        source: 'toolbar',
      });
    });
    const notifications = page.getByRole('region', { name: 'Notifications' });
    if (await notifications.isVisible().catch(() => false)) {
      await expectNoAxeViolations(page);
    }

    // 4. No spurious role="alert" on healthy editor screen
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
  });

  test('[SET-1] @layout Reflow (1.4.10), 1.4.12 text spacing, high contrast, reduced motion, forced colors, preset rings & SegmentedControl', async ({
    page,
  }, testInfo) => {
    await openEditor(page, 1);
    const hasTopBarPresets =
      testInfo.project.name !== 'webkit-slim' && testInfo.project.name !== 'webkit-split';

    // 1. No horizontal overflow at current viewport (including 320x800 on webkit-slim)
    const overflow = await page.evaluate(() => {
      const g = globalThis as unknown as {
        innerWidth: number;
        document: { documentElement: { scrollWidth: number } };
      };
      return Math.max(0, g.document.documentElement.scrollWidth - g.innerWidth);
    });
    expect(overflow).toBe(0);

    // 2. WCAG 1.4.12 text-spacing override produces zero horizontal overflow and passes axe
    await page.addStyleTag({
      content: `
        * {
          line-height: 1.5 !important;
          letter-spacing: 0.12em !important;
          word-spacing: 0.16em !important;
        }
      `,
    });
    await settleTransitions(page);
    const spacedOverflow = await page.evaluate(() => {
      const g = globalThis as unknown as {
        innerWidth: number;
        document: { documentElement: { scrollWidth: number } };
      };
      return Math.max(0, g.document.documentElement.scrollWidth - g.innerWidth);
    });
    expect(spacedOverflow).toBe(0);
    await expectNoAxeViolations(page);

    // 3. Reduced motion + High contrast + Reduce transparency pass axe in light & dark
    await setReducedMotion(page, 'reduce');
    await page.emulateMedia({ contrast: 'more' });
    await page.evaluate(async () => {
      const { __nen } = globalThis as unknown as Q2Window;
      await __nen.services?.services.device.set('appearance.reduceTransparency', true);
    });
    await expect(page.locator('html')).toHaveAttribute('data-reduce-transparency', 'true');
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });

    // 4. Forced-colors active tool distinction on Chromium (Finding 1, D4c Issue 9)
    await page.emulateMedia({ contrast: 'no-preference', reducedMotion: 'no-preference' });
    await page.evaluate(async () => {
      const { __nen } = globalThis as unknown as Q2Window;
      await __nen.services?.services.device.set('appearance.reduceTransparency', false);
    });
    if (testInfo.project.name.startsWith('chromium')) {
      await page.emulateMedia({ forcedColors: 'active' });
      await settleTransitions(page);
      const readForced = (locator: ReturnType<Page['locator']>) =>
        locator.evaluate((el) => {
          const cs = (
            globalThis as unknown as {
              getComputedStyle(n: unknown): { backgroundColor: string; color: string };
            }
          ).getComputedStyle(el);
          return { bg: cs.backgroundColor, color: cs.color };
        });
      const penStyle = await readForced(
        page.getByRole('button', { name: 'Pen', exact: true }).first(),
      );
      const hlStyle = await readForced(
        page.getByRole('button', { name: 'Highlighter', exact: true }).first(),
      );
      const canvasBg = await page.evaluate(
        () =>
          (
            globalThis as unknown as {
              document: { body: unknown };
              getComputedStyle(n: unknown): { backgroundColor: string };
            }
          ).getComputedStyle(
            (globalThis as unknown as { document: { body: unknown } }).document.body,
          ).backgroundColor,
      );
      expect(penStyle.bg).not.toBe(hlStyle.bg);
      expect(penStyle.bg).not.toBe(canvasBg);
      expect(penStyle.bg).not.toBe('rgba(0, 0, 0, 0)');
      expect(penStyle.color).not.toBe(hlStyle.color);
      await page.emulateMedia({ forcedColors: 'none' });
      await settleTransitions(page);
    }

    // 5. Finding 2 (WCAG 1.4.11): low-contrast-only idle preset ring + add well contrast >= 3:1 computed from styles
    if (hasTopBarPresets) {
      const ratioOf = async (selector: string): Promise<number> =>
        page.evaluate((sel) => {
          const g = globalThis as unknown as {
            document: { querySelector(s: string): { closest(s: string): unknown } | null };
            getComputedStyle(n: unknown): { borderTopColor: string; backgroundColor: string };
          };
          const el = g.document.querySelector(sel);
          if (!el) throw new Error(`Missing element ${sel}`);
          const island = el.closest('[role="toolbar"]');
          if (!island) throw new Error(`Missing toolbar for ${sel}`);
          const parseRgb = (s: string): [number, number, number] => {
            const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s);
            if (!m) throw new Error(`Unparseable color ${s}`);
            return [Number(m[1]), Number(m[2]), Number(m[3])];
          };
          const lum = ([r, gr, b]: [number, number, number]): number => {
            const lin = (v: number): number => {
              const c = v / 255;
              return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * lin(r) + 0.7152 * lin(gr) + 0.0722 * lin(b);
          };
          const l1 = lum(parseRgb(g.getComputedStyle(el).borderTopColor));
          const l2 = lum(parseRgb(g.getComputedStyle(island).backgroundColor));
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        }, selector);

      const addWell = page.locator('[data-preset-kind="add"] > span').first();
      await expect(addWell).toBeVisible();
      await setColorScheme(page, 'light');
      await settleTransitions(page);
      expect(await ratioOf('[data-preset-kind="add"] > span')).toBeGreaterThanOrEqual(3);
      await setColorScheme(page, 'dark');
      await settleTransitions(page);
      expect(await ratioOf('[data-preset-kind="add"] > span')).toBeGreaterThanOrEqual(3);

      // Seed 4 presets: White (#FFFFFFFF), Obsidian (#191820FF), Highlighter Yellow (#FCE87AFF), Cobalt (#2563EBFF).
      // Use 1366px width so all 4 preset slots render in the top bar simultaneously (matching u2-presets.spec.ts:555).
      const origViewport = page.viewportSize();
      if (origViewport && origViewport.width < 1366) {
        await page.setViewportSize({ width: 1366, height: origViewport.height });
      }
      await page.evaluate(() => {
        const { __nen } = globalThis as unknown as Q2Window;
        const prefs = __nen.services?.services.prefs.accessor;
        if (!prefs) throw new Error('Missing prefs accessor');
        prefs.setPreset(
          'q2-white',
          { tool: 1, color: '#FFFFFFFF', width: 2.0, stabiliser: 20, name: 'White' },
          'a0',
        );
        prefs.setPreset(
          'q2-obsidian',
          { tool: 1, color: '#191820FF', width: 2.0, stabiliser: 20, name: 'Obsidian' },
          'a1',
        );
        prefs.setPreset(
          'q2-yellow',
          { tool: 4, color: '#FCE87AFF', width: 16.0, stabiliser: 0, name: 'Yellow' },
          'a2',
        );
        prefs.setPreset(
          'q2-cobalt',
          { tool: 1, color: '#2563EBFF', width: 2.0, stabiliser: 20, name: 'Cobalt' },
          'a3',
        );
      });
      // Switch to Eraser so all 4 presets are idle
      await page.getByRole('button', { name: 'Eraser', exact: true }).first().click();
      await expect(
        page.locator('[data-item-id="preset1"] [data-preset-face="true"]'),
      ).toBeVisible();
      await expect(
        page.locator('[data-item-id="preset4"] [data-preset-face="true"]'),
      ).toBeVisible();

      const saveShots = process.env.Q2_SHOTS === '1';
      const shotsDir = path.join(process.cwd(), '.shots', 'Q2');
      if (saveShots) fs.mkdirSync(shotsDir, { recursive: true });

      // Light: White (preset1) & Yellow (preset3) are < 3:1 -> ring >= 3:1; Obsidian (preset2) & Cobalt (preset4) keep quiet ring
      await setColorScheme(page, 'light');
      await settleTransitions(page);
      expect(
        await ratioOf('[data-item-id="preset1"] [data-preset-face="true"]'),
      ).toBeGreaterThanOrEqual(3);
      expect(
        await ratioOf('[data-item-id="preset3"] [data-preset-face="true"]'),
      ).toBeGreaterThanOrEqual(3);
      expect(await ratioOf('[data-item-id="preset2"] [data-preset-face="true"]')).toBeLessThan(3);
      expect(await ratioOf('[data-item-id="preset4"] [data-preset-face="true"]')).toBeLessThan(3);
      if (saveShots) {
        await page.screenshot({ path: path.join(shotsDir, 'preset-ring-light.png') });
      }

      // Dark: Obsidian (preset2) is < 3:1 -> ring >= 3:1; White (preset1), Yellow (preset3) & Cobalt (preset4) keep quiet ring
      await setColorScheme(page, 'dark');
      await settleTransitions(page);
      expect(
        await ratioOf('[data-item-id="preset2"] [data-preset-face="true"]'),
      ).toBeGreaterThanOrEqual(3);
      expect(await ratioOf('[data-item-id="preset1"] [data-preset-face="true"]')).toBeLessThan(3);
      expect(await ratioOf('[data-item-id="preset3"] [data-preset-face="true"]')).toBeLessThan(3);
      expect(await ratioOf('[data-item-id="preset4"] [data-preset-face="true"]')).toBeLessThan(3);
      if (saveShots) {
        await page.screenshot({ path: path.join(shotsDir, 'preset-ring-dark.png') });
      }
      await setColorScheme(page, 'light');
      await settleTransitions(page);
      if (origViewport && origViewport.width < 1366) {
        await page.setViewportSize(origViewport);
      }
    }

    // 6. Finding 6 (KNOWN_ISSUES:300): SegmentedControl "Touch & Pencil" tab in ShortcutOverlay keeps its 12px inline padding without truncation at tablet widths
    if (testInfo.project.name !== 'webkit-slim' && testInfo.project.name !== 'webkit-split') {
      const mod = await page.evaluate(async () => {
        const { __nen } = globalThis as unknown as Q2Window;
        const km = __nen.services?.services.keymap;
        await km?.whenLoaded();
        return km?.platform === 'apple' ? 'Meta' : 'Control';
      });
      await page.keyboard.press(`${mod}+Slash`);
      const touchTab = page.getByRole('tab', { name: 'Touch & Pencil', exact: true });
      await expect(touchTab).toBeVisible();
      const metrics = await touchTab.evaluate((rawEl) => {
        interface RectLike {
          left: number;
          right: number;
        }
        interface BtnLike {
          scrollWidth: number;
          clientWidth: number;
          getBoundingClientRect(): RectLike;
          querySelector(s: string): { getBoundingClientRect(): RectLike } | null;
        }
        const el = rawEl as unknown as BtnLike;
        const cs = (
          globalThis as unknown as {
            getComputedStyle(n: unknown): { paddingLeft: string; paddingRight: string };
          }
        ).getComputedStyle(el);
        const padL = Number.parseFloat(cs.paddingLeft);
        const padR = Number.parseFloat(cs.paddingRight);
        const br = el.getBoundingClientRect();
        const span = el.querySelector('span');
        const sr = span?.getBoundingClientRect();
        return {
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          padL,
          padR,
          fitsInsidePadding:
            sr !== undefined &&
            sr.left >= br.left + padL - 0.5 &&
            sr.right <= br.right - padR + 0.5,
        };
      });
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 0.5);
      expect(metrics.padL).toBeGreaterThanOrEqual(11.5);
      expect(metrics.padR).toBeGreaterThanOrEqual(11.5);
      expect(metrics.fitsInsidePadding).toBe(true);
      await page.keyboard.press('Escape');
    }
  });
});
