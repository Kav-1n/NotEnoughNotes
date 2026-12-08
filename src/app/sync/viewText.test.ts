import { describe, expect, it } from 'vitest';
import { formatDate } from '@/ui/strings';
import {
  activityText,
  backedUpTime,
  offlineLine,
  pendingLines,
  stateBadge,
  BACKED_UP_REFRESH_MS,
} from './viewText';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 8, 9, 30);

describe('stateBadge', () => {
  it('has no badge while off and one per other state', () => {
    expect(stateBadge('off', null)).toBeNull();
    expect(stateBadge('syncing', null)).toEqual({
      tone: 'info',
      icon: 'refresh-cw',
      label: 'Syncing…',
    });
    expect(stateBadge('synced', null)).toEqual({
      tone: 'success',
      icon: 'cloud-check',
      label: 'Synced',
    });
    expect(stateBadge('offline', null)).toEqual({
      tone: 'warning',
      icon: 'cloud-off',
      label: 'Offline',
    });
    expect(stateBadge('reconnect', null)).toEqual({
      tone: 'warning',
      icon: 'cloud-exclamation-point',
      label: 'Reconnect',
    });
  });

  it('names a full Drive and calls every other error a sync issue', () => {
    expect(stateBadge('error', 'sync.driveFull')).toEqual({
      tone: 'danger',
      icon: 'cloud-exclamation-point',
      label: 'Storage full',
    });
    expect(stateBadge('error', 'sync.failing')?.label).toBe('Sync issue');
    expect(stateBadge('error', null)?.icon).toBe('triangle-exclamation-point');
  });
});

describe('backedUpTime', () => {
  it('reads "now" under a minute and for a clock that runs behind', () => {
    expect(backedUpTime(T0, T0 + 59_000)).toBe('now');
    expect(backedUpTime(T0, T0 - 5 * MINUTE)).toBe('now');
  });

  it('counts minutes, then hours, then shows a date and time', () => {
    expect(backedUpTime(T0, T0 + 5 * MINUTE + 10_000)).toBe('5 minutes ago');
    expect(backedUpTime(T0, T0 + 3 * HOUR)).toBe('3 hours ago');
    expect(backedUpTime(T0, T0 + 2 * DAY)).toBe(
      formatDate(T0, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
    );
  });

  it('refreshes often enough for minute granularity', () => {
    expect(BACKED_UP_REFRESH_MS).toBeLessThanOrEqual(MINUTE);
  });
});

describe('activityText', () => {
  it('is silent while idle', () => {
    expect(activityText({ kind: 'idle', done: 0, total: 0 })).toBeNull();
  });

  it('counts transfers and falls back to Syncing while the total is unknown', () => {
    expect(activityText({ kind: 'uploading', done: 2, total: 1200 })).toBe(
      'Backing up · 2 of 1,200',
    );
    expect(activityText({ kind: 'uploading', done: 0, total: 0 })).toBe('Syncing…');
    expect(activityText({ kind: 'downloading', done: 1, total: 3 })).toBe(
      'Downloading changes · 1 of 3',
    );
    expect(activityText({ kind: 'downloading', done: 0, total: 0 })).toBe('Syncing…');
  });

  it('names reconciling and compacting', () => {
    expect(activityText({ kind: 'reconciling', done: 0, total: 0 })).toBe('Checking Google Drive…');
    expect(activityText({ kind: 'compacting', done: 0, total: 0 })).toBe('Tidying up backups…');
  });
});

describe('pendingLines and offlineLine', () => {
  it('lists changes, then files, with plurals', () => {
    expect(pendingLines({ pendingChanges: 0, pendingFiles: 0 })).toEqual([]);
    expect(pendingLines({ pendingChanges: 1, pendingFiles: 1 })).toEqual([
      '1 change waiting to back up',
      '1 file waiting to back up',
    ]);
    expect(pendingLines({ pendingChanges: 4, pendingFiles: 2 })).toEqual([
      '4 changes waiting to back up',
      '2 files waiting to back up',
    ]);
  });

  it('says what is saved on the iPad while offline, and nothing with no changes', () => {
    expect(offlineLine(0)).toBeNull();
    expect(offlineLine(1)).toBe('Offline · 1 change saved on this iPad');
    expect(offlineLine(3)).toBe('Offline · 3 changes saved on this iPad');
  });
});
