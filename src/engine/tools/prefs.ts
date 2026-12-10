/**
 * Pure persistence validators and defaults for B3 tools, toolbar and presets
 * (ADR-0006 §10, ADR-0003 §2 & §9, B3 items 1, 6, 11, 16; B3-fix rulings 5 & 10).
 *
 * All validators are pure, never throw, return defaults for garbage, and never write defaults.
 */
import { TOOL, type ToolCode } from '@/ink';
import type { PresetEntry } from '@/model';
import type {
  EraserMode,
  EraserOptions,
  LockableToolId,
  PenToolId,
  StoredPreset,
  ToolsState,
} from '../types';
import {
  DEFAULT_ERASER_OPTIONS,
  DEFAULT_HIGHLIGHTER_COLOR,
  DEFAULT_HIGHLIGHTER_STYLE,
  DEFAULT_HOVER_PREVIEW,
  DEFAULT_PEN_COLOR,
  DEFAULT_PEN_STYLE,
  DEFAULT_PENCIL_COLOR,
  DEFAULT_PENCIL_STYLE,
  DEFAULT_TAPE_COLOR,
  DEFAULT_TAPE_STYLE,
  DEFAULT_TOOL_LOCKS,
  DEFAULT_TOOLS_STATE,
  DEFAULT_TOOL_STYLES,
  ERASER_QUICK_SIZES,
  ERASER_SIZE_RANGE,
  HIGHLIGHTER_QUICK_WIDTHS,
  HIGHLIGHTER_WIDTH_RANGE,
  LOCKABLE_TOOL_IDS,
  PEN_QUICK_WIDTHS,
  PEN_TOOL_IDS,
  PEN_WIDTH_RANGE,
  TAPE_QUICK_WIDTHS,
  TAPE_WIDTH_RANGE,
  isLockableToolId,
  isPenToolId,
  normalizeHex8,
  parseNibAngle,
  parseToolsState,
} from './toolsState';

export type { EraserMode, EraserOptions, LockableToolId, PenToolId, StoredPreset, ToolsState };
export {
  DEFAULT_ERASER_OPTIONS,
  DEFAULT_HIGHLIGHTER_COLOR,
  DEFAULT_HIGHLIGHTER_STYLE,
  DEFAULT_HOVER_PREVIEW,
  DEFAULT_PEN_COLOR,
  DEFAULT_PEN_STYLE,
  DEFAULT_PENCIL_COLOR,
  DEFAULT_PENCIL_STYLE,
  DEFAULT_TAPE_COLOR,
  DEFAULT_TAPE_STYLE,
  DEFAULT_TOOL_LOCKS,
  DEFAULT_TOOLS_STATE,
  DEFAULT_TOOL_STYLES,
  ERASER_QUICK_SIZES,
  ERASER_SIZE_RANGE,
  HIGHLIGHTER_QUICK_WIDTHS,
  HIGHLIGHTER_WIDTH_RANGE,
  LOCKABLE_TOOL_IDS,
  PEN_QUICK_WIDTHS,
  PEN_TOOL_IDS,
  PEN_WIDTH_RANGE,
  TAPE_QUICK_WIDTHS,
  TAPE_WIDTH_RANGE,
  isLockableToolId,
  isPenToolId,
  normalizeHex8,
  parseToolsState,
};

// ---------------------------------------------------------------------------------------------------------------
// Preset tool codes (single home for B3x named exception 1)
// ---------------------------------------------------------------------------------------------------------------

export const PRESET_TOOL_CODES: readonly ToolCode[] = [
  TOOL.ballpoint,
  TOOL.fountain,
  TOOL.fineliner,
  TOOL.highlighter,
  // region B3x
  TOOL.pencil,
  // endregion B3x
];

export const TOOL_ID_TO_CODE: Readonly<Record<string, ToolCode>> = Object.freeze({
  ballpoint: TOOL.ballpoint,
  fountain: TOOL.fountain,
  fineliner: TOOL.fineliner,
  highlighter: TOOL.highlighter,
  // region B3x
  pencil: TOOL.pencil,
  // endregion B3x
});

export const TOOL_CODE_TO_ID: Readonly<Record<number, string>> = Object.freeze({
  [TOOL.ballpoint]: 'ballpoint',
  [TOOL.fountain]: 'fountain',
  [TOOL.fineliner]: 'fineliner',
  [TOOL.highlighter]: 'highlighter',
  // region B3x
  [TOOL.pencil]: 'pencil',
  // endregion B3x
});

// ---------------------------------------------------------------------------------------------------------------
// Synced `prefs.presets` (B3 item 11)
// ---------------------------------------------------------------------------------------------------------------

export interface PresetValue {
  readonly name?: string;
  readonly tool: ToolCode;
  readonly color: string;
  readonly width: number;
  readonly stabiliser: number;
  readonly nibAngle?: number | 'auto';
  // region C6
  /** A dashed or dotted ballpoint or fineliner preset (C6 item 10); absent for solid. */
  readonly lineStyle?: 'dashed' | 'dotted';
  // endregion C6
}

// ---------------------------------------------------------------------------------------------------------------
// Synced `prefs.toolbar` (B3 items 12, 14, 16)
// ---------------------------------------------------------------------------------------------------------------

