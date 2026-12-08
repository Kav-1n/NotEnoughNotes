import { describe, expect, it } from 'vitest';
import type { NotebookEntry } from '@/model';
import { evaluateSmartView, hasActivePredicate } from './evaluate';
import type { SmartViewFilter } from './types';

function makeNotebook(
  id: string,
  overrides: {
    readonly title?: string;
    readonly starred?: boolean;
    readonly tags?: readonly string[];
    readonly createdMs?: number;
    readonly lastModifiedMs?: number | null;
    readonly deletedAtMs?: number;
    readonly purgedAtMs?: number;
  } = {},
): NotebookEntry {
  const createdMs = overrides.createdMs ?? Date.parse('2026-03-08T12:00:00Z');
  return {
    id,
    title: overrides.title ?? `Notebook ${id}`,
    folder: null,
    order: 'a0',
    cover: { kind: 'page1' },
    starred: overrides.starred ?? false,
    tags: [...(overrides.tags ?? [])],
    createdAt: { ms: createdMs, counter: 0 },
    pageCount: 1,
    modified: {},
    lastModifiedMs: overrides.lastModifiedMs === undefined ? createdMs : overrides.lastModifiedMs,
    ...(overrides.deletedAtMs !== undefined
      ? { deletedAt: { ms: overrides.deletedAtMs, counter: 0 } }
      : {}),
    ...(overrides.purgedAtMs !== undefined
      ? {
          deletedAt: { ms: overrides.deletedAtMs ?? createdMs, counter: 0 },
          purgedAt: { ms: overrides.purgedAtMs, counter: 0 },
          purgeOf: { ms: overrides.deletedAtMs ?? createdMs, counter: 0 },
        }
      : {}),
  };
}

const baseFilter: SmartViewFilter = {
  tags: [],
  tagMode: 'any',
  starred: null,
  dateField: null,
  datePreset: null,
  dateFrom: null,
  dateTo: null,
};

