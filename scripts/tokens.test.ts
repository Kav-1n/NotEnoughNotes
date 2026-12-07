import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  compareWithSpecimen,
  formatCssColorValue,
  generateTokensCss,
  generateTokensTs,
  hexWithAlphaToRgba,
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

  it('resolves nested DTCG token aliases', () => {
    expect(resolveTokenValue(TOKENS_JSON, 'color.semantic.light.bg.app')).toBe('#F8F7FC');
    expect(resolveTokenValue(TOKENS_JSON, 'color.semantic.dark.bg.app')).toBe('#191820');
    expect(resolveTokenValue(TOKENS_JSON, 'color.semantic.light.text.accent')).toBe('#7151B8');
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

  it('covers 100% of specimen CSS custom properties without missing any (raw and formatted)', () => {
    const css = generateTokensCss(TOKENS_JSON);
    const report = compareWithSpecimen(css, SPECIMEN_CSS);
    expect(report.missingInGenerated).toEqual([]);
    // Only the known tokens.json vs hand-made specimen alpha discrepancies exist (2 border-glass + 12 highlighter alphas).
    expect(report.valueDifferences).toHaveLength(14);

    const committedCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'design', 'tokens.css'),
      'utf-8',
    );
    const formattedReport = compareWithSpecimen(committedCss, SPECIMEN_CSS);
    expect(formattedReport.missingInGenerated).toEqual([]);
    expect(formattedReport.valueDifferences).toHaveLength(14);
  });
});
