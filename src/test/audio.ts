import { type Clock, scheduleClockTimer, type TimerCancel } from '@/lib/clock';
import {
  createAudioService,
  type AudioElementLike,
  type AudioLevelSample,
  type AudioPlaybackHost,
  type AudioService,
  type AudioServiceDeps,
  type AudioToastInput,
  type FiveBarLevels,
  type LockManagerLike,
  type MediaCaptureAdapter,
  type MediaRecorderLike,
  type MediaStreamLike,
  type MediaTrackLike,
} from '@/features/audio';

export interface FakeMediaRecorderHandle extends MediaRecorderLike {
  readonly requestedOptions: { readonly mimeType?: string; readonly audioBitsPerSecond?: number };
  readonly startTimesliceMs: number | undefined;
  readonly pauseCount: number;
  readonly resumeCount: number;
  readonly stopCount: number;
  fireStart(): void;
  emitChunk(data?: Blob | Uint8Array): void;
  triggerError(ev?: unknown): void;
}

export interface FakeMediaCaptureOptions {
  readonly supportedMimeTypes?: readonly string[];
  readonly denyPermission?: boolean;
  readonly getUserMediaError?: Error;
  readonly createRecorderError?: Error;
  readonly autoFireStart?: boolean;
  readonly autoTimesliceClock?: Clock | undefined;
  readonly emitTailOnStop?: boolean;
  readonly chunkPayload?: Uint8Array;
  readonly initialSample?: AudioLevelSample;
}

export interface FakeMediaCaptureHandle {
  readonly adapter: MediaCaptureAdapter;
  readonly recorders: readonly FakeMediaRecorderHandle[];
  readonly isTypeSupportedCalls: readonly string[];
  readonly getUserMediaCalls: number;
  readonly samplerDisposedCount: number;
  setDenied(denied: boolean): void;
  setSupportedMimeTypes(types: readonly string[]): void;
  setSample(sample: AudioLevelSample): void;
  endActiveTracks(): void;
  latestRecorder(): FakeMediaRecorderHandle | null;
}

const DEFAULT_WEB_CHUNK = new Uint8Array([0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88]);