describe('src/app/library/smartViews/evaluate — [LIB-5]', () => {
  it('detects active predicates and treats empty filters as matching all active notebooks', () => {
    expect(hasActivePredicate(baseFilter)).toBe(false);
    expect(
      hasActivePredicate({
        ...baseFilter,
        dateField: 'edited',
        datePreset: 'custom',
        dateFrom: null,
        dateTo: null,
      }),
    ).toBe(false);
    expect(hasActivePredicate({ ...baseFilter, tags: ['t1'] })).toBe(true);
    expect(hasActivePredicate({ ...baseFilter, starred: false })).toBe(true);
    expect(hasActivePredicate({ ...baseFilter, dateField: 'created', datePreset: 'today' })).toBe(
      true,
    );

    const active = makeNotebook('a');
    const trashed = makeNotebook('b', { deletedAtMs: Date.parse('2026-03-08T10:00:00Z') });
    const purged = makeNotebook('c', { purgedAtMs: Date.parse('2026-03-08T11:00:00Z') });

    const res = evaluateSmartView(baseFilter, [active, trashed, purged], {
      nowMs: Date.parse('2026-03-08T15:00:00Z'),
      timeZone: 'UTC',
    });
    expect(res.map((n) => n.id)).toEqual(['a']);
  });

  it('evaluates tag (any/all), starred (true/false/null), and logical AND combination', () => {
    const n1 = makeNotebook('1', { starred: true, tags: ['calc', 'exam'] });
    const n2 = makeNotebook('2', { starred: true, tags: ['calc'] });
    const n3 = makeNotebook('3', { starred: false, tags: ['exam'] });
    const n4 = makeNotebook('4', { starred: false, tags: ['bio'] });
    const all = [n1, n2, n3, n4];
    const opts = { nowMs: Date.parse('2026-03-08T12:00:00Z'), timeZone: 'UTC' };

    expect(
      evaluateSmartView({ ...baseFilter, tags: ['calc', 'exam'], tagMode: 'any' }, all, opts).map(
        (n) => n.id,
      ),
    ).toEqual(['1', '2', '3']);

    expect(
      evaluateSmartView({ ...baseFilter, tags: ['calc', 'exam'], tagMode: 'all' }, all, opts).map(
        (n) => n.id,
      ),
    ).toEqual(['1']);

    expect(evaluateSmartView({ ...baseFilter, starred: true }, all, opts).map((n) => n.id)).toEqual(
      ['1', '2'],
    );

    expect(
      evaluateSmartView({ ...baseFilter, starred: false }, all, opts).map((n) => n.id),
    ).toEqual(['3', '4']);

    expect(
      evaluateSmartView(
        { ...baseFilter, tags: ['calc', 'exam'], tagMode: 'any', starred: false },
        all,
        opts,
      ).map((n) => n.id),
    ).toEqual(['3']);
  });

  it('evaluates edited vs created and today/last7d/last30d/custom across UTC, America/Los_Angeles (DST), Asia/Tokyo, and Pacific/Auckland', () => {
    // 2026-03-08T06:30:00Z:
    // - UTC: 2026-03-08
    // - America/Los_Angeles (UTC-8 before 2am PST->PDT): 2026-03-07 22:30
    // - Asia/Tokyo (UTC+9): 2026-03-08 15:30
    // - Pacific/Auckland (UTC+13): 2026-03-08 19:30
    const boundaryTs = Date.parse('2026-03-08T06:30:00Z');
    const nowUtcMarch8 = Date.parse('2026-03-08T10:30:00Z'); // LA: 2026-03-08 03:30 PDT, Auckland: 2026-03-08 23:30 NZDT

    const nbBoundary = makeNotebook('boundary', {
      createdMs: boundaryTs,
      lastModifiedMs: Date.parse('2026-03-01T12:00:00Z'),
    });
    const nbSevenDaysAgoUtc = makeNotebook('7d', {
      createdMs: Date.parse('2026-03-02T12:00:00Z'),
      lastModifiedMs: Date.parse('2026-03-02T12:00:00Z'),
    });
    const nbEightDaysAgoUtc = makeNotebook('8d', {
      createdMs: Date.parse('2026-03-01T12:00:00Z'),
      lastModifiedMs: Date.parse('2026-03-01T12:00:00Z'),
    });
    const nbThirtyDaysAgo = makeNotebook('30d', {
      createdMs: Date.parse('2026-02-07T12:00:00Z'),
      lastModifiedMs: Date.parse('2026-02-07T12:00:00Z'),
    });
    const nbThirtyOneDaysAgo = makeNotebook('31d', {
      createdMs: Date.parse('2026-02-06T12:00:00Z'),
      lastModifiedMs: Date.parse('2026-02-06T12:00:00Z'),
    });
    const list = [
      nbBoundary,
      nbSevenDaysAgoUtc,
      nbEightDaysAgoUtc,
      nbThirtyDaysAgo,
      nbThirtyOneDaysAgo,
    ];

    // 'today' on createdAt: boundaryTs is 2026-03-07 in Los Angeles, 2026-03-08 in UTC/Tokyo/Auckland
    for (const tz of ['UTC', 'Asia/Tokyo', 'Pacific/Auckland']) {
      expect(
        evaluateSmartView({ ...baseFilter, dateField: 'created', datePreset: 'today' }, list, {
          nowMs: nowUtcMarch8,
          timeZone: tz,
        }).map((n) => n.id),
      ).toEqual(['boundary']);
    }
    expect(
      evaluateSmartView({ ...baseFilter, dateField: 'created', datePreset: 'today' }, list, {
        nowMs: nowUtcMarch8,
        timeZone: 'America/Los_Angeles',
      }),
    ).toEqual([]);

    // Auckland ahead of UTC: at 2026-03-08T12:00:00Z, Auckland is 2026-03-09 01:00
    expect(
      evaluateSmartView({ ...baseFilter, dateField: 'created', datePreset: 'today' }, list, {
        nowMs: Date.parse('2026-03-08T12:00:00Z'),
        timeZone: 'Pacific/Auckland',
      }),
    ).toEqual([]);

    // 'last7d' across DST spring-forward in America/Los_Angeles (2026-03-08) and fall-back (2026-11-01)
    expect(
      evaluateSmartView({ ...baseFilter, dateField: 'created', datePreset: 'last7d' }, list, {
        nowMs: nowUtcMarch8,
        timeZone: 'America/Los_Angeles',
      }).map((n) => n.id),
    ).toEqual(['boundary', '7d']);

    const fallBackNow = Date.parse('2026-11-02T06:00:00Z'); // 2026-11-01 22:00 PST in LA
    const nbFall6d = makeNotebook('fall-6d', { createdMs: Date.parse('2026-10-26T15:00:00Z') }); // Oct 26 LA
    const nbFall7d = makeNotebook('fall-7d', { createdMs: Date.parse('2026-10-25T15:00:00Z') }); // Oct 25 LA
    expect(
      evaluateSmartView(
        { ...baseFilter, dateField: 'created', datePreset: 'last7d' },
        [nbFall6d, nbFall7d],
        { nowMs: fallBackNow, timeZone: 'America/Los_Angeles' },
      ).map((n) => n.id),
    ).toEqual(['fall-6d']);

    // 'last30d' on editedAt
    expect(
      evaluateSmartView({ ...baseFilter, dateField: 'edited', datePreset: 'last30d' }, list, {
        nowMs: nowUtcMarch8,
        timeZone: 'UTC',
      }).map((n) => n.id),
    ).toEqual(['boundary', '7d', '8d', '30d']);

    // 'custom' inclusive bounds
    expect(
      evaluateSmartView(
        {
          ...baseFilter,
          dateField: 'created',
          datePreset: 'custom',
          dateFrom: '2026-03-01',
          dateTo: '2026-03-07',
        },
        list,
        { nowMs: nowUtcMarch8, timeZone: 'America/Los_Angeles' },
      ).map((n) => n.id),
    ).toEqual(['boundary', '7d', '8d']);
  });
});
