/**
 * Display form of keyboard shortcuts (B12 item 6, `components.md` §6.1). It loads with the `Gestures & shortcuts`
 * overlay, outside the Library entry (bundle ruling of 2026-12-08); `AppServices.keymap.platform` says which form.
 * `aria-keyshortcuts` values come from `ariaKeyShortcuts` in `@/engine/actions`.
 */
import type { Shortcut } from '@/engine/actions';
import { t } from '@/ui/strings';
import type { KeymapPlatform } from './lazyKeymap';

const KEY_GLYPHS: Readonly<Record<string, string>> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Backspace: '⌫',
  Delete: '⌦',
  Enter: '↩',
  Tab: '⇥',
};

function keyLabel(key: string): string {
  if (key === ' ') return t('shortcuts.keySpace');
  if (key === 'PageUp') return t('shortcuts.keyPageUp');
  if (key === 'PageDown') return t('shortcuts.keyPageDown');
  return KEY_GLYPHS[key] ?? (key.length === 1 ? key.toUpperCase() : key);
}

/** `⇧⌘Z` on Apple platforms (modifier order ⌥⇧⌘), `Ctrl+Shift+Z` elsewhere (`Ctrl+Alt+Shift+`). */
export function formatShortcut(shortcut: Shortcut, platform: KeymapPlatform): string {
  const { mod, alt, shift } = shortcut;
  const key = keyLabel(shortcut.key);
  if (platform === 'apple') {
    return `${alt === true ? '⌥' : ''}${shift === true ? '⇧' : ''}${mod === true ? '⌘' : ''}${key}`;
  }
  return `${mod === true ? 'Ctrl+' : ''}${alt === true ? 'Alt+' : ''}${shift === true ? 'Shift+' : ''}${key}`;
}
