/**
 * The router's `predictionMaxSamples` override the diagnostics HUD asks for (Q1 §4, R7; coordinator ruling 3). While
 * the HUD shows, `?predict=` (session only, noted only with `?hud=1`) wins over the Stroke prediction switch
 * (`diagnostics.prediction`), and the switch wins over the default. While the HUD is hidden there is no override, so
 * prediction is always the default (`resolveRouterConfig(palm, null)`: 2 samples), whatever the switch says.
 */
export interface HudPredictionInput {
  /** Whether the HUD is on screen (`diagnostics.hud`, `?hud=1` or the e2e hook). */
  readonly hudShown: boolean;
  /** `?predict=0|1|2` as noted with `?hud=1`, else `null`. */
  readonly predictParam: number | null;
  /** The Stroke prediction switch (`diagnostics.prediction`, default on). */
  readonly switchOn: boolean;
}

/** The override for `diagnostics.setPredictionOverride`: samples, or `null` for the default. */
export function hudPredictionOverride({
  hudShown,
  predictParam,
  switchOn,
}: HudPredictionInput): number | null {
  if (!hudShown) return null;
  if (predictParam !== null) return predictParam;
  return switchOn ? null : 0;
}
