import type {
  AudioService,
  AudioServiceDeps,
  AudioState,
  FiveBarLevels,
  RecordingClock,
} from './constants';

export type { AudioService, AudioServiceDeps };

const IDLE: AudioState = { kind: 'idle' };
const ZERO: FiveBarLevels = [0, 0, 0, 0, 0];
const NOOP = (): void => undefined;
const ASYNC_NOOP = (): Promise<void> => Promise.resolve();
const INERT_CLOCK: RecordingClock = { current: () => null, subscribe: () => NOOP };

/** Inert fallback for `createAppServices()` callers outside `compose()`, or if the chunk fails to load offline. */
export function createInertAudioService(): AudioService {
  return {
    clock: INERT_CLOCK,
    clockFor: () => INERT_CLOCK,
    state: () => IDLE,
    subscribe: () => NOOP,
    record: ASYNC_NOOP,
    pause: NOOP,
    resume: NOOP,
    stop: ASYNC_NOOP,
    play: ASYNC_NOOP,
    pausePlayback: NOOP,
    seek: NOOP,
    setRate: NOOP,
    openPlayer: NOOP,
    closePlayer: NOOP,
    renameRecording: ASYNC_NOOP,
    deleteRecording: ASYNC_NOOP,
    levels: () => ZERO,
    interruptedFor: () => null,
    resumeInterrupted: ASYNC_NOOP,
    dismissInterrupted: NOOP,
    startErrorFor: () => null,
    dismissStartError: NOOP,
    savingWarningFor: () => null,
    dismissSavingWarning: NOOP,
    playerDiagnostics: () => null,
    dispose: ASYNC_NOOP,
  };
}

export async function composeAudioLazily(deps: AudioServiceDeps): Promise<AudioService> {
  try {
    const { createAudioService } = await import('./service');
    return createAudioService(deps);
  } catch {
    return createInertAudioService();
  }
}

export function loadAudioUi() {
  return import('./ui');
}
