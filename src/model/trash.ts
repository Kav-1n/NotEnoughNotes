import { compareHlc, type HlcTimestamp, isHlc } from './hlc';

/**
 * Trash and purge marker predicates (ADR-0003 §10, ADR-0004 §10 as amended A4 F4 & F13; PRD LIB-4).
 */

export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days in ms

export interface TrashFields {
  readonly deletedAt?: HlcTimestamp | undefined;
  readonly purgedAt?: HlcTimestamp | undefined;
  readonly purgeOf?: HlcTimestamp | undefined;
}

/**
 * A purge marker is valid iff `deletedAt`, `purgedAt`, and `purgeOf` are all valid HLCs
 * and `deletedAt` still equals `purgeOf` (ADR-0003 §10, ADR-0004 §10).
 */
export function isPurgeValid(entry: TrashFields | null | undefined): boolean {
  if (entry == null) {
    return false;
  }
  return (
    isHlc(entry.deletedAt) &&
    isHlc(entry.purgedAt) &&
    isHlc(entry.purgeOf) &&
    compareHlc(entry.deletedAt, entry.purgeOf) === 0
  );
}

/**
 * A purge marker is void when `purgedAt` or `purgeOf` is present on the entry,
 * yet `isPurgeValid(entry)` is false (for example a concurrent restore cleared or changed `deletedAt`).
 */
export function isVoidMarker(entry: TrashFields | null | undefined): boolean {
  if (entry == null) {
    return false;
  }
  const hasMarkerField = entry.purgedAt !== undefined || entry.purgeOf !== undefined;
  return hasMarkerField && !isPurgeValid(entry);
}

/**
 * An entry is in Trash when `deletedAt` is set and the entry is not a validly purged tombstone.
 */
export function isTrashed(entry: TrashFields | null | undefined): boolean {
  if (entry == null) {
    return false;
  }
  return isHlc(entry.deletedAt) && !isPurgeValid(entry);
}

/**
 * Checks whether a trashed entry has passed the 30-day wall-clock retention window
 * (`nowMs - deletedAt.ms >= TRASH_RETENTION_MS` and `deletedAt.ms <= nowMs`, A4 F13).
 * Future-dated `deletedAt` timestamps never expire early.
 */
export function isTrashExpired(entry: TrashFields | null | undefined, nowMs: number): boolean {
  if (entry == null || !Number.isFinite(nowMs) || !isTrashed(entry)) {
    return false;
  }
  const deletedAt = entry.deletedAt;
  if (!isHlc(deletedAt)) {
    return false;
  }
  return deletedAt.ms <= nowMs && nowMs - deletedAt.ms >= TRASH_RETENTION_MS;
}
