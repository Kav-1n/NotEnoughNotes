import { expectNoAxeViolations } from './support/axe.ts';
import { seedRealNotebook } from './support/library.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

async function readRootVars(page: Page, names: readonly string[]): Promise<Record<string, string>> {
  return page.evaluate((vars) => {
    const g = globalThis as unknown as {
      document: { documentElement: Element };
      getComputedStyle: (el: Element) => { getPropertyValue(prop: string): string };
    };
    const cs = g.getComputedStyle(g.document.documentElement);
    const out: Record<string, string> = {};
    for (const v of vars) {
      out[v] = cs.getPropertyValue(v).trim();
    }
    return out;
  }, names);
}

test.describe('[SET-1][APP-1] D4a token layer verification', () => {
  test('[SET-1] app and surface colours are neutral in light and dark', async ({ page }) => {
    await setColorScheme(page, 'light');
    await page.goto('./#/');
    await waitForAppReady(page);
    await settleTransitions(page);

    const lightVars = await readRootVars(page, [
      '--bg-app',
      '--bg-surface',
      '--bg-surface-subtle',
      '--bg-surface-elevated',
      '--bg-hover',
      '--bg-pressed',
      '--glass-bg',
      '--glass-backdrop',
      '--border-subtle',
      '--border-control',
      '--border-glass',
      '--text-primary',
      '--text-secondary',
      '--text-tertiary',
      '--status-danger',
      '--status-danger-bg',
      '--radius-xs',
      '--radius-sm',
      '--radius-md',
      '--radius-lg',
      '--radius-xl',
      '--radius-2xl',
    ]);
    expect(lightVars['--bg-app']?.toUpperCase()).toBe('#F9FAFB');
    expect(lightVars['--bg-surface']?.toUpperCase()).toBe('#FCFCFC');
    expect(lightVars['--bg-surface-subtle']?.toUpperCase()).toBe('#EDF0F2');
    expect(lightVars['--bg-surface-elevated']?.toUpperCase()).toBe('#FCFCFC');
    expect(lightVars['--bg-hover']?.toUpperCase()).toBe('#EDF0F2');
    expect(lightVars['--bg-pressed']?.toUpperCase()).toBe('#E1E6EA');
    expect(lightVars['--glass-bg']?.toUpperCase()).toBe('#FCFCFC');
    expect(lightVars['--glass-backdrop']).toBe('none');
    expect(lightVars['--border-subtle']?.toUpperCase()).toBe('#E5E7EB');
    expect(lightVars['--border-control']?.toUpperCase()).toBe('#848A93');
    expect(lightVars['--border-glass']?.toUpperCase()).toBe('#E5E7EB');
    expect(lightVars['--text-primary']?.toUpperCase()).toBe('#111114');
    expect(lightVars['--text-secondary']?.toUpperCase()).toBe('#4E545C');
    expect(lightVars['--text-tertiary']?.toUpperCase()).toBe('#636A73');
    expect(lightVars['--status-danger']?.toUpperCase()).toBe('#B81414');
    expect(lightVars['--status-danger-bg']?.toUpperCase()).toBe('#FDECEC');
    expect(lightVars['--radius-xs']).toBe('6px');
    expect(lightVars['--radius-sm']).toBe('6px');
    expect(lightVars['--radius-md']).toBe('8px');
    expect(lightVars['--radius-lg']).toBe('10px');
    expect(lightVars['--radius-xl']).toBe('10px');
    expect(lightVars['--radius-2xl']).toBe('10px');

    const bodyBgLight = await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { body: Element };
        getComputedStyle: (el: Element) => { backgroundColor: string };
      };
      return g.getComputedStyle(g.document.body).backgroundColor;
    });
    expect(bodyBgLight).toBe('rgb(249, 250, 251)');

    await setColorScheme(page, 'dark');
    await settleTransitions(page);

    const darkVars = await readRootVars(page, [
      '--bg-app',
      '--bg-surface',
      '--bg-surface-subtle',
      '--bg-surface-elevated',
      '--bg-hover',
      '--bg-pressed',
      '--glass-bg',
      '--glass-backdrop',
      '--border-subtle',
      '--border-control',
      '--border-glass',
      '--text-primary',
      '--text-secondary',
      '--text-tertiary',
      '--status-danger',
      '--status-danger-bg',
    ]);
    expect(darkVars['--bg-app']?.toUpperCase()).toBe('#101011');
    expect(darkVars['--bg-surface']?.toUpperCase()).toBe('#202025');
    expect(darkVars['--bg-surface-subtle']?.toUpperCase()).toBe('#2A2A32');
    expect(darkVars['--bg-surface-elevated']?.toUpperCase()).toBe('#202025');
    expect(darkVars['--bg-hover']?.toUpperCase()).toBe('#2C2C35');
    expect(darkVars['--bg-pressed']?.toUpperCase()).toBe('#363642');
    expect(darkVars['--glass-bg']?.toUpperCase()).toBe('#202025');
    expect(darkVars['--glass-backdrop']).toBe('none');
    expect(darkVars['--border-subtle']?.toUpperCase()).toBe('#2E2E36');
    expect(darkVars['--border-control']?.toUpperCase()).toBe('#747885');
    expect(darkVars['--border-glass']?.toUpperCase()).toBe('#2E2E36');
    expect(darkVars['--text-primary']?.toUpperCase()).toBe('#F4F4F6');
    expect(darkVars['--text-secondary']?.toUpperCase()).toBe('#B8BBC4');
    expect(darkVars['--text-tertiary']?.toUpperCase()).toBe('#9498A3');
    expect(darkVars['--status-danger']?.toUpperCase()).toBe('#FF7B7B');
    expect(darkVars['--status-danger-bg']?.toUpperCase()).toBe('#3B181A');

    const bodyBgDark = await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { body: Element };
        getComputedStyle: (el: Element) => { backgroundColor: string };
      };
      return g.getComputedStyle(g.document.body).backgroundColor;
    });
    expect(bodyBgDark).toBe('rgb(16, 16, 17)');
  });

  test('[SET-1] reduced transparency and high contrast still override the chrome material', async ({
    page,
  }) => {
    await setColorScheme(page, 'light');
    await page.goto('./#/');
    await waitForAppReady(page);
    await settleTransitions(page);

    // Reduced transparency hook (light)
    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { setAttribute(k: string, v: string): void } };
      };
      g.document.documentElement.setAttribute('data-reduce-transparency', 'true');
    });
    const rtLight = await readRootVars(page, [
      '--glass-bg',
      '--glass-backdrop',
      '--glass-border',
      '--bg-scrim',
    ]);
    expect(rtLight['--glass-bg']?.toUpperCase()).toBe('#FCFCFC');
    expect(rtLight['--glass-backdrop']).toBe('none');
    expect(rtLight['--glass-border']?.toUpperCase()).toBe('1PX SOLID #DFE3E8');
    expect(rtLight['--bg-scrim']?.toUpperCase()).toBe('#E1E6EA');

    // High contrast hook (light)
    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: {
          documentElement: {
            removeAttribute(k: string): void;
            setAttribute(k: string, v: string): void;
          };
        };
      };
      g.document.documentElement.removeAttribute('data-reduce-transparency');
      g.document.documentElement.setAttribute('data-contrast', 'more');
    });
    const hcLight = await readRootVars(page, [
      '--glass-bg',
      '--glass-border',
      '--border-subtle',
      '--focus-ring',
    ]);
    expect(hcLight['--glass-bg']?.toUpperCase()).toMatch(/^#(?:FFF|FFFFFF)$/);
    expect(hcLight['--glass-border']?.toUpperCase()).toBe('2PX SOLID #111114');
    expect(hcLight['--border-subtle']?.toUpperCase()).toBe('#111114');
    expect(hcLight['--focus-ring']?.toUpperCase()).toBe('#5E40A3');

    // Switch to dark and check both hooks
    await setColorScheme(page, 'dark');
    await settleTransitions(page);

    const hcDark = await readRootVars(page, [
      '--glass-bg',
      '--glass-border',
      '--border-subtle',
      '--focus-ring',
    ]);
    expect(hcDark['--glass-bg']?.toUpperCase()).toBe('#101011');
    expect(hcDark['--glass-border']?.toUpperCase()).toBe('2PX SOLID #F4F4F6');
    expect(hcDark['--border-subtle']?.toUpperCase()).toBe('#F4F4F6');
    expect(hcDark['--focus-ring']?.toUpperCase()).toBe('#D4C4FA');

    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: {
          documentElement: {
            removeAttribute(k: string): void;
            setAttribute(k: string, v: string): void;
          };
        };
      };
      g.document.documentElement.removeAttribute('data-contrast');
      g.document.documentElement.setAttribute('data-reduce-transparency', 'true');
    });
    const rtDark = await readRootVars(page, [
      '--glass-bg',
      '--glass-backdrop',
      '--glass-border',
      '--bg-scrim',
    ]);
    expect(rtDark['--glass-bg']?.toUpperCase()).toBe('#202025');
    expect(rtDark['--glass-backdrop']).toBe('none');
    expect(rtDark['--glass-border']?.toUpperCase()).toBe('1PX SOLID #32323C');
    expect(rtDark['--bg-scrim']?.toUpperCase()).toBe('#101011');
  });

  test('[SET-1] UI chrome computes Inter Variable and note fonts are unchanged', async ({
    page,
  }) => {
    await setColorScheme(page, 'light');
    await page.goto('./#/');
    await waitForAppReady(page);
    await settleTransitions(page);

    const fonts = await page.evaluate(async () => {
      const g = globalThis as unknown as {
        document: {
          body: Element;
          documentElement: Element;
          fonts?: { ready: Promise<unknown> };
        };
        getComputedStyle: (el: Element) => {
          fontFamily: string;
          getPropertyValue(prop: string): string;
        };
      };
      if (g.document.fonts) {
        await g.document.fonts.ready;
      }
      const rootStyle = g.getComputedStyle(g.document.documentElement);
      return {
        bodyFont: g.getComputedStyle(g.document.body).fontFamily,
        fontUi: rootStyle.getPropertyValue('--font-ui').trim(),
        fontWordmark: rootStyle.getPropertyValue('--font-wordmark').trim(),
        fontNoteSans: rootStyle.getPropertyValue('--font-note-sans').trim(),
        fontNoteSerif: rootStyle.getPropertyValue('--font-note-serif').trim(),
        fontNoteMono: rootStyle.getPropertyValue('--font-note-mono').trim(),
        fontNoteHand: rootStyle.getPropertyValue('--font-note-hand').trim(),
      };
    });

    expect(fonts.bodyFont).toMatch(/^["']?Inter Variable["']?/);
    expect(fonts.fontUi).toMatch(/^["']?Inter Variable["']?, ["']?Inter["']?, -apple-system/);
    expect(fonts.fontWordmark).toMatch(/^["']?Plus Jakarta Sans Variable["']?/);
    expect(fonts.fontNoteSans).toMatch(/^["']?Inter Variable["']?/);
    expect(fonts.fontNoteSerif).toMatch(/^["']?Newsreader Variable["']?/);
    expect(fonts.fontNoteMono).toMatch(/^["']?JetBrains Mono Variable["']?/);
    expect(fonts.fontNoteHand).toMatch(/^["']?Patrick Hand["']?/);
  });

  test('[APP-1] the brand mark keeps its radii and colours in light and dark', async ({ page }) => {
    await setColorScheme(page, 'light');
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto('./#/');
    await waitForAppReady(page);
    await settleTransitions(page);

    const readMark = async () =>
      page.evaluate(() => {
        interface DomEl {
          querySelector(sel: string): DomEl | null;
          querySelectorAll(sel: string): Iterable<DomEl>;
          getAttribute(name: string): string | null;
        }
        const g = globalThis as unknown as {
          document: { querySelector(sel: string): DomEl | null };
          getComputedStyle: (el: DomEl) => {
            borderRadius: string;
            fill: string;
            stroke: string;
          };
        };
        const wrapper = g.document.querySelector('[data-wordmark-variant]');
        const svg = wrapper?.querySelector('svg') ?? null;
        const rect = svg?.querySelector('rect') ?? null;
        const paths = svg ? Array.from(svg.querySelectorAll('path')) : [];
        const sheet = paths[0];
        const fold = paths[1];
        const line = svg?.querySelector('line') ?? null;
        if (!wrapper || !svg || !rect || !sheet || !fold || !line) {
          throw new Error('Wordmark SVG elements not found.');
        }
        return {
          variant: wrapper.getAttribute('data-wordmark-variant'),
          radius: g.getComputedStyle(svg).borderRadius,
          containerStroke: g.getComputedStyle(rect).stroke,
          sheetFill: g.getComputedStyle(sheet).fill,
          sheetStroke: g.getComputedStyle(sheet).stroke,
          foldFill: g.getComputedStyle(fold).fill,
          foldStroke: g.getComputedStyle(fold).stroke,
          ruleStroke: g.getComputedStyle(line).stroke,
        };
      });

    const lightMark = await readMark();
    expect(lightMark.radius).toBe(lightMark.variant === 'compact' ? '8px' : '12px');
    expect(lightMark.sheetFill).toBe('rgb(255, 255, 255)');
    expect(lightMark.foldFill).toBe('rgb(240, 238, 247)');
    expect(lightMark.sheetStroke).toBe('rgb(214, 210, 227)');
    expect(lightMark.foldStroke).toBe('rgb(214, 210, 227)');
    expect(lightMark.ruleStroke).toBe('rgb(214, 210, 227)');
    expect(lightMark.containerStroke).toBe('rgba(147, 115, 209, 0.22)');

    await setColorScheme(page, 'dark');
    await settleTransitions(page);

    const darkMark = await readMark();
    expect(darkMark.radius).toBe(darkMark.variant === 'compact' ? '8px' : '12px');
    expect(darkMark.sheetFill).toBe('rgb(34, 33, 41)');
    expect(darkMark.foldFill).toBe('rgb(29, 28, 36)');
    expect(darkMark.sheetStroke).toBe('rgb(50, 47, 63)');
    expect(darkMark.foldStroke).toBe('rgb(50, 47, 63)');
    expect(darkMark.ruleStroke).toBe('rgb(50, 47, 63)');
    expect(darkMark.containerStroke).toBe('rgba(188, 165, 242, 0.18)');
  });

  test('[APP-1] library, editor and tool options pass axe WCAG 2.2 AA in light and dark', async ({
    page,
  }) => {
    await setColorScheme(page, 'light');
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto('./#/');
    await waitForAppReady(page);
    await settleTransitions(page);

    const nbId = await seedRealNotebook(page, 'D4a Axe Notebook');
    await expect(page.getByRole('link', { name: /^D4a Axe Notebook/ })).toBeVisible();

    // Library light & dark
    await expectNoAxeViolations(page);
    await setColorScheme(page, 'dark');
    await settleTransitions(page);
    await expectNoAxeViolations(page);

    // Editor light & dark
    await setColorScheme(page, 'light');
    await settleTransitions(page);
    await page.goto(`./#/n/${encodeURIComponent(nbId)}`);
    await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
    await page.waitForFunction(() =>
      Boolean((globalThis as unknown as { __nen?: { editor?: unknown } }).__nen?.editor),
    );
    await expectNoAxeViolations(page);

    // Tool options light & dark
    const penBtn = page.getByRole('button', { name: 'Pen', exact: true }).first();
    await penBtn.click();
    await expect(page.getByRole('dialog', { name: 'Pen options' })).toBeVisible();
    await expectNoAxeViolations(page);

    await setColorScheme(page, 'dark');
    await settleTransitions(page);
    await expectNoAxeViolations(page);

    // Close popover and check dark editor
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Pen options' })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
});
