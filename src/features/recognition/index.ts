/**
 * Recognition feature API (B10 items 9 to 12; ADR-0005 §6): types, constants, the editor installer (the
 * `'b10.convert'` extension, which registers `selection.convertToText`) and `loadRecognitionUi()`. Library-side code
 * imports `./boot` instead (B4-fix ruling 7).
 */
import type { EngineExtensionFactory } from '@/engine/types';
import type { LocalStore } from '@/storage';
import { createConvertExtension } from './extension';
import type { RecognitionClient } from './types';
import type * as UiModule from './ui';

export {
  CONVERT_LINE_HEIGHT,
  CONVERT_MIN_WIDTH_PT,
  DERIVED_CHANNEL,
  HWR_KIND,
  HWR_MAX_TOKENS,
  IDLE_FAILURE_LIMIT,
  LINE_GAP_RATIO,
  LINE_OVERLAP_RATIO,
  MAX_STROKE_RATIO,
  MIN_STROKE_HEIGHT,
  MODELS_CACHE,
  RECOGNITION_IDLE_MS,
  RECOGNITION_QUIET_MS,
  RECOGNITION_TIMEOUT_MS,
  SMALL_MARK_RATIO,
  SMALL_MARK_REACH,
} from './constants';
export {
  convertControllerOf,
  subscribeConvertBinding,
  type ConvertController,
  type ConvertPhase,
  type ConvertSnapshot,
} from './convert';
export type {
  HwrLine,
  InstalledModel,
  RecognitionClient,
  RecognitionErrorReason,
  RecognitionProgress,
  RecognitionState,
} from './types';

/** What `installRecognitionEditor` needs from the app services (structural: features never import `src/app/**`). */
export interface RecognitionEditorServices {
  readonly extensions: { register(id: string, factory: EngineExtensionFactory): () => void };
  readonly recognition?: RecognitionClient | undefined;
  readonly store: LocalStore;
}

function browserOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine;
}

/**
 * Registers the `'b10.convert'` extension (a no-op without `services.recognition`, e.g. in fixtures); B3s's selection
 * bar shows Convert once `selection.convertToText` exists.
 */
export function installRecognitionEditor(
  services: RecognitionEditorServices,
  online: () => boolean = browserOnline,
): () => void {
  const client = services.recognition;
  if (client === undefined) return () => undefined;
  return services.extensions.register(
    'b10.convert',
    createConvertExtension({ client, store: services.store, online }),
  );
}

/** The editor-only recognition UI chunk (the Convert sheet). */
export const loadRecognitionUi = (): Promise<typeof UiModule> => import('./ui');
