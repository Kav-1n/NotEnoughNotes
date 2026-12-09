import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
} from 'react';
import { Sheet } from '@/ui/overlays';
import { SafetyBanner } from '@/ui/status';
import { t } from '@/ui/strings';
import type { AudioService } from '../constants';
import styles from './Audio.module.css';
import { measureTopFromViewportBottom, setBannerBottomTop } from './bottomClearance';

export interface ResumeRecordingBannerProps {
  readonly audio: AudioService;
  readonly notebookId: string;
}

export function restoreFocusAfterAudioBanner(): void {
  const target =
    document.querySelector<HTMLElement>('[data-item-id="record"]') ??
    document.querySelector<HTMLElement>('[data-testid="nen-recordings-pill"]') ??
    document.querySelector<HTMLElement>('main[tabindex]');
  target?.focus();
}

export function ResumeRecordingBanner({
  audio,
  notebookId,
}: ResumeRecordingBannerProps): JSX.Element | null {
  const [helpOpen, setHelpOpen] = useState(false);
  const bannerWrapRef = useRef<HTMLDivElement>(null);
  const hadBannerRef = useRef(false);

  const prompt = useSyncExternalStore(
    (cb) => audio.subscribe(cb),
    () => audio.interruptedFor(notebookId),
    () => audio.interruptedFor(notebookId),
  );
  const startError = useSyncExternalStore(
    (cb) => audio.subscribe(cb),
    () => audio.startErrorFor?.(notebookId) ?? null,
    () => audio.startErrorFor?.(notebookId) ?? null,
  );
  const savingWarning = useSyncExternalStore(
    (cb) => audio.subscribe(cb),
    () => audio.savingWarningFor?.(notebookId) ?? null,
    () => audio.savingWarningFor?.(notebookId) ?? null,
  );

  const activeBannerKey =
    savingWarning !== null
      ? `save:${savingWarning}`
      : startError !== null
        ? `err:${startError.kind}`
        : prompt !== null
          ? `prompt:${prompt.reason ?? 'backgrounded'}:${prompt.recordingId}`
          : null;

  // RM1: publish live B8 banner top-from-bottom height so RecordingPill and toasts clear it
  useEffect(() => {
    const el = bannerWrapRef.current;
    if (!activeBannerKey || !el) {
      setBannerBottomTop(0);
      return;
    }
    const update = (): void => {
      setBannerBottomTop(measureTopFromViewportBottom(el));
    };
    update();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(update);
      ro.observe(el);
    }
    window.addEventListener('resize', update);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', update);
      setBannerBottomTop(0);
    };
  }, [activeBannerKey]);

  // Rm2: after a B8 banner disappears via Dismiss/Resume/Try again, return focus to a stable control
  useLayoutEffect(() => {
    const hasNow = activeBannerKey !== null;
    if (hadBannerRef.current && !hasNow && !helpOpen) {
      restoreFocusAfterAudioBanner();
    }
    hadBannerRef.current = hasNow;
  }, [activeBannerKey, helpOpen]);

  const helpSheet = (
    <Sheet
      open={helpOpen}
      detent="medium"
      onClose={() => {
        setHelpOpen(false);
      }}
      title={t('audio.micHelpTitle')}
    >
      <div className={styles.micHelpBody} data-testid="nen-audio-mic-help-sheet">
        <div className={styles.micHelpSection}>
          <h3 className={styles.micHelpHeading}>{t('audio.micHelpSafariHeading')}</h3>
          <ol className={styles.micHelpList}>
            <li>{t('audio.micHelpSafariStep1')}</li>
            <li>{t('audio.micHelpSafariStep2')}</li>
          </ol>
        </div>
        <div className={styles.micHelpSection}>
          <h3 className={styles.micHelpHeading}>{t('audio.micHelpSettingsHeading')}</h3>
          <ol className={styles.micHelpList}>
            <li>{t('audio.micHelpSettingsStep1')}</li>
            <li>{t('audio.micHelpSettingsStep2')}</li>
          </ol>
        </div>
      </div>
    </Sheet>
  );

  let bannerNode: JSX.Element | null = null;

  // RM1: Storage full / save warning as persistent B8 SafetyBanner (never a blocking durationMs:0 toast)
  if (savingWarning !== null) {
    bannerNode = (
      <SafetyBanner
        variant={{
          kind: 'notice',
          id: 'b8.saveWarning',
          tone: 'warning',
          icon: 'triangle-exclamation-point',
          title: t(savingWarning === 'quota' ? 'audio.saveWarningQuota' : 'audio.saveWarningError'),
          actions: [
            {
              label: t('common.dismiss'),
              onPress: () => {
                audio.dismissSavingWarning?.(notebookId);
              },
            },
          ],
        }}
      />
    );
  } else if (startError !== null) {
    // R2 / R3 (M1, M2, M3): actionable microphone errors stay in editor.banner until dismissed or recording starts
    const dismiss = (): void => {
      audio.dismissStartError?.(notebookId);
    };

    if (startError.kind === 'micBlocked') {
      bannerNode = (
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: 'b8.micError',
            tone: 'warning',
            icon: 'mic-off',
            title: t('audio.micBlockedTitle'),
            body: t('audio.micPermissionDenied'),
            actions: [
              {
                label: t('audio.howToFix'),
                onPress: () => {
                  setHelpOpen(true);
                },
              },
              {
                label: t('common.dismiss'),
                onPress: dismiss,
              },
            ],
          }}
        />
      );
    } else if (startError.kind === 'micInUse') {
      bannerNode = (
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: 'b8.micError',
            tone: 'warning',
            icon: 'mic-off',
            title: t('audio.micInUseTitle'),
            body: t('audio.micInUse'),
            actions: [
              {
                label: t('audio.tryAgain'),
                onPress: () => {
                  void audio.record(notebookId);
                },
              },
              {
                label: t('common.dismiss'),
                onPress: dismiss,
              },
            ],
          }}
        />
      );
    } else if (startError.kind === 'micMissing') {
      bannerNode = (
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: 'b8.micError',
            tone: 'warning',
            icon: 'mic-off',
            title: t('audio.micMissingTitle'),
            body: t('audio.micMissing'),
            actions: [
              {
                label: t('common.dismiss'),
                onPress: dismiss,
              },
            ],
          }}
        />
      );
    } else {
      bannerNode = (
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: 'b8.micError',
            tone: 'warning',
            icon: 'mic-off',
            title: t('audio.recordingUnsupportedTitle'),
            body: t('audio.recordingUnsupported'),
            actions: [
              {
                label: t('common.dismiss'),
                onPress: dismiss,
              },
            ],
          }}
        />
      );
    }
  } else if (prompt !== null) {
    // R1 (M6): one-time reload notice vs S13 backgrounded notice
    const isReloaded = prompt.reason === 'reloaded';
    const primaryAction =
      isReloaded && prompt.offerPlayOnly
        ? {
            label: t('audio.play'),
            onPress: () => {
              audio.openPlayer(notebookId, prompt.recordingId);
            },
          }
        : {
            label: t('audio.resumeBannerCta'),
            onPress: () => {
              void audio.resumeInterrupted(notebookId);
            },
          };

    bannerNode = (
      <SafetyBanner
        variant={{
          kind: 'notice',
          id: isReloaded ? 'b8.reloaded' : 'b8.resume',
          tone: 'warning',
          icon: 'mic-off',
          title: isReloaded ? t('audio.reloadedBannerTitle') : t('audio.resumeBannerTitle'),
          body: isReloaded ? t('audio.reloadedBannerBody') : t('audio.resumeBannerBody'),
          actions: [
            primaryAction,
            {
              label: t('common.dismiss'),
              onPress: () => {
                audio.dismissInterrupted(notebookId);
              },
            },
          ],
        }}
      />
    );
  }

  if (bannerNode === null) {
    return helpOpen ? helpSheet : null;
  }

  return (
    <>
      <div ref={bannerWrapRef}>{bannerNode}</div>
      {helpSheet}
    </>
  );
}
