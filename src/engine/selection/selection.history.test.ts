/**
 * Undo/redo identity on stored bytes through the real `NotebookHistory` and real page documents
 * (B3s-fix ruling 16; replaces the fake-history property that lived in selection.more.test.ts).
 */
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { decodeStroke, encodeStroke, TOOL, type StrokeData } from '@/ink';
import { createNotebookHistory, type PageAccessor } from '@/model';
import { createFakeClock } from '@/test/data';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createPageDocs } from '../layout/docs';
import type { HistoryMeta } from '../types';
import { copySelection, pasteInternal, resetClipboard } from './clipboard';
import { createSelection, type SelectionEnv } from './index';
import { applyMatrixToSelection, deleteSelection, recolorSelection } from './ops';
import { controllerFor } from './state';
import { selectionStrings } from './strings';
import { transformMeasureFixture } from './transform';

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('expected a value');
  return v;
}

function stroke(i: number, tool: StrokeData['tool'] = TOOL.ballpoint): StrokeData {
  const f = must(transformMeasureFixture(i + 1).strokes[i]);
  return { ...f, tool };
}

const hex = (b: Uint8Array): string => [...b].map((v) => v.toString(16).padStart(2, '0')).join('');

async function realEnv(strokeCount: number) {
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, createFakeClock());
  const history = createNotebookHistory<HistoryMeta>({ docs, origins: kit.model.origins });
  const pages = createPageDocs({
    docs,
    model: kit.model,
    history,
    onOpened: vi.fn(),
    onClosing: vi.fn(),
  });
  pages.setWanted(['p']);
  const page: PageAccessor = must(await pages.opened('p'));
  page.ensureMeta({ notebookId: 'nb1' }, 'seed');
  for (let i = 0; i < strokeCount; i += 1) {
    page.setStroke(`s${String(i)}`, encodeStroke(stroke(i)), 'seed');
  }
  let ids = 0;
  const env = {
    actions: { changed: vi.fn(), invoke: vi.fn() },
    pages: {
      page: () => page,
      subscribe: () => () => undefined,
      notebook: () => ({ registerAsset: vi.fn() }),
      edit: (_id: string, label: string, fn: (p: PageAccessor) => unknown) => {
        if (history.busy) return null;
        const value = history.run(label, { pageId: 'p', camera: null, selection: null }, () =>
          fn(page),
        );
        return { value };
      },
      scrollToPage: () => undefined,
      hold: () => ({ ready: Promise.resolve(page), release: () => undefined }),
      itemEnv: () => ({ notebookId: 'nb1' }),
      bounds: () => ({ x: 0, y: 0, w: 612, h: 792 }),
      record: () => ({ size: { w: 612, h: 792 } }),
    },
    items: { get: () => undefined },
    hit: {
      strokesInRect: (): string[] => page.strokeIds(),
      stroke: (_p: string, id: string) => {
        const b = page.stroke(id);
        const r = b === null ? null : decodeStroke(b);
        return r?.ok === true ? r.stroke : null;
      },
    },
    history,
    overlay: { request: vi.fn(), element: { ownerDocument: { defaultView: null } } },
    camera: {
      state: () => ({}),
      toClient: (_p: string, pt: { x: number; y: number }) => pt,
      zoom: () => 1,
    },
    strings: {},
    ids: { newId: () => `n${String((ids += 1))}` },
    hlc: kit.hlc,
    clock: kit.clock,
    excludeFromTiles: () => () => undefined,
    renderSelection: () => Promise.reject(new Error('no canvas')),
    status: { readOnly: () => false },
    setPointerInterceptor: () => () => undefined,
  } as unknown as SelectionEnv;
  const sel = createSelection(env).selection;
  const ctrl = must(controllerFor(sel));
  const snapshot = (): string =>
    page
      .strokeIds()
      .sort()
      .map((id) => `${id}:${hex(must(page.stroke(id)))}`)
      .join('|');
  const selectAll = (): boolean => {
    const strokeIds = page.strokeIds();
    if (strokeIds.length === 0) return false;
    sel.set({ empty: false, pageId: 'p', strokeIds, itemIds: [] });
    return true;
  };
  return { env, ctrl, history, snapshot, selectAll, page, sel };
}

type Op =
  | { kind: 'move'; dx: number; dy: number }
  | { kind: 'rotate' }
  | { kind: 'delete' }
  | { kind: 'paste' };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc
    .record({ dx: fc.integer({ min: -30, max: 30 }), dy: fc.integer({ min: -30, max: 30 }) })
    .map((v): Op => ({ kind: 'move', ...v })),
  fc.constant<Op>({ kind: 'rotate' }),
  fc.constant<Op>({ kind: 'delete' }),
  fc.constant<Op>({ kind: 'paste' }),
);

