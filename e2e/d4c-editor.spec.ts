import { installAudioTestMedia } from './support/audio.ts';
import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { pointer } from './support/pointer.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { waitForAnimations } from './support/settle.ts';
import { insertBoxAt, selectTextTool } from './support/text.ts';
import { expect, test, type Locator, type Page } from './support/test.ts';

interface ComputedStyleLike {
  readonly borderRadius: string;
  readonly backgroundColor: string;
  readonly backgroundImage: string;
  readonly backdropFilter: string;
  readonly borderTopWidth: string;
  readonly borderTopStyle: string;
  readonly borderTopColor: string;
  readonly boxShadow: string;
  readonly outlineOffset: string;
  readonly outlineStyle: string;
  readonly outlineWidth: string;
  readonly outlineColor: string;
}

interface DomElementLike {
  readonly parentElement: DomElementLike | null;
  readonly className: string;
  readonly scrollWidth: number;
  readonly clientWidth: number;
  matches(selector: string): boolean;
  querySelector(selector: string): DomElementLike | null;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  dispatchEvent(ev: unknown): boolean;
}

interface StyleGlobals {
  getComputedStyle(el: unknown): ComputedStyleLike;
}

const DOCK_POSITIONS = ['Top', 'Bottom', 'Left', 'Right'] as const;
const SCHEMES = ['light', 'dark'] as const;

/**
 * Approved D4 direction 3 ("tldraw-ink-lavender") token values from src/design/tokens.css:
 * - glassBg:          --glass-bg (--glass-rt-bg)
 * - glassHcBg:        --glass-hc-bg
 * - glassHcBorder:    --glass-hc-border
 * - accentSolid:      --accent-solid (--focus-ring)
 * - accentSolidHover: --accent-solid-hover
 * - focusHalo:        --focus-halo
 * - iconOnAccent:     --icon-on-accent
 * - iconPrimary:      --icon-primary
 * - iconAccentActive: --icon-accent-active
 * - bgSelected:       --bg-selected
 * - borderAccent:     --border-accent
 * - textAccent:       --text-accent
 * - borderControl:    --border-control
 */
const EXPECTED = {
  light: {
    glassBg: 'rgb(252, 252, 252)',
    glassHcBg: 'rgb(255, 255, 255)',
    glassHcBorder: 'rgb(17, 17, 20)',
    accentSolid: 'rgb(113, 81, 184)',
    accentSolidHover: 'rgb(94, 64, 163)',
    focusHalo: 'rgba(113, 81, 184, 0.2)',
    iconOnAccent: 'rgb(255, 255, 255)',
    iconPrimary: 'rgb(35, 37, 41)',
    iconAccentActive: 'rgb(113, 81, 184)',
    bgSelected: 'rgb(235, 228, 250)',
    borderAccent: 'rgb(147, 115, 209)',
    textAccent: 'rgb(113, 81, 184)',
    borderControl: 'rgb(132, 138, 147)',
  },
  dark: {
    glassBg: 'rgb(32, 32, 37)',
    glassHcBg: 'rgb(16, 16, 17)',
    glassHcBorder: 'rgb(244, 244, 246)',
    accentSolid: 'rgb(188, 165, 242)',
    accentSolidHover: 'rgb(206, 188, 250)',
    focusHalo: 'rgba(188, 165, 242, 0.25)',
    iconOnAccent: 'rgb(16, 16, 17)',
    iconPrimary: 'rgb(236, 238, 242)',
    iconAccentActive: 'rgb(212, 196, 250)',
    bgSelected: 'rgb(46, 35, 74)',
    borderAccent: 'rgb(188, 165, 242)',
    textAccent: 'rgb(188, 165, 242)',
    borderControl: 'rgb(116, 120, 133)',
  },
} as const;

async function tipsOff(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const g = globalThis as unknown as {
      __nen?: {
        services?: {
          services?: { device?: { set(key: string, value: unknown): Promise<void> } };
        };
      };
    };
    await g.__nen?.services?.services?.device?.set('tips.enabled', false);
  });
}

async function dockToolbar(page: Page, edge: (typeof DOCK_POSITIONS)[number]): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Toolbar dock' }).click();
  const dialog = page.getByRole('dialog', { name: 'Toolbar dock' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: edge, exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await settleTransitions(page);
}

/**
 * Reaches the Pen tool button inside the Writing tools toolbar using keyboard navigation only
 * (Tab into the toolbar's roving tab stop, then ArrowLeft/ArrowRight if needed) so `:focus-visible` engages.
 */
async function focusPenByKeyboard(page: Page): Promise<void> {
  await page.mouse.move(10, 10);
  // Start from the document root so Tab walks into the toolbar from outside
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { activeElement?: { blur?(): void } | null };
    };
    g.document.activeElement?.blur?.();
  });

  const isInToolbar = (): Promise<boolean> =>
    page.evaluate(() => {
      const g = globalThis as unknown as {
        document: {
          activeElement: { closest?(sel: string): unknown } | null;
        };
      };
      return Boolean(g.document.activeElement?.closest?.('[aria-label="Writing tools"]'));
    });

  const isPenFocused = (): Promise<boolean> =>
    page.evaluate(() => {
      const g = globalThis as unknown as {
        document: {
          activeElement: { getAttribute?(name: string): string | null } | null;
        };
      };
      return g.document.activeElement?.getAttribute?.('aria-label') === 'Pen';
    });

  for (let i = 0; i < 20; i += 1) {
    if (await isInToolbar()) break;
    await page.keyboard.press('Tab');
  }
  expect(await isInToolbar(), 'Tab reached the Writing tools toolbar').toBe(true);

  for (let i = 0; i < 12; i += 1) {
    if (await isPenFocused()) break;
    await page.keyboard.press('ArrowLeft');
  }
  for (let i = 0; i < 12; i += 1) {
    if (await isPenFocused()) break;
    await page.keyboard.press('ArrowRight');
  }
  expect(await isPenFocused(), 'Keyboard navigation focused Pen').toBe(true);
}

