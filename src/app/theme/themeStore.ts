import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface ThemeState {
  readonly theme: ThemePreference;
  readonly reduceTransparency: boolean;
  setTheme(theme: ThemePreference): void;
  setReduceTransparency(reduce: boolean): void;
  reset(): void;
}

const INITIAL_THEME_DATA = {
  theme: 'system' as ThemePreference,
  reduceTransparency: false,
};

/**
 * In-memory appearance store (`src/app/theme/themeStore.ts`).
 * B13 persists these preferences and renders the Settings -> General controls.
 * Note: U1 never sets `data-contrast` (B15 owns native contrast bridging).
 */
export const themeStore = createStore<ThemeState>((set) => ({
  ...INITIAL_THEME_DATA,

  setTheme(theme) {
    set({ theme });
  },

  setReduceTransparency(reduceTransparency) {
    set({ reduceTransparency });
  },

  reset() {
    set({ ...INITIAL_THEME_DATA });
  },
}));

export function useThemeStore<T>(selector: (state: ThemeState) => T): T {
  return useStore(themeStore, selector);
}

export function resetThemeStore(): void {
  themeStore.getState().reset();
}
