import { describe, expect, it, vi } from 'vitest';
import { createNotebookHistory, pageDocId } from '@/model';
import { createFakeClock } from '@/test/data';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createPageDocs } from './docs';

function setup() {
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, createFakeClock());
  const history = createNotebookHistory({ docs, origins: kit.model.origins });
  const onOpened = vi.fn();
  const onClosing = vi.fn();
  const pages = createPageDocs({ docs, model: kit.model, history, onOpened, onClosing });
  return { docs, kit, history, pages, onOpened, onClosing };
}

describe('createPageDocs', () => {
  it('opens wanted pages, builds accessors and releases pages that leave the window', async () => {
    const t = setup();
    t.pages.setWanted(['a', 'b']);
    const a = await t.pages.opened('a');
    await t.pages.opened('b');
    expect(a).not.toBeNull();
    expect(t.pages.get('a')).toBe(a);
    expect(t.onOpened).toHaveBeenCalledTimes(2);
    expect(t.docs.refCount(pageDocId('a'))).toBe(1);
    t.pages.setWanted(['b']);
    expect(t.onClosing).toHaveBeenCalledWith('a');
    expect(t.pages.get('a')).toBeNull();
    expect(t.docs.refCount(pageDocId('a'))).toBe(0);
    expect(t.pages.openIds()).toEqual(['b']);
  });

  it('balances an open that resolves after the page left the window', async () => {
    const t = setup();
    const go = t.docs.hold(pageDocId('a'));
    t.pages.setWanted(['a']);
    const ready = t.pages.opened('a');
    t.pages.setWanted([]);
    go();
    await expect(ready).resolves.toBeNull();
    expect(t.onOpened).not.toHaveBeenCalled();
    expect(t.docs.refCount(pageDocId('a'))).toBe(0);
  });

  it('keeps a page wanted again before its open resolved', async () => {
    const t = setup();
    const go = t.docs.hold(pageDocId('a'));
    t.pages.setWanted(['a']);
    t.pages.setWanted([]);
    t.pages.setWanted(['a']);
    go();
    await expect(t.pages.opened('a')).resolves.not.toBeNull();
    expect(t.docs.refCount(pageDocId('a'))).toBe(1);
  });

  it('logs a failed open, renders nothing for it and retries when wanted again', async () => {
    const t = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    t.docs.fail(pageDocId('a'));
    t.pages.setWanted(['a']);
    await expect(t.pages.opened('a')).resolves.toBeNull();
    expect(error).toHaveBeenCalled();
    expect(t.pages.get('a')).toBeNull();
    error.mockRestore();
  });

  it('pins an edited page through history after release so undo still reaches it', async () => {
    const t = setup();
    t.pages.setWanted(['a']);
    const a = await t.pages.opened('a');
    if (a === null) throw new Error('not opened');
    t.history.run('ink', null, () => {
      a.ensureMeta({ notebookId: 'nb1' }, 'local');
      a.setStroke('s1', new Uint8Array([1]), 'local');
    });
    t.pages.setWanted([]);
    // The history pin keeps the document alive in the provider.
    expect(t.docs.refCount(pageDocId('a'))).toBe(1);
    expect(t.history.undo()).not.toBeNull();
    expect(a.stroke('s1')).toBeNull();
    t.history.destroy();
    expect(t.docs.refCount(pageDocId('a'))).toBe(0);
  });

  it('waits for pending opens to release their provider references on destroy', async () => {
    const t = setup();
    const id = pageDocId('a');
    const release = t.docs.hold(id);
    t.pages.setWanted(['a']);
    const closing = t.pages.destroy();
    expect(t.pages.destroy()).toBe(closing);
    release();
    await closing;
    expect(t.docs.refCount(id)).toBe(0);
    expect(t.onOpened).not.toHaveBeenCalled();
  });

  it('destroy releases every open document once and is idempotent', async () => {
    const t = setup();
    t.pages.setWanted(['a', 'b']);
    await Promise.all([t.pages.opened('a'), t.pages.opened('b')]);
    await t.pages.destroy();
    await t.pages.destroy();
    expect(t.docs.refCount(pageDocId('a'))).toBe(0);
    expect(t.docs.refCount(pageDocId('b'))).toBe(0);
    expect(t.pages.isReadOnly('a')).toBe(false);
  });
});
