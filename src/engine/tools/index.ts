/**
 * B3 tools module entry point (B3 items 1–16; ARCHITECTURE §6.5–§6.6).
 *
 * `createEngine` calls `installTools(env)` once per engine before mount.
 * Registers all engine-side tool actions (item 13), creates the persistent `ToolSettingsApi`
 * (replacing B1b's in-memory default), and exports `createToolsExtension` which binds
 * `ctx.tools.select` / `ctx.tools.activeId` and restores the persisted active tool.
 */
import { HIGHLIGHTER_PALETTE, PEN_PALETTE } from '@/ink';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Hlc, NotebookHistory, PrefsAccessor } from '@/model';
import type { Action, ActionRegistry } from '../actions/types';
import type {
  CameraApi,
  DeviceSettings,
  EngineExtensionFactory,
  EngineStrings,
  EngineToolRegistry,
  EngineTopic,
  HistoryMeta,
  HitTestApi,
  OverlayApi,
  PagesApi,
  ToolId,
  ToolSettingsApi,
  Unsubscribe,
  WetInkApi,
} from '../types';
import { BALLPOINT_DEFAULT_STYLE, BALLPOINT_ID, createBallpoint } from './ballpoint';
import { ERASER_ID, createEraser } from './eraser';
import { HIGHLIGHTER_ID, createHighlighter } from './highlighter';
import {
  FINELINER_ID,
  FOUNTAIN_ID,
  PENCIL_ID,
  createFineliner,
  createFountain,
  createPenTool,
  createPencil,
} from './pen';
import {
  DEFAULT_ERASER_OPTIONS,
  ERASER_QUICK_SIZES,
  HIGHLIGHTER_QUICK_WIDTHS,
  PEN_QUICK_WIDTHS,
  TOOL_CODE_TO_ID,
  isPenToolId,
  type EraserMode,
  type StoredPreset,
} from './prefs';
import { createToolSettings, type ToolSettingsController } from './settings';
import { SHAPE_ID, createShapeTool } from './shape';
import { isLockableToolId, isTransientToolId } from './toolsState';

export {
  BALLPOINT_DEFAULT_STYLE,
  BALLPOINT_ID,
  ERASER_ID,
  FINELINER_ID,
  FOUNTAIN_ID,
  HIGHLIGHTER_ID,
  PENCIL_ID,
  SHAPE_ID,
  createBallpoint,
  createEraser,
  createFineliner,
  createFountain,
  createHighlighter,
  createPenTool,
  createPencil,
  createShapeTool,
};
export * from './prefs';
export * from './drawHold';
export * from './hover';
export { createToolSettings, type ToolSettingsController } from './settings';

/** Engine status flags an install may read. */
export interface InstallStatus {
  /** True while the notebook is read-only (D4). */
  readOnly(): boolean;
}

/** Pages with more than this many items require confirmation before `page.clear` (B3-fix2 nit 9). */
export const CLEAR_PAGE_CONFIRM_THRESHOLD = 20;

export interface ToolsEnv {
  readonly tools: EngineToolRegistry;
  readonly actions: ActionRegistry;
  readonly history: NotebookHistory<HistoryMeta>;
  readonly hit: HitTestApi;
  readonly overlay: OverlayApi;
  readonly wet: WetInkApi;
  readonly camera: CameraApi;
  readonly pages: PagesApi;
  readonly prefs: PrefsAccessor;
  readonly device: DeviceSettings;
  readonly ids: IdFactory;
  readonly hlc: Hlc;
  readonly clock: Clock;
  readonly strings: EngineStrings;
  readonly status: InstallStatus;
  /** Tells the engine a topic's snapshot changed (e.g. `toolSettings`). */
  emit(topic: EngineTopic): void;
  /** Optional direct tool selector for unit tests; in production bound by `createToolsExtension`. */
  readonly select?: (id: ToolId) => boolean;
  readonly activeId?: () => ToolId | null;
}

export interface ToolsInstall {
  readonly settings: ToolSettingsApi;
  destroy(): void;
}

export type ClearPageConfirm = (itemCount: number) => Promise<boolean>;

