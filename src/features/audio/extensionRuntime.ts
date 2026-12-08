import '@/ui/strings/registerEditor';
import type { Action } from '@/engine/actions/types';
import type { EngineExtension, EngineExtensionContext, Unsubscribe } from '@/engine/types';
import { createEmitter } from '@/lib/emitter';
import { t } from '@/ui/strings';
import { SKIP_STEP_MS, type AudioSnapshot } from './constants';
import type { AudioInstallDeps } from './extension';
import type { ReplayController } from './replay';
import { bindEngineAudio, unbindEngineAudio } from './stateMap';

export function mountAudioExtension(
  ctx: EngineExtensionContext,
  deps: AudioInstallDeps,
): EngineExtension {
  const emitter = createEmitter();
  let nbUnsub: Unsubscribe | null = null;
  let boundNb: object | null = null;
  let cachedRecordings = [] as ReturnType<
    NonNullable<ReturnType<typeof ctx.pages.notebook>>['recordings']['list']
  >;
  let recordingsDirty = true;
  let prevActionKey = '';

  function ensureNotebookObserver(): void {
    const nb = ctx.pages.notebook();
    if (nb === boundNb) return;
    nbUnsub?.();
    nbUnsub = null;
    boundNb = nb;
    recordingsDirty = true;
    if (nb !== null) {
      nbUnsub = nb.observe(() => {
        recordingsDirty = true;
        refreshSnapshot();
      });
    }
  }

  let snapshot: AudioSnapshot = {
    notebookId: ctx.notebookId,
    state: deps.audio.state(),
    hasLiveRecordings: false,
    recordings: [],
    strokeTicks: [],
    replayRedrawCount: 0,
    lastReplayRedrawMs: 0,
  };

  let destroyed = false;
  let replay: ReplayController | null = null;
  let replayLoading = false;

  function ensureReplayLoaded(): void {
    const st = deps.audio.state();
    const needsReplay =
      (st.kind === 'playing' || st.kind === 'pausedPlayback') && st.notebookId === ctx.notebookId;
    if (!needsReplay || replay !== null || replayLoading || destroyed) return;
    replayLoading = true;
    void import('./replay')
      .then(({ createReplayController }) => {
        if (destroyed) return;
        replay = createReplayController(
          ctx,
          deps.audio,
          () => {
            refreshSnapshot();
          },
          deps.replayHost,
        );
        refreshSnapshot();
      })
      .catch(() => {
        replayLoading = false;
      });
  }

  function computeSnapshot(): AudioSnapshot {
    ensureNotebookObserver();
    ensureReplayLoaded();
    if (recordingsDirty) {
      const nb = ctx.pages.notebook();
      cachedRecordings = nb ? nb.recordings.list() : [];
      recordingsDirty = false;
    }
    const recordings = cachedRecordings;
    const hasLiveRecordings = recordings.length > 0;
    const st = deps.audio.state();
    return {
      notebookId: ctx.notebookId,
      state: st,
      hasLiveRecordings,
      recordings,
      strokeTicks: replay?.strokeTicks() ?? [],
      replayRedrawCount: replay?.redrawCount() ?? 0,
      lastReplayRedrawMs: replay?.lastRedrawMs() ?? 0,
    };
  }

  function refreshSnapshot(): void {
    const next = computeSnapshot();
    snapshot = next;
    const nextActionKey = `${next.state.kind}|${next.state.kind === 'playing' || next.state.kind === 'pausedPlayback' ? next.state.notebookId : ''}|${String(next.hasLiveRecordings)}`;
    if (nextActionKey !== prevActionKey) {
      prevActionKey = nextActionKey;
      ctx.actions.changed();
    }
    emitter.emit();
  }

  snapshot = computeSnapshot();
  prevActionKey = `${snapshot.state.kind}|${snapshot.state.kind === 'playing' || snapshot.state.kind === 'pausedPlayback' ? snapshot.state.notebookId : ''}|${String(snapshot.hasLiveRecordings)}`;

  bindEngineAudio(ctx.engine, {
    getSnapshot: () => snapshot,
    subscribe: (cb) => emitter.subscribe(cb),
  });

  const unsubAudio = deps.audio.subscribe(() => {
    refreshSnapshot();
  });
  const unsubPages = ctx.pages.subscribe(() => {
    refreshSnapshot();
  });
  const unsubStatus =
    typeof ctx.engine.subscribe === 'function'
      ? ctx.engine.subscribe('status', () => {
          ctx.actions.changed();
        })
      : () => undefined;

  const readOnly = (): boolean => ctx.engine.getSnapshot('status').readOnly;
  const isRecordingActive = (): boolean => {
    const k = deps.audio.state().kind;
    return k === 'recording' || k === 'paused';
  };
  const isPlayerActiveHere = (): boolean => {
    const st = deps.audio.state();
    return (
      (st.kind === 'playing' || st.kind === 'pausedPlayback') && st.notebookId === ctx.notebookId
    );
  };

  const actions: Action<never>[] = [
    {
      id: 'audio.recordToggle',
      title: t('editor.recordAudio'),
      group: 'tools',
      icon: 'mic',
      enabled: () => !readOnly(),
      checked: isRecordingActive,
      run: () => {
        if (isRecordingActive()) {
          void deps.audio.stop();
        } else {
          void deps.audio.record(ctx.notebookId);
        }
      },
    },
    {
      id: 'audio.pauseResume',
      title: t('audio.pause'),
      group: 'tools',
      icon: 'pause',
      enabled: isRecordingActive,
      run: () => {
        const k = deps.audio.state().kind;
        if (k === 'recording') {
          deps.audio.pause();
        } else if (k === 'paused') {
          deps.audio.resume();
        }
      },
    },
    {
      id: 'audio.stop',
      title: t('audio.stop'),
      group: 'tools',
      icon: 'square',
      enabled: isRecordingActive,
      run: () => {
        void deps.audio.stop();
      },
    },
    {
      id: 'audio.openPlayer',
      title: t('audio.recordings'),
      group: 'view',
      icon: 'audio-lines',
      enabled: () => !isRecordingActive() && snapshot.hasLiveRecordings,
      run: () => {
        deps.audio.openPlayer(ctx.notebookId);
      },
    },
    {
      id: 'audio.playPause',
      title: t('audio.play'),
      group: 'view',
      icon: 'play',
      enabled: isPlayerActiveHere,
      run: () => {
        const st = deps.audio.state();
        if (st.kind === 'playing' && st.notebookId === ctx.notebookId) {
          deps.audio.pausePlayback();
        } else if (st.kind === 'pausedPlayback' && st.notebookId === ctx.notebookId) {
          void deps.audio.play(st.notebookId, st.recordingId);
        }
      },
    },
    {
      id: 'audio.skipBack',
      title: t('audio.skipBack'),
      group: 'view',
      icon: 'skip-back',
      enabled: isPlayerActiveHere,
      run: () => {
        const st = deps.audio.state();
        if (
          (st.kind === 'playing' || st.kind === 'pausedPlayback') &&
          st.notebookId === ctx.notebookId
        ) {
          deps.audio.seek(Math.max(0, st.positionMs - SKIP_STEP_MS));
        }
      },
    },
    {
      id: 'audio.skipForward',
      title: t('audio.skipForward'),
      group: 'view',
      icon: 'skip-forward',
      enabled: isPlayerActiveHere,
      run: () => {
        const st = deps.audio.state();
        if (
          (st.kind === 'playing' || st.kind === 'pausedPlayback') &&
          st.notebookId === ctx.notebookId
        ) {
          deps.audio.seek(Math.min(st.durationMs, st.positionMs + SKIP_STEP_MS));
        }
      },
    },
  ];

  const unregActions = actions.map((a) => ctx.actions.register(a));
  ctx.actions.changed();

  return {
    destroy(): void {
      destroyed = true;
      for (const off of unregActions) off();
      unsubAudio();
      unsubPages();
      unsubStatus();
      nbUnsub?.();
      nbUnsub = null;
      replay?.destroy();
      replay = null;
      unbindEngineAudio(ctx.engine);
      emitter.clear();
      ctx.actions.changed();
    },
  };
}