export function createFakeMediaCapture(
  options: FakeMediaCaptureOptions = {},
): FakeMediaCaptureHandle {
  let supported = new Set<string>(
    options.supportedMimeTypes ?? [
      'audio/webm;codecs=opus',
      'audio/mp4;codecs=mp4a.40.2',
      'audio/mp4',
    ],
  );
  let denied = options.denyPermission ?? false;
  const autoFireStart = options.autoFireStart ?? true;
  let currentSample: AudioLevelSample = options.initialSample ?? {
    bars: [0.35, 0.55, 0.75, 0.5, 0.3] as FiveBarLevels,
    peakByte: 160,
  };

  const isTypeSupportedCalls: string[] = [];
  const recorders: FakeMediaRecorderHandle[] = [];
  const liveTracks = new Set<MediaTrackLike & { triggerEnded(): void }>();
  let getUserMediaCalls = 0;
  let samplerDisposedCount = 0;

  const adapter: MediaCaptureAdapter = {
    isTypeSupported(mimeType: string): boolean {
      isTypeSupportedCalls.push(mimeType);
      return supported.has(mimeType);
    },

    getUserMedia(): Promise<MediaStreamLike> {
      getUserMediaCalls += 1;
      if (options.getUserMediaError !== undefined) {
        return Promise.reject(options.getUserMediaError);
      }
      if (denied) {
        return Promise.reject(new DOMException('Microphone permission denied.', 'NotAllowedError'));
      }
      let readyState: 'live' | 'ended' = 'live';
      const track: MediaTrackLike & { triggerEnded(): void } = {
        onended: null,
        get readyState() {
          return readyState;
        },
        stop() {
          readyState = 'ended';
          liveTracks.delete(track);
        },
        triggerEnded() {
          if (readyState === 'ended') return;
          readyState = 'ended';
          liveTracks.delete(track);
          track.onended?.();
        },
      };
      liveTracks.add(track);
      return Promise.resolve({
        getAudioTracks: () => [track],
        getTracks: () => [track],
      });
    },

    createRecorder(_stream, recOptions): MediaRecorderLike {
      if (options.createRecorderError !== undefined) {
        throw options.createRecorderError;
      }
      let state: 'inactive' | 'recording' | 'paused' = 'inactive';
      const resolvedMime = recOptions.mimeType ?? 'audio/webm;codecs=opus';
      let startTimesliceMs: number | undefined;
      let pauseCount = 0;
      let resumeCount = 0;
      let stopCount = 0;
      let cancelAutoChunk: TimerCancel | null = null;

      function scheduleAutoChunk(): void {
        cancelAutoChunk?.();
        cancelAutoChunk = null;
        if (
          options.autoTimesliceClock === undefined ||
          startTimesliceMs === undefined ||
          state !== 'recording'
        ) {
          return;
        }
        cancelAutoChunk = scheduleClockTimer(options.autoTimesliceClock, startTimesliceMs, () => {
          cancelAutoChunk = null;
          if (state !== 'recording') return;
          rec.emitChunk();
          scheduleAutoChunk();
        });
      }

      const rec: FakeMediaRecorderHandle = {
        requestedOptions: recOptions,
        get state() {
          return state;
        },
        mimeType: resolvedMime,
        get startTimesliceMs() {
          return startTimesliceMs;
        },
        get pauseCount() {
          return pauseCount;
        },
        get resumeCount() {
          return resumeCount;
        },
        get stopCount() {
          return stopCount;
        },
        ondataavailable: null,
        onstart: null,
        onpause: null,
        onresume: null,
        onstop: null,
        onerror: null,

        fireStart(): void {
          if (state === 'recording') {
            rec.onstart?.();
            scheduleAutoChunk();
          }
        },

        emitChunk(customData?: Blob | Uint8Array): void {
          const raw = customData ?? options.chunkPayload ?? DEFAULT_WEB_CHUNK;
          const blob =
            raw instanceof Blob ? raw : new Blob([new Uint8Array(raw)], { type: resolvedMime });
          rec.ondataavailable?.({ data: blob });
        },

        triggerError(ev: unknown = new Event('error')): void {
          cancelAutoChunk?.();
          cancelAutoChunk = null;
          state = 'inactive';
          rec.onerror?.(ev);
        },

        start(timesliceMs?: number): void {
          startTimesliceMs = timesliceMs;
          state = 'recording';
          if (autoFireStart) {
            rec.fireStart();
          }
        },

        pause(): void {
          if (state !== 'recording') return;
          pauseCount += 1;
          state = 'paused';
          cancelAutoChunk?.();
          cancelAutoChunk = null;
          rec.onpause?.();
        },

        resume(): void {
          if (state !== 'paused') return;
          resumeCount += 1;
          state = 'recording';
          rec.onresume?.();
          scheduleAutoChunk();
        },

        stop(): void {
          if (state === 'inactive') return;
          stopCount += 1;
          cancelAutoChunk?.();
          cancelAutoChunk = null;
          if (options.emitTailOnStop !== false) {
            // Emit trailing tail chunk on stop just like real MediaRecorder!
            rec.emitChunk();
          }
          state = 'inactive';
          rec.onstop?.();
        },
      };

      recorders.push(rec);
      return rec;
    },

    createLevelSampler() {
      return {
        sample: () => currentSample,
        dispose: () => {
          samplerDisposedCount += 1;
        },
      };
    },
  };

  return {
    adapter,
    recorders,
    isTypeSupportedCalls,
    get getUserMediaCalls() {
      return getUserMediaCalls;
    },
    get samplerDisposedCount() {
      return samplerDisposedCount;
    },
    setDenied(nextDenied: boolean): void {
      denied = nextDenied;
    },
    setSupportedMimeTypes(types: readonly string[]): void {
      supported = new Set(types);
    },
    setSample(sample: AudioLevelSample): void {
      currentSample = sample;
    },
    endActiveTracks(): void {
      for (const tr of [...liveTracks]) {
        tr.triggerEnded();
      }
    },
    latestRecorder(): FakeMediaRecorderHandle | null {
      return recorders[recorders.length - 1] ?? null;
    },
  };
}