async function readFocusRing(locator: Locator): Promise<{
  focusVisible: boolean;
  outlineOffset: string;
  outlineStyle: string;
  outlineWidth: string;
  outlineColor: string;
  boxShadow: string;
}> {
  return locator.evaluate((el) => {
    const g = globalThis as unknown as StyleGlobals;
    const dom = el as unknown as DomElementLike;
    const st = g.getComputedStyle(el);
    return {
      focusVisible: dom.matches(':focus-visible'),
      outlineOffset: st.outlineOffset,
      outlineStyle: st.outlineStyle,
      outlineWidth: st.outlineWidth,
      outlineColor: st.outlineColor,
      boxShadow: st.boxShadow,
    };
  });
}

async function readPanelStyle(locator: Locator): Promise<{
  borderRadius: string;
  backgroundColor: string;
  backdropFilter: string;
  borderTopWidth: string;
  borderTopStyle: string;
}> {
  return locator.evaluate((el) => {
    const g = globalThis as unknown as StyleGlobals;
    const st = g.getComputedStyle(el);
    return {
      borderRadius: st.borderRadius,
      backgroundColor: st.backgroundColor,
      backdropFilter: st.backdropFilter,
      borderTopWidth: st.borderTopWidth,
      borderTopStyle: st.borderTopStyle,
    };
  });
}

async function drawAndSelectStroke(page: Page): Promise<void> {
  const vp = await page.locator('.viewport').boundingBox();
  if (!vp) throw new Error('Missing editor viewport');
  const cx = Math.round(vp.x + vp.width / 2);
  const cy = Math.round(vp.y + vp.height * 0.55);
  await pointer(page, 'pen', 91).path([
    { x: cx - 70, y: cy - 10 },
    { x: cx, y: cy + 8 },
    { x: cx + 70, y: cy - 6 },
  ]);
  await expect.poll(() => strokeCount(page)).toBeGreaterThanOrEqual(1);
  expect(await invokeAction(page, 'tool.select:lasso')).toBe(true);
  await pointer(page, 'pen', 92).path([
    { x: cx - 120, y: cy - 50 },
    { x: cx + 120, y: cy - 50 },
    { x: cx + 120, y: cy + 50 },
    { x: cx - 120, y: cy + 50 },
    { x: cx - 120, y: cy - 48 },
  ]);
  await expect
    .poll(async () => (await selectionSnapshot(page)).strokeIds.length)
    .toBeGreaterThan(0);
  const selBar = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
  await expect(selBar).toBeVisible();
  await expect(selBar).toHaveCSS('opacity', '1');
  await settleTransitions(page);
}

