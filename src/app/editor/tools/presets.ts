/**
 * Preset slot model, accessible label builder, and duplicate detection (U2; components.md §1.3).
 *
 * Data-driven tool mapping keeps B3x (Pencil) and B14p (Laser) additions to a single entry.
 */
import { HIGHLIGHTER_PALETTE, OKABE_ITO_PALETTE, PEN_PALETTE, TOOL, type ToolCode } from '@/ink';
import { TOOL_CODE_TO_ID, type StoredPreset, type ToolbarDock } from '@/engine/tools/prefs';
import type { IconName } from '@/ui/icons';
import { t } from '@/ui/strings';
import {
  matchHorizontalRow,
  matchVerticalRow,
  usesVerticalDock,
  type ToolbarSlotId,
} from '@/ui/toolbar';
import { toolsUiStore } from './store';

export const MAX_BAR_PRESETS = 4;

export const PRESET_SLOTS: readonly ToolbarSlotId[] = ['preset1', 'preset2', 'preset3', 'preset4'];

type PresetToolNameKey =
  | 'editor.toolPen'
  | 'editor.toolBallpoint'
  | 'editor.toolFountain'
  | 'editor.toolFineliner'
  | 'editor.toolHighlighter'
  | 'editor.toolPencil';

interface PresetToolMeta {
  readonly icon: IconName;
  readonly nameKey: PresetToolNameKey;
}

const PRESET_TOOL_META: Readonly<Record<string, PresetToolMeta>> = Object.freeze({
  ballpoint: { icon: 'ballpoint-pen', nameKey: 'editor.toolBallpoint' },
  fountain: { icon: 'fountain-pen', nameKey: 'editor.toolFountain' },
  fineliner: { icon: 'pen-tool', nameKey: 'editor.toolFineliner' },
  highlighter: { icon: 'highlighter', nameKey: 'editor.toolHighlighter' },
  // region B3x
  pencil: { icon: 'pencil-line', nameKey: 'editor.toolPencil' },
  // endregion B3x
});

/** Shared pen-type icon resolver for the Pen toolbar slot and the radial palette (G1 ruling m1). */
export function penTypeIcon(penType: string): IconName {
  if (penType === 'fountain') return 'fountain-pen';
  if (penType === 'ballpoint') return 'ballpoint-pen';
  if (penType === 'fineliner') return 'pen-tool';
  if (penType === 'pencil') return 'pencil-line';
  return 'pen';
}

const PEN_COLOR_KEYS = {
  obsidian: 'color.obsidian',
  graphite: 'color.graphite',
  lavender: 'color.lavender',
  indigo: 'color.indigo',
  cobalt: 'color.cobalt',
  teal: 'color.teal',
  forest: 'color.forest',
  ochre: 'color.ochre',
  sienna: 'color.sienna',
  crimson: 'color.crimson',
  plum: 'color.plum',
  espresso: 'color.espresso',
} as const;

const CB_COLOR_KEYS = {
  black: 'color.black',
  orange: 'color.orange',
  skyBlue: 'color.skyBlue',
  bluishGreen: 'color.bluishGreen',
  yellow: 'color.yellow',
  blue: 'color.blue',
  vermilion: 'color.vermilion',
  reddishPurple: 'color.reddishPurple',
} as const;

const HIGHLIGHTER_COLOR_KEYS = {
  yellow: 'color.highlighterYellow',
  lavender: 'color.highlighterLavender',
  mint: 'color.mint',
  sky: 'color.sky',
  peach: 'color.peach',
  rose: 'color.rose',
} as const;

function stripOkabePrefix(name: string): string {
  return name.startsWith('OI ') ? name.slice(3) : name;
}

export function presetIcon(preset: Pick<StoredPreset, 'tool'>): IconName {
  const id = TOOL_CODE_TO_ID[preset.tool];
  return (id ? PRESET_TOOL_META[id]?.icon : undefined) ?? 'pen';
}

export function presetToolName(preset: Pick<StoredPreset, 'tool'>): string {
  const id = TOOL_CODE_TO_ID[preset.tool];
  const key = id ? PRESET_TOOL_META[id]?.nameKey : undefined;
  return t(key ?? 'editor.toolPen');
}

