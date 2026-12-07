import { THEME_COLORS } from '@/design/tokens';
import { themeStore, type ThemePreference } from './themeStore';

/**
 * Applies `data-theme`, `data-reduce-transparency`, and both `<meta name="theme-color">` tags
 * from `THEME_COLORS` (ADR-0006 §7, SET-1, Coordinator Amendment 1).
 * Never sets `data-contrast` (reserved for B15's platform bridge).
 */
export function applyThemeToDocument(
  theme: ThemePreference,
  reduceTransparency: boolean,
  doc: Document = document,
): void {
  const root = doc.documentElement;

  if (theme === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', theme);
  }

  if (reduceTransparency) {
    root.setAttribute('data-reduce-transparency', 'true');
  } else {
    root.removeAttribute('data-reduce-transparency');
  }

  const lightColor = theme === 'dark' ? THEME_COLORS.dark.bg.app : THEME_COLORS.light.bg.app;
  const darkColor = theme === 'light' ? THEME_COLORS.light.bg.app : THEME_COLORS.dark.bg.app;

  const metas = doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  for (const meta of metas) {
    const media = meta.getAttribute('media') ?? '';
    if (media.includes('dark')) {
      meta.setAttribute('content', darkColor);
    } else if (media.includes('light')) {
      meta.setAttribute('content', lightColor);
    } else {
      meta.setAttribute('content', theme === 'dark' ? darkColor : lightColor);
    }
  }
}

export function bindThemeToDocument(doc: Document = document): () => void {
  const sync = (): void => {
    const s = themeStore.getState();
    applyThemeToDocument(s.theme, s.reduceTransparency, doc);
  };
  sync();
  return themeStore.subscribe(sync);
}