export type ToolbarDock = 'top' | 'bottom' | 'left' | 'right';

export interface RadialSlotSpec {
  readonly actionId: string;
  readonly args?: Readonly<Record<string, unknown>>;
}

export const DEFAULT_RADIAL_SLOTS: readonly RadialSlotSpec[] = Object.freeze([
  Object.freeze({ actionId: 'tool.select:pen' }),
  Object.freeze({ actionId: 'tool.select:highlighter' }),
  Object.freeze({ actionId: 'tool.select:eraser', args: Object.freeze({ mode: 'stroke' }) }),
  Object.freeze({ actionId: 'tool.select:lasso' }),
  Object.freeze({ actionId: 'history.undo' }),
  Object.freeze({ actionId: 'preset.next' }),
]);

export interface ToolbarPrefs {
  readonly dock: ToolbarDock;
  readonly order: readonly string[];
  readonly hidden: readonly string[];
  readonly radialSlots?: readonly RadialSlotSpec[];
}

export const DEFAULT_TOOLBAR_PREFS: ToolbarPrefs = Object.freeze({
  dock: 'top',
  order: Object.freeze([]),
  hidden: Object.freeze([]),
});

function isPlainRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
}

function isValidToolCode(raw: unknown): raw is ToolCode {
  return typeof raw === 'number' && (PRESET_TOOL_CODES as readonly number[]).includes(raw);
}

/**
 * Validates `prefs.get('presets')` entries. Invalid entries are dropped; never throws.
 */
export function parsePresets(raw: unknown): readonly StoredPreset[] {
  if (!Array.isArray(raw)) return Object.freeze([]);
  const out: StoredPreset[] = [];
  for (const item of raw) {
    if (!isPlainRecord(item)) continue;
    const entry = item as Partial<PresetEntry>;
    if (typeof entry.id !== 'string' || entry.id.length === 0) continue;
    if (typeof entry.order !== 'string' || entry.order.length === 0) continue;
    if (!isPlainRecord(entry.value)) continue;
    const val = entry.value;
    if (!isValidToolCode(val.tool)) continue;
    const color = normalizeHex8(val.color, '');
    if (color.length === 0) continue;
    const range = val.tool === TOOL.highlighter ? HIGHLIGHTER_WIDTH_RANGE : PEN_WIDTH_RANGE;
    if (typeof val.width !== 'number' || !Number.isFinite(val.width) || val.width <= 0) continue;
    const width = Math.min(range.max, Math.max(range.min, val.width));
    const stabiliser = Math.round(clampNumber(val.stabiliser, 0, 100, 0));
    const nibAngle = val.nibAngle === undefined ? undefined : parseNibAngle(val.nibAngle, 'auto');
    // region C6
    // Only the ballpoint and the fineliner keep a line style; anything else reads as solid.
    const lineStyle =
      (val.tool === TOOL.ballpoint || val.tool === TOOL.fineliner) &&
      (val.lineStyle === 'dashed' || val.lineStyle === 'dotted')
        ? val.lineStyle
        : undefined;
    // endregion C6
    const name =
      typeof val.name === 'string' && val.name.trim().length > 0
        ? val.name.trim().slice(0, 64)
        : undefined;
    out.push(
      Object.freeze({
        id: entry.id,
        order: entry.order,
        tool: val.tool,
        color,
        width,
        stabiliser,
        ...(nibAngle !== undefined ? { nibAngle } : {}),
        ...(name !== undefined ? { name } : {}),
        // region C6
        ...(lineStyle !== undefined ? { lineStyle } : {}),
        // endregion C6
      }),
    );
  }
  return Object.freeze(out);
}

const VALID_DOCKS = new Set<string>(['top', 'bottom', 'left', 'right']);

function parseStringList(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return Object.freeze([]);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return Object.freeze(out);
}

function parseRadialSlots(raw: unknown): readonly RadialSlotSpec[] | undefined {
  if (!Array.isArray(raw) || raw.length !== 6) return undefined;
  const out: RadialSlotSpec[] = [];
  for (const entry of raw) {
    if (!isPlainRecord(entry)) return undefined;
    if (typeof entry.actionId !== 'string' || entry.actionId.length === 0) return undefined;
    const args = isPlainRecord(entry.args) ? Object.freeze({ ...entry.args }) : undefined;
    out.push(Object.freeze({ actionId: entry.actionId, ...(args ? { args } : {}) }));
  }
  return Object.freeze(out);
}

/**
 * Validates `prefs.get('toolbar')` (LWW JSON). Garbage falls back to defaults; never throws.
 */
export function parseToolbarPrefs(raw: unknown): ToolbarPrefs {
  if (!isPlainRecord(raw)) return DEFAULT_TOOLBAR_PREFS;
  const dock: ToolbarDock =
    typeof raw.dock === 'string' && VALID_DOCKS.has(raw.dock) ? (raw.dock as ToolbarDock) : 'top';
  const order = parseStringList(raw.order);
  const hidden = parseStringList(raw.hidden);
  const radialSlots = parseRadialSlots(raw.radialSlots);
  return Object.freeze({
    dock,
    order,
    hidden,
    ...(radialSlots !== undefined ? { radialSlots } : {}),
  });
}