export function presetColorName(hex: string, toolCode: ToolCode): string {
  const hex6 = hex.slice(0, 7).toUpperCase();
  const findHighlighter = (): string | null => {
    const sw = HIGHLIGHTER_PALETTE.find((s) => s.light.toUpperCase() === hex6);
    const key = sw
      ? HIGHLIGHTER_COLOR_KEYS[sw.id as keyof typeof HIGHLIGHTER_COLOR_KEYS]
      : undefined;
    return key ? t(key) : null;
  };
  const findPen = (): string | null => {
    const sw = PEN_PALETTE.find((s) => s.light.toUpperCase() === hex6);
    const key = sw ? PEN_COLOR_KEYS[sw.id as keyof typeof PEN_COLOR_KEYS] : undefined;
    return key ? t(key) : null;
  };
  const findOkabeIto = (): string | null => {
    const sw = OKABE_ITO_PALETTE.find(
      (s) => s.light.toUpperCase() === hex6 || s.canonical.toUpperCase() === hex6,
    );
    const key = sw ? CB_COLOR_KEYS[sw.id as keyof typeof CB_COLOR_KEYS] : undefined;
    return key ? stripOkabePrefix(t(key)) : null;
  };

  if (toolCode === TOOL.highlighter) {
    return findHighlighter() ?? findPen() ?? findOkabeIto() ?? t('toolOptions.presetCustomColor');
  }
  return findPen() ?? findOkabeIto() ?? findHighlighter() ?? t('toolOptions.presetCustomColor');
}

export function formatPresetWidth(width: number): string {
  return width.toFixed(1);
}

/** Short secondary text for More menu preset rows: `"{pen} · {width}"` (e.g. `"Ballpoint · 1.5"`). */
// region C6
export function buildPresetMoreDetail(
  preset: Pick<StoredPreset, 'tool' | 'width' | 'lineStyle'>,
): string {
  if (preset.lineStyle !== undefined) {
    return t('toolOptions.presetMoreDetailStyled', {
      pen: presetToolName(preset),
      lineStyle: t(
        preset.lineStyle === 'dotted' ? 'toolOptions.lineDotted' : 'toolOptions.lineDashed',
      ),
      width: formatPresetWidth(preset.width),
    });
  }
  // endregion C6
  return t('toolOptions.presetMoreDetail', {
    pen: presetToolName(preset),
    width: formatPresetWidth(preset.width),
  });
}

/** Short primary label for More menu preset rows: custom name or `"Preset {n}"`. */
export function buildPresetShortLabel(
  preset: Pick<StoredPreset, 'name'>,
  oneBasedIndex: number,
): string {
  return preset.name ?? t('toolOptions.presetLabel', { n: oneBasedIndex });
}

/** Number of preset slots (`0..4`) rendered in the toolbar for the current viewport and dock. */
export function barPresetCapacity(width: number, height: number, dock: ToolbarDock): number {
  if (toolsUiStore.getSnapshot().focusMode) return 0;
  const isVertical = usesVerticalDock(dock, width);
  const tokens = isVertical ? matchVerticalRow(height).items : matchHorizontalRow(width).center;
  let count = 0;
  for (const tok of tokens) {
    if (PRESET_SLOTS.includes(tok as ToolbarSlotId)) {
      count++;
    }
  }
  return count;
}

/**
 * Accessible name for a filled preset slot: `"{name}: {pen}, {color}, {width} points"`.
 * Selection is communicated through `aria-pressed`, never inside the label.
 */
export function buildPresetAriaLabel(preset: StoredPreset, oneBasedIndex: number): string {
  const name = preset.name ?? t('toolOptions.presetLabel', { n: oneBasedIndex });
  const pen = presetToolName(preset);
  const color = presetColorName(preset.color, preset.tool);
  const width = t('toolOptions.widthValue', { value: formatPresetWidth(preset.width) });
  // region C6
  if (preset.lineStyle !== undefined) {
    const lineStyle = t(
      preset.lineStyle === 'dotted' ? 'toolOptions.lineDotted' : 'toolOptions.lineDashed',
    );
    return t('toolOptions.presetAriaLabelStyled', { name, pen, lineStyle, color, width });
  }
  // endregion C6
  return t('toolOptions.presetAriaLabel', { name, pen, color, width });
}

