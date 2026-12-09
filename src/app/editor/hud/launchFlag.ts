/**
 * The `?hud=1` launch flag (B12 item 8, J13). `compose()` notes it from the launch URL (hash and query) at step 5,
 * before step 8's router drops unknown params; it then forces the INK-9 diagnostics HUD on for the session without
 * ever writing `diagnostics.hud`. Next to it, `?predict=0|1|2` sets the router's `predictionMaxSamples` while the HUD
 * shows (Q1 §4, R7); it counts only with `?hud=1`. This module stays in the entry and tiny: the HUD itself, its toggle
 * and the e2e hook load with the editor (`hudParam.ts`, `hudAction.ts`).
 */
const HUD_PARAM = /[?&]hud=1(?:&|$)/;
const PREDICT_PARAM = /[?&]predict=([012])(?:&|$)/;

let launch = false;
let predict: number | null = null;

export function noteHudLaunch(location: { readonly hash: string; readonly search: string }): void {
  launch = HUD_PARAM.test(location.hash) || HUD_PARAM.test(location.search);
  const found = PREDICT_PARAM.exec(location.hash) ?? PREDICT_PARAM.exec(location.search);
  predict = launch && found !== null ? Number(found[1]) : null;
}

export function hudLaunch(): boolean {
  return launch;
}

/** `?predict=` as noted with `?hud=1` (Q1 R7), else `null`. */
export function hudPredictLaunch(): number | null {
  return predict;
}

/** The `⌥⇧⌘D` toggle hiding the HUD, `compose().dispose()` and tests. */
export function dropHudLaunch(): void {
  launch = false;
  predict = null;
}
