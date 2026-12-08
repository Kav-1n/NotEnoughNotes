/**
 * Tools install stub (B1b item 1, S1). **Owner: B3**, who replaces this file whole.
 *
 * `createEngine` calls `installTools` once per engine. `null` means not installed: the engine keeps its in-memory
 * `ToolSettingsApi` (default ballpoint style) and only the built-in ballpoint is available.
 */
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Hlc, NotebookHistory, PrefsAccessor } from '@/model';
import type { ActionRegistry } from '../actions/types';
import type {
  CameraApi,
  DeviceSettings,
  EngineStrings,
  EngineToolRegistry,
  EngineTopic,
  HistoryMeta,
  HitTestApi,
  OverlayApi,
  PagesApi,
  ToolSettingsApi,
  WetInkApi,
} from '../types';

/** Engine status flags an install may read. */
export interface InstallStatus {
  /** True while the notebook is read-only (D4). */
  readOnly(): boolean;
}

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
}

export interface ToolsInstall {
  readonly settings: ToolSettingsApi;
  destroy(): void;
}

export function installTools(_env: ToolsEnv): ToolsInstall | null {
  return null;
}
