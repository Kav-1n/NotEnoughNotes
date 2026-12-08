import { createElement, lazy, Suspense, type JSX } from 'react';
import { WELCOME_NOTEBOOK_ID } from '@/model/seed';
import { registerTipDispatcher } from '../editor/hud/fingerDrawTip';
import type { AppServices } from '../services';
import { persistTheme } from '../settings/themePersistence';
import { registerSlotFill, type SlotMap } from '../slots';
import { showToast } from '../status';
import { registerSyncSettingsLink } from '../sync/extensions';
import { themeStore } from '../theme';
import { createTipScheduler } from './tips';

const LazyWelcomeOverlay = lazy(() =>
  import('./WelcomeOverlay').then((mod) => ({ default: mod.WelcomeOverlay })),
);

const activeWelcomeCopies = new Set<string>();

function WelcomeOverlayGate(props: SlotMap['editor.overlay']): JSX.Element | null {
  if (props.notebookId !== WELCOME_NOTEBOOK_ID && !activeWelcomeCopies.has(props.notebookId)) {
    return null;
  }
  return createElement(Suspense, { fallback: null }, createElement(LazyWelcomeOverlay, props));
}

/**
 * Installs B13 onboarding lazily from `compose.ts` (R4): Welcome overlay fill, ONB-2 tip
 * scheduler, B12 finger-draw tip takeover, and B11w Sync settings link.
 */
export function installOnboarding(services: AppServices, win: Window = window): () => void {
  const syncCopies = (): void => {
    activeWelcomeCopies.clear();
    for (const id of services.device.get('onboarding.welcomeCopies')) {
      activeWelcomeCopies.add(id);
    }
  };
  syncCopies();
  const unsubCopies = services.device.subscribe('onboarding.welcomeCopies', syncCopies);

  const unsubTheme = persistTheme(services.device, themeStore);

  const unsubOverlay = registerSlotFill('editor.overlay', {
    id: 'b13.welcomeOverlay',
    order: 40,
    Component: WelcomeOverlayGate,
  });

  const tips = createTipScheduler({
    idle: services.idle,
    device: services.device,
    actions: services.actions,
    showToast,
  });

  const unsubFingerTip = registerTipDispatcher((tip) => {
    tips.dispatchFingerDrawTip(tip);
  });

  const unsubSyncLink = registerSyncSettingsLink(() => {
    win.location.hash = '#/settings/sync';
  });

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.isComposing || e.key === 'Unidentified') return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.length === 1) {
      tips.recordHardwareKeypress();
    }
  };
  win.addEventListener('keydown', onKeyDown, { passive: true });

  const unsubSession = services.session.subscribe(() => {
    const cur = services.session.currentNotebookId;
    if (cur !== null) {
      tips.recordNotebookOpened(cur);
    }
  });

  return () => {
    unsubSession();
    win.removeEventListener('keydown', onKeyDown);
    unsubSyncLink();
    unsubFingerTip();
    tips.dispose();
    unsubOverlay();
    unsubTheme();
    unsubCopies();
    activeWelcomeCopies.clear();
  };
}