test('[TOOL-1] islands are 10px with 8px icon buttons in every dock position in light and dark', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const exp = EXPECTED[scheme];

    for (const edge of DOCK_POSITIONS) {
      await dockToolbar(page, edge);

      const capsule = page.getByRole('toolbar', { name: 'Writing tools', exact: true });
      await expect(capsule).toBeVisible();
      const capStyle = await readPanelStyle(capsule);
      expect(capStyle.borderRadius, `${scheme} ${edge} capsule radius`).toBe('10px');
      expect(capStyle.backgroundColor, `${scheme} ${edge} capsule bg`).toBe(exp.glassBg);
      expect(capStyle.backdropFilter, `${scheme} ${edge} capsule backdrop`).toBe('none');
      expect(capStyle.borderTopWidth, `${scheme} ${edge} capsule hairline`).toBe('1px');

      const backBtn = page.getByRole('button', { name: 'Back to Library', exact: true });
      const moreBtn = page.getByRole('button', { name: 'More options', exact: true });
      const penBtn = capsule.getByRole('button', { name: 'Pen', exact: true });
      const hlBtn = capsule.getByRole('button', { name: 'Highlighter', exact: true });

      for (const [label, btn] of [
        ['Back to Library', backBtn],
        ['More options', moreBtn],
        ['Pen', penBtn],
        ['Highlighter', hlBtn],
      ] as const) {
        await expect(btn).toBeVisible();
        await expect(btn, `${scheme} ${edge} ${label} radius`).toHaveCSS('border-radius', '8px');
        const box = await btn.boundingBox();
        expect(box?.width ?? 0, `${scheme} ${edge} ${label} width`).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0, `${scheme} ${edge} ${label} height`).toBeGreaterThanOrEqual(44);
      }

      // Check DocumentPill and utility pill islands also compute 10px
      const backIslandRadius = await backBtn.evaluate((el) => {
        const g = globalThis as unknown as StyleGlobals;
        const parent = (el as unknown as DomElementLike).parentElement;
        return parent ? g.getComputedStyle(parent).borderRadius : '';
      });
      const moreIslandRadius = await moreBtn.evaluate((el) => {
        const g = globalThis as unknown as StyleGlobals;
        const parent = (el as unknown as DomElementLike).parentElement;
        return parent ? g.getComputedStyle(parent).borderRadius : '';
      });
      expect(backIslandRadius, `${scheme} ${edge} left island`).toBe('10px');
      expect(moreIslandRadius, `${scheme} ${edge} right island`).toBe('10px');
    }

    // Return to Top dock, then drag the capsule background > 24pt to inspect .dockDropZone radii
    await dockToolbar(page, 'Top');
    const dropRadii = await page.evaluate(() => {
      const g = globalThis as unknown as StyleGlobals & {
        PointerEvent: new (type: string, init: Record<string, unknown>) => unknown;
        document: {
          querySelector(s: string): DomElementLike | null;
          querySelectorAll(s: string): Iterable<DomElementLike>;
        };
      };
      const bar = g.document.querySelector('[role="toolbar"][aria-label="Writing tools"]');
      if (!bar) throw new Error('missing toolbar');
      const r = bar.getBoundingClientRect();
      const startX = r.left + 2;
      const startY = r.top + 2;
      const mk = (x: number, y: number, buttons: number) => ({
        bubbles: true,
        cancelable: true,
        pointerId: 44,
        pointerType: 'touch',
        button: 0,
        buttons,
        clientX: x,
        clientY: y,
        isPrimary: true,
      });
      bar.dispatchEvent(new g.PointerEvent('pointerdown', mk(startX, startY, 1)));
      bar.dispatchEvent(new g.PointerEvent('pointermove', mk(startX, startY + 60, 1)));
      return { startX, startY };
    });
    const zones = page.locator('[class*="dockDropZone"]:not([class*="dockDropZones"])');
    await expect(zones).toHaveCount(4);
    for (let i = 0; i < 4; i += 1) {
      await expect(zones.nth(i), `${scheme} dropZone ${String(i)}`).toHaveCSS(
        'border-radius',
        '10px',
      );
    }
    await page.evaluate(({ startX, startY }) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init: Record<string, unknown>) => unknown;
        document: { querySelector(s: string): DomElementLike | null };
      };
      const bar = g.document.querySelector('[role="toolbar"][aria-label="Writing tools"]');
      bar?.dispatchEvent(
        new g.PointerEvent('pointercancel', {
          bubbles: true,
          cancelable: true,
          pointerId: 44,
          pointerType: 'touch',
          button: 0,
          buttons: 0,
          clientX: startX,
          clientY: startY + 60,
          isPrimary: true,
        }),
      );
    }, dropRadii);
    await expect(zones).toHaveCount(0);

    // Compact width (320x800): unified .islandCompact computes 10px and buttons 8px
    await page.setViewportSize({ width: 320, height: 800 });
    await settleTransitions(page);
    const compactCapsule = page.getByRole('toolbar', { name: 'Writing tools', exact: true });
    await expect(compactCapsule).toBeVisible();
    const compactSt = await readPanelStyle(compactCapsule);
    expect(compactSt.borderRadius, `${scheme} 320 compact island radius`).toBe('10px');
    expect(compactSt.backgroundColor, `${scheme} 320 compact island bg`).toBe(exp.glassBg);
    expect(compactSt.backdropFilter, `${scheme} 320 compact island backdrop`).toBe('none');
    await expect(
      compactCapsule.getByRole('button', { name: 'Pen', exact: true }),
      `${scheme} 320 Pen radius`,
    ).toHaveCSS('border-radius', '8px');
    await page.setViewportSize({ width: 1180, height: 820 });
  }
});

