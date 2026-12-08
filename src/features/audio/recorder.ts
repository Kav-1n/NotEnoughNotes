import { MAX_AUDIO_OFFSET_MS } from '@/ink';
import { type Clock, monotonicNow, scheduleClockTimer, type TimerCancel } from '@/lib/clock';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import type { NotebookAccessor } from '@/model';
import {
  CHUNK_TIMESLICE_MS,
  CODEC_CANDIDATES,
  type AudioLevelSampler,
  type FiveBarLevels,
  type MediaCaptureAdapter,
  type MediaRecorderLike,
  type MediaStreamLike,
  PEAK_INTERVAL_MS,
  ZERO_LEVELS,
} from './constants';
import { sealSegmentFromChunks, writeRecChunk, type SealedSegmentResult } from './chunks';

export interface NegotiatedCodec {
  readonly mimeType: string;
  readonly audioBitsPerSecond: number;
}

/**
 * Negotiates `MediaRecorder` codec in strict ADR-0005 §8 order (`A2`):
 * 1. `audio/webm;codecs=opus` @ 48 kbps mono
 * 2. `audio/mp4;codecs=mp4a.40.2` @ 64 kbps
 * 3. `audio/mp4` @ 64 kbps
 */
export function negotiateCodec(isSupported: (mimeType: string) => boolean): NegotiatedCodec {
  for (const candidate of CODEC_CANDIDATES) {
    if (isSupported(candidate.mimeType)) {
      return candidate;
    }
  }
  return { mimeType: '', audioBitsPerSecond: 64_000 };
}

