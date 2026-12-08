import { useSyncExternalStore, type JSX } from 'react';
import { SafetyBanner } from '@/ui/status';
import { t } from '@/ui/strings';
import type { AudioService } from '../constants';

export interface ResumeRecordingBannerProps {
  readonly audio: AudioService;
  readonly notebookId: string;
}

export function ResumeRecordingBanner({
  audio,
  notebookId,
}: ResumeRecordingBannerProps): JSX.Element | null {
  const prompt = useSyncExternalStore(
    (cb) => audio.subscribe(cb),
    () => audio.interruptedFor(notebookId),
    () => audio.interruptedFor(notebookId),
  );

  if (prompt === null) {
    return null;
  }

  return (
    <SafetyBanner
      variant={{
        kind: 'notice',
        id: 'b8.resume',
        tone: 'warning',
        icon: 'mic-off',
        title: t('audio.resumeBannerTitle'),
        body: t('audio.resumeBannerBody'),
        actions: [
          {
            label: t('audio.resumeBannerCta'),
            onPress: () => {
              void audio.resumeInterrupted(notebookId);
            },
          },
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
