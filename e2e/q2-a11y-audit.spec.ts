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

type WidthClass = 'compact' | 'medium' | 'regular' | 'expanded' | 'wide';

/** Mirrors `widthClassFor` in `src/app/layout/widthClass.ts` (`BREAKPOINT_PX`: 320/507/744/1024/1366). */
function viewportWidthClass(page: Page): {
  readonly width: number;
  readonly widthClass: WidthClass;
} {
  const width = page.viewportSize()?.width ?? 1180;
  let widthClass: WidthClass;
  if (width < 507) widthClass = 'compact';
  else if (width < 744) widthClass = 'medium';
  else if (width < 1024) widthClass = 'regular';
  else if (width < 1366) widthClass = 'expanded';
  else widthClass = 'wide';
  return { width, widthClass };
}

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

async function walkFocusAllModes(
  page: Page,
  opts: Parameters<typeof expectFocusNotObscured>[1],
): Promise<void> {
  await setColorScheme(page, 'light');
  await page.emulateMedia({ contrast: 'no-preference' });
  await settleTransitions(page);
  await expectFocusNotObscured(page, opts);

  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectFocusNotObscured(page, opts);

  await page.emulateMedia({ contrast: 'more' });
  await settleTransitions(page);
  await expectFocusNotObscured(page, opts);

  await page.emulateMedia({ contrast: 'no-preference' });
  await setColorScheme(page, 'light');
  await settleTransitions(page);
}

async function walkFocusLightDark(
  page: Page,
  opts: Parameters<typeof expectFocusNotObscured>[1],
): Promise<void> {
  await sweepSchemes(page, async () => {
    await expectFocusNotObscured(page, opts);
  });
}

async function walkMenuFocusLightDark(
  page: Page,
  menu: ReturnType<Page['getByRole']>,
  minStops: number,
): Promise<void> {
  await sweepSchemes(page, async () => {
    const firstItem = menu.locator('[role="menuitem"], [role="menuitemcheckbox"]').first();
    await expect(firstItem).toBeVisible();
    await firstItem.focus();
    const visited = new Set<string>();
    const maxSteps = 45;
    let cycled = false;
    for (let step = 0; step < maxSteps; step++) {
      await page.keyboard.press('ArrowDown');
      await settleTransitions(page);
      const info = await menu.evaluate((rawMenu) => {
        interface RectLike {
          left: number;
          top: number;
          width: number;
          height: number;
        }
        interface ElLike {
          readonly tagName: string;
          readonly textContent: string | null;
          getAttribute(name: string): string | null;
          contains(other: unknown): boolean;
          getBoundingClientRect(): RectLike;
        }
        const g = globalThis as unknown as {
          document: {
            activeElement: ElLike | null;
            elementFromPoint(x: number, y: number): unknown;
          };
          getComputedStyle(el: unknown): {
            outlineStyle: string;
            outlineWidth: string;
            boxShadow: string;
          };
        };
        const m = rawMenu as unknown as ElLike;
        const active = g.document.activeElement;
        if (!active || !m.contains(active)) {
          return { inside: false, key: '', obscured: true, hasRing: false };
        }
        const r = active.getBoundingClientRect();
        const hit = g.document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const obscured = hit !== active && !active.contains(hit);
        const cs = g.getComputedStyle(active);
        const hasOutline = cs.outlineStyle !== 'none' && Number.parseFloat(cs.outlineWidth) >= 2;
        const hasShadow = cs.boxShadow !== 'none' && cs.boxShadow.length > 0;
        const key = `${active.tagName}:${active.getAttribute('aria-label') ?? (active.textContent ?? '').trim()}`;
        return { inside: true, key, obscured, hasRing: hasOutline || hasShadow };
      });
      expect(info.inside, `Menu ArrowDown step ${String(step)} stayed inside menu`).toBe(true);
      expect(info.obscured, `Menu item ${info.key} not obscured`).toBe(false);
      expect(info.hasRing, `Menu item ${info.key} has visible focus ring`).toBe(true);
      if (visited.has(info.key)) {
        cycled = true;
        break;
      }
      visited.add(info.key);
    }
    expect(visited.size, `Menu walk visited >= ${String(minStops)} items`).toBeGreaterThanOrEqual(
      minStops,
    );
    expect(cycled, 'Menu ArrowDown walk cycled cleanly').toBe(true);
  });
}

