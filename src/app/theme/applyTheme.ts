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
  const win = doc.defaultView;
  let raf1: number | null = null;
  let raf2: number | null = null;
  let lastTheme: ThemePreference = themeStore.getState().theme;

  const cancelSuppressionFrames = (): void => {
    if (win && raf1 !== null) {
      win.cancelAnimationFrame(raf1);
      raf1 = null;
    }
    if (win && raf2 !== null) {
      win.cancelAnimationFrame(raf2);
      raf2 = null;
    }
  };

  const suppressTransitions = (): void => {
    const root = doc.documentElement;
    cancelSuppressionFrames();
    root.setAttribute('data-theme-switching', 'true');
    if (win && typeof win.requestAnimationFrame === 'function') {
      raf1 = win.requestAnimationFrame(() => {
        raf1 = null;
        raf2 = win.requestAnimationFrame(() => {
          raf2 = null;
          root.removeAttribute('data-theme-switching');
        });
      });
    } else {
      root.removeAttribute('data-theme-switching');
    }
  };

  const applyCurrent = (): void => {
    const s = themeStore.getState();
    applyThemeToDocument(s.theme, s.reduceTransparency, doc);
  };

  applyCurrent();

  const unsubStore = themeStore.subscribe((next) => {
    if (next.theme !== lastTheme) {
      lastTheme = next.theme;
      suppressTransitions();
    }
    applyThemeToDocument(next.theme, next.reduceTransparency, doc);
  });

  const mediaQuery =
    win && typeof win.matchMedia === 'function'
      ? win.matchMedia('(prefers-color-scheme: dark)')
      : null;

  const onMediaChange = (): void => {
    const s = themeStore.getState();
    if (s.theme !== 'system') return;
    suppressTransitions();
    applyThemeToDocument(s.theme, s.reduceTransparency, doc);
  };

  mediaQuery?.addEventListener('change', onMediaChange);

  return () => {
    unsubStore();
    mediaQuery?.removeEventListener('change', onMediaChange);
    cancelSuppressionFrames();
    doc.documentElement.removeAttribute('data-theme-switching');
  };
}