/** Browser `MediaCaptureAdapter` backed by `navigator.mediaDevices`, `MediaRecorder`, and Web Audio `AnalyserNode`. */
export function createDefaultMediaCaptureAdapter(): MediaCaptureAdapter {
  return {
    isTypeSupported(mimeType: string): boolean {
      if (
        typeof MediaRecorder === 'undefined' ||
        typeof MediaRecorder.isTypeSupported !== 'function'
      ) {
        return false;
      }
      return MediaRecorder.isTypeSupported(mimeType);
    },

    async getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStreamLike> {
      if (
        typeof navigator === 'undefined' ||
        !('mediaDevices' in navigator) ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        throw new DOMException('Microphone capture is unavailable.', 'NotFoundError');
      }
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      return stream as unknown as MediaStreamLike;
    },

    createRecorder(stream, options): MediaRecorderLike {
      const mrOpts: MediaRecorderOptions = {
        ...(options.mimeType ? { mimeType: options.mimeType } : {}),
        ...(options.audioBitsPerSecond !== undefined
          ? { audioBitsPerSecond: options.audioBitsPerSecond }
          : {}),
      };
      const rec = new MediaRecorder(stream as unknown as MediaStream, mrOpts);
      return rec as unknown as MediaRecorderLike;
    },

    createLevelSampler(stream): AudioLevelSampler | null {
      const AudioCtx =
        typeof AudioContext !== 'undefined'
          ? AudioContext
          : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (typeof AudioCtx !== 'function') {
        return null;
      }
      try {
        const audioCtx = new AudioCtx();
        const source = audioCtx.createMediaStreamSource(stream as unknown as MediaStream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.65;
        source.connect(analyser);
        const timeData = new Uint8Array(analyser.fftSize);
        const freqData = new Uint8Array(analyser.frequencyBinCount);

        return {
          sample() {
            analyser.getByteTimeDomainData(timeData);
            analyser.getByteFrequencyData(freqData);
            let sumSq = 0;
            for (const sample of timeData) {
              const centered = (sample - 128) / 128;
              sumSq += centered * centered;
            }
            const rms = Math.min(1, Math.sqrt(sumSq / timeData.length) * 2.8);
            const peakByte = Math.max(0, Math.min(255, Math.round(rms * 255)));

            const binGroup = Math.max(1, Math.floor(freqData.length / 5));
            const bars: [number, number, number, number, number] = [0, 0, 0, 0, 0];
            for (let b = 0; b < 5; b++) {
              let acc = 0;
              let count = 0;
              for (let j = b * binGroup; j < Math.min(freqData.length, (b + 1) * binGroup); j++) {
                acc += freqData[j] ?? 0;
                count += 1;
              }
              const norm = count > 0 ? acc / (count * 255) : 0;
              bars[b] = Math.max(rms * 0.4, Math.min(1, norm * 1.4));
            }
            return { bars, peakByte };
          },
          dispose() {
            try {
              source.disconnect();
            } catch {
              // Ignore disconnect errors on teardown
            }
            void audioCtx.close().catch(() => undefined);
          },
        };
      } catch {
        return null;
      }
    },
  };
}

export interface ActiveRecorderSessionDeps {
  readonly store: LocalStore;
  readonly blobStore: BlobStore;
  readonly docStore: DocStore;
  readonly notebook: NotebookAccessor;
  readonly notebookId: string;
  readonly recordingId: string;
  readonly segmentIndex: number;
  readonly priorDurationMs: number;
  readonly clock: Clock;
  readonly capture: MediaCaptureAdapter;
  readonly stream: MediaStreamLike;
  readonly onStarted: () => void;
  readonly onStateTick: () => void;
  readonly onTrackEnded: () => void;
}

export interface ActiveRecorderSession {
  readonly mime: string;
  readonly started: boolean;
  /** Active elapsed ms within this segment (excluding pauses). */
  segmentElapsedMs(): number;
  /** Total recording offset ms (`priorDurationMs + segmentElapsedMs`), clamped to `MAX_AUDIO_OFFSET_MS`. */
  totalOffsetMs(): number;
  /** Current RecordingClock reading (`null` before `'start'` or while paused). */
  currentClockOffset(): number | null;
  levels(): FiveBarLevels;
  pause(): void;
  resume(): void;
  /** Stops recorder, flushes pending `recChunks` writes, seals segment, and releases media tracks. */
  stopAndSeal(): Promise<SealedSegmentResult | null>;
  /** Aborts immediately on dispose without sealing further chunks. */
  abort(): Promise<void>;
}

export function startRecorderSession(deps: ActiveRecorderSessionDeps): ActiveRecorderSession {
  const { clock, capture, stream } = deps;
  const negotiated = negotiateCodec((m) => capture.isTypeSupported(m));
  const recorder = capture.createRecorder(stream, {
    ...(negotiated.mimeType ? { mimeType: negotiated.mimeType } : {}),
    audioBitsPerSecond: negotiated.audioBitsPerSecond,
  });
  const sampler = capture.createLevelSampler?.(stream) ?? null;

  const createdAtMs = clock.now();
  let resolvedMime = recorder.mimeType || negotiated.mimeType || 'audio/webm';
  let started = false;
  let paused = false;
  let finishing = false;
  let accumulatedSegmentMs = 0;
  let activeRunStartMono: number | null = null;
  let monotonicFloorOffset = deps.priorDurationMs;
  let currentLevels: FiveBarLevels = ZERO_LEVELS;
  const peaks: number[] = [];

  let chunkIndex = 0;
  let writeChain: Promise<void> = Promise.resolve();
  let cancelPeakTimer: TimerCancel | null = null;
  let cancelUiTickTimer: TimerCancel | null = null;
  let stopDoneResolve: (() => void) | null = null;
  const stopDonePromise = new Promise<void>((resolve) => {
    stopDoneResolve = resolve;
  });

  function computeSegmentElapsed(): number {
    if (!started) return 0;
    if (paused || activeRunStartMono === null) {
      return accumulatedSegmentMs;
    }
    return accumulatedSegmentMs + Math.max(0, monotonicNow(clock) - activeRunStartMono);
  }

  function computeTotalOffset(): number {
    const raw = deps.priorDurationMs + computeSegmentElapsed();
    const clamped = Math.min(MAX_AUDIO_OFFSET_MS, Math.max(0, raw));
    if (clamped > monotonicFloorOffset) {
      monotonicFloorOffset = clamped;
    }
    return monotonicFloorOffset;
  }

  function schedulePeakLoop(): void {
    if (finishing || paused || !started) return;
    cancelPeakTimer = scheduleClockTimer(clock, PEAK_INTERVAL_MS, () => {
      cancelPeakTimer = null;
      if (finishing || paused || !started) return;
      if (sampler !== null) {
        const s = sampler.sample();
        currentLevels = s.bars;
        peaks.push(s.peakByte);
      } else {
        peaks.push(96);
      }
      schedulePeakLoop();
    });
  }

  function scheduleUiTickLoop(): void {
    if (finishing || paused || !started) return;
    cancelUiTickTimer = scheduleClockTimer(clock, 250, () => {
      cancelUiTickTimer = null;
      if (finishing || paused || !started) return;
      deps.onStateTick();
      scheduleUiTickLoop();
    });
  }

  function stopTimers(): void {
    cancelPeakTimer?.();
    cancelPeakTimer = null;
    cancelUiTickTimer?.();
    cancelUiTickTimer = null;
  }

  function cleanupTracksAndSampler(): void {
    stopTimers();
    currentLevels = ZERO_LEVELS;
    sampler?.dispose();
    for (const track of stream.getTracks()) {
      track.onended = null;
      try {
        track.stop();
      } catch {
        // Ignore track stop errors
      }
    }
  }

  for (const track of stream.getAudioTracks()) {
    track.onended = () => {
      if (!finishing) {
        deps.onTrackEnded();
      }
    };
  }

  recorder.onstart = () => {
    if (finishing || started) return;
    if (recorder.mimeType) {
      resolvedMime = recorder.mimeType;
    }
    started = true;
    activeRunStartMono = monotonicNow(clock);
    if (sampler !== null) {
      const s = sampler.sample();
      currentLevels = s.bars;
      peaks.push(s.peakByte);
    } else {
      peaks.push(96);
    }
    schedulePeakLoop();
    scheduleUiTickLoop();
    deps.onStarted();
  };

  recorder.ondataavailable = (ev) => {
    if (ev.data.size <= 0) return;
    if (recorder.mimeType) {
      resolvedMime = recorder.mimeType;
    } else if (ev.data.type) {
      resolvedMime = ev.data.type;
    }
    const idx = chunkIndex++;
    const segElapsed = Math.max(
      CHUNK_TIMESLICE_MS * (idx + 1),
      Math.round(computeSegmentElapsed()),
    );
    const snapshotPeaks = peaks.length > 0 ? new Uint8Array(peaks) : undefined;
    const key: [string, number, number] = [deps.recordingId, deps.segmentIndex, idx];
    const row = {
      notebookId: deps.notebookId,
      mime: resolvedMime,
      startMs: deps.priorDurationMs,
      durationMs: segElapsed,
      createdAtMs,
      data: ev.data,
      ...(snapshotPeaks !== undefined ? { peaks: snapshotPeaks } : {}),
    };
    writeChain = writeChain.then(() => writeRecChunk(deps.store, key, row));
  };

  recorder.onstop = () => {
    stopDoneResolve?.();
  };

  recorder.onerror = () => {
    stopDoneResolve?.();
  };

  recorder.start(CHUNK_TIMESLICE_MS);

  return {
    get mime(): string {
      return resolvedMime;
    },

    get started(): boolean {
      return started;
    },

    segmentElapsedMs(): number {
      return computeSegmentElapsed();
    },

    totalOffsetMs(): number {
      return computeTotalOffset();
    },

    currentClockOffset(): number | null {
      if (!started || paused || finishing) {
        return null;
      }
      return Math.round(computeTotalOffset());
    },

    levels(): FiveBarLevels {
      return paused || !started || finishing ? ZERO_LEVELS : currentLevels;
    },

    pause(): void {
      if (finishing || paused || recorder.state !== 'recording') return;
      if (started && activeRunStartMono !== null) {
        accumulatedSegmentMs += Math.max(0, monotonicNow(clock) - activeRunStartMono);
      }
      activeRunStartMono = null;
      paused = true;
      stopTimers();
      currentLevels = ZERO_LEVELS;
      recorder.pause();
    },

    resume(): void {
      if (finishing || !paused || recorder.state !== 'paused') return;
      paused = false;
      if (started) {
        activeRunStartMono = monotonicNow(clock);
      }
      recorder.resume();
      schedulePeakLoop();
      scheduleUiTickLoop();
    },

    async stopAndSeal(): Promise<SealedSegmentResult | null> {
      if (finishing) return null;
      finishing = true;
      if (started && !paused && activeRunStartMono !== null) {
        accumulatedSegmentMs += Math.max(0, monotonicNow(clock) - activeRunStartMono);
        activeRunStartMono = null;
      }
      stopTimers();

      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          stopDoneResolve?.();
        }
        await stopDonePromise;
      }

      cleanupTracksAndSampler();

      // Wait for every `ondataavailable` `recChunks` write to commit first
      await writeChain;

      const finalDurationMs = Math.max(0, Math.round(accumulatedSegmentMs));
      const finalPeaks = peaks.length > 0 ? new Uint8Array(peaks) : undefined;

      return sealSegmentFromChunks({
        store: deps.store,
        blobStore: deps.blobStore,
        docStore: deps.docStore,
        notebook: deps.notebook,
        recordingId: deps.recordingId,
        segmentIndex: deps.segmentIndex,
        startMs: deps.priorDurationMs,
        durationMs: finalDurationMs,
        mime: resolvedMime,
        ...(finalPeaks !== undefined ? { peaks: finalPeaks } : {}),
      });
    },

    async abort(): Promise<void> {
      if (finishing) return;
      finishing = true;
      stopTimers();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          stopDoneResolve?.();
        }
      }
      cleanupTracksAndSampler();
      await writeChain.catch(() => undefined);
    },
  };
}
