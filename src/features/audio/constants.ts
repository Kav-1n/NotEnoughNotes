import type { RecordingClock, Unsubscribe } from '@/engine/types';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Scheduler } from '@/lib/scheduler';
import type { LibraryAccessor, ModelContext, RecordingEntry, RecordingSegment } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import type { IconName } from '@/ui/icons';
import type { ToastTone } from '@/ui/overlays';
import type { ExtractPlaceholders, StringCatalog, StringKey } from '@/ui/strings';

export type { RecordingClock };

export const CHUNK_TIMESLICE_MS = 1000;
export const CHUNK_RETRY_INTERVAL_MS = 2_000;
export const PENDING_AUDIO_CAP_MS = 30 * 60 * 1000;
export const PEAK_INTERVAL_MS = 100;
export const TAP_SEEK_LEAD_IN_MS = 2000;
export const SKIP_STEP_MS = 15_000;
export const SCRUB_ARROW_STEP_MS = 5_000;
export const SCRUB_SHIFT_ARROW_STEP_MS = 15_000;
export const SAVED_TOAST_DURATION_MS = 8_000;
export const TAP_FLASH_DURATION_MS = 400;
export const RELOAD_RESUME_MAX_AGE_MS = 30 * 60 * 1000;
export const MIN_HALO_DURATION_MS = 1000;
export const INTERRUPTED_PROMPTS_META_KEY = 'audio.interruptedPrompts';
export const TAP_HINT_STORAGE_KEY = 'nen:audio:tapHint';
export const TAP_HINT_MAX_PLAYS = 3;

export interface TapHintState {
  readonly shownCount: number;
  readonly dismissed: boolean;
}

export function readTapHintState(): TapHintState {
  try {
    const raw = globalThis.localStorage.getItem(TAP_HINT_STORAGE_KEY);
    if (!raw) return { shownCount: 0, dismissed: false };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return { shownCount: 0, dismissed: false };
    }
    const r = parsed as Record<string, unknown>;
    return {
      shownCount:
        typeof r.shownCount === 'number' && Number.isFinite(r.shownCount) ? r.shownCount : 0,
      dismissed: r.dismissed === true,
    };
  } catch {
    return { shownCount: 0, dismissed: false };
  }
}

