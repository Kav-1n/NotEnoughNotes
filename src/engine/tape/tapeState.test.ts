/**
 * The reveal actions' `enabled()` (TAPE-PERF): it stays right through every kind of page change, and a repeat call on
 * an unchanged page decodes nothing.
 */
import * as Y from 'yjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as ink from '@/ink';
import { encodeStroke, INK_ALGORITHM_VERSION, TOOL, type ToolCode } from '@/ink';
import { createModelKit, createMemoryDocs } from '@/engine/__fixtures__/model';
import { createPageDocs } from '@/engine/layout/docs';
import { createNotebookHistory, type PageAccessor } from '@/model';
import { createFakeClock } from '@/test/data/fakeClock';
import { pageHasTapeInState, setAllTapeRevealed, toggleTapeOnPage } from './toggle';

vi.mock('@/ink', async (importOriginal) => {
  const real = await importOriginal<typeof ink>();
  return { ...real, decodeStroke: vi.fn(real.decodeStroke) };
});

function stroke(tool: ToolCode, color = '#7151B8FF', y = 100): Uint8Array {
  return encodeStroke({
    tool,
    algorithmVersion: INK_ALGORITHM_VERSION,
    style: { color, width: 24, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    pressureMode: 'measured',
    createdAt: { ms: 1_700_000_000_000, counter: 0 },
    samples: {
      x: Float64Array.of(50, 200),
      y: Float64Array.of(y, y),
      pressure: Float64Array.of(0.5, 0.5),
      t: Float64Array.of(0, 8),
    },
  });
}

/** [has covered tape, has revealed tape]: what enables Reveal all and Hide all. */
const state = (page: PageAccessor) => [
  pageHasTapeInState(page, false),
  pageHasTapeInState(page, true),
];

async function device() {
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, createFakeClock());
  const history = createNotebookHistory({ docs, origins: kit.model.origins });
  const pages = createPageDocs({
    docs,
    model: kit.model,
    history,
    onOpened: vi.fn(),
    onClosing: vi.fn(),
  });
  pages.setWanted(['p1', 'p2']);
  const open = async (id: string): Promise<PageAccessor> => {
    const page = await pages.opened(id);
    if (page === null) throw new Error('expected page');
    page.ensureMeta({ notebookId: 'nb1' }, 'seed');
    return page;
  };
  const p1 = await open('p1');
  const p2 = await open('p2');
  const doc = (): Y.Doc => {
    const d = docs.docs.get('pg:p1');
    if (d === undefined) throw new Error('no doc');
    return d;
  };
  return { history, p1, p2, doc };
}

describe('tape reveal state', () => {
  beforeEach(() => {
    vi.mocked(ink.decodeStroke).mockClear();
  });

  it('decodes each stroke once: a re-render of an unchanged page decodes nothing, a new stroke only itself', async () => {
    const { p1 } = await device();
    for (let i = 0; i < 20; i++)
      p1.setStroke(`pen${String(i)}`, stroke(TOOL.ballpoint, '#191820FF', i));
    expect(state(p1)).toEqual([false, false]);
    expect(ink.decodeStroke).toHaveBeenCalledTimes(20);
    vi.mocked(ink.decodeStroke).mockClear();
    state(p1);
    state(p1);
    expect(ink.decodeStroke).not.toHaveBeenCalled();
    p1.setStroke('t1', stroke(TOOL.tape));
    expect(state(p1)).toEqual([true, false]);
    expect(ink.decodeStroke).toHaveBeenCalledTimes(1);
  });

  it('follows add, erase, undo, redo, reveal, move, paste, page switch and page duplicate', async () => {
    const { history, p1, p2 } = await device();
    p1.setStroke('pen', stroke(TOOL.ballpoint), 'seed');
    expect(state(p1)).toEqual([false, false]);
    history.run('add', {}, () => {
      p1.setStroke('t1', stroke(TOOL.tape));
    });
    expect(state(p1)).toEqual([true, false]);
    history.run('erase', {}, () => {
      p1.deleteStroke('t1');
    });
    expect(state(p1)).toEqual([false, false]);
    history.undo();
    expect(state(p1)).toEqual([true, false]);
    history.redo();
    expect(state(p1)).toEqual([false, false]);
    history.undo();
    history.run('reveal', {}, () => toggleTapeOnPage(p1, 't1'));
    expect(state(p1)).toEqual([false, true]);
    history.undo();
    expect(state(p1)).toEqual([true, false]);
    // A lasso move or recolour writes new bytes under the same id.
    history.run('move', {}, () => {
      p1.setStroke('t1', stroke(TOOL.tape, '#7151B8FF', 300));
    });
    expect(state(p1)).toEqual([true, false]);
    // Page switch: each page answers for itself.
    expect(state(p2)).toEqual([false, false]);
    // Paste (new id) and page duplicate (the same bytes written to another page).
    const copied = p1.stroke('t1');
    if (copied === null) throw new Error('no tape');
    history.run('paste', {}, () => {
      p2.setStroke('t1-copy', copied);
    });
    expect(state(p2)).toEqual([true, false]);
    history.run('reveal', {}, () => setAllTapeRevealed(p2, true));
    expect(state(p2)).toEqual([false, true]);
    expect(state(p1)).toEqual([true, false]);
    history.destroy();
  });

  it('follows changes from another device and a restore from a backup', async () => {
    const here = await device();
    const there = await device();
    here.p1.setStroke('t1', stroke(TOOL.tape), 'seed');
    const backup = Y.encodeStateAsUpdate(here.doc());
    expect(state(here.p1)).toEqual([true, false]);
    Y.applyUpdate(there.doc(), backup, 'remote');
    expect(state(there.p1)).toEqual([true, false]);
    // The other device reveals it, then adds a covered strip; both arrive as remote updates.
    toggleTapeOnPage(there.p1, 't1');
    Y.applyUpdate(here.doc(), Y.encodeStateAsUpdate(there.doc()), 'remote');
    expect(state(here.p1)).toEqual([false, true]);
    there.p1.setStroke('t2', stroke(TOOL.tape, '#0E7278FF', 200));
    Y.applyUpdate(here.doc(), Y.encodeStateAsUpdate(there.doc()), 'remote');
    expect(state(here.p1)).toEqual([true, true]);
    there.p1.deleteStroke('t1');
    there.p1.deleteStroke('t2');
    Y.applyUpdate(here.doc(), Y.encodeStateAsUpdate(there.doc()), 'remote');
    expect(state(here.p1)).toEqual([false, false]);
    // Restore from backup: the old state loads into a fresh document.
    const restored = await device();
    Y.applyUpdate(restored.doc(), backup, 'restore');
    expect(state(restored.p1)).toEqual([true, false]);
  });
});