test('[TOOL-1] the active tool is a solid accent tile with the on-accent icon in light and dark', async ({
  page,
}, testInfo) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  const capsule = page.getByRole('toolbar', { name: 'Writing tools', exact: true });
  const penBtn = capsule.getByRole('button', { name: 'Pen', exact: true });
  const hlBtn = capsule.getByRole('button', { name: 'Highlighter', exact: true });

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const exp = EXPECTED[scheme];

    await expect(penBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(penBtn).toHaveCSS('background-color', exp.accentSolid);
    await expect(penBtn).toHaveCSS('color', exp.iconOnAccent);
    await expect(penBtn).toHaveCSS('border-radius', '8px');

    // Ink bar carries the on-accent ring so lavender ink stays visible on the tile
    const inkBarShadow = await penBtn.evaluate((el) => {
      const g = globalThis as unknown as StyleGlobals;
      const bar = (el as unknown as DomElementLike).querySelector('span[aria-hidden="true"]');
      return bar ? g.getComputedStyle(bar).boxShadow : '';
    });
    expect(inkBarShadow, `${scheme} ink bar ring`).toContain(exp.iconOnAccent);

    // Unselected tool stays transparent with primary icon colour
    await expect(hlBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(hlBtn).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(hlBtn).toHaveCSS('color', exp.iconPrimary);

    // Hover keeps solid accent hover fill (never repaints with --bg-hover)
    await penBtn.hover();
    await settleTransitions(page);
    await expect(penBtn).toHaveCSS('background-color', exp.accentSolidHover);
    await expect(penBtn).toHaveCSS('color', exp.iconOnAccent);
    await page.mouse.move(10, 10);

    // Reach Pen by keyboard only (Tab into toolbar + arrows) and verify the real focus ring
    await focusPenByKeyboard(page);
    const ring = await readFocusRing(penBtn);
    expect(ring.focusVisible, `${scheme} :focus-visible`).toBe(true);
    expect(ring.outlineOffset, `${scheme} focus outline-offset`).toBe('2px');
    expect(ring.outlineStyle, `${scheme} focus outline-style`).toBe('solid');
    expect(
      Number.parseFloat(ring.outlineWidth),
      `${scheme} focus outline-width`,
    ).toBeGreaterThanOrEqual(2);
    expect(ring.outlineColor, `${scheme} focus outline-color`).toBe(exp.accentSolid);
    expect(ring.boxShadow, `${scheme} focus halo`).toContain(exp.focusHalo);

    // Pressed state without hover: hold Space on the keyboard-focused Pen (and CDP :active on Chromium)
    if (testInfo.project.name.startsWith('chromium')) {
      const cdp = await page.context().newCDPSession(page);
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: '[aria-label="Writing tools"] button[aria-label="Pen"]',
      });
      await cdp.send('CSS.enable');
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] });
      await settleTransitions(page);
      await expect(penBtn, `${scheme} pressed tile fill`).toHaveCSS(
        'background-color',
        exp.accentSolidHover,
      );
      await expect(penBtn, `${scheme} pressed tile icon`).toHaveCSS('color', exp.iconOnAccent);
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
      await cdp.detach();
    } else {
      await page.keyboard.down('Space');
      await settleTransitions(page);
      await expect(penBtn, `${scheme} Space-pressed tile fill`).toHaveCSS(
        'background-color',
        exp.accentSolidHover,
      );
      await expect(penBtn, `${scheme} Space-pressed tile icon`).toHaveCSS(
        'color',
        exp.iconOnAccent,
      );
      await page.keyboard.up('Space');
      await page.keyboard.press('Escape');
    }
  }
});

test('[TOOL-1] pressed non-tool toggles keep selected tint without the solid tool tile', async ({
  page,
}) => {
  await installAudioTestMedia(page);
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);
  await tipsOff(page);

  const penBtn = page
    .getByRole('toolbar', { name: 'Writing tools', exact: true })
    .getByRole('button', { name: 'Pen', exact: true });
  const recordBtn = page.getByRole('button', { name: 'Record audio', exact: true }).first();
  await expect(recordBtn).toBeVisible();
  await recordBtn.click();
  await expect(recordBtn).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(10, 10);

  // At 1180x820: Pen has the solid tile, pressed Record keeps .selected tint without .toolSelected
  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const exp = EXPECTED[scheme];

    await expect(penBtn).toHaveCSS('background-color', exp.accentSolid);
    await expect(penBtn).toHaveCSS('color', exp.iconOnAccent);
    const penCls = await penBtn.evaluate((el) => (el as unknown as DomElementLike).className);
    expect(penCls).toContain('toolSelected');

    await expect(recordBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(recordBtn, `${scheme} 1180 Record tint`).toHaveCSS(
      'background-color',
      exp.bgSelected,
    );
    await expect(recordBtn, `${scheme} 1180 Record icon`).toHaveCSS('color', exp.iconAccentActive);
    await expect(recordBtn, `${scheme} 1180 Record border`).toHaveCSS(
      'border-top-color',
      exp.borderAccent,
    );
    const recCls = await recordBtn.evaluate((el) => (el as unknown as DomElementLike).className);
    expect(recCls, `${scheme} 1180 Record has .selected`).toContain('selected');
    expect(recCls, `${scheme} 1180 Record has no .toolSelected`).not.toContain('toolSelected');
  }

  // At 1366x1024: Open navigator button is also on-bar; press it so both Record and Navigator are pressed
  await page.setViewportSize({ width: 1366, height: 1024 });
  const navBtn = page.getByRole('button', { name: 'Open navigator', exact: true }).first();
  await expect(navBtn).toBeVisible();
  await navBtn.click();
  await expect(navBtn).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(10, 10);

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const exp = EXPECTED[scheme];

    await expect(penBtn).toHaveCSS('background-color', exp.accentSolid);
    await expect(recordBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(recordBtn, `${scheme} 1366 Record tint`).toHaveCSS(
      'background-color',
      exp.bgSelected,
    );
    await expect(navBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(navBtn, `${scheme} 1366 Navigator tint`).toHaveCSS(
      'background-color',
      exp.bgSelected,
    );
    await expect(navBtn, `${scheme} 1366 Navigator icon`).toHaveCSS('color', exp.iconAccentActive);
    const navCls = await navBtn.evaluate((el) => (el as unknown as DomElementLike).className);
    expect(navCls, `${scheme} 1366 Navigator has .selected`).toContain('selected');
    expect(navCls, `${scheme} 1366 Navigator has no .toolSelected`).not.toContain('toolSelected');
  }

  await page.keyboard.press('Escape');
});

