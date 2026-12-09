/**
 * Publishes live editor bottom-chrome heights to CSS custom properties on `:root` (RM1):
 * - `--nen-audio-banner-top`: distance from viewport bottom to the top of any active B8 banner,
 *   so `RecordingPill` lifts cleanly above the quota SafetyBanner with an 8 pt gap.
 * - `--nen-editor-bottom-clearance`: extra bottom offset added by `.toast` in `Overlays.module.css`
 *   so toasts sit 8 pt above the tallest active editor bottom chrome (banner, audio overlay, or
 *   bottom-docked toolbar), and reset cleanly to `0px` when the editor unmounts (Library keeps its
 *   default toast offset).
 */

const BASE_TOAST_BOTTOM_PX = 76; // 24 (bottomSafeMin) + 44 (touchMin) + 8 (space-2)
const CLEARANCE_GAP_PX = 8;

const state = {
  bannerTop: 0,
  overlayTop: 0,
  bottomDockTop: 0,
  editorRouteActive: true,
};

const bannerListeners = new Set<() => void>();

export function subscribeBannerTop(cb: () => void): () => void {
  bannerListeners.add(cb);
  return () => {
    bannerListeners.delete(cb);
  };
}

function applyClearance(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;

  // Rt7: when another screen (e.g. Settings) overlays the inert editor, drop editor clearance
  if (!state.editorRouteActive) {
    root.removeProperty('--nen-audio-banner-top');
    root.removeProperty('--nen-editor-bottom-clearance');
    return;
  }

  if (state.bannerTop > 0) {
    root.setProperty('--nen-audio-banner-top', `${String(Math.ceil(state.bannerTop))}px`);
  } else {
    root.removeProperty('--nen-audio-banner-top');
  }

  const maxBottomChromeTop = Math.max(state.bannerTop, state.overlayTop, state.bottomDockTop);
  const extraClearance =
    maxBottomChromeTop > 0
      ? Math.max(0, Math.ceil(maxBottomChromeTop + CLEARANCE_GAP_PX - BASE_TOAST_BOTTOM_PX))
      : 0;

  if (extraClearance > 0) {
    root.setProperty('--nen-editor-bottom-clearance', `${String(extraClearance)}px`);
  } else {
    root.removeProperty('--nen-editor-bottom-clearance');
  }
}

export function setEditorRouteActive(active: boolean): void {
  if (state.editorRouteActive !== active) {
    state.editorRouteActive = active;
    applyClearance();
  }
}

export function setBannerBottomTop(px: number): void {
  const next = Number.isFinite(px) && px > 0 ? Math.ceil(px) : 0;
  if (state.bannerTop !== next) {
    state.bannerTop = next;
    applyClearance();
    for (const cb of bannerListeners) cb();
  }
}

export function setAudioOverlayBottomTop(px: number): void {
  const next = Number.isFinite(px) && px > 0 ? Math.ceil(px) : 0;
  if (state.overlayTop !== next) {
    state.overlayTop = next;
    applyClearance();
  }
}

export function setBottomDockTop(px: number): void {
  const next = Number.isFinite(px) && px > 0 ? Math.ceil(px) : 0;
  if (state.bottomDockTop !== next) {
    state.bottomDockTop = next;
    applyClearance();
  }
}

export function measureTopFromViewportBottom(el: HTMLElement | null): number {
  if (!el || typeof window === 'undefined') return 0;
  const rect = el.getBoundingClientRect();
  if (rect.height <= 0 || rect.width <= 0) return 0;
  return Math.max(0, Math.ceil(window.innerHeight - rect.top));
}
