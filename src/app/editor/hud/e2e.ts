import { setHudForcedByHook } from './hudParam';

/** E2E-only `window.__nen.hud` (B12 item 8, J13): shows the HUD without writing `diagnostics.hud`. */
interface NenHudHooks {
  /** `true` forces the HUD on for this session; `false` drops that force (the device setting still applies). */
  setVisible(on: boolean): void;
  /** Whether a HUD panel is on screen. */
  visible(): boolean;
}

declare global {
  interface NenTestHooks {
    hud?: NenHudHooks;
  }
}

export function installHudHooks(): () => void {
  const target = window.__nen;
  const hooks: NenHudHooks = {
    setVisible(on) {
      setHudForcedByHook(on);
    },
    visible: () => document.querySelector('[data-testid="diagnostics-hud"]') !== null,
  };
  if (target) target.hud = hooks;
  return () => {
    setHudForcedByHook(false);
    if (target?.hud === hooks) delete target.hud;
  };
}
