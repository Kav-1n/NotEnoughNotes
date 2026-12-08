import { describe, expect, it } from 'vitest';
import { ariaKeyShortcuts, type Shortcut } from '@/engine/actions';
import { formatShortcut } from './format';

describe('[GEST-4] formatShortcut', () => {
  it.each([
    [{ key: 'z', mod: true, shift: true }, '⇧⌘Z', 'Ctrl+Shift+Z'],
    [{ key: 'd', mod: true, shift: true, alt: true }, '⌥⇧⌘D', 'Ctrl+Alt+Shift+D'],
    [{ key: '/', mod: true }, '⌘/', 'Ctrl+/'],
    [{ key: '\\', mod: true }, '⌘\\', 'Ctrl+\\'],
    [{ key: '=', mod: true }, '⌘=', 'Ctrl+='],
    [{ key: 'ArrowLeft' }, '←', '←'],
    [{ key: 'ArrowUp', alt: true }, '⌥↑', 'Alt+↑'],
    [{ key: 'Backspace' }, '⌫', '⌫'],
    [{ key: 'Delete' }, '⌦', '⌦'],
    [{ key: 'Enter', mod: true }, '⌘↩', 'Ctrl+↩'],
    [{ key: 'Tab', shift: true }, '⇧⇥', 'Shift+⇥'],
    [{ key: ' ' }, 'Space', 'Space'],
    [{ key: 'PageUp' }, 'Page Up', 'Page Up'],
    [{ key: 'PageDown', shift: true }, '⇧Page Down', 'Shift+Page Down'],
    [{ key: 'Escape' }, 'Escape', 'Escape'],
  ] satisfies readonly (readonly [Shortcut, string, string])[])(
    'formats %o as %s and %s',
    (shortcut, apple, other) => {
      expect(formatShortcut(shortcut, 'apple')).toBe(apple);
      expect(formatShortcut(shortcut, 'other')).toBe(other);
    },
  );

  it('writes modifiers in the platform order whatever the declaration order', () => {
    const shortcut: Shortcut = { shift: true, alt: true, mod: true, key: 'k' };
    expect(formatShortcut(shortcut, 'apple')).toBe('⌥⇧⌘K');
    expect(formatShortcut(shortcut, 'other')).toBe('Ctrl+Alt+Shift+K');
  });

  it('names the same modifiers as aria-keyshortcuts for each platform', () => {
    const shortcut: Shortcut = { key: 'z', mod: true, shift: true };
    expect(ariaKeyShortcuts([shortcut], 'apple')).toBe('Meta+Shift+Z');
    expect(formatShortcut(shortcut, 'apple')).toBe('⇧⌘Z');
    expect(ariaKeyShortcuts([shortcut], 'other')).toBe('Control+Shift+Z');
    expect(formatShortcut(shortcut, 'other')).toBe('Ctrl+Shift+Z');
  });
});
