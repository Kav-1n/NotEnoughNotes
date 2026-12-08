import { compareVersionsNewestFirst } from '@/storage/versions';
import { isoWeekNumber, localDayNumber, utcDayNumber, utcMonthNumber } from './calendar';

/**
 * Which versions to keep (B11v V4 for local rows, V8 for Drive manifests). Both rules are pure functions of the
 * versions and the current time, so two devices that prune the same set agree, and a version that one prune keeps a
 * later prune may drop only because it aged out of its bucket.
 */

/** Local rows: the newest this many, whatever their age. */
export const LOCAL_VERSION_KEEP_NEWEST = 20;
/** Local rows: plus the newest of each local calendar day this many days back, today included. */
export const LOCAL_VERSION_KEEP_DAYS = 7;

/** Drive manifests: the oldest of each UTC day this many days back, today included. */
export const DRIVE_VERSION_KEEP_DAYS = 7;
/** Drive manifests: the oldest of each ISO week this many weeks back, this week included. */
export const DRIVE_VERSION_KEEP_WEEKS = 8;
/** Drive manifests: the oldest of each UTC calendar month this many months back, this month included. */
export const DRIVE_VERSION_KEEP_MONTHS = 12;

export interface RetentionCandidate {
  readonly versionId: string;
  readonly createdAt: number;
}

/**
 * Local rows to keep (V4): the newest `LOCAL_VERSION_KEEP_NEWEST`, plus the newest row of each local calendar day in
 * the last `LOCAL_VERSION_KEEP_DAYS` days. A row dated in the future (a clock that ran ahead) counts as newest, so the
 * first rule keeps it.
 */
export function selectLocalVersionsToKeep(
  rows: readonly RetentionCandidate[],
  nowMs: number,
  timeZone?: string,
): Set<string> {
  const sorted = [...rows].sort(compareVersionsNewestFirst);
  const keep = new Set<string>();
  for (const row of sorted.slice(0, LOCAL_VERSION_KEEP_NEWEST)) {
    keep.add(row.versionId);
  }
  const today = localDayNumber(nowMs, timeZone);
  const daysSeen = new Set<number>();
  for (const row of sorted) {
    const day = localDayNumber(row.createdAt, timeZone);
    const age = today - day;
    if (age < 0 || age >= LOCAL_VERSION_KEEP_DAYS || daysSeen.has(day)) {
      continue;
    }
    daysSeen.add(day);
    keep.add(row.versionId);
  }
  return keep;
}

function compareOldestFirst(a: RetentionCandidate, b: RetentionCandidate): number {
  return -compareVersionsNewestFirst(a, b);
}

/**
 * Drive manifests to keep (V8): the latest overall, plus the OLDEST manifest of each UTC day in the last
 * `DRIVE_VERSION_KEEP_DAYS` days, each ISO week in the last `DRIVE_VERSION_KEEP_WEEKS` weeks and each UTC month in
 * the last `DRIVE_VERSION_KEEP_MONTHS` months. Keeping the oldest means a newer manifest never displaces a kept one.
 * `createdAt` is Drive's `createdTime` (milliseconds) and `nowMs` the `Date` of the listing response (whole seconds,
 * and maybe another server's clock). A manifest created after `nowMs` is always kept and takes no bucket: folding it
 * into the current bucket could drop the oldest manifest of the next day, week or month, which a prune a second later
 * keeps.
 */
export function selectDriveVersionsToKeep(
  manifests: readonly RetentionCandidate[],
  nowMs: number,
): Set<string> {
  const keep = new Set<string>();
  const oldestFirst = [...manifests].sort(compareOldestFirst);
  const latest = oldestFirst[oldestFirst.length - 1];
  if (latest !== undefined) {
    keep.add(latest.versionId);
  }
  const buckets: readonly {
    readonly of: (ms: number) => number;
    readonly span: number;
  }[] = [
    { of: utcDayNumber, span: DRIVE_VERSION_KEEP_DAYS },
    { of: isoWeekNumber, span: DRIVE_VERSION_KEEP_WEEKS },
    { of: utcMonthNumber, span: DRIVE_VERSION_KEEP_MONTHS },
  ];
  for (const { of, span } of buckets) {
    const current = of(nowMs);
    const seen = new Set<number>();
    for (const manifest of oldestFirst) {
      if (manifest.createdAt > nowMs) {
        keep.add(manifest.versionId);
        continue;
      }
      const bucket = Math.min(of(manifest.createdAt), current);
      if (!Number.isFinite(bucket) || current - bucket >= span || seen.has(bucket)) {
        continue;
      }
      seen.add(bucket);
      keep.add(manifest.versionId);
    }
  }
  return keep;
}
