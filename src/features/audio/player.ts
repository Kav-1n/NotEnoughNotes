import { type Clock, monotonicNow, scheduleClockTimer, type TimerCancel } from '@/lib/clock';
import type { RecordingSegment } from '@/model';
import type { BlobStore } from '@/storage';
import {
  buildSegmentTimeline,
  buildWaveformBars,
  type AudioElementLike,
  type AudioMissingBlobState,
  type AudioPlaybackHost,
  type PlaybackRate,
  type RequestBlobFn,
  type ResolvedSegmentSpan,
} from './constants';

export { buildSegmentTimeline, buildWaveformBars, type ResolvedSegmentSpan };

export function createDefaultPlaybackHost(): AudioPlaybackHost {
  return {
    createAudio(): AudioElementLike {
      const el = new Audio();
      el.preload = 'auto';
      return el as unknown as AudioElementLike;
    },
    createObjectURL(blob: Blob): string {
      return URL.createObjectURL(blob);
    },
    revokeObjectURL(url: string): void {
      URL.revokeObjectURL(url);
    },
    isOnline(): boolean {
      return typeof navigator === 'undefined' ? true : navigator.onLine;
    },
  };
}

interface PreloadedUrlSlot {
  readonly segmentIndex: number;
  readonly objectUrl: string;
}

export interface MultiSegmentPlayerDeps {
  readonly blobStore: BlobStore;
  readonly clock: Clock;
  readonly host: AudioPlaybackHost;
  readonly segments: readonly RecordingSegment[];
  readonly initialRate: PlaybackRate;
  readonly requestBlob?: RequestBlobFn | undefined;
  readonly onUpdate: () => void;
  readonly onEnded: () => void;
  readonly onPlaybackBlocked?: (() => void) | undefined;
}

export interface MultiSegmentPlayer {
  readonly durationMs: number;
  positionMs(): number;
  isPlaying(): boolean;
  rate(): PlaybackRate;
  missingBlob(): AudioMissingBlobState | null;
  /** Number of live `<audio>` elements (always `<= 2`, A2). */
  liveElementCount(): number;
  /** Last measured segment-to-segment transition gap in ms. */
  lastTransitionGapMs(): number;
  play(atMs?: number): Promise<void>;
  pause(): void;
  seek(atMs: number): void;
  setRate(rate: PlaybackRate): void;
  updateSegments(segments: readonly RecordingSegment[]): void;
  dispose(): void;
}

