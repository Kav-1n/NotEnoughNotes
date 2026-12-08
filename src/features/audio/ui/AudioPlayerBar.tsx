import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import type { RecordingEntry } from '@/model';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { Dialog } from '@/ui/overlays';
import { TextField } from '@/ui/primitives';
import { t } from '@/ui/strings';
import {
  buildSegmentTimeline,
  buildWaveformBars,
  formatAudioDuration,
  nextPlaybackRate,
  SCRUB_ARROW_STEP_MS,
  SCRUB_SHIFT_ARROW_STEP_MS,
  SKIP_STEP_MS,
  type AudioService,
  type AudioState,
} from '../constants';
import styles from './Audio.module.css';

export interface AudioPlayerBarProps {
  readonly audio: AudioService;
  readonly notebookId: string;
  readonly state: Extract<AudioState, { readonly kind: 'playing' | 'pausedPlayback' }>;
  readonly recordings: readonly RecordingEntry[];
  readonly strokeTicks: readonly number[];
}

const DEFAULT_FLAT_BARS: readonly number[] = Array.from({ length: 36 }, (_, i) =>
  i % 3 === 0 ? 0.35 : 0.22,
);

export function AudioPlayerBar({
  audio,
  notebookId,
  state,
  recordings,
  strokeTicks,
}: AudioPlayerBarProps): JSX.Element {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);

  const selectorWrapRef = useRef<HTMLDivElement>(null);
  const scrubberRef = useRef<HTMLDivElement>(null);
  const draggingPointerRef = useRef<number | null>(null);
  const blockedTouchRef = useRef(false);

  const isPlaying = state.kind === 'playing';
  const activeEntry = useMemo(
    () => recordings.find((r) => r.id === state.recordingId) ?? null,
    [recordings, state.recordingId],
  );
  const waveBars = useMemo(
    () => buildWaveformBars(activeEntry?.segments ?? [], 36) ?? DEFAULT_FLAT_BARS,
    [activeEntry?.segments],
  );

  useEffect(() => {
    if (!menuOpen) return;
    const onDocDown = (ev: Event): void => {
      const target = ev.target as Node | null;
      if (target && selectorWrapRef.current && !selectorWrapRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    const onKey = (ev: globalThis.KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const onPointerDownGuard = (ev: PointerEvent<HTMLElement>): boolean => {
    blockedTouchRef.current = isTouchBlockedByPalmGuard(ev);
    if (blockedTouchRef.current) {
      ev.preventDefault();
      return true;
    }
    return false;
  };

  const guardClick = (ev: MouseEvent<HTMLElement>): boolean => {
    const blocked = blockedTouchRef.current || isTouchBlockedByPalmGuard(ev);
    blockedTouchRef.current = false;
    if (blocked) {
      ev.preventDefault();
      return true;
    }
    return false;
  };

  const seekFromClientX = (clientX: number): void => {
    const el = scrubberRef.current;
    if (!el || state.durationMs <= 0) return;
    const rect = el.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / width));
    audio.seek(Math.round(ratio * state.durationMs));
  };

  const handleScrubberKeyDown = (ev: KeyboardEvent<HTMLDivElement>): void => {
    const maxMs = Math.max(0, state.durationMs);
    let nextMs: number | null = null;
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
      const step = ev.shiftKey ? SCRUB_SHIFT_ARROW_STEP_MS : SCRUB_ARROW_STEP_MS;
      nextMs = Math.max(0, state.positionMs - step);
    } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') {
      const step = ev.shiftKey ? SCRUB_SHIFT_ARROW_STEP_MS : SCRUB_ARROW_STEP_MS;
      nextMs = Math.min(maxMs, state.positionMs + step);
    } else if (ev.key === 'PageDown') {
      nextMs = Math.max(0, state.positionMs - SCRUB_SHIFT_ARROW_STEP_MS);
    } else if (ev.key === 'PageUp') {
      nextMs = Math.min(maxMs, state.positionMs + SCRUB_SHIFT_ARROW_STEP_MS);
    } else if (ev.key === 'Home') {
      nextMs = 0;
    } else if (ev.key === 'End') {
      nextMs = maxMs;
    }
    if (nextMs !== null) {
      ev.preventDefault();
      audio.seek(nextMs);
    }
  };

  const progressRatio =
    state.durationMs > 0 ? Math.max(0, Math.min(1, state.positionMs / state.durationMs)) : 0;
  const positionStr = formatAudioDuration(state.positionMs);
  const durationStr = formatAudioDuration(state.durationMs);

  return (
    <section
      role="region"
      aria-label={t('audio.playerLabel')}
      className={[styles.playerStack, 'nen-palm-guarded'].join(' ')}
      data-testid="nen-audio-player"
    >
      <div
        className={[styles.glassSurface, styles.tapHintPill].join(' ')}
        data-testid="nen-audio-tap-hint"
      >
        {t('audio.tapInkHint')}
      </div>

      <div className={[styles.glassSurface, styles.playerBar].join(' ')}>
        <div ref={selectorWrapRef} className={styles.selectorWrap}>
          <button
            type="button"
            className={styles.selectorBtn}
            aria-expanded={menuOpen}
            data-testid="nen-audio-selector"
            onPointerDown={onPointerDownGuard}
            onClick={(ev) => {
              if (guardClick(ev)) return;
              setMenuOpen((prev) => !prev);
            }}
          >
            <span className={styles.selectorText}>
              <bdi>{`${state.title} · ${durationStr}`}</bdi>
            </span>
            <Icon name="chevron-down" size="sm" />
          </button>

          {menuOpen ? (
            <div
              className={[styles.glassSurface, styles.selectorMenu].join(' ')}
              data-testid="nen-audio-selector-menu"
            >
              {recordings.map((rec) => {
                const recDur = buildSegmentTimeline(rec.segments).totalDurationMs;
                const active = rec.id === state.recordingId;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    className={[
                      styles.selectorMenuItem,
                      active ? styles.selectorMenuItemActive : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    data-testid={`nen-audio-select-${rec.id}`}
                    onClick={() => {
                      setMenuOpen(false);
                      if (rec.id !== state.recordingId) {
                        audio.openPlayer(notebookId, rec.id);
                      }
                    }}
                  >
                    <span className={styles.selectorText}>
                      <bdi>{`${rec.title} · ${formatAudioDuration(recDur)}`}</bdi>
                    </span>
                    {active ? <Icon name="check" size="sm" /> : null}
                  </button>
                );
              })}

              <div className={styles.selectorDivider} aria-hidden="true" />

              <button
                type="button"
                className={styles.selectorMenuItem}
                data-testid="nen-audio-rename-open"
                onClick={() => {
                  setMenuOpen(false);
                  setRenameDraft(state.title);
                  setRenameOpen(true);
                }}
              >
                <span>{t('audio.renameRecording')}</span>
                <Icon name="pencil" size="sm" />
              </button>

              <button
                type="button"
                className={[styles.selectorMenuItem, styles.selectorMenuItemDanger].join(' ')}
                data-testid="nen-audio-delete-open"
                onClick={() => {
                  setMenuOpen(false);
                  setDeleteOpen(true);
                }}
              >
                <span>{t('audio.deleteRecording')}</span>
                <Icon name="trash" size="sm" />
              </button>
            </div>
          ) : null}
        </div>

        <div className={styles.transportRow}>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={t('audio.skipBack')}
            data-testid="nen-audio-skip-back"
            onPointerDown={onPointerDownGuard}
            onClick={(ev) => {
              if (guardClick(ev)) return;
              audio.seek(Math.max(0, state.positionMs - SKIP_STEP_MS));
            }}
          >
            <span className={styles.skipBtnContent} aria-hidden="true">
              <Icon name="skip-back" size="sm" />
              <span className={styles.skipStepBadge}>15</span>
            </span>
          </button>

          <button
            type="button"
            className={[styles.iconBtn, styles.iconBtnPrimary].join(' ')}
            aria-label={isPlaying ? t('audio.pause') : t('audio.play')}
            data-testid="nen-audio-play-pause"
            onPointerDown={onPointerDownGuard}
            onClick={(ev) => {
              if (guardClick(ev)) return;
              if (isPlaying) {
                audio.pausePlayback();
              } else {
                void audio.play(notebookId, state.recordingId);
              }
            }}
          >
            <Icon name={isPlaying ? 'pause' : 'play'} />
          </button>

          <button
            type="button"
            className={styles.iconBtn}
            aria-label={t('audio.skipForward')}
            data-testid="nen-audio-skip-forward"
            onPointerDown={onPointerDownGuard}
            onClick={(ev) => {
              if (guardClick(ev)) return;
              audio.seek(Math.min(state.durationMs, state.positionMs + SKIP_STEP_MS));
            }}
          >
            <span className={styles.skipBtnContent} aria-hidden="true">
              <Icon name="skip-forward" size="sm" />
              <span className={styles.skipStepBadge}>15</span>
            </span>
          </button>
        </div>

        <div className={styles.scrubberWrap}>
          <div
            ref={scrubberRef}
            role="slider"
            tabIndex={0}
            aria-label={t('audio.scrubberLabel')}
            aria-valuemin={0}
            aria-valuemax={Math.max(0, Math.round(state.durationMs / 1000))}
            aria-valuenow={Math.max(0, Math.round(state.positionMs / 1000))}
            aria-valuetext={`${positionStr} / ${durationStr}`}
            className={styles.scrubberSlider}
            data-testid="nen-audio-scrubber"
            onKeyDown={handleScrubberKeyDown}
            onPointerDown={(ev) => {
              if (onPointerDownGuard(ev)) return;
              draggingPointerRef.current = ev.pointerId;
              try {
                ev.currentTarget.setPointerCapture(ev.pointerId);
              } catch {
                // Ignore synthetic events without pointer capture
              }
              seekFromClientX(ev.clientX);
            }}
            onPointerMove={(ev) => {
              if (draggingPointerRef.current !== ev.pointerId) return;
              seekFromClientX(ev.clientX);
            }}
            onPointerUp={(ev) => {
              if (draggingPointerRef.current === ev.pointerId) {
                draggingPointerRef.current = null;
              }
            }}
            onPointerCancel={() => {
              draggingPointerRef.current = null;
            }}
          >
            <div className={styles.scrubberTrack}>
              <div
                className={styles.scrubberProgressBg}
                style={{ inlineSize: `${String(progressRatio * 100)}%` }}
              />
              <div className={styles.scrubberWaveform} aria-hidden="true">
                {waveBars.map((bar, idx) => {
                  const barRatio = (idx + 0.5) / waveBars.length;
                  const played = barRatio <= progressRatio;
                  return (
                    <span
                      key={idx}
                      className={[
                        styles.scrubberWaveBar,
                        played ? styles.scrubberWaveBarPlayed : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      style={{ blockSize: `${String(Math.round(bar * 14))}px` }}
                    />
                  );
                })}
              </div>
              {strokeTicks.map((tickRatio, idx) => (
                <span
                  key={idx}
                  aria-hidden="true"
                  className={styles.strokeTick}
                  data-testid="nen-audio-stroke-tick"
                  style={{ insetInlineStart: `${String(tickRatio * 100)}%` }}
                />
              ))}
              <span
                aria-hidden="true"
                className={styles.scrubberPlayhead}
                style={{ insetInlineStart: `${String(progressRatio * 100)}%` }}
              />
            </div>
          </div>

          <span className={styles.timeLabel} data-testid="nen-audio-time">
            <bdi>{positionStr}</bdi>
            {' / '}
            <bdi>{durationStr}</bdi>
          </span>
        </div>

        <div className={styles.trailingCluster}>
          <button
            type="button"
            className={styles.speedBtn}
            aria-label={t('audio.speedLabel', { rate: state.rate })}
            data-testid="nen-audio-speed"
            onPointerDown={onPointerDownGuard}
            onClick={(ev) => {
              if (guardClick(ev)) return;
              audio.setRate(nextPlaybackRate(state.rate));
            }}
          >
            <bdi>{`${String(state.rate)}×`}</bdi>
          </button>

          <button
            type="button"
            className={styles.iconBtn}
            aria-label={t('common.close')}
            data-testid="nen-audio-close"
            onPointerDown={onPointerDownGuard}
            onClick={(ev) => {
              if (guardClick(ev)) return;
              audio.closePlayer();
            }}
          >
            <Icon name="x" />
          </button>
        </div>

        {state.missingBlob !== null ? (
          <div
            className={styles.missingBlobNotice}
            role="status"
            data-testid="nen-audio-missing-blob"
          >
            {state.missingBlob.kind === 'downloading'
              ? t('blob.downloading')
              : state.missingBlob.kind === 'notUploadedYet'
                ? t('blob.notUploadedYet', { device: state.missingBlob.device })
                : t('blob.availableOnline')}
          </div>
        ) : null}
      </div>

      <Dialog
        open={renameOpen}
        onClose={() => {
          setRenameOpen(false);
        }}
        onConfirm={() => {
          const next = renameDraft.trim();
          setRenameOpen(false);
          if (next.length > 0) {
            void audio.renameRecording(notebookId, state.recordingId, next);
          }
        }}
        title={t('audio.renameRecording')}
        confirmLabel={t('common.save')}
        body={
          <TextField
            label={t('audio.renameRecording')}
            value={renameDraft}
            onChange={(ev) => {
              setRenameDraft(ev.currentTarget.value);
            }}
          />
        }
      />

      <Dialog
        open={deleteOpen}
        destructive
        onClose={() => {
          setDeleteOpen(false);
        }}
        onConfirm={() => {
          setDeleteOpen(false);
          void audio.deleteRecording(notebookId, state.recordingId);
        }}
        title={t('audio.deleteConfirmTitle', { title: state.title })}
        body={t('audio.deleteConfirmBody')}
        confirmLabel={t('common.delete')}
      />
    </section>
  );
}
