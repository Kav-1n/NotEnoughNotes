import { describe, expect, it } from 'vitest';
import { createSearchRequestHandler } from './worker';

describe('createSearchRequestHandler', () => {
  it('runs every envelope type against one core', () => {
    const handler = createSearchRequestHandler();
    handler.handle('replace', {
      notebookId: 'nb',
      meta: { title: 'Trip', tags: ['travel'], trashed: false, pages: ['p1'] },
      pages: [{ pageId: 'p1', typed: 'passport and tickets', pdf: '', hwr: 'hotel' }],
    });
    expect(handler.handle('query', { text: 'passport' })).toMatchObject({
      hits: [{ id: 'p:p1:typed' }],
    });
    expect(
      handler.handle('query', { text: 'hotel', options: { filter: 'handwriting', limit: 5 } }),
    ).toMatchObject({ hits: [{ source: 'hwr' }] });
    expect(handler.handle('find', { notebookId: 'nb', text: 'tickets' })).toMatchObject({
      pages: [{ pageId: 'p1' }],
    });
    const json = handler.handle('serialize', { notebookId: 'nb' });
    expect(typeof json).toBe('string');
    handler.handle('remove', { field: 'hwr' });
    expect(handler.handle('query', { text: 'hotel' })).toMatchObject({ hits: [] });
    handler.handle('remove', { notebookId: 'nb', pageIds: ['p1'] });
    expect(handler.handle('query', { text: 'passport' })).toMatchObject({ hits: [] });
    handler.handle('drop', { notebookId: 'nb' });
    expect(handler.handle('serialize', { notebookId: 'nb' })).toBeNull();
    expect(handler.handle('load', { notebookId: 'nb', json })).toEqual(['p1']);
    expect(handler.handle('load', { notebookId: 'nb', json: 'garbage' })).toBeNull();
  });

  it('rejects bad payloads and unknown types', () => {
    const handler = createSearchRequestHandler();
    expect(() => handler.handle('query', null)).toThrow(/bad payload/);
    expect(() => handler.handle('query', { text: 4 })).toThrow(/bad payload/);
    expect(() => handler.handle('replace', { notebookId: 'nb', pages: 'x' })).toThrow();
    expect(() =>
      handler.handle('replace', { notebookId: 'nb', meta: { title: 'x', tags: [1] }, pages: [] }),
    ).toThrow();
    expect(() => handler.handle('nope', {})).toThrow(/Unknown message type/);
    // Unknown filters and limits fall back to defaults.
    expect(handler.handle('query', { text: 'x', options: { filter: 'bogus', limit: -1 } })).toEqual(
      {
        hits: [],
        counts: { all: 0, notebooks: 0, textPdf: 0, handwriting: 0 },
        partial: false,
      },
    );
  });
});
