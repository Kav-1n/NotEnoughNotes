import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestServices } from '@/test/services';
import { t } from '@/ui/strings';
import { type AppServices, ServicesProvider } from '../services';
import { resetSlots, Slot } from '../slots';
import { APP_ACTION_IDS, SHORTCUTS_ACTION_ID } from './appActions';
import type { AppKeyboard } from './appKeyboard';
import { createLazyKeymap, type LazyKeymap } from './lazyKeymap';
import { getShortcutOverlayState, resetShortcutOverlay } from './shortcutOverlayState';

afterEach(() => {
  cleanup();
  resetShortcutOverlay();
  resetSlots();
});

function press(init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  document.body.dispatchEvent(event);
  return event;
}

/** The composition step 5 wiring (`compose.ts`): a real lazy keymap importing the real module. */
async function mount(): Promise<{
  readonly handle: Awaited<ReturnType<typeof createTestServices>>;
  readonly keymap: LazyKeymap<AppKeyboard>;
}> {
  const handle = await createTestServices();
  const { actions } = handle.services;
  const keymap = createLazyKeymap({
    target: window,
    doc: document,
    platform: 'apple',
    idle: () => () => undefined,
    load: async () => {
      const { installAppKeyboard } = await import('./appKeyboard');
      return (platform) => installAppKeyboard(window, actions, platform);
    },
  });
  render(
    <ServicesProvider services={handle.services as unknown as AppServices}>
      <Slot name="app.overlay" />
    </ServicesProvider>,
  );
  return { handle, keymap };
}

describe('[GEST-4] installAppKeyboard, loaded by createLazyKeymap', () => {
  it('opens the shortcuts overlay on the first ⌘/, the press that starts the import', async () => {
    const { handle, keymap } = await mount();
    const { actions } = handle.services;

    await act(async () => {
      const slash = press({ key: '/', code: 'Slash', metaKey: true });
      // Nothing is loaded yet: the press is queued, not dropped.
      expect(slash.defaultPrevented).toBe(false);
      expect(actions.get(SHORTCUTS_ACTION_ID)).toBeUndefined();
      expect(getShortcutOverlayState().open).toBe(false);
      await keymap.whenLoaded();
    });

    expect(getShortcutOverlayState().open).toBe(true);
    expect(await screen.findByRole('dialog', { name: t('shortcuts.title') })).toBeTruthy();

    keymap.dispose();
    await handle.dispose();
  });

  it('prevents the Escape it handles (closing the overlay) but not one no step takes, and never stops it', async () => {
    const { handle, keymap } = await mount();
    const keyboard = await keymap.whenLoaded();
    act(() => {
      keyboard?.openShortcuts();
    });
    expect(await screen.findByRole('dialog', { name: t('shortcuts.title') })).toBeTruthy();

    const bubbled: boolean[] = [];
    const onBubble = (event: KeyboardEvent): void => {
      bubbled.push(event.defaultPrevented);
    };
    document.addEventListener('keydown', onBubble);
    let handled: KeyboardEvent | undefined;
    act(() => {
      handled = press({ key: 'Escape', code: 'Escape' });
    });
    expect(handled?.defaultPrevented).toBe(true);
    expect(getShortcutOverlayState().open).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();

    const unhandled = press({ key: 'Escape', code: 'Escape' });
    expect(unhandled.defaultPrevented).toBe(false);
    expect(bubbled).toEqual([true, false]);

    document.removeEventListener('keydown', onBubble);
    keymap.dispose();
    await handle.dispose();
  });

  it('registers the app actions while installed and removes them, the overlay fill and its state on dispose', async () => {
    const { handle, keymap } = await mount();
    const { actions } = handle.services;
    const keyboard = await keymap.whenLoaded();
    expect(APP_ACTION_IDS.map((id) => actions.get(id)?.id)).toEqual([...APP_ACTION_IDS]);
    act(() => {
      keyboard?.openShortcuts();
    });
    expect(await screen.findByRole('dialog', { name: t('shortcuts.title') })).toBeTruthy();

    act(() => {
      keymap.dispose();
    });
    expect(APP_ACTION_IDS.map((id) => actions.get(id))).toEqual(
      APP_ACTION_IDS.map(() => undefined),
    );
    expect(getShortcutOverlayState().open).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => {
      press({ key: '/', code: 'Slash', metaKey: true });
    });
    expect(getShortcutOverlayState().open).toBe(false);
    await handle.dispose();
  });
});
