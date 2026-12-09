import '@/ui/strings/registerEditor';
import type { Emitter } from '@/lib/emitter';
import {
  AUDIO_ORIGIN,
  isPurgeValid,
  isTrashed,
  notebookDocId,
  notebookOf,
  type DocId,
  type NotebookAccessor,
} from '@/model';
import { t } from '@/ui/strings';
import {
  CODEC_CANDIDATES,
  formatAudioDuration,
  formatSpokenDuration,
  INTERRUPTED_PROMPTS_META_KEY,
  RELOAD_RESUME_MAX_AGE_MS,
  SAVED_TOAST_DURATION_MS,
  WEB_LOCK_PREFIX,
  ZERO_LEVELS,
  type AudioSaveProblem,
  type AudioService,
  type AudioServiceDeps,
  type AudioStartError,
  type AudioStartErrorKind,
  type AudioState,
  type FiveBarLevels,
  type InterruptedRecordingPrompt,
  type LockManagerLike,
  type PlaybackRate,
} from './constants';
import {
  createDefaultPlaybackHost,
  createMultiSegmentPlayer,
  type MultiSegmentPlayer,
} from './player';
import {
  createDefaultMediaCaptureAdapter,
  startRecorderSession,
  type ActiveRecorderSession,
} from './recorder';
import { runAudioBootRecovery } from './recovery';

interface ActiveRecordingHandle {
  readonly notebookId: string;
  readonly nbDocId: DocId;
  readonly nbAcc: NotebookAccessor;
  readonly recordingId: string;
  readonly title: string;
  readonly segmentIndex: number;
  readonly priorDurationMs: number;
  readonly session: ActiveRecorderSession;
  savingProblem: AudioSaveProblem | null;
  dismissWarningToast: (() => void) | null;
  releaseWakeLock: (() => void) | null;
  readonly releaseWebLock: () => void;
}

interface ActivePlaybackHandle {
  readonly notebookId: string;
  readonly nbDocId: DocId;
  recordingId: string;
  title: string;
  readonly player: MultiSegmentPlayer;
  readonly unsubNotebook: () => void;
}

function getDefaultWebLocks(): LockManagerLike | null {
  if (typeof navigator !== 'undefined' && 'locks' in navigator) {
    return navigator.locks as unknown as LockManagerLike;
  }
  return null;
}

function acquireRecordingWebLock(
  locks: LockManagerLike | null,
  recordingId: string,
): Promise<() => void> {
  if (locks === null) {
    return Promise.resolve(() => undefined);
  }
  return new Promise<() => void>((resolveAcquired) => {
    let releaseResolve: (() => void) | null = null;
    const holdPromise = new Promise<void>((r) => {
      releaseResolve = r;
    });
    let settled = false;
    const finishAcquire = (release: () => void): void => {
      if (settled) return;
      settled = true;
      resolveAcquired(release);
    };
    void locks
      .request(`${WEB_LOCK_PREFIX}${recordingId}`, async () => {
        finishAcquire(() => {
          releaseResolve?.();
          releaseResolve = null;
        });
        await holdPromise;
      })
      .catch(() => {
        finishAcquire(() => undefined);
      });
  });
}

export interface AudioServiceRuntime {
  state(): AudioState;
  clockSampleFor(targetNotebookId: string | null): { recordingId: string; offsetMs: number } | null;
  record(notebookId: string): Promise<void>;
  resumeInterrupted(notebookId: string): Promise<void>;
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
  dismissInterrupted(notebookId: string): void;
  startErrorFor(notebookId: string): AudioStartError | null;
  dismissStartError(notebookId: string): void;
  savingWarningFor(notebookId: string): AudioSaveProblem | null;
  dismissSavingWarning(notebookId: string): void;
  playerDiagnostics(): {
    readonly liveElementCount: number;
    readonly lastTransitionGapMs: number;
  } | null;
  runBootRecovery(signal: AbortSignal): Promise<void>;
  dispose(): Promise<void>;
}

const isValidPlaybackRate = (v: unknown): v is PlaybackRate =>
  v === 0.5 || v === 0.75 || v === 1 || v === 1.25 || v === 1.5 || v === 2;

function errorNameOf(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'name' in err) {
    return String((err as { readonly name?: unknown }).name);
  }
  return '';
}

function classifyGetUserMediaError(err: unknown): AudioStartErrorKind | 'startFailed' {
  const name = errorNameOf(err);
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'micBlocked';
  if (name === 'NotReadableError' || name === 'AbortError') return 'micInUse';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'micMissing';
  return 'startFailed';
}