export function writeTapHintState(next: TapHintState): void {
  try {
    globalThis.localStorage.setItem(TAP_HINT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function dismissTapHintStorage(): void {
  const cur = readTapHintState();
  if (!cur.dismissed) {
    writeTapHintState({ shownCount: cur.shownCount, dismissed: true });
  }
}

export const REPLAY_FUTURE_OPACITY = 0.25;
export const REPLAY_ACTIVE_OPACITY = 1.0;
export const REPLAY_COMPLETED_OPACITY = 1.0;

export const WEB_LOCK_PREFIX = 'nen-audio-rec:';

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export type PlaybackRate = (typeof PLAYBACK_RATES)[number];

export function isPlaybackRate(value: unknown): value is PlaybackRate {
  return (
    value === 0.5 || value === 0.75 || value === 1 || value === 1.25 || value === 1.5 || value === 2
  );
}

export function nextPlaybackRate(current: PlaybackRate): PlaybackRate {
  const idx = PLAYBACK_RATES.indexOf(current);
  return PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length] ?? 1;
}

/** Strict ADR-0005 §8 codec negotiation candidates (first supported wins, A2). */
export const CODEC_CANDIDATES = [
  { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 48_000 },
  { mimeType: 'audio/mp4;codecs=mp4a.40.2', audioBitsPerSecond: 64_000 },
  { mimeType: 'audio/mp4', audioBitsPerSecond: 64_000 },
] as const;

export type FiveBarLevels = readonly [number, number, number, number, number];
export const ZERO_LEVELS: FiveBarLevels = [0, 0, 0, 0, 0];

export type AudioMissingBlobState =
  | { readonly kind: 'downloading' }
  | { readonly kind: 'availableOnline' }
  | { readonly kind: 'notUploadedYet'; readonly device: string };

export type InterruptedRecordingReason = 'backgrounded' | 'reloaded';

export interface InterruptedRecordingPrompt {
  readonly notebookId: string;
  readonly recordingId: string;
  readonly title: string;
  readonly nextSegmentIndex: number;
  readonly priorDurationMs: number;
  readonly reason?: InterruptedRecordingReason;
  readonly lastSavedAtMs?: number;
  readonly offerPlayOnly?: boolean;
}

export type AudioStartErrorKind = 'micBlocked' | 'micInUse' | 'micMissing' | 'notSupported';

export interface AudioStartError {
  readonly notebookId: string;
  readonly kind: AudioStartErrorKind;
}

export type AudioSaveProblem = 'quota' | 'error';

export type AudioState =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'recording';
      readonly notebookId: string;
      readonly recordingId: string;
      readonly title: string;
      readonly segmentIndex: number;
      readonly elapsedMs: number;
      readonly started: boolean;
      readonly savingProblem?: AudioSaveProblem | null;
    }
  | {
      readonly kind: 'paused';
      readonly notebookId: string;
      readonly recordingId: string;
      readonly title: string;
      readonly segmentIndex: number;
      readonly elapsedMs: number;
      readonly savingProblem?: AudioSaveProblem | null;
    }
  | {
      readonly kind: 'playing';
      readonly notebookId: string;
      readonly recordingId: string;
      readonly title: string;
      readonly positionMs: number;
      readonly durationMs: number;
      readonly rate: PlaybackRate;
      readonly missingBlob: AudioMissingBlobState | null;
    }
  | {
      readonly kind: 'pausedPlayback';
      readonly notebookId: string;
      readonly recordingId: string;
      readonly title: string;
      readonly positionMs: number;
      readonly durationMs: number;
      readonly rate: PlaybackRate;
      readonly missingBlob: AudioMissingBlobState | null;
    };

export interface MediaTrackLike {
  onended: (() => void) | null;
  stop(): void;
  readonly readyState?: 'live' | 'ended';
}

export interface MediaStreamLike {
  getAudioTracks(): readonly MediaTrackLike[];
  getTracks(): readonly MediaTrackLike[];
}

export interface MediaRecorderLike {
  readonly state: 'inactive' | 'recording' | 'paused';
  readonly mimeType: string;
  ondataavailable: ((ev: { readonly data: Blob }) => void) | null;
  onstart: (() => void) | null;
  onpause: (() => void) | null;
  onresume: (() => void) | null;
  onstop: (() => void) | null;
  onerror: ((ev: unknown) => void) | null;
  start(timesliceMs?: number): void;
  pause(): void;
  resume(): void;
  stop(): void;
  requestData?(): void;
}

export interface AudioLevelSample {
  readonly bars: FiveBarLevels;
  readonly peakByte: number;
}

export interface AudioLevelSampler {
  sample(): AudioLevelSample;
  dispose(): void;
}

export interface MediaCaptureAdapter {
  isRecordingSupported?(): boolean;
  isTypeSupported(mimeType: string): boolean;
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStreamLike>;
  createRecorder(
    stream: MediaStreamLike,
    options: { readonly mimeType?: string; readonly audioBitsPerSecond?: number },
  ): MediaRecorderLike;
  createLevelSampler?(stream: MediaStreamLike): AudioLevelSampler | null;
}

export interface AudioElementLike {
  src: string;
  currentTime: number;
  playbackRate: number;
  preservesPitch?: boolean;
  readonly paused: boolean;
  readonly ended?: boolean;
  onended: (() => void) | null;
  ontimeupdate: (() => void) | null;
  onerror: ((ev: unknown) => void) | null;
  play(): Promise<void>;
  pause(): void;
  load?(): void;
}

export interface AudioPlaybackHost {
  createAudio(): AudioElementLike;
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
  isOnline?(): boolean;
}

export interface LockManagerLike {
  request<T>(
    name: string,
    optionsOrCallback:
      | { readonly ifAvailable?: boolean; readonly mode?: 'exclusive' | 'shared' }
      | ((lock: object | null) => Promise<T>),
    callback?: (lock: object | null) => Promise<T>,
  ): Promise<T>;
}

export interface AudioIdleGateSlice {
  registerBlocker(blocker: {
    readonly id: string;
    isBusy(): boolean;
    subscribe(cb: () => void): Unsubscribe;
  }): Unsubscribe;
}

export interface AudioDeviceRateSlice {
  get(key: 'audio.playbackRate'): PlaybackRate;
  set(key: 'audio.playbackRate', value: PlaybackRate): Promise<void>;
  subscribe(key: 'audio.playbackRate', cb: () => void): Unsubscribe;
}

type AudioKeysWithoutParams = {
  [K in StringKey]: ExtractPlaceholders<StringCatalog[K]> extends never ? K : never;
}[StringKey];

type AudioKeysWithParams = Exclude<StringKey, AudioKeysWithoutParams>;

export type AudioToastInput<K extends StringKey = StringKey> = (K extends AudioKeysWithoutParams
  ? {
      readonly key: K;
      readonly params?: never;
    }
  : {
      readonly key: K;
      readonly params: Readonly<Record<ExtractPlaceholders<StringCatalog[K]>, string | number>>;
    }) & {
  readonly tone?: ToastTone;
  readonly icon?: IconName;
  readonly durationMs?: number;
  readonly action?: {
    readonly key: AudioKeysWithoutParams;
    readonly run: () => void;
  };
};

export interface AudioShowToastFn {
  <K extends AudioKeysWithoutParams>(options: AudioToastInput<K>): () => void;
  <K extends AudioKeysWithParams>(options: AudioToastInput<K>): () => void;
}

export type RequestBlobFn = (
  sha256: string,
  priority: 'visible' | 'soon' | 'background',
) => Promise<Blob>;

export interface AudioServiceDeps {
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly library: LibraryAccessor;
  readonly model: ModelContext;
  readonly scheduler: Scheduler;
  readonly bridge: PlatformBridge;
  readonly idle: AudioIdleGateSlice;
  readonly clock: Clock;
  readonly ids: IdFactory;
  readonly device?: AudioDeviceRateSlice;
  readonly announce?: (message: string) => void;
  readonly showToast?: AudioShowToastFn;
  readonly requestBlob?: RequestBlobFn;
  readonly capture?: MediaCaptureAdapter;
  readonly playbackHost?: AudioPlaybackHost;
  readonly locks?: LockManagerLike | null;
  /** Defaults to `true`; `createAppServices` fallback sets `false` when bypassing `compose()`. */
  readonly autoRecover?: boolean;
}

export interface AudioService {
  readonly clock: RecordingClock;
  clockFor(notebookId: string): RecordingClock;
  state(): AudioState;
  subscribe(cb: () => void): Unsubscribe;
  record(notebookId: string): Promise<void>;
  pause(): void;
  resume(): void;
  stop(): Promise<void>;
  play(notebookId: string, recordingId: string, atMs?: number): Promise<void>;
  pausePlayback(): void;
  seek(atMs: number): void;
  setRate(rate: PlaybackRate): void;
  openPlayer(notebookId: string, recordingId?: string): void;
  closePlayer(): void;
  renameRecording(notebookId: string, recordingId: string, title: string): Promise<void>;
  deleteRecording(notebookId: string, recordingId: string): Promise<void>;
  levels(): FiveBarLevels;
  interruptedFor(notebookId: string): InterruptedRecordingPrompt | null;
  resumeInterrupted(notebookId: string): Promise<void>;
  dismissInterrupted(notebookId: string): void;
  startErrorFor?(notebookId: string): AudioStartError | null;
  dismissStartError?(notebookId: string): void;
  savingWarningFor?(notebookId: string): AudioSaveProblem | null;
  dismissSavingWarning?(notebookId: string): void;
  playerDiagnostics(): {
    readonly liveElementCount: number;
    readonly lastTransitionGapMs: number;
  } | null;
  dispose(): Promise<void>;
}

export interface AudioSnapshot {
  readonly notebookId: string;
  readonly state: AudioState;
  readonly hasLiveRecordings: boolean;
  readonly recordings: readonly RecordingEntry[];
  readonly strokeTicks: readonly number[];
  readonly replayRedrawCount: number;
  readonly lastReplayRedrawMs: number;
}

let twoDigitInt: Intl.NumberFormat | null = null;
let oneDigitInt: Intl.NumberFormat | null = null;

/** Formats elapsed/total milliseconds as tabular `MM:SS` (or `H:MM:SS` at >= 1 hour) using `Intl.NumberFormat`. */
export function formatAudioDuration(ms: number): string {
  twoDigitInt ??= new Intl.NumberFormat('en-US', {
    minimumIntegerDigits: 2,
    useGrouping: false,
  });
  oneDigitInt ??= new Intl.NumberFormat('en-US', {
    minimumIntegerDigits: 1,
    useGrouping: false,
  });
  const clampedSec = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const hours = Math.floor(clampedSec / 3600);
  const minutes = Math.floor((clampedSec % 3600) / 60);
  const seconds = clampedSec % 60;
  if (hours > 0) {
    return `${oneDigitInt.format(hours)}:${twoDigitInt.format(minutes)}:${twoDigitInt.format(seconds)}`;
  }
  return `${twoDigitInt.format(minutes)}:${twoDigitInt.format(seconds)}`;
}

/** Formats milliseconds as natural spoken words (e.g. "7 seconds", "1 minute 2 seconds") for VoiceOver and toasts. */
export function formatSpokenDuration(ms: number): string {
  const clampedSec = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const hours = Math.floor(clampedSec / 3600);
  const minutes = Math.floor((clampedSec % 3600) / 60);
  const seconds = clampedSec % 60;
  const parts: string[] = [];
  if (hours > 0) {
    parts.push(`${String(hours)} ${hours === 1 ? 'hour' : 'hours'}`);
  }
  if (minutes > 0) {
    parts.push(`${String(minutes)} ${minutes === 1 ? 'minute' : 'minutes'}`);
  }
  if (seconds > 0 || parts.length === 0) {
    parts.push(`${String(seconds)} ${seconds === 1 ? 'second' : 'seconds'}`);
  }
  return parts.join(' ');
}

export interface ResolvedSegmentSpan {
  readonly index: number;
  readonly segment: RecordingSegment;
  readonly timelineStartMs: number;
  readonly timelineEndMs: number;
  readonly durationMs: number;
}

/** Computes timeline spans strictly from stored `segment.durationMs` (never `audio.duration`, A2). */
export function buildSegmentTimeline(segments: readonly RecordingSegment[]): {
  readonly spans: readonly ResolvedSegmentSpan[];
  readonly totalDurationMs: number;
} {
  const spans: ResolvedSegmentSpan[] = [];
  let cursorMs = 0;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg) continue;
    const dur = Math.max(0, Math.round(seg.durationMs));
    const start =
      i === 0 ? Math.max(0, Math.round(seg.startMs)) : Math.max(cursorMs, Math.round(seg.startMs));
    const end = start + dur;
    spans.push({
      index: i,
      segment: seg,
      timelineStartMs: start,
      timelineEndMs: end,
      durationMs: dur,
    });
    cursorMs = end;
  }
  return { spans, totalDurationMs: cursorMs };
}

