import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createSearchCore, parseQuery, tagDisplayName } from './core';
import type { NotebookMetaInput, PageTextInput } from './types';

function meta(partial: Partial<NotebookMetaInput> = {}): NotebookMetaInput {
  return { title: '', tags: [], trashed: false, pages: [], ...partial };
}

function page(pageId: string, text: Partial<Omit<PageTextInput, 'pageId'>>): PageTextInput {
  return { pageId, typed: '', pdf: '', hwr: '', ...text };
}

function seeded() {
  const core = createSearchCore();
  core.setNotebook(
    'nb1',
    meta({ title: 'Biology lecture', tags: ['#school'], pages: ['a', 'b', 'c'] }),
  );
  core.replacePages('nb1', [
    page('a', { typed: 'Photosynthesis converts light into chemical energy.' }),
    page('b', { pdf: 'Mitochondria are the powerhouse of the cell.' }),
    page('c', { hwr: 'remember the quiz on friday' }),
  ]);
  core.setNotebook('nb2', meta({ title: 'Groceries', tags: ['home', 'weekly'], pages: ['d'] }));
  core.replacePages('nb2', [page('d', { typed: 'Milk, eggs, bread and biology textbook' })]);
  return core;
}

describe('createSearchCore', () => {
  it('finds titles, tags and each page source', () => {
    const core = seeded();
    const title = core.query('biology');
    expect(title.hits[0]).toMatchObject({ kind: 'notebook', notebookId: 'nb1', source: 'title' });
    expect(title.hits.map((h) => h.id)).toContain('p:d:typed');

    expect(core.query('powerhouse').hits).toEqual([
      expect.objectContaining({ id: 'p:b:pdf', pageId: 'b', pageNo: 2, source: 'pdf' }),
    ]);
    expect(core.query('quiz').hits[0]).toMatchObject({ source: 'hwr', pageNo: 3 });
    expect(core.query('weekly').hits[0]).toMatchObject({ kind: 'notebook', source: 'tag' });
  });

  it('matches prefixes, and fuzzy only for terms of 4+ characters', () => {
    const core = seeded();
    expect(core.query('photo').hits.map((h) => h.id)).toEqual(['p:a:typed']);
    // One typo in a long term matches; short terms match exactly.
    expect(core.query('mitochondira').hits.map((h) => h.id)).toEqual(['p:b:pdf']);
    expect(core.query('qiz').hits).toEqual([]);
    expect(core.query('quz').hits).toEqual([]);
  });

  it('combines with AND, falling back to OR as partial', () => {
    const core = seeded();
    const both = core.query('milk eggs');
    expect(both.partial).toBe(false);
    expect(both.hits.map((h) => h.id)).toEqual(['p:d:typed']);

    const neither = core.query('milk powerhouse');
    expect(neither.partial).toBe(true);
    expect(neither.hits.map((h) => h.id).sort()).toEqual(['p:b:pdf', 'p:d:typed']);
    expect(neither.hits.every((h) => h.partial)).toBe(true);
  });

  it('filters by #tag, alone or with terms', () => {
    const core = seeded();
    expect(core.query('#school').hits).toEqual([
      expect.objectContaining({ kind: 'notebook', notebookId: 'nb1', source: 'tag' }),
    ]);
    expect(core.query('#sch').hits.map((h) => h.notebookId)).toEqual(['nb1']);
    const scoped = core.query('#home biology');
    expect(scoped.hits.map((h) => h.notebookId)).toEqual(['nb2']);
    expect(core.query('#nothing').hits).toEqual([]);
    expect(parseQuery('#Café  notes').tags).toEqual(['cafe']);
    expect(tagDisplayName('##work')).toBe('work');
  });

  it('ranks titles above tags above text', () => {
    const core = createSearchCore();
    core.setNotebook('t', meta({ title: 'Orchid', pages: [] }));
    core.setNotebook('g', meta({ title: 'Plants', tags: ['orchid'], pages: [] }));
    core.setNotebook('x', meta({ title: 'Misc', pages: ['p'] }));
    core.replacePages('x', [page('p', { typed: 'orchid' })]);
    expect(core.query('orchid').hits.map((h) => h.notebookId)).toEqual(['t', 'g', 'x']);
  });

  it('hides trashed notebooks and pages', () => {
    const core = seeded();
    core.setNotebook('nb1', meta({ title: 'Biology lecture', pages: ['a', 'c'] }));
    expect(core.query('powerhouse').hits).toEqual([]);
    expect(core.query('quiz').hits[0]).toMatchObject({ pageNo: 2 });
    core.setNotebook('nb1', meta({ title: 'Biology lecture', trashed: true, pages: ['a', 'c'] }));
    expect(core.query('photosynthesis').hits).toEqual([]);
    expect(core.query('lecture').hits).toEqual([]);
  });

  it('counts before the filter and the limit', () => {
    const core = seeded();
    const all = core.query('biology');
    expect(all.counts).toEqual({ all: 2, notebooks: 1, textPdf: 1, handwriting: 0 });
    const filtered = core.query('biology', { filter: 'textPdf' });
    expect(filtered.hits.map((h) => h.id)).toEqual(['p:d:typed']);
    expect(filtered.counts.all).toBe(2);
    expect(core.query('biology', { limit: 1 }).hits).toHaveLength(1);
    expect(core.query('quiz', { filter: 'handwriting' }).hits).toHaveLength(1);
    expect(core.query('quiz', { filter: 'notebooks' }).hits).toHaveLength(0);
  });

  it('builds snippets with ranges on the matched field', () => {
    const core = seeded();
    const hit = core.query('chemical').hits[0];
    if (hit === undefined) throw new Error('no hit');
    expect(hit.snippet).toContain('chemical');
    const range = hit.ranges[0];
    if (range === undefined) throw new Error('no range');
    expect(hit.snippet.slice(range.start, range.end)).toBe('chemical');
  });

  it('finds a compatibility character by any form of the query (T14u)', () => {
    const core = createSearchCore();
    core.setNotebook('nb', meta({ title: 'Units', pages: ['a', 'b'] }));
    core.replacePages('nb', [
      page('a', { typed: 'Der Wert: 5 ㌥ gemessen' }),
      page('b', { typed: 'nichts' }),
    ]);
    for (const query of ['㌥', 'デシ', 'テシ']) {
      const result = core.query(query);
      expect(
        result.hits.map((h) => h.id),
        query,
      ).toEqual(['p:a:typed']);
      const hit = result.hits[0];
      if (hit === undefined) throw new Error('no hit');
      expect(
        hit.ranges.map((r) => hit.snippet.slice(r.start, r.end)),
        query,
      ).toEqual(['㌥']);
    }
  });

  it('round-trips through serialize and load', () => {
    const core = seeded();
    const json = core.serialize('nb1');
    expect(json).not.toBeNull();
    const fresh = createSearchCore();
    expect(fresh.load('nb1', json ?? '')?.sort()).toEqual(['a', 'b', 'c']);
    fresh.setNotebook(
      'nb1',
      meta({ title: 'Biology lecture', tags: ['#school'], pages: ['a', 'b', 'c'] }),
    );
    expect(fresh.query('powerhouse').hits.map((h) => h.id)).toEqual(['p:b:pdf']);
    expect(fresh.pageIds('nb1').sort()).toEqual(['a', 'b', 'c']);
  });

  it('rejects corrupt records', () => {
    const core = createSearchCore();
    expect(core.load('nb', '{not json')).toBeNull();
    expect(core.load('nb', '{"documentIds":{}}')).toBeNull();
    expect(core.load('nb', 'null')).toBeNull();
    expect(
      core.load('nb', JSON.stringify({ documentIds: {}, index: [], serializationVersion: 99 })),
    ).toBeNull();
    expect(core.serialize('nb')).toBeNull();
  });

  it('keeps pages without text as extracted, and removes pages', () => {
    const core = seeded();
    core.replacePages('nb1', [page('a', {})]);
    expect(core.query('photosynthesis').hits).toEqual([]);
    expect(core.pageIds('nb1').sort()).toEqual(['a', 'b', 'c']);
    core.removePages('nb1', ['a']);
    expect(core.pageIds('nb1').sort()).toEqual(['b', 'c']);
    core.removePages('nb1', ['b']);
    expect(core.query('powerhouse').hits).toEqual([]);
    core.removePages('missing', ['x']);
    core.drop('nb2');
    expect(core.query('milk').hits).toEqual([]);
    expect(core.pageIds('nb2')).toEqual([]);
  });

  it('clears handwriting text only', () => {
    const core = seeded();
    core.replacePages('nb1', [page('a', { typed: 'Photosynthesis', hwr: 'sunlight' })]);
    core.clearHandwriting();
    expect(core.query('quiz').hits).toEqual([]);
    expect(core.query('sunlight').hits).toEqual([]);
    expect(core.query('photosynthesis').hits.map((h) => h.id)).toEqual(['p:a:typed']);
    expect(core.pageIds('nb1').sort()).toEqual(['a', 'b', 'c']);
  });

  it('finds pages of one notebook in page order', () => {
    const core = createSearchCore();
    core.setNotebook('nb', meta({ title: 'Notes', pages: ['p1', 'p2', 'p3'] }));
    core.replacePages('nb', [
      page('p3', { typed: 'alpha beta' }),
      page('p1', { hwr: 'alpha' }),
      page('p2', { pdf: 'gamma' }),
    ]);
    const found = core.find('nb', 'alpha');
    expect(found.partial).toBe(false);
    expect(found.pages.map((p) => [p.pageId, p.pageNo, p.sources])).toEqual([
      ['p1', 1, ['hwr']],
      ['p3', 3, ['typed']],
    ]);
    expect(core.find('nb', 'alpha gamma')).toMatchObject({ partial: true });
    expect(core.find('nb', 'alpha gamma').pages).toHaveLength(3);
    expect(core.find('nb', '   ').pages).toEqual([]);
    expect(core.find('unknown', 'alpha').pages).toEqual([]);
    expect(core.find('nb', 'notes').pages).toEqual([]);
  });

  it('never throws on arbitrary queries (fast-check)', () => {
    const core = seeded();
    fc.assert(
      fc.property(
        fc.string({ unit: 'binary', maxLength: 40 }),
        fc.constantFrom('all', 'notebooks', 'textPdf', 'handwriting' as const),
        (text, filter) => {
          const result = core.query(text, { filter });
          expect(result.hits.length).toBeLessThanOrEqual(result.counts.all);
          core.find('nb1', text);
        },
      ),
      { numRuns: 300 },
    );
  });
});
