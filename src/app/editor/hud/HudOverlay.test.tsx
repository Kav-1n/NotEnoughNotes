// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine';
import { createTestServices } from '@/test/services';

function fakeEngine(): Engine {
  return {
    getSnapshot: () => ({ mounted: true, readOnly: false, localEditCount: 0 }),
    subscribe: () => () => undefined,
  } as unknown as Engine;
}

describe('[T14l] lazy DiagnosticsHud', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('does not load DiagnosticsHud while diagnostics are off, then loads it when enabled', async () => {
    let loadCount = 0;
    vi.doMock('./DiagnosticsHud', () => {
      loadCount += 1;
      return {
        DiagnosticsHud: () => <div data-testid="mock-diagnostics-hud">HUD</div>,
      };
    });
    const [{ ServicesProvider }, { clearHudForced, setHudForcedByHook }, { HudOverlay }] =
      await Promise.all([import('@/app/services'), import('./hudParam'), import('./HudOverlay')]);
    const handle = await createTestServices();
    try {
      const engine = fakeEngine();
      render(
        <ServicesProvider services={handle.services}>
          <HudOverlay engine={engine} notebookId="nb1" widthClass="expanded" hand="right" />
        </ServicesProvider>,
      );

      expect(loadCount).toBe(0);
      expect(screen.queryByTestId('mock-diagnostics-hud')).toBeNull();

      await act(async () => {
        setHudForcedByHook(true);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(loadCount).toBe(1);
      expect(screen.getByTestId('mock-diagnostics-hud')).not.toBeNull();
    } finally {
      clearHudForced();
      await handle.dispose();
    }
  });

  it('survives a failed DiagnosticsHud chunk load and retries on next enable', async () => {
    let attempts = 0;
    vi.doMock('./DiagnosticsHud', () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline chunk');
      return {
        DiagnosticsHud: () => <div data-testid="mock-diagnostics-hud">HUD</div>,
      };
    });
    const [{ ServicesProvider }, { clearHudForced, setHudForcedByHook }, { HudOverlay }] =
      await Promise.all([import('@/app/services'), import('./hudParam'), import('./HudOverlay')]);
    const handle = await createTestServices();
    try {
      const engine = fakeEngine();
      render(
        <ServicesProvider services={handle.services}>
          <HudOverlay engine={engine} notebookId="nb1" widthClass="expanded" hand="right" />
        </ServicesProvider>,
      );

      await act(async () => {
        setHudForcedByHook(true);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(attempts).toBe(1);
      expect(screen.queryByTestId('mock-diagnostics-hud')).toBeNull();

      act(() => {
        setHudForcedByHook(false);
      });
      await act(async () => {
        setHudForcedByHook(true);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(attempts).toBe(2);
      expect(screen.getByTestId('mock-diagnostics-hud')).not.toBeNull();
    } finally {
      clearHudForced();
      await handle.dispose();
    }
  });
});