function parsePersistedPrompt(raw: unknown): InterruptedRecordingPrompt | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.notebookId !== 'string' ||
    typeof r.recordingId !== 'string' ||
    typeof r.title !== 'string' ||
    typeof r.nextSegmentIndex !== 'number' ||
    typeof r.priorDurationMs !== 'number'
  ) {
    return null;
  }
  const reason = r.reason === 'reloaded' ? 'reloaded' : 'backgrounded';
  const lastSavedAtMs = typeof r.lastSavedAtMs === 'number' ? r.lastSavedAtMs : 0;
  const offerPlayOnly = r.offerPlayOnly === true;
  return {
    notebookId: r.notebookId,
    recordingId: r.recordingId,
    title: r.title,
    nextSegmentIndex: r.nextSegmentIndex,
    priorDurationMs: r.priorDurationMs,
    reason,
    lastSavedAtMs,
    ...(offerPlayOnly ? { offerPlayOnly: true } : {}),
  };
}

export function createAudioServiceRuntime(
  deps: AudioServiceDeps,
  facade: AudioService,
  stateEmitter: Emitter,
  clockEmitter: Emitter,
): AudioServiceRuntime {
  const locks = deps.locks !== undefined ? deps.locks : getDefaultWebLocks();
  const initRate = deps.device?.get('audio.playbackRate');
  let preferredRate: PlaybackRate = isValidPlaybackRate(initRate) ? initRate : 1;
  const getPreferredRate = (): PlaybackRate => preferredRate;

  let disposed = false;
  let startingRecord = false;
  let playerOpSeq = 0;
  let currentState: AudioState = { kind: 'idle' };
  let activeRec: ActiveRecordingHandle | null = null;
  let activePlayer: ActivePlaybackHandle | null = null;
  let pendingFinalize: Promise<unknown> = Promise.resolve();
  const interruptedByNotebook = new Map<string, InterruptedRecordingPrompt>();
  const startErrorByNotebook = new Map<string, AudioStartError>();
  const savingWarningByNotebook = new Map<string, AudioSaveProblem>();
  const isDisposedNow = (): boolean => disposed;
  const hasActiveRecNow = (): boolean => activeRec !== null;
  const isActivePlayerHandle = (h: ActivePlaybackHandle): boolean => activePlayer === h;

  function persistInterruptedPrompts(): void {
    if (deps.store.closed) return;
    const payload: Record<string, InterruptedRecordingPrompt> = {};
    for (const [nbId, prompt] of interruptedByNotebook.entries()) {
      payload[nbId] = prompt;
    }
    void deps.store
      .tx(['meta'], 'readwrite', async (tx) => {
        if (Object.keys(payload).length === 0) {
          await tx.objectStore('meta').delete(INTERRUPTED_PROMPTS_META_KEY);
        } else {
          await tx.objectStore('meta').put(payload, INTERRUPTED_PROMPTS_META_KEY);
        }
      })
      .catch(() => undefined);
  }

  function setInterruptedPrompt(notebookId: string, prompt: InterruptedRecordingPrompt): void {
    interruptedByNotebook.set(notebookId, prompt);
    persistInterruptedPrompts();
  }

  function clearInterruptedPrompt(notebookId: string): boolean {
    if (!interruptedByNotebook.delete(notebookId)) return false;
    persistInterruptedPrompts();
    return true;
  }

  function setStartError(notebookId: string, kind: AudioStartErrorKind): void {
    startErrorByNotebook.set(notebookId, { notebookId, kind });
    const msgKey =
      kind === 'micBlocked'
        ? 'audio.micPermissionDenied'
        : kind === 'micInUse'
          ? 'audio.micInUse'
          : kind === 'micMissing'
            ? 'audio.micMissing'
            : 'audio.recordingUnsupported';
    deps.announce?.(t(msgKey));
    stateEmitter.emit();
  }

  function showStartFailedToast(
    notebookId: string,
    resumePrompt: InterruptedRecordingPrompt | null,
  ): void {
    deps.showToast?.({
      key: 'audio.startFailed',
      tone: 'danger',
      icon: 'mic-off',
      durationMs: SAVED_TOAST_DURATION_MS,
      action: {
        key: 'audio.tryAgain',
        run: () => {
          if (resumePrompt !== null) {
            void facade.resumeInterrupted(notebookId);
          } else {
            void facade.record(notebookId);
          }
        },
      },
    });
  }

  function setState(next: AudioState, clockChanged = false): void {
    currentState = next;
    if (clockChanged) {
      clockEmitter.emit();
    }
    stateEmitter.emit();
  }

  function syncPlayerState(): void {
    if (activePlayer === null || disposed) return;
    const p = activePlayer.player;
    const nextState: AudioState = p.isPlaying()
      ? {
          kind: 'playing',
          notebookId: activePlayer.notebookId,
          recordingId: activePlayer.recordingId,
          title: activePlayer.title,
          positionMs: p.positionMs(),
          durationMs: p.durationMs,
          rate: p.rate(),
          missingBlob: p.missingBlob(),
        }
      : {
          kind: 'pausedPlayback',
          notebookId: activePlayer.notebookId,
          recordingId: activePlayer.recordingId,
          title: activePlayer.title,
          positionMs: p.positionMs(),
          durationMs: p.durationMs,
          rate: p.rate(),
          missingBlob: p.missingBlob(),
        };
    setState(nextState, false);
  }

  const unsubRate =
    deps.device?.subscribe('audio.playbackRate', () => {
      const next = deps.device?.get('audio.playbackRate');
      if (isValidPlaybackRate(next) && next !== preferredRate) {
        preferredRate = next;
        if (activePlayer !== null) {
          activePlayer.player.setRate(next);
          syncPlayerState();
        }
      }
    }) ?? (() => undefined);

  function teardownPlayer(resetToIdle: boolean): void {
    playerOpSeq += 1;
    if (activePlayer !== null) {
      const handle = activePlayer;
      activePlayer = null;
      handle.unsubNotebook();
      handle.player.dispose();
      deps.docStore.release(handle.nbDocId);
    }
    if (resetToIdle && activeRec === null && currentState.kind !== 'idle') {
      setState({ kind: 'idle' }, false);
    }
  }

  function releaseWakeLockOf(handle: ActiveRecordingHandle): void {
    const rel = handle.releaseWakeLock;
    handle.releaseWakeLock = null;
    try {
      rel?.();
    } catch {
      // Ignore wake lock release errors
    }
  }

  function dismissWarningToastOf(handle: ActiveRecordingHandle): void {
    const dismiss = handle.dismissWarningToast;
    handle.dismissWarningToast = null;
    try {
      dismiss?.();
    } catch {
      // Ignore toast dismiss errors
    }
  }

  function handleBackgroundInterrupt(): void {
    if (disposed || activeRec === null) return;
    const rec = activeRec;
    activeRec = null;
    dismissWarningToastOf(rec);
    savingWarningByNotebook.delete(rec.notebookId);
    const totalMs = Math.max(rec.priorDurationMs, Math.round(rec.session.totalOffsetMs()));

    setInterruptedPrompt(rec.notebookId, {
      notebookId: rec.notebookId,
      recordingId: rec.recordingId,
      title: rec.title,
      nextSegmentIndex: rec.segmentIndex + 1,
      priorDurationMs: totalMs,
      reason: 'backgrounded',
      lastSavedAtMs: deps.clock.now(),
    });

    releaseWakeLockOf(rec);
    setState({ kind: 'idle' }, true);

    const sealTask = deps.bridge
      .runInBackground('audio.sealInterruptedSegment', async () => {
        try {
          await rec.session.stopAndSeal();
        } finally {
          rec.releaseWebLock();
          deps.docStore.release(rec.nbDocId);
        }
      })
      .then(() => {
        if (!isDisposedNow()) {
          deps.showToast?.({
            key: 'audio.backgroundSavedToast',
            params: { duration: formatSpokenDuration(totalMs) },
            tone: 'info',
            icon: 'mic-off',
            durationMs: SAVED_TOAST_DURATION_MS,
          });
        }
      })
      .catch(() => undefined);

    pendingFinalize = pendingFinalize.then(() => sealTask);
  }

  const unsubVisibility = deps.bridge.onVisibility((vis) => {
    if (vis === 'hidden') {
      handleBackgroundInterrupt();
    }
  });

  async function startRecordingInternal(
    notebookId: string,
    resumePrompt: InterruptedRecordingPrompt | null,
  ): Promise<void> {
    if (disposed || startingRecord || activeRec !== null) {
      return;
    }
    startingRecord = true;
    teardownPlayer(true);

    try {
      const capture = deps.capture ?? createDefaultMediaCaptureAdapter();
      const isSupported =
        capture.isRecordingSupported !== undefined
          ? capture.isRecordingSupported()
          : CODEC_CANDIDATES.some((c) => capture.isTypeSupported(c.mimeType));
      if (!isSupported) {
        if (!isDisposedNow()) {
          setStartError(notebookId, 'notSupported');
        }
        return;
      }

      let stream;
      try {
        stream = await capture.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
      } catch (err) {
        if (!isDisposedNow()) {
          const kind = classifyGetUserMediaError(err);
          if (kind === 'startFailed') {
            showStartFailedToast(notebookId, resumePrompt);
          } else {
            setStartError(notebookId, kind);
          }
        }
        return;
      }

      if (isDisposedNow()) {
        for (const tr of stream.getTracks()) tr.stop();
        return;
      }

      const nbDocId = notebookDocId(notebookId);
      let openedDoc = false;
      let releaseWebLock: (() => void) | null = null;
      let releaseWakeLock: (() => void) | null = null;

      try {
        const nbDoc = await deps.docStore.open(nbDocId);
        openedDoc = true;
        if (isDisposedNow()) {
          deps.docStore.release(nbDocId);
          for (const tr of stream.getTracks()) tr.stop();
          return;
        }

        const nbAcc = notebookOf(nbDoc, deps.model);
        nbAcc.ensureMeta({ notebookId }, 'system');

        let recordingId: string;
        let title: string;
        let segmentIndex: number;
        let priorDurationMs: number;
        let needsCreateRow = false;

        if (resumePrompt !== null) {
          recordingId = resumePrompt.recordingId;
          const existing = nbAcc.recordings.get(recordingId);
          title = existing?.title ?? resumePrompt.title;
          needsCreateRow = existing === null;
          segmentIndex = Math.max(resumePrompt.nextSegmentIndex, existing?.segments.length ?? 0);
          const storedDuration =
            existing?.segments.reduce((acc, s) => Math.max(acc, s.startMs + s.durationMs), 0) ?? 0;
          priorDurationMs = Math.max(resumePrompt.priorDurationMs, storedDuration);
        } else {
          recordingId = deps.ids.newId();
          // Rn8: never repeat a live default recording name after deleting an earlier recording
          const liveRecs = nbAcc.recordings.list();
          const liveTitles = new Set(liveRecs.map((r) => r.title));
          let maxIndex = 0;
          for (const r of liveRecs) {
            const m = /^Recording (\d+)$/.exec(r.title.trim());
            if (m?.[1]) {
              const n = Number.parseInt(m[1], 10);
              if (Number.isFinite(n) && n > maxIndex) maxIndex = n;
            }
          }
          let nextIndex = Math.max(maxIndex + 1, liveRecs.length + 1);
          while (liveTitles.has(t('audio.defaultTitle', { index: nextIndex }))) {
            nextIndex += 1;
          }
          title = t('audio.defaultTitle', { index: nextIndex });
          needsCreateRow = true;
          segmentIndex = 0;
          priorDurationMs = 0;
        }

        const [acquiredWebLock, acquiredWakeLock] = await Promise.all([
          acquireRecordingWebLock(locks, recordingId),
          deps.bridge.acquireWakeLock('recording').catch(() => () => undefined),
        ]);
        releaseWebLock = acquiredWebLock;
        releaseWakeLock = acquiredWakeLock;

        if (isDisposedNow()) {
          releaseWakeLock();
          releaseWebLock();
          deps.docStore.release(nbDocId);
          for (const tr of stream.getTracks()) tr.stop();
          return;
        }

        let handleRef: ActiveRecordingHandle | null = null;
        const session = startRecorderSession({
          store: deps.store,
          blobStore: deps.blobStore,
          docStore: deps.docStore,
          notebook: nbAcc,
          notebookId,
          recordingId,
          segmentIndex,
          priorDurationMs,
          clock: deps.clock,
          capture,
          stream,
          onStarted: () => {
            if (disposed || handleRef === null || activeRec !== handleRef) return;
            setState(
              {
                kind: 'recording',
                notebookId,
                recordingId,
                title: handleRef.title,
                segmentIndex,
                elapsedMs: Math.round(session.totalOffsetMs()),
                started: true,
                savingProblem: handleRef.savingProblem,
              },
              true,
            );
            deps.announce?.(
              resumePrompt !== null ? t('audio.resumedAnnounce') : t('audio.startedAnnounce'),
            );
          },
          onStateTick: () => {
            if (disposed || handleRef === null || activeRec !== handleRef) return;
            if (currentState.kind === 'recording') {
              setState(
                {
                  kind: 'recording',
                  notebookId,
                  recordingId,
                  title: handleRef.title,
                  segmentIndex,
                  elapsedMs: Math.round(session.totalOffsetMs()),
                  started: session.started,
                  savingProblem: handleRef.savingProblem,
                },
                false,
              );
            }
          },
          onTrackEnded: () => {
            if (handleRef !== null && activeRec === handleRef) {
              handleBackgroundInterrupt();
            }
          },
          onError: () => {
            if (handleRef !== null && activeRec === handleRef) {
              void stopActiveRecording('error');
            }
          },
          onWriteProblemChange: (problem) => {
            if (disposed || handleRef === null || activeRec !== handleRef) return;
            handleRef.savingProblem = problem;
            dismissWarningToastOf(handleRef);
            // RM1: surface storage-full / save warnings via B8 SafetyBanner rather than a blocking durationMs:0 toast
            if (problem !== null) {
              savingWarningByNotebook.set(notebookId, problem);
              deps.announce?.(
                t(problem === 'quota' ? 'audio.saveWarningQuota' : 'audio.saveWarningError'),
              );
            } else {
              savingWarningByNotebook.delete(notebookId);
            }
            if (currentState.kind === 'recording' || currentState.kind === 'paused') {
              setState({ ...currentState, savingProblem: problem }, false);
            }
          },
          onPendingCapReached: () => {
            if (handleRef !== null && activeRec === handleRef) {
              void stopActiveRecording('cap');
            }
          },
        });

        // Only create the recording row and clear notices once the recorder has started cleanly (M5, n3).
        if (needsCreateRow) {
          nbAcc.recordings.create({ id: recordingId, title }, AUDIO_ORIGIN);
        }
        startErrorByNotebook.delete(notebookId);
        clearInterruptedPrompt(notebookId);

        const handle: ActiveRecordingHandle = {
          notebookId,
          nbDocId,
          nbAcc,
          recordingId,
          title,
          segmentIndex,
          priorDurationMs,
          session,
          savingProblem: session.savingProblem,
          dismissWarningToast: null,
          releaseWakeLock,
          releaseWebLock,
        };
        handleRef = handle;
        activeRec = handle;

        setState(
          {
            kind: 'recording',
            notebookId,
            recordingId,
            title,
            segmentIndex,
            elapsedMs: Math.round(session.totalOffsetMs()),
            started: session.started,
            savingProblem: handle.savingProblem,
          },
          true,
        );
        if (session.started) {
          deps.announce?.(
            resumePrompt !== null ? t('audio.resumedAnnounce') : t('audio.startedAnnounce'),
          );
        }
      } catch {
        // M5 (R4): stop all tracks, release locks/doc, leave no empty recording behind, and tell the user.
        for (const tr of stream.getTracks()) {
          tr.onended = null;
          try {
            tr.stop();
          } catch {
            // Ignore track stop errors
          }
        }
        try {
          releaseWakeLock?.();
        } catch {
          // Ignore wake lock release errors
        }
        try {
          releaseWebLock?.();
        } catch {
          // Ignore web lock release errors
        }
        if (openedDoc) {
          deps.docStore.release(nbDocId);
        }
        if (!isDisposedNow()) {
          showStartFailedToast(notebookId, resumePrompt);
        }
      }
    } finally {
      startingRecord = false;
    }
  }

  async function stopActiveRecording(reason: 'manual' | 'cap' | 'error'): Promise<void> {
    if (disposed || activeRec === null) {
      return;
    }
    const rec = activeRec;
    activeRec = null;
    dismissWarningToastOf(rec);
    savingWarningByNotebook.delete(rec.notebookId);
    releaseWakeLockOf(rec);
    setState({ kind: 'idle' }, true);

    const stopTask = (async (): Promise<{
      readonly sealedDurationMs: number;
      readonly hadSealedSegment: boolean;
      readonly hadUnpersisted: boolean;
      readonly sealThrew: boolean;
    }> => {
      let sealedDurationMs = 0;
      let hadSealedSegment = false;
      let hadUnpersisted = false;
      let sealThrew = false;
      try {
        const outcome = await rec.session.stopAndSeal();
        hadUnpersisted = outcome.hadUnpersistedChunks;
        if (outcome.sealed !== null) {
          hadSealedSegment = true;
          sealedDurationMs = outcome.sealed.durationMs;
        }
      } catch {
        sealThrew = true;
      }

      try {
        const currentEntry = rec.nbAcc.recordings.get(rec.recordingId);
        if (currentEntry !== null && currentEntry.segments.length === 0) {
          rec.nbAcc.recordings.trash(rec.recordingId, AUDIO_ORIGIN);
          await deps.docStore.flush();
        }
      } catch {
        // Ignore cleanup flush error so stop() never rejects into the void
      } finally {
        rec.releaseWebLock();
        deps.docStore.release(rec.nbDocId);
      }
      return { sealedDurationMs, hadSealedSegment, hadUnpersisted, sealThrew };
    })();

    pendingFinalize = pendingFinalize.then(() => stopTask.then(() => undefined));
    const { sealedDurationMs, hadSealedSegment, hadUnpersisted, sealThrew } = await stopTask;

    if (isDisposedNow()) return;

    const totalSavedMs = rec.priorDurationMs + sealedDurationMs;
    const hasAnySavedAudio = hadSealedSegment || rec.priorDurationMs > 0;

    if (reason === 'cap') {
      deps.announce?.(t('audio.stoppedAnnounce'));
      deps.showToast?.({
        key: 'audio.pendingCapToast',
        tone: 'danger',
        durationMs: SAVED_TOAST_DURATION_MS,
      });
      return;
    }

    if (reason === 'error') {
      deps.announce?.(t('audio.stoppedAnnounce'));
      if (hasAnySavedAudio) {
        deps.showToast?.({
          key: 'audio.recorderErrorSavedToast',
          params: { duration: formatAudioDuration(totalSavedMs) },
          tone: 'warning',
          icon: 'mic-off',
          durationMs: SAVED_TOAST_DURATION_MS,
          action: {
            key: 'audio.play',
            run: () => {
              void facade.play(rec.notebookId, rec.recordingId, 0);
            },
          },
        });
      } else {
        deps.showToast?.({
          key: 'audio.saveErrorToast',
          tone: 'danger',
          icon: 'mic-off',
          durationMs: SAVED_TOAST_DURATION_MS,
        });
      }
      return;
    }

    if (sealThrew || hadUnpersisted) {
      deps.announce?.(t('audio.stoppedAnnounce'));
      if (hasAnySavedAudio) {
        deps.showToast?.({
          key: 'audio.partialSaveErrorToast',
          params: {
            title: rec.title,
            duration: formatAudioDuration(totalSavedMs),
          },
          tone: 'danger',
          durationMs: SAVED_TOAST_DURATION_MS,
        });
      } else {
        deps.showToast?.({
          key: 'audio.saveErrorToast',
          tone: 'danger',
          durationMs: SAVED_TOAST_DURATION_MS,
        });
      }
      return;
    }

    if (!hasAnySavedAudio) {
      deps.announce?.(t('audio.nothingRecordedToast'));
      deps.showToast?.({
        key: 'audio.nothingRecordedToast',
        tone: 'neutral',
        durationMs: SAVED_TOAST_DURATION_MS,
      });
      return;
    }

    deps.announce?.(t('audio.stoppedAnnounce'));
    deps.showToast?.({
      key: 'audio.savedToast',
      params: {
        title: rec.title,
        duration: formatAudioDuration(totalSavedMs),
      },
      durationMs: SAVED_TOAST_DURATION_MS,
      action: {
        key: 'audio.play',
        run: () => {
          void facade.play(rec.notebookId, rec.recordingId, 0);
        },
      },
    });
  }

  async function mountPlayer(
    notebookId: string,
    requestedRecordingId: string | undefined,
    autoPlay: boolean,
    atMs?: number,
  ): Promise<void> {
    if (disposed || activeRec !== null || startingRecord) {
      return;
    }

    if (
      activePlayer?.notebookId === notebookId &&
      (requestedRecordingId === undefined || activePlayer.recordingId === requestedRecordingId)
    ) {
      if (autoPlay) {
        await activePlayer.player.play(atMs);
      } else if (atMs !== undefined) {
        activePlayer.player.seek(atMs);
      }
      syncPlayerState();
      return;
    }

    const seq = ++playerOpSeq;
    teardownPlayer(false);
    playerOpSeq = seq;

    const nbDocId = notebookDocId(notebookId);
    const nbDoc = await deps.docStore.open(nbDocId);

    if (isDisposedNow() || seq !== playerOpSeq || hasActiveRecNow()) {
      deps.docStore.release(nbDocId);
      return;
    }

    const nbAcc = notebookOf(nbDoc, deps.model);
    const liveList = nbAcc.recordings.list();
    const targetEntry =
      requestedRecordingId !== undefined
        ? (() => {
            const r = nbAcc.recordings.get(requestedRecordingId);
            return r !== null && !isTrashed(r) && !isPurgeValid(r) ? r : null;
          })()
        : (liveList[liveList.length - 1] ?? null);

    if (targetEntry === null) {
      deps.docStore.release(nbDocId);
      setState({ kind: 'idle' }, false);
      return;
    }

    // Opening or playing the recovered recording clears its one-time reload notice (R1).
    if (interruptedByNotebook.get(notebookId)?.recordingId === targetEntry.id) {
      clearInterruptedPrompt(notebookId);
    }

    const host = deps.playbackHost ?? createDefaultPlaybackHost();
    let handleRef: ActivePlaybackHandle | null = null;
    const player = createMultiSegmentPlayer({
      blobStore: deps.blobStore,
      clock: deps.clock,
      host,
      segments: targetEntry.segments,
      initialRate: getPreferredRate(),
      requestBlob: deps.requestBlob,
      onUpdate: () => {
        if (handleRef !== null && activePlayer === handleRef) {
          syncPlayerState();
        }
      },
      onEnded: () => {
        if (handleRef !== null && activePlayer === handleRef) {
          syncPlayerState();
        }
      },
      onPlaybackBlocked: () => {
        if (handleRef !== null && activePlayer === handleRef) {
          deps.announce?.(t('audio.playbackPausedAnnounce'));
        }
      },
    });

    const unsubNotebook = nbAcc.observe(() => {
      if (disposed || handleRef === null || activePlayer !== handleRef) return;
      const fresh = nbAcc.recordings.get(handleRef.recordingId);
      if (fresh === null || isTrashed(fresh) || isPurgeValid(fresh)) {
        const remaining = nbAcc.recordings.list();
        const fallback = remaining[remaining.length - 1] ?? null;
        if (fallback !== null) {
          void mountPlayer(notebookId, fallback.id, false, 0);
        } else {
          teardownPlayer(true);
        }
        return;
      }
      handleRef.title = fresh.title;
      player.updateSegments(fresh.segments);
      syncPlayerState();
    });

    const handle: ActivePlaybackHandle = {
      notebookId,
      nbDocId,
      recordingId: targetEntry.id,
      title: targetEntry.title,
      player,
      unsubNotebook,
    };
    handleRef = handle;
    activePlayer = handle;

    if (autoPlay) {
      await player.play(atMs ?? 0);
    } else if (atMs !== undefined) {
      player.seek(atMs);
    }
    if (!isDisposedNow() && isActivePlayerHandle(handle)) {
      syncPlayerState();
    }
  }

  return {
    state: () => currentState,

    clockSampleFor(targetNotebookId) {
      if (activeRec === null || currentState.kind !== 'recording') {
        return null;
      }
      if (targetNotebookId !== null && activeRec.notebookId !== targetNotebookId) {
        return null;
      }
      const offsetMs = activeRec.session.currentClockOffset();
      if (offsetMs === null) {
        return null;
      }
      return {
        recordingId: activeRec.recordingId,
        offsetMs,
      };
    },

    async record(notebookId) {
      await startRecordingInternal(notebookId, null);
    },

    async resumeInterrupted(notebookId) {
      const prompt = interruptedByNotebook.get(notebookId) ?? null;
      await startRecordingInternal(notebookId, prompt);
    },

    pause() {
      if (disposed || activeRec === null || currentState.kind !== 'recording') {
        return;
      }
      activeRec.session.pause();
      releaseWakeLockOf(activeRec);
      setState(
        {
          kind: 'paused',
          notebookId: activeRec.notebookId,
          recordingId: activeRec.recordingId,
          title: activeRec.title,
          segmentIndex: activeRec.segmentIndex,
          elapsedMs: Math.round(activeRec.session.totalOffsetMs()),
          savingProblem: activeRec.savingProblem,
        },
        true,
      );
      deps.announce?.(t('audio.pausedAnnounce'));
    },

    resume() {
      if (disposed || activeRec === null || currentState.kind !== 'paused') {
        return;
      }
      const rec = activeRec;
      rec.session.resume();
      void deps.bridge
        .acquireWakeLock('recording')
        .then((rel) => {
          if (disposed || activeRec !== rec || currentState.kind !== 'recording') {
            rel();
            return;
          }
          rec.releaseWakeLock = rel;
        })
        .catch(() => undefined);

      setState(
        {
          kind: 'recording',
          notebookId: rec.notebookId,
          recordingId: rec.recordingId,
          title: rec.title,
          segmentIndex: rec.segmentIndex,
          elapsedMs: Math.round(rec.session.totalOffsetMs()),
          started: rec.session.started,
          savingProblem: rec.savingProblem,
        },
        true,
      );
      deps.announce?.(t('audio.resumedAnnounce'));
    },

    async stop() {
      await stopActiveRecording('manual');
    },

    async play(notebookId, recordingId, atMs) {
      await mountPlayer(notebookId, recordingId, true, atMs);
    },

    pausePlayback() {
      if (disposed || activePlayer === null) return;
      activePlayer.player.pause();
      syncPlayerState();
    },

    seek(atMs) {
      if (disposed || activePlayer === null) return;
      activePlayer.player.seek(atMs);
      syncPlayerState();
    },

    setRate(rate) {
      if (disposed || !isValidPlaybackRate(rate)) return;
      preferredRate = rate;
      void deps.device?.set('audio.playbackRate', rate).catch(() => undefined);
      if (activePlayer !== null) {
        activePlayer.player.setRate(rate);
        syncPlayerState();
      }
      deps.announce?.(t('audio.speedLabel', { rate }));
    },

    openPlayer(notebookId, recordingId) {
      void mountPlayer(notebookId, recordingId, false, 0);
    },

    closePlayer() {
      teardownPlayer(true);
    },

    async renameRecording(notebookId, recordingId, title) {
      if (disposed) return;
      const nbDocId = notebookDocId(notebookId);
      const nbDoc = await deps.docStore.open(nbDocId);
      try {
        const nbAcc = notebookOf(nbDoc, deps.model);
        const allList = nbAcc.recordings.list({ includeTrashed: true });
        const posIdx = allList.findIndex((r) => r.id === recordingId);
        const fallbackTitle = t('audio.defaultTitle', { index: posIdx >= 0 ? posIdx + 1 : 1 });
        const updated = nbAcc.recordings.rename(recordingId, title, AUDIO_ORIGIN, fallbackTitle);
        if (updated !== null && activeRec?.recordingId === recordingId) {
          activeRec = { ...activeRec, title: updated.title };
          if (currentState.kind === 'recording' || currentState.kind === 'paused') {
            setState({ ...currentState, title: updated.title }, false);
          }
        }
        await deps.docStore.flush();
      } finally {
        deps.docStore.release(nbDocId);
      }
    },

    async deleteRecording(notebookId, recordingId) {
      if (disposed) return;
      const nbDocId = notebookDocId(notebookId);
      const nbDoc = await deps.docStore.open(nbDocId);
      try {
        const nbAcc = notebookOf(nbDoc, deps.model);
        nbAcc.recordings.trash(recordingId, AUDIO_ORIGIN);
        await deps.docStore.flush();
      } finally {
        deps.docStore.release(nbDocId);
      }
    },

    levels() {
      if (activeRec === null || currentState.kind !== 'recording') {
        return ZERO_LEVELS;
      }
      return activeRec.session.levels();
    },

    interruptedFor(notebookId) {
      const prompt = interruptedByNotebook.get(notebookId) ?? null;
      if (prompt === null) return null;
      const libEntry = deps.library.notebooks.get(notebookId);
      if (libEntry !== null && isPurgeValid(libEntry)) {
        clearInterruptedPrompt(notebookId);
        return null;
      }
      return prompt;
    },

    dismissInterrupted(notebookId) {
      if (clearInterruptedPrompt(notebookId)) {
        stateEmitter.emit();
      }
    },

    startErrorFor(notebookId) {
      return startErrorByNotebook.get(notebookId) ?? null;
    },

    dismissStartError(notebookId) {
      if (startErrorByNotebook.delete(notebookId)) {
        stateEmitter.emit();
      }
    },

    savingWarningFor(notebookId) {
      return savingWarningByNotebook.get(notebookId) ?? null;
    },

    dismissSavingWarning(notebookId) {
      if (savingWarningByNotebook.delete(notebookId)) {
        stateEmitter.emit();
      }
    },

    playerDiagnostics() {
      if (activePlayer === null) return null;
      return {
        liveElementCount: activePlayer.player.liveElementCount(),
        lastTransitionGapMs: activePlayer.player.lastTransitionGapMs(),
      };
    },

    async runBootRecovery(signal) {
      const canRun = (): boolean => !isDisposedNow() && !signal.aborted && !deps.store.closed;
      if (!canRun()) return;

      // 1. Rehydrate device-local interrupted notices (S13 / M6) and drop any whose notebook was deleted (R1).
      let hydratedAny = false;
      let hasReloadedNotice = false;
      try {
        const saved: unknown = await deps.store.tx(['meta'], 'readonly', (tx) =>
          tx.objectStore('meta').get(INTERRUPTED_PROMPTS_META_KEY),
        );
        if (typeof saved === 'object' && saved !== null) {
          let pruned = false;
          const nowMs = deps.clock.now();
          for (const [nbId, rawPrompt] of Object.entries(saved as Record<string, unknown>)) {
            const parsed = parsePersistedPrompt(rawPrompt);
            if (!parsed) {
              pruned = true;
              continue;
            }
            const libEntry = deps.library.notebooks.get(nbId);
            if (libEntry === null || isPurgeValid(libEntry)) {
              pruned = true;
              continue;
            }
            const offerPlayOnly =
              parsed.reason === 'reloaded' &&
              parsed.lastSavedAtMs !== undefined &&
              parsed.lastSavedAtMs > 0 &&
              nowMs - parsed.lastSavedAtMs > RELOAD_RESUME_MAX_AGE_MS;
            if (!interruptedByNotebook.has(nbId)) {
              interruptedByNotebook.set(nbId, {
                ...parsed,
                ...(offerPlayOnly ? { offerPlayOnly: true } : {}),
              });
              hydratedAny = true;
              if (parsed.reason === 'reloaded') {
                hasReloadedNotice = true;
              }
            }
          }
          if (pruned) {
            persistInterruptedPrompts();
          }
        }
      } catch {
        // Ignore meta read errors on boot
      }

      if (!canRun()) return;
      const summaries = await runAudioBootRecovery({
        store: deps.store,
        docStore: deps.docStore,
        blobStore: deps.blobStore,
        library: deps.library,
        model: deps.model,
        scheduler: deps.scheduler,
        clock: deps.clock,
        ids: deps.ids,
        ...(deps.locks !== undefined ? { locks: deps.locks } : {}),
        signal,
      });

      if (!canRun()) return;

      // 2. For every interrupted recording sealed into an existing notebook (trashed included),
      //    surface a persisted one-time reload notice (R1 / M6).
      let addedNotice = false;
      const nowMs = deps.clock.now();
      for (const summary of summaries) {
        if (!summary.ownerExists || summary.createdNewNotebook) {
          continue;
        }
        const offerPlayOnly = nowMs - summary.lastChunkAtMs > RELOAD_RESUME_MAX_AGE_MS;
        setInterruptedPrompt(summary.notebookId, {
          notebookId: summary.notebookId,
          recordingId: summary.recordingId,
          title: summary.title,
          nextSegmentIndex: summary.nextSegmentIndex,
          priorDurationMs: summary.totalDurationMs,
          reason: 'reloaded',
          lastSavedAtMs: summary.lastChunkAtMs,
          ...(offerPlayOnly ? { offerPlayOnly: true } : {}),
        });
        addedNotice = true;
        hasReloadedNotice = true;
      }

      if (hydratedAny || addedNotice) {
        if (hasReloadedNotice) {
          // Rn4: announce the R1 reload notice politely to screen readers
          deps.announce?.(`${t('audio.reloadedBannerTitle')}. ${t('audio.reloadedBannerBody')}`);
        }
        stateEmitter.emit();
      }
    },

    async dispose() {
      if (disposed) return;
      disposed = true;
      unsubVisibility();
      unsubRate();
      teardownPlayer(false);
      if (activeRec !== null) {
        const rec = activeRec;
        activeRec = null;
        dismissWarningToastOf(rec);
        releaseWakeLockOf(rec);
        try {
          await rec.session.abort();
        } finally {
          rec.releaseWebLock();
          deps.docStore.release(rec.nbDocId);
        }
      }
      await pendingFinalize.catch(() => undefined);
      currentState = { kind: 'idle' };
    },
  };
}
