/**
 * Dependency-light device-key default and validator for `tools.state` (B3-fix ruling 5 & 10).
 *
 * Imports NO runtime code from `@/ink` so `src/app/services/device/keys.ts` keeps the ink
 * engine and palettes out of the initial bundle chunk. Literal colour defaults are pinned to
 * `PEN_PALETTE` and `HIGHLIGHTER_PALETTE` in `prefs.test.ts`.
 */
import type { StrokeStyle } from '@/ink';
import type { EraserMode, EraserOptions, LockableToolId, PenToolId, ToolsState } from '../types';

export const PEN_TOOL_IDS = [
  'ballpoint',
  'fountain',
  'fineliner',
  // region B3x
  'pencil',
  // endregion B3x
] as const satisfies readonly PenToolId[];

type AssertEqual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const _penToolIdsCheck: AssertEqual<(typeof PEN_TOOL_IDS)[number], PenToolId> = true;

export function isPenToolId(id: string): id is PenToolId {
  return (PEN_TOOL_IDS as readonly string[]).includes(id);
}

/** Transient tools (e.g. laser pointer) never persist as activeId or previousId (B14p). */
export const TRANSIENT_TOOL_IDS: ReadonlySet<string> = new Set(['laser']);

export function isTransientToolId(id: string): boolean {
  return TRANSIENT_TOOL_IDS.has(id);
}

/** One-shot / auto-returning tools that support tool lock (C8). */
export const LOCKABLE_TOOL_IDS = [
  'eraser',
  'text',
  'shape',
  'elements',
] as const satisfies readonly LockableToolId[];

export const _lockableToolIdsCheck: AssertEqual<
  (typeof LOCKABLE_TOOL_IDS)[number],
  LockableToolId
> = true;

export function isLockableToolId(id: string): id is LockableToolId {
  return (LOCKABLE_TOOL_IDS as readonly string[]).includes(id);
}

export const DEFAULT_TOOL_LOCKS: Readonly<Record<LockableToolId, boolean>> = Object.freeze({
  eraser: false,
  text: false,
  shape: true,
  elements: false,
});

/** Obsidian `ink.pen.obsidian` (`#191820FF`) and Sunbeam Yellow (`#FCE87AFF`); pinned in `prefs.test.ts`. */
export const DEFAULT_PEN_COLOR = '#191820FF';
export const DEFAULT_HIGHLIGHTER_COLOR = '#FCE87AFF';
// B3x: Graphite `ink.pen.graphite` (`#544F66FF`) for Pencil; Lavender `ink.pen.lavender` (`#7151B8FF`) for Study Tape.
export const DEFAULT_PENCIL_COLOR = '#544F66FF';
export const DEFAULT_TAPE_COLOR = '#7151B8FF';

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

// B3x: Pencil defaults to Graphite 2 pt, stabiliser 0 (ruling X3); Study Tape defaults to Lavender 24 pt, opaque.
export const DEFAULT_PENCIL_STYLE: StrokeStyle = Object.freeze({
  color: DEFAULT_PENCIL_COLOR,
  width: 2,
  stabiliser: 0,
  dashed: false,
  nibAngle: 'auto',
});

export const DEFAULT_TAPE_STYLE: StrokeStyle = Object.freeze({
  color: DEFAULT_TAPE_COLOR,
  width: 24,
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
  pencil: DEFAULT_PENCIL_STYLE,
  tape: DEFAULT_TAPE_STYLE,
  // endregion B3x
});

export const PEN_QUICK_WIDTHS = Object.freeze([1, 2, 4] as const);
export const PEN_WIDTH_RANGE = Object.freeze({ min: 0.5, max: 16 } as const);

export const HIGHLIGHTER_QUICK_WIDTHS = Object.freeze([10, 16, 24] as const);
export const HIGHLIGHTER_WIDTH_RANGE = Object.freeze({ min: 6, max: 36 } as const);

export const ERASER_QUICK_SIZES = Object.freeze([12, 24, 40] as const);
export const ERASER_SIZE_RANGE = Object.freeze({ min: 6, max: 48 } as const);

// B3x: Study Tape width range (8–48 pt) and quick widths (16, 24, 36 pt) for masking lines and blocks of notes.
export const TAPE_QUICK_WIDTHS = Object.freeze([16, 24, 36] as const);
export const TAPE_WIDTH_RANGE = Object.freeze({ min: 8, max: 48 } as const);

export const DEFAULT_ERASER_OPTIONS: EraserOptions = Object.freeze({
  mode: 'stroke',
  size: 24,
  highlighterOnly: false,
  autoDeselect: true,
});

/** Engine fallback for `ToolSettingsApi.hoverPreview?.()` (matches `keys.ts` device default). */
export const DEFAULT_HOVER_PREVIEW = true;

