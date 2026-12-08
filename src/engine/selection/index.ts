/**
 * Selection install stub (B1b item 1, S1). **Owner: B3s**, who replaces this file whole.
 *
 * `createEngine` calls `installSelection` once per engine. `null` means not installed: the engine keeps its empty
 * `SelectionApi` stub and no pointer interceptor.
 */
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { Hlc, ModelContext, NotebookHistory } from '@/model';
import type { ActionRegistry } from '../actions/types';
import type { InstallStatus } from '../tools';
import type {
  CameraApi,
  EngineStrings,
  EngineToolRegistry,
  EngineTopic,
  HistoryMeta,
  HitTestApi,
  ItemKindRegistry,
  OverlayApi,
  PagesApi,
  PointerInterceptor,
  SelectionApi,
} from '../types';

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
  emit(topic: EngineTopic): void;
  /** Asked first for every pen/mouse down and every 1-finger touch the palm shield lets through (J3). */
  setPointerInterceptor(fn: PointerInterceptor): Unsubscribe;
  /**
   * Hides strokes and items from the live page tiles (while a selection is being transformed). Delegates to
   * `PagesApi.excludeFromTiles` (ref-counted per id).
   */
  excludeFromTiles(pageId: string, ids: readonly string[]): Unsubscribe;
  /** Renders the given strokes and items of the current page to a PNG at `scale` device px per pt. */
  renderSelection(ids: readonly string[], scale: number): Promise<Blob>;
}

export interface SelectionInstall {
  readonly selection: SelectionApi;
  destroy(): void;
}

export function installSelection(_env: SelectionEnv): SelectionInstall | null {
  return null;
}