export interface PresetComparable {
  readonly tool: ToolCode;
  readonly color: string;
  readonly width: number;
  readonly stabiliser: number;
  readonly nibAngle?: number | 'auto' | undefined;
  // region C6
  /** Absent is solid (C6 item 10). */
  readonly lineStyle?: 'dashed' | 'dotted' | undefined;
  // endregion C6
}

export function presetsEqual(a: PresetComparable, b: PresetComparable): boolean {
  if (a.tool !== b.tool) return false;
  if (a.color.toUpperCase() !== b.color.toUpperCase()) return false;
  if (Math.abs(a.width - b.width) >= 0.01) return false;
  if (a.stabiliser !== b.stabiliser) return false;
  // region C6
  if ((a.lineStyle ?? 'solid') !== (b.lineStyle ?? 'solid')) return false;
  // endregion C6
  if (a.tool === TOOL.fountain) {
    return (a.nibAngle ?? 'auto') === (b.nibAngle ?? 'auto');
  }
  return true;
}

/** Returns the 0-based index of the first identical preset, or `-1` if none exists. */
export function findDuplicatePresetIndex(
  presets: readonly StoredPreset[],
  candidate: PresetComparable,
): number {
  return presets.findIndex((p) => presetsEqual(p, candidate));
}

export type PresetSlotEntry =
  | {
      readonly kind: 'filled';
      readonly slot: ToolbarSlotId;
      readonly index: number;
      readonly preset: StoredPreset;
    }
  | {
      readonly kind: 'add';
      readonly slot: ToolbarSlotId;
    };

export interface PresetSlotPlan {
  readonly barPresets: readonly StoredPreset[];
  readonly barHasAdd: boolean;
  readonly morePresets: readonly StoredPreset[];
  readonly moreHasAdd: boolean;
  /** Slot assignments for `preset1..preset4`; empty trailing slots are omitted so they collapse. */
  readonly slotEntries: readonly PresetSlotEntry[];
}

/**
 * Pure preset slot model (U2 Deliverable 1):
 * - For a row showing `k` preset slots and `P` saved presets (first 4 count for the bar):
 *   - Bar shows the first `min(k, P)` presets, then the add slot iff `P < 4` and `P < k`.
 *   - More lists the remaining presets of the first 4, then the add row iff `P < 4` and not in bar.
 *   - All other empty slots collapse (never emitted).
 */
export function resolvePresetSlots(
  barCapacity: number,
  presets: readonly StoredPreset[],
): PresetSlotPlan {
  const k = Math.max(0, Math.min(MAX_BAR_PRESETS, Math.floor(barCapacity)));
  const totalCount = presets.length;
  const barEligible = presets.slice(0, MAX_BAR_PRESETS);

  const barCount = Math.min(k, barEligible.length);
  const barPresets = barEligible.slice(0, barCount);
  const barHasAdd = totalCount < MAX_BAR_PRESETS && totalCount < k;

  const morePresets = barEligible.slice(barCount);
  const moreHasAdd = totalCount < MAX_BAR_PRESETS && !barHasAdd;

  const slotEntries: PresetSlotEntry[] = [];
  for (let i = 0; i < barEligible.length; i++) {
    const slot = PRESET_SLOTS[i];
    const preset = barEligible[i];
    if (slot && preset) {
      slotEntries.push({ kind: 'filled', slot, index: i, preset });
    }
  }
  if (totalCount < MAX_BAR_PRESETS) {
    const addSlot = PRESET_SLOTS[totalCount];
    if (addSlot) {
      slotEntries.push({ kind: 'add', slot: addSlot });
    }
  }

  return {
    barPresets,
    barHasAdd,
    morePresets,
    moreHasAdd,
    slotEntries,
  };
}
