import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { INK_TOKENS, PAPER_TOKENS, type PaperId } from '../src/design/tokens.ts';
import {
  compareWithSpecimen,
  formatCssColorValue,
  generateTokensCss,
  generateTokensTs,
  hexWithAlphaToRgba,
  parseCssVariablesByScope,
  resolveTokenValue,
  toKebabCase,
} from './tokens.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS_JSON = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'docs', 'design', 'tokens.json'), 'utf-8'),
) as Record<string, unknown>;
const SPECIMEN_CSS = fs.readFileSync(
  path.join(ROOT_DIR, 'docs', 'design', 'specimen', 'tokens.css'),
  'utf-8',
);

function upperHex(val: string | undefined): string | undefined {
  return val?.replace(/#([0-9a-fA-F]{3,8})\b/g, (_, hex: string) => `#${hex.toUpperCase()}`);
}

describe('scripts/tokens.ts', () => {
  it('converts camelCase and dotted keys to kebab-case', () => {
    expect(toKebabCase('surfaceElevated')).toBe('surface-elevated');
    expect(toKebabCase('1.5')).toBe('1-5');
    expect(toKebabCase('accentStrong')).toBe('accent-strong');
  });

  it('converts 8-digit #RRGGBBAA hex to rgba() and preserves 6-digit hex', () => {
    expect(formatCssColorValue('#19182052')).toBe('rgba(25, 24, 32, 0.32)');
    expect(formatCssColorValue('#9373D1')).toBe('#9373D1');
    expect(hexWithAlphaToRgba('#FCE87A', 0.48)).toBe('rgba(252, 232, 122, 0.48)');
  });

  it('resolves nested DTCG token aliases including paper-bound UI tokens', () => {
    expect(resolveTokenValue(TOKENS_JSON, 'color.semantic.light.bg.app')).toBe('#F9FAFB');
    expect(resolveTokenValue(TOKENS_JSON, 'color.semantic.dark.bg.app')).toBe('#101011');
    expect(resolveTokenValue(TOKENS_JSON, 'color.semantic.light.text.accent')).toBe('#7151B8');

    for (const paperKey of ['white', 'ivory', 'lavenderMist'] as const) {
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.badgeBg`)).toBe('#F0EEF7');
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.badgeText`)).toBe('#3D4DB7');
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.surfaceSubtle`)).toBe('#F0EEF7');
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.borderControl`)).toBe('#8C85A3');
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.selectedBg`)).toBe('#EBE4FA');
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.successBg`)).toBe('#E6F6EF');
    }

    for (const paperKey of ['dark', 'oled'] as const) {
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.badgeBg`)).toBe('#2B2936');
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.badgeText`)).toBe('#94A6FA');
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.surfaceSubtle`)).toBe('#1D1C24');
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.borderControl`)).toBe('#7A748F');
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.selectedBg`)).toBe('#2E234A');
      expect(resolveTokenValue(TOKENS_JSON, `paper.${paperKey}.successBg`)).toBe('#173329');
    }
  });

  it('generates deterministic CSS and TypeScript outputs with generated headers', () => {
    const cssA = generateTokensCss(TOKENS_JSON);
    const cssB = generateTokensCss(TOKENS_JSON);
    expect(cssA).toBe(cssB);
    expect(cssA.startsWith('/*\n * GENERATED FILE — DO NOT EDIT BY HAND.')).toBe(true);
    expect(cssA).toContain('@media (prefers-color-scheme: dark)');
    expect(cssA).toContain('[data-theme="dark"]');
    expect(cssA).toContain('[data-paper="lavenderMist"]');

    const tsA = generateTokensTs(TOKENS_JSON);
    const tsB = generateTokensTs(TOKENS_JSON);
    expect(tsA).toBe(tsB);
    expect(tsA.startsWith('/*\n * GENERATED FILE — DO NOT EDIT BY HAND.')).toBe(true);
    expect(tsA).toContain("brandName: 'NotEnoughNotes'");
    expect(tsA).toContain("brandSubtitle: 'Made by Kav1n'");
  });

  it('emits post-D2f theme, paper, and Okabe-Ito variables in the expected scopes with tokens.json values', () => {
    const committedCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'design', 'tokens.css'),
      'utf-8',
    );
    for (const css of [generateTokensCss(TOKENS_JSON), committedCss]) {
      const scopes = parseCssVariablesByScope(css);

      const lightScope = scopes.get(':root, [data-theme="light"]');
      expect(lightScope).toBeDefined();
      expect(upperHex(lightScope?.get('--glass-rt-scrim'))).toBe(
        String(resolveTokenValue(TOKENS_JSON, 'material.glass.reducedTransparency.lightScrim')),
      );
      expect(upperHex(lightScope?.get('--focus-ring-hc'))).toBe(
        String(resolveTokenValue(TOKENS_JSON, 'material.glass.highContrast.lightFocusRing')),
      );
      expect(upperHex(lightScope?.get('--glass-hc-border'))).toBe(
        String(resolveTokenValue(TOKENS_JSON, 'material.glass.highContrast.lightBorder')),
      );
      expect(upperHex(lightScope?.get('--status-warning'))).toBe(
        String(resolveTokenValue(TOKENS_JSON, 'color.primitive.status.warningLight')),
      );
      expect(upperHex(lightScope?.get('--status-danger'))).toBe(
        String(resolveTokenValue(TOKENS_JSON, 'color.semantic.light.status.danger')),
      );
      expect(upperHex(lightScope?.get('--paper-badge-bg'))).toBe('#F0EEF7');
      expect(upperHex(lightScope?.get('--paper-badge-text'))).toBe('#3D4DB7');
      expect(upperHex(lightScope?.get('--paper-surface-subtle'))).toBe('#F0EEF7');
      expect(upperHex(lightScope?.get('--paper-border-control'))).toBe('#8C85A3');
      expect(upperHex(lightScope?.get('--paper-selected-bg'))).toBe('#EBE4FA');
      expect(upperHex(lightScope?.get('--paper-success-bg'))).toBe('#E6F6EF');
      expect(upperHex(lightScope?.get('--ink-oi-black'))).toBe('#14131A');
      expect(upperHex(lightScope?.get('--ink-oi-reddish-purple'))).toBe('#994C78');

      for (const darkScopeKey of [
        '[data-theme="dark"]',
        '@media (prefers-color-scheme: dark) :: :root:not([data-theme="light"])',
      ]) {
        const darkScope = scopes.get(darkScopeKey);
        expect(darkScope).toBeDefined();
        expect(upperHex(darkScope?.get('--glass-rt-scrim'))).toBe(
          String(resolveTokenValue(TOKENS_JSON, 'material.glass.reducedTransparency.darkScrim')),
        );
        expect(upperHex(darkScope?.get('--focus-ring-hc'))).toBe(
          String(resolveTokenValue(TOKENS_JSON, 'material.glass.highContrast.darkFocusRing')),
        );
        expect(upperHex(darkScope?.get('--glass-hc-border'))).toBe(
          String(resolveTokenValue(TOKENS_JSON, 'material.glass.highContrast.darkBorder')),
        );
      }

      const expectedPaperTail = [
        '--paper-badge-bg',
        '--paper-badge-text',
        '--paper-surface-subtle',
        '--paper-border-control',
        '--paper-selected-bg',
        '--paper-success-bg',
      ];

      const lightPapersScope = scopes.get(
        '[data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]',
      );
      expect(lightPapersScope).toBeDefined();
      expect(Array.from(lightPapersScope?.keys() ?? []).slice(-6)).toEqual(expectedPaperTail);
      expect(upperHex(lightPapersScope?.get('--paper-badge-bg'))).toBe('#F0EEF7');
      expect(upperHex(lightPapersScope?.get('--paper-badge-text'))).toBe('#3D4DB7');
      expect(upperHex(lightPapersScope?.get('--paper-surface-subtle'))).toBe('#F0EEF7');
      expect(upperHex(lightPapersScope?.get('--paper-border-control'))).toBe('#8C85A3');
      expect(upperHex(lightPapersScope?.get('--paper-selected-bg'))).toBe('#EBE4FA');
      expect(upperHex(lightPapersScope?.get('--paper-success-bg'))).toBe('#E6F6EF');

      const darkPapersScope = scopes.get('[data-paper="dark"], [data-paper="oled"]');
      expect(darkPapersScope).toBeDefined();
      expect(Array.from(darkPapersScope?.keys() ?? []).slice(-6)).toEqual(expectedPaperTail);
      expect(upperHex(darkPapersScope?.get('--ink-oi-black'))).toBe('#F4F2FA');
      expect(upperHex(darkPapersScope?.get('--ink-oi-reddish-purple'))).toBe('#E395C2');
      expect(upperHex(darkPapersScope?.get('--paper-badge-bg'))).toBe('#2B2936');
      expect(upperHex(darkPapersScope?.get('--paper-badge-text'))).toBe('#94A6FA');
      expect(upperHex(darkPapersScope?.get('--paper-surface-subtle'))).toBe('#1D1C24');
      expect(upperHex(darkPapersScope?.get('--paper-border-control'))).toBe('#7A748F');
      expect(upperHex(darkPapersScope?.get('--paper-selected-bg'))).toBe('#2E234A');
      expect(upperHex(darkPapersScope?.get('--paper-success-bg'))).toBe('#173329');
    }
  });

  it('matches accessibility attribute hooks declaration-for-declaration with their media blocks and omits data-tinted-chrome', () => {
    const rawCss = generateTokensCss(TOKENS_JSON);
    const committedCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'design', 'tokens.css'),
      'utf-8',
    );
    const rawTs = generateTokensTs(TOKENS_JSON);

    expect(rawCss).not.toContain('data-tinted-chrome');
    expect(committedCss).not.toContain('data-tinted-chrome');
    expect(rawTs).not.toContain('data-tinted-chrome');
    expect(SPECIMEN_CSS).not.toContain('data-tinted-chrome');

    for (const css of [rawCss, committedCss]) {
      const scopes = parseCssVariablesByScope(css);

      const rtMedia = scopes.get(
        '@media (prefers-reduced-transparency: reduce) :: :root, [data-theme="light"], [data-theme="dark"]',
      );
      const rtHook = scopes.get(
        ':root[data-reduce-transparency]:not([data-reduce-transparency="false"])',
      );
      expect(rtMedia).toBeDefined();
      expect(rtHook).toBeDefined();
      const rtEntries = Array.from(rtMedia?.entries() ?? []);
      expect(Array.from(rtHook?.entries() ?? [])).toEqual(rtEntries);
      expect(rtEntries).toEqual([
        ['--glass-bg', 'var(--glass-rt-bg)'],
        ['--glass-backdrop', 'none'],
        ['--glass-border', '1px solid var(--glass-rt-border)'],
        ['--glass-inner-highlight', 'none'],
        ['--border-glass', 'var(--glass-rt-border)'],
        ['--bg-scrim', 'var(--glass-rt-scrim)'],
      ]);

      const hcMedia = scopes.get(
        '@media (prefers-contrast: more) :: :root, [data-theme="light"], [data-theme="dark"]',
      );
      const hcHook = scopes.get(':root[data-contrast="more"]');
      expect(hcMedia).toBeDefined();
      expect(hcHook).toBeDefined();
      const hcEntries = Array.from(hcMedia?.entries() ?? []);
      expect(Array.from(hcHook?.entries() ?? [])).toEqual(hcEntries);
      expect(hcEntries).toEqual([
        ['--glass-bg', 'var(--glass-hc-bg)'],
        ['--glass-backdrop', 'none'],
        ['--glass-border', '2px solid var(--glass-hc-border)'],
        ['--glass-inner-highlight', 'none'],
        ['--border-subtle', 'var(--glass-hc-border)'],
        ['--border-control', 'var(--glass-hc-border)'],
        ['--border-glass', 'var(--glass-hc-border)'],
        ['--text-secondary', 'var(--text-primary)'],
        ['--focus-ring', 'var(--focus-ring-hc)'],
      ]);
    }
  });

  it('exposes the exact same 14 keys on every paper in PAPER_TOKENS and preserves PaperId', () => {
    const expectedPaperIds = [
      'white',
      'ivory',
      'lavenderMist',
      'dark',
      'oled',
    ] as const satisfies readonly PaperId[];
    type AssertExactPaperId = [
      Exclude<PaperId, (typeof expectedPaperIds)[number]>,
      Exclude<(typeof expectedPaperIds)[number], PaperId>,
    ] extends [never, never]
      ? true
      : never;
    const isExactPaperId: AssertExactPaperId = true;
    expect(isExactPaperId).toBe(true);
    expect(Object.keys(PAPER_TOKENS)).toEqual([...expectedPaperIds]);

    const expectedKeys = [
      'label',
      'mode',
      'surface',
      'ruleLine',
      'marginLine',
      'gridMinor',
      'gridMajor',
      'dotGrid',
      'badgeBg',
      'badgeText',
      'surfaceSubtle',
      'borderControl',
      'selectedBg',
      'successBg',
    ];
    for (const id of expectedPaperIds) {
      expect(Object.keys(PAPER_TOKENS[id])).toEqual(expectedKeys);
    }
  });

  it('covers 100% of specimen CSS custom properties with zero missing and zero value differences (raw and formatted)', () => {
    const css = generateTokensCss(TOKENS_JSON);
    const report = compareWithSpecimen(css, SPECIMEN_CSS);
    expect(report.missingInGenerated).toEqual([]);
    expect(report.valueDifferences).toEqual([]);

    const committedCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'design', 'tokens.css'),
      'utf-8',
    );
    const formattedReport = compareWithSpecimen(committedCss, SPECIMEN_CSS);
    expect(formattedReport.missingInGenerated).toEqual([]);
    expect(formattedReport.valueDifferences).toEqual([]);
  });

  it('emits INK_TOKENS.laser and passes >= 3:1 WCAG 1.4.11 contrast on all five papers', () => {
    expect(INK_TOKENS.laser.core).toBe('#F02D22');
    expect(INK_TOKENS.laser.glow).toBe('rgba(240, 45, 34, 0.35)');

    const channel = (hex: string, offset: number): number => {
      const c = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (hex: string): number =>
      0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
    const contrast = (a: string, b: string): number => {
      const l1 = luminance(a);
      const l2 = luminance(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const ratios: Record<PaperId, number> = {
      white: contrast(INK_TOKENS.laser.core, PAPER_TOKENS.white.surface),
      ivory: contrast(INK_TOKENS.laser.core, PAPER_TOKENS.ivory.surface),
      lavenderMist: contrast(INK_TOKENS.laser.core, PAPER_TOKENS.lavenderMist.surface),
      dark: contrast(INK_TOKENS.laser.core, PAPER_TOKENS.dark.surface),
      oled: contrast(INK_TOKENS.laser.core, PAPER_TOKENS.oled.surface),
    };
    for (const ratio of Object.values(ratios)) {
      expect(ratio).toBeGreaterThanOrEqual(3.0);
    }
    expect(ratios.white).toBeCloseTo(4.11, 1);
    expect(ratios.ivory).toBeCloseTo(3.82, 1);
    expect(ratios.lavenderMist).toBeCloseTo(3.72, 1);
    expect(ratios.dark).toBeCloseTo(3.87, 1);
    expect(ratios.oled).toBeCloseTo(5.1, 1);
  });

  it('[SET-1] chrome material is opaque with no backdrop in light and dark', () => {
    const committedCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'design', 'tokens.css'),
      'utf-8',
    );
    const scopes = parseCssVariablesByScope(committedCss);
    const lightScope = scopes.get(':root, [data-theme="light"]');
    expect(upperHex(lightScope?.get('--glass-bg'))).toBe('#FCFCFC');
    expect(lightScope?.get('--glass-backdrop')).toBe('none');
    expect(upperHex(lightScope?.get('--glass-border'))).toBe('1px solid #DFE3E8');

    for (const darkScopeKey of [
      '[data-theme="dark"]',
      '@media (prefers-color-scheme: dark) :: :root:not([data-theme="light"])',
    ]) {
      const darkScope = scopes.get(darkScopeKey);
      expect(upperHex(darkScope?.get('--glass-bg'))).toBe('#202025');
      expect(darkScope?.get('--glass-backdrop')).toBe('none');
      expect(upperHex(darkScope?.get('--glass-border'))).toBe('1px solid #32323C');
    }

    expect(resolveTokenValue(TOKENS_JSON, 'material.glass.light.alpha')).toBe(1);
    expect(resolveTokenValue(TOKENS_JSON, 'material.glass.dark.alpha')).toBe(1);
  });

  it('[SET-1] radius scale is 6/8/10/10/10 px with xs and full unchanged', () => {
    const committedCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'design', 'tokens.css'),
      'utf-8',
    );
    const scopes = parseCssVariablesByScope(committedCss);
    const lightScope = scopes.get(':root, [data-theme="light"]');
    expect(lightScope?.get('--radius-xs')).toBe('6px');
    expect(lightScope?.get('--radius-sm')).toBe('6px');
    expect(lightScope?.get('--radius-md')).toBe('8px');
    expect(lightScope?.get('--radius-lg')).toBe('10px');
    expect(lightScope?.get('--radius-xl')).toBe('10px');
    expect(lightScope?.get('--radius-2xl')).toBe('10px');
    expect(lightScope?.get('--radius-full')).toBe('9999px');
  });

  it('[SET-1] --font-ui starts with Inter Variable and keeps the system fallback', () => {
    const committedCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'design', 'tokens.css'),
      'utf-8',
    );
    const scopes = parseCssVariablesByScope(committedCss);
    const lightScope = scopes.get(':root, [data-theme="light"]');
    expect(lightScope?.get('--font-ui')).toBe(
      "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    );
  });

  it('[SET-1] brand mark keys hold the pre-D4 values', () => {
    const committedCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'design', 'tokens.css'),
      'utf-8',
    );
    const scopes = parseCssVariablesByScope(committedCss);
    const lightScope = scopes.get(':root, [data-theme="light"]');
    expect(upperHex(lightScope?.get('--bg-brand-mark-sheet'))).toBe('#FFFFFF');
    expect(upperHex(lightScope?.get('--bg-brand-mark-fold'))).toBe('#F0EEF7');
    expect(upperHex(lightScope?.get('--border-brand-mark'))).toBe('#D6D2E3');
    expect(lightScope?.get('--border-brand-mark-container')).toBe('rgba(147, 115, 209, 0.22)');

    for (const darkScopeKey of [
      '[data-theme="dark"]',
      '@media (prefers-color-scheme: dark) :: :root:not([data-theme="light"])',
    ]) {
      const darkScope = scopes.get(darkScopeKey);
      expect(upperHex(darkScope?.get('--bg-brand-mark-sheet'))).toBe('#222129');
      expect(upperHex(darkScope?.get('--bg-brand-mark-fold'))).toBe('#1D1C24');
      expect(upperHex(darkScope?.get('--border-brand-mark'))).toBe('#322F3F');
      expect(darkScope?.get('--border-brand-mark-container')).toBe('rgba(188, 165, 242, 0.18)');
    }
  });
});
