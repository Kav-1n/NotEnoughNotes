/**
 * Session-only ways to force the INK-9 diagnostics HUD on (B12 item 8, J13), next to the persisted device setting
 * `diagnostics.hud`: the `?hud=1` launch flag, which `compose()` notes from the launch hash (and query) before the
 * router normalizes the URL, and the e2e-only `window.__nen.hud` hook. Neither ever writes `diagnostics.hud`; both
 * last until the session ends or the `⌥⇧⌘D` toggle hides the HUD.
 */

const HUD_PARAM_RE = /[?&]hud=1(?:&|$)/;

let fromParam = false;
let fromHook = false;
const listeners = new Set<() => void>();

function update(param: boolean, hook: boolean): void {
  const before = fromParam || fromHook;
  fromParam = param;
  fromHook = hook;
  if (before === (fromParam || fromHook)) return;
  for (const listener of [...listeners]) listener();
}

/** Forces the HUD on when `hash` (or a query string) carries `hud=1`; never turns it off. */
export function noteHudParam(hash: string): boolean {
  if (HUD_PARAM_RE.test(hash)) update(true, fromHook);
  return fromParam;
}

/** Whether `?hud=1` or the e2e hook forces the HUD on. */
export function isHudForced(): boolean {
  return fromParam || fromHook;
}

/** The e2e hook's switch (`window.__nen.hud.setVisible`); the launch flag is left alone. */
export function setHudForcedByHook(on: boolean): void {
  update(fromParam, on);
}

/** Drops every session force (the `⌥⇧⌘D` toggle hiding the HUD). */
export function clearHudForced(): void {
  update(false, false);
}

export function subscribeHudForced(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** `compose().dispose()` and tests. */
export function resetHudParam(): void {
  update(false, false);
}