describe('undo and redo are the identity on stored bytes (real NotebookHistory)', () => {
  it('holds for transforms, pastes and deletes', async () => {
    resetClipboard();
    const strings = selectionStrings({} as never);
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 6 }), async (ops) => {
        resetClipboard();
        const t = await realEnv(3);
        const original = t.snapshot();
        let wrote = 0;
        for (const op of ops) {
          if (!t.selectAll()) break;
          if (op.kind === 'move') {
            applyMatrixToSelection(t.env, t.ctrl, [1, 0, 0, 1, op.dx, op.dy], 'Move');
          } else if (op.kind === 'rotate') {
            applyMatrixToSelection(t.env, t.ctrl, [0, 1, -1, 0, 300, 0], 'Rotate');
          } else if (op.kind === 'delete') {
            deleteSelection(t.env, t.ctrl, 'Delete');
          } else {
            copySelection(t.env, t.ctrl, { strings, announce: vi.fn() });
            await pasteInternal(t.env, t.ctrl, {
              pageId: 'p',
              place: { anchor: null, viewportAt: null },
              strings,
              announce: vi.fn(),
            });
          }
          wrote += 1;
        }
        const final = t.snapshot();
        let undone = 0;
        while (t.history.undo() !== null) undone += 1;
        expect(undone).toBeGreaterThan(0);
        expect(undone).toBeLessThanOrEqual(wrote);
        expect(t.snapshot()).toBe(original);
        while (t.history.redo() !== null) undone -= 1;
        expect(undone).toBe(0);
        expect(t.snapshot()).toBe(final);
      }),
      { numRuns: 20 },
    );
  });

  it('writes one undo step per operation', async () => {
    const t = await realEnv(3);
    const original = t.snapshot();
    t.selectAll();
    applyMatrixToSelection(t.env, t.ctrl, [1, 0, 0, 1, 12, 5], 'Move');
    expect(t.snapshot()).not.toBe(original);
    expect(t.history.undo()).not.toBeNull();
    expect(t.snapshot()).toBe(original);
    expect(t.history.undo()).toBeNull();
  });
});

describe('inkColor snapshot field (B3s-fix2 ruling 8)', () => {
  const styled = (i: number, tool: StrokeData['tool'], color: string): StrokeData => {
    const base = stroke(i, tool);
    return { ...base, style: { ...base.style, color } };
  };

  async function withStrokes(specs: readonly [StrokeData['tool'], string][]) {
    const t = await realEnv(0);
    specs.forEach(([tool, color], i) => {
      t.page.setStroke(`c${String(i)}`, encodeStroke(styled(i, tool, color)), 'seed');
    });
    const ids = t.page.strokeIds();
    if (ids.length > 0) t.sel.set({ empty: false, pageId: 'p', strokeIds: ids, itemIds: [] });
    return t;
  }

  it('is the shared colour when every pen stroke has the same colour', async () => {
    const t = await withStrokes([
      [TOOL.ballpoint, '#112233FF'],
      [TOOL.fountain, '#112233FF'],
    ]);
    expect(t.sel.get().inkColor).toBe('#112233');
  });

  it('is null for mixed colours', async () => {
    const t = await withStrokes([
      [TOOL.ballpoint, '#112233FF'],
      [TOOL.ballpoint, '#445566FF'],
    ]);
    expect(t.sel.get().inkColor).toBeNull();
  });

  it('looks only at the pen strokes when a pen stroke is selected', async () => {
    const t = await withStrokes([
      [TOOL.ballpoint, '#112233FF'],
      [TOOL.highlighter, '#FFEE0066'],
    ]);
    expect(t.sel.get().inkColor).toBe('#112233');
  });

  it('looks at the highlighter strokes when there is no pen stroke', async () => {
    const t = await withStrokes([
      [TOOL.highlighter, '#FFEE0066'],
      [TOOL.highlighter, '#FFEE0066'],
    ]);
    expect(t.sel.get().inkColor).toBe('#FFEE00');
    const mixed = await withStrokes([
      [TOOL.highlighter, '#FFEE0066'],
      [TOOL.highlighter, '#00EEFF66'],
    ]);
    expect(mixed.sel.get().inkColor).toBeNull();
  });

  it('is null without strokes', async () => {
    const t = await withStrokes([]);
    expect(t.sel.get().inkColor).toBeNull();
    t.sel.set({ empty: false, pageId: 'p', strokeIds: [], itemIds: [] });
    expect(t.sel.get().inkColor).toBeNull();
  });

  it('follows a recolour and its undo', async () => {
    const t = await withStrokes([
      [TOOL.ballpoint, '#112233FF'],
      [TOOL.ballpoint, '#445566FF'],
    ]);
    expect(t.sel.get().inkColor).toBeNull();
    expect(recolorSelection(t.env, t.ctrl, '#ff0000', 'Recolor')).toBe(true);
    expect(t.sel.get().inkColor).toBe('#FF0000');
    expect(t.history.undo()).not.toBeNull();
    expect(t.sel.get().inkColor).toBeNull();
    expect(t.history.redo()).not.toBeNull();
    expect(t.sel.get().inkColor).toBe('#FF0000');
  });
});