export interface FakeAudioElementHandle extends AudioElementLike {
  /** Poison `duration` to `Infinity` / `NaN` so tests prove player ignores `audio.duration` (`A2`). */
  readonly duration: number;
  triggerEnded(): void;
  advanceSeconds(sec: number): void;
}

export interface FakePlaybackHostHandle {
  readonly host: AudioPlaybackHost;
  readonly elements: readonly FakeAudioElementHandle[];
  readonly liveUrls: ReadonlySet<string>;
  readonly revokedUrls: readonly string[];
  readonly maxConcurrentLiveUrls: number;
  readonly playCallCount: number;
  setOnline(online: boolean): void;
  failPlayOnCall(callNumber: number): void;
}

export function createFakePlaybackHost(initialOnline = true): FakePlaybackHostHandle {
  let online = initialOnline;
  let urlSeq = 0;
  let maxConcurrentLiveUrls = 0;
  let playCalls = 0;
  const failingPlayCalls = new Set<number>();
  const liveUrls = new Set<string>();
  const revokedUrls: string[] = [];
  const elements: FakeAudioElementHandle[] = [];

  const host: AudioPlaybackHost = {
    createAudio(): AudioElementLike {
      let paused = true;
      let ended = false;
      const el: FakeAudioElementHandle = {
        src: '',
        currentTime: 0,
        playbackRate: 1,
        preservesPitch: false,
        // Intentionally Infinity (like unseekable WebM) to verify player uses stored `segment.durationMs`!
        duration: Number.POSITIVE_INFINITY,
        get paused() {
          return paused;
        },
        get ended() {
          return ended;
        },
        onended: null,
        ontimeupdate: null,
        onerror: null,
        play(): Promise<void> {
          playCalls += 1;
          if (failingPlayCalls.delete(playCalls)) {
            paused = true;
            return Promise.reject(
              new DOMException('Autoplay blocked without user gesture', 'NotAllowedError'),
            );
          }
          paused = false;
          ended = false;
          return Promise.resolve();
        },
        pause(): void {
          paused = true;
        },
        load(): void {
          // no-op
        },
        triggerEnded(): void {
          paused = true;
          ended = true;
          el.onended?.();
        },
        advanceSeconds(sec: number): void {
          el.currentTime += sec;
          el.ontimeupdate?.();
        },
      };
      elements.push(el);
      return el;
    },

    createObjectURL(): string {
      const url = `blob:fake-audio-${String(++urlSeq)}`;
      liveUrls.add(url);
      if (liveUrls.size > maxConcurrentLiveUrls) {
        maxConcurrentLiveUrls = liveUrls.size;
      }
      return url;
    },

    revokeObjectURL(url: string): void {
      if (liveUrls.delete(url)) {
        revokedUrls.push(url);
      }
    },

    isOnline(): boolean {
      return online;
    },
  };

  return {
    host,
    elements,
    liveUrls,
    revokedUrls,
    get maxConcurrentLiveUrls() {
      return maxConcurrentLiveUrls;
    },
    get playCallCount() {
      return playCalls;
    },
    setOnline(nextOnline: boolean): void {
      online = nextOnline;
    },
    failPlayOnCall(callNumber: number): void {
      failingPlayCalls.add(callNumber);
    },
  };
}

export interface FakeLockManagerHandle {
  readonly locks: LockManagerLike;
  isHeld(name: string): boolean;
  holdManually(name: string): () => void;
}

