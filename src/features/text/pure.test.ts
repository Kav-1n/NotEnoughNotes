import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fontFileKey } from './fonts';
import { isSafeLinkHref, openSafeLink } from './link';
import { DEFAULT_TEXT_STYLE, parseTextDefaults, parseTextStyle, writeTextStyle } from './style';

describe('style', () => {
  it('falls back for junk and clamps size', () => {
    expect(parseTextStyle(null).style).toEqual(DEFAULT_TEXT_STYLE);
    expect(parseTextStyle({ size: 999, face: 'nope', color: 'red' }).style).toEqual({
      ...DEFAULT_TEXT_STYLE,
      size: 36,
    });
    expect(parseTextStyle({ size: 1 }).style.size).toBe(12);
    expect(parseTextDefaults(42)).toEqual(DEFAULT_TEXT_STYLE);
  });
  it('locks styles from a newer version', () => {
    expect(parseTextStyle({ v: 2 }).locked).toBe(true);
    expect(parseTextStyle({ v: 1 }).locked).toBe(false);
  });
  it('D3: write keeps unknown fields', () => {
    expect(writeTextStyle({ v: 2, future: 'x', size: 20 }, { size: 22 })).toEqual({
      v: 2,
      future: 'x',
      size: 22,
    });
    expect(writeTextStyle('junk', { size: 22 })).toEqual({ ...DEFAULT_TEXT_STYLE, size: 22 });
  });
});

describe('link', () => {
  it.each(['https://a.b/c', 'http://x.y', 'mailto:a@b.c'])('allows %s', (h) => {
    expect(isSafeLinkHref(h)).toBe(true);
  });
  it.each([
    'javascript:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    '',
    ' ',
    'not a url',
    'https://a\u0000b',
    5,
  ])('refuses %s', (h) => {
    expect(isSafeLinkHref(h)).toBe(false);
  });
  it('opens with noopener and noreferrer, and refuses unsafe', () => {
    const open = vi.fn();
    expect(openSafeLink('https://a.b', open as never)).toBe(true);
    expect(open).toHaveBeenCalledWith('https://a.b', '_blank', 'noopener,noreferrer');
    expect(openSafeLink('javascript:1', open as never)).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('fonts', () => {
  it('maps faces to fontsource files', () => {
    expect(fontFileKey('inter', 700, 'italic')).toBe(
      '@fontsource/inter/files/inter-latin-700-italic.woff2',
    );
    expect(fontFileKey('patrick-hand', 700, 'italic')).toBe(
      '@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2',
    );
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('source scan', () => {
  const root = __dirname;
  const files = walk(root).filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.test.ts'));
  it('keeps TipTap and ProseMirror inside editor/', () => {
    for (const f of files.filter((x) => !x.includes(`${join(root, 'editor')}`))) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(
        /from '(@tiptap\/|prosemirror-|y-tiptap|y-prosemirror)/,
      );
    }
  });
  it('never uses HTML-string injection', () => {
    for (const f of files) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(
        /innerHTML|outerHTML|insertAdjacentHTML|DOMParser/,
      );
    }
  });
  it('adds no document-level clipboard listeners', () => {
    for (const f of files) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/addEventListener\(\s*'(copy|cut|paste)'/);
    }
  });
});
