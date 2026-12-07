import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createIdFactory } from '@/lib/ids';
import { createFakeClock, installUnhandledRejectionGuard } from '@/test/data';
import {
  AUDIO_ORIGIN,
  createHlc,
  createNotebookHistory,
  createOriginRegistry,
  type DocId,
  type DocProvider,
  HISTORY_MAX_DEPTH,
  HISTORY_MAX_PINNED_DOCS,
  HistoryBusyError,
  LOAD_ORIGIN,
  LOCAL_ORIGIN,
  type ModelContext,
  pageDocId,
  pageOf,
  REMOTE_ORIGIN,
  SEED_ORIGIN,
  SYSTEM_ORIGIN,
  TAB_ORIGIN,
} from './index';

interface TestHarness {
  readonly docsMap: Map<DocId, { doc: Y.Doc; refs: number; readOnly: boolean }>;
  readonly provider: DocProvider;
  readonly origins: ReturnType<typeof createOriginRegistry>;
  readonly ctx: ModelContext;
  openDoc(id: DocId): Y.Doc;
  setReadOnly(id: DocId, ro: boolean): void;
  retainedCount(): number;
  cleanup(): void;
}

const activeHarnesses: TestHarness[] = [];

installUnhandledRejectionGuard();

function createHistoryHarness(): TestHarness {
  const docsMap = new Map<DocId, { doc: Y.Doc; refs: number; readOnly: boolean }>();
  const clock = createFakeClock(100_000, 0);
  const origins = createOriginRegistry();
  const hlc = createHlc({ clock });

  const provider: DocProvider = {
    open(id: DocId): Promise<Y.Doc> {
      return Promise.resolve(harness.openDoc(id));
    },
    retain(id: DocId): void {
      const entry = docsMap.get(id);
      if (entry !== undefined) {
        entry.refs += 1;
      }
    },
    release(id: DocId): void {
      const entry = docsMap.get(id);
      if (entry !== undefined) {
        entry.refs = Math.max(0, entry.refs - 1);
      }
    },
    isReadOnly(id: string): boolean {
      return docsMap.get(id as DocId)?.readOnly ?? false;
    },
  };

  const ctx: ModelContext = {
    origins,
    hlc,
    clock,
    ids: createIdFactory(),
    deviceId: 'hist-dev',
    isReadOnly: (id) => provider.isReadOnly(id),
  };

  const harness: TestHarness = {
    docsMap,
    provider,
    origins,
    ctx,
    openDoc(id: DocId): Y.Doc {
      let entry = docsMap.get(id);
      if (entry === undefined) {
        entry = { doc: new Y.Doc({ guid: id, gc: true }), refs: 0, readOnly: false };
        docsMap.set(id, entry);
      }
      return entry.doc;
    },
    setReadOnly(id: DocId, ro: boolean): void {
      const entry = docsMap.get(id);
      if (entry !== undefined) {
        entry.readOnly = ro;
      }
    },
    retainedCount(): number {
      let count = 0;
      for (const e of docsMap.values()) {
        if (e.refs > 0) count += 1;
      }
      return count;
    },
    cleanup(): void {
      for (const e of docsMap.values()) {
        e.doc.destroy();
      }
      docsMap.clear();
    },
  };

  activeHarnesses.push(harness);
  return harness;
}

afterEach(() => {
  while (activeHarnesses.length > 0) {
    activeHarnesses.pop()?.cleanup();
  }
});

