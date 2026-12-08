import { useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import type { WritingHand } from '@/ui/overlays';
import type { DockPosition } from '@/ui/toolbar';
import type { AudioService } from '../constants';
import { audioStateOf, subscribeAudio } from '../stateMap';
import styles from './Audio.module.css';
import { AudioPlayerBar } from './AudioPlayerBar';
import { RecordingPill } from './RecordingPill';

export interface AudioEditorOverlayProps {
  readonly engine: Engine;
  readonly audio: AudioService;
  readonly notebookId: string;
  readonly hand: WritingHand;
  readonly dock: DockPosition;
  readonly focusMode: boolean;
  readonly compact?: boolean;
}

export function AudioEditorOverlay({
  engine,
  audio,
  notebookId,
  hand,
  dock,
  focusMode,
  compact = false,
}: AudioEditorOverlayProps): JSX.Element | null {
  const snap = useSyncExternalStore(
    (cb) => subscribeAudio(engine, cb),
    () => audioStateOf(engine),
    () => audioStateOf(engine),
  );
  const state = snap.state;

  const anchorClass = [
    styles.editorAnchor,
    hand === 'left' ? styles.anchorEnd : styles.anchorStart,
    dock === 'bottom' ? styles.anchorTop : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (state.kind === 'recording' || state.kind === 'paused') {
    if (focusMode) {
      // Focus Mode renders FocusRecordingBadge inside `editor.puckAccessory` instead.
      return null;
    }
    return (
      <div className={anchorClass} data-testid="nen-editor-audio-overlay">
        <RecordingPill audio={audio} compact={compact} />
      </div>
    );
  }

  if (
    (state.kind === 'playing' || state.kind === 'pausedPlayback') &&
    state.notebookId === notebookId
  ) {
    return (
      <div className={anchorClass} data-testid="nen-editor-audio-overlay">
        <AudioPlayerBar
          audio={audio}
          notebookId={notebookId}
          state={state}
          recordings={snap.recordings}
          strokeTicks={snap.strokeTicks}
        />
      </div>
    );
  }

  return null;
}
