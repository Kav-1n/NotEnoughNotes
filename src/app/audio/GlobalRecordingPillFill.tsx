/** Thin `React.lazy` wrapper for `app.overlay` (`b8.recordingPillGlobal`); never deep-imports `features/audio`. */
import { lazy, Suspense, useSyncExternalStore, type JSX } from 'react';
import { loadAudioUi } from '@/features/audio/boot';
import { useServices } from '@/app/services/context';

const Pill = lazy(async () => ({ default: (await loadAudioUi()).GlobalRecordingPill }));

export function GlobalRecordingPillFill(): JSX.Element | null {
  const { audio, session } = useServices();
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
  return show ? (
    <Suspense fallback={null}>
      <Pill audio={audio} />
    </Suspense>
  ) : null;
}