test('[TOOL-1] high contrast and reduced transparency keep the tile and islands legible', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  const capsule = page.getByRole('toolbar', { name: 'Writing tools', exact: true });
  const penBtn = capsule.getByRole('button', { name: 'Pen', exact: true });

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const exp = EXPECTED[scheme];

    // Reduced transparency: note that --glass-rt-bg equals --glass-bg in D4a, so this verifies the
    // token wiring and can distinguish RT on from off only once Q2 gives RT its own values.
    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { setAttribute(k: string, v: string): void } };
      };
      g.document.documentElement.setAttribute('data-reduce-transparency', 'true');
    });
    await settleTransitions(page);
    await expect(capsule).toHaveCSS('background-color', exp.glassBg);
    await expect(capsule).toHaveCSS('backdrop-filter', 'none');
    await expect(penBtn).toHaveCSS('background-color', exp.accentSolid);
    await expect(penBtn).toHaveCSS('color', exp.iconOnAccent);

    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { removeAttribute(k: string): void } };
      };
      g.document.documentElement.removeAttribute('data-reduce-transparency');
    });

    // High contrast via root attribute
    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { setAttribute(k: string, v: string): void } };
      };
      g.document.documentElement.setAttribute('data-contrast', 'more');
    });
    await settleTransitions(page);
    await expect(capsule).toHaveCSS('background-color', exp.glassHcBg);
    await expect(capsule).toHaveCSS('border-top-width', '2px');
    await expect(capsule).toHaveCSS('border-top-color', exp.glassHcBorder);
    await expect(penBtn).toHaveCSS('background-color', exp.accentSolid);
    await expect(penBtn).toHaveCSS('color', exp.iconOnAccent);
    await expect(penBtn).toHaveCSS('border-top-width', '2px');
    await expect(penBtn).toHaveCSS('border-top-color', exp.glassHcBorder);
    await focusPenByKeyboard(page);
    expect((await readFocusRing(penBtn)).outlineOffset, `${scheme} HC attr focus offset`).toBe(
      '2px',
    );

    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { removeAttribute(k: string): void } };
      };
      g.document.documentElement.removeAttribute('data-contrast');
    });

    // High contrast via @media (prefers-contrast: more) — the branch iPadOS runs
    await page.emulateMedia({ contrast: 'more' });
    await settleTransitions(page);
    await expect(capsule, `${scheme} HC media capsule bg`).toHaveCSS(
      'background-color',
      exp.glassHcBg,
    );
    await expect(capsule, `${scheme} HC media capsule border width`).toHaveCSS(
      'border-top-width',
      '2px',
    );
    await expect(capsule, `${scheme} HC media capsule border color`).toHaveCSS(
      'border-top-color',
      exp.glassHcBorder,
    );
    await expect(penBtn, `${scheme} HC media tile fill`).toHaveCSS(
      'background-color',
      exp.accentSolid,
    );
    await expect(penBtn, `${scheme} HC media tile icon`).toHaveCSS('color', exp.iconOnAccent);
    await expect(penBtn, `${scheme} HC media tile border width`).toHaveCSS(
      'border-top-width',
      '2px',
    );
    await expect(penBtn, `${scheme} HC media tile border color`).toHaveCSS(
      'border-top-color',
      exp.glassHcBorder,
    );
    await focusPenByKeyboard(page);
    expect((await readFocusRing(penBtn)).outlineOffset, `${scheme} HC media focus offset`).toBe(
      '2px',
    );
    await page.emulateMedia({ contrast: 'no-preference' });
  }
});