async function walkContainerFocusLightDark(
  page: Page,
  container: ReturnType<Page['getByRole']>,
  minStops: number,
  maxSteps = 25,
): Promise<void> {
  await sweepSchemes(page, async () => {
    // Focus the container's first focusable control so Tab walks strictly through its interior.
    const firstFocusable = container
      .locator('button:not([disabled]), [href], input:not([disabled]), [tabindex="0"]')
      .first();
    await expect(firstFocusable).toBeVisible();
    await firstFocusable.focus();
    await settleTransitions(page);

    const visited = new Set<string>();
    for (let step = 0; step < maxSteps; step++) {
      await page.keyboard.press('Tab');
      await settleTransitions(page);
      const info = await container.evaluate((rawContainer) => {
        interface RectLike {
          left: number;
          top: number;
          width: number;
          height: number;
        }
        interface ElLike {
          readonly tagName: string;
          readonly textContent: string | null;
          getAttribute(name: string): string | null;
          contains(other: unknown): boolean;
          getBoundingClientRect(): RectLike;
        }
        const g = globalThis as unknown as {
          document: {
            activeElement: ElLike | null;
            elementFromPoint(x: number, y: number): unknown;
          };
          getComputedStyle(el: unknown): {
            outlineStyle: string;
            outlineWidth: string;
            boxShadow: string;
          };
        };
        const c = rawContainer as unknown as ElLike;
        const active = g.document.activeElement;
        if (!active || !c.contains(active)) {
          return { inside: false, key: '', obscured: false, hasRing: true };
        }
        const r = active.getBoundingClientRect();
        const hit = g.document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const obscured = hit !== active && !active.contains(hit);
        const cs = g.getComputedStyle(active);
        const hasOutline = cs.outlineStyle !== 'none' && Number.parseFloat(cs.outlineWidth) >= 2;
        const hasShadow = cs.boxShadow !== 'none' && cs.boxShadow.length > 0;
        const key = `${active.tagName}:${active.getAttribute('aria-label') ?? (active.textContent ?? '').trim()}`;
        return { inside: true, key, obscured, hasRing: hasOutline || hasShadow };
      });
      if (!info.inside) break;
      expect(info.obscured, `Overlay stop ${info.key} not obscured`).toBe(false);
      expect(info.hasRing, `Overlay stop ${info.key} has visible focus ring`).toBe(true);
      if (visited.has(info.key)) break;
      visited.add(info.key);
    }
    expect(
      visited.size,
      `Overlay focus walk visited >= ${String(minStops)} stops`,
    ).toBeGreaterThanOrEqual(minStops);
  });
}

