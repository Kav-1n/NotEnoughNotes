import { useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import type { WritingHand } from '@/ui/overlays';
import { t } from '@/ui/strings';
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
  /** True when another bottom-edge panel (e.g. Zoom Box) is open so Recordings pill hides (R5). */
  readonly bottomPanelActive?: boolean;
  /** Title of the notebook currently being recorded (m2). */
  readonly recordingNotebookTitle?: string | null;
  /** Navigates back to the recording's notebook (m2). */
  readonly onNavigateToNotebook?: ((notebookId: string) => void) | undefined;
}

export function AudioEditorOverlay({
  engine,
  audio,
  notebookId,
  hand,
  dock,
  focusMode,
  compact = false,
  bottomPanelActive = false,
  recordingNotebookTitle = null,
  onNavigateToNotebook,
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
        <RecordingPill
          audio={audio}
          compact={compact}
          currentNotebookId={notebookId}
          recordingNotebookTitle={recordingNotebookTitle}
          onNavigateToNotebook={onNavigateToNotebook}
        />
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

  // R5: Recordings pill in bottom-start corner above page pill when notebook has >= 1 live recording
  if (state.kind === 'idle' && snap.hasLiveRecordings && !focusMode && !bottomPanelActive) {
    const count = snap.recordings.length;
    return (
      <div className={anchorClass} data-testid="nen-editor-audio-overlay">
        <button
          type="button"
          className={[styles.glassSurface, styles.recordingsPill, 'nen-palm-guarded'].join(' ')}
          aria-label={t('audio.recordingsPillLabel', { count })}
          data-testid="nen-recordings-pill"
          onClick={(ev) => {
            if (isTouchBlockedByPalmGuard(ev)) {
              ev.preventDefault();
              return;
            }
            audio.openPlayer(notebookId);
          }}
        >
          <Icon name="audio-lines" size="sm" />
          <span className={styles.recordingsPillLabel}>{t('audio.recordings')}</span>
          <span className={styles.recordingsPillCount} aria-hidden="true">
            <bdi>{count}</bdi>
          </span>
        </button>
      </div>
    );
  }

  return null;
}