test('[TOOL-2] pills, swatches, preset slots, the Focus puck and the page indicator stay round', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);

    // Page indicator pill
    const pagePill = page.getByRole('button', { name: /1 of 1, page navigator/i });
    await expect(pagePill).toBeVisible();
    await expect(pagePill, `${scheme} page pill`).toHaveCSS('border-radius', '9999px');

    // Preset add slot
    const addPreset = page.getByRole('button', { name: /Save current pen as preset/i });
    await expect(addPreset).toBeVisible();
    await expect(addPreset, `${scheme} preset add slot`).toHaveCSS('border-radius', '9999px');

    // Color swatch dot inside Pen options (also verify Pen options popover is opaque 10px)
    const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
    await penBtn.click();
    const penDialog = page.getByRole('dialog', { name: 'Pen options' });
    await expect(penDialog).toBeVisible();
    const penSt = await readPanelStyle(penDialog);
    expect(penSt.borderRadius, `${scheme} Pen options radius`).toBe('10px');
    expect(penSt.backgroundColor, `${scheme} Pen options bg`).toBe(EXPECTED[scheme].glassBg);
    expect(penSt.backdropFilter, `${scheme} Pen options backdrop`).toBe('none');
    expect(penSt.borderTopWidth, `${scheme} Pen options hairline`).toBe('1px');

    const firstSwatch = penDialog.getByRole('radio', { name: 'Obsidian' });
    await expect(firstSwatch, `${scheme} swatch`).toHaveCSS('border-radius', '9999px');
    await page.keyboard.press('Escape');
    await expect(penDialog).toHaveCount(0);

    // Focus mode puck
    await page.getByRole('button', { name: 'Focus mode', exact: true }).click();
    const puck = page.getByTestId('nen-focus-puck');
    await expect(puck).toBeVisible();
    await expect(puck, `${scheme} focus puck`).toHaveCSS('border-radius', '9999px');
    await puck.click();
  }
});

test('[TOOL-3] the radial palette halo draws its hairline border', async ({ page }) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);

    await page.keyboard.press('r');
    const radialMenu = page.getByRole('menu', { name: /Radial/i });
    await expect(radialMenu).toBeVisible();
    await waitForAnimations(page);

    const halo = radialMenu.locator('..');
    const haloStyle = await readPanelStyle(halo);
    expect(haloStyle.borderRadius, `${scheme} halo radius`).toBe('9999px');
    expect(haloStyle.borderTopWidth, `${scheme} halo hairline`).toBe('1px');
    expect(haloStyle.borderTopStyle, `${scheme} halo border style`).toBe('solid');
    expect(haloStyle.backgroundColor, `${scheme} halo bg`).toBe(EXPECTED[scheme].glassBg);
    expect(haloStyle.backdropFilter, `${scheme} halo backdrop`).toBe('none');

    const firstSlot = radialMenu.getByRole('menuitem').first();
    await expect(firstSlot, `${scheme} radial slot`).toHaveCSS('border-radius', '9999px');

    await page.keyboard.press('Escape');
    await expect(radialMenu).toHaveCount(0);
  }
});

test('[TOOL-2] custom colour square computes a gradient in light and dark', async ({ page }) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  const dialog = page.getByRole('dialog', { name: 'Pen options' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('tab', { name: 'Custom' }).click();

  const square = dialog.getByRole('group', { name: 'Lightness and chroma' });
  const hexInput = dialog.getByRole('textbox', { name: /Hex/i });
  await expect(square).toBeVisible();
  await expect(hexInput).toBeVisible();

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const bgImage = await square.evaluate((el) => {
      const g = globalThis as unknown as StyleGlobals;
      return g.getComputedStyle(el).backgroundImage;
    });
    expect(bgImage, `${scheme} color square background-image`).not.toBe('none');
    expect(bgImage, `${scheme} color square gradient`).toContain('linear-gradient');
    await expect(hexInput, `${scheme} hexInput border-control`).toHaveCSS(
      'border-top-color',
      EXPECTED[scheme].borderControl,
    );

    // Issue 11: two-tone colour-square thumb reads against any colour on the square
    const thumbStyle = await square.evaluate((el) => {
      const g = globalThis as unknown as StyleGlobals;
      const thumb = (el as unknown as DomElementLike).querySelector('span');
      if (!thumb) return null;
      const st = g.getComputedStyle(thumb);
      return {
        borderTopColor: st.borderTopColor,
        borderTopWidth: st.borderTopWidth,
        boxShadow: st.boxShadow,
      };
    });
    expect(thumbStyle, `${scheme} colorSquareThumb exists`).not.toBeNull();
    expect(thumbStyle?.borderTopWidth, `${scheme} thumb inner ring width`).toBe('2px');
    expect(thumbStyle?.borderTopColor, `${scheme} thumb white inner ring`).toBe(
      'rgb(255, 255, 255)',
    );
    expect(thumbStyle?.boxShadow, `${scheme} thumb dark outer ring`).toContain('rgb(0, 0, 0)');
  }

  // Nit 16: hex field shows "#191820" whole without clipping or horizontal popover overflow at 1180 and 320
  for (const vp of [
    { width: 1180, height: 820 },
    { width: 320, height: 800 },
  ] as const) {
    await page.setViewportSize(vp);
    await settleTransitions(page);
    const openDialog = page.getByRole('dialog', { name: 'Pen options' });
    await expect(openDialog).toBeVisible();
    const customTab = openDialog.getByRole('tab', { name: 'Custom' });
    if ((await customTab.getAttribute('aria-selected')) !== 'true') {
      await customTab.click();
    }
    const hex = openDialog.getByRole('textbox', { name: /Hex/i });
    await expect(hex).toBeVisible();
    const hexOverflow = await hex.evaluate((el) => {
      const dom = el as unknown as DomElementLike;
      return { scrollWidth: dom.scrollWidth, clientWidth: dom.clientWidth };
    });
    expect(
      hexOverflow.scrollWidth,
      `${String(vp.width)} hexInput does not clip`,
    ).toBeLessThanOrEqual(hexOverflow.clientWidth);

    const dialogOverflow = await openDialog.evaluate((el) => {
      const dom = el as unknown as DomElementLike;
      return { scrollWidth: dom.scrollWidth, clientWidth: dom.clientWidth };
    });
    expect(
      dialogOverflow.scrollWidth,
      `${String(vp.width)} colour popover has no horizontal overflow`,
    ).toBeLessThanOrEqual(dialogOverflow.clientWidth);
  }
});

