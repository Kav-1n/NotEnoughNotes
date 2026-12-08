/**
 * Structural fake of the app keymap (`src/app/keyboard/keymap.ts`, B12 item 6) for `TestServices.keymap`. `src/test`
 * never imports `src/app`, so this mirrors the app's display formatting without listeners;
 * `src/app/keyboard/keymap.test.ts` asserts it formats exactly like the app keymap, and `services.test.tsx` asserts
 * mutual assignability through `TestServices`/`AppServices`. Keymap behaviour tests build the real `createKeymap`
 * over a fake target instead.
 */
import { ariaKeyShortcuts, type Shortcut } from '@/engine/actions';
import { t } from '@/ui/strings';

export type TestKeymapPlatform = 'apple' | 'other';

export interface TestKeymapConflict {
  readonly chord: string;
  readonly ids: readonly [string, string];
}

export interface TestKeymap {
  readonly platform: TestKeymapPlatform;
  formatShortcut(shortcut: Shortcut): string;
  ariaKeyShortcuts(shortcuts: readonly Shortcut[] | undefined): string | undefined;
  conflicts(): readonly TestKeymapConflict[];
  dispose(): void;
}

const GLYPHS: Readonly<Record<string, string>> = {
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
  return GLYPHS[key] ?? (key.length === 1 ? key.toUpperCase() : key);
}

function format(shortcut: Shortcut, platform: TestKeymapPlatform): string {
  const key = keyLabel(shortcut.key);
  if (platform === 'apple') {
    return `${shortcut.alt === true ? '⌥' : ''}${shortcut.shift === true ? '⇧' : ''}${
      shortcut.mod === true ? '⌘' : ''
    }${key}`;
  }
  return [
    ...(shortcut.mod === true ? ['Ctrl'] : []),
    ...(shortcut.alt === true ? ['Alt'] : []),
    ...(shortcut.shift === true ? ['Shift'] : []),
    key,
  ].join('+');
}

export function createTestKeymap(platform: TestKeymapPlatform = 'apple'): TestKeymap {
  return {
    platform,
    formatShortcut: (shortcut) => format(shortcut, platform),
    ariaKeyShortcuts: (shortcuts) => ariaKeyShortcuts(shortcuts, platform),
    conflicts: () => [],
    dispose: () => undefined,
  };
}
