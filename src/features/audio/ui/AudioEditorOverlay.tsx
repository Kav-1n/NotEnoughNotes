import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type JSX } from 'react';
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
import {
  measureTopFromViewportBottom,
  setAudioOverlayBottomTop,
  subscribeBannerTop,
} from './bottomClearance';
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
  /** True when any B8 banner is active so Recordings pill hides cleanly (RM2). */
  readonly bannerActive?: boolean;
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
  bannerActive = false,
  recordingNotebookTitle = null,
  onNavigateToNotebook,
}: AudioEditorOverlayProps): JSX.Element | null {
  const snap = useSyncExternalStore(
    (cb) => subscribeAudio(engine, cb),
    () => audioStateOf(engine),
    () => audioStateOf(engine),
  );
  const state = snap.state;
  const overlayRef = useRef<HTMLDivElement>(null);

  // Rn2: track player invoker across player mount/unmount so closing returns focus to Recordings pill
  const wasPlayerOpenRef = useRef(false);
  const playerInvokerRef = useRef<HTMLElement | null>(null);
  const openedFromPillRef = useRef(false);

  const isRecordingOrPaused = (state.kind === 'recording' || state.kind === 'paused') && !focusMode;
  const isPlayerOpen =
    (state.kind === 'playing' || state.kind === 'pausedPlayback') &&
    state.notebookId === notebookId;
  const showRecordingsPill =
    state.kind === 'idle' &&
    snap.hasLiveRecordings &&
    !focusMode &&
    !bottomPanelActive &&
    !bannerActive;
  const hasVisibleOverlay = isRecordingOrPaused || isPlayerOpen || showRecordingsPill;

  useLayoutEffect(() => {
    if (isPlayerOpen && !wasPlayerOpenRef.current) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) {
        playerInvokerRef.current = active;
        openedFromPillRef.current = active.dataset.testid === 'nen-recordings-pill';
      }
    } else if (!isPlayerOpen && wasPlayerOpenRef.current) {
      const invoker = playerInvokerRef.current;
      const fromPill = openedFromPillRef.current;
      playerInvokerRef.current = null;
      openedFromPillRef.current = false;

      if (fromPill) {
        const pill = document.querySelector<HTMLElement>('[data-testid="nen-recordings-pill"]');
        if (pill) {
          pill.focus();
        } else {
          (
            document.querySelector<HTMLElement>('[data-item-id="record"]') ??
            document.querySelector<HTMLElement>('main[tabindex]')
          )?.focus();
        }
      } else if (invoker && invoker.isConnected && invoker !== document.body) {
        invoker.focus();
      } else {
        (
          document.querySelector<HTMLElement>('[data-testid="nen-recordings-pill"]') ??
          document.querySelector<HTMLElement>('[data-item-id="record"]') ??
          document.querySelector<HTMLElement>('main[tabindex]')
        )?.focus();
      }
    }
    wasPlayerOpenRef.current = isPlayerOpen;
  }, [isPlayerOpen, showRecordingsPill]);

  // RM1: publish bottom-anchored overlay height so toasts always clear it by 8 pt
  useEffect(() => {
    const el = overlayRef.current;
    if (!hasVisibleOverlay || dock === 'bottom' || !el) {
      setAudioOverlayBottomTop(0);
      return;
    }
    const update = (): void => {
      setAudioOverlayBottomTop(measureTopFromViewportBottom(el));
    };
    let rafId: number | null = null;
    const scheduleUpdate = (): void => {
      if (typeof requestAnimationFrame === 'function') {
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = null;
          update();
        });
      } else {
        update();
      }
    };
    update();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(update);
      ro.observe(el);
    }
    const unsubBanner = subscribeBannerTop(scheduleUpdate);
    window.addEventListener('resize', update);
    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      unsubBanner();
      ro?.disconnect();
      window.removeEventListener('resize', update);
      setAudioOverlayBottomTop(0);
    };
  }, [
    hasVisibleOverlay,
    dock,
    isRecordingOrPaused,
    isPlayerOpen,
    showRecordingsPill,
    bannerActive,
  ]);

  const anchorClass = [
    styles.editorAnchor,
    hand === 'left' ? styles.anchorEnd : styles.anchorStart,
    dock === 'bottom' ? styles.anchorTop : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (isRecordingOrPaused) {
    return (
      <div ref={overlayRef} className={anchorClass} data-testid="nen-editor-audio-overlay">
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

  if (isPlayerOpen) {
    return (
      <div ref={overlayRef} className={anchorClass} data-testid="nen-editor-audio-overlay">
        <AudioPlayerBar
          audio={audio}
          notebookId={notebookId}
          state={state}
          recordings={snap.recordings}
          strokeTicks={snap.strokeTicks}
          manageCloseFocus={false}
        />
      </div>
    );
  }

  // R5 / RM2: Recordings pill in bottom-start corner above page pill when idle with >= 1 live recording & no B8 banner
  if (showRecordingsPill) {
    const count = snap.recordings.length;
    return (
      <div ref={overlayRef} className={anchorClass} data-testid="nen-editor-audio-overlay">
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
            openedFromPillRef.current = true;
            audio.openPlayer(notebookId);
          }}
        >
          <Icon name="audio-lines" size="sm" />
          <span className={styles.recordingsPillLabel}>{t('audio.recordings')}</span>{' '}
          <span className={styles.recordingsPillCount}>
            <bdi>{count}</bdi>
          </span>
        </button>
      </div>
    );
  }

  return null;
}