export function createFakeLockManager(): FakeLockManagerHandle {
  const held = new Map<string, Promise<void>>();
  const waiters = new Map<string, (() => void)[]>();

  function releaseName(name: string): void {
    const queue = waiters.get(name);
    const next = queue?.shift();
    if (next) {
      next();
    } else {
      held.delete(name);
      waiters.delete(name);
    }
  }

  const locks: LockManagerLike = {
    async request<T>(
      name: string,
      optionsOrCallback:
        | { readonly ifAvailable?: boolean; readonly mode?: 'exclusive' | 'shared' }
        | ((lock: object | null) => Promise<T>),
      maybeCallback?: (lock: object | null) => Promise<T>,
    ): Promise<T> {
      const opts = typeof optionsOrCallback === 'function' ? {} : optionsOrCallback;
      const cb = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
      if (cb === undefined) {
        throw new Error('LockManager.request requires a callback');
      }

      if (opts.ifAvailable === true) {
        if (held.has(name)) {
          return cb(null);
        }
        held.set(name, Promise.resolve());
        try {
          return await cb({ name });
        } finally {
          releaseName(name);
        }
      }

      if (held.has(name)) {
        await new Promise<void>((resolve) => {
          let list = waiters.get(name);
          if (!list) {
            list = [];
            waiters.set(name, list);
          }
          list.push(resolve);
        });
      } else {
        held.set(name, Promise.resolve());
      }

      try {
        return await cb({ name });
      } finally {
        releaseName(name);
      }
    },
  };

  return {
    locks,
    isHeld: (name) => held.has(name),
    holdManually(name: string): () => void {
      let releaseFn: (() => void) | null = null;
      const p = new Promise<void>((r) => {
        releaseFn = r;
      });
      void locks.request(name, async () => {
        await p;
      });
      return () => {
        releaseFn?.();
      };
    },
  };
}

export interface TestAudioHarness {
  readonly audio: AudioService;
  readonly capture: FakeMediaCaptureHandle;
  readonly playback: FakePlaybackHostHandle;
  readonly lockManager: FakeLockManagerHandle;
  readonly announcements: readonly string[];
  readonly toasts: readonly AudioToastInput[];
  readonly activeToasts: readonly AudioToastInput[];
}

export function createTestAudioHarness(
  baseDeps: Omit<
    AudioServiceDeps,
    'capture' | 'playbackHost' | 'locks' | 'announce' | 'showToast'
  > & {
    readonly captureOptions?: FakeMediaCaptureOptions;
    readonly online?: boolean;
    readonly lockManager?: FakeLockManagerHandle;
  },
): TestAudioHarness {
  const capture = createFakeMediaCapture({
    autoTimesliceClock: baseDeps.clock,
    ...baseDeps.captureOptions,
  });
  const playback = createFakePlaybackHost(baseDeps.online ?? true);
  const lockManager = baseDeps.lockManager ?? createFakeLockManager();
  const announcements: string[] = [];
  const toasts: AudioToastInput[] = [];
  const activeToastMap = new Map<number, AudioToastInput>();
  let nextToastSeq = 1;

  const audio = createAudioService({
    ...baseDeps,
    capture: capture.adapter,
    playbackHost: playback.host,
    locks: lockManager.locks,
    announce: (msg) => {
      announcements.push(msg);
    },
    showToast: (toast: AudioToastInput) => {
      const id = nextToastSeq++;
      toasts.push(toast);
      activeToastMap.set(id, toast);
      return () => {
        activeToastMap.delete(id);
      };
    },
  });

  return {
    audio,
    capture,
    playback,
    lockManager,
    announcements,
    toasts,
    get activeToasts() {
      return [...activeToastMap.values()];
    },
  };
}

export type FakeMediaCapture = FakeMediaCaptureHandle;
export const createTestAudioService = createTestAudioHarness;
