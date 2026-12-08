import { describe, expect, it } from 'vitest';
import {
  DRIVE_VERSION_KEEP_DAYS,
  DRIVE_VERSION_KEEP_MONTHS,
  DRIVE_VERSION_KEEP_WEEKS,
  LOCAL_VERSION_KEEP_DAYS,
  LOCAL_VERSION_KEEP_NEWEST,
  type RetentionCandidate,
  selectDriveVersionsToKeep,
  selectLocalVersionsToKeep,
} from './retention';

/** B11v V4 (local rows) and V8 (Drive manifests): which versions retention keeps. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Tuesday 2026-12-08 12:00 UTC. */
const NOW = Date.parse('2026-12-08T12:00:00Z');
const at = (iso: string): number => Date.parse(iso);
const v = (versionId: string, createdAt: number): RetentionCandidate => ({ versionId, createdAt });
const sorted = (set: ReadonlySet<string>): string[] => [...set].sort();

describe('selectLocalVersionsToKeep (V4)', () => {
  it('has the documented constants', () => {
    expect(LOCAL_VERSION_KEEP_NEWEST).toBe(20);
    expect(LOCAL_VERSION_KEEP_DAYS).toBe(7);
  });

  it('keeps nothing of nothing and everything up to twenty rows', () => {
    expect(selectLocalVersionsToKeep([], NOW, 'UTC').size).toBe(0);
    expect(sorted(selectLocalVersionsToKeep([v('a', NOW - 400 * DAY)], NOW, 'UTC'))).toEqual(['a']);
    const twenty = Array.from({ length: 20 }, (_, i) =>
      v(`r${String(i).padStart(2, '0')}`, NOW - (30 + i) * DAY),
    );
    expect(selectLocalVersionsToKeep(twenty, NOW, 'UTC').size).toBe(20);
  });

  it('keeps the newest twenty whatever their age', () => {
    // 40 rows, one per day from 8 days ago backwards: none is in the 7-day window.
    const rows = Array.from({ length: 40 }, (_, i) =>
      v(`r${String(i).padStart(2, '0')}`, NOW - (8 + i) * DAY),
    );
    const keep = selectLocalVersionsToKeep(rows, NOW, 'UTC');
    expect(keep.size).toBe(20);
    expect(sorted(keep)).toEqual(rows.slice(0, 20).map((row) => row.versionId));
  });

  it('adds the newest row of each local day in the last seven days, today included', () => {
    // 25 rows this morning push every older row out of the newest twenty.
    const today = Array.from({ length: 25 }, (_, i) =>
      v(`t${String(i).padStart(2, '0')}`, NOW - i * MINUTE),
    );
    const older: RetentionCandidate[] = [];
    for (let age = 1; age <= 6; age++) {
      older.push(
        v(`d${String(age)}-am`, NOW - age * DAY - 3 * HOUR),
        v(`d${String(age)}-pm`, NOW - age * DAY + 3 * HOUR),
      );
    }
    older.push(v('d7', NOW - 7 * DAY), v('d9', NOW - 9 * DAY));
    const keep = selectLocalVersionsToKeep([...older, ...today], NOW, 'UTC');
    const expected = [
      ...today.slice(0, 20).map((row) => row.versionId),
      'd1-pm',
      'd2-pm',
      'd3-pm',
      'd4-pm',
      'd5-pm',
      'd6-pm',
    ];
    expect(sorted(keep)).toEqual(expected.sort());
  });

  it('buckets by the local calendar day of the given zone', () => {
    const newer = Array.from({ length: 20 }, (_, i) =>
      v(`n${String(i).padStart(2, '0')}`, NOW - i * MINUTE),
    );
    // 10:30Z and 11:30Z on 5 December are one UTC day but two days in Auckland (NZDT, UTC+13).
    const late = v('late', at('2026-12-05T10:30:00Z'));
    const early = v('early', at('2026-12-05T11:30:00Z'));
    const rows = [...newer, late, early];
    expect(selectLocalVersionsToKeep(rows, NOW, 'UTC').has('late')).toBe(false);
    expect(selectLocalVersionsToKeep(rows, NOW, 'UTC').has('early')).toBe(true);
    const auckland = selectLocalVersionsToKeep(rows, NOW, 'Pacific/Auckland');
    expect(auckland.has('late')).toBe(true);
    expect(auckland.has('early')).toBe(true);
  });

  it('counts a row dated in the future as newest and keeps today’s own newest row too', () => {
    const today = Array.from({ length: 25 }, (_, i) =>
      v(`t${String(i).padStart(2, '0')}`, NOW - i * MINUTE),
    );
    const future = v('future', NOW + 3 * DAY);
    const keep = selectLocalVersionsToKeep([...today, future], NOW, 'UTC');
    expect(keep.has('future')).toBe(true);
    expect(keep.has('t00')).toBe(true);
    expect(keep.size).toBe(20);
  });

  it('breaks createdAt ties on versionId, so every device keeps the same rows', () => {
    const rows = Array.from({ length: 21 }, (_, i) =>
      v(`v${String(i).padStart(2, '0')}`, NOW - 10 * DAY),
    );
    const keep = selectLocalVersionsToKeep([...rows].reverse(), NOW, 'UTC');
    expect(keep.has('v00')).toBe(false);
    expect(keep.size).toBe(20);
  });
});

