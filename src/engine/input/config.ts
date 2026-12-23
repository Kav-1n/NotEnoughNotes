/**
 * Input tuning constants (ADR-0006 §11; B1b item 10, wave-3a J1). Owner after B1b: B12 (with `config.test.ts`).
 *
 * Every entry is `{ value, min, max }`; `clampConfig` clamps on read. Entries without a documented range use
 * min = max = value and name their source. Other specs' `INPUT_CONFIG.<name>` means that entry's `value`.
 * Not here (synced, defaults and ranges in B2's `model/prefs.ts`): `holdDelayMs`, `snapDelayMs`; no
 * `highlighterLockDeg`.
 */

export interface ConfigEntry {
  readonly value: number;
  readonly min: number;
  readonly max: number;
}

function entry(value: number, min: number = value, max: number = value): ConfigEntry {
  return Object.freeze({ value, min, max });
}

export const INPUT_CONFIG = Object.freeze({
  // --- Palm shield (ADR-0006 §2). Device overrides `palm.<name>` arrive through `DeviceSettings.palm`, clamped. ---
  /**
   * Compared with the contact diameter, `max(width, height)`. WebKit on iOS reports `PointerEvent.width/height` as
   * 2 × `UITouch.majorRadius` (steps of ~10.42 pt), so fingertips arrive about 41.7–83.4 pt wide and palms from about
   * 93.8 pt (HF1, HF4b). On move, `shield.ts` adds `palmGrowthMarginPt` (12 pt) during `palmGrowthWindowMs`
   * (150 ms) and `palmLateMarginPt` (21 pt) later so a fingertip flattening mid-gesture is not reclassified while a
   * palm that lands small is still rejected.
   */
  contactSizePt: entry(88, 64, 112),
  penLockoutMs: entry(300, 100, 600),
  grazingMs: entry(50, 0, 120),
  penArrivalMs: entry(750, 300, 1500),
  cancelShortMs: entry(80, 40, 200),
  cornerPt: entry(48, 24, 96),
  edgeGuardPt: entry(24, 16, 32),
  handoverMs: entry(250, 150, 400),
  /** Source: ADR-0006 §2 rule 4 (rollback ease); no range documented. */
  penArrivalRollbackEaseMs: entry(120),
  /** Source: HF4d (pen window: strict contact-size limits while pen is active and this long after last pen event). */
  penWindowMs: entry(1500, 500, 5000),
  /**
   * Source: HF4b. At the 88 pt default, +12 pt (100 pt) sits between UIKit step 9 (93.8 pt, a 72.9 pt fingertip
   * flattening by two steps) and step 10 (104.2 pt, a palm settling onto the glass); no range documented.
   */
  palmGrowthMarginPt: entry(12),
  /**
   * Source: HF4b. Covers the 50 ms grazing buffer plus 100 ms of initial gesture or camera claim (when a palm that
   * lands small settles past finger size) before `palmLateMarginPt` applies; no range documented.
   */
  palmGrowthWindowMs: entry(150),
  /**
   * Source: HF4b fix round 1. At the 88 pt default, 88 + 21 = 109 pt sits midway between 104.2 pt (a flat finger
   * mid-scroll, kept) and 114.6 pt (a slow palm, rejected); no range documented.
   */
  palmLateMarginPt: entry(21),
  /**
   * Source: HF4c. Backward jump larger than this re-anchors the event clock so one early stamp cannot hold it ahead
   * forever; no range documented.
   */
  eventClockReanchorMs: entry(10_000),

  // --- Recogniser (ADR-0006 §3); no ranges documented, so min = max = value. ---
  /** Source: ADR-0006 §3 (pan starts after 8 pt of travel). */
  panSlopPt: entry(8),
  /** Source: ADR-0006 §3 (pinch starts after an 8 pt distance change). */
  pinchSlopPt: entry(8),
  /** Source: ADR-0006 §3 (multi-finger arrival window). */
  multiFingerArrivalMs: entry(75),
  /** Source: ADR-0006 §3 (tap duration). */
  tapMaxDurationMs: entry(240),
  /** Source: ADR-0006 §3 (tap slop). */
  tapSlopPt: entry(12),
  /** Source: ADR-0006 §3 (double-tap window). */
  doubleTapWindowMs: entry(300),
  /** Source: ADR-0006 §3 (double-tap distance). */
  doubleTapDistancePt: entry(24),
  /** Source: ADR-0006 §3 (hold-to-repeat interval). */
  holdRepeatMs: entry(120),
  /** Source: T14d (a 2-finger hold ends once the fingers' distance or midpoint has moved this far). */
  holdStillPt: entry(4),
  /** Source: ADR-0006 §3 (long press; passed to U1 `FocusPuck`). */
  longPressMs: entry(450),
  /** Source: ADR-0006 §3 (long-press drift). */
  longPressDriftPt: entry(10),
  /** Source: ADR-0006 §3 (momentum sampled over the last 80 ms). */
  momentumWindowMs: entry(80),
  /** Source: ADR-0006 §3 (momentum only above 0.05 pt/ms). */
  momentumMinVelocityPtPerMs: entry(0.05),
  /** Source: ADR-0006 §3 (300 ms spring back). */
  springBackMs: entry(300),
  /** Source: ADR-0006 §3 (pinch snaps to fit width within 0.9–1/0.9 of it). */
  pinchSnapFitRatio: entry(0.9),

  // --- Pencil, snap and scribble (ADR-0006 §4); no ranges documented. ---
  /** Source: ADR-0006 §4 (draw-and-hold drift). */
  snapDriftPt: entry(4),
  /** Source: ADR-0006 §4 (snap morph animation). */
  snapMorphMs: entry(120),
  /** Source: ADR-0006 §4 (angle lock tolerance). */
  angleLockToleranceDeg: entry(5),
  /** Source: ADR-0006 §4 (scribble-to-erase reversals). */
  scribbleMinReversals: entry(3),
  /** Source: ADR-0006 §4 (scribble turn angle). */
  scribbleTurnAngleDeg: entry(150),
  /** Source: ADR-0006 §4 (scribble window). */
  scribbleWindowMs: entry(700),
  /** Source: ADR-0006 §4 (path length vs. diagonal ratio). */
  scribbleMinPathDiagRatio: entry(4),
  /** Source: ADR-0006 §4 (scribble box inflation). */
  scribbleBoxInflatePt: entry(4),
  /** Source: ADR-0006 §4 (target overlap ratio). */
  scribbleTargetOverlapRatio: entry(0.5),
  /** Source: ADR-0006 §4 (scribble fade). */
  scribbleFadeMs: entry(150),
  /** Source: ADR-0006 §4 (web haptic opacity pulse). */
  webHapticPulseMs: entry(120),

  // --- Prediction (ADR-0002 §6); no ranges documented. ---
  /**
   * Source: ADR-0002 §6 (predicted tail capped at 2 samples). Q1 widens the range to 0–2 (default unchanged) so the
   * diagnostics HUD can A/B the horizon on a real iPad (`?hud=1&predict=0|1|2`, Settings › Stroke prediction; R4a).
   */
  predictionMaxSamples: entry(2, 0, 2),
  /** Source: ADR-0002 §6 (predicted tail capped at 16 ms). */
  predictionMaxMs: entry(16),

  // --- Selection alignment guides (C4 ruling 2) ---
  /** Source: C4 ruling 2 (selection alignment snap threshold in screen CSS px, divided by zoom and clamped to 1–12 pt). */
  selectionSnapPt: entry(5, 1, 12),
});

