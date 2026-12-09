/** Thin `React.lazy` wrapper for `app.overlay` (`b8.recordingPillGlobal`); never deep-imports `features/audio`. */
import { lazy, Suspense, useCallback, useSyncExternalStore, type JSX } from 'react';
import { loadAudioUi } from '@/features/audio/boot';
import { formatRoute } from '@/app/router';
import { useServices } from '@/app/services/context';

const Pill = lazy(async () => ({ default: (await loadAudioUi()).GlobalRecordingPill }));

export function GlobalRecordingPillFill(): JSX.Element | null {
  const { audio, library, session } = useServices();
  const show = useSyncExternalStore(
    (cb) => {
      const a = audio.subscribe(cb);
      const b = session.subscribe(cb);
      return () => {
        a();
        b();
      };
    },
    () => {
      const k = audio.state().kind;
      return (k === 'recording' || k === 'paused') && session.currentNotebookId === null;
    },
  );

  const onNavigateToNotebook = useCallback((notebookId: string) => {
    window.location.hash = formatRoute({ kind: 'editor', notebookId });
  }, []);

  if (!show) {
    return null;
  }

  const st = audio.state();
  const notebookTitle =
    st.kind === 'recording' || st.kind === 'paused'
      ? (library.accessor.notebooks.get(st.notebookId)?.title ?? st.title)
      : null;

  return (
    <Suspense fallback={null}>
      <Pill
        audio={audio}
        notebookTitle={notebookTitle}
        onNavigateToNotebook={onNavigateToNotebook}
      />
    </Suspense>
  );
}
