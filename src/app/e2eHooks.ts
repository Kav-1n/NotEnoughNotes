import type { E2eWrappedBridge } from '@/platform/testing';
import type { Composition } from './compose';
import type { Router } from './router';
import type { statusStore } from './status';
import type { themeStore } from './theme';

declare global {
  interface NenTestHooks {
    bridge?: E2eWrappedBridge;
    router?: Router;
    theme?: typeof themeStore;
    status?: typeof statusStore;
  }
}

/**
 * E2E-only `window.__nen` test hooks.
 * Dynamically imported by `src/main.tsx` exclusively when `import.meta.env.MODE === 'e2e'`,
 * so Rollup/Rolldown dead-code eliminates it completely from production `dist/`.
 */

let markReady: (() => void) | null = null;

const readyPromise = new Promise<void>((resolve) => {
  markReady = resolve;
});

export interface InstalledE2eHooks {
  readonly resolveReady: () => void;
  setBridge(bridge: E2eWrappedBridge): void;
  setComposition(composition: Composition): void;
}

export function installE2eHooks(version: string, mode: string): InstalledE2eHooks {
  const hooks: NenTestHooks = {
    ready: readyPromise,
    build: {
      version,
      mode,
    },
  };
  window.__nen = hooks;

  return {
    resolveReady: () => {
      markReady?.();
    },
    setBridge(bridge: E2eWrappedBridge) {
      hooks.bridge = bridge;
    },
    setComposition(composition: Composition) {
      hooks.router = composition.router;
      hooks.theme = composition.theme;
      hooks.status = composition.status;
    },
  };
}
