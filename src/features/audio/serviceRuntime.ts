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
  formatAudioDuration,
  SAVED_TOAST_DURATION_MS,
  WEB_LOCK_PREFIX,
  ZERO_LEVELS,
  type AudioSaveProblem,
  type AudioService,
  type AudioServiceDeps,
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
  playerDiagnostics(): {
    readonly liveElementCount: number;
    readonly lastTransitionGapMs: number;
  } | null;
  runBootRecovery(signal: AbortSignal): Promise<void>;
  dispose(): Promise<void>;
}

const isValidPlaybackRate = (v: unknown): v is PlaybackRate =>
  v === 0.5 || v === 0.75 || v === 1 || v === 1.25 || v === 1.5 || v === 2;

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
  const isDisposedNow = (): boolean => disposed;
  const hasActiveRecNow = (): boolean => activeRec !== null;
  const isActivePlayerHandle = (h: ActivePlaybackHandle): boolean => activePlayer === h;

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
    const totalMs = Math.max(rec.priorDurationMs, Math.round(rec.session.totalOffsetMs()));

    interruptedByNotebook.set(rec.notebookId, {
      notebookId: rec.notebookId,
      recordingId: rec.recordingId,
      title: rec.title,
      nextSegmentIndex: rec.segmentIndex + 1,
      priorDurationMs: totalMs,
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
            params: { duration: formatAudioDuration(totalMs) },
            tone: 'info',
            icon: 'mic-off',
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
      let stream;
      try {
        stream = await capture.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
      } catch {
        if (!isDisposedNow()) {
          deps.showToast?.({
            key: 'audio.micPermissionDenied',
            tone: 'warning',
            icon: 'mic-off',
          });
        }
        return;
      }

      if (isDisposedNow()) {
        for (const tr of stream.getTracks()) tr.stop();
        return;
      }

      interruptedByNotebook.delete(notebookId);

      const nbDocId = notebookDocId(notebookId);
      const nbDoc = await deps.docStore.open(nbDocId);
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

      if (resumePrompt !== null) {
        recordingId = resumePrompt.recordingId;
        const existing = nbAcc.recordings.get(recordingId);
        title = existing?.title ?? resumePrompt.title;
        if (existing === null) {
          nbAcc.recordings.create({ id: recordingId, title }, AUDIO_ORIGIN);
        }
        segmentIndex = Math.max(resumePrompt.nextSegmentIndex, existing?.segments.length ?? 0);
        const storedDuration =
          existing?.segments.reduce((acc, s) => Math.max(acc, s.startMs + s.durationMs), 0) ?? 0;
        priorDurationMs = Math.max(resumePrompt.priorDurationMs, storedDuration);
      } else {
        recordingId = deps.ids.newId();
        const index = nbAcc.recordings.list({ includeTrashed: true }).length + 1;
        title = t('audio.defaultTitle', { index });
        nbAcc.recordings.create({ id: recordingId, title }, AUDIO_ORIGIN);
        segmentIndex = 0;
        priorDurationMs = 0;
      }

      const [releaseWebLock, releaseWakeLock] = await Promise.all([
        acquireRecordingWebLock(locks, recordingId),
        deps.bridge.acquireWakeLock('recording').catch(() => () => undefined),
      ]);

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
        onWriteProblemChange: (problem) => {
          if (disposed || handleRef === null || activeRec !== handleRef) return;
          handleRef.savingProblem = problem;
          dismissWarningToastOf(handleRef);
          if (problem !== null) {
            const dismiss = deps.showToast?.({
              key: problem === 'quota' ? 'audio.saveWarningQuota' : 'audio.saveWarningError',
              tone: 'warning',
              durationMs: 0,
            });
            handleRef.dismissWarningToast = dismiss ?? null;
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
    } finally {
      startingRecord = false;
    }
  }

  async function stopActiveRecording(reason: 'manual' | 'cap'): Promise<void> {
    if (disposed || activeRec === null) {
      return;
    }
    const rec = activeRec;
    activeRec = null;
    dismissWarningToastOf(rec);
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
      return interruptedByNotebook.get(notebookId) ?? null;
    },

    dismissInterrupted(notebookId) {
      if (interruptedByNotebook.delete(notebookId)) {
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
      await runAudioBootRecovery({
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
