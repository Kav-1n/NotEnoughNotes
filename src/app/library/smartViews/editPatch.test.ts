import { describe, expect, it } from 'vitest';
import type { SmartViewRecord } from '@/model';
import { smartViewEditPatch } from './editPatch';

const baseRecord: SmartViewRecord = {
  id: 'sv-1',
  name: 'Exam Prep',
  order: 'a0',
  createdAt: { ms: 1000, counter: 0 },
  tags: ['t1', 't2'],
  tagMode: 'any',
  starred: true,
  dateField: 'edited',
  datePreset: 'last7d',
  dateFrom: null,
  dateTo: null,
};

describe('smartViewEditPatch — [LIB-5] (B9b-fix R1)', () => {
  it('returns {} when nothing changed, including outer whitespace on name', () => {
    expect(
      smartViewEditPatch(baseRecord, {
        name: '  Exam Prep  ',
        tags: ['t2', 't1'],
        tagMode: 'any',
        starred: true,
        dateField: 'edited',
        datePreset: 'last7d',
        dateFrom: null,
        dateTo: null,
      }),
    ).toEqual({});
  });

  it('includes only each changed field individually', () => {
    const baseAfter = {
      name: baseRecord.name,
      tags: baseRecord.tags,
      tagMode: baseRecord.tagMode,
      starred: baseRecord.starred,
      dateField: baseRecord.dateField,
      datePreset: baseRecord.datePreset,
      dateFrom: baseRecord.dateFrom,
      dateTo: baseRecord.dateTo,
    };

    expect(smartViewEditPatch(baseRecord, { ...baseAfter, name: '  Finals  ' })).toEqual({
      name: 'Finals',
    });
    expect(smartViewEditPatch(baseRecord, { ...baseAfter, tagMode: 'all' })).toEqual({
      tagMode: 'all',
    });
    expect(smartViewEditPatch(baseRecord, { ...baseAfter, starred: false })).toEqual({
      starred: false,
    });
    expect(smartViewEditPatch(baseRecord, { ...baseAfter, dateField: 'created' })).toEqual({
      dateField: 'created',
    });
    expect(smartViewEditPatch(baseRecord, { ...baseAfter, datePreset: 'today' })).toEqual({
      datePreset: 'today',
    });
    expect(
      smartViewEditPatch(baseRecord, {
        ...baseAfter,
        datePreset: 'custom',
        dateFrom: '2026-03-01',
        dateTo: '2026-03-10',
      }),
    ).toEqual({
      datePreset: 'custom',
      dateFrom: '2026-03-01',
      dateTo: '2026-03-10',
    });
  });

  it('computes sorted deduplicated tagsAdded and tagsRemoved deltas', () => {
    const baseAfter = {
      name: baseRecord.name,
      tags: baseRecord.tags,
      tagMode: baseRecord.tagMode,
      starred: baseRecord.starred,
      dateField: baseRecord.dateField,
      datePreset: baseRecord.datePreset,
      dateFrom: baseRecord.dateFrom,
      dateTo: baseRecord.dateTo,
    };

    expect(
      smartViewEditPatch(baseRecord, { ...baseAfter, tags: ['t1', 't2', 't9', 't3', 't9'] }),
    ).toEqual({
      tagsAdded: ['t3', 't9'],
    });

    expect(smartViewEditPatch(baseRecord, { ...baseAfter, tags: ['t2'] })).toEqual({
      tagsRemoved: ['t1'],
    });

    expect(smartViewEditPatch(baseRecord, { ...baseAfter, tags: ['t2', 't9', 't3'] })).toEqual({
      tagsAdded: ['t3', 't9'],
      tagsRemoved: ['t1'],
    });
  });
});
