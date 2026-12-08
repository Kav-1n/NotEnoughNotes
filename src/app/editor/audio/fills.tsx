/** Thin `React.lazy` wrappers around B8's editor UI; never deep-imports `features/audio`. */
import { lazy, Suspense, useCallback, useMemo, useSyncExternalStore, type JSX } from 'react';
import { parseToolbarPrefs } from '@/engine/tools/prefs';
import { audioStateOf, loadAudioUi, subscribeAudio } from '@/features/audio';
import { formatRoute } from '@/app/router';
import { useServices } from '@/app/services/context';
import type { SlotMap } from '@/app/slots';
import { useToolsUiStore } from '../tools';

const LazyAudioEditorOverlay = lazy(async () => ({
  default: (await loadAudioUi()).AudioEditorOverlay,
}));

const LazyResumeRecordingBanner = lazy(async () => ({
  default: (await loadAudioUi()).ResumeRecordingBanner,
}));

const LazyFocusRecordingBadge = lazy(async () => ({
  default: (await loadAudioUi()).FocusRecordingBadge,
}));

export function AudioOverlayFill({
  engine,
  notebookId,
  widthClass,
  hand,
}: SlotMap['editor.overlay']): JSX.Element | null {
  const services = useServices();
  const focusMode = useToolsUiStore((s) => s.focusMode);
  const audioSnap = useSyncExternalStore(
    (cb) => subscribeAudio(engine, cb),
    () => audioStateOf(engine),
    () => audioStateOf(engine),
  );
  const audioState = audioSnap.state;

  // R5: hide Recordings pill when Zoom Box (or another bottom panel) is active
  const zoomBoxOpen = useSyncExternalStore(
    (cb) => services.actions.subscribe(cb),
    () =>
      services.actions.get('zoomBox.toggle')?.checked?.({ screen: 'editor', source: 'toolbar' }) ===
      true,
    () => false,
  );

  // n7: memoise parseToolbarPrefs on the raw prefs value instead of re-parsing on every render
  const rawToolbarPrefs = useSyncExternalStore(
    (cb) => services.prefs.accessor.observe(cb),
    () => services.prefs.accessor.get('toolbar'),
    () => services.prefs.accessor.get('toolbar'),
  );
  const toolbarPrefs = useMemo(() => parseToolbarPrefs(rawToolbarPrefs), [rawToolbarPrefs]);

  const onNavigateToNotebook = useCallback((targetNotebookId: string) => {
    window.location.hash = formatRoute({ kind: 'editor', notebookId: targetNotebookId });
  }, []);

  const shouldRender =
    audioState.kind === 'recording' ||
    audioState.kind === 'paused' ||
    ((audioState.kind === 'playing' || audioState.kind === 'pausedPlayback') &&
      audioState.notebookId === notebookId) ||
    (audioState.kind === 'idle' && audioSnap.hasLiveRecordings && !focusMode && !zoomBoxOpen);

  if (!shouldRender) {
    return null;
  }

  const recordingNotebookTitle =
    audioState.kind === 'recording' || audioState.kind === 'paused'
      ? (services.library.accessor.notebooks.get(audioState.notebookId)?.title ?? audioState.title)
      : null;

  const compact = widthClass === 'compact';

  return (
    <Suspense fallback={null}>
      <LazyAudioEditorOverlay
        engine={engine}
        audio={services.audio}
        notebookId={notebookId}
        hand={hand}
        dock={toolbarPrefs.dock}
        focusMode={focusMode}
        compact={compact}
        bottomPanelActive={zoomBoxOpen}
        recordingNotebookTitle={recordingNotebookTitle}
        onNavigateToNotebook={onNavigateToNotebook}
      />
    </Suspense>
  );
}

export function ResumeBannerFill({ notebookId }: SlotMap['editor.banner']): JSX.Element | null {
  const services = useServices();
  const hasBanner = useSyncExternalStore(
    (cb) => services.audio.subscribe(cb),
    () =>
      services.audio.interruptedFor(notebookId) !== null ||
      (services.audio.startErrorFor?.(notebookId) ?? null) !== null,
    () => false,
  );

  if (!hasBanner) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <LazyResumeRecordingBanner audio={services.audio} notebookId={notebookId} />
    </Suspense>
  );
}

export function FocusPuckBadgeFill(_props: SlotMap['editor.puckAccessory']): JSX.Element | null {
  const services = useServices();
  const audioState = useSyncExternalStore(
    (cb) => services.audio.subscribe(cb),
    () => services.audio.state(),
    () => services.audio.state(),
  );

  if (audioState.kind !== 'recording' && audioState.kind !== 'paused') {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <LazyFocusRecordingBadge audio={services.audio} />
    </Suspense>
  );
}
