/**
 * The `?hud=1` launch flag for the INK-9 diagnostics HUD (B12 item 8). `compose()` notes it from the launch hash
 * before the router normalizes the URL; the flag then stays on for the session, alongside the device setting
 * `diagnostics.hud` and the `⌥⇧⌘D` toggle.
 */

const HUD_PARAM_RE = /[?&]hud=1(?:&|$)/;

let forced = false;
const listeners = new Set<() => void>();

function publish(next: boolean): void {
  if (next === forced) return;
  forced = next;
  for (const listener of [...listeners]) listener();
}

/** Turns the forced HUD on when `hash` (or a query string) carries `hud=1`; never turns it off. */
export function noteHudParam(hash: string): boolean {
  if (HUD_PARAM_RE.test(hash)) publish(true);
  return forced;
}

export function isHudForced(): boolean {
  return forced;
}

export function setHudForced(on: boolean): void {
  publish(on);
}

export function subscribeHudForced(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** `compose().dispose()` and tests. */
export function resetHudParam(): void {
  publish(false);
}
