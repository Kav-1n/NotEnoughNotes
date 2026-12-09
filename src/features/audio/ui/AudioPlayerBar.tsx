import {
  useEffect,
  useId,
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
import { formatDate, t } from '@/ui/strings';
import {
  buildSegmentTimeline,
  buildWaveformBars,
  dismissTapHintStorage,
  formatAudioDuration,
  formatSpokenDuration,
  nextPlaybackRate,
  readTapHintState,
  SCRUB_ARROW_STEP_MS,
  SCRUB_SHIFT_ARROW_STEP_MS,
  SKIP_STEP_MS,
  TAP_HINT_MAX_PLAYS,
  writeTapHintState,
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
  /** When false, parent overlay restores focus after player unmounts (Rn2). Defaults to true for standalone renders. */
  readonly manageCloseFocus?: boolean;
}

const DEFAULT_FLAT_BARS: readonly number[] = Array.from({ length: 36 }, (_, i) =>
  i % 3 === 0 ? 0.35 : 0.22,
);

function restoreFocusAfterClose(invoker: HTMLElement | null): void {
  if (invoker && invoker.isConnected && invoker !== document.body) {
    invoker.focus();
    return;
  }
  const fallback =
    document.querySelector<HTMLElement>('[data-testid="nen-recordings-pill"]') ??
    document.querySelector<HTMLElement>('[data-item-id="record"]') ??
    document.querySelector<HTMLElement>('main[tabindex]');
  fallback?.focus();
}

export function AudioPlayerBar({
  audio,
  notebookId,
  state,
  recordings,
  strokeTicks,
  manageCloseFocus = true,
}: AudioPlayerBarProps): JSX.Element {
  const scrubberHelpId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [draggingMs, setDraggingMs] = useState<number | null>(null);
  const [hintEligible, setHintEligible] = useState<boolean>(() => {
    const st = readTapHintState();
    return !st.dismissed && st.shownCount < TAP_HINT_MAX_PLAYS;
  });

  const selectorWrapRef = useRef<HTMLDivElement>(null);
  const selectorBtnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const scrubberRailRef = useRef<HTMLDivElement>(null);
  const draggingPointerRef = useRef<number | null>(null);
  const dragRectRef = useRef<{ readonly left: number; readonly width: number } | null>(null);
  const pendingSeekMsRef = useRef<number | null>(null);
  const seekRafRef = useRef<number | null>(null);
  const blockedTouchRef = useRef(false);
  const invokerRef = useRef<HTMLElement | null>(null);

  // m5: remember the element that opened the player so Close returns focus cleanly
  useEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) {
      invokerRef.current = active;
    }
  }, []);

  // m1: count player opens for the first-few-plays tap hint
  useEffect(() => {
    const cur = readTapHintState();
    if (!cur.dismissed && cur.shownCount < TAP_HINT_MAX_PLAYS) {
      writeTapHintState({ shownCount: cur.shownCount + 1, dismissed: false });
    }
  }, []);

  // Cleanup any pending rAF drag seek on unmount
  useEffect(() => {
    return () => {
      if (seekRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(seekRafRef.current);
        seekRafRef.current = null;
      }
    };
  }, []);

  const isPlaying = state.kind === 'playing';
  const activeEntry = useMemo(
    () => recordings.find((r) => r.id === state.recordingId) ?? null,
    [recordings, state.recordingId],
  );
  const waveBars = useMemo(
    () => buildWaveformBars(activeEntry?.segments ?? [], 36) ?? DEFAULT_FLAT_BARS,
    [activeEntry?.segments],
  );
  // n7 + Rn1: memoise per-recording durations and formatted dates (createdAt is an HlcTimestamp { ms, counter })
  const recordingMenuEntries = useMemo(
    () =>
      recordings.map((rec) => {
        const durMs = buildSegmentTimeline(rec.segments).totalDurationMs;
        const rawCreatedAt: unknown = rec.createdAt;
        const createdAtMs =
          typeof rawCreatedAt === 'number'
            ? rawCreatedAt
            : typeof rawCreatedAt === 'object' &&
                rawCreatedAt !== null &&
                'ms' in rawCreatedAt &&
                typeof (rawCreatedAt as { readonly ms?: unknown }).ms === 'number'
              ? (rawCreatedAt as { readonly ms: number }).ms
              : 0;
        const dateStr =
          Number.isFinite(createdAtMs) && createdAtMs > 0 ? formatDate(createdAtMs) : '';
        return {
          rec,
          durationStr: formatAudioDuration(durMs),
          dateStr,
        };
      }),
    [recordings],
  );

  // m5: Escape and outside click close the menu; Escape returns focus to the selector button
  useEffect(() => {
    if (!menuOpen) return;
    const firstItem = menuRef.current?.querySelector<HTMLButtonElement>(
      '[role="menuitemradio"], [role="menuitem"]',
    );
    firstItem?.focus();

    const onDocDown = (ev: Event): void => {
      const target = ev.target as Node | null;
      if (target && selectorWrapRef.current && !selectorWrapRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    const onKey = (ev: globalThis.KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setMenuOpen(false);
        selectorBtnRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const handleMenuKeyDown = (ev: KeyboardEvent<HTMLDivElement>): void => {
    const items = menuRef.current
      ? Array.from(
          menuRef.current.querySelectorAll<HTMLButtonElement>(
            '[role="menuitemradio"]:not([disabled]), [role="menuitem"]:not([disabled])',
          ),
        )
      : [];
    if (items.length === 0) return;
    const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      items[currentIdx === -1 ? 0 : (currentIdx + 1) % items.length]?.focus();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      items[
        currentIdx === -1 ? items.length - 1 : (currentIdx - 1 + items.length) % items.length
      ]?.focus();
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      items[0]?.focus();
    } else if (ev.key === 'End') {
      ev.preventDefault();
      items[items.length - 1]?.focus();
    } else if (ev.key === 'Tab') {
      // Rn3: WAI-ARIA menu pattern closes the menu on Tab
      setMenuOpen(false);
    }
  };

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

  const computeMsFromClientX = (clientX: number): number | null => {
    if (state.durationMs <= 0) return null;
    const rect = dragRectRef.current ?? scrubberRailRef.current?.getBoundingClientRect() ?? null;
    if (!rect) return null;
    const width = Math.max(1, rect.width);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / width));
    return Math.round(ratio * state.durationMs);
  };

  // m4: throttle seeks during drag to at most once per animation frame
  const scheduleDragSeek = (targetMs: number): void => {
    pendingSeekMsRef.current = targetMs;
    if (seekRafRef.current !== null) return;
    if (typeof requestAnimationFrame === 'function') {
      seekRafRef.current = requestAnimationFrame(() => {
        seekRafRef.current = null;
        const ms = pendingSeekMsRef.current;
        if (ms !== null) {
          pendingSeekMsRef.current = null;
          audio.seek(ms);
        }
      });
    } else {
      pendingSeekMsRef.current = null;
      audio.seek(targetMs);
    }
  };

  const flushDragSeek = (): void => {
    if (seekRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(seekRafRef.current);
      seekRafRef.current = null;
    }
    const ms = pendingSeekMsRef.current;
    if (ms !== null) {
      pendingSeekMsRef.current = null;
      audio.seek(ms);
    }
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

  const displayPositionMs = draggingMs ?? state.positionMs;
  const progressRatio =
    state.durationMs > 0 ? Math.max(0, Math.min(1, displayPositionMs / state.durationMs)) : 0;
  const positionStr = formatAudioDuration(displayPositionMs);
  const durationStr = formatAudioDuration(state.durationMs);
  const spokenValueText = `${formatSpokenDuration(displayPositionMs)} of ${formatSpokenDuration(state.durationMs)}`;
  const showTapHint = hintEligible && !menuOpen && !readTapHintState().dismissed;
  const trimmedRename = renameDraft.trim();

  const submitRename = (): void => {
    if (trimmedRename.length === 0) return;
    setRenameOpen(false);
    void audio.renameRecording(notebookId, state.recordingId, trimmedRename);
  };

  return (
    <section
      role="region"
      aria-label={t('audio.playerLabel')}
      className={[styles.playerStack, 'nen-palm-guarded'].join(' ')}
      data-testid="nen-audio-player"
    >
      {showTapHint ? (
        <div
          className={[styles.glassSurface, styles.tapHintPill].join(' ')}
          data-testid="nen-audio-tap-hint"
        >
          <span className={styles.tapHintText}>{t('audio.tapInkHint')}</span>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={t('audio.dismissTapHint')}
            data-testid="nen-audio-tap-hint-dismiss"
            onPointerDown={onPointerDownGuard}
            onClick={(ev) => {
              if (guardClick(ev)) return;
              dismissTapHintStorage();
              setHintEligible(false);
            }}
          >
            <Icon name="x" size="sm" />
          </button>
        </div>
      ) : null}

      <div className={[styles.glassSurface, styles.playerBar].join(' ')}>
        <div ref={selectorWrapRef} className={styles.selectorWrap}>
          <button
            ref={selectorBtnRef}
            type="button"
            className={styles.selectorBtn}
            aria-haspopup="menu"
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
              ref={menuRef}
              role="menu"
              aria-label={t('audio.recordings')}
              className={[styles.glassSurface, styles.selectorMenu].join(' ')}
              data-testid="nen-audio-selector-menu"
              onKeyDown={handleMenuKeyDown}
            >
              {recordingMenuEntries.map(({ rec, durationStr: recDurStr, dateStr }) => {
                const active = rec.id === state.recordingId;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={[
                      styles.selectorMenuItem,
                      active ? styles.selectorMenuItemActive : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    data-testid={`nen-audio-select-${rec.id}`}
                    onClick={() => {
                      setMenuOpen(false);
                      selectorBtnRef.current?.focus();
                      if (rec.id !== state.recordingId) {
                        audio.openPlayer(notebookId, rec.id);
                      }
                    }}
                  >
                    <span className={styles.selectorText}>
                      <bdi>
                        {dateStr
                          ? `${rec.title} · ${recDurStr} · ${dateStr}`
                          : `${rec.title} · ${recDurStr}`}
                      </bdi>
                    </span>
                    {active ? <Icon name="check" size="sm" /> : null}
                  </button>
                );
              })}

              <div className={styles.selectorDivider} role="separator" aria-hidden="true" />

              <button
                type="button"
                role="menuitem"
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
                role="menuitem"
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
          <span id={scrubberHelpId} className={styles.srOnly}>
            {t('audio.scrubberHelp')}
          </span>
          <div
            role="slider"
            tabIndex={0}
            aria-label={t('audio.scrubberLabel')}
            aria-describedby={scrubberHelpId}
            aria-valuemin={0}
            aria-valuemax={Math.max(0, Math.floor(state.durationMs / 1000))}
            aria-valuenow={Math.max(0, Math.floor(displayPositionMs / 1000))}
            aria-valuetext={spokenValueText}
            className={styles.scrubberSlider}
            data-testid="nen-audio-scrubber"
            onKeyDown={handleScrubberKeyDown}
            onPointerDown={(ev) => {
              if (onPointerDownGuard(ev)) return;
              draggingPointerRef.current = ev.pointerId;
              const railRect = scrubberRailRef.current?.getBoundingClientRect();
              const rect =
                railRect && railRect.width > 0
                  ? railRect
                  : ev.currentTarget.getBoundingClientRect();
              dragRectRef.current = rect.width > 0 ? { left: rect.left, width: rect.width } : null;
              try {
                ev.currentTarget.setPointerCapture(ev.pointerId);
              } catch {
                // Ignore synthetic events without pointer capture
              }
              const ms = computeMsFromClientX(ev.clientX);
              if (ms !== null) {
                setDraggingMs(ms);
                scheduleDragSeek(ms);
              }
            }}
            onPointerMove={(ev) => {
              if (draggingPointerRef.current !== ev.pointerId) return;
              const ms = computeMsFromClientX(ev.clientX);
              if (ms !== null) {
                setDraggingMs(ms);
                scheduleDragSeek(ms);
              }
            }}
            onPointerUp={(ev) => {
              if (draggingPointerRef.current === ev.pointerId) {
                draggingPointerRef.current = null;
                dragRectRef.current = null;
                flushDragSeek();
                setDraggingMs(null);
              }
            }}
            onPointerCancel={() => {
              draggingPointerRef.current = null;
              dragRectRef.current = null;
              flushDragSeek();
              setDraggingMs(null);
            }}
          >
            <div ref={scrubberRailRef} className={styles.scrubberRail}>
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
              </div>
              {draggingMs !== null ? (
                <span
                  aria-hidden="true"
                  className={styles.scrubberDragReadout}
                  data-testid="nen-audio-drag-readout"
                  style={{ insetInlineStart: `${String(progressRatio * 100)}%` }}
                >
                  <bdi>{positionStr}</bdi>
                </span>
              ) : null}
              <span
                aria-hidden="true"
                className={[
                  styles.scrubberPlayhead,
                  draggingMs !== null ? styles.scrubberPlayheadDragging : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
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
            aria-label={t('audio.closePlayer')}
            data-testid="nen-audio-close"
            onPointerDown={onPointerDownGuard}
            onClick={(ev) => {
              if (guardClick(ev)) return;
              if (manageCloseFocus) {
                restoreFocusAfterClose(invokerRef.current);
              }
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
        role="dialog"
        confirmDisabled={trimmedRename.length === 0}
        onClose={() => {
          setRenameOpen(false);
        }}
        onConfirm={submitRename}
        title={t('audio.renameRecording')}
        confirmLabel={t('common.save')}
        body={
          <TextField
            label={t('audio.renameRecording')}
            value={renameDraft}
            onChange={(ev) => {
              setRenameDraft(ev.currentTarget.value);
            }}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter') {
                ev.preventDefault();
                submitRename();
              }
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
