import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { settleAnimations } from './support/library.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

function parseRgb(raw: string): RgbColor {
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(
    raw.trim(),
  );
  if (!m) {
    throw new Error(`Unable to parse RGB colour "${raw}"`);
  }
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] !== undefined ? Number(m[4]) : 1,
  };
}

function compositeOver(fg: RgbColor, bg: RgbColor): RgbColor {
  if (fg.a >= 0.999) return fg;
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relativeLuminance(c: RgbColor): number {
  const lin = (channel: number): number => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/**
 * Computes WCAG 2.2 contrast ratio from computed RGB/RGBA strings. Assumes opaque backgrounds
 * (as all D4 chrome tokens are opaque; alpha foregrounds are composited over `bgRaw`).
 */
function contrastRatio(fgRaw: string, bgRaw: string): number {
  const bg = parseRgb(bgRaw);
  const fg = compositeOver(parseRgb(fgRaw), bg);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

interface GlobalDomLike {
  readonly document: {
    readonly documentElement: {
      setAttribute(k: string, v: string): void;
      removeAttribute(k: string): void;
    };
    readonly body: {
      appendChild(el: unknown): void;
      removeChild(el: unknown): void;
    };
    createElement(tag: string): {
      readonly style: Record<string, string>;
    };
    querySelector(sel: string): unknown;
    querySelectorAll(sel: string): Iterable<unknown>;
    readonly fonts?: {
      readonly ready: Promise<unknown>;
      [Symbol.iterator](): Iterator<{ readonly family: string; readonly status: string }>;
    };
  };
  getComputedStyle(el: unknown): Record<string, string>;
  readonly __nen?: {
    readonly theme?: {
      getState(): { setTheme(mode: 'system' | 'light' | 'dark'): void };
    };
    readonly status?: {
      getState(): { setSave(state: 'saved' | 'saving' | 'error'): void };
    };
    readonly services?: {
      readonly services?: {
        readonly actions?: {
          invoke(id: string, ctx: { readonly screen: string }): Promise<boolean> | boolean;
        };
        readonly device?: { set(key: string, value: unknown): Promise<void> };
      };
    };
  };
}

async function tipsOff(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const g = globalThis as unknown as GlobalDomLike;
    await g.__nen?.services?.services?.device?.set('tips.enabled', false);
  });
}

async function invokeAction(page: Page, actionId: string): Promise<boolean> {
  return page.evaluate(async (id) => {
    const g = globalThis as unknown as GlobalDomLike;
    const actions = g.__nen?.services?.services?.actions;
    if (!actions) return false;
    return actions.invoke(id, { screen: 'editor' });
  }, actionId);
}

async function setThemePref(page: Page, mode: 'system' | 'light' | 'dark'): Promise<void> {
  await page.evaluate((m) => {
    const g = globalThis as unknown as GlobalDomLike;
    g.__nen?.theme?.getState().setTheme(m);
  }, mode);
  await settleTransitions(page);
}

type Driver = 'base' | 'hc-attr' | 'hc-media' | 'rt-attr';

async function applyDriver(page: Page, driver: Driver): Promise<void> {
  await page.emulateMedia({ contrast: driver === 'hc-media' ? 'more' : 'no-preference' });
  await page.evaluate((d) => {
    const root = (globalThis as unknown as GlobalDomLike).document.documentElement;
    if (d === 'hc-attr') {
      root.setAttribute('data-contrast', 'more');
    } else {
      root.removeAttribute('data-contrast');
    }
    if (d === 'rt-attr') {
      root.setAttribute('data-reduce-transparency', 'true');
    } else {
      root.removeAttribute('data-reduce-transparency');
    }
  }, driver);
  await settleTransitions(page);
}

/**
 * Resolves global CSS custom properties on a probe `<span>` appended to `document.body`.
 * Note: module-scoped custom property overrides on nested elements are not reflected here;
 * component-specific checks read computed styles directly from the rendered control.
 */
async function resolveColorVars(
  page: Page,
  varNames: readonly string[],
): Promise<Record<string, string>> {
  return page.evaluate((names) => {
    const g = globalThis as unknown as GlobalDomLike;
    const out: Record<string, string> = {};
    for (const name of names) {
      const probe = g.document.createElement('span');
      probe.style.color = `var(${name})`;
      g.document.body.appendChild(probe);
      out[name] = g.getComputedStyle(probe).color ?? '';
      g.document.body.removeChild(probe);
    }
    return out;
  }, varNames);
}

const SCHEMES = ['light', 'dark'] as const;

test('[SET-1] D4 colour pairs meet WCAG 2.2 AA in light, dark, high contrast and reduced transparency', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('./#/');
  await waitForAppReady(page);
  await tipsOff(page);

  const tokenNames = [
    '--bg-app',
    '--bg-scrim',
    '--glass-bg',
    '--bg-surface-subtle',
    '--bg-selected',
    '--text-primary',
    '--text-secondary',
    '--text-tertiary',
    '--text-accent',
    '--icon-on-accent',
    '--accent-solid',
    '--focus-ring',
    '--border-control',
    '--glass-hc-border',
    '--status-danger',
    '--status-danger-bg',
  ] as const;

  const appearances: readonly {
    readonly label: string;
    readonly theme: 'system' | 'light' | 'dark';
    readonly scheme: 'light' | 'dark';
    readonly effective: 'light' | 'dark';
  }[] = [
    { label: 'system-light', theme: 'system', scheme: 'light', effective: 'light' },
    { label: 'system-dark', theme: 'system', scheme: 'dark', effective: 'dark' },
    { label: 'explicit-light', theme: 'light', scheme: 'dark', effective: 'light' },
    { label: 'explicit-dark', theme: 'dark', scheme: 'light', effective: 'dark' },
    // Explicit Dark under a dark OS scheme also hits the tokens.css (0,1,0) vs (0,2,0)
    // system-dark specificity loss under hc-media (KNOWN_ISSUES: "(D4) src/design/tokens.css…").
    { label: 'explicit-dark-dark-scheme', theme: 'dark', scheme: 'dark', effective: 'dark' },
  ];

  const drivers: readonly Driver[] = ['base', 'hc-attr', 'hc-media', 'rt-attr'];

  for (const app of appearances) {
    await setColorScheme(page, app.scheme);
    await setThemePref(page, app.theme);

    for (const driver of drivers) {
      await applyDriver(page, driver);
      const c = await resolveColorVars(page, tokenNames);
      const tag = `${app.label}/${driver}`;

      // Verify that the requested theme and driver actually took effect (Minor 4)
      const modeState = await page.evaluate(() => {
        const g = globalThis as unknown as {
          readonly document: {
            readonly documentElement: { getAttribute(k: string): string | null };
          };
          matchMedia(query: string): { readonly matches: boolean };
        };
        return {
          dataTheme: g.document.documentElement.getAttribute('data-theme'),
          hcMediaMatches: g.matchMedia('(prefers-contrast: more)').matches,
        };
      });
      if (app.theme === 'system') {
        expect(modeState.dataTheme, `${tag} data-theme absent for system`).toBeNull();
      } else {
        expect(modeState.dataTheme, `${tag} data-theme`).toBe(app.theme);
      }
      expect(c['--bg-app'], `${tag} --bg-app`).toBe(
        app.effective === 'dark' ? 'rgb(16, 16, 17)' : 'rgb(249, 250, 251)',
      );
      expect(modeState.hcMediaMatches, `${tag} matchMedia(prefers-contrast: more)`).toBe(
        driver === 'hc-media',
      );
      if (driver === 'rt-attr') {
        expect(c['--bg-scrim'], `${tag} opaque --bg-scrim under rt-attr`).toBe(
          app.effective === 'dark' ? 'rgb(16, 16, 17)' : 'rgb(225, 230, 234)',
        );
      }

      // Note: Under system-dark + hc-media and explicit-dark-dark-scheme + hc-media, the
      // KNOWN_ISSUES entry "(D4) src/design/tokens.css (generated from docs/design/tokens.json):
      // the prefers-reduced-transparency block…" applies: @media (prefers-contrast: more) uses
      // (0,1,0) selectors that lose to @media (prefers-color-scheme: dark)
      // :root:not([data-theme='light']) (0,2,0), so token overrides fall back to the dark palette
      // (which still meets WCAG 2.2 AA). We assert WCAG AA in every case without pinning the bug.

      const sidebarPanel = await page.evaluate(() => {
        const g = globalThis as unknown as GlobalDomLike;
        const nav = g.document.querySelector('nav[aria-label="Library navigation"]') as {
          readonly parentElement: unknown;
        } | null;
        const panel = nav?.parentElement;
        if (!panel) return null;
        const cs = g.getComputedStyle(panel);
        return {
          bg: cs.backgroundColor ?? '',
          borderRightWidth: cs.borderRightWidth ?? '',
          borderRightColor: cs.borderRightColor ?? '',
        };
      });
      expect(sidebarPanel, `${tag} sidebar panel`).not.toBeNull();
      const panelBg = sidebarPanel?.bg ?? c['--glass-bg'] ?? '';
      const appBg = c['--bg-app'] ?? '';

      // Text primary, secondary, tertiary on sidebar panel and app background (>= 4.5:1)
      expect(
        contrastRatio(c['--text-primary'] ?? '', panelBg),
        `${tag} text.primary/panel`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(c['--text-secondary'] ?? '', panelBg),
        `${tag} text.secondary/panel`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(c['--text-tertiary'] ?? '', panelBg),
        `${tag} text.tertiary/panel`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(c['--text-primary'] ?? '', appBg),
        `${tag} text.primary/app`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(c['--text-secondary'] ?? '', appBg),
        `${tag} text.secondary/app`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(c['--text-tertiary'] ?? '', appBg),
        `${tag} text.tertiary/app`,
      ).toBeGreaterThanOrEqual(4.5);

      // Accent text on selected nav row (>= 4.5:1)
      expect(
        contrastRatio(c['--text-accent'] ?? '', c['--bg-selected'] ?? ''),
        `${tag} text.accent/bg.selected`,
      ).toBeGreaterThanOrEqual(4.5);

      // Icon on solid tile (>= 4.5:1) and solid tile against island (>= 3:1)
      expect(
        contrastRatio(c['--icon-on-accent'] ?? '', c['--accent-solid'] ?? ''),
        `${tag} icon.onAccent/accent.solid`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(c['--accent-solid'] ?? '', panelBg),
        `${tag} accent.solid/panel`,
      ).toBeGreaterThanOrEqual(3.0);

      // Focus ring against island/sidebar (>= 3:1)
      expect(
        contrastRatio(c['--focus-ring'] ?? '', panelBg),
        `${tag} focus.ring/panel`,
      ).toBeGreaterThanOrEqual(3.0);

      // --border-control against subtle surface and panel (>= 3:1)
      expect(
        contrastRatio(c['--border-control'] ?? '', c['--bg-surface-subtle'] ?? ''),
        `${tag} border.control/surfaceSubtle`,
      ).toBeGreaterThanOrEqual(3.0);
      expect(
        contrastRatio(c['--border-control'] ?? '', panelBg),
        `${tag} border.control/panel`,
      ).toBeGreaterThanOrEqual(3.0);

      // Ruling 1: Light border.control is #848A93 (rgb(132, 138, 147), 3.04:1 on surfaceSubtle)
      if (app.effective === 'light' && driver === 'base') {
        expect(c['--border-control'], `${tag} Ruling 1 border.control`).toBe('rgb(132, 138, 147)');
      }

      // Ruling 15: High-contrast sidebar divider is 2px and >= 3:1 against sidebar
      if (driver === 'hc-attr' || driver === 'hc-media') {
        expect(sidebarPanel?.borderRightWidth, `${tag} Ruling 15 HC divider width`).toBe('2px');
        expect(
          contrastRatio(sidebarPanel?.borderRightColor ?? '', panelBg),
          `${tag} Ruling 15 HC divider contrast`,
        ).toBeGreaterThanOrEqual(3.0);
      }

      // Danger text on --status-danger-bg (>= 4.5:1)
      expect(
        contrastRatio(c['--status-danger'] ?? '', c['--status-danger-bg'] ?? ''),
        `${tag} status.danger/dangerBg`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  }

  // Reset drivers before Ruling 16 DOM checks (SmartViews .dateInput & ToolsUi .hexInput)
  await applyDriver(page, 'base');
  await setThemePref(page, 'system');

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const tokens = await resolveColorVars(page, ['--border-control', '--glass-bg']);

    // Ruling 16a: SmartViews .dateInput uses --border-control
    await page.getByRole('button', { name: 'New smart view' }).click();
    const svDialog = page.getByRole('dialog', { name: 'New smart view' });
    await expect(svDialog).toBeVisible();
    await svDialog.getByRole('radio', { name: 'Last edited' }).click();
    await svDialog.getByRole('radio', { name: 'Custom' }).click();
    const dateInputBorder = await svDialog
      .locator('input[type="date"]')
      .first()
      .evaluate(
        (el) => (globalThis as unknown as GlobalDomLike).getComputedStyle(el).borderTopColor ?? '',
      );
    expect(dateInputBorder, `${scheme} Ruling 16 SmartViews .dateInput`).toBe(
      tokens['--border-control'],
    );
    expect(contrastRatio(dateInputBorder, tokens['--glass-bg'] ?? '')).toBeGreaterThanOrEqual(3.0);
    await page.keyboard.press('Escape');
    await expect(svDialog).toHaveCount(0);
  }

  // Ruling 16b: ToolsUi .hexInput uses --border-control & real active tile + danger banner check
  await openEditor(page);
  await tipsOff(page);

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const tokens = await resolveColorVars(page, ['--border-control', '--glass-bg']);

    const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
    const tileStyle = await penBtn.evaluate((el) => {
      const cs = (globalThis as unknown as GlobalDomLike).getComputedStyle(el);
      return { bg: cs.backgroundColor ?? '', color: cs.color ?? '' };
    });
    expect(
      contrastRatio(tileStyle.color, tileStyle.bg),
      `${scheme} live Pen tile icon`,
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tileStyle.bg, tokens['--glass-bg'] ?? ''),
      `${scheme} live Pen tile vs island`,
    ).toBeGreaterThanOrEqual(3.0);

    await penBtn.click();
    const penDialog = page.getByRole('dialog', { name: 'Pen options' });
    await expect(penDialog).toBeVisible();
    await penDialog.getByRole('tab', { name: 'Custom' }).click();
    const hexInput = penDialog.getByRole('textbox', { name: /Hex/i });
    await expect(hexInput).toBeVisible();
    const hexBorder = await hexInput.evaluate(
      (el) => (globalThis as unknown as GlobalDomLike).getComputedStyle(el).borderTopColor ?? '',
    );
    expect(hexBorder, `${scheme} Ruling 16 ToolsUi .hexInput`).toBe(tokens['--border-control']);
    expect(contrastRatio(hexBorder, tokens['--glass-bg'] ?? '')).toBeGreaterThanOrEqual(3.0);
    await page.keyboard.press('Escape');
    await expect(penDialog).toHaveCount(0);
  }
});

