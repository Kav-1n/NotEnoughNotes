import { useSyncExternalStore, type JSX } from 'react';
import type { AudioService } from '../constants';
import styles from './Audio.module.css';
import { RecordingPill } from './RecordingPill';

export interface GlobalRecordingPillProps {
  readonly audio: AudioService;
}

export function GlobalRecordingPill({ audio }: GlobalRecordingPillProps): JSX.Element | null {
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
      <RecordingPill audio={audio} compact />
    </div>
  );
}
