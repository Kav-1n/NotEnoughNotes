import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { InstallCoachMark } from './installHint';
import type { PwaOutdatedReason, PwaStatusSnapshot, PwaStatusStore } from '../pwaEvents';

/**
 * E2E-only `window.__nen.pwa` hook (B14, coordinator ruling 11). Dynamically imported by `src/main.tsx`
 * only when `import.meta.env.MODE === 'e2e'`, so it is absent from `dist/` (`check:dist` forbids `__nen`).
 * It simulates the service-worker events a test cannot trigger reliably and records what the app did with them.
 */
export interface NenPwaInstrumentation {
  /** Number of `SKIP_WAITING` messages sent to the worker. */
  skipWaitingSent: number;
  /** Number of page reloads requested. */
  reloads: number;
  /** Ordered log: `skipWaiting`, `reload`. */
  readonly log: string[];
}

export interface NenPwaHook {
  /** Simulates `onNeedRefresh` (a new worker is waiting). */
  needRefresh(): void;
  /** Simulates this tab seeing the controller change caused by another tab (`onNeedReload`, not initiator). */
  siblingControllerChange(): void;
  /** Dispatches a real cancelable `vite:preloadError` event on `window` and reports `defaultPrevented`. */
  preloadError(): boolean;
  /** Replaces the worker message and the reload with recorders; `onSkipWaiting` runs when the message is sent. */
  instrument(onSkipWaiting?: () => void): NenPwaInstrumentation;
  /** Mounts `InstallCoachMark` (visible) in its own root for geometry/axe checks; returns the unmount function. */
  mountCoachMark(): () => void;
  snapshot(): PwaStatusSnapshot;
  /** Calls `pwaStatus.applyUpdate()` directly. */
  apply(): Promise<string>;
}

declare global {
  interface NenTestHooks {
    pwa?: NenPwaHook;
  }
}

export function installPwaE2eHook(pwa: PwaStatusStore): void {
  const hooks = window.__nen;
  if (hooks === undefined) return;
  const hook: NenPwaHook = {
    needRefresh: () => {
      pwa.notifyNeedRefresh();
    },
    siblingControllerChange: () => {
      pwa.setHadControllerAtBoot(true);
      pwa.notifyControllerChange();
    },
    preloadError: () => {
      const event = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    },
    instrument: (onSkipWaiting) => {
      const inst: NenPwaInstrumentation = { skipWaitingSent: 0, reloads: 0, log: [] };
      pwa.setUpdateHandler(() => {
        inst.skipWaitingSent += 1;
        inst.log.push('skipWaiting');
        onSkipWaiting?.();
        return Promise.resolve();
      });
      pwa.setReloadFn(() => {
        inst.reloads += 1;
        inst.log.push('reload');
      });
      return inst;
    },
    mountCoachMark: () => {
      const host = document.createElement('div');
      host.dataset.testid = 'nen-coach-host';
      document.body.append(host);
      const root = createRoot(host);
      const noop = (): void => undefined;
      root.render(
        createElement(InstallCoachMark, {
          hint: { visible: true, remindLater: noop, dontShowAgain: noop, close: noop },
        }),
      );
      return () => {
        root.unmount();
        host.remove();
      };
    },
    snapshot: () => pwa.getSnapshot(),
    apply: () => pwa.applyUpdate(),
  };
  hooks.pwa = hook;
}

export type { PwaOutdatedReason };