test('[APP-1] Library, editor, tool options, sheet and menus pass axe WCAG 2.2 AA in light and dark', async ({
  page,
}) => {
  await page.goto('./#/');
  await waitForAppReady(page);
  await tipsOff(page);

  const viewports = [
    { width: 1180, height: 820 },
    { width: 820, height: 1180 },
  ] as const;

  for (const vp of viewports) {
    await page.setViewportSize(vp);
    for (const scheme of SCHEMES) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);
      await settleAnimations(page);

      // 1. Library
      await expectNoAxeViolations(page);

      // 2. Library New menu + New notebook sheet
      await page.getByRole('button', { name: 'New', exact: true }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);

      await page.getByRole('menuitem', { name: 'New notebook' }).click();
      const sheet = page.getByRole('dialog', { name: 'New notebook' });
      await expect(sheet).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
    }
  }

  // Editor, Pen options, More menu, and B3e Elements popover + its card menu
  await openEditor(page);
  await tipsOff(page);

  const canvas = page.locator('.viewport canvas.tile.ink').first();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    await drawPenStroke(page, canvas, [
      { x: box.width * 0.25, y: box.height * 0.25 },
      { x: box.width * 0.4, y: box.height * 0.35 },
    ]);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await invokeAction(page, 'edit.selectAll');
    await invokeAction(page, 'selection.saveAsElement');
  }

  for (const vp of viewports) {
    await page.setViewportSize(vp);
    for (const scheme of SCHEMES) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);

      // 3. Editor resting
      await expectNoAxeViolations(page);

      // 4. Pen options popover
      await page.getByRole('button', { name: 'Pen', exact: true }).first().click();
      await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Pen options' })).toHaveCount(0);

      // 5. Editor More menu
      await page.getByRole('button', { name: 'More options', exact: true }).click();
      await expect(page.getByRole('menu', { name: 'More options' })).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu', { name: 'More options' })).toHaveCount(0);

      // 6. B3e Elements popover and its card menu (Q2 R4)
      await invokeAction(page, 'elements.open');
      const elDialog = page.getByRole('dialog', { name: 'Elements' });
      await expect(elDialog).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);

      await elDialog.getByRole('button', { name: 'Options for Element 1', exact: true }).click();
      const cardMenu = page.getByRole('menu', { name: 'Options for Element 1', exact: true });
      await expect(cardMenu).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');
      await expect(cardMenu).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(elDialog).toHaveCount(0);

      // 7. PageNavigator page actions menu inside landmark (Q2c m1)
      await page.getByTestId('page-indicator-wrap').getByRole('button').first().click();
      const navDialog = page.getByRole('dialog', { name: /Page navigator/i }).first();
      await expect(navDialog).toBeVisible();
      await navDialog.getByRole('button', { name: 'Actions for page 1', exact: true }).click();
      const pageMenu = page.getByRole('menu', { name: 'Actions for page 1', exact: true });
      await expect(pageMenu).toBeVisible();
      await settleTransitions(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');
      await expect(pageMenu).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(navDialog).toHaveCount(0);
    }
  }
});