test('[TXT-1] the text format bar is an opaque 10px panel in light and dark', async ({ page }) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 220, 220);
  await page.keyboard.type('D4c format bar');

  const formatBar = page.getByRole('region', { name: 'Text formatting', exact: true });
  await expect(formatBar).toBeVisible();

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const st = await readPanelStyle(formatBar);
    expect(st.borderRadius, `${scheme} formatBar radius`).toBe('10px');
    expect(st.backgroundColor, `${scheme} formatBar bg`).toBe(EXPECTED[scheme].glassBg);
    expect(st.backdropFilter, `${scheme} formatBar backdrop`).toBe('none');
    expect(st.borderTopWidth, `${scheme} formatBar hairline`).toBe('1px');
  }
});

test('[SEL-1] selection bar, recolor palette, context menu and lasso options are opaque 10px panels', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const exp = EXPECTED[scheme];

    // Editor More menu (Issue 8)
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    const editorMore = page
      .getByRole('menu', { name: 'More options', exact: true })
      .locator('xpath=..');
    await expect(editorMore).toBeVisible();
    const editorMoreSt = await readPanelStyle(editorMore);
    expect(editorMoreSt.borderRadius, `${scheme} editor More radius`).toBe('10px');
    expect(editorMoreSt.backgroundColor, `${scheme} editor More bg`).toBe(exp.glassBg);
    expect(editorMoreSt.backdropFilter, `${scheme} editor More backdrop`).toBe('none');
    await page.keyboard.press('Escape');
    await expect(editorMore).toHaveCount(0);

    // Pen options popover (Issue 8)
    const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
    await penBtn.click();
    if ((await page.getByRole('dialog', { name: 'Pen options' }).count()) === 0) {
      await penBtn.click();
    }
    const penDialog = page.getByRole('dialog', { name: 'Pen options' });
    await expect(penDialog).toBeVisible();
    const penDlgSt = await readPanelStyle(penDialog);
    expect(penDlgSt.borderRadius, `${scheme} Pen options radius`).toBe('10px');
    expect(penDlgSt.backgroundColor, `${scheme} Pen options bg`).toBe(exp.glassBg);
    expect(penDlgSt.backdropFilter, `${scheme} Pen options backdrop`).toBe('none');
    await page.keyboard.press('Escape');
    await expect(penDialog).toHaveCount(0);

    await drawAndSelectStroke(page);

    const selBar = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
    const barSt = await readPanelStyle(selBar);
    expect(barSt.borderRadius, `${scheme} selection bar radius`).toBe('10px');
    expect(barSt.backgroundColor, `${scheme} selection bar bg`).toBe(exp.glassBg);
    expect(barSt.backdropFilter, `${scheme} selection bar backdrop`).toBe('none');

    // Recolor palette
    await selBar.getByRole('button', { name: 'Recolor', exact: true }).click();
    const recolorGroup = page.getByRole('group', { name: 'Recolor', exact: true });
    await expect(recolorGroup).toBeVisible();
    const palSt = await readPanelStyle(recolorGroup);
    expect(palSt.borderRadius, `${scheme} recolor palette radius`).toBe('10px');
    expect(palSt.backgroundColor, `${scheme} recolor palette bg`).toBe(exp.glassBg);
    expect(palSt.backdropFilter, `${scheme} recolor palette backdrop`).toBe('none');
    await page.keyboard.press('Escape');

    // Selection More menu
    await selBar.getByRole('button', { name: 'More selection actions', exact: true }).click();
    const moreRegion = page
      .getByRole('menu', { name: 'More selection actions', exact: true })
      .locator('xpath=..');
    await expect(moreRegion).toBeVisible();
    const moreSt = await readPanelStyle(moreRegion);
    expect(moreSt.borderRadius, `${scheme} selection More radius`).toBe('10px');
    expect(moreSt.backgroundColor, `${scheme} selection More bg`).toBe(exp.glassBg);
    expect(moreSt.backdropFilter, `${scheme} selection More backdrop`).toBe('none');
    await page.keyboard.press('Escape');

    // Lasso options popover (clear selection first, then tap already-selected Lasso tool)
    await page.keyboard.press('Escape');
    const lassoBtn = page.getByRole('button', { name: 'Lasso', exact: true }).first();
    await lassoBtn.click();
    const lassoDialog = page.getByRole('dialog', { name: 'Tool options' });
    await expect(lassoDialog).toBeVisible();
    const lassoSt = await readPanelStyle(lassoDialog);
    expect(lassoSt.borderRadius, `${scheme} lasso options radius`).toBe('10px');
    expect(lassoSt.backgroundColor, `${scheme} lasso options bg`).toBe(exp.glassBg);
    expect(lassoSt.backdropFilter, `${scheme} lasso options backdrop`).toBe('none');
    await page.keyboard.press('Escape');

    // Canvas context menu via menu.context action
    const vp = await page.locator('.viewport').boundingBox();
    if (!vp) throw new Error('Missing editor viewport');
    const at = { x: Math.round(vp.x + vp.width * 0.55), y: Math.round(vp.y + vp.height * 0.3) };
    expect(await invokeAction(page, 'menu.context', undefined, 'menu', at)).toBe(true);
    const canvasMenuPanel = page
      .getByRole('menu', { name: 'Canvas menu', exact: true })
      .locator('xpath=..');
    await expect(canvasMenuPanel).toBeVisible();
    const ctxSt = await readPanelStyle(canvasMenuPanel);
    expect(ctxSt.borderRadius, `${scheme} canvas menu radius`).toBe('10px');
    expect(ctxSt.backgroundColor, `${scheme} canvas menu bg`).toBe(exp.glassBg);
    expect(ctxSt.backdropFilter, `${scheme} canvas menu backdrop`).toBe('none');
    await page.keyboard.press('Escape');
    await expect(canvasMenuPanel).toHaveCount(0);
    await penBtn.click();
  }
});

