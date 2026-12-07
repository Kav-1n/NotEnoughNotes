import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BRAND_META, INK_TOKENS, PAPER_TOKENS, THEME_COLORS } from '@/design/tokens';
import { App } from './App';
import { pwaStatus } from './pwaEvents';

afterEach(() => {
  cleanup();
});

describe('Minimal branded shell (<App />)', () => {
  it('renders accessible header and main landmarks with NotEnoughNotes branding', () => {
    render(<App />);

    const banner = screen.getByRole('banner');
    expect(banner).toBeTruthy();

    const main = screen.getByRole('main');
    expect(main).toBeTruthy();
    expect(main.children.length).toBe(0);

    const heading = screen.getByRole('heading', { level: 1, name: 'NotEnoughNotes' });
    expect(heading).toBeTruthy();

    expect(screen.getByText('Made by Kav1n')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Skip to main content/i })).toBeTruthy();
  });

  it('matches generated design token metadata and adaptive ink constants', () => {
    expect(BRAND_META.brandName).toBe('NotEnoughNotes');
    expect(BRAND_META.brandSubtitle).toBe('Made by Kav1n');
    expect(THEME_COLORS.light.bg.app).toBe('#F8F7FC');
    expect(THEME_COLORS.dark.bg.app).toBe('#191820');
    expect(PAPER_TOKENS.dark.surface).toBe('#222129');
    expect(INK_TOKENS.highlighter.yellow.lightBlend).toBe('multiply');
    expect(INK_TOKENS.highlighter.yellow.darkBlend).toBe('screen');
  });

  it('notifies PWA lifecycle subscribers and forwards update requests', async () => {
    const listener = vi.fn();
    const updateHandler = vi.fn(() => Promise.resolve());
    const unsubscribe = pwaStatus.subscribe(listener);

    pwaStatus.setUpdateHandler(updateHandler);
    pwaStatus.notifyOfflineReady();
    pwaStatus.notifyOfflineReady(); // idempotent duplicate
    pwaStatus.notifyNeedRefresh();
    pwaStatus.notifyNeedRefresh(); // idempotent duplicate

    expect(pwaStatus.getSnapshot()).toEqual({ needRefresh: true, offlineReady: true });
    expect(listener).toHaveBeenCalledTimes(2);

    await pwaStatus.applyUpdate();
    expect(updateHandler).toHaveBeenCalledWith(true);
    unsubscribe();
  });
});
