/**
 * E2E-only `window.__nen` test hooks.
 * Dynamically imported by `src/main.tsx` exclusively when `import.meta.env.MODE === 'e2e'`,
 * so Rollup/Rolldown dead-code eliminates it completely from production `dist/`.
 */

let markReady: (() => void) | null = null;

const readyPromise = new Promise<void>((resolve) => {
  markReady = resolve;
});

export function installE2eHooks(version: string, mode: string): { resolveReady: () => void } {
  window.__nen = {
    ready: readyPromise,
    build: {
      version,
      mode,
    },
  };

  return {
    resolveReady: () => {
      markReady?.();
    },
  };
}
