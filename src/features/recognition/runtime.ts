/**
 * The recognition runtime (B10 items 9 and 10), loaded by the `client.ts` facade with `import()`: the worker
 * connection, the model state (startup check, download, cancel, removal), one request queue in which foreground work
 * (Convert) goes before idle work, and idle recognition in the tab that holds the index lock.
 * - Nothing is fetched before `download()`, and never while the device reports no connection.
 * - A device key whose cache entries are gone (or that names another revision) reads as `off { missing }`.
 * - The worker stops after `RECOGNITION_IDLE_MS` without a request, and holds decoding while a stroke is in contact.
 */
import { scheduleClockTimer, type Clock, type TimerCancel } from '@/lib/clock';
import { createEmitter, type Unsubscribe } from '@/lib/emitter';
import type { Scheduler } from '@/lib/scheduler';
import type { ModelContext } from '@/model';
import type { LocalStore } from '@/storage';
import { DERIVED_CHANNEL, IDLE_FAILURE_LIMIT, RECOGNITION_IDLE_MS } from './constants';
import { createRecognitionConnection, WORKER_UNAVAILABLE, type WorkerLike } from './connection';
import {
  createIdleRecognizer,
  type HwrMessage,
  type IdleRecognizer,
  type IdleRecognizerDeps,
} from './idle';
import { MODEL_MANIFEST } from './manifest';
import { deleteModel, hasModel, type CacheStorageLike } from './models';
import {
  downloadFailureOf,
  MODEL_MISSING_ERROR,
  recognizeRequest,
  segmentRequest,
  type RecognitionRequestMap,
  type RecognitionRequestType,
  type RecognitionResultMap,
  type SegmentedLine,
  type StrokeBytes,
} from './protocol';
import { clearHandwriting } from './store';
import type {
  InstalledModel,
  LineInput,
  ModelKeyStore,
  ModelManifest,
  RecognitionPriority,
  RecognitionProgress,
  RecognitionState,
} from './types';

/** `services.search` as recognition uses it (structural: features never import each other's internals). */
export interface HolderLike {
  isHolder(): boolean;
  subscribeHolder(listener: () => void): Unsubscribe;
  clearHandwriting(): Promise<void>;
}

export interface DerivedPosterLike {
  postMessage(message: HwrMessage): void;
  close?(): void;
}

export interface RecognitionRuntimeDeps {
  readonly device: ModelKeyStore;
  readonly scheduler: Pick<Scheduler, 'quiet' | 'subscribe' | 'inContact'>;
  readonly clock: Clock;
  readonly createWorker: () => WorkerLike;
  /** Absolute: our origin plus `BASE_URL` (`https://host/base/`). */
  readonly baseUrl: string;
  /** `false` when the device reports no connection: `download()` then makes no request. */
  readonly online: () => boolean;
  /** The main thread's `caches` (startup check, removal); `null` when the browser has none. */
  readonly caches: CacheStorageLike | null;
  readonly store: LocalStore;
  readonly docStore: IdleRecognizerDeps['docStore'];
  readonly model: ModelContext;
  readonly library: IdleRecognizerDeps['library'];
  readonly session: IdleRecognizerDeps['session'];
  /** The index lock holder recognises in the background; removal clears the index's handwriting text. */
  readonly search?: HolderLike | undefined;
  /** Test seams: `undefined` uses the browser default, `null` means none. */
  readonly derived?: DerivedPosterLike | null;
  readonly manifest?: ModelManifest;
  readonly idleMs?: number;
  readonly quietMs?: number;
}

export interface RecognitionRuntime {
  state(): RecognitionState;
  progress(): RecognitionProgress;
  subscribe(listener: () => void): Unsubscribe;
  download(): Promise<void>;
  cancel(): void;
  remove(): Promise<void>;
  segment(strokes: readonly StrokeBytes[]): Promise<readonly SegmentedLine[] | null>;
  recognizeLine(line: LineInput, priority?: RecognitionPriority): Promise<string | null>;
  dispose(): void;
}

const MODEL_KEY = 'recognition.model';

const OFF: RecognitionState = { kind: 'off', missing: false };
const MISSING: RecognitionState = { kind: 'off', missing: true };
const FAILED: RecognitionState = { kind: 'error', reason: 'failed' };
const OFFLINE: RecognitionState = { kind: 'error', reason: 'offline' };
const NO_PROGRESS: RecognitionProgress = { done: 0, total: 0 };

/** Queued work was dropped (removal, a removed key, disposal). */
const DROPPED = 'recognition: dropped';
/** `remove()` could not delete everything: the key still names the model, and Remove can run again. */
export const REMOVE_INCOMPLETE = 'recognition: removal incomplete';

