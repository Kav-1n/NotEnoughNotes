import type {
  CameraApi,
  ClientRect,
  Engine,
  HitTestApi,
  PagesApi,
  SelectionApi,
  SelectionSnapshot,
} from '@/engine/types';
import type { Unsubscribe } from '@/lib/emitter';
import type { PrefsAccessor } from '@/model';
import type { LocalStore } from '@/storage';
import { isWritingStroke } from './segment';
import type { RecognitionClient } from './types';

export type ConvertPhase = 'closed' | 'offer' | 'converting' | 'preview' | 'empty' | 'failed';

export interface ConvertSnapshot {
  readonly phase: ConvertPhase;
  /** The recognised text while previewing, else `''`. */
  readonly text: string;
  /** The device was offline when the offer opened: nothing is requested until a retry. */
  readonly offline: boolean;
  /** The selection box (client px) when the session started: the sheet's fallback anchor. */
  readonly box: ClientRect | null;
  /** Counts sessions, so the sheet starts each one with a fresh draft. */
  readonly session: number;
}

export const CLOSED_CONVERT_SNAPSHOT: ConvertSnapshot = {
  phase: 'closed',
  text: '',
  offline: false,
  box: null,
  session: 0,
};

/** What Convert reads from the engine (a structural slice of `EngineExtensionContext`, so tests pass fakes). */
export interface ConvertHost {
  readonly selection: Pick<SelectionApi, 'get' | 'set' | 'subscribe'>;
  readonly hit: Pick<HitTestApi, 'stroke'>;
  readonly pages: Pick<PagesApi, 'page' | 'edit' | 'hold'>;
  readonly camera: Pick<CameraApi, 'toClient'>;
  readonly prefs: Pick<PrefsAccessor, 'get'>;
  /** The engine `status` snapshot's `readOnly`. */
  readOnly(): boolean;
  subscribeStatus(listener: () => void): Unsubscribe;
  announce(message: string): void;
}

export interface ConvertDeps {
  readonly client: Pick<
    RecognitionClient,
    | 'state'
    | 'subscribe'
    | 'downloadBytes'
    | 'download'
    | 'cancel'
    | 'segment'
    | 'recognizeLine'
    | 'trackConvert'
  >;
  readonly store: LocalStore;
  /** `navigator.onLine`. */
  readonly online: () => boolean;
}

export interface ConvertController {
  readonly getSnapshot: () => ConvertSnapshot;
  readonly subscribe: (listener: () => void) => Unsubscribe;
  /** `selection.convertToText`'s `enabled`: writing strokes selected, not read-only, no session open. */
  readonly canStart: () => boolean;
  start(): void | Promise<void>;
  /** The offer's Download (or Try again). */
  download(): void;
  /** Converts the previewed text (as edited; blank text does nothing). */
  apply(text: string): void;
  /** The sheet's Cancel: closes, and cancels a model download in progress. */
  cancel(): void;
  /** Escape or a tap outside: closes and drops any result; a running download continues. */
  dismiss(): void;
  /** The recognition state the offer shows. */
  readonly recognition: ConvertDeps['client'];
  destroy(): void;
}

export function hasWritingStroke(
  snap: SelectionSnapshot,
  hit: Pick<HitTestApi, 'stroke'>,
): boolean {
  const pageId = snap.pageId;
  if (snap.empty || pageId === null || !snap.hasPen) return false;
  return snap.strokeIds.some((id) => {
    const stroke = hit.stroke(pageId, id);
    return stroke !== null && isWritingStroke(stroke);
  });
}

const controllers = new WeakMap<Engine, ConvertController>();
const bindListeners = new Set<() => void>();

function notifyBinding(): void {
  for (const listener of [...bindListeners]) listener();
}

/** Makes `controller` the engine's Convert controller (the sheet finds it through `convertControllerOf`). */
export function bindConvert(engine: Engine, controller: ConvertController): () => void {
  controllers.set(engine, controller);
  notifyBinding();
  return () => {
    if (controllers.get(engine) === controller) controllers.delete(engine);
    notifyBinding();
  };
}

export function convertControllerOf(engine: Engine): ConvertController | null {
  return controllers.get(engine) ?? null;
}

/** Fires when a controller is bound or unbound (the sheet may render before the extension runs). */
export function subscribeConvertBinding(listener: () => void): () => void {
  bindListeners.add(listener);
  return () => {
    bindListeners.delete(listener);
  };
}
