/**
 * Pure persistence validators and defaults for B3 tools, toolbar and presets
 * (ADR-0006 §10, ADR-0003 §2 & §9, B3 items 1, 6, 11, 16).
 *
 * All validators are pure, never throw, return defaults for garbage, and never write defaults.
 */
import {
  HIGHLIGHTER_PALETTE,
  PEN_PALETTE,
  TOOL,
  isColorHex,
  type StrokeStyle,
  type ToolCode,
} from '@/ink';
import type { PresetEntry } from '@/model';

// ---------------------------------------------------------------------------------------------------------------
// Pen ids, default styles, and preset tool codes (single home for B3x named exception 1)
// ---------------------------------------------------------------------------------------------------------------

export const PEN_TOOL_IDS = [
  'ballpoint',
  'fountain',
  'fineliner',
  // region B3x
  // endregion B3x
] as const;

export type PenToolId = (typeof PEN_TOOL_IDS)[number];

export const PRESET_TOOL_CODES: readonly ToolCode[] = [
  TOOL.ballpoint,
  TOOL.fountain,
  TOOL.fineliner,
  TOOL.highlighter,
  // region B3x
  // endregion B3x
];

export const TOOL_ID_TO_CODE: Readonly<Record<string, ToolCode>> = Object.freeze({
  ballpoint: TOOL.ballpoint,
  fountain: TOOL.fountain,
  fineliner: TOOL.fineliner,
  highlighter: TOOL.highlighter,
  // region B3x
  // endregion B3x
});

export const TOOL_CODE_TO_ID: Readonly<Record<number, string>> = Object.freeze({
  [TOOL.ballpoint]: 'ballpoint',
  [TOOL.fountain]: 'fountain',
  [TOOL.fineliner]: 'fineliner',
  [TOOL.highlighter]: 'highlighter',
  // region B3x
  // endregion B3x
});

export function isPenToolId(id: string): id is PenToolId {
  return (PEN_TOOL_IDS as readonly string[]).includes(id);
}

/** Canonical Obsidian `#191820FF` (tokens.md §2.2), 2 pt, stabiliser 0 (B1b ruling 5). */
export const DEFAULT_PEN_COLOR = `${PEN_PALETTE[0]?.light ?? '#191820'}FF`;
export const DEFAULT_HIGHLIGHTER_COLOR = `${HIGHLIGHTER_PALETTE[0]?.light ?? '#FCE87A'}FF`;

export const DEFAULT_PEN_STYLE: StrokeStyle = Object.freeze({
  color: DEFAULT_PEN_COLOR,
  width: 2,
  stabiliser: 0,
  dashed: false,
  nibAngle: 'auto',
});

export const DEFAULT_HIGHLIGHTER_STYLE: StrokeStyle = Object.freeze({
  color: DEFAULT_HIGHLIGHTER_COLOR,
  width: 16,
  stabiliser: 0,
  dashed: false,
  nibAngle: 'auto',
});

export const DEFAULT_TOOL_STYLES: Readonly<Record<string, StrokeStyle>> = Object.freeze({
  ballpoint: DEFAULT_PEN_STYLE,
  fountain: DEFAULT_PEN_STYLE,
  fineliner: DEFAULT_PEN_STYLE,
  highlighter: DEFAULT_HIGHLIGHTER_STYLE,
  shape: DEFAULT_PEN_STYLE,
  // region B3x
  // endregion B3x
});

// ---------------------------------------------------------------------------------------------------------------
// Quick widths & ranges (03-tool-options §2.1–§2.3)
// ---------------------------------------------------------------------------------------------------------------

export const PEN_QUICK_WIDTHS = Object.freeze([1, 2, 4] as const);
export const PEN_WIDTH_RANGE = Object.freeze({ min: 0.5, max: 16 } as const);

export const HIGHLIGHTER_QUICK_WIDTHS = Object.freeze([10, 16, 24] as const);
export const HIGHLIGHTER_WIDTH_RANGE = Object.freeze({ min: 6, max: 36 } as const);

export const ERASER_QUICK_SIZES = Object.freeze([12, 24, 40] as const);
export const ERASER_SIZE_RANGE = Object.freeze({ min: 6, max: 48 } as const);

// ---------------------------------------------------------------------------------------------------------------
// Device key `tools.state` (B3 items 6, 16)
// ---------------------------------------------------------------------------------------------------------------

export type EraserMode = 'stroke' | 'precise';

export interface EraserOptions {
  readonly mode: EraserMode;
  readonly size: number;
  readonly highlighterOnly: boolean;
  readonly autoDeselect: boolean;
}

export const DEFAULT_ERASER_OPTIONS: EraserOptions = Object.freeze({
  mode: 'stroke',
  size: 24,
  highlighterOnly: false,
  autoDeselect: false,
});

