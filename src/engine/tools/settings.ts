/**
 * Engine tool settings controller (B3 items 6, 9, 11, 16; ADR-0006 §10; B3-fix rulings 2 & 17).
 *
 * Replaces B1b's in-memory default `ToolSettingsApi` when `installTools` runs.
 * - Persists tool state to device key `tools.state` with a trailing debounce (flushed on popover
 *   close, `pagehide`, `visibilitychange` to hidden, and `destroy()`).
 * - Binds live gesture prefs via the engine-private `gesturePrefs` channel (no snap members on
 *   `ToolSettingsApi`, S2/J2).
 * - Never writes defaults; never writes whole `presets` or `palette` maps.
 */
import type { StrokeStyle } from '@/ink';
import { scheduleClockTimer, type Clock, type TimerCancel } from '@/lib/clock';
import { createEmitter } from '@/lib/emitter';
import type { PaletteSwatch, PrefsAccessor } from '@/model';
import type {
  DeviceSettings,
  EraserOptions,
  LockableToolId,
  PenToolId,
  StoredPreset,
  ToolId,
  ToolSettingsApi,
  ToolSettingsSnapshot,
  ToolsState,
  Unsubscribe,
} from '../types';
import { bindGesturePrefs } from './gesturePrefs';
import {
  DEFAULT_PEN_STYLE,
  DEFAULT_TOOLS_STATE,
  DEFAULT_TOOL_STYLES,
  ERASER_SIZE_RANGE,
  HIGHLIGHTER_WIDTH_RANGE,
  PEN_WIDTH_RANGE,
  TAPE_WIDTH_RANGE,
  isPenToolId,
  normalizeHex8,
  parsePresets,
  parseToolsState,
} from './prefs';
import { isLockableToolId, isTransientToolId } from './toolsState';
// region C6
import { withLineStyle, type LineStyle } from '@/ink';
// endregion C6

/** Trailing debounce window for `tools.state` device persistence (B3-fix nit 17). */
export const TOOLS_STATE_DEBOUNCE_MS = 150;

export interface ToolSettingsController extends ToolSettingsApi {
  readonly state: ToolsState;
  recordActiveTool(activeId: ToolId): void;
  setActiveAndPrevious(activeId: ToolId, previousId: ToolId | null): void;
  flush(): void;
  destroy(): void;
}

export interface CreateToolSettingsOptions {
  readonly prefs: PrefsAccessor;
  readonly device: DeviceSettings;
  readonly clock?: Clock;
  readonly onChange?: () => void;
  readonly onReturnToPrevious?: () => void;
}

