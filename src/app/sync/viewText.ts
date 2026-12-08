import type { SyncProblemCode, SyncState, SyncStatus } from '@/sync';
import type { IconName } from '@/ui/icons';
import type { StatusTone } from '@/ui/primitives';
import { formatDate, formatNumber, formatRelativeTime, t, tPlural } from '@/ui/strings';
import { syncPlural, syncText } from './strings';

/**
 * Text the sync surfaces derive from the view (B11w Deliverables 5 and 7), shared by the popover and Settings → Sync.
 * Pure: `now` comes from the caller (`SyncControls.now`), so tests pin every relative time.
 */

export interface StateBadgeSpec {
  readonly tone: StatusTone;
  readonly icon: IconName;
  readonly label: string;
}

/** The popover's and Settings' status badge; the icons match U1's `getSyncDisplayMeta`. `off` has none. */
export function stateBadge(
  state: SyncState,
  problem: SyncProblemCode | null,
): StateBadgeSpec | null {
  switch (state) {
    case 'off':
      return null;
    case 'syncing':
      return { tone: 'info', icon: 'refresh-cw', label: t('sync.syncing') };
    case 'synced':
      return { tone: 'success', icon: 'cloud-check', label: t('sync.synced') };
    case 'offline':
      return { tone: 'warning', icon: 'cloud-off', label: t('sync.offlineEmpty') };
    case 'reconnect':
      return { tone: 'warning', icon: 'cloud-exclamation-point', label: t('sync.reconnectShort') };
    case 'error':
      return problem === 'sync.driveFull'
        ? { tone: 'danger', icon: 'cloud-exclamation-point', label: t('sync.driveFullBadge') }
        : { tone: 'danger', icon: 'triangle-exclamation-point', label: t('sync.errorShort') };
  }
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * `{time}` for `sync.backedUpAt`: "now" under a minute, then "5 minutes ago", "3 hours ago", and a short date and
 * time from a day on. A clock that runs behind the last pull reads as "now".
 */
export function backedUpTime(lastSyncAt: number, now: number): string {
  const elapsed = Math.max(0, now - lastSyncAt);
  if (elapsed < MINUTE_MS) {
    return formatRelativeTime(0, 'second');
  }
  if (elapsed < HOUR_MS) {
    return formatRelativeTime(-Math.floor(elapsed / MINUTE_MS), 'minute');
  }
  if (elapsed < DAY_MS) {
    return formatRelativeTime(-Math.floor(elapsed / HOUR_MS), 'hour');
  }
  return formatDate(lastSyncAt, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** How often an open surface refreshes its relative time. */
export const BACKED_UP_REFRESH_MS = 30_000;

/** `SyncStatus.activity`; `@/sync` exports the status, not the activity type, and B11w keeps to that surface. */
type SyncActivity = SyncStatus['activity'];

/** The one activity line, or `null` while idle; `sync.syncing` while a transfer's total is still unknown. */
export function activityText(activity: SyncActivity): string | null {
  const counts = { done: formatNumber(activity.done), total: formatNumber(activity.total) };
  switch (activity.kind) {
    case 'idle':
      return null;
    case 'uploading':
      return activity.total > 0 ? syncText('sync.activityUploading', counts) : t('sync.syncing');
    case 'downloading':
      return activity.total > 0 ? syncText('sync.activityDownloading', counts) : t('sync.syncing');
    case 'reconciling':
      return syncText('sync.activityReconciling');
    case 'compacting':
      return syncText('sync.activityCompacting');
  }
}

/** One line per kind of pending work (changes, then files); none while everything is backed up. */
export function pendingLines(
  status: Pick<SyncStatus, 'pendingChanges' | 'pendingFiles'>,
): readonly string[] {
  const lines: string[] = [];
  if (status.pendingChanges > 0) {
    lines.push(
      syncPlural(status.pendingChanges, {
        one: 'sync.pendingChangesOne',
        other: 'sync.pendingChangesMany',
      }),
    );
  }
  if (status.pendingFiles > 0) {
    lines.push(
      syncPlural(status.pendingFiles, {
        one: 'sync.pendingFilesOne',
        other: 'sync.pendingFilesMany',
      }),
    );
  }
  return lines;
}

/** "Offline · 3 changes saved on this iPad", or `null` with nothing pending (the badge already says Offline). */
export function offlineLine(pendingChanges: number): string | null {
  return pendingChanges > 0
    ? tPlural(pendingChanges, { one: 'sync.offlineOne', other: 'sync.offlineMany' })
    : null;
}
