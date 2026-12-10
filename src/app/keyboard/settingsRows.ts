/**
 * Pure model behind B12's Settings row groups (B12 item 7, `11-settings.md` §2.2–§2.3, ADR-0006 §2 and §10): the 8
 * per-device palm thresholds in ADR-0006 §2 rule order and "Reset gestures to defaults".
 */
import { type PencilAction, resetGesturePrefs } from '@/engine/gestures/prefs';
import { GESTURE_RANGES, type PrefsAccessor } from '@/model';
import type { StringKeyWithoutParams } from '@/ui/strings';
import type { DeviceSettingsStore, PALM_KEY_RANGES } from '../services/device';

export type PalmKey = keyof typeof PALM_KEY_RANGES;

export interface PalmSlider {
  readonly key: PalmKey;
  readonly label: StringKeyWithoutParams;
  readonly hint?: StringKeyWithoutParams;
  readonly unit: 'ms' | 'pt';
  /** Every default in `PALM_KEY_RANGES` sits on this grid, so the default is always reachable. */
  readonly step: number;
}

/** The 8 `palm.*` device keys (B2w `keys.ts`, ranges from `PALM_KEY_RANGES`) in ADR-0006 §2 rule order. */
export const PALM_SLIDERS: readonly PalmSlider[] = Object.freeze([
  {
    key: 'palm.contactSizePt',
    label: 'settings.palmContactSize',
    hint: 'settings.palmContactSizeHint',
    unit: 'pt',
    step: 1,
  },
  { key: 'palm.penLockoutMs', label: 'settings.palmPenLockout', unit: 'ms', step: 10 },
  { key: 'palm.grazingMs', label: 'settings.palmGrazing', unit: 'ms', step: 5 },
  { key: 'palm.penArrivalMs', label: 'settings.palmPenArrival', unit: 'ms', step: 50 },
  { key: 'palm.cancelShortMs', label: 'settings.palmCancelShort', unit: 'ms', step: 5 },
  { key: 'palm.cornerPt', label: 'settings.palmCorner', unit: 'pt', step: 1 },
  { key: 'palm.edgeGuardPt', label: 'settings.palmEdgeGuard', unit: 'pt', step: 1 },
  { key: 'palm.handoverMs', label: 'settings.palmHandover', unit: 'ms', step: 10 },
] as const);

/** Slider grid of the two synced delays; `GESTURE_RANGES` bounds and both defaults (600, 450) sit on it. */
export const DELAY_STEP_MS = 50;

export const HOLD_DELAY_RANGE = GESTURE_RANGES['hold.delayMs'];
export const SNAP_DELAY_RANGE = GESTURE_RANGES['snap.delayMs'];

/**
 * The label of each Pencil double-tap and squeeze action (`PencilActionRows` and the overlay's Touch & Pencil rows).
 * It lives here, not in `shortcutRows.ts`, so the Settings rows import no overlay row (editor-catalogue) strings.
 */
export const PENCIL_ACTION_KEY: Readonly<Record<PencilAction, StringKeyWithoutParams>> =
  Object.freeze({
    system: 'settings.pencilSystem',
    eraserToggle: 'settings.pencilEraserToggle',
    previousTool: 'settings.pencilPreviousTool',
    colorPalette: 'settings.pencilColorPalette',
    radialPalette: 'settings.radialPalette',
    off: 'settings.optOff',
  });

export interface GestureResetDeps {
  readonly prefs: { readonly accessor: PrefsAccessor };
  readonly device: Pick<DeviceSettingsStore, 'reset'>;
}

/**
 * "Reset gestures to defaults": deletes the synced `gestures` and `pencil` keys (B12 item 1), the 8 per-device
 * `palm.*` thresholds, and the per-device `selection.smartGuides` switch this section shows. One-finger drag, edge
 * protection and the HUD switch keep their values: they are separate choices, not gesture tuning. `device.reset` never
 * rejects and updates the value synchronously.
 */
export async function resetGestureDefaults(deps: GestureResetDeps): Promise<void> {
  resetGesturePrefs(deps.prefs.accessor);
  await Promise.all([
    ...PALM_SLIDERS.map((slider) => deps.device.reset(slider.key)),
    deps.device.reset('selection.smartGuides'),
  ]);
}