export function createToolSettings(options: CreateToolSettingsOptions): ToolSettingsController {
  const { prefs, device, clock, onChange } = options;
  const changed = createEmitter();

  let state: ToolsState =
    device.toolsState !== undefined ? parseToolsState(device.toolsState) : DEFAULT_TOOLS_STATE;
  let presets: readonly StoredPreset[] = parsePresets(prefs.get('presets'));
  let customColors: readonly PaletteSwatch[] = Object.freeze([...prefs.get('palette')]);
  let gestures = prefs.get('gestures');
  let usbcPressureSeen = false;
  let pendingPersist = false;
  let cancelPersistTimer: TimerCancel | null = null;

  const buildSnapshot = (): ToolSettingsSnapshot =>
    Object.freeze({
      styles: state.styles,
      activeId: state.activeId,
      previousId: state.previousId,
      penType: state.penType,
      eraser: state.eraser,
      highlighterStraight: state.highlighterStraight,
      shapeAngleLock: state.shapeAngleLock,
      // region C6
      shapeAutoFill: state.shapeAutoFill,
      // endregion C6
      presets,
      customColors,
      usbcPressureSeen,
      toolLocks: Object.freeze({ ...state.toolLocks, eraser: !state.eraser.autoDeselect }),
    });

  let currentSnapshot = buildSnapshot();

  function notify(): void {
    currentSnapshot = buildSnapshot();
    changed.emit();
    onChange?.();
  }

  function flush(): void {
    if (cancelPersistTimer !== null) {
      cancelPersistTimer();
      cancelPersistTimer = null;
    }
    if (!pendingPersist) return;
    pendingPersist = false;
    device.setToolsState?.(state);
  }

  function schedulePersist(): void {
    pendingPersist = true;
    if (cancelPersistTimer !== null) {
      cancelPersistTimer();
      cancelPersistTimer = null;
    }
    if (clock) {
      cancelPersistTimer = scheduleClockTimer(clock, TOOLS_STATE_DEBOUNCE_MS, () => {
        cancelPersistTimer = null;
        flush();
      });
    } else {
      const id = setTimeout(() => {
        cancelPersistTimer = null;
        flush();
      }, TOOLS_STATE_DEBOUNCE_MS);
      cancelPersistTimer = () => {
        clearTimeout(id);
      };
    }
  }

  function updateState(next: ToolsState, persist = true): void {
    state = Object.freeze(next);
    if (persist) {
      schedulePersist();
    }
    notify();
  }

  const unsubPrefs = prefs.observe((change) => {
    let dirty = false;
    if (change.keys.includes('presets')) {
      presets = parsePresets(prefs.get('presets'));
      dirty = true;
    }
    if (change.keys.includes('palette')) {
      customColors = Object.freeze([...prefs.get('palette')]);
      dirty = true;
    }
    if (change.keys.includes('gestures')) {
      gestures = prefs.get('gestures');
    }
    if (dirty) notify();
  });

  const style: ToolSettingsApi['style'] = (id) => {
    if (id === 'shape') {
      return state.styles[state.penType] ?? DEFAULT_PEN_STYLE;
    }
    if (Object.hasOwn(state.styles, id)) {
      return state.styles[id] ?? DEFAULT_PEN_STYLE;
    }
    return DEFAULT_TOOL_STYLES[id] ?? DEFAULT_PEN_STYLE;
  };

  function setStyle(id: ToolId, patch: Partial<StrokeStyle>): void {
    const targetId = id === 'shape' ? state.penType : id;
    const prev = style(targetId);
    const range =
      targetId === 'highlighter'
        ? HIGHLIGHTER_WIDTH_RANGE
        : targetId === 'tape'
          ? TAPE_WIDTH_RANGE // B3x: tape width range
          : PEN_WIDTH_RANGE;
    const width =
      patch.width !== undefined && Number.isFinite(patch.width)
        ? Math.min(range.max, Math.max(range.min, patch.width))
        : prev.width;
    const stabiliser =
      patch.stabiliser !== undefined && Number.isFinite(patch.stabiliser)
        ? Math.round(Math.min(100, Math.max(0, patch.stabiliser)))
        : prev.stabiliser;
    const color = patch.color !== undefined ? normalizeHex8(patch.color, prev.color) : prev.color;
    const nibAngle =
      patch.nibAngle === 'auto'
        ? 'auto'
        : typeof patch.nibAngle === 'number' &&
            Number.isFinite(patch.nibAngle) &&
            patch.nibAngle >= 0 &&
            patch.nibAngle < 180
          ? Math.round(patch.nibAngle * 100) / 100
          : prev.nibAngle;
    const dashed = typeof patch.dashed === 'boolean' ? patch.dashed : prev.dashed;
    // region C6
    // `dotted` (C6a bit 8) survives a patch unless it asks for `dotted` or `dashed`; `filled` is kept as stored.
    const dotted = patch.dotted === true || (prev.dotted === true && patch.dashed !== true);
    const filled = patch.filled === true || prev.filled === true;
    const next: StrokeStyle = Object.freeze({
      color,
      width,
      stabiliser,
      dashed: dotted ? false : dashed,
      nibAngle,
      ...(filled ? { filled: true as const } : {}),
      ...(dotted ? { dotted: true as const } : {}),
    });
    // endregion C6
    if (
      next.color === prev.color &&
      next.width === prev.width &&
      next.stabiliser === prev.stabiliser &&
      next.dashed === prev.dashed &&
      // region C6
      next.dotted === prev.dotted &&
      next.filled === prev.filled &&
      // endregion C6
      next.nibAngle === prev.nibAngle
    ) {
      return;
    }
    updateState({
      ...state,
      styles: Object.freeze({ ...state.styles, [targetId]: next }),
    });
  }

  function setPenType(penType: PenToolId): void {
    if (state.penType === penType) return;
    updateState({ ...state, penType });
  }

  function setEraser(patch: Partial<EraserOptions>): void {
    const prev = state.eraser;
    const mode = patch.mode === 'precise' || patch.mode === 'stroke' ? patch.mode : prev.mode;
    const size =
      patch.size !== undefined && Number.isFinite(patch.size)
        ? Math.min(ERASER_SIZE_RANGE.max, Math.max(ERASER_SIZE_RANGE.min, patch.size))
        : prev.size;
    const highlighterOnly =
      typeof patch.highlighterOnly === 'boolean' ? patch.highlighterOnly : prev.highlighterOnly;
    const autoDeselect =
      typeof patch.autoDeselect === 'boolean' ? patch.autoDeselect : prev.autoDeselect;
    if (
      mode === prev.mode &&
      size === prev.size &&
      highlighterOnly === prev.highlighterOnly &&
      autoDeselect === prev.autoDeselect
    ) {
      return;
    }
    updateState({
      ...state,
      eraser: Object.freeze({ mode, size, highlighterOnly, autoDeselect }),
    });
  }

  function isToolLocked(toolId: ToolId): boolean {
    if (toolId === 'eraser') return !state.eraser.autoDeselect;
    if (isLockableToolId(toolId)) return state.toolLocks[toolId];
    return false;
  }

  function setToolLocked(toolId: LockableToolId, locked: boolean): void {
    if (toolId === 'eraser') {
      setEraser({ autoDeselect: !locked });
      return;
    }
    if (state.toolLocks[toolId] === locked) return;
    updateState({
      ...state,
      toolLocks: Object.freeze({ ...state.toolLocks, [toolId]: locked }),
    });
  }

  function setHighlighterStraight(enabled: boolean): void {
    if (state.highlighterStraight === enabled) return;
    updateState({ ...state, highlighterStraight: enabled });
  }

  function setShapeAngleLock(enabled: boolean): void {
    if (state.shapeAngleLock === enabled) return;
    updateState({ ...state, shapeAngleLock: enabled });
  }
  // region C6
  function setShapeAutoFill(enabled: boolean): void {
    if (state.shapeAutoFill === enabled) return;
    updateState({ ...state, shapeAutoFill: enabled });
  }

  function setLineStyle(id: ToolId, lineStyle: LineStyle): void {
    const targetId = id === 'shape' ? state.penType : id;
    // Only the ballpoint and the fineliner draw dashed and dotted lines (`isDashable`).
    if (targetId !== 'ballpoint' && targetId !== 'fineliner') return;
    const prev = style(targetId);
    const next = withLineStyle(prev, lineStyle);
    if (next === prev) return;
    updateState({
      ...state,
      styles: Object.freeze({ ...state.styles, [targetId]: Object.freeze(next) }),
    });
  }
  // endregion C6

  function markUsbcPressureSeen(): void {
    if (usbcPressureSeen) return;
    usbcPressureSeen = true;
    notify();
  }

  function recordActiveTool(activeId: ToolId): void {
    if (isTransientToolId(activeId) || activeId === state.activeId) return;
    const previousId = state.activeId !== activeId ? state.activeId : state.previousId;
    const penType = isPenToolId(activeId) ? activeId : state.penType;
    updateState({
      ...state,
      activeId,
      previousId,
      penType,
    });
  }

  function setActiveAndPrevious(activeId: ToolId, previousId: ToolId | null): void {
    if (isTransientToolId(activeId)) return;
    const safePrev =
      previousId !== null && previousId !== activeId && !isTransientToolId(previousId)
        ? previousId
        : null;
    const penType = isPenToolId(activeId) ? activeId : state.penType;
    if (state.activeId === activeId && state.previousId === safePrev && state.penType === penType) {
      return;
    }
    updateState({ ...state, activeId, previousId: safePrev, penType });
  }

  const controller: ToolSettingsController = {
    get state() {
      return state;
    },
    style,
    setStyle,
    setPenType,
    setEraser,
    setHighlighterStraight,
    setShapeAngleLock,
    // region C6
    setShapeAutoFill,
    setLineStyle,
    // endregion C6
    markUsbcPressureSeen,
    activePenStyle: () => style(state.penType),
    activePenType: () => state.penType,
    hoverPreview: () => device.hoverPreview,
    returnToPrevious: () => {
      options.onReturnToPrevious?.();
    },
    isToolLocked,
    setToolLocked,
    recordActiveTool,
    setActiveAndPrevious,
    flush,
    snapshot: () => currentSnapshot,
    subscribe: (cb): Unsubscribe => changed.subscribe(cb),
    destroy(): void {
      flush();
      unsubPrefs();
      changed.clear();
    },
  };

  // Engine-private gesture-prefs channel (B3-fix ruling 2; S2/J2).
  bindGesturePrefs(controller, () => gestures);

  return controller;
}
