import { createEmitter } from '@/lib/emitter';
import { t } from '@/ui/strings';
import type {
  AudioService,
  AudioServiceDeps,
  AudioState,
  FiveBarLevels,
  PlaybackRate,
  RecordingClock,
} from './constants';
import type { AudioServiceRuntime } from './serviceRuntime';

const IDLE_STATE: AudioState = { kind: 'idle' };
const ZERO: FiveBarLevels = [0, 0, 0, 0, 0];
const isRate = (v: unknown): v is PlaybackRate =>
  v === 0.5 || v === 0.75 || v === 1 || v === 1.25 || v === 1.5 || v === 2;

export function createAudioService(deps: AudioServiceDeps): AudioService {
  const stateEmitter = createEmitter();
  const clockEmitter = createEmitter();
  const abort = new AbortController();
  let disposed = false;
  let rt: AudioServiceRuntime | null = null;
  let rtPromise: Promise<AudioServiceRuntime | null> | null = null;
  const isStopped = (): boolean => disposed;

  const initRate = deps.device?.get('audio.playbackRate');
  let rate: PlaybackRate = isRate(initRate) ? initRate : 1;

  const unsubIdle = deps.idle.registerBlocker({
    id: 'audio',
    isBusy: () => (rt?.state().kind ?? 'idle') !== 'idle',
    subscribe: (cb) => stateEmitter.subscribe(cb),
  });
  const unsubRate =
    deps.device?.subscribe('audio.playbackRate', () => {
      const next = deps.device?.get('audio.playbackRate');
      if (isRate(next) && next !== rate) {
        rate = next;
        rt?.setRate(next);
      }
    }) ?? (() => undefined);

  const load = (): Promise<AudioServiceRuntime | null> =>
    disposed
      ? Promise.resolve(null)
      : rt !== null
        ? Promise.resolve(rt)
        : (rtPromise ??= import('./serviceRuntime').then(({ createAudioServiceRuntime }) =>
            isStopped()
              ? null
              : (rt = createAudioServiceRuntime(deps, svc, stateEmitter, clockEmitter, () => rate)),
          ));

  const run =
    <A extends unknown[]>(fn: (r: AudioServiceRuntime, ...a: A) => Promise<void>) =>
    async (...a: A): Promise<void> => {
      const r = await load();
      if (r) await fn(r, ...a);
    };

  if (deps.autoRecover !== false) {
    const ok = (): boolean => !isStopped() && !abort.signal.aborted && !deps.store.closed;
    void deps.scheduler
      .quiet(undefined, abort.signal)
      .then(async () => {
        if (!ok()) return;
        const count = await deps.store.tx(['recChunks'], 'readonly', (tx) =>
          tx.objectStore('recChunks').count(),
        );
        if (count <= 0 || !ok()) return;
        const r = await load();
        if (r && ok()) await r.runBootRecovery(abort.signal);
      })
      .catch(() => undefined);
  }

  const clockFor = (id: string | null): RecordingClock => ({
    current: () => rt?.clockSampleFor(id) ?? null,
    subscribe: (cb) => clockEmitter.subscribe(cb),
  });

  const svc: AudioService = {
    clock: clockFor(null),
    clockFor,
    state: () => rt?.state() ?? IDLE_STATE,
    subscribe: (cb) => stateEmitter.subscribe(cb),
    record: run((r, nbId: string) => r.record(nbId)),
    resumeInterrupted: run((r, nbId: string) => r.resumeInterrupted(nbId)),
    pause: () => rt?.pause(),
    resume: () => rt?.resume(),
    stop: async () => {
      if (rt) await rt.stop();
    },
    play: run((r, nbId: string, recId: string, atMs?: number) => r.play(nbId, recId, atMs)),
    pausePlayback: () => rt?.pausePlayback(),
    seek: (ms) => rt?.seek(ms),
    setRate(next) {
      if (disposed || !isRate(next)) return;
      rate = next;
      void deps.device?.set('audio.playbackRate', next).catch(() => undefined);
      rt?.setRate(next);
      deps.announce?.(t('audio.speedLabel', { rate: next }));
    },
    openPlayer(nbId, recId) {
      void load().then((r) => r?.openPlayer(nbId, recId));
    },
    closePlayer: () => rt?.closePlayer(),
    renameRecording: run((r, nbId: string, recId: string, title: string) =>
      r.renameRecording(nbId, recId, title),
    ),
    deleteRecording: run((r, nbId: string, recId: string) => r.deleteRecording(nbId, recId)),
    levels: () => rt?.levels() ?? ZERO,
    interruptedFor: (nbId) => rt?.interruptedFor(nbId) ?? null,
    dismissInterrupted: (nbId) => rt?.dismissInterrupted(nbId),
    playerDiagnostics: () => rt?.playerDiagnostics() ?? null,
    async dispose() {
      if (disposed) return;
      disposed = true;
      abort.abort();
      unsubIdle();
      unsubRate();
      const p = rtPromise;
      rtPromise = null;
      const loaded = rt ?? (p ? await p.catch(() => null) : null);
      rt = null;
      if (loaded) await loaded.dispose();
      clockEmitter.clear();
      stateEmitter.clear();
    },
  };
  return svc;
}
