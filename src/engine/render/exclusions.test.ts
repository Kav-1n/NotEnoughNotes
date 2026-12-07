import { describe, expect, it } from 'vitest';
import { createTileExclusions } from './exclusions';

describe('seam 2026-12-07 excludeFromTiles: ref-counted tile exclusions', () => {
  it('keeps an id excluded until every holder has unsubscribed', () => {
    const changes: string[] = [];
    const ex = createTileExclusions((pageId, ids) => changes.push(`${pageId}:${ids.join(',')}`));
    const offA = ex.exclude('p1', ['s1', 's2']);
    const offB = ex.exclude('p1', ['s2', 's3']);
    expect(changes).toEqual(['p1:s1,s2', 'p1:s3']);
    expect([...ex.excluded('p1')].sort()).toEqual(['s1', 's2', 's3']);
    offA();
    expect(ex.isExcluded('p1', 's1')).toBe(false);
    expect(ex.isExcluded('p1', 's2')).toBe(true);
    offA();
    expect(ex.isExcluded('p1', 's2')).toBe(true);
    offB();
    expect(ex.isExcluded('p1', 's2')).toBe(false);
    expect(ex.excluded('p1').size).toBe(0);
    expect(changes).toEqual(['p1:s1,s2', 'p1:s3', 'p1:s1', 'p1:s2,s3']);
  });

  it('scopes ids per page and counts duplicate ids in one call once', () => {
    const ex = createTileExclusions(() => undefined);
    const off = ex.exclude('p1', ['x', 'x']);
    expect(ex.isExcluded('p2', 'x')).toBe(false);
    off();
    expect(ex.isExcluded('p1', 'x')).toBe(false);
  });

  it('survives a throwing change listener', () => {
    const ex = createTileExclusions(() => {
      throw new Error('boom');
    });
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      const off = ex.exclude('p1', ['a']);
      expect(ex.isExcluded('p1', 'a')).toBe(true);
      off();
    } finally {
      console.error = original;
    }
    expect(errors).toHaveLength(2);
  });
});