test('[SET-1][APP-1] Inter Variable FontFace loads and all three wordmark variants keep pinned radii and colours', async ({
  page,
  errorGuard,
}) => {
  // T14q: this test leaves the Library with `page.goto` while the idle `appKeyboard-*.js` load can still be in
  // flight. WebKit cancels that request, B14's `vite:preloadError` handler resolves the import with `undefined`, and
  // `lazyKeymap.ts` logs "[keymap] load failed" with the TypeError below (train 12 and 13 CI; docs/KNOWN_ISSUES.md,
  // the "(B14, tests)" entries). The old document is gone, so only this exact error is allowed; the test checks the
  // fonts and wordmarks of the pages it opens next.
  errorGuard.allowConsoleError(
    /\[keymap\] load failed[\s\S]*Cannot destructure property 'installAppKeyboard' from null or undefined value/,
  );
  await setColorScheme(page, 'light');
  await page.setViewportSize({ width: 1180, height: 820 });

  const assertInterFaceLoaded = async (context: string): Promise<void> => {
    const faces = await page.evaluate(async () => {
      const g = globalThis as unknown as GlobalDomLike;
      if (!g.document.fonts) return [];
      await g.document.fonts.ready;
      const out: { family: string; status: string }[] = [];
      for (const face of g.document.fonts) {
        out.push({ family: face.family, status: face.status });
      }
      return out;
    });
    const interLoaded = faces.some(
      (f) => /^["']?Inter Variable["']?$/.test(f.family) && f.status === 'loaded',
    );
    expect(interLoaded, `${context}: Inter Variable FontFace status === 'loaded'`).toBe(true);
  };

  // Inter FontFace loaded on Library
  await page.goto('./#/');
  await waitForAppReady(page);
  await assertInterFaceLoaded('Library');

  // Inter FontFace loaded on Editor
  await openEditor(page);
  await assertInterFaceLoaded('Editor');

  // All three wordmark variants (inline, compact, hero) in light and dark
  await page.goto('./#/__gallery/wordmark');
  await waitForAppReady(page);
  await expect(page.locator('[data-wordmark-variant]').first()).toBeVisible();

  const readAllMarks = async () =>
    page.evaluate(() => {
      interface DomEl {
        querySelector(sel: string): DomEl | null;
        querySelectorAll(sel: string): Iterable<DomEl>;
        getAttribute(name: string): string | null;
      }
      const g = globalThis as unknown as GlobalDomLike;
      const results: Record<
        string,
        {
          readonly radius: string;
          readonly boxShadow: string;
          readonly containerFill: string;
          readonly containerStroke: string;
          readonly sheetFill: string;
          readonly foldFill: string;
          readonly sheetStroke: string;
          readonly ruleStroke: string;
        }
      > = {};
      for (const raw of g.document.querySelectorAll('[data-wordmark-variant]')) {
        const wrapper = raw as DomEl;
        const variant = wrapper.getAttribute('data-wordmark-variant');
        const svg = wrapper.querySelector('svg');
        const rect = svg?.querySelector('rect') ?? null;
        const paths = svg ? Array.from(svg.querySelectorAll('path')) : [];
        const sheet = paths[0];
        const fold = paths[1];
        const line = svg?.querySelector('line') ?? null;
        if (!variant || !svg || !rect || !sheet || !fold || !line) continue;
        const svgCs = g.getComputedStyle(svg);
        const rectCs = g.getComputedStyle(rect);
        const sheetCs = g.getComputedStyle(sheet);
        const foldCs = g.getComputedStyle(fold);
        const lineCs = g.getComputedStyle(line);
        results[variant] = {
          radius: svgCs.borderRadius ?? '',
          boxShadow: svgCs.boxShadow ?? '',
          containerFill: rectCs.fill ?? '',
          containerStroke: rectCs.stroke ?? '',
          sheetFill: sheetCs.fill ?? '',
          foldFill: foldCs.fill ?? '',
          sheetStroke: sheetCs.stroke ?? '',
          ruleStroke: lineCs.stroke ?? '',
        };
      }
      return results;
    });

  for (const scheme of SCHEMES) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    const marks = await readAllMarks();
    expect(Object.keys(marks).sort(), `${scheme} wordmark variants`).toEqual([
      'compact',
      'hero',
      'inline',
    ]);

    expect(marks.inline?.radius, `${scheme} inline radius`).toBe('12px');
    expect(marks.compact?.radius, `${scheme} compact radius`).toBe('8px');
    expect(marks.hero?.radius, `${scheme} hero radius`).toBe('20px');
    expect(marks.hero?.boxShadow, `${scheme} hero shadow`).not.toBe('none');

    const exp =
      scheme === 'light'
        ? {
            containerFill: 'rgb(235, 228, 250)',
            heroContainerFill: 'rgb(113, 81, 184)',
            containerStroke: 'rgba(147, 115, 209, 0.22)',
            sheetFill: 'rgb(255, 255, 255)',
            foldFill: 'rgb(240, 238, 247)',
            stroke: 'rgb(214, 210, 227)',
          }
        : {
            containerFill: 'rgb(46, 35, 74)',
            heroContainerFill: 'rgb(188, 165, 242)',
            containerStroke: 'rgba(188, 165, 242, 0.18)',
            sheetFill: 'rgb(34, 33, 41)',
            foldFill: 'rgb(29, 28, 36)',
            stroke: 'rgb(50, 47, 63)',
          };

    for (const v of ['inline', 'compact', 'hero'] as const) {
      const m = marks[v];
      expect(m?.sheetFill, `${scheme} ${v} sheetFill`).toBe(exp.sheetFill);
      expect(m?.foldFill, `${scheme} ${v} foldFill`).toBe(exp.foldFill);
      expect(m?.sheetStroke, `${scheme} ${v} sheetStroke`).toBe(exp.stroke);
      expect(m?.ruleStroke, `${scheme} ${v} ruleStroke`).toBe(exp.stroke);
      expect(m?.containerStroke, `${scheme} ${v} containerStroke`).toBe(exp.containerStroke);
      expect(m?.containerFill, `${scheme} ${v} containerFill`).toBe(
        v === 'hero' ? exp.heroContainerFill : exp.containerFill,
      );
    }
  }
});
