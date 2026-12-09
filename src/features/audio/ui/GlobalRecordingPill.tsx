import { useSyncExternalStore, type JSX } from 'react';
import type { AudioService } from '../constants';
import styles from './Audio.module.css';
import { RecordingPill } from './RecordingPill';

export interface GlobalRecordingPillProps {
  readonly audio: AudioService;
  readonly notebookTitle?: string | null;
  readonly onNavigateToNotebook?: ((notebookId: string) => void) | undefined;
}

export function GlobalRecordingPill({
  audio,
  notebookTitle = null,
  onNavigateToNotebook,
}: GlobalRecordingPillProps): JSX.Element | null {
  const state = useSyncExternalStore(
    (cb) => audio.subscribe(cb),
    () => audio.state(),
    () => audio.state(),
  );

  if (state.kind !== 'recording' && state.kind !== 'paused') {
    return null;
  }

  return (
    <div className={styles.globalAnchor} data-testid="nen-global-recording-pill">
      <RecordingPill
        audio={audio}
        compact
        recordingNotebookTitle={notebookTitle}
        onNavigateToNotebook={onNavigateToNotebook}
      />
    </div>
  );
}