describe('[HIST-1]: undo/redo operates only on local and text origins and never reverts remote/tab/system/seed/audio/load', () => {
  it('[HIST-1] preserves changes made under remote, tab, system, seed, audio, and load across undo and redo', () => {
    const h = createHistoryHarness();
    const history = createNotebookHistory<{ pageId: string }>({
      docs: h.provider,
      origins: h.origins,
    });

    const pgId = pageDocId('p1');
    const doc = h.openDoc(pgId);
    const detach = history.attach(pgId, doc);
    const page = pageOf(doc, h.ctx);

    // Non-undoable origins write strokes before, between, and after local edits
    page.setStroke('s-seed', new Uint8Array([1]), SEED_ORIGIN);
    page.setStroke('s-audio', new Uint8Array([2]), AUDIO_ORIGIN);
    page.setStroke('s-system', new Uint8Array([3]), SYSTEM_ORIGIN);
    doc.transact(() => {
      doc.getMap('strokes').set('s-load', new Uint8Array([4]));
    }, LOAD_ORIGIN);
    expect(history.canUndo).toBe(false);

    // Local stroke 1
    history.run('stroke-1', { pageId: 'p1' }, () => {
      page.setStroke('s-local-1', new Uint8Array([10]), LOCAL_ORIGIN);
    });
    expect(history.canUndo).toBe(true);

    // Interleaved remote and tab strokes
    doc.transact(() => {
      doc.getMap('strokes').set('s-remote', new Uint8Array([99]));
    }, REMOTE_ORIGIN);
    doc.transact(() => {
      doc.getMap('strokes').set('s-tab', new Uint8Array([88]));
    }, TAB_ORIGIN);

    // Local stroke 2
    history.run('stroke-2', { pageId: 'p1' }, () => {
      page.setStroke('s-local-2', new Uint8Array([20]), LOCAL_ORIGIN);
    });

    // Undo both local strokes: every non-local stroke MUST remain intact!
    const u2 = history.undo();
    expect(u2?.label).toBe('stroke-2');
    expect(u2?.meta).toEqual({ pageId: 'p1' });
    expect(page.stroke('s-local-2')).toBeNull();
    expect(page.stroke('s-local-1')).toEqual(new Uint8Array([10]));

    const u1 = history.undo();
    expect(u1?.label).toBe('stroke-1');
    expect(page.stroke('s-local-1')).toBeNull();
    expect(history.canUndo).toBe(false);

    expect(page.stroke('s-seed')).toEqual(new Uint8Array([1]));
    expect(page.stroke('s-audio')).toEqual(new Uint8Array([2]));
    expect(page.stroke('s-system')).toEqual(new Uint8Array([3]));
    expect(page.stroke('s-load')).toEqual(new Uint8Array([4]));
    expect(page.stroke('s-remote')).toEqual(new Uint8Array([99]));
    expect(page.stroke('s-tab')).toEqual(new Uint8Array([88]));

    // Redo restores both local strokes
    expect(history.redo()?.label).toBe('stroke-1');
    expect(history.redo()?.label).toBe('stroke-2');
    expect(page.stroke('s-local-1')).toEqual(new Uint8Array([10]));
    expect(page.stroke('s-local-2')).toEqual(new Uint8Array([20]));

    detach();
    history.destroy();
  });
});

