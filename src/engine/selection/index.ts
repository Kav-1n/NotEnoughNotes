/**
 * Selection install (B3s). `createEngine` calls `installSelection` once per engine. It owns the selection state,
 * the pointer interceptor (lasso claims), the engine actions, and the `lasso` tool factory's shared controller.
 */
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { Hlc, ModelContext, NotebookHistory } from '@/model';
import type { ActionRegistry } from '../actions/types';
import type {
  CameraApi,
  DeviceSettings,
  EngineStrings,
  EngineTopic,
  HistoryMeta,
  HitTestApi,
  ItemKindRegistry,
  OverlayApi,
  PagesApi,
  Point,
  PointerInterceptor,
  SelectionApi,
  ToolPointer,
  EngineToolRegistry,
} from '../types';
import { createInterceptor } from './claims';
import { createSelectionState } from './state';
import { selectAtPoint } from './tap';

export { selectionExtension } from './extension';
export { lassoToolFactory } from './lasso';
export { transformMeasureFixture } from './transform';

/** The slice of the install status the selection reads. */
interface InstallStatus {
  readonly readOnly: () => boolean;
}

export interface SelectionEnv {
  readonly tools: EngineToolRegistry;
  readonly actions: ActionRegistry;
  readonly history: NotebookHistory<HistoryMeta>;
  readonly hit: HitTestApi;
  readonly overlay: OverlayApi;
  readonly camera: CameraApi;
  readonly pages: PagesApi;
  readonly items: ItemKindRegistry;
  readonly model: ModelContext;
  readonly ids: IdFactory;
  readonly hlc: Hlc;
  readonly clock: Clock;
  readonly strings: EngineStrings;
  readonly status: InstallStatus;
  /** Per-device settings (C4: `smartGuides`); optional so fixtures need not supply it. */
  readonly device?: DeviceSettings | undefined;
  /** Canvas haptic pulse (C4: `'alignment'` at snapped page pt); optional and a no-op where unsupported. */
  readonly haptic?: ((kind: 'alignment' | 'pathCompleted', at: Point) => void) | undefined;
  emit(topic: EngineTopic): void;
  /** Asked first for every pen/mouse down and every 1-finger touch the palm shield lets through (J3). */
  setPointerInterceptor(fn: PointerInterceptor): Unsubscribe;
  /**
   * Hides strokes and items from the live page tiles (while a selection is being transformed), and the DOM hosts of
   * DOM-layer items (C2b). Delegates to `PagesApi.excludeFromTiles` (ref-counted per id).
   */
  excludeFromTiles(pageId: string, ids: readonly string[]): Unsubscribe;
  /**
   * Renders the given strokes and items of the current page to a PNG at `scale` device px per pt, typed text included
   * (C2b: DOM-layer items through `ItemKind.flatRender`). The promise exists at once (Copy hands it to `ClipboardItem`
   * inside the gesture); it settles once the text is laid out and its fonts are loaded.
   */
  renderSelection(ids: readonly string[], scale: number): Promise<Blob>;
}

export interface SelectionInstall {
  readonly selection: SelectionApi;
  destroy(): void;
}

/** The engine's entry. `| null` keeps the stub contract (`null` = not installed) that the core tests mock. */
export function installSelection(env: SelectionEnv): SelectionInstall | null {
  return createSelection(env);
}

export function createSelection(env: SelectionEnv): SelectionInstall {
  const ctrl = createSelectionState({
    pages: env.pages,
    items: env.items,
    onChange: () => {
      env.actions.changed();
    },
  });
  const onTap = (p: ToolPointer): void => {
    selectAtPoint(env, ctrl, { pageId: p.pageId, at: p.at }, p.pointerType, {
      screen: 'editor',
      source: p.pointerType === 'pen' ? 'pencil' : 'gesture',
      point: p.client,
    });
  };
  const offInterceptor = env.setPointerInterceptor(createInterceptor({ env, ctrl, onTap }));
  ctrl.bindEnv(env);
  // Page edits (undo, redo, remote) can remove selected ids or move bounds: keep the snapshot true.
  const offPages = env.pages.subscribe(() => {
    ctrl.refresh();
  });
  const offHistory = env.history.subscribe(() => {
    ctrl.refresh();
  });
  return {
    selection: ctrl.api,
    destroy() {
      offInterceptor();
      offPages();
      offHistory();
      ctrl.destroy();
    },
  };
}
