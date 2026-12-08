import { useState, useSyncExternalStore, type JSX } from 'react';
import { Sheet } from '@/ui/overlays';
import { SafetyBanner } from '@/ui/status';
import { t } from '@/ui/strings';
import type { AudioService } from '../constants';
import styles from './Audio.module.css';

export interface ResumeRecordingBannerProps {
  readonly audio: AudioService;
  readonly notebookId: string;
}

export function ResumeRecordingBanner({
  audio,
  notebookId,
}: ResumeRecordingBannerProps): JSX.Element | null {
  const [helpOpen, setHelpOpen] = useState(false);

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

  // R2 / R3 (M1, M2, M3): actionable microphone errors stay in editor.banner until dismissed or recording starts
  if (startError !== null) {
    const dismiss = (): void => {
      audio.dismissStartError?.(notebookId);
    };

    if (startError.kind === 'micBlocked') {
      return (
        <>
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
          {helpSheet}
        </>
      );
    }

    if (startError.kind === 'micInUse') {
      return (
        <>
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
          {helpSheet}
        </>
      );
    }

    if (startError.kind === 'micMissing') {
      return (
        <>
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
          {helpSheet}
        </>
      );
    }

    return (
      <>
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
        {helpSheet}
      </>
    );
  }

  if (prompt === null) {
    return helpOpen ? helpSheet : null;
  }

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

  return (
    <>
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
      {helpSheet}
    </>
  );
}