function applyAudioRate(el: AudioElementLike, rate: PlaybackRate): void {
  el.playbackRate = rate;
  el.preservesPitch = true;
  const vendor = el as unknown as {
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  if ('mozPreservesPitch' in vendor) vendor.mozPreservesPitch = true;
  if ('webkitPreservesPitch' in vendor) vendor.webkitPreservesPitch = true;
}

function extractMissingDevice(err: unknown): string | null {
  if (typeof err === 'object' && err !== null && 'device' in err) {
    const dev = (err as { readonly device?: unknown }).device;
    if (typeof dev === 'string' && dev.length > 0) {
      return dev;
    }
  }
  return null;
}

export function createMultiSegmentPlayer(deps: MultiSegmentPlayerDeps): MultiSegmentPlayer {
  const { blobStore, clock, host } = deps;
  let timeline = buildSegmentTimeline(deps.segments);
  let rate: PlaybackRate = deps.initialRate;
  let playing = false;
  let disposed = false;
  const isPlayingNow = (): boolean => playing;
  const isDisposedNow = (): boolean => disposed;
  let playheadMs = 0;
  let missingState: AudioMissingBlobState | null = null;
  let lastGapMs = 0;

  // Reuse ONE primary `<audio>` element across segments (swapping `src`) so iOS Safari's
  // per-element user-gesture blessing carries across segment boundaries (`m2`), while
  // keeping at most two object URLs (`currentSlot` + `nextSlot`) alive (`<= 2`, A2).
  let primaryElement: AudioElementLike | null = null;
  let currentSlot: PreloadedUrlSlot | null = null;
  let nextSlot: PreloadedUrlSlot | null = null;
  let loadSeq = 0;
  let preloadSeq = 0;
  let cancelTickTimer: TimerCancel | null = null;
  let segmentWallStartMono: number | null = null;
  let segmentWallBaseSec = 0;

  function ensurePrimaryElement(): AudioElementLike {
    if (primaryElement === null) {
      primaryElement = host.createAudio();
      applyAudioRate(primaryElement, rate);
    }
    return primaryElement;
  }

  function revokeUrlSlot(slot: PreloadedUrlSlot | null): void {
    if (slot === null) return;
    host.revokeObjectURL(slot.objectUrl);
  }

  function destroyPrimaryElement(): void {
    if (primaryElement === null) return;
    primaryElement.onended = null;
    primaryElement.ontimeupdate = null;
    primaryElement.onerror = null;
    try {
      primaryElement.pause();
      primaryElement.src = '';
      primaryElement.load?.();
    } catch {
      // Ignore teardown errors
    }
    primaryElement = null;
  }

  function clearTickTimer(): void {
    cancelTickTimer?.();
    cancelTickTimer = null;
  }

  function findSpanForTime(
    ms: number,
  ): { span: ResolvedSegmentSpan; offsetInSegMs: number } | null {
    const { spans, totalDurationMs } = timeline;
    if (spans.length === 0) return null;
    const clamped = Math.max(0, Math.min(totalDurationMs, ms));
    for (let i = 0; i < spans.length; i++) {
      const sp = spans[i];
      if (!sp) continue;
      const isLast = i === spans.length - 1;
      if (clamped < sp.timelineEndMs || (isLast && clamped <= sp.timelineEndMs)) {
        const offsetInSegMs = Math.max(0, Math.min(sp.durationMs, clamped - sp.timelineStartMs));
        return { span: sp, offsetInSegMs };
      }
    }
    const last = spans[spans.length - 1];
    return last ? { span: last, offsetInSegMs: last.durationMs } : null;
  }

  function syncPlayheadFromCurrentSlot(): void {
    if (!playing || currentSlot === null || primaryElement === null) return;
    const span = timeline.spans[currentSlot.segmentIndex];
    if (!span) return;

    // Prefer audio.currentTime if moving; fall back to monotonic clock if fake/headless element doesn't tick currentTime
    const elMs = primaryElement.currentTime * 1000;
    let inSegMs = elMs;
    if (segmentWallStartMono !== null) {
      const wallMs =
        segmentWallBaseSec * 1000 + (monotonicNow(clock) - segmentWallStartMono) * rate;
      if (!Number.isFinite(elMs) || Math.abs(wallMs - elMs) > 250) {
        inSegMs = wallMs;
      }
    }
    const clampedInSeg = Math.max(0, Math.min(span.durationMs, inSegMs));
    playheadMs = span.timelineStartMs + clampedInSeg;

    // Strictly enforce stored `segment.durationMs` boundary (never rely on `audio.duration`, A2!)
    if (clampedInSeg >= span.durationMs && span.durationMs > 0) {
      advanceToNextSegment(span.index + 1);
    }
  }

  function scheduleTick(): void {
    clearTickTimer();
    if (!playing || disposed) return;
    cancelTickTimer = scheduleClockTimer(clock, 100, () => {
      cancelTickTimer = null;
      if (!playing || disposed) return;
      syncPlayheadFromCurrentSlot();
      deps.onUpdate();
      if (isPlayingNow() && !isDisposedNow()) {
        scheduleTick();
      }
    });
  }

  async function resolveSegmentBlob(
    sha256: string,
    isVisibleTarget: boolean,
  ): Promise<Blob | null> {
    const existing = await blobStore.get(sha256);
    if (existing !== null) {
      if (isVisibleTarget && missingState !== null) {
        missingState = null;
        deps.onUpdate();
      }
      return existing;
    }

    if (!isVisibleTarget) {
      return null;
    }

    const online = host.isOnline?.() ?? true;
    if (!online || deps.requestBlob === undefined) {
      missingState = { kind: 'availableOnline' };
      deps.onUpdate();
      return null;
    }

    missingState = { kind: 'downloading' };
    deps.onUpdate();
    try {
      const fetched = await deps.requestBlob(sha256, 'visible');
      if (!disposed) {
        missingState = null;
        deps.onUpdate();
      }
      return fetched;
    } catch (err) {
      if (!disposed) {
        const dev = extractMissingDevice(err);
        missingState =
          dev !== null ? { kind: 'notUploadedYet', device: dev } : { kind: 'availableOnline' };
        deps.onUpdate();
      }
      return null;
    }
  }

  async function buildUrlSlot(
    segmentIndex: number,
    isVisibleTarget: boolean,
  ): Promise<PreloadedUrlSlot | null> {
    const span = timeline.spans[segmentIndex];
    if (!span) return null;
    const blob = await resolveSegmentBlob(span.segment.blob, isVisibleTarget);
    if (blob === null || disposed) {
      return null;
    }
    const url = host.createObjectURL(blob);
    return { segmentIndex, objectUrl: url };
  }

  function preloadNext(nextIndex: number): void {
    const seq = ++preloadSeq;
    if (nextIndex >= timeline.spans.length) {
      revokeUrlSlot(nextSlot);
      nextSlot = null;
      return;
    }
    if (nextSlot?.segmentIndex === nextIndex) {
      return;
    }
    revokeUrlSlot(nextSlot);
    nextSlot = null;
    void buildUrlSlot(nextIndex, false).then((slot) => {
      if (disposed || seq !== preloadSeq || slot === null) {
        revokeUrlSlot(slot);
        return;
      }
      if (currentSlot?.segmentIndex === nextIndex) {
        revokeUrlSlot(slot);
        return;
      }
      revokeUrlSlot(nextSlot);
      nextSlot = slot;
    });
  }

  function bindCurrentSlotEvents(slot: PreloadedUrlSlot, el: AudioElementLike): void {
    el.ontimeupdate = () => {
      if (disposed || currentSlot !== slot || !playing) return;
      syncPlayheadFromCurrentSlot();
      deps.onUpdate();
    };
    el.onended = () => {
      if (disposed || currentSlot !== slot || !playing) return;
      advanceToNextSegment(slot.segmentIndex + 1);
    };
  }

  function handleBlockedPlaybackAt(boundaryMs: number): void {
    playing = false;
    segmentWallStartMono = null;
    clearTickTimer();
    playheadMs = boundaryMs;
    try {
      primaryElement?.pause();
    } catch {
      // Ignore pause errors
    }
    deps.onUpdate();
    deps.onPlaybackBlocked?.();
  }

  function advanceToNextSegment(nextIndex: number): void {
    const transitionStart = monotonicNow(clock);
    if (nextIndex >= timeline.spans.length) {
      // End of recording!
      playing = false;
      clearTickTimer();
      segmentWallStartMono = null;
      playheadMs = timeline.totalDurationMs;
      destroyPrimaryElement();
      revokeUrlSlot(currentSlot);
      currentSlot = null;
      revokeUrlSlot(nextSlot);
      nextSlot = null;
      deps.onUpdate();
      deps.onEnded();
      return;
    }

    const nextSpan = timeline.spans[nextIndex];
    if (!nextSpan) return;
    playheadMs = nextSpan.timelineStartMs;

    // Fast path: preloaded nextSlot URL is ready -> swap `src` on the gesture-blessed primary element!
    if (nextSlot?.segmentIndex === nextIndex) {
      const promoted = nextSlot;
      nextSlot = null;
      const prevSlot = currentSlot;
      currentSlot = promoted;
      const el = ensurePrimaryElement();
      el.src = promoted.objectUrl;
      applyAudioRate(el, rate);
      try {
        el.currentTime = 0;
      } catch {
        // Ignore early currentTime before metadata
      }
      revokeUrlSlot(prevSlot);
      segmentWallBaseSec = 0;
      segmentWallStartMono = monotonicNow(clock);
      bindCurrentSlotEvents(promoted, el);
      const boundaryMs = nextSpan.timelineStartMs;
      void el.play().catch(() => {
        if (!isDisposedNow() && currentSlot === promoted) {
          handleBlockedPlaybackAt(boundaryMs);
        }
      });
      lastGapMs = Math.max(0, monotonicNow(clock) - transitionStart);
      preloadNext(nextIndex + 1);
      scheduleTick();
      deps.onUpdate();
      return;
    }

    // Fallback async load if seek/jump outran preload
    void activateAt(nextSpan.timelineStartMs, true, true).then(() => {
      lastGapMs = Math.max(0, monotonicNow(clock) - transitionStart);
    });
  }

  async function activateAt(
    targetMs: number,
    autoPlay: boolean,
    notifyOnBlock = false,
  ): Promise<void> {
    if (disposed) return;
    const seq = ++loadSeq;
    const clampedTarget = Math.max(0, Math.min(timeline.totalDurationMs, targetMs));
    playheadMs = clampedTarget;

    const target = findSpanForTime(clampedTarget);
    if (target === null) {
      playing = false;
      clearTickTimer();
      deps.onUpdate();
      return;
    }

    const { span, offsetInSegMs } = target;
    let slotToUse: PreloadedUrlSlot;
    let swappedUrl = false;

    if (currentSlot?.segmentIndex === span.index) {
      slotToUse = currentSlot;
    } else if (nextSlot?.segmentIndex === span.index) {
      slotToUse = nextSlot;
      nextSlot = null;
      revokeUrlSlot(currentSlot);
      currentSlot = slotToUse;
      swappedUrl = true;
    } else {
      revokeUrlSlot(currentSlot);
      currentSlot = null;
      if (nextSlot && nextSlot.segmentIndex !== span.index + 1) {
        revokeUrlSlot(nextSlot);
        nextSlot = null;
      }
      const built = await buildUrlSlot(span.index, true);
      if (isDisposedNow() || seq !== loadSeq) {
        revokeUrlSlot(built);
        return;
      }
      if (built === null) {
        playing = false;
        clearTickTimer();
        deps.onUpdate();
        return;
      }
      currentSlot = built;
      slotToUse = built;
      swappedUrl = true;
    }

    const el = ensurePrimaryElement();
    if (swappedUrl || el.src !== slotToUse.objectUrl) {
      el.src = slotToUse.objectUrl;
    }
    applyAudioRate(el, rate);
    const targetSec = offsetInSegMs / 1000;
    try {
      el.currentTime = targetSec;
    } catch {
      // Ignore early currentTime assignment before metadata on stub elements
    }
    bindCurrentSlotEvents(slotToUse, el);
    preloadNext(span.index + 1);

    if (autoPlay) {
      playing = true;
      segmentWallBaseSec = targetSec;
      segmentWallStartMono = monotonicNow(clock);
      scheduleTick();
      deps.onUpdate();
      try {
        await el.play();
      } catch {
        if (!isDisposedNow() && seq === loadSeq) {
          handleBlockedPlaybackAt(clampedTarget);
          if (!notifyOnBlock) {
            // Direct user play() rejection also announces polite pause if needed
          }
        }
      }
    } else {
      playing = false;
      segmentWallStartMono = null;
      clearTickTimer();
      el.pause();
      deps.onUpdate();
    }
  }

  return {
    get durationMs(): number {
      return timeline.totalDurationMs;
    },

    positionMs(): number {
      syncPlayheadFromCurrentSlot();
      return Math.max(0, Math.min(timeline.totalDurationMs, Math.round(playheadMs)));
    },

    isPlaying(): boolean {
      return playing;
    },

    rate(): PlaybackRate {
      return rate;
    },

    missingBlob(): AudioMissingBlobState | null {
      return missingState;
    },

    liveElementCount(): number {
      return primaryElement !== null ? 1 : 0;
    },

    lastTransitionGapMs(): number {
      return lastGapMs;
    },

    async play(atMs?: number): Promise<void> {
      if (disposed) return;
      const startFrom =
        atMs ??
        (playheadMs >= timeline.totalDurationMs && timeline.totalDurationMs > 0 ? 0 : playheadMs);
      await activateAt(startFrom, true);
    },

    pause(): void {
      if (disposed || !playing) return;
      syncPlayheadFromCurrentSlot();
      playing = false;
      segmentWallStartMono = null;
      clearTickTimer();
      primaryElement?.pause();
      deps.onUpdate();
    },

    seek(atMs: number): void {
      if (disposed) return;
      const clamped = Math.max(0, Math.min(timeline.totalDurationMs, atMs));
      const wasPlaying = playing;
      // Fast synchronous seek within the already-loaded current segment!
      const target = findSpanForTime(clamped);
      if (target !== null && currentSlot?.segmentIndex === target.span.index && primaryElement) {
        playheadMs = clamped;
        const sec = target.offsetInSegMs / 1000;
        try {
          primaryElement.currentTime = sec;
        } catch {
          // Ignore stub errors
        }
        if (wasPlaying) {
          segmentWallBaseSec = sec;
          segmentWallStartMono = monotonicNow(clock);
        }
        deps.onUpdate();
        return;
      }
      void activateAt(clamped, wasPlaying);
    },

    setRate(nextRate: PlaybackRate): void {
      if (disposed || rate === nextRate) return;
      syncPlayheadFromCurrentSlot();
      rate = nextRate;
      if (primaryElement !== null) {
        applyAudioRate(primaryElement, nextRate);
        if (playing && currentSlot !== null) {
          const span = timeline.spans[currentSlot.segmentIndex];
          segmentWallBaseSec = span ? Math.max(0, (playheadMs - span.timelineStartMs) / 1000) : 0;
          segmentWallStartMono = monotonicNow(clock);
        }
      }
      deps.onUpdate();
    },

    updateSegments(segments: readonly RecordingSegment[]): void {
      if (disposed) return;
      timeline = buildSegmentTimeline(segments);
      if (playheadMs > timeline.totalDurationMs) {
        playheadMs = timeline.totalDurationMs;
      }
      deps.onUpdate();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      playing = false;
      loadSeq += 1;
      preloadSeq += 1;
      clearTickTimer();
      destroyPrimaryElement();
      revokeUrlSlot(currentSlot);
      currentSlot = null;
      revokeUrlSlot(nextSlot);
      nextSlot = null;
    },
  };
}
