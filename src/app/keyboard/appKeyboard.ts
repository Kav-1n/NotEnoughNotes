/**
 * The keyboard half that loads after first paint (B12 item 6, bundle ruling of 2026-12-08): `compose()` hands
 * `installAppKeyboard` to `createLazyKeymap`, which imports this module once the page is idle or on the first
 * keydown. Installing builds the matcher, registers the app actions and the `Gestures & shortcuts` overlay's
 * `app.overlay` fill; disposing removes all three.
 */
import type { ActionRegistry } from '@/engine/actions';
import { closeTopOverlay } from '@/ui/overlays';
import { libraryActionHandlers } from '../library/actions';
import { parseHash, screenKindForRoute } from '../router';
import { registerSlotFill } from '../slots';
import { registerAppActions } from './appActions';
import { createKeyHandler } from './keymap';
import type { KeyHandler, KeymapDocument, KeymapPlatform } from './lazyKeymap';
import { ShortcutOverlayHost } from './ShortcutOverlayHost';
import {
  openShortcutOverlay,
  resetShortcutOverlay,
  toggleShortcutOverlay,
} from './shortcutOverlayState';

export interface AppKeyboard extends KeyHandler {
  /** Opens the `Gestures & shortcuts` overlay (B9's Library shortcut-sheet button). */
  openShortcuts(): void;
}

export interface AppKeyboardHost {
  readonly location: { readonly hash: string };
  readonly document: Pick<KeymapDocument, 'activeElement'>;
}

export function installAppKeyboard(
  win: AppKeyboardHost,
  actions: ActionRegistry,
  platform: KeymapPlatform,
): AppKeyboard {
  const handler = createKeyHandler({
    doc: win.document,
    actions,
    closeTopOverlay,
    platform,
    screen: () => {
      const kind = screenKindForRoute(parseHash(win.location.hash));
      return kind === 'gallery' ? 'library' : kind;
    },
  });
  const offs = [
    registerAppActions({
      actions,
      library: libraryActionHandlers,
      toggleShortcuts: toggleShortcutOverlay,
    }),
    registerSlotFill('app.overlay', { id: 'b12.shortcuts', Component: ShortcutOverlayHost }),
  ];
  return {
    ...handler,
    openShortcuts() {
      openShortcutOverlay();
    },
    dispose() {
      handler.dispose();
      for (let i = offs.length - 1; i >= 0; i--) offs[i]?.();
      offs.length = 0;
      resetShortcutOverlay();
    },
  };
}
