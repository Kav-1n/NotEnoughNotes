import { describe, expect, it } from 'vitest';
import {
  isoWeekNumber,
  localDayNumber,
  MS_PER_DAY,
  utcDayNumber,
  utcMonthNumber,
} from './calendar';

/** B11v V4, V8: calendar buckets for retention. */

const utc = (iso: string): number => Date.parse(iso);
const dayOf = (y: number, m: number, d: number): number => Date.UTC(y, m - 1, d) / MS_PER_DAY;

describe('localDayNumber', () => {
  it('numbers UTC days from 1970-01-01', () => {
    expect(localDayNumber(0, 'UTC')).toBe(0);
    expect(localDayNumber(utc('2026-12-08T00:00:00.000Z'), 'UTC')).toBe(dayOf(2026, 12, 8));
    expect(localDayNumber(utc('2026-12-08T23:59:59.999Z'), 'UTC')).toBe(dayOf(2026, 12, 8));
  });

  it('uses the local date in zones east and west of UTC', () => {
    // Asia/Kolkata is UTC+5:30.
    expect(localDayNumber(utc('2026-12-07T18:29:00Z'), 'Asia/Kolkata')).toBe(dayOf(2026, 12, 7));
    expect(localDayNumber(utc('2026-12-07T18:30:00Z'), 'Asia/Kolkata')).toBe(dayOf(2026, 12, 8));
    // Pacific/Auckland is UTC+13 in December (NZDT).
    expect(localDayNumber(utc('2026-12-07T10:59:00Z'), 'Pacific/Auckland')).toBe(
      dayOf(2026, 12, 7),
    );
    expect(localDayNumber(utc('2026-12-07T11:00:00Z'), 'Pacific/Auckland')).toBe(
      dayOf(2026, 12, 8),
    );
    // America/New_York is UTC-5 in December.
    expect(localDayNumber(utc('2026-12-08T04:59:00Z'), 'America/New_York')).toBe(
      dayOf(2026, 12, 7),
    );
    expect(localDayNumber(utc('2026-12-08T05:00:00Z'), 'America/New_York')).toBe(
      dayOf(2026, 12, 8),
    );
  });

  it('keeps one bucket per local date across the 23-hour and 25-hour DST days', () => {
    const zone = 'America/New_York';
    // 2026-03-08 starts at 05:00Z (EST) and lasts 23 hours; 2026-03-09 starts at 04:00Z (EDT).
    expect(localDayNumber(utc('2026-03-08T05:00:00Z'), zone)).toBe(dayOf(2026, 3, 8));
    expect(localDayNumber(utc('2026-03-09T03:59:00Z'), zone)).toBe(dayOf(2026, 3, 8));
    expect(localDayNumber(utc('2026-03-09T04:00:00Z'), zone)).toBe(dayOf(2026, 3, 9));
    // 2026-11-01 starts at 04:00Z (EDT) and lasts 25 hours; 2026-11-02 starts at 05:00Z (EST).
    expect(localDayNumber(utc('2026-11-01T04:00:00Z'), zone)).toBe(dayOf(2026, 11, 1));
    expect(localDayNumber(utc('2026-11-02T04:59:00Z'), zone)).toBe(dayOf(2026, 11, 1));
    expect(localDayNumber(utc('2026-11-02T05:00:00Z'), zone)).toBe(dayOf(2026, 11, 2));
    // Consecutive local noons are consecutive numbers, whatever the day's length.
    const noons = ['2026-03-07T17:00Z', '2026-03-08T16:00Z', '2026-03-09T16:00Z'].map((iso) =>
      localDayNumber(utc(iso), zone),
    );
    const first = dayOf(2026, 3, 7);
    expect(noons).toEqual([first, first + 1, first + 2]);
  });

  it('falls back to the UTC day outside the Date range or for an unknown zone', () => {
    expect(localDayNumber(9e15, 'UTC')).toBe(Math.floor(9e15 / MS_PER_DAY));
    expect(localDayNumber(utc('2026-12-08T12:00:00Z'), 'Not/AZone')).toBe(dayOf(2026, 12, 8));
  });

  it('uses the device zone when no zone is given', () => {
    const ms = utc('2026-06-15T12:00:00Z');
    const local = new Date(ms);
    expect(localDayNumber(ms)).toBe(
      dayOf(local.getFullYear(), local.getMonth() + 1, local.getDate()),
    );
  });
});

describe('utcDayNumber', () => {
  it('floors to the UTC day', () => {
    expect(utcDayNumber(utc('2026-12-08T23:59:59.999Z'))).toBe(dayOf(2026, 12, 8));
    expect(utcDayNumber(utc('2026-12-09T00:00:00.000Z'))).toBe(dayOf(2026, 12, 9));
  });
});

describe('isoWeekNumber', () => {
  it('starts weeks on Monday 00:00 UTC', () => {
    const monday = isoWeekNumber(utc('2026-12-07T00:00:00Z'));
    expect(isoWeekNumber(utc('2026-12-06T23:59:59.999Z'))).toBe(monday - 1);
    expect(isoWeekNumber(utc('2026-12-13T23:59:59.999Z'))).toBe(monday);
    expect(isoWeekNumber(utc('2026-12-14T00:00:00Z'))).toBe(monday + 1);
  });

  it('treats a week that straddles 1 January as one bucket', () => {
    // ISO week 1 of 2026 runs Monday 2025-12-29 to Sunday 2026-01-04.
    expect(isoWeekNumber(utc('2025-12-29T00:00:00Z'))).toBe(
      isoWeekNumber(utc('2026-01-04T23:59:00Z')),
    );
    // 2020 has an ISO week 53: Monday 2020-12-28 to Sunday 2021-01-03.
    const week53 = isoWeekNumber(utc('2020-12-28T00:00:00Z'));
    expect(isoWeekNumber(utc('2021-01-03T12:00:00Z'))).toBe(week53);
    expect(isoWeekNumber(utc('2021-01-04T00:00:00Z'))).toBe(week53 + 1);
    expect(week53 - isoWeekNumber(utc('2019-12-30T00:00:00Z'))).toBe(52);
  });

  it('handles 29 February', () => {
    expect(isoWeekNumber(utc('2024-02-29T12:00:00Z'))).toBe(
      isoWeekNumber(utc('2024-02-26T00:00:00Z')),
    );
    expect(isoWeekNumber(utc('2024-03-03T23:59:00Z'))).toBe(
      isoWeekNumber(utc('2024-02-26T00:00:00Z')),
    );
  });

  it('places 1970-01-01 (a Thursday) in week 0', () => {
    expect(isoWeekNumber(0)).toBe(0);
    expect(isoWeekNumber(utc('1970-01-04T23:59:00Z'))).toBe(0);
    expect(isoWeekNumber(utc('1970-01-05T00:00:00Z'))).toBe(1);
  });
});

describe('utcMonthNumber', () => {
  it('runs on across years', () => {
    expect(
      utcMonthNumber(utc('2026-01-01T00:00:00Z')) - utcMonthNumber(utc('2025-12-31T23:59:59Z')),
    ).toBe(1);
    expect(utcMonthNumber(utc('2024-02-29T23:59:59Z'))).toBe(2024 * 12 + 1);
    expect(utcMonthNumber(utc('2024-03-01T00:00:00Z'))).toBe(2024 * 12 + 2);
  });

  it('is NaN outside the Date range', () => {
    expect(utcMonthNumber(9e15)).toBeNaN();
  });
});