describe('model/history ([HIST-1] depth, pin cap, groups, text, read-only)', () => {
  it('[HIST-1] records >= 500 entries (520 strokes) and enforces HISTORY_MAX_DEPTH = 500', () => {
    expect(HISTORY_MAX_DEPTH).toBe(500);
    const h = createHistoryHarness();
    const history = createNotebookHistory<number>({
      docs: h.provider,
      origins: h.origins,
    });

    const pgId = pageDocId('p-500');
    const doc = h.openDoc(pgId);
    history.attach(pgId, doc);
    const page = pageOf(doc, h.ctx);

    const total = 520;
    for (let i = 0; i < total; i++) {
      history.run(`stroke-${String(i)}`, i, () => {
        page.setStroke(`s-${String(i)}`, new Uint8Array([i & 0xff]));
      });
    }

    expect(page.strokeIds()).toHaveLength(520);

    // Exactly 500 entries can be undone (`s-519` down to `s-20`), leaving the oldest 20 (`s-0..s-19`) intact!
    let undoneCount = 0;
    while (history.canUndo) {
      const entry = history.undo();
      expect(entry).not.toBeNull();
      undoneCount += 1;
    }
    expect(undoneCount).toBe(500);
    expect(page.strokeIds()).toHaveLength(20);
    expect(page.stroke('s-0')).not.toBeNull();
    expect(page.stroke('s-19')).not.toBeNull();
    expect(page.stroke('s-20')).toBeNull();

    // Redo all 500 back
    let redoneCount = 0;
    while (history.canRedo) {
      history.redo();
      redoneCount += 1;
    }
    expect(redoneCount).toBe(500);
    expect(page.strokeIds()).toHaveLength(520);

    history.destroy();
  });

  it('[HIST-1] caps pinned docs at <= 24 via retain/release, keeps unmounted pinned pages undoable, and clears stacks on > 24-doc single entry', () => {
    expect(HISTORY_MAX_PINNED_DOCS).toBe(24);
    const h = createHistoryHarness();
    const history = createNotebookHistory({
      docs: h.provider,
      origins: h.origins,
    });

    const detaches: (() => void)[] = [];
    for (let i = 1; i <= 26; i++) {
      const id = pageDocId(`p-${String(i)}`);
      const doc = h.openDoc(id);
      const unsub = history.attach(id, doc);
      const page = pageOf(doc, h.ctx);

      history.run(`edit-${String(i)}`, null, () => {
        page.setStroke(`s-${String(i)}`, new Uint8Array([i]));
      });

      // Simulate viewport unmounting older pages as user scrolls!
      if (i <= 5) {
        unsub();
      } else {
        detaches.push(unsub);
      }

      expect(h.retainedCount()).toBeLessThanOrEqual(24);
    }

    // Oldest 2 pages (`p-1`, `p-2`) were evicted from pins; `p-3..p-26` (24 docs) are pinned!
    expect(h.retainedCount()).toBe(24);
    expect(h.docsMap.get(pageDocId('p-1'))?.refs).toBe(0);
    expect(h.docsMap.get(pageDocId('p-2'))?.refs).toBe(0);
    expect(h.docsMap.get(pageDocId('p-3'))?.refs).toBe(1);

    // Even though `p-3` was unmounted by viewport (`unsub()` called), it is still undoable because it was pinned!
    for (let i = 26; i >= 3; i--) {
      expect(history.undo()?.label).toBe(`edit-${String(i)}`);
    }
    expect(pageOf(h.openDoc(pageDocId('p-3')), h.ctx).stroke('s-3')).toBeNull();
    expect(history.canUndo).toBe(false);

    // Coordinator ruling: a single entry touching > 24 docs is applied, NOT recorded, and clears the stacks!
    history.redo(); // put 1 item back on undo stack and 23 on redo stack
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(true);

    const extraIds: DocId[] = [];
    for (let i = 1; i <= 25; i++) {
      const id = pageDocId(`bulk-${String(i)}`);
      extraIds.push(id);
      history.attach(id, h.openDoc(id));
    }

    history.run('bulk-25-pages', null, () => {
      for (const id of extraIds) {
        pageOf(h.openDoc(id), h.ctx).setStroke('bulk-s', new Uint8Array([7]));
      }
    });

    // Edit applied to all 25 pages, and stacks + pins were cleanly cleared!
    expect(pageOf(h.openDoc(pageDocId('bulk-25')), h.ctx).stroke('bulk-s')).toEqual(
      new Uint8Array([7]),
    );
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(h.retainedCount()).toBe(0);

    for (const d of detaches) d();
    history.destroy();
  });

  it('[HIST-1] folds nested run() calls (e.g. SHP-1 vs compound operation) and ignores no-op run() calls', () => {
    const h = createHistoryHarness();
    const history = createNotebookHistory({ docs: h.provider, origins: h.origins });

    const p1 = pageDocId('p1');
    const p2 = pageDocId('p2');
    history.attach(p1, h.openDoc(p1));
    history.attach(p2, h.openDoc(p2));

    // No-op run pushes nothing
    history.run('noop', null, () => 42);
    expect(history.canUndo).toBe(false);

    // SHP-1: two separate runs -> two separate undo entries (first snap -> raw stroke, second -> remove stroke)
    history.run('raw-stroke', 'step1', () => {
      pageOf(h.openDoc(p1), h.ctx).setStroke('s1', new Uint8Array([1, 2]));
    });
    history.run('shape-snap', 'step2', () => {
      pageOf(h.openDoc(p1), h.ctx).setStroke('s1', new Uint8Array([9, 9]));
    });

    expect(history.undo()?.label).toBe('shape-snap');
    expect(pageOf(h.openDoc(p1), h.ctx).stroke('s1')).toEqual(new Uint8Array([1, 2]));
    expect(history.undo()?.label).toBe('raw-stroke');
    expect(pageOf(h.openDoc(p1), h.ctx).stroke('s1')).toBeNull();

    // Nested run across 2 docs folds into one compound entry
    history.run('outer-compound', 'outer', () => {
      pageOf(h.openDoc(p1), h.ctx).setStroke('c1', new Uint8Array([1]));
      history.run('inner-helper', 'inner', () => {
        pageOf(h.openDoc(p2), h.ctx).setStroke('c2', new Uint8Array([2]));
      });
    });

    const undone = history.undo();
    expect(undone?.label).toBe('outer-compound');
    expect(pageOf(h.openDoc(p1), h.ctx).stroke('c1')).toBeNull();
    expect(pageOf(h.openDoc(p2), h.ctx).stroke('c2')).toBeNull();

    history.destroy();
  });

  it('[HIST-1] coalesces unwrapped text-origin edits via stack-item-added / stack-item-updated and clears redo across docs', () => {
    const h = createHistoryHarness();
    const textOrigin = { plugin: 'y-prosemirror' };
    h.origins.registerText(textOrigin);

    const history = createNotebookHistory({
      docs: h.provider,
      origins: h.origins,
      captureTimeout: 10_000, // keep capture window open to test stack-item-updated!
    });

    const p1 = pageDocId('p1');
    const p2 = pageDocId('p2');
    const doc1 = h.openDoc(p1);
    const doc2 = h.openDoc(p2);
    history.attach(p1, doc1);
    history.attach(p2, doc2);

    const page1 = pageOf(doc1, h.ctx);
    const page2 = pageOf(doc2, h.ctx);

    history.run('create-box', null, () => {
      page1.createItem({
        id: 'tb-1',
        kind: 'text',
        frame: { x: 0, y: 0, w: 100, h: 50, rot: 0 },
      });
    });

    // Put an undone item on p2's redo stack so we can verify text typing on p1 clears ALL redo stacks!
    history.run('p2-stroke', null, () => {
      page2.setStroke('s-p2', new Uint8Array([5]));
    });
    history.undo();
    expect(history.canRedo).toBe(true);

    const frag = page1.textFragment('tb-1');
    const xmlText = new Y.XmlText();
    // Unwrapped keystroke 1 -> triggers `stack-item-added`
    doc1.transact(() => {
      frag?.insert(0, [xmlText]);
      xmlText.insert(0, 'Hello');
    }, textOrigin);
    expect(history.canRedo).toBe(false);

    const readFragText = (): string => {
      const node = frag?.get(0);
      if (node instanceof Y.XmlText) {
        const deltas = node.toDelta() as { insert?: unknown }[];
        return deltas.map((d) => (typeof d.insert === 'string' ? d.insert : '')).join('');
      }
      return '';
    };

    // Unwrapped keystroke 2 within captureTimeout -> triggers `stack-item-updated` (same single HistoryEntry!)
    doc1.transact(() => {
      xmlText.insert(5, ' world');
    }, textOrigin);
    expect(readFragText()).toBe('Hello world');

    // One undo reverts the entire coalesced typing burst ('Hello world' -> ''), leaving the text box itself!
    history.undo();
    expect(readFragText()).toBe('');
    expect(page1.item('tb-1')).not.toBeNull();

    // Redo restores 'Hello world'
    history.redo();
    expect(readFragText()).toBe('Hello world');

    history.destroy();
  });

  it('[HIST-1] supports group() end, cancel (reverting every step & clearing redo), and busy HistoryBusyError', () => {
    const h = createHistoryHarness();
    const history = createNotebookHistory<string>({ docs: h.provider, origins: h.origins });

    const p1 = pageDocId('p1');
    const doc1 = h.openDoc(p1);
    history.attach(p1, doc1);
    const page1 = pageOf(doc1, h.ctx);

    history.run('base', 'b', () => {
      page1.setStroke('s0', new Uint8Array([0]));
    });
    history.run('to-redo', 'r', () => {
      page1.setStroke('s-redo', new Uint8Array([9]));
    });
    history.undo();
    expect(history.canRedo).toBe(true);

    // Start multi-frame drag group
    const drag = history.group('lasso-drag');
    expect(history.busy).toBe(true);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);

    // Re-entrant run / undo / redo / group while busy MUST throw HistoryBusyError
    expect(() => {
      history.run('illegal', 'x', () => undefined);
    }).toThrow(HistoryBusyError);
    expect(() => history.undo()).toThrow(HistoryBusyError);
    expect(() => history.redo()).toThrow(HistoryBusyError);
    expect(() => history.group('nested')).toThrow(HistoryBusyError);

    // Multi-frame drag steps + interleaved remote stroke (which continues unaffected!)
    drag.run(() => {
      page1.setStroke('s0', new Uint8Array([1]));
    });
    doc1.transact(() => {
      doc1.getMap('strokes').set('s-remote-during-drag', new Uint8Array([77]));
    }, REMOTE_ORIGIN);
    drag.run(() => {
      page1.setStroke('s0', new Uint8Array([2]));
    });

    // Cancel drag -> reverts all drag steps back to `[0]`, keeps `s-remote-during-drag`, and clears redo!
    drag.cancel();
    expect(history.busy).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(page1.stroke('s0')).toEqual(new Uint8Array([0]));
    expect(page1.stroke('s-remote-during-drag')).toEqual(new Uint8Array([77]));

    // Normal committed group
    const drag2 = history.group('lasso-move-commit');
    drag2.run(() => {
      page1.setStroke('s0', new Uint8Array([10]));
    });
    drag2.run(() => {
      page1.setStroke('s0', new Uint8Array([20]));
    });
    const entry = drag2.end('drag-meta');
    expect(entry?.label).toBe('lasso-move-commit');
    expect(entry?.meta).toBe('drag-meta');
    expect(history.busy).toBe(false);

    // Single undo reverts both drag frames back to `[0]`!
    history.undo();
    expect(page1.stroke('s0')).toEqual(new Uint8Array([0]));
    history.redo();
    expect(page1.stroke('s0')).toEqual(new Uint8Array([20]));

    history.destroy();
  });

  it('[HIST-1] clears stacks and releases pins if an attached or referenced doc becomes read-only', () => {
    const h = createHistoryHarness();
    const history = createNotebookHistory({ docs: h.provider, origins: h.origins });

    const p1 = pageDocId('p1');
    const doc1 = h.openDoc(p1);
    history.attach(p1, doc1);
    const page1 = pageOf(doc1, h.ctx);

    history.run('s1', null, () => {
      page1.setStroke('s1', new Uint8Array([1]));
    });
    expect(history.canUndo).toBe(true);
    expect(h.retainedCount()).toBe(1);

    // Simulate remote update bumping schema to a newer version -> doc becomes read-only
    h.setReadOnly(p1, true);
    doc1.transact(() => {
      doc1.getMap('meta').set('schema', 99);
    }, REMOTE_ORIGIN);

    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(h.retainedCount()).toBe(0);

    history.destroy();
  });

  it('[HIST-1] exposes top and discardTop() for single-doc and multi-doc entries without leaving redo, while preserving older redo entries', () => {
    const h = createHistoryHarness();
    const history = createNotebookHistory<string>({ docs: h.provider, origins: h.origins });

    const p1 = pageDocId('p1');
    const p2 = pageDocId('p2');
    const doc1 = h.openDoc(p1);
    const doc2 = h.openDoc(p2);
    const unsub1 = history.attach(p1, doc1);
    const unsub2 = history.attach(p2, doc2);
    const page1 = pageOf(doc1, h.ctx);
    const page2 = pageOf(doc2, h.ctx);

    expect(history.top).toBeNull();

    // 1. Single-doc discard returns to pre-entry state, leaves canRedo/redo unchanged, and notifies once
    history.run('stroke-base', 'm-base', () => {
      page1.setStroke('s-base', new Uint8Array([1]));
    });
    const baseEntry = history.top;
    expect(baseEntry?.label).toBe('stroke-base');

    history.run('empty-textbox', 'm-empty', () => {
      page1.createItem({
        id: 'tb-empty',
        kind: 'text',
        frame: { x: 0, y: 0, w: 120, h: 40, rot: 0 },
      });
    });
    const topSingle = history.top;
    expect(topSingle?.label).toBe('empty-textbox');
    expect(page1.item('tb-empty')).not.toBeNull();

    // Non-top entry returns false without mutating anything
    if (baseEntry === null || topSingle === null) {
      throw new Error('Expected baseEntry and topSingle to be non-null');
    }
    expect(history.discardTop(baseEntry)).toBe(false);
    expect(page1.item('tb-empty')).not.toBeNull();

    // Throws HistoryBusyError while a group is open
    const grp = history.group('open-group');
    expect(() => history.discardTop(topSingle)).toThrow(HistoryBusyError);
    grp.cancel();

    let notifications = 0;
    const unsubNotify = history.subscribe(() => {
      notifications += 1;
    });

    expect(history.canRedo).toBe(false);
    expect(history.discardTop(topSingle)).toBe(true);
    expect(notifications).toBe(1);
    expect(page1.item('tb-empty')).toBeNull();
    expect(page1.stroke('s-base')).toEqual(new Uint8Array([1]));
    expect(history.top).toBe(baseEntry);
    expect(history.canRedo).toBe(false);
    expect(history.redo()).toBeNull();

    // Discarding the same entry again returns false
    expect(history.discardTop(topSingle)).toBe(false);
    expect(notifications).toBe(1);

    // 2. Multi-doc entry returns both docs to pre-entry state and syncs pins
    const p3 = pageDocId('p3');
    const doc3 = h.openDoc(p3);
    const unsub3 = history.attach(p3, doc3);
    const page3 = pageOf(doc3, h.ctx);

    history.run('multi-doc-temp', 'm-multi', () => {
      page1.setStroke('s-multi-1', new Uint8Array([10]));
      page3.setStroke('s-multi-3', new Uint8Array([30]));
    });
    unsub3(); // unmount p3 from viewport; history still pins p3 while `multi-doc-temp` is on stack
    expect(h.docsMap.get(p3)?.refs).toBe(1);

    const topMulti = history.top;
    if (topMulti === null) {
      throw new Error('Expected topMulti to be non-null');
    }
    expect(topMulti.label).toBe('multi-doc-temp');
    notifications = 0;
    expect(history.discardTop(topMulti)).toBe(true);
    expect(notifications).toBe(1);
    expect(page1.stroke('s-multi-1')).toBeNull();
    expect(page3.stroke('s-multi-3')).toBeNull();
    expect(h.docsMap.get(p3)?.refs).toBe(0); // pin released by syncPins()!
    expect(history.canRedo).toBe(false);
    expect(history.redo()).toBeNull();

    // 3. Already-undone entry returns false, AND an older redo entry still redoes accurately after a discard!
    history.run('temp-mid', 'm-mid', () => {
      page1.createItem({
        id: 'tb-mid',
        kind: 'text',
        frame: { x: 5, y: 5, w: 100, h: 40, rot: 0 },
      });
    });
    const midEntry = history.top;
    if (midEntry === null) {
      throw new Error('Expected midEntry to be non-null');
    }

    history.run('later-stroke', 'm-later', () => {
      page1.setStroke('s-later', new Uint8Array([99]));
      page2.setStroke('s-later-p2', new Uint8Array([88]));
    });
    const undoneEntry = history.undo();
    if (undoneEntry === null) {
      throw new Error('Expected undoneEntry to be non-null');
    }
    expect(undoneEntry.label).toBe('later-stroke');
    expect(history.canRedo).toBe(true);
    expect(history.top).toBe(midEntry);

    // `undoneEntry` is already undone -> discardTop returns false and keeps redo intact
    expect(history.discardTop(undoneEntry)).toBe(false);
    expect(history.canRedo).toBe(true);

    // Now discard `midEntry` while `undoneEntry` sits on the redo stack!
    notifications = 0;
    expect(history.discardTop(midEntry)).toBe(true);
    expect(notifications).toBe(1);
    expect(page1.item('tb-mid')).toBeNull();
    expect(history.top).toBe(baseEntry);
    expect(history.canRedo).toBe(true);

    // Older redo entry (`later-stroke`) still redoes accurately!
    const redone = history.redo();
    expect(redone).toBe(undoneEntry);
    expect(page1.stroke('s-later')).toEqual(new Uint8Array([99]));
    expect(page2.stroke('s-later-p2')).toEqual(new Uint8Array([88]));
    expect(page1.item('tb-mid')).toBeNull();
    expect(history.canRedo).toBe(false);

    // 4. Read-only doc and destroyed history both return false / top === null
    const topBeforeRo = history.top;
    if (topBeforeRo === null) {
      throw new Error('Expected topBeforeRo to be non-null');
    }
    h.setReadOnly(p1, true);
    expect(history.top).toBeNull();
    expect(history.discardTop(topBeforeRo)).toBe(false);
    h.setReadOnly(p1, false);

    history.run('before-destroy', 'm-d', () => {
      page1.setStroke('s-d', new Uint8Array([5]));
    });
    const topBeforeDestroy = history.top;
    if (topBeforeDestroy === null) {
      throw new Error('Expected topBeforeDestroy to be non-null');
    }
    unsubNotify();
    unsub1();
    unsub2();
    history.destroy();

    expect(history.top).toBeNull();
    expect(history.discardTop(topBeforeDestroy)).toBe(false);
    h.cleanup();
  });

  it('property: undo o redo is identity on local edits and never reverts interleaved remote/tab edits', () => {
    type HistAction =
      | {
          readonly kind: 'local';
          readonly pageIdx: 0 | 1 | 2;
          readonly key: string;
          readonly val: number;
        }
      | {
          readonly kind: 'remote';
          readonly pageIdx: 0 | 1 | 2;
          readonly key: string;
          readonly val: number;
        }
      | {
          readonly kind: 'tab';
          readonly pageIdx: 0 | 1 | 2;
          readonly key: string;
          readonly val: number;
        }
      | { readonly kind: 'undo' }
      | { readonly kind: 'redo' }
      | {
          readonly kind: 'groupCancel';
          readonly pageIdx: 0 | 1 | 2;
          readonly key: string;
          readonly val: number;
        };

    const actArb: fc.Arbitrary<HistAction> = fc.oneof(
      fc.record({
        kind: fc.constant('local' as const),
        pageIdx: fc.constantFrom<0 | 1 | 2>(0, 1, 2),
        key: fc.constantFrom('local-a', 'local-b', 'local-c'),
        val: fc.integer({ min: 1, max: 250 }),
      }),
      fc.record({
        kind: fc.constant('remote' as const),
        pageIdx: fc.constantFrom<0 | 1 | 2>(0, 1, 2),
        key: fc.constantFrom('rem-1', 'rem-2'),
        val: fc.integer({ min: 1, max: 250 }),
      }),
      fc.record({
        kind: fc.constant('tab' as const),
        pageIdx: fc.constantFrom<0 | 1 | 2>(0, 1, 2),
        key: fc.constantFrom('tab-1', 'tab-2'),
        val: fc.integer({ min: 1, max: 250 }),
      }),
      fc.constant({ kind: 'undo' as const }),
      fc.constant({ kind: 'redo' as const }),
      fc.record({
        kind: fc.constant('groupCancel' as const),
        pageIdx: fc.constantFrom<0 | 1 | 2>(0, 1, 2),
        key: fc.constantFrom('local-a', 'local-b'),
        val: fc.integer({ min: 1, max: 250 }),
      }),
    );

    fc.assert(
      fc.property(fc.array(actArb, { minLength: 5, maxLength: 40 }), (actions) => {
        const h = createHistoryHarness();
        const history = createNotebookHistory({ docs: h.provider, origins: h.origins });
        const pageIds = [pageDocId('p0'), pageDocId('p1'), pageDocId('p2')] as const;
        const pages = pageIds.map((id) => {
          const d = h.openDoc(id);
          history.attach(id, d);
          return pageOf(d, h.ctx);
        });

        const expectedNonLocal = new Map<string, number>();

        for (const a of actions) {
          switch (a.kind) {
            case 'local': {
              const pg = pages[a.pageIdx];
              history.run('edit', null, () => {
                pg?.setStroke(a.key, new Uint8Array([a.val]));
              });
              break;
            }
            case 'remote': {
              const id = pageIds[a.pageIdx];
              const d = h.openDoc(id);
              d.transact(() => {
                d.getMap('strokes').set(a.key, new Uint8Array([a.val]));
              }, REMOTE_ORIGIN);
              expectedNonLocal.set(`${id}:${a.key}`, a.val);
              break;
            }
            case 'tab': {
              const id = pageIds[a.pageIdx];
              const d = h.openDoc(id);
              d.transact(() => {
                d.getMap('strokes').set(a.key, new Uint8Array([a.val]));
              }, TAB_ORIGIN);
              expectedNonLocal.set(`${id}:${a.key}`, a.val);
              break;
            }
            case 'undo': {
              if (history.canUndo) {
                const snapBefore = pageIds.map((id) =>
                  pageOf(h.openDoc(id), h.ctx)
                    .strokeIds()
                    .sort()
                    .map((k) => [k, pageOf(h.openDoc(id), h.ctx).stroke(k)]),
                );
                history.undo();
                history.redo();
                const snapAfter = pageIds.map((id) =>
                  pageOf(h.openDoc(id), h.ctx)
                    .strokeIds()
                    .sort()
                    .map((k) => [k, pageOf(h.openDoc(id), h.ctx).stroke(k)]),
                );
                expect(snapAfter).toEqual(snapBefore);
                // Leave undone after checking undo->redo identity
                history.undo();
              }
              break;
            }
            case 'redo': {
              if (history.canRedo) {
                history.redo();
              }
              break;
            }
            case 'groupCancel': {
              const pg = pages[a.pageIdx];
              const beforeVal = pg?.stroke(a.key) ?? null;
              const g = history.group('temp');
              g.run(() => {
                pg?.setStroke(a.key, new Uint8Array([a.val]));
              });
              g.cancel();
              expect(pg?.stroke(a.key)).toEqual(beforeVal);
              break;
            }
          }
        }

        // Every remote and tab stroke ever written must still have its latest value!
        for (const [compoundKey, val] of expectedNonLocal) {
          const splitIdx = compoundKey.lastIndexOf(':');
          const id = compoundKey.slice(0, splitIdx) as DocId;
          const strokeKey = compoundKey.slice(splitIdx + 1);
          expect(pageOf(h.openDoc(id), h.ctx).stroke(strokeKey)).toEqual(new Uint8Array([val]));
        }

        history.destroy();
        h.cleanup();
      }),
      { numRuns: 45 },
    );
  });

  it('clears Yjs Item.keep flags on discarded redo stack items while preserving older redo keep flags (Nit 9)', () => {
    interface InternalYItem {
      readonly deleted: boolean;
      readonly keep: boolean;
    }
    const getAllDeletedKeepStates = (doc: Y.Doc): boolean[] => {
      const clients = (doc.store as unknown as { readonly clients: Map<number, InternalYItem[]> })
        .clients;
      const keeps: boolean[] = [];
      for (const structs of clients.values()) {
        for (const s of structs) {
          if (s.deleted) {
            keeps.push(s.keep);
          }
        }
      }
      return keeps;
    };

    const h = createHistoryHarness();
    const history = createNotebookHistory<{ step: number }>({
      docs: h.provider,
      origins: h.origins,
    });
    const pgId = pageDocId('p-keep');
    const doc = h.openDoc(pgId);
    const unsub = history.attach(pgId, doc);
    const page = pageOf(doc, h.ctx);

    // 1. Create a stroke inside `history.run`, then `discardTop` it (B5 empty text-box discard flow):
    // `undo()` deletes the created struct and pushes a redo StackItem; `dropNewestRedoStackItems`
    // clears its `keep` flag via `manager.clear(false, true)` so 0 deleted structs stay kept!
    history.run('create-ephemeral', { step: 1 }, () => {
      page.setStroke('s-ephemeral', new Uint8Array([42]));
    });
    const top1 = history.top;
    expect(top1).not.toBeNull();
    if (top1 !== null) {
      expect(history.discardTop(top1)).toBe(true);
    }
    expect(page.stroke('s-ephemeral')).toBeNull();
    expect(history.canRedo).toBe(false);
    expect(getAllDeletedKeepStates(doc)).toEqual([false]);

    // 2. Also verify when an older redo entry ALREADY exists on the same UndoManager before `discardTop`:
    // Create step A + step B, undo step B (so `redoStack` has 1 preserved item with `keep === true`),
    // then discard step A (`top`)! Older redo's `keep === true` stays preserved while step A's clears to `false`!
    const h2 = createHistoryHarness();
    const history2 = createNotebookHistory<{ step: number }>({
      docs: h2.provider,
      origins: h2.origins,
    });
    const doc2 = h2.openDoc(pgId);
    const unsub2 = history2.attach(pgId, doc2);
    const page2 = pageOf(doc2, h2.ctx);

    history2.run('step-A', { step: 1 }, () => {
      page2.setStroke('s-A', new Uint8Array([1]));
    });
    history2.run('step-B', { step: 2 }, () => {
      page2.setStroke('s-B', new Uint8Array([2]));
    });
    // Undo `step-B` -> `redoStack` has 1 older item (`s-B` deleted with `keep === true`), `top` is now `step-A`!
    history2.undo();
    expect(history2.canRedo).toBe(true);
    expect(getAllDeletedKeepStates(doc2)).toEqual([true]);

    const topA = history2.top;
    expect(topA?.label).toBe('step-A');
    if (topA !== null) {
      expect(history2.discardTop(topA)).toBe(true);
    }
    // `s-A` was deleted & discarded (`keep === false`), while `s-B` remains redoable (`keep === true`)!
    expect(history2.canRedo).toBe(true);
    expect(getAllDeletedKeepStates(doc2).sort()).toEqual([false, true]);
    history2.redo();
    expect(page2.stroke('s-B')).toEqual(new Uint8Array([2]));
    expect(page2.stroke('s-A')).toBeNull();

    unsub();
    unsub2();
    history.destroy();
    history2.destroy();
    h.cleanup();
    h2.cleanup();
  });
});
