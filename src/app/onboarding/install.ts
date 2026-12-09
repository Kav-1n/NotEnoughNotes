import { createElement, lazy, Suspense, useEffect, useState, type JSX } from 'react';
import { isTransientToolId } from '@/engine/tools/toolsState';
import { WELCOME_NOTEBOOK_ID } from '@/model/seed';
// Tips use editor-catalogue strings (`tip.*`), so this lazy chunk registers the editor catalogue.
import '@/ui/strings/registerEditor';
import { registerTipDispatcher } from '../editor/hud/fingerDrawTip';
import {
  getShortcutOverlayState,
  subscribeShortcutOverlay,
} from '../keyboard/shortcutOverlayState';
import type { Router } from '../router';
import type { AppServices } from '../services';
import { persistTheme } from '../settings/themePersistence';
import { registerSlotFill, type SlotMap } from '../slots';
import { showToast } from '../status';
import { registerSyncSettingsLink } from '../sync/extensions';
import { themeStore } from '../theme';
import { registerOnboardingEngineContext, unregisterOnboardingEngineContext } from './engineBridge';
import { createTipScheduler, type TipScheduler } from './tips';

const LazyWelcomeOverlay = lazy(() =>
  import('./WelcomeOverlay').then((mod) => ({ default: mod.WelcomeOverlay })),
);

const USER_TOOL_PICK_WINDOW_MS = 250;

export function isEditableKeyTarget(target: EventTarget | null): boolean {
  if (target === null || typeof Element === 'undefined' || !(target instanceof Element)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if ('isContentEditable' in target && (target as HTMLElement).isContentEditable) return true;
  return target.closest('[contenteditable="true"], [contenteditable=""]') !== null;
}

/**
 * Installs B13 onboarding lazily from `compose.ts` (R4): Welcome overlay fill, ONB-2 tip
 * scheduler + toolbar/radial/shortcut triggers (ruling 6), the shortcut overlay as learning the
 * shortcuts tip (T11c), B12 finger-draw tip takeover, theme persistence, and the single
 * router-backed B11w Sync settings link (ruling 14).
 */
export function installOnboarding(
  services: AppServices,
  router?: Pick<Router, 'navigate'>,
  win: Window = window,
): () => void {
  const activeWelcomeCopies = new Set<string>();
  const syncCopies = (): void => {
    activeWelcomeCopies.clear();
    for (const id of services.device.get('onboarding.welcomeCopies')) {
      activeWelcomeCopies.add(id);
    }
  };
  syncCopies();
  const unsubCopies = services.device.subscribe('onboarding.welcomeCopies', syncCopies);

  const unsubTheme = persistTheme(services.device, themeStore);

  const tips: TipScheduler = createTipScheduler({
    idle: services.idle,
    device: services.device,
    actions: services.actions,
    showToast,
  });

  // Ruling 6: track user-initiated tool picks (toolbar, radial menu, or shortcut) and toolbar Undo taps.
  let userToolPickDeadline = 0;

  const onClickCapture = (ev: MouseEvent): void => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-testid="welcome-overlay"]') !== null) return;
    if (target.closest('[data-item-id="undo"]') !== null) {
      tips.recordUndoTap();
      return;
    }
    if (
      target.closest('[data-item-id]') !== null ||
      target.closest('[role="menu"] [role="menuitem"]') !== null
    ) {
      userToolPickDeadline = performance.now() + USER_TOOL_PICK_WINDOW_MS;
    }
  };
  win.addEventListener('click', onClickCapture, { capture: true, passive: true });

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.isComposing || e.key === 'Unidentified') return;
    if (isEditableKeyTarget(e.target)) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.length === 1) {
      tips.recordHardwareKeypress();
      const target = e.target;
      if (
        !(target instanceof Element) ||
        target.closest('[data-testid="welcome-overlay"]') === null
      ) {
        userToolPickDeadline = performance.now() + USER_TOOL_PICK_WINDOW_MS;
      }
    }
  };
  win.addEventListener('keydown', onKeyDown, { capture: true, passive: true });

  // T11c: opening `Gestures & shortcuts` by any route (⌘/, the editor's More menu, the Library's shortcut-sheet
  // button) counts as having learned the shortcuts tip. This chunk loads lazily, so the overlay may already be open.
  const onShortcutOverlay = (): void => {
    if (getShortcutOverlayState().open) tips.recordShortcutOverlayOpened();
  };
  onShortcutOverlay();
  const unsubShortcutOverlay = subscribeShortcutOverlay(onShortcutOverlay);

  const unsubExtension = services.extensions.register('b13.onboarding', (ctx) => {
    registerOnboardingEngineContext(ctx);
    let lastNonTransientTool = ctx.engine.getSnapshot('tool').activeId;
    const unsubTool = ctx.engine.subscribe('tool', () => {
      const nextId = ctx.engine.getSnapshot('tool').activeId;
      if (nextId === null || isTransientToolId(nextId)) {
        userToolPickDeadline = 0;
        return;
      }
      if (nextId === lastNonTransientTool) return;
      lastNonTransientTool = nextId;
      if (performance.now() <= userToolPickDeadline) {
        userToolPickDeadline = 0;
        tips.recordToolSwitch(nextId);
      }
    });
    return {
      destroy: () => {
        unsubTool();
        unregisterOnboardingEngineContext(ctx.engine);
      },
    };
  });

  function WelcomeOverlayGate(props: SlotMap['editor.overlay']): JSX.Element | null {
    const [hiddenByCompletion, setHiddenByCompletion] = useState<boolean>(() =>
      services.device.get('onboarding.completed'),
    );
    useEffect(
      () =>
        services.device.subscribe('onboarding.completed', () => {
          if (!services.device.get('onboarding.completed')) {
            setHiddenByCompletion(false);
          }
        }),
      [],
    );
    if (props.notebookId !== WELCOME_NOTEBOOK_ID && !activeWelcomeCopies.has(props.notebookId)) {
      return null;
    }
    if (hiddenByCompletion) {
      return null;
    }
    return createElement(
      Suspense,
      { fallback: null },
      createElement(LazyWelcomeOverlay, { ...props, ...(router !== undefined ? { router } : {}) }),
    );
  }

  const unsubOverlay = registerSlotFill('editor.overlay', {
    id: 'b13.welcomeOverlay',
    order: 40,
    Component: WelcomeOverlayGate,
  });

  const unsubFingerTip = registerTipDispatcher((tip) => {
    tips.dispatchFingerDrawTip(tip);
  });

  const unsubSyncLink = registerSyncSettingsLink(() => {
    if (router) {
      router.navigate({ kind: 'settings', section: 'sync' });
    } else {
      win.location.hash = '#/settings/sync';
    }
  });

  const unsubSession = services.session.subscribe(() => {
    const cur = services.session.currentNotebookId;
    if (cur !== null) {
      tips.recordNotebookOpened(cur);
    }
  });

  return () => {
    unsubSession();
    unsubShortcutOverlay();
    win.removeEventListener('keydown', onKeyDown, { capture: true });
    win.removeEventListener('click', onClickCapture, { capture: true });
    unsubSyncLink();
    unsubFingerTip();
    tips.dispose();
    unsubOverlay();
    unsubExtension();
    unsubTheme();
    unsubCopies();
    activeWelcomeCopies.clear();
  };
}
