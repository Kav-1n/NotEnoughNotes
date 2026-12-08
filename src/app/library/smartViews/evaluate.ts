import { isPurgeValid, isTrashed, type NotebookEntry } from '@/model';
import { editedAt } from '../projection';
import type { SmartViewEvalOptions, SmartViewFilter } from './types';

const MS_PER_DAY = 86_400_000;
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getCalendarFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timeZone);
  if (fmt === undefined) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt;
}

interface LocalCalendarDate {
  readonly ymd: string;
  readonly epochDay: number;
}

/** Converts an epoch millisecond timestamp to a local calendar `(YYYY-MM-DD, epochDay)` in `timeZone`. */
export function toLocalCalendarDate(ms: number, timeZone: string): LocalCalendarDate {
  const parts = getCalendarFormatter(timeZone).formatToParts(ms);
  let year = '';
  let month = '';
  let day = '';
  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
  }
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  return {
    ymd: `${year}-${month}-${day}`,
    epochDay: Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY),
  };
}

/** Returns `true` iff at least one predicate dimension in `filter` is active. */
export function hasActivePredicate(filter: SmartViewFilter): boolean {
  if (filter.tags.length > 0) return true;
  if (filter.starred !== null) return true;
  if (filter.dateField !== null && filter.datePreset !== null) {
    if (filter.datePreset !== 'custom') return true;
    return filter.dateFrom !== null || filter.dateTo !== null;
  }
  return false;
}

/** Returns milliseconds from `nowMs` until the next local midnight (minimum 1000 ms). */
export function msUntilNextLocalMidnight(nowMs: number): number {
  const d = new Date(nowMs);
  const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0);
  return Math.max(1000, nextMidnight.getTime() - nowMs);
}

/**
 * Evaluates `filter` purely over in-memory `notebooks` without opening any `nb:` or `pg:` documents.
 * Trashed and purged notebooks are always excluded.
 */
export function evaluateSmartView(
  filter: SmartViewFilter,
  notebooks: readonly NotebookEntry[],
  options: SmartViewEvalOptions,
): NotebookEntry[] {
  const timeZone = options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const dateField = filter.dateField;
  const datePreset = filter.datePreset;
  const today =
    dateField !== null &&
    datePreset !== null &&
    (datePreset !== 'custom' || filter.dateFrom !== null || filter.dateTo !== null)
      ? toLocalCalendarDate(options.nowMs, timeZone)
      : null;

  return notebooks.filter((entry) => {
    if (isTrashed(entry) || isPurgeValid(entry)) {
      return false;
    }

    if (filter.tags.length > 0) {
      if (filter.tagMode === 'all') {
        for (const tagId of filter.tags) {
          if (!entry.tags.includes(tagId)) return false;
        }
      } else {
        let matchedAny = false;
        for (const tagId of filter.tags) {
          if (entry.tags.includes(tagId)) {
            matchedAny = true;
            break;
          }
        }
        if (!matchedAny) return false;
      }
    }

    if (filter.starred !== null && entry.starred !== filter.starred) {
      return false;
    }

    if (today !== null && dateField !== null && datePreset !== null) {
      const ts = dateField === 'edited' ? editedAt(entry) : entry.createdAt.ms;
      const entryDate = toLocalCalendarDate(ts, timeZone);

      switch (datePreset) {
        case 'today':
          if (entryDate.epochDay !== today.epochDay) return false;
          break;
        case 'last7d':
          if (entryDate.epochDay < today.epochDay - 6 || entryDate.epochDay > today.epochDay) {
            return false;
          }
          break;
        case 'last30d':
          if (entryDate.epochDay < today.epochDay - 29 || entryDate.epochDay > today.epochDay) {
            return false;
          }
          break;
        case 'custom':
          if (filter.dateFrom !== null && entryDate.ymd < filter.dateFrom) return false;
          if (filter.dateTo !== null && entryDate.ymd > filter.dateTo) return false;
          break;
      }
    }

    return true;
  });
}
