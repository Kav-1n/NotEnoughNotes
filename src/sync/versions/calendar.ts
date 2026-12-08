/**
 * Calendar buckets for version retention (B11v V4, V8). Every bucket is an integer index, so "the last N days, weeks
 * or months" is plain subtraction and never steps over a day the way adding 24 hours does across a DST change.
 */

export const MS_PER_DAY = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();

function dayFormatter(timeZone: string | undefined): Intl.DateTimeFormat {
  const key = timeZone ?? '';
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    // Gregorian calendar and Latin digits whatever the device's locale, so the parts always parse as numbers.
    formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    });
    formatters.set(key, formatter);
  }
  return formatter;
}

/**
 * The calendar day `ms` falls on in `timeZone` (the device's zone when omitted), as days since 1970-01-01. Two
 * instants on the same local date give the same number, whatever the length of that day.
 */
export function localDayNumber(ms: number, timeZone?: string): number {
  let year = Number.NaN;
  let month = Number.NaN;
  let day = Number.NaN;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = dayFormatter(timeZone).formatToParts(ms);
  } catch {
    // Outside the `Date` range (or an unknown zone): fall back to the UTC day.
    return utcDayNumber(ms);
  }
  for (const part of parts) {
    if (part.type === 'year') {
      year = Number(part.value);
    } else if (part.type === 'month') {
      month = Number(part.value);
    } else if (part.type === 'day') {
      day = Number(part.value);
    }
  }
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return utcDayNumber(ms);
  }
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return Math.floor(date.getTime() / MS_PER_DAY);
}

/** The UTC calendar day of `ms`, as days since 1970-01-01. */
export function utcDayNumber(ms: number): number {
  return Math.floor(ms / MS_PER_DAY);
}

/**
 * The ISO 8601 week of `ms` in UTC as a running index: weeks start on Monday, and 1970-01-01 was a Thursday, so day
 * `d` belongs to week `floor((d + 3) / 7)`. A week that straddles 1 January (week 52 or 53 of one ISO year and the
 * days of the next) is one bucket, as in ISO 8601.
 */
export function isoWeekNumber(ms: number): number {
  return Math.floor((utcDayNumber(ms) + 3) / 7);
}

/** The UTC calendar month of `ms` as a running index (`year * 12 + month`); `NaN` outside the `Date` range. */
export function utcMonthNumber(ms: number): number {
  const date = new Date(ms);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}