export const DEFAULT_TOOLS_STATE: ToolsState = Object.freeze({
  activeId: 'ballpoint',
  previousId: null,
  penType: 'ballpoint',
  styles: DEFAULT_TOOL_STYLES,
  eraser: DEFAULT_ERASER_OPTIONS,
  highlighterStraight: true,
  shapeAngleLock: true,
  // region C6
  shapeAutoFill: false,
  // endregion C6
  toolLocks: DEFAULT_TOOL_LOCKS,
});

const HEX6_RE = /^#[0-9A-F]{6}$/;
const HEX8_RE = /^#[0-9A-F]{8}$/;

function isPlainRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

export function normalizeHex8(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().toUpperCase();
  if (HEX6_RE.test(trimmed)) return `${trimmed}FF`;
  if (HEX8_RE.test(trimmed)) return trimmed;
  return fallback;
}

function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
}

export function parseNibAngle(raw: unknown, fallback: number | 'auto'): number | 'auto' {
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
  // region C6
  // The C6a rule, inlined (no runtime `@/ink` import here): `filled` and `dotted` stay only when `true`, and
  // `dotted` clears `dashed` (`withFill` and `withLineStyle` agree; `fillDash.test.ts`).
  const filled = raw.filled === true;
  const dotted = raw.dotted === true;
  return Object.freeze({
    color,
    width,
    stabiliser,
    dashed: dotted ? false : dashed,
    nibAngle,
    ...(filled ? { filled: true as const } : {}),
    ...(dotted ? { dotted: true as const } : {}),
  });
  // endregion C6
}

function widthRangeForTool(toolId: string): { readonly min: number; readonly max: number } {
  if (toolId === 'highlighter') return HIGHLIGHTER_WIDTH_RANGE;
  // B3x: tape width range
  if (toolId === 'tape') return TAPE_WIDTH_RANGE;
  return PEN_WIDTH_RANGE;
}

/**
 * Validates device key `tools.state`. Garbage falls back to defaults; never throws.
 */
export function parseToolsState(raw: unknown): ToolsState {
  if (!isPlainRecord(raw)) return DEFAULT_TOOLS_STATE;
  const penType: PenToolId =
    typeof raw.penType === 'string' && isPenToolId(raw.penType) ? raw.penType : 'ballpoint';
  const activeId =
    typeof raw.activeId === 'string' && raw.activeId.length > 0 && !isTransientToolId(raw.activeId)
      ? raw.activeId
      : 'ballpoint';
  const previousId =
    typeof raw.previousId === 'string' &&
    raw.previousId.length > 0 &&
    raw.previousId !== activeId &&
    !isTransientToolId(raw.previousId)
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
  let hasExplicitAutoDeselect = false;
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
    if (typeof raw.eraser.autoDeselect === 'boolean') {
      hasExplicitAutoDeselect = true;
    }
    const autoDeselect =
      typeof raw.eraser.autoDeselect === 'boolean'
        ? raw.eraser.autoDeselect
        : DEFAULT_ERASER_OPTIONS.autoDeselect;
    eraser = Object.freeze({ mode, size, highlighterOnly, autoDeselect });
  }

  let eraserLocked = !eraser.autoDeselect;
  let textLocked = DEFAULT_TOOL_LOCKS.text;
  let shapeLocked = DEFAULT_TOOL_LOCKS.shape;
  let elementsLocked = DEFAULT_TOOL_LOCKS.elements;
  if (isPlainRecord(raw.toolLocks)) {
    if (!hasExplicitAutoDeselect && typeof raw.toolLocks.eraser === 'boolean') {
      eraserLocked = raw.toolLocks.eraser;
      eraser = Object.freeze({ ...eraser, autoDeselect: !eraserLocked });
    }
    if (typeof raw.toolLocks.text === 'boolean') textLocked = raw.toolLocks.text;
    if (typeof raw.toolLocks.shape === 'boolean') shapeLocked = raw.toolLocks.shape;
    if (typeof raw.toolLocks.elements === 'boolean') elementsLocked = raw.toolLocks.elements;
  }
  const toolLocks: Readonly<Record<LockableToolId, boolean>> = Object.freeze({
    eraser: eraserLocked,
    text: textLocked,
    shape: shapeLocked,
    elements: elementsLocked,
  });

  const highlighterStraight =
    typeof raw.highlighterStraight === 'boolean'
      ? raw.highlighterStraight
      : DEFAULT_TOOLS_STATE.highlighterStraight;
  const shapeAngleLock =
    typeof raw.shapeAngleLock === 'boolean'
      ? raw.shapeAngleLock
      : DEFAULT_TOOLS_STATE.shapeAngleLock;
  // region C6
  const shapeAutoFill =
    typeof raw.shapeAutoFill === 'boolean' ? raw.shapeAutoFill : DEFAULT_TOOLS_STATE.shapeAutoFill;
  // endregion C6

  return Object.freeze({
    activeId,
    previousId,
    penType,
    styles: Object.freeze(stylesObj),
    eraser,
    highlighterStraight,
    shapeAngleLock,
    // region C6
    shapeAutoFill,
    // endregion C6
    toolLocks,
  });
}
