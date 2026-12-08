/**
 * Session-only ways to force the INK-9 diagnostics HUD on (B12 item 8, J13), next to the persisted device setting
 * `diagnostics.hud`: the `?hud=1` launch flag (`launchFlag.ts`, noted by `compose()`) and the e2e-only
 * `window.__nen.hud` hook. Neither ever writes `diagnostics.hud`; both last until the session ends or the `⌥⇧⌘D`
 * toggle hides the HUD.
 */
import { dropHudLaunch, hudLaunch } from './launchFlag';

let fromHook = false;
const listeners = new Set<() => void>();

/** Whether `?hud=1` or the e2e hook forces the HUD on. */
export function isHudForced(): boolean {
  return hudLaunch() || fromHook;
}

function change(apply: () => void): void {
  const before = isHudForced();
  apply();
  if (before === isHudForced()) return;
  for (const listener of [...listeners]) listener();
}

/** The e2e hook's switch (`window.__nen.hud.setVisible`); the launch flag is left alone. */
export function setHudForcedByHook(on: boolean): void {
  change(() => {
    fromHook = on;
  });
}

/** Drops every session force (the `⌥⇧⌘D` toggle hiding the HUD, and tests). */
export function clearHudForced(): void {
  change(() => {
    fromHook = false;
    dropHudLaunch();
  });
}

export function subscribeHudForced(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
