/** Thin `React.lazy` wrapper for `app.overlay` (`b8.recordingPillGlobal`); never deep-imports `features/audio`. */
import { lazy, Suspense, useSyncExternalStore, type JSX } from 'react';
import { loadAudioUi } from '@/features/audio';
import { useServices } from '@/app/services/context';

const LazyGlobalPill = lazy(async () => ({
  default: (await loadAudioUi()).GlobalRecordingPill,
}));

export function GlobalRecordingPillFill(): JSX.Element | null {
  const s = useServices();
  const show = useSyncExternalStore(
    (cb) => {
      const a = s.audio.subscribe(cb);
      const b = s.session.subscribe(cb);
      return () => {
        a();
        b();
      };
    },
    () => {
      const k = s.audio.state().kind;
      return (k === 'recording' || k === 'paused') && s.session.currentNotebookId === null;
    },
    () => false,
  );
  return show ? (
    <Suspense fallback={null}>
      <LazyGlobalPill audio={s.audio} />
    </Suspense>
  ) : null;
}
