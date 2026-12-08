/**
 * Gestures install stub (B1b item 1, J4). **Owner: B12**, who replaces this file whole (and owns `palm/**`).
 *
 * `createEngine` calls `installGestures` once per engine. `null` means not installed: the engine keeps
 * `minimalPanPinch` (two-finger pan and pinch), ignores one finger and applies only the pen-lockout filter.
 */
import type { Clock } from '@/lib/clock';
import type { Scheduler } from '@/lib/scheduler';
import type { NotebookHistory, PrefsAccessor } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { ActionRegistry } from '../actions/types';
import type { GestureRecognizer, PalmShield } from '../input/gesture';
import type {
  CameraApi,
  DeviceSettings,
  EngineStrings,
  EngineToolRegistry,
  EngineTopic,
  GestureEvent,
  HistoryMeta,
  HitTestApi,
  OverlayApi,
  PagesApi,
} from '../types';

/** The router hooks B12 drives. */
export interface GesturesRouter {
  reclassifyAsPalm(pointerId: number): void;
  setSpacePanActive(active: boolean): void;
}

export interface GesturesEnv {
  readonly router: GesturesRouter;
  readonly camera: CameraApi;
  readonly pages: PagesApi;
  readonly hit: HitTestApi;
  readonly tools: EngineToolRegistry;
  readonly actions: ActionRegistry;
  readonly history: NotebookHistory<HistoryMeta>;
  readonly overlay: OverlayApi;
  readonly device: DeviceSettings;
  readonly prefs: PrefsAccessor;
  readonly bridge: PlatformBridge;
  readonly scheduler: Scheduler;
  readonly clock: Clock;
  readonly strings: EngineStrings;
  announce(message: string): void;
  emit(topic: EngineTopic): void;
  emitGesture(event: GestureEvent): void;
}

export interface GesturesInstall {
  readonly recognizer: GestureRecognizer;
  readonly palm: PalmShield;
  destroy(): void;
}

export function installGestures(_env: GesturesEnv): GesturesInstall | null {
  return null;
}
