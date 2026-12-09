// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_COLORS } from '@/design/tokens';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { createTestServices } from '@/test/services';
import { bindThemeToDocument, resetThemeStore, themeStore } from '../theme';
import {
  hydrateTheme,
  persistTheme,
  THEME_HINT_KEY,
  writeThemeHint,
  type StorageLike,
} from './themePersistence';

function makeMemoryStorage(): StorageLike & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function installThemeColorMetas(doc: Document): void {
  doc.head.replaceChildren();
  const light = doc.createElement('meta');
  light.setAttribute('name', 'theme-color');
  light.setAttribute('media', '(prefers-color-scheme: light)');
  light.setAttribute('content', THEME_COLORS.light.bg.app);

  const dark = doc.createElement('meta');
  dark.setAttribute('name', 'theme-color');
  dark.setAttribute('media', '(prefers-color-scheme: dark)');
  dark.setAttribute('content', THEME_COLORS.dark.bg.app);

  doc.head.append(light, dark);
}

describe('[SET-1] themePersistence, pre-JS theme-hint.js, and transition suppression', () => {
  beforeEach(() => {
    resetThemeStore();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-reduce-transparency');
    document.documentElement.removeAttribute('data-theme-switching');
    installThemeColorMetas(document);
  });

  afterEach(() => {
    resetThemeStore();
    vi.restoreAllMocks();
  });

  it('hydrates theme and reduceTransparency from device before bindThemeToDocument and mirrors nen.themeHint', async () => {
    const handle = await createTestServices();
    const storage = makeMemoryStorage();
    try {
      await handle.services.device.set('appearance.theme', 'dark');
      await handle.services.device.set('appearance.reduceTransparency', true);

      hydrateTheme(handle.services.device, themeStore, storage);
      expect(themeStore.getState().theme).toBe('dark');
      expect(themeStore.getState().reduceTransparency).toBe(true);
      expect(storage.getItem(THEME_HINT_KEY)).toBe('dark');

      const unbind = bindThemeToDocument(document);
      try {
        expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
        expect(document.documentElement.getAttribute('data-reduce-transparency')).toBe('true');
        const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
        expect(metas.map((m) => m.getAttribute('content'))).toEqual([
          THEME_COLORS.dark.bg.app,
          THEME_COLORS.dark.bg.app,
        ]);
      } finally {
        unbind();
      }
    } finally {
      await handle.dispose();
    }
  });

  it('persists store changes to device and updates/removes nen.themeHint (system removes hint)', async () => {
    const handle = await createTestServices();
    const storage = makeMemoryStorage();
    const unsubPersist = persistTheme(handle.services.device, themeStore, storage);
    try {
      themeStore.getState().setTheme('light');
      expect(handle.services.device.get('appearance.theme')).toBe('light');
      expect(storage.getItem(THEME_HINT_KEY)).toBe('light');

      themeStore.getState().setTheme('system');
      expect(handle.services.device.get('appearance.theme')).toBe('system');
      expect(storage.getItem(THEME_HINT_KEY)).toBeNull();

      themeStore.getState().setReduceTransparency(true);
      expect(handle.services.device.get('appearance.reduceTransparency')).toBe(true);
    } finally {
      unsubPersist();
      await handle.dispose();
    }
  });

  it('falls back to default on invalid stored values and swallows throwing storage errors', async () => {
    const handle = await createTestServices({
      sharedDeviceStore: new Map([
        ['appearance.theme', 'neon-purple'],
        ['appearance.reduceTransparency', 'yes'],
      ]),
    });
    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    try {
      expect(handle.services.device.get('appearance.theme')).toBe('system');
      expect(handle.services.device.get('appearance.reduceTransparency')).toBe(false);
      expect(() => {
        hydrateTheme(handle.services.device, themeStore, throwingStorage);
        writeThemeHint('dark', throwingStorage);
      }).not.toThrow();
    } finally {
      await handle.dispose();
    }
  });

  it('sets data-theme-switching on explicit switch and OS media change, removes 2 rAFs later, and extends on second switch', () => {
    const rafQueue: { id: number; cb: FrameRequestCallback }[] = [];
    let nextRafId = 1;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    });

    const origDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    const mediaHolder: { listener: (() => void) | null } = { listener: null };
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: false,
        media: '(prefers-color-scheme: dark)',
        addEventListener: (_event: string, listener: () => void) => {
          mediaHolder.listener = listener;
        },
        removeEventListener: () => {
          mediaHolder.listener = null;
        },
      })),
    });

    const flushFrame = (): void => {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) {
        item.cb(16);
      }
    };

    const unbind = bindThemeToDocument(document);
    try {
      expect(document.documentElement.hasAttribute('data-theme-switching')).toBe(false);

      // Explicit switch sets data-theme-switching immediately
      themeStore.getState().setTheme('dark');
      expect(document.documentElement.getAttribute('data-theme-switching')).toBe('true');
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

      // Frame 1: still set
      flushFrame();
      expect(document.documentElement.getAttribute('data-theme-switching')).toBe('true');

      // Second switch inside the window cancels previous frame and starts a fresh 2-frame window
      themeStore.getState().setTheme('light');
      expect(document.documentElement.getAttribute('data-theme-switching')).toBe('true');
      flushFrame();
      expect(document.documentElement.getAttribute('data-theme-switching')).toBe('true');
      flushFrame();
      expect(document.documentElement.hasAttribute('data-theme-switching')).toBe(false);

      // OS media change while theme === 'system' also suppresses transitions for 2 frames
      themeStore.getState().setTheme('system');
      flushFrame();
      flushFrame();
      expect(document.documentElement.hasAttribute('data-theme-switching')).toBe(false);

      mediaHolder.listener?.();
      expect(document.documentElement.getAttribute('data-theme-switching')).toBe('true');
      flushFrame();
      expect(document.documentElement.getAttribute('data-theme-switching')).toBe('true');
      flushFrame();
      expect(document.documentElement.hasAttribute('data-theme-switching')).toBe(false);
    } finally {
      unbind();
      if (origDescriptor) {
        Object.defineProperty(window, 'matchMedia', origDescriptor);
      } else {
        Reflect.deleteProperty(window, 'matchMedia');
      }
    }
  });

  it('public/theme-hint.js handles dark, light, absent, and throwing localStorage cleanly', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const scriptSource = fs.readFileSync(
      path.join(getRepoRoot(), 'public', 'theme-hint.js'),
      'utf8',
    );
    const runHintScript = (): void => {
      // Execute the classic same-origin pre-JS script inside jsdom by appending a script tag.
      const script = document.createElement('script');
      script.textContent = scriptSource;
      document.head.append(script);
      script.remove();
    };

    // 1. Dark hint
    window.localStorage.setItem(THEME_HINT_KEY, 'dark');
    runHintScript();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    const darkMetas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    expect(darkMetas.map((m) => m.getAttribute('content'))).toEqual(['#101011', '#101011']);

    // 2. Light hint
    window.localStorage.setItem(THEME_HINT_KEY, 'light');
    runHintScript();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    const lightMetas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    expect(lightMetas.map((m) => m.getAttribute('content'))).toEqual(['#F9FAFB', '#F9FAFB']);

    // 3. Absent hint leaves data-theme untouched
    document.documentElement.removeAttribute('data-theme');
    window.localStorage.removeItem(THEME_HINT_KEY);
    runHintScript();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);

    // 4. Throwing localStorage does not throw
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Blocked in private mode');
    });
    expect(() => {
      runHintScript();
    }).not.toThrow();
    getItemSpy.mockRestore();
  });

  it('public/theme-hint.js theme-color literals match THEME_COLORS.dark.bg.app and THEME_COLORS.light.bg.app', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const scriptSource = fs.readFileSync(
      path.join(getRepoRoot(), 'public', 'theme-hint.js'),
      'utf8',
    );
    const match = /hint\s*===\s*'dark'\s*\?\s*'(#[0-9a-fA-F]{6})'\s*:\s*'(#[0-9a-fA-F]{6})'/.exec(
      scriptSource,
    );
    expect(match).not.toBeNull();
    expect(match?.[1]?.toUpperCase()).toBe(THEME_COLORS.dark.bg.app.toUpperCase());
    expect(match?.[2]?.toUpperCase()).toBe(THEME_COLORS.light.bg.app.toUpperCase());
  });
});