/** Aggregates `1 byte / 100 ms` segment peaks across a multi-segment recording into normalized `[0..1]` bars. */
export function buildWaveformBars(
  segments: readonly RecordingSegment[],
  barCount = 48,
): readonly number[] | null {
  const { spans, totalDurationMs } = buildSegmentTimeline(segments);
  const hasAnyPeaks = spans.some((s) => s.segment.peaks && s.segment.peaks.length > 0);
  if (!hasAnyPeaks || totalDurationMs <= 0 || barCount <= 0) {
    return null;
  }
  const totalBuckets = Math.max(1, Math.ceil(totalDurationMs / 100));
  const merged = new Uint8Array(totalBuckets);
  for (const span of spans) {
    const p = span.segment.peaks;
    if (!p || p.length === 0) continue;
    const startBucket = Math.floor(span.timelineStartMs / 100);
    for (let i = 0; i < p.length && startBucket + i < totalBuckets; i++) {
      const val = p[i] ?? 0;
      if (val > (merged[startBucket + i] ?? 0)) {
        merged[startBucket + i] = val;
      }
    }
  }
  const out: number[] = [];
  for (let b = 0; b < barCount; b++) {
    const from = Math.floor((b * totalBuckets) / barCount);
    const to = Math.max(from + 1, Math.floor(((b + 1) * totalBuckets) / barCount));
    let maxVal = 0;
    for (let j = from; j < Math.min(totalBuckets, to); j++) {
      const v = merged[j] ?? 0;
      if (v > maxVal) maxVal = v;
    }
    out.push(Math.max(0.12, Math.min(1, maxVal / 255)));
  }
  return out;
}
