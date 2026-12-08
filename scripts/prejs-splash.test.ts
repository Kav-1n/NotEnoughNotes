import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BRAND_META, THEME_COLORS } from '../src/design/tokens.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf-8');

function styleBlock(): string {
  const m = /<style id="nen-prejs-splash-style">([\s\S]*?)<\/style>/.exec(html);
  if (!m?.[1]) throw new Error('pre-JS splash <style> missing from index.html');
  return m[1];
}

function hexes(css: string): Set<string> {
  return new Set((css.match(/#[0-9a-f]{6}\b/gi) ?? []).map((h) => h.toUpperCase()));
}

describe('index.html pre-JS splash (B14, APP-1)', () => {
  it('uses only colours that exist in THEME_COLORS (light/dark app bg, text primary/secondary)', () => {
    const allowed = new Set(
      [
        THEME_COLORS.light.bg.app,
        THEME_COLORS.light.text.primary,
        THEME_COLORS.light.text.secondary,
        THEME_COLORS.dark.bg.app,
        THEME_COLORS.dark.text.primary,
        THEME_COLORS.dark.text.secondary,
      ].map((h) => h.toUpperCase()),
    );
    const used = hexes(styleBlock());
    expect(used).toEqual(allowed);
  });

  it('matches both theme-color metas', () => {
    expect(html).toContain(
      `media="(prefers-color-scheme: light)" content="${THEME_COLORS.light.bg.app}"`,
    );
    expect(html).toContain(
      `media="(prefers-color-scheme: dark)" content="${THEME_COLORS.dark.bg.app}"`,
    );
  });

  it('carries the brand name and subtitle, a child role=status and no inline script', () => {
    expect(html).toContain(`<h1 class="nen-boot-title">${BRAND_META.brandName}</h1>`);
    expect(html).toContain(`<p class="nen-boot-sub">${BRAND_META.brandSubtitle}</p>`);
    expect(html).toContain(
      '<div role="status" aria-live="polite" aria-label="Opening NotEnoughNotes">',
    );
    expect(html).not.toMatch(/<main[^>]*role=/);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toContain('<filter');
  });

  it('uses the 88x88 / 22px squircle and honours reduced motion', () => {
    const css = styleBlock();
    expect(css).toMatch(/width: 88px;\s*height: 88px;\s*border-radius: 22px;/);
    expect(css).toMatch(
      /prefers-reduced-motion: reduce[\s\S]*transition: none;[\s\S]*animation: none;/,
    );
  });

  it('keeps privacy and viewport metas', () => {
    expect(html).toContain('<meta name="referrer" content="no-referrer" />');
    expect(html).toContain('viewport-fit=cover');
    expect(html).not.toMatch(/user-scalable|maximum-scale/);
    expect(html).toContain('Works without a connection');
    expect(html).not.toContain('Offline-first');
  });
});