export interface ToolsState {
  readonly activeId: string;
  readonly previousId: string | null;
  readonly penType: PenToolId;
  readonly styles: Readonly<Record<string, StrokeStyle>>;
  readonly eraser: EraserOptions;
  readonly highlighterStraight: boolean;
  readonly shapeAngleLock: boolean;
}

export const DEFAULT_TOOLS_STATE: ToolsState = Object.freeze({
  activeId: 'ballpoint',
  previousId: null,
  penType: 'ballpoint',
  styles: DEFAULT_TOOL_STYLES,
  eraser: DEFAULT_ERASER_OPTIONS,
  highlighterStraight: true,
  shapeAngleLock: true,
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
}

export interface StoredPreset extends PresetValue {
  readonly id: string;
  readonly order: string;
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

// ---------------------------------------------------------------------------------------------------------------
// Helpers & Validators
// ---------------------------------------------------------------------------------------------------------------

function isPlainRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

export function normalizeHex8(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(trimmed)) return `${trimmed}FF`;
  if (isColorHex(trimmed)) return trimmed;
  return fallback;
}

function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
}

function parseNibAngle(raw: unknown, fallback: number | 'auto'): number | 'auto' {
  if (raw === 'auto') return 'auto';
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw < 180) {
    return Math.round(raw * 100) / 100;
  }
  return fallback;
}

function parseStrokeStyle(
  raw: unknown,
  fallback: StrokeStyle,
  widthRange: { readonly min: number; readonly max: number },
): StrokeStyle {
  if (!isPlainRecord(raw)) return fallback;
  const color = normalizeHex8(raw.color, fallback.color);
  const width = clampNumber(raw.width, widthRange.min, widthRange.max, fallback.width);
  const stabiliser = Math.round(clampNumber(raw.stabiliser, 0, 100, fallback.stabiliser));
  const dashed = typeof raw.dashed === 'boolean' ? raw.dashed : fallback.dashed;
  const nibAngle = parseNibAngle(raw.nibAngle, fallback.nibAngle);
  return Object.freeze({ color, width, stabiliser, dashed, nibAngle });
}

function widthRangeForTool(toolId: string): { readonly min: number; readonly max: number } {
  return toolId === 'highlighter' ? HIGHLIGHTER_WIDTH_RANGE : PEN_WIDTH_RANGE;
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

/**
 * Validates device key `tools.state`. Garbage falls back to defaults; never throws.
 */
export function parseToolsState(raw: unknown): ToolsState {
  if (!isPlainRecord(raw)) return DEFAULT_TOOLS_STATE;
  const penType: PenToolId =
    typeof raw.penType === 'string' && isPenToolId(raw.penType) ? raw.penType : 'ballpoint';
  const activeId =
    typeof raw.activeId === 'string' && raw.activeId.length > 0 ? raw.activeId : 'ballpoint';
  const previousId =
    typeof raw.previousId === 'string' && raw.previousId.length > 0 && raw.previousId !== activeId
      ? raw.previousId
      : null;

  const stylesObj: Record<string, StrokeStyle> = { ...DEFAULT_TOOL_STYLES };
  if (isPlainRecord(raw.styles)) {
    for (const [key, fallback] of Object.entries(DEFAULT_TOOL_STYLES)) {
      if (Object.hasOwn(raw.styles, key)) {
        stylesObj[key] = parseStrokeStyle(raw.styles[key], fallback, widthRangeForTool(key));
      }
    }
  }

  let eraser = DEFAULT_ERASER_OPTIONS;
  if (isPlainRecord(raw.eraser)) {
    const mode: EraserMode =
      raw.eraser.mode === 'precise' || raw.eraser.mode === 'stroke' ? raw.eraser.mode : 'stroke';
    const size = clampNumber(
      raw.eraser.size,
      ERASER_SIZE_RANGE.min,
      ERASER_SIZE_RANGE.max,
      DEFAULT_ERASER_OPTIONS.size,
    );
    const highlighterOnly =
      typeof raw.eraser.highlighterOnly === 'boolean'
        ? raw.eraser.highlighterOnly
        : DEFAULT_ERASER_OPTIONS.highlighterOnly;
    const autoDeselect =
      typeof raw.eraser.autoDeselect === 'boolean'
        ? raw.eraser.autoDeselect
        : DEFAULT_ERASER_OPTIONS.autoDeselect;
    eraser = Object.freeze({ mode, size, highlighterOnly, autoDeselect });
  }

  const highlighterStraight =
    typeof raw.highlighterStraight === 'boolean'
      ? raw.highlighterStraight
      : DEFAULT_TOOLS_STATE.highlighterStraight;
  const shapeAngleLock =
    typeof raw.shapeAngleLock === 'boolean'
      ? raw.shapeAngleLock
      : DEFAULT_TOOLS_STATE.shapeAngleLock;

  return Object.freeze({
    activeId,
    previousId,
    penType,
    styles: Object.freeze(stylesObj),
    eraser,
    highlighterStraight,
    shapeAngleLock,
  });
}