test('[PAGE-1] the page drawer and end card are 10px and the page indicator stays round', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);

    const pagePill = page.getByRole('button', { name: /1 of 1, page navigator/i });
    await expect(pagePill).toBeVisible();
    await expect(pagePill, `${scheme} page indicator`).toHaveCSS('border-radius', '9999px');

    // Open Page Navigator drawer
    await pagePill.click();
    const drawer = page.getByRole('dialog', { name: 'Page navigator' });
    await expect(drawer).toBeVisible();
    const drawerSt = await readPanelStyle(drawer);
    expect(drawerSt.borderRadius, `${scheme} page drawer radius`).toBe('10px');
    expect(drawerSt.backgroundColor, `${scheme} page drawer bg`).toBe(EXPECTED[scheme].glassBg);
    expect(drawerSt.backdropFilter, `${scheme} page drawer backdrop`).toBe('none');
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);

    // Add new page end card
    const endCardBtn = page.getByRole('button', { name: 'Add new page', exact: true });
    await endCardBtn.scrollIntoViewIfNeeded();
    await expect(endCardBtn).toBeVisible();
    const endCardRadius = await endCardBtn.evaluate((el) => {
      const g = globalThis as unknown as StyleGlobals;
      const parent = (el as unknown as DomElementLike).parentElement;
      return parent ? g.getComputedStyle(parent).borderRadius : '';
    });
    expect(endCardRadius, `${scheme} endCard radius`).toBe('10px');
  }
});

test('[TOOL-1] @desktop a hovered selected segment keeps its selected colours', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);

  const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
  await penBtn.click();
  const dialog = page.getByRole('dialog', { name: 'Pen options' });
  await expect(dialog).toBeVisible();

  const ballpoint = dialog.getByRole('radio', { name: 'Ballpoint', exact: true });
  await expect(ballpoint).toHaveAttribute('aria-checked', 'true');

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await expect(ballpoint).toHaveCSS('color', EXPECTED[scheme].textAccent);
    await ballpoint.hover();
    await settleTransitions(page);
    await expect(ballpoint, `${scheme} hovered selected segment keeps accent`).toHaveCSS(
      'color',
      EXPECTED[scheme].textAccent,
    );
    await page.mouse.move(10, 10);
  }
});

test('[GEST-1][TOOL-1] R10 holds with the capsule docked at each edge at 1180×820 and 820×1180', async ({
  page,
}) => {
  await setColorScheme(page, 'light');
  await openEditor(page);

  for (const vp of [
    { width: 1180, height: 820 },
    { width: 820, height: 1180 },
  ] as const) {
    await page.setViewportSize(vp);
    for (const edge of DOCK_POSITIONS) {
      await dockToolbar(page, edge);
      await expectGeometryPass(page);
    }
  }
});

test('[APP-1] editor, tool options, format bar and selection bar pass axe WCAG 2.2 AA in light and dark at 1180×820 and 820×1180', async ({
  page,
}) => {
  await openEditor(page);
  await tipsOff(page);

  for (const vp of [
    { width: 1180, height: 820 },
    { width: 820, height: 1180 },
  ] as const) {
    await page.setViewportSize(vp);
    for (const scheme of SCHEMES) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);

      // 1. Resting editor
      await expectNoAxeViolations(page);

      // 2. Pen options popover
      const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
      await penBtn.click();
      await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Pen options' })).toHaveCount(0);

      // 3. Text format bar
      await selectTextTool(page);
      await insertBoxAt(page, 220, 220);
      await page.keyboard.type('Axe check');
      await expect(
        page.getByRole('toolbar', { name: 'Text formatting', exact: true }),
      ).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');

      // 4. Selection bar (switch back to Pen, draw and lasso)
      await penBtn.click();
      await drawAndSelectStroke(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');
      await penBtn.click();
    }
  }
});
