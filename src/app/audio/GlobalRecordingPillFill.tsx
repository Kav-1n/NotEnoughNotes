/** Thin `React.lazy` wrapper for `app.overlay` (`b8.recordingPillGlobal`); never deep-imports `features/audio`. */
import { lazy, Suspense, useSyncExternalStore, type JSX } from 'react';
import { loadAudioUi } from '@/features/audio/boot';
import { useServices } from '@/app/services/context';

const LazyGlobalPill = lazy(async () => ({
  default: (await loadAudioUi()).GlobalRecordingPill,
}));

export function GlobalRecordingPillFill(): JSX.Element | null {
  const s = useServices() as {
    readonly audio?: {
      subscribe: (cb: () => void) => () => void;
      state: () => { readonly kind: string };
    };
    readonly session?: {
      subscribe: (cb: () => void) => () => void;
      readonly currentNotebookId: string | null;
    };
  };
  const audio = s.audio;
  const session = s.session;
  const show = useSyncExternalStore(
    (cb) => {
      if (!audio || !session) return () => undefined;
      const a = audio.subscribe(cb);
      const b = session.subscribe(cb);
      return () => {
        a();
        b();
      };
    },
    () => {
      if (!audio || !session) return false;
      const k = audio.state().kind;
      return (k === 'recording' || k === 'paused') && session.currentNotebookId === null;
    },
    () => false,
  );
  const fullServices = useServices();
  return show && audio ? (
    <Suspense fallback={null}>
      <LazyGlobalPill audio={fullServices.audio} />
    </Suspense>
  ) : null;
}