export type InputConfigName = keyof typeof INPUT_CONFIG;

/** The eight palm thresholds that devices may override (ADR-0006 §2). */
export const PALM_CONFIG_NAMES = Object.freeze([
  'contactSizePt',
  'penLockoutMs',
  'grazingMs',
  'penArrivalMs',
  'cancelShortMs',
  'cornerPt',
  'edgeGuardPt',
  'handoverMs',
] as const);

export type PalmConfigName = (typeof PALM_CONFIG_NAMES)[number];

/**
 * Reads entry `name`, optionally with an override, clamped to the entry's range. Non-finite overrides fall back to the
 * default value.
 */
export function clampConfig(name: InputConfigName, override?: number): number {
  const e = INPUT_CONFIG[name];
  const raw = override ?? e.value;
  if (!Number.isFinite(raw)) {
    return e.value;
  }
  return Math.min(e.max, Math.max(e.min, raw));
}

/** Every entry resolved through `clampConfig`, with optional per-device overrides (palm thresholds). */
export function resolveInputConfig(
  overrides: Partial<Record<InputConfigName, number>> = {},
): Readonly<Record<InputConfigName, number>> {
  const out = {} as Record<InputConfigName, number>;
  for (const name of Object.keys(INPUT_CONFIG) as InputConfigName[]) {
    out[name] = clampConfig(name, overrides[name]);
  }
  return Object.freeze(out);
}

/**
 * The router's config: the device's palm thresholds plus the diagnostics HUD's `predictionMaxSamples` override (Q1,
 * R7), clamped like every other entry. `null` (no override, which is always the case while the HUD is hidden) gives
 * exactly `resolveInputConfig(palm)`.
 */
export function resolveRouterConfig(
  palm: Partial<Record<InputConfigName, number>>,
  predictionOverride: number | null,
): Readonly<Record<InputConfigName, number>> {
  return resolveInputConfig(
    predictionOverride === null ? palm : { ...palm, predictionMaxSamples: predictionOverride },
  );
}