interface Job {
  readonly run: () => Promise<unknown>;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: unknown) => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sameModel(a: InstalledModel, b: InstalledModel): boolean {
  return (
    a.id === b.id &&
    a.revision === b.revision &&
    a.bytes === b.bytes &&
    a.installedAt === b.installedAt
  );
}

function browserChannel(): (DerivedPosterLike & { close(): void }) | null {
  return typeof BroadcastChannel === 'function' ? new BroadcastChannel(DERIVED_CHANNEL) : null;
}

export function createRecognitionRuntime(deps: RecognitionRuntimeDeps): RecognitionRuntime {
  const manifest = deps.manifest ?? MODEL_MANIFEST;
  const modelId = `${manifest.id}@${manifest.revision}`;
  const idleMs = deps.idleMs ?? RECOGNITION_IDLE_MS;
  const files =
    deps.caches === null ? null : { caches: deps.caches, baseUrl: deps.baseUrl, manifest };
  const changed = createEmitter();
  const derived = deps.derived === undefined ? browserChannel() : deps.derived;

  let state: RecognitionState = OFF;
  let progress: RecognitionProgress = NO_PROGRESS;
  /** The cache holds every file of the key's model (checked on this device in this session). */
  let verified = false;
  let verifySeq = 0;
  let verifying: Promise<void> | null = null;
  let downloading: Promise<void> | null = null;
  let removing: Promise<void> | null = null;
  let idle: IdleRecognizer | null = null;
  /** Idle recognition stopped after a failure that would repeat; a new download starts it again. */
  let idleStopped = false;
  let idleFailures = 0;
  let paused = deps.scheduler.inContact;
  let idleTimer: TimerCancel | null = null;
  let disposed = false;

  const foreground: Job[] = [];
  const background: Job[] = [];
  let active = false;

  const connection = createRecognitionConnection({
    createWorker: deps.createWorker,
    clock: deps.clock,
    onEvent: (event) => {
      if (downloading !== null && state.kind === 'downloading' && event.done !== state.done) {
        setState({ kind: 'downloading', done: event.done, total: event.total });
      }
    },
  });

  function setState(next: RecognitionState): void {
    if (next === state) return;
    state = next;
    changed.emit();
  }

  function setProgress(next: RecognitionProgress | null): void {
    const value = next ?? NO_PROGRESS;
    if (value.done === progress.done && value.total === progress.total) return;
    progress = value.total === 0 ? NO_PROGRESS : value;
    changed.emit();
  }

  function readyState(model: InstalledModel): RecognitionState {
    return state.kind === 'ready' && sameModel(state.model, model)
      ? state
      : { kind: 'ready', model };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The worker queue: one request at a time, foreground first; the worker stops after `idleMs` without one.

  function cancelIdleTimer(): void {
    idleTimer?.();
    idleTimer = null;
  }

  function armIdleTimer(): void {
    cancelIdleTimer();
    if (disposed || active || downloading !== null || !connection.running()) return;
    idleTimer = scheduleClockTimer(deps.clock, idleMs, () => {
      idleTimer = null;
      if (!active && downloading === null && !connection.busy()) connection.terminate();
    });
  }

  function next(): void {
    if (active) return;
    const job = foreground.shift() ?? background.shift();
    if (job === undefined) {
      armIdleTimer();
      return;
    }
    active = true;
    cancelIdleTimer();
    void job
      .run()
      .then(job.resolve, job.reject)
      .finally(() => {
        active = false;
        next();
      });
  }

  function schedule<T>(priority: RecognitionPriority, run: () => Promise<T>): Promise<T> {
    if (disposed) return Promise.reject(new Error(DROPPED));
    return new Promise<T>((resolve, reject) => {
      (priority === 'foreground' ? foreground : background).push({
        run,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      next();
    });
  }

  function dropQueued(): void {
    const error = new Error(DROPPED);
    for (const job of [...foreground.splice(0), ...background.splice(0)]) job.reject(error);
  }

  /** A worker request; a worker started while a stroke is in contact is paused at once. */
  function request<T extends RecognitionRequestType>(
    type: T,
    payload: RecognitionRequestMap[T],
  ): Promise<RecognitionResultMap[T]> {
    const running = connection.running();
    const pending = connection.request(type, payload);
    if (!running && paused) connection.notify('pause'); // a message type: catalogue-guard: not-an-icon
    return pending;
  }

  function markMissing(): void {
    verified = false;
    stopIdle();
    setState(MISSING);
  }

  /** Foreground work never throws: a failure resolves `null` (a missing model also updates the state). */
  async function foregroundCall<T>(run: () => Promise<T>): Promise<T | null> {
    try {
      return await schedule('foreground', run);
    } catch (error: unknown) {
      if (messageOf(error) === MODEL_MISSING_ERROR && state.kind === 'ready') markMissing();
      return null;
    }
  }

  /**
   * Idle work rejects only when recognition cannot go on (the pump then stops); other failures resolve `null`. Only a
   * recognised line resets the failure count: segmenting needs no model, so it succeeds while the decoder fails.
   */
  async function idleCall<T>(run: () => Promise<T>, recognises: boolean): Promise<T | null> {
    try {
      const result = await schedule('idle', run);
      if (recognises) idleFailures = 0;
      return result;
    } catch (error: unknown) {
      const message = messageOf(error);
      idleFailures += 1;
      if (
        message === MODEL_MISSING_ERROR ||
        message === WORKER_UNAVAILABLE ||
        message === DROPPED ||
        idleFailures >= IDLE_FAILURE_LIMIT
      ) {
        throw error;
      }
      return null;
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Idle recognition: the lock holder, with a verified model.

  function stopIdle(): void {
    const running = idle;
    idle = null;
    running?.dispose();
    setProgress(null);
  }

  function startIdle(): void {
    idleFailures = 0;
    const recognizer: IdleRecognizer = createIdleRecognizer({
      docStore: deps.docStore,
      store: deps.store,
      model: deps.model,
      library: deps.library,
      session: deps.session,
      scheduler: deps.scheduler,
      modelId,
      ...(deps.quietMs === undefined ? {} : { quietMs: deps.quietMs }),
      segment: (strokes) => idleCall(() => request('segment', segmentRequest(strokes)), false),
      recognize: (strokes) =>
        idleCall(() => request('recognize', recognizeRequest(deps.baseUrl, strokes)), true),
      post: (message) => {
        try {
          derived?.postMessage(message);
        } catch {
          // A closed channel: search picks the page up on its next pass.
        }
      },
      onProgress: (value) => {
        if (idle === recognizer) setProgress(value);
      },
      onStopped: (error) => {
        if (idle !== recognizer) return;
        idle = null;
        idleStopped = true;
        setProgress(null);
        if (messageOf(error) === MODEL_MISSING_ERROR && state.kind === 'ready') markMissing();
      },
    });
    idle = recognizer;
  }

  function syncIdle(): void {
    const wanted =
      !disposed &&
      !idleStopped &&
      verified &&
      state.kind === 'ready' &&
      downloading === null &&
      removing === null &&
      deps.search?.isHolder() === true;
    if (wanted && idle === null) startIdle();
    else if (!wanted && idle !== null) stopIdle();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The model state.

  async function checkCache(key: InstalledModel): Promise<boolean> {
    if (files === null || key.id !== manifest.id || key.revision !== manifest.revision)
      return false;
    try {
      return await hasModel(files);
    } catch {
      return false;
    }
  }

  /** Reads the device key and checks its cache entries (startup, and a key another tab changed). */
  function verify(): Promise<void> {
    const seq = ++verifySeq;
    const key = deps.device.get(MODEL_KEY);
    if (key === null) {
      verified = false;
      stopIdle();
      setState(OFF);
      verifying = null;
      return Promise.resolve();
    }
    // Optimistic until the check answers: the card shows the installed model at once.
    if (state.kind !== 'ready') setState(readyState(key));
    const check = checkCache(key).then((present) => {
      if (seq !== verifySeq || disposed || downloading !== null || removing !== null) return;
      verifying = null;
      verified = present;
      if (present) setState(readyState(key));
      else {
        stopIdle();
        setState(MISSING);
      }
      syncIdle();
    });
    verifying = check;
    return check;
  }

  function onKeyChanged(): void {
    // A download or a removal in this tab writes the key itself and sets the state when it settles.
    if (disposed || downloading !== null || removing !== null) return;
    const key = deps.device.get(MODEL_KEY);
    if (key === null) {
      if (state.kind !== 'ready' && !(state.kind === 'off' && state.missing)) return;
      // Removed in another tab: stop at once, then drop any line this tab wrote while the removal ran.
      const wasRecognizing = idle !== null;
      verifySeq += 1;
      verifying = null;
      verified = false;
      stopIdle();
      dropQueued();
      connection.terminate();
      setState(OFF);
      // Drop any line this tab wrote while the removal ran, from the store and from the index.
      if (wasRecognizing) {
        void clearHandwriting(deps.store)
          .then(() => deps.search?.clearHandwriting())
          .catch(() => undefined);
      }
      return;
    }
    if (state.kind === 'ready' && verified && sameModel(state.model, key)) return;
    void verify();
  }

  /** The worker downloads, verifies and caches every file; then the device key names the model. */
  async function downloadOutcome(): Promise<RecognitionState> {
    try {
      await request('download', { baseUrl: deps.baseUrl });
    } catch (error: unknown) {
      const reason = downloadFailureOf(messageOf(error));
      if (reason !== 'cancelled') return reason === 'offline' ? OFFLINE : FAILED;
      // A cancelled retry also deleted the files an existing key named.
      verified = false;
      return deps.device.get(MODEL_KEY) === null ? OFF : MISSING;
    }
    const installed: InstalledModel = {
      id: manifest.id,
      revision: manifest.revision,
      bytes: manifest.bytes,
      installedAt: deps.clock.now(),
    };
    try {
      await deps.device.set(MODEL_KEY, installed);
    } catch {
      // Without the key the next session would not know the files: delete them (best effort), so the error's
      // "Nothing was saved" holds, and a retry downloads again.
      if (files !== null) await deleteModel(files).catch(() => undefined);
      return FAILED;
    }
    verified = true;
    idleStopped = false;
    return readyState(installed);
  }

  async function runDownload(): Promise<void> {
    stopIdle();
    setState({ kind: 'downloading', done: 0, total: manifest.bytes });
    const outcome = await downloadOutcome();
    verifySeq += 1;
    verifying = null;
    setState(outcome);
  }

  /**
   * Deletes the model's files, every `hwr` line and marker and the index's handwriting text, then the key. Each step
   * runs even when an earlier one failed, and the key goes only once the rest are gone: a failed or interrupted
   * removal keeps the key naming the model, so this tab and the next start show what is left (installed, or missing
   * once its files went) and Remove can run again. It never reports success over a leftover. True when all went.
   */
  async function removeAll(): Promise<boolean> {
    stopIdle();
    if (downloading !== null) {
      connection.notify('cancel');
      await downloading.catch(() => undefined);
    }
    verifySeq += 1;
    verifying = null;
    verified = false;
    dropQueued();
    connection.terminate();
    const attempt = async (step: () => Promise<unknown> | undefined): Promise<boolean> => {
      try {
        await step();
        return true;
      } catch {
        return false;
      }
    };
    const filesGone = files === null || (await attempt(() => deleteModel(files)));
    const linesGone = await attempt(() => clearHandwriting(deps.store));
    const indexClear = await attempt(() => deps.search?.clearHandwriting());
    const complete =
      filesGone &&
      linesGone &&
      indexClear &&
      (await attempt(() => deps.device.set(MODEL_KEY, null)));
    idleStopped = false;
    if (complete) setState(OFF);
    return complete;
  }

  if (deps.device.get(MODEL_KEY) !== null) void verify();
  const offs: Unsubscribe[] = [
    deps.device.subscribe(MODEL_KEY, onKeyChanged),
    deps.scheduler.subscribe(() => {
      const contact = deps.scheduler.inContact;
      if (contact === paused) return;
      paused = contact;
      connection.notify(contact ? 'pause' : 'resume'); // message types: catalogue-guard: not-an-icon
    }),
  ];
  if (deps.search !== undefined) offs.push(deps.search.subscribeHolder(syncIdle));

  return {
    state: () => state,
    progress: () => progress,
    subscribe: (listener) => changed.subscribe(listener),

    download(): Promise<void> {
      if (disposed || removing !== null) return Promise.resolve();
      if (downloading !== null) return downloading;
      if (state.kind === 'ready') return Promise.resolve();
      if (!deps.online()) {
        setState(OFFLINE);
        return Promise.resolve();
      }
      const run = runDownload().finally(() => {
        downloading = null;
        armIdleTimer();
        syncIdle();
      });
      downloading = run;
      return run;
    },

    cancel(): void {
      if (downloading !== null) connection.notify('cancel');
    },

    remove(): Promise<void> {
      if (disposed) return Promise.resolve();
      if (removing !== null) return removing;
      const run = removeAll()
        .finally(() => {
          removing = null;
        })
        .then(async (complete) => {
          if (complete) return;
          // Something is left: show what the key and the cache hold now, and tell the caller.
          if (!disposed) await verify();
          throw new Error(REMOVE_INCOMPLETE);
        });
      removing = run;
      return run;
    },

    async segment(strokes): Promise<readonly SegmentedLine[] | null> {
      if (strokes.length === 0) return [];
      return foregroundCall(() => request('segment', segmentRequest(strokes)));
    },

    async recognizeLine(line, priority = 'foreground'): Promise<string | null> {
      if (verifying !== null) await verifying;
      if (state.kind !== 'ready' || !verified) return null;
      const run = (): Promise<string> =>
        request('recognize', recognizeRequest(deps.baseUrl, line.strokes));
      if (priority === 'foreground') return foregroundCall(run);
      try {
        return await schedule('idle', run);
      } catch {
        return null;
      }
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      stopIdle();
      cancelIdleTimer();
      for (const off of offs.splice(0)) off();
      dropQueued();
      connection.dispose();
      if (deps.derived === undefined) derived?.close?.();
      changed.clear();
    },
  };
}
