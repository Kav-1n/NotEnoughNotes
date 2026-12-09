/**
 * `services.recognition` (B10 items 9 to 12): a tiny facade in the Library entry. Without an installed model it loads
 * nothing; with one it loads the runtime (`import()`) at the first `scheduler.quiet()`, and `download()` or
 * `remove()` load it on demand. Until the runtime answers, the state follows the device key. It also holds the
 * `'b10.download'` and `'b10.convert'` idle blockers. A failed chunk load is retried on the next call; `remove()`
 * rejects on one (and on a removal that left something behind), so the card never reports a removal that did not run.
 */
import type { Unsubscribe } from '@/lib/emitter';
import type {
  createRecognitionRuntime,
  RecognitionRuntime,
  RecognitionRuntimeDeps,
} from './runtime';
import type {
  IdleBlockerHost,
  InstalledModel,
  RecognitionClient,
  RecognitionProgress,
  RecognitionState,
  SegmentedLine,
} from './types';

export interface RecognitionClientDeps extends RecognitionRuntimeDeps {
  /** `services.idle`: the client registers `'b10.download'` and `'b10.convert'` with it. */
  readonly idle?: IdleBlockerHost | undefined;
}

/** Loads the runtime chunk (a test seam; the default is a literal `import()`). */
export type RecognitionRuntimeLoader = () => Promise<{
  readonly createRecognitionRuntime: typeof createRecognitionRuntime;
}>;

/**
 * The manifest's download total (model plus ORT, the R7 `{size}`), kept here so the Library entry does not import
 * the manifest; `client.test.ts` checks it against `MODEL_MANIFEST.bytes`.
 */
export const MODEL_DOWNLOAD_BYTES = 82_984_037;

const MODEL_KEY = 'recognition.model';
const OFF: RecognitionState = { kind: 'off', missing: false };
const FAILED: RecognitionState = { kind: 'error', reason: 'failed' };
const OFFLINE: RecognitionState = { kind: 'error', reason: 'offline' };
const NO_PROGRESS: RecognitionProgress = { done: 0, total: 0 };

function stateOfKey(key: InstalledModel | null): RecognitionState {
  return key === null ? OFF : { kind: 'ready', model: key };
}

export function createRecognitionClient(
  deps: RecognitionClientDeps,
  load: RecognitionRuntimeLoader = () => import('./runtime'),
): RecognitionClient {
  const listeners = new Set<() => void>();
  const convertListeners = new Set<() => void>();
  const quiet = new AbortController();
  let runtime: RecognitionRuntime | null = null;
  let loading: Promise<RecognitionRuntime> | null = null;
  let optimistic = stateOfKey(deps.device.get(MODEL_KEY));
  let converting = 0;
  let disposed = false;

  const emit = (set: Set<() => void>): void => {
    for (const listener of [...set]) listener();
  };
  const state = (): RecognitionState => runtime?.state() ?? optimistic;

  const start = (): Promise<RecognitionRuntime> => {
    loading ??= load().then(
      ({ createRecognitionRuntime }) => {
        if (disposed) throw new Error('recognition: disposed');
        const next = createRecognitionRuntime(deps);
        next.subscribe(() => {
          emit(listeners);
        });
        runtime = next;
        emit(listeners);
        return next;
      },
      (error: unknown) => {
        loading = null;
        throw error;
      },
    );
    return loading;
  };

  const startQuietly = (): void => {
    deps.scheduler
      .quiet(undefined, quiet.signal)
      .then(start)
      .catch(() => undefined);
  };

  if (optimistic.kind === 'ready') startQuietly();

  const offs: Unsubscribe[] = [
    // Another tab installed or removed the model before this tab loaded the runtime.
    deps.device.subscribe(MODEL_KEY, () => {
      if (runtime !== null || disposed) return;
      optimistic = stateOfKey(deps.device.get(MODEL_KEY));
      emit(listeners);
      if (optimistic.kind === 'ready') startQuietly();
    }),
  ];
  if (deps.idle !== undefined) {
    offs.push(
      deps.idle.registerBlocker({
        id: 'b10.download',
        isBusy: () => state().kind === 'downloading',
        subscribe: (listener) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      }),
      deps.idle.registerBlocker({
        id: 'b10.convert',
        isBusy: () => converting > 0,
        subscribe: (listener) => {
          convertListeners.add(listener);
          return () => {
            convertListeners.delete(listener);
          };
        },
      }),
    );
  }

  return {
    state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    downloadBytes: MODEL_DOWNLOAD_BYTES,
    progress: () => runtime?.progress() ?? NO_PROGRESS,

    async download(): Promise<void> {
      if (disposed) return;
      // Offline, nothing is requested (not even the runtime chunk).
      if (runtime === null && !deps.online()) {
        optimistic = OFFLINE;
        emit(listeners);
        return;
      }
      const ready = await start().catch(() => null);
      if (ready === null) {
        optimistic = deps.online() ? FAILED : OFFLINE;
        emit(listeners);
        return;
      }
      await ready.download();
    },

    cancel(): void {
      runtime?.cancel();
    },

    async remove(): Promise<void> {
      if (disposed) return;
      // A runtime that cannot load removes nothing, so the caller hears of it (`remove()` rejects).
      const ready = await start();
      await ready.remove();
    },

    async recognizeLine(line, priority): Promise<string | null> {
      if (disposed || state().kind !== 'ready') return null;
      const ready = await start().catch(() => null);
      return ready === null ? null : ready.recognizeLine(line, priority);
    },

    async segment(strokes): Promise<readonly SegmentedLine[] | null> {
      if (disposed) return null;
      const ready = await start().catch(() => null);
      return ready === null ? null : ready.segment(strokes);
    },

    trackConvert<T>(work: Promise<T>): Promise<T> {
      converting += 1;
      emit(convertListeners);
      const settle = (): void => {
        converting -= 1;
        emit(convertListeners);
      };
      void work.then(settle, settle);
      return work;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      quiet.abort();
      for (const off of offs.splice(0)) off();
      runtime?.dispose();
      runtime = null;
      listeners.clear();
      convertListeners.clear();
    },
  };
}
