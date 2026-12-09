import fs from 'node:fs';
import path from 'node:path';
import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, openNotebook } from './support/editor.ts';
import { expectFocusNotObscured, expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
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
  }) => {
    await openNotebook(page, 2);

    // 1. Resting editor in light & dark + focus-not-obscured
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      await expectGeometryPass(page);
    });
    await expectFocusNotObscured(page, { maxSteps: 16 });

    // 2. Pen options popover: aria-expanded (KNOWN_ISSUES:197), axe, geometry, and Tab focus trap (KNOWN_ISSUES:193)
    const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
    if (await penBtn.isVisible()) {
      await expect(penBtn).toHaveAttribute('aria-expanded', 'false');
      await penBtn.click();
      const popover = page.getByRole('dialog', { name: /Pen/i });
      if (await popover.isVisible().catch(() => false)) {
        await expect(penBtn).toHaveAttribute('aria-expanded', 'true');
        await sweepSchemes(page, async () => {
          await expectNoAxeViolations(page);
          await expectGeometryPass(page);
        });
        // Tab stays inside Popover
        for (let i = 0; i < 6; i++) {
          await page.keyboard.press('Tab');
          const inside = await popover.evaluate((rawEl) => {
            const el = rawEl as unknown as DomNodeLike;
            const doc = (
              globalThis as unknown as { document: { activeElement: DomNodeLike | null } }
            ).document;
            return el.contains(doc.activeElement);
          });
          expect(inside).toBe(true);
        }
        await page.keyboard.press('Escape');
        await expect(popover).toHaveCount(0);
        await expect(penBtn).toHaveAttribute('aria-expanded', 'false');
      }
    }

    // 3. Editor More menu: axe + no duplicate region accessible name (U1 P4)
    const moreBtn = page.getByRole('button', { name: /More options/i }).first();
    await moreBtn.click();
    await expect(page.getByRole('menu', { name: 'More options' })).toBeVisible();
    expect(await page.getByRole('region', { name: 'More options' }).count()).toBe(0);
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });

    // 4. Elements popover (R4: B3e & T11a)
    const elementsItem = page.getByRole('menuitem', { name: 'Elements', exact: true });
    if (await elementsItem.isVisible().catch(() => false)) {
      await elementsItem.click();
      const elementsDialog = page.getByRole('dialog', { name: 'Elements' });
      await expect(elementsDialog).toBeVisible();
      await sweepSchemes(page, async () => {
        await expectNoAxeViolations(page);
        await expectGeometryPass(page);
      });
      await page.keyboard.press('Escape');
      await expect(elementsDialog).toHaveCount(0);
    } else {
      await page.keyboard.press('Escape');
    }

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
  });

  test('[SET-1][ONB-1] @layout Settings (all 8 sections) pass axe, geometry & focus-not-obscured in light and dark', async ({
    page,
  }) => {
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

  test('[SET-1] @layout Reflow (1.4.10), 1.4.12 text spacing, high contrast, reduced motion & reduced transparency', async ({
    page,
  }) => {
    await openEditor(page, 1);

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

    // 4. Idle preset ring uses --border-control (>= 3:1) in light & dark (Finding 2, WCAG 1.4.11)
    await page.emulateMedia({ contrast: 'no-preference', reducedMotion: 'no-preference' });
    await page.evaluate(async () => {
      const { __nen } = globalThis as unknown as Q2Window;
      await __nen.services?.services.device.set('appearance.reduceTransparency', false);
    });
    const addWell = page.locator('[data-preset-kind="add"] > span').first();
    if (await addWell.isVisible().catch(() => false)) {
      const saveShots = process.env.Q2_SHOTS === '1';
      const shotsDir = path.join(process.cwd(), '.shots', 'Q2');
      if (saveShots) fs.mkdirSync(shotsDir, { recursive: true });
      await setColorScheme(page, 'light');
      await settleTransitions(page);
      await expect(addWell).toHaveCSS('border-top-color', 'rgb(132, 138, 147)');
      if (saveShots) {
        await page.screenshot({ path: path.join(shotsDir, 'preset-ring-light.png') });
      }
      await setColorScheme(page, 'dark');
      await settleTransitions(page);
      await expect(addWell).toHaveCSS('border-top-color', 'rgb(116, 120, 133)');
      if (saveShots) {
        await page.screenshot({ path: path.join(shotsDir, 'preset-ring-dark.png') });
      }
      await setColorScheme(page, 'light');
      await settleTransitions(page);
    }
  });
});
