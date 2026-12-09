import { createEmitter } from '@/lib/emitter';
import {
  INTERRUPTED_PROMPTS_META_KEY,
  type AudioService,
  type AudioServiceDeps,
  type AudioState,
  type FiveBarLevels,
  type RecordingClock,
} from './constants';
import type { AudioServiceRuntime } from './serviceRuntime';

const IDLE: AudioState = { kind: 'idle' };
const ZERO: FiveBarLevels = [0, 0, 0, 0, 0];

export function createAudioService(deps: AudioServiceDeps): AudioService {
  const se = createEmitter();
  const ce = createEmitter();
  const ac = new AbortController();
  let off = false;
  let rt: AudioServiceRuntime | null = null;
  let p: Promise<AudioServiceRuntime | null> | null = null;
  const live = (): boolean => !off;

  const unsubIdle = deps.idle.registerBlocker({
    id: 'audio',
    isBusy: () => (rt?.state().kind ?? 'idle') !== 'idle',
    subscribe: (cb) => se.subscribe(cb),
  });

  const load = (): Promise<AudioServiceRuntime | null> =>
    off
      ? Promise.resolve(null)
      : rt
        ? Promise.resolve(rt)
        : (p ??= import('./serviceRuntime').then((m) =>
            live() ? (rt = m.createAudioServiceRuntime(deps, svc, se, ce)) : null,
          ));

  const call =
    <A extends unknown[]>(fn: (r: AudioServiceRuntime, ...a: A) => Promise<void>) =>
    (...a: A): Promise<void> =>
      load().then((r) => (r ? fn(r, ...a) : undefined));

  if (deps.autoRecover !== false) {
    const ok = (): boolean => live() && !ac.signal.aborted && !deps.store.closed;
    void deps.scheduler
      .quiet(undefined, ac.signal)
      .then(() =>
        ok()
          ? deps.store.tx(['recChunks', 'meta'], 'readonly', async (t) => {
              const count = await t.objectStore('recChunks').count();
              const saved: unknown = await t.objectStore('meta').get(INTERRUPTED_PROMPTS_META_KEY);
              const hasSaved =
                typeof saved === 'object' && saved !== null && Object.keys(saved).length > 0;
              return count > 0 || hasSaved;
            })
          : false,
      )
      .then((shouldLoad) =>
        shouldLoad && ok()
          ? load().then((r) => (ok() ? r?.runBootRecovery(ac.signal) : undefined))
          : undefined,
      )
      .catch(() => undefined);
  }

  const clockFor = (id: string | null): RecordingClock => ({
    current: () => rt?.clockSampleFor(id) ?? null,
    subscribe: (cb) => ce.subscribe(cb),
  });

  const svc: AudioService = {
    clock: clockFor(null),
    clockFor,
    state: () => rt?.state() ?? IDLE,
    subscribe: (cb) => se.subscribe(cb),
    record: call((r, id: string) => r.record(id)),
    pause: () => rt?.pause(),
    resume: () => rt?.resume(),
    stop: () => (rt ? rt.stop() : Promise.resolve()),
    play: call((r, n: string, id: string, at?: number) => r.play(n, id, at)),
    pausePlayback: () => rt?.pausePlayback(),
    seek: (ms) => rt?.seek(ms),
    setRate: (r) => {
      if (rt) rt.setRate(r);
      else void load().then((x) => x?.setRate(r));
    },
    openPlayer: (n, r) => {
      void load().then((x) => x?.openPlayer(n, r));
    },
    closePlayer: () => rt?.closePlayer(),
    renameRecording: call((r, n: string, id: string, t: string) => r.renameRecording(n, id, t)),
    deleteRecording: call((r, n: string, id: string) => r.deleteRecording(n, id)),
    levels: () => rt?.levels() ?? ZERO,
    interruptedFor: (id) => rt?.interruptedFor(id) ?? null,
    resumeInterrupted: call((r, id: string) => r.resumeInterrupted(id)),
    dismissInterrupted: (id) => rt?.dismissInterrupted(id),
    startErrorFor: (id) => rt?.startErrorFor(id) ?? null,
    dismissStartError: (id) => rt?.dismissStartError(id),
    savingWarningFor: (id) => rt?.savingWarningFor(id) ?? null,
    dismissSavingWarning: (id) => rt?.dismissSavingWarning(id),
    playerDiagnostics: () => rt?.playerDiagnostics() ?? null,
    dispose: () => {
      if (off) return Promise.resolve();
      off = true;
      ac.abort();
      unsubIdle();
      const q = p;
      p = null;
      const cur = rt;
      rt = null;
      return (cur ? Promise.resolve(cur) : q ? q.catch(() => null) : Promise.resolve(null)).then(
        (x) =>
          Promise.resolve(x?.dispose()).then(() => {
            ce.clear();
            se.clear();
          }),
      );
    },
  };
  return svc;
}
