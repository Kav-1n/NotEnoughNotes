import { useRef, useSyncExternalStore, type JSX, type MouseEvent, type PointerEvent } from 'react';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import { formatAudioDuration, type AudioService } from '../constants';
import styles from './Audio.module.css';

export interface RecordingPillProps {
  readonly audio: AudioService;
  readonly compact?: boolean;
  /** Open notebook id when rendered inside an editor; omitted/null outside the editor. */
  readonly currentNotebookId?: string | null;
  /** Title of the notebook currently being recorded (for m2/m8 cross-notebook & global navigation). */
  readonly recordingNotebookTitle?: string | null;
  /** Navigates back to the recording's notebook (m2, m8). */
  readonly onNavigateToNotebook?: ((notebookId: string) => void) | undefined;
}

export function RecordingPill({
  audio,
  compact = false,
  currentNotebookId = null,
  recordingNotebookTitle = null,
  onNavigateToNotebook,
}: RecordingPillProps): JSX.Element | null {
  const state = useSyncExternalStore(
    (cb) => audio.subscribe(cb),
    () => audio.state(),
    () => audio.state(),
  );
  const blockedTouchRef = useRef(false);

  if (state.kind !== 'recording' && state.kind !== 'paused') {
    return null;
  }

  const isPaused = state.kind === 'paused';
  const hasSavingProblem = Boolean(state.savingProblem);
  const inOtherNotebook = currentNotebookId !== null && state.notebookId !== currentNotebookId;
  const levels = audio.levels();

  const onPointerDownGuard = (ev: PointerEvent<HTMLButtonElement>): void => {
    blockedTouchRef.current = isTouchBlockedByPalmGuard(ev);
    if (blockedTouchRef.current) {
      ev.preventDefault();
    }
  };

  const guardClick = (ev: MouseEvent<HTMLButtonElement>): boolean => {
    const blocked = blockedTouchRef.current || isTouchBlockedByPalmGuard(ev);
    blockedTouchRef.current = false;
    if (blocked) {
      ev.preventDefault();
      return true;
    }
    return false;
  };

  const statusContent = (
    <>
      <span
        aria-hidden="true"
        className={[styles.statusDot, isPaused || hasSavingProblem ? styles.statusDotPaused : '']
          .filter(Boolean)
          .join(' ')}
      />
      <span className={styles.timerText} data-testid="nen-recording-timer">
        <bdi>{formatAudioDuration(state.elapsedMs)}</bdi>
      </span>
    </>
  );

  const showGlobalBackBtn =
    compact &&
    currentNotebookId === null &&
    Boolean(onNavigateToNotebook && recordingNotebookTitle);

  return (
    <section
      role="region"
      aria-label={t('audio.controlsLabel')}
      className={[
        styles.glassSurface,
        styles.recordingPill,
        compact ? styles.recordingPillCompact : '',
        'nen-palm-guarded',
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid="nen-recording-pill"
    >
      <div className={styles.statusCluster}>{statusContent}</div>

      {showGlobalBackBtn && onNavigateToNotebook && recordingNotebookTitle ? (
        <button
          type="button"
          className={styles.notebookLinkBtn}
          aria-label={t('audio.backToNotebook', { title: recordingNotebookTitle })}
          data-testid="nen-recording-back-to-notebook"
          onPointerDown={onPointerDownGuard}
          onClick={(ev) => {
            if (guardClick(ev)) return;
            onNavigateToNotebook(state.notebookId);
          }}
        >
          <span className={styles.notebookLinkText}>{recordingNotebookTitle}</span>
        </button>
      ) : null}

      {!compact ? (
        <div className={styles.waveformLive} aria-hidden="true">
          {levels.map((lvl, idx) => {
            const barPx = isPaused ? 4 : Math.round(4 + Math.max(0, Math.min(1, lvl)) * 12);
            return (
              <span
                key={idx}
                className={styles.waveformLiveBar}
                style={{ blockSize: `${String(barPx)}px` }}
              />
            );
          })}
        </div>
      ) : null}

      {hasSavingProblem ? (
        <div
          className={[styles.captionWrap, styles.captionWrapProblem].join(' ')}
          data-testid="nen-recording-not-saving"
        >
          <span className={[styles.captionState, styles.captionStatePaused].join(' ')}>
            {t('audio.notSavingCaption')}
          </span>
        </div>
      ) : isPaused ? (
        /* m2 & m3: always show "Paused" at every width and never show the linking-ink caption while paused */
        <div
          className={[styles.captionWrap, styles.captionWrapPaused].join(' ')}
          data-testid="nen-recording-paused-label"
        >
          <span className={[styles.captionState, styles.captionStatePaused].join(' ')}>
            {t('audio.paused')}
          </span>
        </div>
      ) : !compact && inOtherNotebook && recordingNotebookTitle && onNavigateToNotebook ? (
        /* m2: in another notebook, name the recording's notebook and link back instead of claiming ink is linked */
        <button
          type="button"
          className={styles.notebookLinkBtn}
          aria-label={`${t('audio.recordingInNotebook', { title: recordingNotebookTitle })}, ${t('audio.backToNotebook', { title: recordingNotebookTitle })}`}
          data-testid="nen-recording-other-notebook"
          onPointerDown={onPointerDownGuard}
          onClick={(ev) => {
            if (guardClick(ev)) return;
            onNavigateToNotebook(state.notebookId);
          }}
        >
          <span className={styles.notebookLinkText}>
            {t('audio.recordingInNotebook', { title: recordingNotebookTitle })}
          </span>
        </button>
      ) : !compact && !inOtherNotebook ? (
        <div className={styles.captionWrap}>
          <span className={styles.captionState}>{t('audio.recording')}</span>
          <span className={styles.captionHint}>{t('audio.linkingInk')}</span>
        </div>
      ) : null}

      <div className={styles.pillActions}>
        <button
          type="button"
          className={styles.iconBtn}
          aria-label={isPaused ? t('audio.resume') : t('audio.pause')}
          data-testid="nen-recording-pause-resume"
          onPointerDown={onPointerDownGuard}
          onClick={(ev) => {
            if (guardClick(ev)) return;
            if (isPaused) {
              audio.resume();
            } else {
              audio.pause();
            }
          }}
        >
          <Icon name={isPaused ? 'play' : 'pause'} />
        </button>

        <button
          type="button"
          className={[styles.iconBtn, styles.iconBtnStop].join(' ')}
          aria-label={t('audio.stop')}
          data-testid="nen-recording-stop"
          onPointerDown={onPointerDownGuard}
          onClick={(ev) => {
            if (guardClick(ev)) return;
            void audio.stop();
          }}
        >
          <Icon name="square" />
        </button>
      </div>
    </section>
  );
}
