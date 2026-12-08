/** Thin `React.lazy` wrappers around B8's editor UI; never deep-imports `features/audio`. */
import { lazy, Suspense, useSyncExternalStore, type JSX } from 'react';
import { parseToolbarPrefs } from '@/engine/tools/prefs';
import { loadAudioUi } from '@/features/audio';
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
  const audioState = useSyncExternalStore(
    (cb) => services.audio.subscribe(cb),
    () => services.audio.state(),
    () => services.audio.state(),
  );

  const shouldRender =
    audioState.kind === 'recording' ||
    audioState.kind === 'paused' ||
    ((audioState.kind === 'playing' || audioState.kind === 'pausedPlayback') &&
      audioState.notebookId === notebookId);

  if (!shouldRender) {
    return null;
  }

  const toolbarPrefs = parseToolbarPrefs(services.prefs.accessor.get('toolbar'));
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
      />
    </Suspense>
  );
}

export function ResumeBannerFill({ notebookId }: SlotMap['editor.banner']): JSX.Element | null {
  const services = useServices();
  const prompt = useSyncExternalStore(
    (cb) => services.audio.subscribe(cb),
    () => services.audio.interruptedFor(notebookId),
    () => services.audio.interruptedFor(notebookId),
  );

  if (prompt === null) {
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
