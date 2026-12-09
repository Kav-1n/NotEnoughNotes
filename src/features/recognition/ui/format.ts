/** Download labels shared by the Settings card and the Convert offer (R7: `{size}` comes from the manifest). */
import { formatBytes, formatNumber, t } from '@/ui/strings';

const MB = 1_000_000;

/** Whole megabytes, at least 1 MB (`settings.hwrDownload`, `hwrPrivacyNote`, `hwrInstalled`). */
export function sizeLabel(bytes: number): string {
  return formatBytes(Math.max(1, Math.round(bytes / MB)) * MB);
}

export interface DownloadProgressView {
  /** `settings.hwrDownloading` with whole megabytes. */
  readonly label: string;
  /** 0 to 100. */
  readonly percent: number;
}

/** The progress line of a running download; `fallbackTotal` (the manifest bytes) stands in until the total is known. */
export function downloadProgress(
  done: number,
  total: number,
  fallbackTotal: number,
): DownloadProgressView {
  const whole = total > 0 ? total : fallbackTotal;
  return {
    label: t('settings.hwrDownloading', {
      done: formatNumber(Math.floor(done / MB)),
      total: formatNumber(Math.round(whole / MB)),
    }),
    percent: whole > 0 ? Math.min(100, (done / whole) * 100) : 0,
  };
}
