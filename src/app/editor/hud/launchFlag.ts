/**
 * The `?hud=1` launch flag (B12 item 8, J13). `compose()` notes it from the launch URL (hash and query) at step 5,
 * before step 8's router drops unknown params; it then forces the INK-9 diagnostics HUD on for the session without
 * ever writing `diagnostics.hud`. This module stays in the entry and tiny: the HUD itself, its toggle and the e2e
 * hook load with the editor (`hudParam.ts`, `hudAction.ts`).
 */
const HUD_PARAM = /[?&]hud=1(?:&|$)/;

let launch = false;

export function noteHudLaunch(location: { readonly hash: string; readonly search: string }): void {
  launch = HUD_PARAM.test(location.hash) || HUD_PARAM.test(location.search);
}

export function hudLaunch(): boolean {
  return launch;
}

/** The `⌥⇧⌘D` toggle hiding the HUD, `compose().dispose()` and tests. */
export function dropHudLaunch(): void {
  launch = false;
}
