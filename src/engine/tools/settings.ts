/**
 * Engine tool settings controller (B3 items 6, 9, 11, 16; ADR-0006 §10).
 *
 * Replaces B1b's in-memory default `ToolSettingsApi` when `installTools` runs.
 * - Persists tool state to device key `tools.state` (via `DeviceSettings.setToolsState`).
 * - Reads presets, custom colours and gesture snap prefs from `EngineDeps.prefs` (`PrefsAccessor`),
 *   observing changes live so `snap.delayMs` / `snap.enabled` apply on the next contact without reload.
 * - Never writes defaults; never writes whole `presets` or `palette` maps.
 */
import { type StrokeStyle } from '@/ink';
import { createEmitter } from '@/lib/emitter';
import type { PaletteSwatch, PrefsAccessor } from '@/model';
import type {
  DeviceSettings,
  ToolId,
  ToolSettingsApi,
  ToolSettingsSnapshot,
  Unsubscribe,
} from '../types';
import {
  DEFAULT_PEN_STYLE,
  DEFAULT_TOOL_STYLES,
  DEFAULT_TOOLS_STATE,
  ERASER_SIZE_RANGE,
  HIGHLIGHTER_WIDTH_RANGE,
  PEN_WIDTH_RANGE,
  isPenToolId,
  normalizeHex8,
  parsePresets,
  parseToolsState,
  type EraserOptions,
  type PenToolId,
  type StoredPreset,
  type ToolsState,
} from './prefs';

export interface ToolSettingsController extends ToolSettingsApi {
  readonly state: ToolsState;
  recordActiveTool(activeId: ToolId): void;
  setActiveAndPrevious(activeId: ToolId, previousId: ToolId | null): void;
  destroy(): void;
}

export interface CreateToolSettingsOptions {
  readonly prefs: PrefsAccessor;
  readonly device: DeviceSettings;
  readonly onChange?: () => void;
  readonly onReturnToPrevious?: () => void;
}

export function createToolSettings(options: CreateToolSettingsOptions): ToolSettingsController {
  const { prefs, device, onChange } = options;
  const changed = createEmitter();

  let state: ToolsState =
    device.toolsState !== undefined ? parseToolsState(device.toolsState) : DEFAULT_TOOLS_STATE;
  let presets: readonly StoredPreset[] = parsePresets(prefs.get('presets'));
  let customColors: readonly PaletteSwatch[] = Object.freeze([...prefs.get('palette')]);
  let gestures = prefs.get('gestures');
  let usbcPressureSeen = false;

  const buildSnapshot = (): ToolSettingsSnapshot =>
    Object.freeze({
      styles: state.styles,
      activeId: state.activeId,
      previousId: state.previousId,
      penType: state.penType,
      eraser: state.eraser,
      highlighterStraight: state.highlighterStraight,
      shapeAngleLock: state.shapeAngleLock,
      presets,
      customColors,
      usbcPressureSeen,
    });

  let currentSnapshot = buildSnapshot();

  function notify(): void {
    currentSnapshot = buildSnapshot();
    changed.emit();
    onChange?.();
  }

  function updateState(next: ToolsState, persist = true): void {
    state = Object.freeze(next);
    if (persist) {
      device.setToolsState?.(state);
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
      // Gestures are read live by tools; no ToolSettingsSnapshot member for snap (J2).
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
    const range = targetId === 'highlighter' ? HIGHLIGHTER_WIDTH_RANGE : PEN_WIDTH_RANGE;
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
    const next: StrokeStyle = Object.freeze({ color, width, stabiliser, dashed, nibAngle });
    if (
      next.color === prev.color &&
      next.width === prev.width &&
      next.stabiliser === prev.stabiliser &&
      next.dashed === prev.dashed &&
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

  function setHighlighterStraight(enabled: boolean): void {
    if (state.highlighterStraight === enabled) return;
    updateState({ ...state, highlighterStraight: enabled });
  }

  function setShapeAngleLock(enabled: boolean): void {
    if (state.shapeAngleLock === enabled) return;
    updateState({ ...state, shapeAngleLock: enabled });
  }

  function markUsbcPressureSeen(): void {
    if (usbcPressureSeen) return;
    usbcPressureSeen = true;
    notify();
  }

  function recordActiveTool(activeId: ToolId): void {
    if (activeId === state.activeId) return;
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
    const safePrev = previousId !== null && previousId !== activeId ? previousId : null;
    const penType = isPenToolId(activeId) ? activeId : state.penType;
    if (state.activeId === activeId && state.previousId === safePrev && state.penType === penType) {
      return;
    }
    updateState({ ...state, activeId, previousId: safePrev, penType });
  }

  return {
    get state() {
      return state;
    },
    style,
    setStyle,
    setPenType,
    setEraser,
    setHighlighterStraight,
    setShapeAngleLock,
    markUsbcPressureSeen,
    activePenStyle: () => style(state.penType),
    activePenType: () => state.penType,
    snapEnabled: () => gestures['snap.enabled'],
    snapDelayMs: () => gestures['snap.delayMs'],
    hoverPreview: () => device.hoverPreview,
    returnToPrevious: () => {
      options.onReturnToPrevious?.();
    },
    recordActiveTool,
    setActiveAndPrevious,
    snapshot: () => currentSnapshot,
    subscribe: (cb): Unsubscribe => changed.subscribe(cb),
    destroy(): void {
      unsubPrefs();
      changed.clear();
    },
  };
}
