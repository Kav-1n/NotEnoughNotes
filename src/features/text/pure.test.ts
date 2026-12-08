import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { describe, expect, it, vi } from 'vitest';
import { fontFileKey } from './fonts';
import { isSafeLinkHref, openSafeLink } from './link';
import {
  DEFAULT_TEXT_STYLE,
  FACE_FONT,
  parseTextDefaults,
  parseTextStyle,
  writeTextStyle,
} from './style';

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

// eslint-disable-next-line nen/import-boundaries -- test-only source scan of this feature's own files
const raw = import.meta.glob<string>(
  ['./**/*.ts', './**/*.tsx', '!./**/*.test.ts', '!./**/*.test.tsx'],
  {
    eager: true,
    query: '?raw',
    import: 'default',
  },
);
const sources = Object.entries(raw);

describe('source scan', () => {
  it('finds the sources', () => {
    expect(sources.length).toBeGreaterThan(10);
  });
  it('keeps TipTap and ProseMirror inside editor/', () => {
    for (const [f, text] of sources.filter(([p]) => !p.startsWith('./editor/'))) {
      expect(text, f).not.toMatch(/from '(@tiptap\/|prosemirror-|y-tiptap|y-prosemirror)/);
    }
  });
  it('has no static (value) import of ./editor/* from outside editor/ (dynamic import and import type are fine)', () => {
    for (const [f, text] of sources.filter(([p]) => !p.startsWith('./editor/'))) {
      expect(text, f).not.toMatch(/^import\s+(?!type\b)[^;]*from\s+'(\.\/|\.\.\/)+editor\//m);
      expect(text, f).not.toMatch(/^export\s+(?!type\b)[^;]*from\s+'(\.\/|\.\.\/)+editor\//m);
    }
  });
  it('never uses HTML-string injection', () => {
    for (const [f, text] of sources) {
      expect(text, f).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|DOMParser/);
    }
  });
  it('adds no document-level clipboard listeners', () => {
    for (const [f, text] of sources) {
      expect(text, f).not.toMatch(/addEventListener\(\s*'(copy|cut|paste)'/);
    }
  });
});

describe('bundle seam (B5-fix ruling 2)', () => {
  // eslint-disable-next-line nen/import-boundaries -- test-only source scan of the composition root
  const compose = import.meta.glob<string>('../../app/compose.ts', {
    eager: true,
    query: '?raw',
    import: 'default',
  });
  it('compose.ts never imports @/features/text again (the editor chunk installs it)', () => {
    const entries = Object.entries(compose);
    expect(entries).toHaveLength(1);
    for (const [f, text] of entries) {
      expect(text, f).not.toMatch(/@\/features\/text/);
      expect(text, f).not.toMatch(/installText/);
    }
  });
});

describe('font loading names (B5-fix ruling 8)', () => {
  const text = (name: string): string =>
    getNodeFs().readFileSync(getNodePath().join(getRepoRoot(), 'src', 'design', name), 'utf8');
  const varName: Record<string, string> = {
    inter: '--font-note-sans',
    newsreader: '--font-note-serif',
    'jetbrains-mono': '--font-note-mono',
    'patrick-hand': '--font-note-hand',
  };
  it('every FACE_FONT name is a declared @font-face family and leads its token', () => {
    const faces = text('fonts.css');
    const tokens = text('tokens.css');
    for (const [face, quoted] of Object.entries(FACE_FONT)) {
      const family = quoted.replace(/'/g, '');
      expect(faces, face).toContain(`font-family: '${family}';`);
      const token = new RegExp(`${varName[face] ?? '?'}:\\s*'([^']+)'`).exec(tokens);
      expect(token?.[1], face).toBe(family);
    }
  });
});