describe('selectDriveVersionsToKeep (V8)', () => {
  it('has the documented constants', () => {
    expect([DRIVE_VERSION_KEEP_DAYS, DRIVE_VERSION_KEEP_WEEKS, DRIVE_VERSION_KEEP_MONTHS]).toEqual([
      7, 8, 12,
    ]);
  });

  it('keeps nothing of nothing and always keeps the latest manifest', () => {
    expect(selectDriveVersionsToKeep([], NOW).size).toBe(0);
    expect(sorted(selectDriveVersionsToKeep([v('old', NOW - 800 * DAY)], NOW))).toEqual(['old']);
  });

  it('keeps the oldest manifest of today and the latest one', () => {
    const keep = selectDriveVersionsToKeep(
      [
        v('a', at('2026-12-08T01:00:00Z')),
        v('b', at('2026-12-08T05:00:00Z')),
        v('c', at('2026-12-08T09:00:00Z')),
      ],
      NOW,
    );
    expect(sorted(keep)).toEqual(['a', 'c']);
  });

  it('keeps the oldest of each UTC day (7), ISO week (8) and month (12)', () => {
    const manifests = [
      v('m01', at('2025-12-15T10:00:00Z')), // December 2025: 12 months back, out of every window
      v('m02', at('2026-01-10T10:00:00Z')), // oldest of January 2026 (11 months back)
      v('m03', at('2026-01-20T10:00:00Z')),
      v('m04', at('2026-10-20T10:00:00Z')), // oldest of the ISO week of 19 October (7 weeks back) and of October
      v('m05', at('2026-10-22T10:00:00Z')),
      v('m06', at('2026-11-30T10:00:00Z')), // oldest of the week of 30 November and of November
      v('m07', at('2026-12-01T10:00:00Z')), // 7 days back: out of the day window, but the oldest of December
      v('m08', at('2026-12-02T08:00:00Z')), // oldest of 2 December (6 days back)
      v('m09', at('2026-12-02T20:00:00Z')),
      v('m10', at('2026-12-08T09:00:00Z')), // today, and the latest
    ];
    const keep = selectDriveVersionsToKeep([...manifests].reverse(), NOW);
    expect(sorted(keep)).toEqual(['m02', 'm04', 'm06', 'm07', 'm08', 'm10']);
  });

  it('drops what is eight weeks or twelve months back unless another bucket keeps it', () => {
    const keep = selectDriveVersionsToKeep(
      [
        v('latest', NOW - HOUR),
        v('oct1', at('2026-10-01T10:00:00Z')), // the oldest of October
        v('week8', at('2026-10-14T10:00:00Z')), // the week of 12 October is 8 weeks back
        v('week7', at('2026-10-19T10:00:00Z')), // the week of 19 October is 7 weeks back
        v('month12', at('2025-12-31T23:00:00Z')), // December 2025 is 12 months back
        v('month11', at('2026-01-31T23:00:00Z')), // January 2026 is 11 months back
      ],
      NOW,
    );
    expect(sorted(keep)).toEqual(['latest', 'month11', 'oct1', 'week7']);
  });

  it('keeps every manifest created after the response date, and none of them takes a bucket (fix round 1)', () => {
    const earlier = v('earlier', NOW - HOUR);
    const skewed = v('skewed', NOW + 2 * DAY);
    const newest = v('newest', NOW + 3 * DAY);
    expect(sorted(selectDriveVersionsToKeep([earlier, skewed, newest], NOW))).toEqual([
      'earlier',
      'newest',
      'skewed',
    ]);
    // A manifest a second after the response date does not take today's bucket from the oldest manifest of today.
    const second = v('second', NOW + 1000);
    expect(sorted(selectDriveVersionsToKeep([second, earlier], NOW))).toEqual([
      'earlier',
      'second',
    ]);
    expect(sorted(selectDriveVersionsToKeep([v('only', NOW + 1000)], NOW))).toEqual(['only']);
  });

  it('P5: a manifest created just after a whole-second response date keeps the next day it owns (fix round 1)', () => {
    // Drive stamps createdTime in milliseconds; the listing's HTTP `Date` has whole seconds.
    const m0 = v('m0', at('2026-12-08T01:00:00Z'));
    const m1 = v('m1', at('2026-12-09T00:00:00.100Z')); // the oldest manifest of 9 December
    const m2 = v('m2', at('2026-12-09T00:00:00.400Z')); // the latest
    const all = [m0, m1, m2];
    expect(sorted(selectDriveVersionsToKeep(all, at('2026-12-08T23:59:59Z')))).toEqual([
      'm0',
      'm1',
      'm2',
    ]);
    // A device whose listing is dated two seconds or an hour later keeps the same set.
    for (const later of ['2026-12-09T00:00:01Z', '2026-12-09T01:00:00Z']) {
      expect(sorted(selectDriveVersionsToKeep(all, at(later)))).toEqual(['m0', 'm1', 'm2']);
    }
  });

  it('breaks createdAt ties on the id, so every device keeps the same manifest', () => {
    const t = NOW - 2 * HOUR;
    const keep = selectDriveVersionsToKeep([v('b', t), v('a', t), v('z', NOW - HOUR)], NOW);
    expect(sorted(keep)).toEqual(['a', 'z']);
  });

  it('agrees whichever device prunes first: an early prune never drops what a later one keeps', () => {
    // A deterministic spread of manifests over two years (MINSTD, exact in doubles).
    let seed = 7;
    const random = (): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed / 2_147_483_647;
    };
    const manifests = Array.from({ length: 400 }, (_, i) =>
      v(`f${String(i).padStart(3, '0')}`, NOW - Math.floor(random() * 730 * DAY)),
    );
    for (const later of [0, HOUR, DAY, 9 * DAY, 40 * DAY, 200 * DAY]) {
      const first = selectDriveVersionsToKeep(manifests, NOW);
      const remaining = manifests.filter((m) => first.has(m.versionId));
      const second = selectDriveVersionsToKeep(remaining, NOW + later);
      expect(sorted(second)).toEqual(sorted(selectDriveVersionsToKeep(manifests, NOW + later)));
    }
    // Pruning is idempotent at a fixed time.
    const once = selectDriveVersionsToKeep(manifests, NOW);
    const twice = selectDriveVersionsToKeep(
      manifests.filter((m) => once.has(m.versionId)),
      NOW,
    );
    expect(sorted(twice)).toEqual(sorted(once));
  });
});
