import { describe, expect, it, vi } from 'vitest';
import { createNotebookHistory, pageDocId } from '@/model';
import { createFakeClock } from '@/test/data';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createPageDocs } from '../layout/docs';
import type { EngineStrings, HistoryMeta } from '../types';
import { createEngineHistory } from './engineHistory';

const strings = {
  undoAnnounce: (l: string) => `Undid ${l}`,
  redoAnnounce: (l: string) => `Redid ${l}`,
} as Partial<EngineStrings> as EngineStrings;

async function setup(writable = true) {
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, createFakeClock());
  const history = createNotebookHistory<HistoryMeta>({ docs, origins: kit.model.origins });
  const pages = createPageDocs({
    docs,
    model: kit.model,
    history,
    onOpened: () => undefined,
    onClosing: () => undefined,
  });
  pages.setWanted(['a']);
  const page = await pages.opened('a');
  if (page === null) throw new Error('not opened');
  const announce = vi.fn<(m: string) => void>();
  const restore = vi.fn<(m: HistoryMeta) => void>();
  const onChange = vi.fn<() => void>();
  const camera = { pageId: 'a', topPt: 10, zoom: 1, fitWidth: true };
  const eh = createEngineHistory({
    history,
    strings,
    announce,
    meta: (pageId) => ({ pageId, camera, selection: null }),
    restore,
    onChange,
    writable: () => writable,
  });
  return { docs, history, pages, page, eh, announce, restore, onChange, camera };
}

describe('engine history wiring (B1b item 12)', () => {
  it('writes with meta, undoes and redoes with restore and one announcement each', async () => {
    const t = await setup();
    const r = t.eh.write('a', 'Stroke', () => {
      t.page.ensureMeta({ notebookId: 'nb' }, 'local');
      t.page.setStroke('s1', new Uint8Array([1]), 'local');
      return 7;
    });
    expect(r).toEqual({ value: 7 });
    expect(t.history.top?.meta).toEqual({ pageId: 'a', camera: t.camera, selection: null });
    const snap = t.eh.snapshot();
    expect(snap).toEqual({ canUndo: true, canRedo: false, busy: false });
    expect(t.eh.snapshot()).toBe(snap);

    expect(t.eh.undo()?.label).toBe('Stroke');
    expect(t.page.stroke('s1')).toBeNull();
    expect(t.restore).toHaveBeenCalledWith({ pageId: 'a', camera: t.camera, selection: null });
    expect(t.announce.mock.calls).toEqual([['Undid Stroke']]);
    expect(t.eh.snapshot()).toEqual({ canUndo: false, canRedo: true, busy: false });

    expect(t.eh.redo()?.label).toBe('Stroke');
    expect(t.page.stroke('s1')).not.toBeNull();
    expect(t.announce.mock.calls).toEqual([['Undid Stroke'], ['Redid Stroke']]);
    expect(t.onChange).toHaveBeenCalled();
    expect(t.eh.undo()).not.toBeNull();
    expect(t.eh.undo()).toBeNull();
  });

  it('ignores input while a group is open (HistoryBusyError never throws)', async () => {
    const t = await setup();
    const group = t.history.group('Shape');
    expect(t.eh.snapshot().busy).toBe(true);
    const r = t.eh.write('a', 'Stroke', () => {
      t.page.setStroke('s1', new Uint8Array([1]), 'local');
    });
    expect(r).toBeNull();
    expect(t.page.stroke('s1')).toBeNull();
    expect(t.eh.undo()).toBeNull();
    group.cancel();
    expect(t.eh.snapshot().busy).toBe(false);
  });

  it('refuses writes, undo and redo while read-only (D4)', async () => {
    const t = await setup(false);
    expect(t.eh.write('a', 'Stroke', () => 1)).toBeNull();
    expect(t.eh.undo()).toBeNull();
    expect(t.docs.refCount(pageDocId('a'))).toBe(1);
  });

  it('rethrows non-busy errors and stops emitting after destroy', async () => {
    const t = await setup();
    expect(() =>
      t.eh.write('a', 'Stroke', () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    t.eh.destroy();
    t.eh.destroy();
    t.onChange.mockClear();
    t.history.run('x', { pageId: null, camera: null, selection: null }, () => {
      t.page.setStroke('s2', new Uint8Array([1]), 'local');
    });
    expect(t.onChange).not.toHaveBeenCalled();
    expect(t.eh.write('a', 'Stroke', () => 1)).toBeNull();
  });
});