test.describe('[APP-1] Q2 WCAG 2.2 AA full-application accessibility audit', () => {
  test('[APP-1] @layout Library routes, Trash dialogs, SafetyBanner & overlays pass axe, R10 geometry, focus-not-obscured and focus-visible in light, dark and high contrast', async ({
    page,
  }) => {
    const { widthClass } = viewportWidthClass(page);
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
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await sweepSchemes(page, async () => {
        await expectNoAxeViolations(page);
        await expectGeometryPass(page);
      });
    }

    // B2 / Issue 6: Trash dialogs ("Delete now" and "Empty Trash") unconditionally in light & dark
    const deleteNowBtn = page.getByRole('button', { name: 'Delete now, Old Draft' });
    await expect(deleteNowBtn).toBeVisible();
    await deleteNowBtn.click();
    const deleteDlg = page.getByRole('alertdialog');
    await expect(deleteDlg).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });
    await page.keyboard.press('Escape');
    await expect(deleteDlg).toHaveCount(0);

    const emptyTrashBtn = page.getByRole('button', { name: /Empty Trash/i }).first();
    await expect(emptyTrashBtn).toBeVisible();
    await emptyTrashBtn.click();
    const emptyDlg = page.getByRole('alertdialog');
    await expect(emptyDlg).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });
    await page.keyboard.press('Escape');
    await expect(emptyDlg).toHaveCount(0);

    // Return to All notebooks: check focus-not-obscured & focus-visible in light, dark & HC (Issues 4 & 5, B1)
    await page.goto('./#/');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const libraryMinStops = widthClass === 'compact' ? 4 : widthClass === 'medium' ? 9 : 10;
    await walkFocusAllModes(page, { maxSteps: 45, minStops: libraryMinStops });

    const newBtn = page.getByRole('button', { name: 'New', exact: true }).first();
    await newBtn.focus();
    await newBtn.click();
    await expect(page.getByRole('menuitem', { name: 'New notebook' })).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });

    await page.getByRole('menuitem', { name: 'New notebook' }).click();
    const sheet = page.getByRole('dialog', { name: 'New notebook' });
    await expect(sheet).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      await expectGeometryPass(page);
    });
    // B3: walk focus inside New notebook sheet in light and dark
    await walkFocusLightDark(page, { maxSteps: 20, minStops: 4 });

    // Escape closes the autoFocus sheet and returns focus outside document.body (KNOWN_ISSUES:307).
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    const activeTag = await page.evaluate(
      () =>
        (globalThis as unknown as { document: { activeElement?: { tagName: string } } }).document
          .activeElement?.tagName ?? '',
    );
    expect(activeTag).not.toBe('BODY');

    // Issue 6: live SafetyBanner (PWA update banner) inside Notifications landmark in light & dark
    await page.evaluate(() => {
      (
        globalThis as unknown as { __nen?: { pwa?: { needRefresh(): void } } }
      ).__nen?.pwa?.needRefresh();
    });
    const notifications = page.getByRole('region', { name: 'Notifications' });
    await expect(notifications.getByRole('button').first()).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });
  });

  test('[TOOL-1][PAGE-1] @layout Editor resting chrome, tool options, More menu, Elements popover, Page Navigator & Find bar pass axe, geometry, focus-not-obscured & focus-visible', async ({
    page,
  }) => {
    await openNotebook(page, 2);
    const { width, widthClass } = viewportWidthClass(page);
    const isCompact = widthClass === 'compact';

    // A7: overlay landmark is absent at rest when no overlay is open
    await expect(page.getByRole('region', { name: 'Additional options' })).toHaveCount(0);

    // 1. Resting editor in light & dark + focus-not-obscured & focus-visible (light, dark, HC)
    await expect(page.getByRole('button', { name: 'Pen', exact: true }).first()).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      await expectGeometryPass(page);
    });
    const editorMinStops = widthClass === 'compact' ? 3 : widthClass === 'medium' ? 5 : 6;
    await walkFocusAllModes(page, { maxSteps: 30, minStops: editorMinStops });
    // Clear SkipLink focus so the top toolbar returns to its resting position before clicking Pen.
    await page.locator('#nen-main').focus();
    await settleTransitions(page);

    // 2. Pen options popover: aria-expanded (KNOWN_ISSUES:197), axe, geometry, focus walk (B3) & Tab trap (KNOWN_ISSUES:193)
    const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
    await expect(penBtn).toBeVisible();
    await expect(penBtn).toHaveAttribute('aria-expanded', 'false');
    await penBtn.click();
    const popover = page.getByRole('dialog', { name: /Pen/i });
    await expect(popover).toBeVisible();
    await expect(penBtn).toHaveAttribute('aria-expanded', 'true');
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      if (!isCompact) {
        await expectGeometryPass(page);
      }
    });
    // B3: focus walk inside Pen popover in light and dark
    await walkFocusLightDark(page, { maxSteps: 50, minStops: 8 });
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

    // 3. Editor More menu: axe, no duplicate region accessible name (U1 P4) & focus walk (B3)
    const moreBtn = page.getByRole('button', { name: /More options/i }).first();
    await expect(moreBtn).toBeVisible();
    await moreBtn.click();
    const moreMenu = page.getByRole('menu', { name: 'More options' });
    await expect(moreMenu).toBeVisible();
    expect(await page.getByRole('region', { name: 'More options' }).count()).toBe(0);
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });
    await walkMenuFocusLightDark(page, moreMenu, 5);
    if (isCompact) {
      await walkFocusLightDark(page, { maxSteps: 15, minStops: 3 });
    }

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
      if (!isCompact) {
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

    // 6. Page Navigator: open via PageIndicatorPill, check axe + focus walk (B3)
    const pill = page.getByTestId('page-indicator-wrap').getByRole('button').first();
    await pill.click();
    const navDialog = page.getByRole('dialog', { name: /Page navigator/i }).first();
    await expect(navDialog).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });
    if (width < 744) {
      await walkFocusLightDark(page, { maxSteps: 25, minStops: 4 });
    } else {
      await walkContainerFocusLightDark(page, navDialog, 5, 25);
    }
    await page.keyboard.press('Escape');
    await expect(navDialog).toHaveCount(0);

    // Back to the top first. The focus walk above leaves the canvas panned to "Add new page", which moves with the page:
    // where it rests depends on the scroll position, and the edge-band rule below is meant for fixed controls.
    await page.mouse.move(width / 2, 400);
    await page.mouse.wheel(0, -4000);
    await settleTransitions(page);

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
    await expect(page.getByRole('region', { name: 'Additional options' })).toHaveCount(1);
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      if (!isCompact) {
        await expectGeometryPass(page);
      }
    });
    await page.keyboard.press('Escape');
    await expect(canvasMenu).toHaveCount(0);
    // B10: "Additional options" overlay region is removed after canvas menu closes
    await expect(page.getByRole('region', { name: 'Additional options' })).toHaveCount(0);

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
    // A7: SelectionMoreMenu stepper group is named "Size" (not "Additional options")
    await expect(page.getByRole('group', { name: 'Size', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('group', { name: 'Additional options', exact: true })).toHaveCount(
      0,
    );
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
      if (!isCompact) {
        await expectGeometryPass(page);
      }
    });
    await page.keyboard.press('Escape');
    await expect(selMoreMenu).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(selBar).toHaveCount(0);
    // B10: "Additional options" overlay region is removed after selection clears
    await expect(page.getByRole('region', { name: 'Additional options' })).toHaveCount(0);
  });

  test('[SET-1] @layout Settings (all 8 sections) pass axe, geometry, focus-not-obscured & focus-visible in light, dark and high contrast', async ({
    page,
  }) => {
    const { width, widthClass } = viewportWidthClass(page);
    const isStack = width < 744;
    const isCompact = widthClass === 'compact';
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
    // B1 / Issue 5: below 744 pt Settings uses the single-column stack; wait for stack list or detail sheet
    if (isStack) {
      await expect(page.getByTestId('settings-stack')).toBeVisible();
      await expect(page.getByTestId('settings-nav-general')).toBeVisible();
    } else {
      await expect(page.getByRole('heading', { name: 'General', level: 2 })).toBeVisible();
      await expect(page.getByRole('radiogroup', { name: 'Appearance' })).toBeVisible();
    }
    const settingsMinStops = widthClass === 'compact' ? 6 : 10;
    await walkFocusAllModes(page, { maxSteps: 45, minStops: settingsMinStops });

    for (const section of sections) {
      if (isStack) {
        // B5: open each section in the stack, sweep its pane, then return to the list
        const navBtn = page.getByTestId(`settings-nav-${section}`);
        await expect(navBtn).toBeVisible();
        await navBtn.click();
        await expect(page.getByTestId(`settings-pane-${section}`)).toBeVisible();
      } else {
        await page.goto(`./#/settings/${section}`);
        await waitForAppReady(page);
        await expect(page.getByTestId(`settings-pane-${section}`)).toBeVisible();
      }

      if (section === 'general' && isCompact) {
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
      }

      if (section === 'general' && !isCompact) {
        // Q2c R1: at 507, 744, 1024+ pt, groups that fit (e.g. Appearance) stay on one row
        const appearance = page.getByRole('radiogroup', { name: 'Appearance' });
        await expect(appearance).toBeVisible();
        const rowSpread = await appearance.evaluate((rawGroup) => {
          interface RadioLike {
            getBoundingClientRect(): { top: number };
          }
          const g = rawGroup as unknown as {
            querySelectorAll(s: string): ArrayLike<RadioLike>;
          };
          const tops = Array.from(g.querySelectorAll('[role="radio"]')).map(
            (r) => r.getBoundingClientRect().top,
          );
          return Math.max(...tops) - Math.min(...tops);
        });
        expect(rowSpread, `Appearance at ${String(width)} pt stays one row`).toBeLessThanOrEqual(
          1.5,
        );
        if (process.env.Q2C_SHOTS === '1' && width === 507) {
          const dir = path.resolve(process.cwd(), '.shots/Q2c');
          fs.mkdirSync(dir, { recursive: true });
          await page.screenshot({ path: path.join(dir, 'seg-507-general-100-light.png') });
        }
      }

      if (section === 'toolbar' && process.env.Q2C_SHOTS === '1' && width === 507) {
        const dir = path.resolve(process.cwd(), '.shots/Q2c');
        fs.mkdirSync(dir, { recursive: true });
        await page
          .getByTestId('settings-pane-toolbar')
          .locator('[role="radiogroup"][class*="segmented"]')
          .nth(1)
          .scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(dir, 'seg-507-toolbar-100-light.png') });
      }

      if (section === 'pencil' && isCompact) {
        // Q2c R1: at 320 pt, "Scroll (recommended)" fits without overflow and never overlaps "Draw" (1-row or 1-column)
        const scrollSeg = page.getByRole('radio', { name: 'Scroll (recommended)' });
        const drawSeg = page.getByRole('radio', { name: 'Draw', exact: true });
        await expect(scrollSeg).toBeVisible();
        await expect(drawSeg).toBeVisible();
        for (const scheme of SCHEMES) {
          await setColorScheme(page, scheme);
          await settleTransitions(page);
          const segOverflow = await scrollSeg.evaluate((rawEl) => {
            const el = rawEl as unknown as {
              readonly scrollWidth: number;
              readonly clientWidth: number;
            };
            return el.scrollWidth - el.clientWidth;
          });
          expect(segOverflow).toBeLessThanOrEqual(1);
          const scrollBox = await scrollSeg.boundingBox();
          const drawBox = await drawSeg.boundingBox();
          expect(scrollBox).not.toBeNull();
          expect(drawBox).not.toBeNull();
          if (scrollBox && drawBox) {
            const sideBySide = scrollBox.x + scrollBox.width <= drawBox.x + 0.5;
            const stackedVert = scrollBox.y + scrollBox.height <= drawBox.y + 0.5;
            expect(sideBySide || stackedVert).toBe(true);
          }
        }
        await setColorScheme(page, 'light');
        await settleTransitions(page);
      }

      await sweepSchemes(page, async () => {
        await expectNoAxeViolations(page);
        await expectGeometryPass(page);
      });

      if (isStack) {
        const backBtn = page.getByTestId('settings-stack-back');
        await expect(backBtn).toBeVisible();
        await backBtn.click();
        await expect(page.getByTestId('settings-nav-general')).toBeVisible();
      }
    }
  });

  test('[ONB-1][SYNC-3] Welcome notebook, SafetyBanner variants & Sync status surfaces pass axe in light and dark', async ({
    page,
  }) => {
    // 1. ONB-1: reopen Welcome notebook via Settings -> Help
    await page.goto('./#/settings/help');
    await waitForAppReady(page);
    const reopenBtn = page.getByRole('button', { name: /Open Welcome notebook|Reopen Welcome/i });
    await expect(reopenBtn).toBeVisible();
    await reopenBtn.click();
    await expect(page.locator('.viewport')).toBeVisible();
    await sweepSchemes(page, async () => {
      await expectNoAxeViolations(page);
    });

    // 2. SafetyBanner variants & Sync surfaces via gallery fixtures
    for (const hash of [
      './#/__gallery/status/cant-save',
      './#/__gallery/status/storage-almost-full',
      './#/__gallery/status/read-only',
      './#/__gallery/status/sync',
    ] as const) {
      await page.goto(hash);
      await waitForAppReady(page);
      await expect(page.locator('h1')).toHaveCount(1);
      await sweepSchemes(page, async () => {
        await expectNoAxeViolations(page);
      });
    }
  });

  test('[SET-1] @layout @slim-only Compact Settings Sync, InstallCoachMark & SegmentedControl fit 320 pt at 100%, 150% and 200% text in light and dark (D4d KI d, B4, B5, B6, B11)', async ({
    page,
  }) => {
    await page.goto('./#/settings/sync');
    await waitForAppReady(page);
    await expect(page.getByTestId('settings-pane-sync')).toBeVisible();

    const coach = page.getByTestId('nen-install-coach');
    await expect(coach).toBeVisible();
    const dontShowBtn = coach.getByRole('button', { name: "Don't show again" });
    await expect(dontShowBtn).toBeVisible();
    const checkUpdatesBtn = page.getByRole('button', { name: 'Check for updates' });
    await expect(checkUpdatesBtn).toBeVisible();
    const requestProtBtn = page.getByRole('button', { name: 'Request protection' });
    await expect(requestProtBtn).toBeVisible();

    const assertControlFits = async (
      locator: ReturnType<Page['getByRole']>,
      label: string,
      checkNotCovered: boolean,
    ): Promise<void> => {
      await locator.scrollIntoViewIfNeeded();
      const metrics = await locator.evaluate((rawEl) => {
        interface RectLike {
          top: number;
          bottom: number;
          left: number;
          right: number;
          width: number;
          height: number;
        }
        interface ElLike {
          scrollWidth: number;
          clientWidth: number;
          getBoundingClientRect(): RectLike;
          closest(sel: string): ElLike | null;
          contains(other: unknown): boolean;
        }
        const g = globalThis as unknown as {
          document: { elementFromPoint(x: number, y: number): unknown };
        };
        const el = rawEl as unknown as ElLike;
        const r = el.getBoundingClientRect();
        const card = el.closest('[class*="card"], section');
        const cr = card ? card.getBoundingClientRect() : null;
        const hit = g.document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          hasCard: card !== null,
          left: r.left,
          right: r.right,
          overflow: el.scrollWidth - el.clientWidth,
          cardLeft: cr ? cr.left : 0,
          cardRight: cr ? cr.right : 0,
          hitSelf: hit === el || el.contains(hit),
        };
      });
      // B11: assert the enclosing card exists so card bounds never silently fall back to [0, 320]
      expect(metrics.hasCard, `${label} must sit inside a card or section`).toBe(true);
      expect(metrics.left, `${label} left >= 20 pt edge band`).toBeGreaterThanOrEqual(19.5);
      expect(metrics.right, `${label} right <= 300 pt edge band`).toBeLessThanOrEqual(300.5);
      expect(metrics.left, `${label} not clipped left by card`).toBeGreaterThanOrEqual(
        metrics.cardLeft - 0.5,
      );
      expect(metrics.right, `${label} not clipped right by card`).toBeLessThanOrEqual(
        metrics.cardRight + 0.5,
      );
      expect(metrics.overflow, `${label} no horizontal text clipping`).toBeLessThanOrEqual(1);
      if (checkNotCovered) {
        expect(metrics.hitSelf, `${label} must not be covered by another element`).toBe(true);
      }
    };

    const setTextScale = async (pct: number): Promise<void> => {
      await page.evaluate((p) => {
        (
          globalThis as unknown as {
            document: { documentElement: { style: { fontSize: string } } };
          }
        ).document.documentElement.style.fontSize = `${String(p)}%`;
      }, pct);
    };

    const shotsDir = path.resolve(process.cwd(), '.shots/Q2c');
    const saveShots = process.env.Q2C_SHOTS === '1';
    if (saveShots) fs.mkdirSync(shotsDir, { recursive: true });

    try {
      // Phase 1 (B4, B5, Q2c R2): InstallCoachMark stays inside viewport (top >= 0), keeps both actions
      // reachable at scrollTop=0 via sticky actions footer, and passes axe + geometry
      for (const pct of [100, 150, 200] as const) {
        await setTextScale(pct);
        for (const scheme of SCHEMES) {
          await setColorScheme(page, scheme);
          await settleTransitions(page);

          const coachMetrics = await coach.evaluate((rawEl) => {
            interface RectLike {
              top: number;
              bottom: number;
              left: number;
              right: number;
            }
            interface ElLike {
              scrollTop: number;
              scrollHeight: number;
              clientHeight: number;
              textContent: string | null;
              getBoundingClientRect(): RectLike;
              querySelector(s: string): ElLike | null;
              querySelectorAll(s: string): ArrayLike<ElLike>;
            }
            const g = globalThis as unknown as { innerHeight: number };
            const el = rawEl as unknown as ElLike;
            el.scrollTop = 0;
            const cr = el.getBoundingClientRect();
            const heading = el.querySelector('h2');
            const closeBtn = el.querySelector('button[aria-label]');
            const buttons = Array.from(el.querySelectorAll('button'));
            const remind = buttons.find((b) => (b.textContent ?? '').includes('Remind later'));
            const dontShow = buttons.find((b) =>
              (b.textContent ?? '').includes("Don't show again"),
            );
            const hr = heading ? heading.getBoundingClientRect() : null;
            const br = closeBtn ? closeBtn.getBoundingClientRect() : null;
            const rr = remind ? remind.getBoundingClientRect() : null;
            const dr = dontShow ? dontShow.getBoundingClientRect() : null;
            return {
              top: cr.top,
              bottom: cr.bottom,
              viewportHeight: g.innerHeight,
              headingVisible: hr !== null && hr.top >= cr.top - 1 && hr.bottom <= cr.bottom + 1,
              closeVisible: br !== null && br.top >= cr.top - 1 && br.bottom <= cr.bottom + 1,
              remindVisible: rr !== null && rr.top >= cr.top - 1 && rr.bottom <= cr.bottom + 1,
              dontShowVisible: dr !== null && dr.top >= cr.top - 1 && dr.bottom <= cr.bottom + 1,
            };
          });
          expect(
            coachMetrics.top,
            `InstallCoachMark (${String(pct)}% ${scheme}) top >= 0`,
          ).toBeGreaterThanOrEqual(0);
          expect(
            coachMetrics.bottom,
            `InstallCoachMark (${String(pct)}% ${scheme}) bottom <= viewport`,
          ).toBeLessThanOrEqual(coachMetrics.viewportHeight + 0.5);
          expect(
            coachMetrics.headingVisible,
            `InstallCoachMark (${String(pct)}% ${scheme}) heading reachable`,
          ).toBe(true);
          expect(
            coachMetrics.closeVisible,
            `InstallCoachMark (${String(pct)}% ${scheme}) Close reachable`,
          ).toBe(true);
          expect(
            coachMetrics.remindVisible,
            `InstallCoachMark (${String(pct)}% ${scheme}) Remind later visible without hidden scroll (R2)`,
          ).toBe(true);
          expect(
            coachMetrics.dontShowVisible,
            `InstallCoachMark (${String(pct)}% ${scheme}) Don't show again visible without hidden scroll (R2)`,
          ).toBe(true);

          if (saveShots && pct >= 150) {
            await page.screenshot({
              path: path.join(shotsDir, `coach-320-${String(pct)}-${scheme}-top.png`),
            });
            await coach.evaluate((rawEl) => {
              const el = rawEl as unknown as { scrollTop: number; scrollHeight: number };
              el.scrollTop = el.scrollHeight;
            });
            await settleTransitions(page);
            await page.screenshot({
              path: path.join(shotsDir, `coach-320-${String(pct)}-${scheme}-bottom.png`),
            });
            await coach.evaluate((rawEl) => {
              const el = rawEl as unknown as { scrollTop: number };
              el.scrollTop = 0;
            });
          }

          if (pct === 100) {
            await expectNoAxeViolations(page);
            await expectGeometryPass(page);
          }

          await assertControlFits(
            dontShowBtn,
            `Don't show again (${String(pct)}% ${scheme})`,
            true,
          );
        }
      }

      // Dismiss InstallCoachMark via "Remind later" before measuring the Settings Sync controls beneath it (B4)
      await setTextScale(100);
      await setColorScheme(page, 'light');
      await settleTransitions(page);
      const remindLaterBtn = coach.getByRole('button', { name: 'Remind later' });
      await remindLaterBtn.scrollIntoViewIfNeeded();
      await remindLaterBtn.click();
      await expect(coach).toHaveCount(0);

      // Phase 2 (B4, B5, B11): Settings Sync controls fit, are uncovered, and pass axe + geometry
      for (const pct of [100, 150, 200] as const) {
        await setTextScale(pct);
        for (const scheme of SCHEMES) {
          await setColorScheme(page, scheme);
          await settleTransitions(page);

          await expect(requestProtBtn).toBeVisible();
          await expect(checkUpdatesBtn).toBeVisible();
          if (pct === 100) {
            await page.evaluate(() => {
              interface ScrollableLike {
                scrollTop: number;
                readonly parentElement: ScrollableLike | null;
              }
              const g = globalThis as unknown as {
                scrollTo(x: number, y: number): void;
                document: { querySelector(s: string): ScrollableLike | null };
              };
              g.scrollTo(0, 0);
              for (let cur = g.document.querySelector('#nen-main'); cur; cur = cur.parentElement) {
                cur.scrollTop = 0;
              }
            });
            await expectNoAxeViolations(page);
            await expectGeometryPass(page);
          }
          await assertControlFits(
            requestProtBtn,
            `Request protection (${String(pct)}% ${scheme})`,
            true,
          );
          await assertControlFits(
            checkUpdatesBtn,
            `Check for updates (${String(pct)}% ${scheme})`,
            true,
          );
        }
      }

      // Phase 3 (Q2c R1): All 9 SegmentedControl groups reachable at 320 pt are strictly 1 row or 1 column
      // (never 2+1), with zero label overflow, >= 44 pt height, intact selected pill, and arrow-key navigation
      const segSections = ['general', 'pencil', 'gestures', 'toolbar'] as const;
      let totalGroupsChecked = 0;
      let checkedStackedArrows = false;
      for (const sec of segSections) {
        await setTextScale(100);
        await setColorScheme(page, 'light');
        await page.goto(`./#/settings/${sec}`);
        await waitForAppReady(page);
        await expect(page.getByTestId(`settings-pane-${sec}`)).toBeVisible();

        for (const pct of [100, 150, 200] as const) {
          await setTextScale(pct);
          for (const scheme of SCHEMES) {
            await setColorScheme(page, scheme);
            await settleTransitions(page);

            const groups = page
              .getByTestId(`settings-pane-${sec}`)
              .locator('[role="radiogroup"][class*="segmented"]');
            await expect(groups.first()).toBeVisible();
            const groupCount = await groups.count();
            expect(
              groupCount,
              `Settings ${sec} should contain SegmentedControl(s)`,
            ).toBeGreaterThan(0);
            if (pct === 100 && scheme === 'light') {
              totalGroupsChecked += groupCount;
            }

            for (let gIdx = 0; gIdx < groupCount; gIdx++) {
              const group = groups.nth(gIdx);
              await group.scrollIntoViewIfNeeded();
              const layout = await group.evaluate((rawGroup) => {
                interface RectLike {
                  top: number;
                  bottom: number;
                  left: number;
                  right: number;
                  height: number;
                }
                interface RadioLike {
                  textContent: string | null;
                  scrollWidth: number;
                  clientWidth: number;
                  getAttribute(name: string): string | null;
                  getBoundingClientRect(): RectLike;
                }
                interface GroupLike {
                  getAttribute(name: string): string | null;
                  getBoundingClientRect(): RectLike;
                  querySelectorAll(sel: string): ArrayLike<RadioLike>;
                }
                const g = rawGroup as unknown as GroupLike;
                const gName = g.getAttribute('aria-label') ?? 'radiogroup';
                const gRect = g.getBoundingClientRect();
                const radios = Array.from(g.querySelectorAll('[role="radio"]'));
                const segs = radios.map((r) => {
                  const rect = r.getBoundingClientRect();
                  return {
                    label: (r.textContent ?? '').trim(),
                    checked: r.getAttribute('aria-checked') === 'true',
                    overflow: r.scrollWidth - r.clientWidth,
                    top: rect.top,
                    bottom: rect.bottom,
                    left: rect.left,
                    right: rect.right,
                    height: rect.height,
                  };
                });
                return {
                  group: gName,
                  stacked: g.getAttribute('data-stacked') === 'true',
                  groupRect: {
                    top: gRect.top,
                    bottom: gRect.bottom,
                    left: gRect.left,
                    right: gRect.right,
                  },
                  segs,
                };
              });

              const tops = layout.segs.map((s) => s.top);
              const lefts = layout.segs.map((s) => s.left);
              const isOneRow = Math.max(...tops) - Math.min(...tops) <= 1.5;
              const isOneColumn = Math.max(...lefts) - Math.min(...lefts) <= 1.5;
              expect(
                isOneRow || isOneColumn,
                `${sec}/${layout.group} (${String(pct)}% ${scheme}) must be strictly 1 row or 1 column`,
              ).toBe(true);

              const checkedSegs = layout.segs.filter((s) => s.checked);
              expect(checkedSegs.length, `${sec}/${layout.group} has 1 selected pill`).toBe(1);
              const activeSeg = checkedSegs[0];
              if (activeSeg) {
                expect(activeSeg.left).toBeGreaterThanOrEqual(layout.groupRect.left - 0.5);
                expect(activeSeg.right).toBeLessThanOrEqual(layout.groupRect.right + 0.5);
                expect(activeSeg.top).toBeGreaterThanOrEqual(layout.groupRect.top - 0.5);
                expect(activeSeg.bottom).toBeLessThanOrEqual(layout.groupRect.bottom + 0.5);
              }

              for (const seg of layout.segs) {
                const desc = `${sec}/${layout.group}/${seg.label} (${String(pct)}% ${scheme})`;
                expect(seg.overflow, `${desc} overflow <= 1 px`).toBeLessThanOrEqual(1);
                expect(seg.height, `${desc} height >= 44 pt`).toBeGreaterThanOrEqual(43.5);
                expect(seg.left, `${desc} left >= 20 pt`).toBeGreaterThanOrEqual(19.5);
                expect(seg.right, `${desc} right <= 300 pt`).toBeLessThanOrEqual(300.5);
              }

              // Arrow-key navigation inside a stacked group (once)
              if (!checkedStackedArrows && layout.stacked && layout.segs.length >= 2) {
                const radios = group.getByRole('radio');
                const initialChecked = group.locator('[role="radio"][aria-checked="true"]').first();
                const initialLabel = (await initialChecked.textContent())?.trim() ?? '';
                await initialChecked.focus();
                await page.keyboard.press('ArrowDown');
                const nextChecked = group.locator('[role="radio"][aria-checked="true"]').first();
                const nextLabel = (await nextChecked.textContent())?.trim() ?? '';
                expect(nextLabel, 'ArrowDown moves selection in stacked group').not.toBe(
                  initialLabel,
                );
                await page.keyboard.press('ArrowUp');
                await expect(radios.filter({ hasText: initialLabel }).first()).toHaveAttribute(
                  'aria-checked',
                  'true',
                );
                checkedStackedArrows = true;
              }
            }

            if (saveShots) {
              await page.screenshot({
                path: path.join(shotsDir, `seg-320-${sec}-${String(pct)}-${scheme}.png`),
              });
            }
          }
        }
      }
      expect(totalGroupsChecked, 'all 9 Settings segmented groups checked at 320 pt').toBe(9);
      expect(checkedStackedArrows, 'arrow-key navigation verified in a stacked group').toBe(true);
    } finally {
      await page.evaluate(() => {
        const g = globalThis as unknown as {
          document: { documentElement: { style: { fontSize: string } } };
        };
        g.document.documentElement.style.fontSize = '';
      });
      await setColorScheme(page, 'light');
      await settleTransitions(page);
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
    const { width } = viewportWidthClass(page);
    const hasTopBarPresets = width >= 744;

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
    if (hasTopBarPresets) {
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

  test('[APP-1][TOOL-1] @layout @slim-only Q2d C1 & C2: clipped SegmentedControl probe adds zero sideways scroll in Export, Paper & Pen sheets and Export Format wraps long words at 320 pt', async ({
    page,
  }) => {
    await openNotebook(page, 2);

    const shotsDir = path.resolve(process.cwd(), '.shots/Q2d');
    const saveShots = process.env.Q2D_SHOTS === '1';
    if (saveShots) fs.mkdirSync(shotsDir, { recursive: true });

    const setTextScale = async (pct: number): Promise<void> => {
      await page.evaluate((p) => {
        (
          globalThis as unknown as {
            document: { documentElement: { style: { fontSize: string } } };
          }
        ).document.documentElement.style.fontSize = `${String(p)}%`;
      }, pct);
      await settleTransitions(page);
    };

    const measureAndPanBody = async (
      dialog: ReturnType<Page['getByRole']>,
    ): Promise<{ overflow: number; scrollLeftAfterPan: number }> => {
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
    };

    try {
      for (const pct of [100, 200] as const) {
        await setTextScale(pct);

        // 1. Export & share sheet (C1: 0 px probe overflow at 100% & 200%; C2: Format wraps long words at 200%)
        await page
          .getByRole('button', { name: /More options/i })
          .first()
          .click();
        await page.getByRole('menuitem', { name: /Share & export/i }).click();
        const exportDlg = page.getByRole('dialog', { name: 'Export & share' });
        await expect(exportDlg).toBeVisible();
        const exportRes = await measureAndPanBody(exportDlg);
        expect(
          exportRes.overflow,
          `Export & share (${String(pct)}%) body overflow <= 1 px`,
        ).toBeLessThanOrEqual(1);
        expect(
          exportRes.scrollLeftAfterPan,
          `Export & share (${String(pct)}%) scrollLeft stays 0 after sideways wheel`,
        ).toBe(0);
        if (saveShots) {
          await page.screenshot({
            path: path.join(shotsDir, `sheet-export-320-${String(pct)}-panned.png`),
          });
        }

        if (pct === 200) {
          // C2: Export "Format" group (stacked) wraps "NotEnoughNotes" cleanly inside its segment & group border
          const formatGroup = exportDlg.getByRole('radiogroup', { name: 'Format' });
          await formatGroup.scrollIntoViewIfNeeded();
          await expect(formatGroup).toBeVisible();
          const formatMetrics = await formatGroup.evaluate((rawGroup) => {
            interface RectLike {
              left: number;
              right: number;
              width: number;
            }
            interface ElLike {
              textContent: string | null;
              scrollWidth: number;
              clientWidth: number;
              getBoundingClientRect(): RectLike;
              querySelector(s: string): ElLike | null;
              querySelectorAll(s: string): ArrayLike<ElLike>;
            }
            const g = rawGroup as unknown as ElLike;
            const gr = g.getBoundingClientRect();
            return Array.from(g.querySelectorAll('[role="radio"]')).map((r) => {
              const rr = r.getBoundingClientRect();
              const span = r.querySelector('span');
              const sr = span ? span.getBoundingClientRect() : rr;
              return {
                label: (r.textContent ?? '').trim(),
                overflow: r.scrollWidth - r.clientWidth,
                spanRight: sr.right,
                radioRight: rr.right,
                groupRight: gr.right,
              };
            });
          });
          for (const seg of formatMetrics) {
            expect(seg.overflow, `Format/${seg.label} overflow <= 1 px`).toBeLessThanOrEqual(1);
            expect(
              seg.spanRight,
              `Format/${seg.label} label stays inside segment`,
            ).toBeLessThanOrEqual(seg.radioRight + 0.5);
            expect(
              seg.radioRight,
              `Format/${seg.label} segment stays inside group border`,
            ).toBeLessThanOrEqual(seg.groupRight + 0.5);
          }
          if (saveShots) {
            await page.screenshot({
              path: path.join(shotsDir, 'export-format-320-200.png'),
            });
          }
        }
        await page.keyboard.press('Escape');
        await expect(exportDlg).toHaveCount(0);

        // 2. Paper & template sheet (C1 + T14j 1a: "Line spacing" stepper shrinks/wraps cleanly; 0 px overflow at 100% & 200%)
        await page
          .getByRole('button', { name: /More options/i })
          .first()
          .click();
        await page.getByRole('menuitem', { name: /Paper & template/i }).click();
        const paperDlg = page.getByRole('dialog', { name: 'Paper & template' });
        await expect(paperDlg).toBeVisible();
        const paperRes = await measureAndPanBody(paperDlg);
        expect(
          paperRes.overflow,
          `Paper & template (${String(pct)}%) body overflow <= 1 px`,
        ).toBeLessThanOrEqual(1);
        expect(
          paperRes.scrollLeftAfterPan,
          `Paper & template (${String(pct)}%) scrollLeft stays 0 after sideways wheel`,
        ).toBe(0);
        if (saveShots) {
          await page.screenshot({
            path: path.join(shotsDir, `sheet-paper-320-${String(pct)}-panned.png`),
          });
        }
        await page.keyboard.press('Escape');
        await expect(paperDlg).toHaveCount(0);

        // 3. Pen options sheet (C1 + T14j 1b/1c + D4): the swatch gaps shrink and "Save custom color" wraps, so nothing
        //    overflows or pans at either text size.
        await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
        const penDlg = page.getByRole('dialog', { name: /Pen/i });
        await expect(penDlg).toBeVisible();
        const penRes = await measureAndPanBody(penDlg);
        expect(
          penRes.overflow,
          `Pen options (${String(pct)}%) body overflow <= 1 px`,
        ).toBeLessThanOrEqual(1);
        expect(penRes.scrollLeftAfterPan, `Pen options (${String(pct)}%) scrollLeft stays 0`).toBe(
          0,
        );
        if (saveShots) {
          await page.screenshot({
            path: path.join(shotsDir, `sheet-pen-320-${String(pct)}-panned.png`),
          });
        }

        if (pct === 200) {
          // D4 + T14j 1c: Custom color tab at 200% must also have zero horizontal overflow
          await penDlg.getByRole('tab', { name: /Custom/i }).click();
          await settleTransitions(page);
          const customPenRes = await measureAndPanBody(penDlg);
          expect(
            customPenRes.overflow,
            'Pen options Custom (200%) body overflow <= 1 px',
          ).toBeLessThanOrEqual(1);
          expect(
            customPenRes.scrollLeftAfterPan,
            'Pen options Custom (200%) scrollLeft stays 0 after sideways wheel',
          ).toBe(0);
        }
        await page.keyboard.press('Escape');
        await expect(penDlg).toHaveCount(0);
      }
    } finally {
      await setTextScale(100);
      await page.evaluate(() => {
        (
          globalThis as unknown as {
            document: { documentElement: { style: { fontSize: string } } };
          }
        ).document.documentElement.style.fontSize = '';
      });
    }
  });
});
