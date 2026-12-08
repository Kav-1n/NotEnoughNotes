import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  closeShortcutOverlay,
  getShortcutOverlayState,
  openShortcutOverlay,
  resetShortcutOverlay,
  setShortcutOverlayTab,
  subscribeShortcutOverlay,
  toggleShortcutOverlay,
} from './shortcutOverlayState';

afterEach(() => {
  resetShortcutOverlay();
});

describe('[GEST-4] shortcut overlay state', () => {
  it('starts closed on the keyboard tab', () => {
    expect(getShortcutOverlayState()).toEqual({ open: false, tab: 'keyboard' });
  });

  it('toggles open and closed, and remembers the tab while closed', () => {
    toggleShortcutOverlay();
    expect(getShortcutOverlayState()).toEqual({ open: true, tab: 'keyboard' });
    setShortcutOverlayTab('touch');
    toggleShortcutOverlay();
    expect(getShortcutOverlayState()).toEqual({ open: false, tab: 'touch' });
    openShortcutOverlay('touch');
    expect(getShortcutOverlayState()).toEqual({ open: true, tab: 'touch' });
  });

  it('notifies only on a real change and keeps the snapshot stable otherwise', () => {
    const listener = vi.fn();
    const off = subscribeShortcutOverlay(listener);
    const closed = getShortcutOverlayState();
    closeShortcutOverlay();
    expect(listener).not.toHaveBeenCalled();
    expect(getShortcutOverlayState()).toBe(closed);

    openShortcutOverlay();
    openShortcutOverlay();
    expect(listener).toHaveBeenCalledTimes(1);
    setShortcutOverlayTab('touch');
    setShortcutOverlayTab('touch');
    expect(listener).toHaveBeenCalledTimes(2);

    off();
    closeShortcutOverlay();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('reset closes the overlay and forgets the tab', () => {
    openShortcutOverlay('touch');
    resetShortcutOverlay();
    expect(getShortcutOverlayState()).toEqual({ open: false, tab: 'keyboard' });
  });
});
