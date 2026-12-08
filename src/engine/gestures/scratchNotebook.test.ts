import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { systemClock } from '@/lib/clock';
import { createIdFactory } from '@/lib/ids';
import {
  createHlc,
  createOriginRegistry,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
} from '@/model';
import { createScratchNotebook, ScratchNotebookDestroyedError } from './scratchNotebook';

function model(): ModelContext {
  return {
    origins: createOriginRegistry(),
    hlc: createHlc({ clock: systemClock }),
    clock: systemClock,
    ids: createIdFactory(),
    deviceId: 'device-test',
    isReadOnly: () => false,
  };
}

describe('[GEST-3] createScratchNotebook', () => {
  it('seeds one page of the default template in an in-memory notebook doc', async () => {
    const ctx = model();
    const scratch = createScratchNotebook(ctx, { notebookId: 'pad', pageId: 'pad-page' });
    const doc = await scratch.docs.open(notebookDocId('pad'));
    expect(doc).toBeInstanceOf(Y.Doc);
    expect(doc.guid).toBe(notebookDocId('pad'));
    const notebook = notebookOf(doc, ctx);
    expect(notebook.meta()).not.toBeNull();
    expect(notebook.pages.list().map((page) => page.id)).toEqual(['pad-page']);
    expect(scratch.notebookId).toBe('pad');
    expect(scratch.pageId).toBe('pad-page');
    scratch.destroy();
  });

  it('opens the same doc for an id and creates page docs on first open', async () => {
    const scratch = createScratchNotebook(model(), { notebookId: 'pad', pageId: 'pad-page' });
    expect(scratch.docIds()).toEqual([notebookDocId('pad')]);
    const page = await scratch.docs.open(pageDocId('pad-page'));
    expect(page.guid).toBe(pageDocId('pad-page'));
    expect(await scratch.docs.open(pageDocId('pad-page'))).toBe(page);
    expect(scratch.docIds()).toEqual([notebookDocId('pad'), pageDocId('pad-page')]);
    expect(scratch.docs.isReadOnly(pageDocId('pad-page'))).toBe(false);
    expect(() => {
      scratch.docs.retain(pageDocId('pad-page'));
      scratch.docs.release(pageDocId('pad-page'));
      scratch.docs.release(pageDocId('pad-page'));
    }).not.toThrow();
    scratch.destroy();
  });

  it('destroys every doc once and rejects later opens', async () => {
    const scratch = createScratchNotebook(model(), { notebookId: 'pad', pageId: 'pad-page' });
    const notebook = await scratch.docs.open(notebookDocId('pad'));
    const page = await scratch.docs.open(pageDocId('pad-page'));
    let destroyed = 0;
    notebook.on('destroy', () => (destroyed += 1));
    page.on('destroy', () => (destroyed += 1));
    scratch.destroy();
    scratch.destroy();
    expect(destroyed).toBe(2);
    expect(scratch.docIds()).toEqual([]);
    await expect(scratch.docs.open(pageDocId('pad-page'))).rejects.toBeInstanceOf(
      ScratchNotebookDestroyedError,
    );
  });

  it('keeps separate notebooks apart', async () => {
    const a = createScratchNotebook(model(), { notebookId: 'pad', pageId: 'pad-page' });
    const b = createScratchNotebook(model(), { notebookId: 'pad', pageId: 'pad-page' });
    expect(await a.docs.open(notebookDocId('pad'))).not.toBe(
      await b.docs.open(notebookDocId('pad')),
    );
    a.destroy();
    expect(await b.docs.open(notebookDocId('pad'))).toBeInstanceOf(Y.Doc);
    b.destroy();
  });
});
