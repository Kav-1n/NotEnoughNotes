import {
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import { formatAudioDuration, type AudioService } from '../constants';
import styles from './Audio.module.css';

export interface FocusRecordingBadgeProps {
  readonly audio: AudioService;
}

export function FocusRecordingBadge({ audio }: FocusRecordingBadgeProps): JSX.Element | null {
  const state = useSyncExternalStore(
    (cb) => audio.subscribe(cb),
    () => audio.state(),
    () => audio.state(),
  );
  const [expanded, setExpanded] = useState(false);
  const blockedTouchRef = useRef(false);

  if (state.kind !== 'recording' && state.kind !== 'paused') {
    return null;
  }

  const isPaused = state.kind === 'paused';
  const durationStr = formatAudioDuration(state.elapsedMs);
  const triggerLabel = isPaused
    ? t('audio.focusBadgePausedLabel', { duration: durationStr })
    : t('audio.focusBadgeRecordingLabel', { duration: durationStr });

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
      className={[styles.glassSurface, styles.focusBadgeGroup, 'nen-palm-guarded']
        .filter(Boolean)
        .join(' ')}
      data-testid="nen-focus-recording-badge"
    >
      <button
        type="button"
        className={styles.focusBadgeTrigger}
        aria-expanded={expanded}
        aria-label={triggerLabel}
        data-testid="nen-focus-recording-toggle"
        onPointerDown={onPointerDownGuard}
        onClick={(ev) => {
          if (guardClick(ev)) return;
          setExpanded((prev) => !prev);
        }}
      >
        <span
          aria-hidden="true"
          className={[styles.statusDot, isPaused ? styles.statusDotPaused : '']
            .filter(Boolean)
            .join(' ')}
        />
        {isPaused ? (
          <span className={styles.captionStatePaused} aria-hidden="true">
            {t('audio.paused')}
          </span>
        ) : null}
        <bdi>{durationStr}</bdi>
      </button>

      {expanded ? (
        <>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={isPaused ? t('audio.resume') : t('audio.pause')}
            data-testid="nen-focus-recording-pause-resume"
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
            data-testid="nen-focus-recording-stop"
            onPointerDown={onPointerDownGuard}
            onClick={(ev) => {
              if (guardClick(ev)) return;
              setExpanded(false);
              void audio.stop();
            }}
          >
            <Icon name="square" />
          </button>
        </>
      ) : null}
    </section>
  );
}
