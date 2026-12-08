import { useRef, useSyncExternalStore, type JSX, type MouseEvent, type PointerEvent } from 'react';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import { formatAudioDuration, type AudioService } from '../constants';
import styles from './Audio.module.css';

export interface RecordingPillProps {
  readonly audio: AudioService;
  readonly compact?: boolean;
}

export function RecordingPill({ audio, compact = false }: RecordingPillProps): JSX.Element | null {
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
      <div className={styles.statusCluster}>
        <span
          aria-hidden="true"
          className={[styles.statusDot, isPaused || hasSavingProblem ? styles.statusDotPaused : '']
            .filter(Boolean)
            .join(' ')}
        />
        <span className={styles.timerText} data-testid="nen-recording-timer">
          <bdi>{formatAudioDuration(state.elapsedMs)}</bdi>
        </span>
      </div>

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
      ) : !compact ? (
        <div className={styles.captionWrap}>
          <span
            className={[styles.captionState, isPaused ? styles.captionStatePaused : '']
              .filter(Boolean)
              .join(' ')}
          >
            {isPaused ? t('audio.paused') : t('audio.recording')}
          </span>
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
