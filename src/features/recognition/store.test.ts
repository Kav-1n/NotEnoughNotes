import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LocalStore } from '@/storage';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import {
  clearHandwriting,
  hwrKey,
  parseHwrLine,
  parseMarker,
  readMarker,
  readPageHwr,
  readPageLines,
  sameModified,
  writeMarker,
  writePageLines,
  type HwrLine,
} from './store';

const line = (text: string, strokeIds: string[] = ['s1']): HwrLine => ({
  v: 1,
  model: 'm@r',
  text,
  bounds: { x: 1, y: 2, w: 30, h: 12 },
  strokeIds,
});

describe('parseHwrLine', () => {
  it('accepts a v1 line', () => {
    expect(parseHwrLine(line('hello'))).toEqual(line('hello'));
  });

  it.each([
    ['null', null],
    ['another version', { ...line('a'), v: 2 }],
    ['no model', { ...line('a'), model: 1 }],
    ['no text', { ...line('a'), text: null }],
    ['bad bounds', { ...line('a'), bounds: { x: 0, y: 0, w: -1, h: 2 } }],
    ['infinite bounds', { ...line('a'), bounds: { x: Infinity, y: 0, w: 1, h: 2 } }],
    ['no bounds', { ...line('a'), bounds: null }],
    ['stroke ids not an array', { ...line('a'), strokeIds: 's1' }],
    ['a stroke id that is not a string', { ...line('a'), strokeIds: ['s1', 2] }],
  ])('rejects %s', (_name, value) => {
    expect(parseHwrLine(value)).toBeNull();
  });
});

describe('parseMarker and sameModified', () => {
  it('accepts a v1 marker and rejects bad maps', () => {
    const marker = { v: 1, model: 'm@r', modified: { devA: 3 } };
    expect(parseMarker(marker)).toEqual(marker);
    expect(parseMarker({ ...marker, v: 2 })).toBeNull();
    expect(parseMarker({ ...marker, model: null })).toBeNull();
    expect(parseMarker({ ...marker, modified: [3] })).toBeNull();
    expect(parseMarker({ ...marker, modified: null })).toBeNull();
    expect(parseMarker({ ...marker, modified: { devA: '3' } })).toBeNull();
    expect(parseMarker('marker')).toBeNull();
  });

  it('compares modified maps by entries', () => {
    expect(sameModified({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(sameModified({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameModified({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameModified({ a: 1 }, { b: 1 })).toBe(false);
  });
});

describe('derived lines', () => {
  let handle: TestServicesHandle;
  let store: LocalStore;

  beforeEach(async () => {
    handle = await createTestServices();
    store = handle.services.store;
  });

  afterEach(async () => {
    await handle.dispose();
  });

  it('writes a line and deletes the stale ones in one transaction', async () => {
    await writePageLines(store, 'p1', { hash: 'h1', line: line('one') }, []);
    await writePageLines(store, 'p1', { hash: 'h2', line: line('two') }, []);
    await writePageLines(store, 'p2', { hash: 'h1', line: line('other page') }, []);
    await writePageLines(store, 'p1', { hash: 'h3', line: line('three') }, ['h1', 'h2']);
    expect([...(await readPageLines(store, 'p1')).entries()]).toEqual([['h3', line('three')]]);
    expect([...(await readPageLines(store, 'p2')).keys()]).toEqual(['h1']);
  });

  it('deletes stale lines without a write, and does nothing for an empty change', async () => {
    await writePageLines(store, 'p1', { hash: 'h1', line: line('one') }, []);
    await writePageLines(store, 'p1', null, []);
    expect((await readPageHwr(store, 'p1')).hashes).toEqual(['h1']);
    await writePageLines(store, 'p1', null, ['h1']);
    expect((await readPageHwr(store, 'p1')).hashes).toEqual([]);
  });

  it('leaves invalid stored values out of the lines but keeps their keys as stale candidates', async () => {
    await store.tx(['derived'], 'readwrite', (t) =>
      t.objectStore('derived').put({ v: 9 }, hwrKey('p1', 'bad')),
    );
    expect((await readPageLines(store, 'p1')).size).toBe(0);
    expect((await readPageHwr(store, 'p1')).hashes).toEqual(['bad']);
  });

  it('round-trips a notebook marker', async () => {
    expect(await readMarker(store, 'nb1')).toBeNull();
    const marker = { v: 1, model: 'm@r', modified: { devA: 5 } } as const;
    await writeMarker(store, 'nb1', marker);
    expect(await readMarker(store, 'nb1')).toEqual(marker);
  });

  it('clears every line and marker but nothing else in derived', async () => {
    await writePageLines(store, 'p1', { hash: 'h1', line: line('one') }, []);
    await writePageLines(store, 'p2', { hash: 'h2', line: line('two') }, []);
    await writeMarker(store, 'nb1', { v: 1, model: 'm@r', modified: {} });
    await store.tx(['derived'], 'readwrite', (t) =>
      t.objectStore('derived').put({ v: 1 }, ['pdfText', 'blob', '0']),
    );
    await clearHandwriting(store);
    expect((await readPageHwr(store, 'p1')).hashes).toEqual([]);
    expect((await readPageHwr(store, 'p2')).hashes).toEqual([]);
    expect(await readMarker(store, 'nb1')).toBeNull();
    const pdf = await store.tx(['derived'], 'readonly', (t) =>
      t.objectStore('derived').get(['pdfText', 'blob', '0']),
    );
    expect(pdf).toEqual({ v: 1 });
  });
});