export interface ToolsRuntime {
  readonly settings: ToolSettingsController;
  readonly env: ToolsEnv;
  selectTool(id: ToolId): boolean;
  getActiveId(): ToolId | null;
  setClearPageConfirm(fn: ClearPageConfirm | null): void;
  bindSelector(
    select: (id: ToolId) => boolean,
    activeId: () => ToolId | null,
    subscribeTool: (cb: () => void) => Unsubscribe,
    announce?: (message: string) => void,
  ): Unsubscribe;
}

const runtimes = new WeakMap<ActionRegistry, ToolsRuntime>();

export function getToolsRuntime(actions: ActionRegistry): ToolsRuntime | undefined {
  return runtimes.get(actions);
}

/** Walks `steps` up (+1) or down (-1) from `current`, stopping at the ends. */
export function stepQuickWidth(
  current: number,
  steps: readonly number[],
  direction: -1 | 1,
): number {
  if (steps.length === 0) return current;
  if (direction === 1) {
    for (const s of steps) {
      if (s > current + 1e-6) return s;
    }
    return steps[steps.length - 1] ?? current;
  }
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i] ?? current;
    if (s < current - 1e-6) return s;
  }
  return steps[0] ?? current;
}

export function installTools(env: ToolsEnv): ToolsInstall | null {
  let destroyed = false;
  let boundSelect: (id: ToolId) => boolean = env.select ?? ((id) => env.tools.select(id));
  let boundActiveId: () => ToolId | null = env.activeId ?? (() => env.tools.activeId());
  let boundAnnounce: ((message: string) => void) | null = null;
  let confirmClear: ClearPageConfirm | null = null;
  let lastPresetIndex = -1;

  const isEnabled = () => !destroyed && !env.status.readOnly();

  const settings = createToolSettings({
    prefs: env.prefs,
    device: env.device,
    clock: env.clock,
    onChange: () => {
      if (destroyed) return;
      env.emit('toolSettings');
      env.actions.changed();
    },
    onReturnToPrevious: () => {
      if (destroyed) return;
      if (settings.state.previousId !== null) {
        void env.actions.invoke('tool.previous', { screen: 'editor', source: 'gesture' });
      } else {
        selectTool(settings.state.penType);
      }
    },
  });

  function currentActiveId(): ToolId {
    return boundActiveId() ?? settings.state.activeId;
  }

  function selectTool(id: ToolId): boolean {
    if (destroyed) return false;
    const ok = boundSelect(id);
    if (ok) settings.recordActiveTool(id);
    return ok;
  }

  function applyPresetEntry(preset: StoredPreset): void {
    const toolId = TOOL_CODE_TO_ID[preset.tool];
    if (!toolId) return;
    settings.setStyle(toolId, {
      color: preset.color,
      width: preset.width,
      stabiliser: preset.stabiliser,
      ...(preset.nibAngle !== undefined ? { nibAngle: preset.nibAngle } : {}),
    });
    // region C6
    // A ballpoint or fineliner preset carries its line style (absent is solid); presets never carry fill.
    if (toolId === 'ballpoint' || toolId === 'fineliner') {
      settings.setLineStyle?.(toolId, preset.lineStyle ?? 'solid');
    }
    // endregion C6
    selectTool(toolId);
  }

  function stepCurrentWidth(direction: -1 | 1): void {
    const active = currentActiveId();
    if (active === ERASER_ID) {
      const size = settings.state.eraser.size;
      const next = stepQuickWidth(size, ERASER_QUICK_SIZES, direction);
      if (next !== size) settings.setEraser?.({ size: next });
      return;
    }
    if (active === HIGHLIGHTER_ID) {
      const width = settings.style(HIGHLIGHTER_ID).width;
      const next = stepQuickWidth(width, HIGHLIGHTER_QUICK_WIDTHS, direction);
      if (next !== width) settings.setStyle(HIGHLIGHTER_ID, { width: next });
      return;
    }
    const target = active === SHAPE_ID ? settings.state.penType : active;
    if (isPenToolId(target)) {
      const width = settings.style(target).width;
      const next = stepQuickWidth(width, PEN_QUICK_WIDTHS, direction);
      if (next !== width) settings.setStyle(target, { width: next });
    }
  }

  function canStepWidth(direction: -1 | 1): boolean {
    if (!isEnabled()) return false;
    const active = currentActiveId();
    if (active === ERASER_ID) {
      const size = settings.state.eraser.size;
      return stepQuickWidth(size, ERASER_QUICK_SIZES, direction) !== size;
    }
    if (active === HIGHLIGHTER_ID) {
      const width = settings.style(HIGHLIGHTER_ID).width;
      return stepQuickWidth(width, HIGHLIGHTER_QUICK_WIDTHS, direction) !== width;
    }
    const target = active === SHAPE_ID ? settings.state.penType : active;
    if (isPenToolId(target)) {
      const width = settings.style(target).width;
      return stepQuickWidth(width, PEN_QUICK_WIDTHS, direction) !== width;
    }
    return false;
  }

  function currentPageContentCount(): { readonly pageId: string; readonly count: number } | null {
    const pageId = env.pages.currentId();
    if (pageId === null) return null;
    const page = env.pages.page(pageId);
    if (page === null) return null;
    const count = page.strokeIds().length + page.items().length;
    return { pageId, count };
  }

  async function clearCurrentPage(): Promise<void> {
    if (!isEnabled()) return;
    const info = currentPageContentCount();
    if (info === null || info.count === 0) return;
    if (info.count > CLEAR_PAGE_CONFIRM_THRESHOLD) {
      // Nit 13: refuse above threshold when no confirm hook is installed.
      if (confirmClear === null) return;
      const confirmed = await confirmClear(info.count);
      if (!confirmed || destroyed || env.status.readOnly()) return;
    }
    env.pages.edit(info.pageId, env.strings.clearPage, (page) => {
      for (const id of page.strokeIds()) {
        page.deleteStroke(id, 'local');
      }
      for (const item of page.items()) {
        page.deleteItem(item.id, 'local');
      }
    });
  }

  const s = env.strings;
  const cleanups: Unsubscribe[] = [];
  const pushAction = <A = void>(action: Action<A>): void => {
    cleanups.push(env.actions.register(action));
  };

  pushAction({
    id: 'tool.select:pen',
    group: 'tools',
    title: s.pen,
    icon: 'pen',
    shortcuts: [{ key: 'p' }],
    enabled: isEnabled,
    checked: () => isPenToolId(currentActiveId()),
    run: () => {
      selectTool(settings.state.penType);
    },
  });

  pushAction({
    id: 'tool.select:fountain',
    group: 'tools',
    title: s.fountain,
    icon: 'fountain-pen',
    enabled: isEnabled,
    checked: () => currentActiveId() === FOUNTAIN_ID,
    run: () => {
      selectTool(FOUNTAIN_ID);
    },
  });

  pushAction({
    id: 'tool.select:fineliner',
    group: 'tools',
    title: s.fineliner,
    icon: 'pen-tool',
    enabled: isEnabled,
    checked: () => currentActiveId() === FINELINER_ID,
    run: () => {
      selectTool(FINELINER_ID);
    },
  });

  pushAction({
    id: 'tool.select:highlighter',
    group: 'tools',
    title: s.highlighter,
    icon: 'highlighter',
    shortcuts: [{ key: 'h' }],
    enabled: isEnabled,
    checked: () => currentActiveId() === HIGHLIGHTER_ID,
    run: () => {
      selectTool(HIGHLIGHTER_ID);
    },
  });

  pushAction<{ readonly mode?: EraserMode } | undefined>({
    id: 'tool.select:eraser',
    group: 'tools',
    title: s.eraser,
    icon: 'eraser',
    shortcuts: [{ key: 'e' }],
    enabled: isEnabled,
    checked: () => currentActiveId() === ERASER_ID,
    run: (_ctx, args) => {
      if (args?.mode === 'stroke' || args?.mode === 'precise') {
        settings.setEraser?.({ mode: args.mode });
      }
      selectTool(ERASER_ID);
    },
  });

  pushAction({
    id: 'tool.select:shape',
    group: 'tools',
    title: s.shapes,
    icon: 'shapes',
    shortcuts: [{ key: 's' }],
    enabled: isEnabled,
    checked: () => currentActiveId() === SHAPE_ID,
    run: () => {
      selectTool(SHAPE_ID);
    },
  });

  pushAction({
    id: 'tool.previous',
    group: 'tools',
    title: s.previousTool,
    icon: 'arrow-left-right',
    shortcuts: [{ key: 'x' }],
    enabled: () =>
      isEnabled() && (isTransientToolId(currentActiveId()) || settings.state.previousId !== null),
    run: () => {
      if (isTransientToolId(currentActiveId())) {
        selectTool(settings.state.activeId);
        return;
      }
      const prev = settings.state.previousId;
      if (prev !== null) selectTool(prev);
    },
  });

  const lockLabels: Readonly<Record<string, string | undefined>> = {
    [ERASER_ID]: s.eraser,
    [SHAPE_ID]: s.shapes,
    text: s.text,
    elements: s.elements,
  };

  pushAction<{ readonly toolId?: ToolId } | undefined>({
    id: 'tool.toggleLock',
    group: 'tools',
    title: s.toggleToolLock ?? '',
    icon: 'pin',
    enabled: isEnabled,
    checked: () => settings.isToolLocked?.(currentActiveId()) ?? false,
    run: (_ctx, args) => {
      const target = args?.toolId ?? currentActiveId();
      if (!isLockableToolId(target)) return;
      if (args?.toolId !== undefined && currentActiveId() !== target) {
        selectTool(target);
      }
      const next = !(settings.isToolLocked?.(target) ?? false);
      settings.setToolLocked?.(target, next);
      const label = lockLabels[target] ?? target;
      const msg = next
        ? (s.toolLockedAnnounce?.(label) ?? `${label} locked`)
        : (s.toolUnlockedAnnounce?.(label) ?? `${label} unlocked`);
      boundAnnounce?.(msg);
    },
  });

  pushAction({
    id: 'tool.toggleEraser',
    group: 'tools',
    title: s.toggleEraser,
    icon: 'eraser',
    enabled: isEnabled,
    run: () => {
      if (currentActiveId() === ERASER_ID) {
        selectTool(settings.state.previousId ?? settings.state.penType);
      } else {
        selectTool(ERASER_ID);
      }
    },
  });

  function isPresetActive(preset: StoredPreset): boolean {
    const toolId = TOOL_CODE_TO_ID[preset.tool];
    if (!toolId || currentActiveId() !== toolId) return false;
    const style = settings.style(toolId);
    if (style.color.toUpperCase() !== preset.color.toUpperCase()) return false;
    if (Math.abs(style.width - preset.width) >= 0.01) return false;
    if (style.stabiliser !== preset.stabiliser) return false;
    if (toolId === FOUNTAIN_ID) {
      return style.nibAngle === (preset.nibAngle ?? 'auto');
    }
    // region C6
    if (toolId === 'ballpoint' || toolId === 'fineliner') {
      const lineStyle = style.dotted === true ? 'dotted' : style.dashed ? 'dashed' : undefined;
      if (lineStyle !== preset.lineStyle) return false;
    }
    // endregion C6
    return true;
  }

  function presetIconName(preset: StoredPreset): string {
    const id = TOOL_CODE_TO_ID[preset.tool];
    if (id === 'fountain') return 'fountain-pen';
    if (id === 'highlighter') return 'highlighter';
    if (id === 'ballpoint') return 'ballpoint-pen';
    if (id === 'pencil') return 'pencil-line';
    return 'pen-tool';
  }

  for (let n = 1; n <= 9; n++) {
    const idx = n - 1;
    pushAction({
      id: `preset.apply:${String(n)}`,
      group: 'presets',
      title: s.applyPreset(n),
      get icon(): string {
        const preset = settings.snapshot().presets?.[idx];
        return preset ? presetIconName(preset) : 'pen';
      },
      shortcuts: [{ key: String(n) }],
      enabled: () => isEnabled() && settings.snapshot().presets?.[idx] !== undefined,
      checked: () => {
        const preset = settings.snapshot().presets?.[idx];
        return preset !== undefined && isPresetActive(preset);
      },
      run: () => {
        const preset = settings.snapshot().presets?.[idx];
        if (preset !== undefined) {
          lastPresetIndex = idx;
          applyPresetEntry(preset);
        }
      },
    });
  }

  pushAction({
    id: 'preset.next',
    group: 'presets',
    title: s.nextPreset,
    icon: 'palette',
    enabled: isEnabled,
    run: () => {
      const presets = settings.snapshot().presets ?? [];
      if (presets.length > 0) {
        lastPresetIndex = (lastPresetIndex + 1) % presets.length;
        const preset = presets[lastPresetIndex];
        if (preset !== undefined) applyPresetEntry(preset);
        return;
      }
      const active = currentActiveId();
      if (active === HIGHLIGHTER_ID) {
        const cur = settings.style(HIGHLIGHTER_ID).color.slice(0, 7).toUpperCase();
        const curIdx = HIGHLIGHTER_PALETTE.findIndex((sw) => sw.light.toUpperCase() === cur);
        const next = HIGHLIGHTER_PALETTE[(curIdx + 1) % HIGHLIGHTER_PALETTE.length];
        if (next) settings.setStyle(HIGHLIGHTER_ID, { color: `${next.light}FF` });
        return;
      }
      const penTarget = isPenToolId(active) ? active : settings.state.penType;
      const cur = settings.style(penTarget).color.slice(0, 7).toUpperCase();
      const curIdx = PEN_PALETTE.findIndex((sw) => sw.light.toUpperCase() === cur);
      const next = PEN_PALETTE[(curIdx + 1) % PEN_PALETTE.length];
      if (next) settings.setStyle(penTarget, { color: `${next.light}FF` });
    },
  });

  pushAction({
    id: 'width.decrease',
    group: 'tools',
    title: s.widthDecrease,
    shortcuts: [{ key: '[' }],
    enabled: () => canStepWidth(-1),
    run: () => {
      stepCurrentWidth(-1);
    },
  });

  pushAction({
    id: 'width.increase',
    group: 'tools',
    title: s.widthIncrease,
    shortcuts: [{ key: ']' }],
    enabled: () => canStepWidth(1),
    run: () => {
      stepCurrentWidth(1);
    },
  });

  pushAction({
    id: 'page.clear',
    group: 'pages',
    title: s.clearPage,
    icon: 'trash',
    enabled: () => {
      if (!isEnabled()) return false;
      const info = currentPageContentCount();
      return (
        info !== null &&
        info.count > 0 &&
        (info.count <= CLEAR_PAGE_CONFIRM_THRESHOLD || confirmClear !== null)
      );
    },
    run: () => clearCurrentPage(),
  });

  const runtime: ToolsRuntime = {
    settings,
    env,
    selectTool,
    getActiveId: currentActiveId,
    setClearPageConfirm(fn) {
      confirmClear = fn;
    },
    bindSelector(select, activeId, subscribeTool, announce) {
      boundSelect = select;
      boundActiveId = activeId;
      boundAnnounce = announce ?? null;
      const persisted = settings.state.activeId;
      const persistedPrev = settings.state.previousId;
      if (persisted !== BALLPOINT_ID && env.tools.get(persisted) !== undefined) {
        select(persisted);
        settings.setActiveAndPrevious(persisted, persistedPrev);
      }
      const unsub = subscribeTool(() => {
        const id = activeId();
        if (id !== null) settings.recordActiveTool(id);
      });
      return () => {
        unsub();
        boundSelect = env.select ?? ((id) => env.tools.select(id));
        boundActiveId = env.activeId ?? (() => env.tools.activeId());
        boundAnnounce = null;
      };
    },
  };

  runtimes.set(env.actions, runtime);

  // Restore persisted active tool via env.tools.select (B1b Stage A ruling).
  const persisted = settings.state.activeId;
  const persistedPrev = settings.state.previousId;
  if (env.tools.get(persisted) !== undefined) {
    env.tools.select(persisted);
    settings.setActiveAndPrevious(persisted, persistedPrev);
  }

  return {
    settings,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      // Nit 21: only delete if this install still owns the entry.
      if (runtimes.get(env.actions) === runtime) {
        runtimes.delete(env.actions);
      }
      for (const cleanup of cleanups.reverse()) cleanup();
      settings.destroy();
    },
  };
}

/**
 * Engine extension registered in `src/app/editor/installs.ts` (B3 block) to bind
 * `ctx.tools.select` / `ctx.tools.activeId` and restore the persisted active tool.
 */
export const createToolsExtension: EngineExtensionFactory = (ctx) => {
  const runtime = runtimes.get(ctx.actions);
  if (runtime === undefined) {
    return { destroy: () => undefined };
  }
  const unbind = runtime.bindSelector(
    (id) => ctx.tools.select(id),
    () => ctx.tools.activeId(),
    (cb) => ctx.engine.subscribe('tool', cb),
    (msg) => {
      ctx.announce(msg);
    },
  );
  return {
    destroy(): void {
      unbind();
    },
  };
};

// Re-export default eraser options for consumers inspecting fallback state.
export { DEFAULT_ERASER_OPTIONS };
