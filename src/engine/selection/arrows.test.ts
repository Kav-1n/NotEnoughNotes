/**
 * C3 items 6-8 and 12: arrows through the selection ops and their consumers, on real page documents and the real
 * `NotebookHistory` (the rig of styleBits.test.ts) and a real stroke index for hit tests.
 *
 * An arrow is a codec v1 polyline stroke whose samples come from `shapeSamples`, so every consumer that reads
 * samples or the outline treats it as one more shape stroke. These cases pin the ones C3 touches: toggles and
 * re-weight rebuild heads (one Undo step each), shaft edits carry the heads, and bake, recolour, duplicate (C8
 * Option-drag), hit tests (tap, lasso 60 % rule, both erasers) and the stored bytes keep the arrow form.
 *
 * B10 (`isWritingStroke`, src/features/recognition/segment.ts:36) is outside the engine's import boundary: it rejects
 * a stroke with a `shape`, which every arrow has; the case below pins that.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  SHAPE_KIND,
  TOOL,
  decodeStroke,
  encodeStroke,
  loadArrowKit,
  outlineBounds,
  outlineStroke,
  preciseErase,
  shapeSamples,
  type ShapeFit,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import { parseArrow, withArrowheads } from '@/ink/shapes/arrow';
import type { Matrix, Point } from '@/lib/pure/geometry';
import { createNotebookHistory, type PageAccessor } from '@/model';
import { createFakeClock } from '@/test/data';
import { makeStroke } from '@/test/ink/fixtures';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createPageDocs } from '../layout/docs';
import { createStrokeIndex } from '../spatial/strokeIndex';
import type { HistoryMeta, ToolPointer } from '../types';
import { createSelection, type SelectionEnv } from './index';
import {
  applyMatrixToSelection,
  commitDuplicateAtDelta,
  hitAt,
  lassoHits,
  recolorSelection,
  reweightSelection,
  selectedArrowheads,
  setArrowhead,
} from './ops';
import { shapeNodes, startShapeClaim } from './shapeEdit';
import { controllerFor } from './state';

const END = Object.freeze({ start: false, end: true });
const START = Object.freeze({ start: true, end: false });
const BOTH = Object.freeze({ start: true, end: true });
const NONE = Object.freeze({ start: false, end: false });
const WIDTHS = [0.5, 2, 8, 20] as const;

// The arrow kit is a lazy chunk (ruling 3); src/engine/tools/arrows.test.ts pins the paths before it loads.
beforeAll(async () => {
  expect(await loadArrowKit()).not.toBeNull();
});

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('expected a value');
  return v;
}

const hex = (b: Uint8Array): string => [...b].map((v) => v.toString(16).padStart(2, '0')).join('');

const fromHex = (s: string): Uint8Array =>
  Uint8Array.from({ length: s.length / 2 }, (_, i) => parseInt(s.slice(2 * i, 2 * i + 2), 16));

/**
 * An end-headed arrow on an 80 pt line at width 2, as `shapeSamples` and `encodeStroke` stored it when C3 was built.
 * C3 changes no codec, so these are the bytes every pre-C3 build reads and writes (D3).
 */
const COMMITTED_ARROW_HEX = [
  '010111000100ffff191820ff0000004000b232f29a010700020c00002042000070420000f0420000704254c0d7420000',
  '54420000f0420000704254c0d742000086420000f0420000704249802880028002800280028002800280028002800280',
  '028002800280028002800280028002800280028002800280028002800280028002800280028002800280028002800280',
  '02800280028002800280028002c101c101c101c101c101c101c101c101c201c201c201c201c201c201c201c201c101c1',
  '01c101c101c101c101c101c101c201c201c201c201c201c201c201c201803c0000000000000000000000000000000000',
  '00000000000000000000000000000000000000000000006f6f6f6f6f6f6f6f707070707070707070707070707070706f',
  '6f6f6f6f6f6f6f0001000100010001000100010001000100000100010001000100010001000100010000010001000100',
  '010000010001000100000100010000010001000001000100010000010001008000000000000000000000000000000000',
  '000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000',
  '0000000000000000',
].join('');

function expectedHead(width: number): number {
  return Math.min(48, Math.max(10, 6 + 4 * width));
}

const line = (x0: number, y0: number, x1: number, y1: number): ShapeFit => ({
  kind: SHAPE_KIND.line,
  params: Object.freeze([x0, y0, x1, y1].map(Math.fround)),
});

const poly = (...xy: number[]): ShapeFit => ({
  kind: SHAPE_KIND.polyline,
  params: Object.freeze(xy.map(Math.fround)),
});

/** Barb lengths of every head (`[T, L, T, R, T]` at the end, `[S, R', S, L', S]` at the start). */
function barbLengths(fit: ShapeFit): number[] {
  const parts = parseArrow(fit);
  if (parts === null) return [];
  const p = fit.params;
  const n = p.length / 2;
  const d = (a: number, b: number): number =>
    Math.hypot((p[2 * a] ?? 0) - (p[2 * b] ?? 0), (p[2 * a + 1] ?? 0) - (p[2 * b + 1] ?? 0));
  const out: number[] = [];
  if (parts.heads.start) out.push(d(0, 1), d(0, 3));
  if (parts.heads.end) out.push(d(n - 1, n - 2), d(n - 1, n - 4));
  return out;
}

/** A stroke sampled from `fit` as the shape tools write it. */
function shapeStroke(tool: ToolCode, width: number, fit: ShapeFit): StrokeData {
  const raw = makeStroke({
    tool,
    style: { width },
    x: [fit.params[0] ?? 0, fit.params[2] ?? 0],
    y: [fit.params[1] ?? 0, fit.params[3] ?? 0],
    pressure: [0.5, 0.5],
  });
  return must(shapeSamples(fit, raw));
}

const ARROW = withArrowheads(line(100, 100, 300, 100), END, 2);
const TWO = withArrowheads(poly(100, 200, 260, 200, 260, 380), BOTH, 4);

const SEEDS: readonly (readonly [string, StrokeData])[] = [
  ['arrow', shapeStroke(TOOL.ballpoint, 2, ARROW)],
  ['two', shapeStroke(TOOL.fineliner, 4, TWO)],
  ['line', shapeStroke(TOOL.ballpoint, 2, line(350, 100, 550, 160))],
  [
    'rect',
    shapeStroke(TOOL.ballpoint, 2, {
      kind: SHAPE_KIND.rectangle,
      params: Object.freeze([450, 300, 120, 60, 0]),
    }),
  ],
  [
    'ink',
    makeStroke({
      style: { width: 2 },
      x: [380, 410, 440, 470, 500],
      y: [450, 440, 460, 445, 455],
      pressure: [0.4, 0.5, 0.6, 0.5, 0.4],
    }),
  ],
  ['hl', shapeStroke(TOOL.highlighter, 12, line(80, 520, 300, 520))],
];

function pointer(at: Point): ToolPointer {
  return {
    pointerId: 1,
    pointerType: 'pen',
    pageId: 'p',
    at,
    client: at,
    samples: [],
    predicted: [],
    t: 0,
    buttons: 1,
    twistSeen: false,
    shiftKey: false,
    altKey: false,
  };
}

async function arrowEnv() {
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
  for (const [id, stroke] of SEEDS) page.setStroke(id, encodeStroke(stroke), 'seed');
  const index = createStrokeIndex();
  const reindex = (): void => {
    index.clear();
    for (const id of page.strokeIds()) index.upsert(id, must(page.stroke(id)));
  };
  reindex();
  let readOnly = false;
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
        reindex();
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
      strokesInRect: (_p: string, r: { x: number; y: number; w: number; h: number }): string[] =>
        index.search(r).map((s) => s.id),
      strokesAt: (_p: string, at: Point, tol: number): string[] => index.strokesAt(at, tol),
      itemsAt: () => [],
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
      toClient: (_p: string, pt: Point) => pt,
      zoom: () => 1,
    },
    strings: {},
    ids: { newId: () => `n${String((ids += 1))}` },
    hlc: kit.hlc,
    clock: kit.clock,
    excludeFromTiles: () => () => undefined,
    renderSelection: () => Promise.reject(new Error('no canvas')),
    status: { readOnly: () => readOnly },
    setPointerInterceptor: () => () => undefined,
  } as unknown as SelectionEnv;
  const sel = createSelection(env).selection;
  const ctrl = must(controllerFor(sel));
  const select = (strokeIds: readonly string[]): void => {
    sel.set({ empty: false, pageId: 'p', strokeIds, itemIds: [] });
  };
  const read = (id: string): StrokeData => {
    const r = decodeStroke(must(page.stroke(id)));
    if (!r.ok) throw new Error(`${id}: decode failed (${r.reason})`);
    return r.stroke;
  };
  const snapshot = (): string =>
    page
      .strokeIds()
      .sort()
      .map((id) => `${id}:${hex(must(page.stroke(id)))}`)
      .join('|');
  return {
    env,
    ctrl,
    history,
    page,
    index,
    select,
    read,
    snapshot,
    setReadOnly: (v: boolean) => {
      readOnly = v;
    },
  };
}

describe('C3 item 1: an arrow is a plain codec v1 polyline', () => {
  it('stored bytes decode on the unchanged decoder and round-trip bit for bit (B11 sync, B11v versions/.nen)', () => {
    for (const [id, stroke] of SEEDS.slice(0, 2)) {
      const bytes = encodeStroke(stroke);
      const r = decodeStroke(bytes);
      if (!r.ok) throw new Error(`${id}: ${r.reason}`);
      expect(r.stroke.shape?.kind).toBe(SHAPE_KIND.polyline);
      expect(r.stroke.shape).toEqual(stroke.shape);
      expect(hex(encodeStroke(r.stroke))).toBe(hex(bytes));
    }
  });

  it('every arrow carries a shape fit, so B10 handwriting recognition (isWritingStroke) skips it', () => {
    for (const [, stroke] of SEEDS.slice(0, 2)) {
      expect(stroke.shape).toBeDefined();
      expect(parseArrow(must(stroke.shape))?.heads.end).toBe(true);
    }
  });

  it('committed arrow bytes decode with the unchanged codec into the same arrow and re-encode bit for bit (D3)', () => {
    const r = decodeStroke(fromHex(COMMITTED_ARROW_HEX));
    if (!r.ok) throw new Error(r.reason);
    const fit = must(r.stroke.shape);
    expect(fit).toEqual(withArrowheads(line(40, 60, 120, 60), END, 2));
    expect(parseArrow(fit)?.heads).toEqual(END);
    for (const b of barbLengths(fit)) expect(b).toBeCloseTo(expectedHead(2), 2);
    expect(r.stroke.style.width).toBe(2);
    expect(hex(encodeStroke(r.stroke))).toBe(COMMITTED_ARROW_HEX);
  });
});

describe('C3 item 8: setArrowhead and selectedArrowheads', () => {
  it('adds and removes heads on a line in one Undo step each, under the same id', async () => {
    const t = await arrowEnv();
    const before = t.snapshot();
    t.select(['line']);
    expect(selectedArrowheads(t.env, t.ctrl)).toEqual(NONE);
    expect(setArrowhead(t.env, t.ctrl, 'end', true, 'Arrowhead')).toBe(true);
    const one = must(t.read('line').shape);
    expect(parseArrow(one)?.heads).toEqual(END);
    for (const b of barbLengths(one))
      expect(Math.abs(b - expectedHead(2))).toBeLessThanOrEqual(0.01);
    expect(selectedArrowheads(t.env, t.ctrl)).toEqual(END);
    expect(setArrowhead(t.env, t.ctrl, 'start', true, 'Arrowhead')).toBe(true);
    expect(parseArrow(must(t.read('line').shape))?.heads).toEqual(BOTH);
    expect(t.page.strokeIds().sort()).toEqual(SEEDS.map(([id]) => id).sort());
    // Off again: back to the plain line.
    expect(setArrowhead(t.env, t.ctrl, 'end', false, 'Arrowhead')).toBe(true);
    expect(setArrowhead(t.env, t.ctrl, 'start', false, 'Arrowhead')).toBe(true);
    expect(t.read('line').shape).toEqual(SEEDS[2]?.[1].shape);
    for (let i = 0; i < 4; i++) expect(t.history.undo()).not.toBeNull();
    expect(t.snapshot()).toBe(before);
    expect(t.history.redo()).not.toBeNull();
    expect(parseArrow(must(t.read('line').shape))?.heads).toEqual(END);
  });

  it.each(WIDTHS.map((w) => [w] as const))(
    'heads added by the toggle are sized from the stroke width (%s pt)',
    async (width) => {
      const t = await arrowEnv();
      t.select(['line']);
      expect(reweightSelection(t.env, t.ctrl, width, 'Weight')).toBe(true);
      expect(setArrowhead(t.env, t.ctrl, 'end', true, 'Arrowhead')).toBe(true);
      const fit = must(t.read('line').shape);
      expect(barbLengths(fit)).toHaveLength(2);
      for (const b of barbLengths(fit)) {
        expect(Math.abs(b - expectedHead(width))).toBeLessThanOrEqual(0.01);
      }
    },
  );

  it('a polyline shaft and an existing arrow toggle their heads', async () => {
    const t = await arrowEnv();
    t.select(['two']);
    expect(selectedArrowheads(t.env, t.ctrl)).toEqual(BOTH);
    expect(setArrowhead(t.env, t.ctrl, 'end', false, 'Arrowhead')).toBe(true);
    const fit = must(t.read('two').shape);
    expect(parseArrow(fit)?.heads).toEqual(START);
    expect(parseArrow(fit)?.shaft.params).toEqual(poly(100, 200, 260, 200, 260, 380).params);
  });

  it('refuses without an edit: no change, read-only, several strokes, a rectangle, ink or the highlighter', async () => {
    const t = await arrowEnv();
    const before = t.snapshot();
    t.select(['arrow']);
    expect(setArrowhead(t.env, t.ctrl, 'end', true, 'Arrowhead')).toBe(false);
    t.setReadOnly(true);
    // A read-only page still reports the heads (the toggles show them, disabled) but never writes.
    expect(selectedArrowheads(t.env, t.ctrl)).toEqual(END);
    expect(setArrowhead(t.env, t.ctrl, 'start', true, 'Arrowhead')).toBe(false);
    expect(setArrowhead(t.env, t.ctrl, 'end', false, 'Arrowhead')).toBe(false);
    t.setReadOnly(false);
    for (const ids of [['arrow', 'line'], ['rect'], ['ink'], ['hl']]) {
      t.select(ids);
      expect(selectedArrowheads(t.env, t.ctrl), ids.join()).toBeNull();
      expect(setArrowhead(t.env, t.ctrl, 'end', true, 'Arrowhead'), ids.join()).toBe(false);
    }
    expect(t.snapshot()).toBe(before);
    expect(t.history.undo()).toBeNull();
  });
});

describe('C3 item 7: re-weight rebuilds heads in one Undo step', () => {
  it.each(WIDTHS.map((w) => [w] as const))('to %s pt', async (width) => {
    const t = await arrowEnv();
    const before = t.snapshot();
    t.select(['arrow', 'two', 'line', 'ink']);
    expect(reweightSelection(t.env, t.ctrl, width, 'Weight')).toBe(true);
    for (const id of ['arrow', 'two']) {
      const s = t.read(id);
      expect(s.style.width).toBe(Math.fround(width));
      const fit = must(s.shape);
      expect(parseArrow(fit)?.heads).toEqual(id === 'arrow' ? END : BOTH);
      for (const b of barbLengths(fit)) {
        expect(Math.abs(b - expectedHead(width)), id).toBeLessThanOrEqual(0.01);
      }
      // The stored samples are the arrow's own (`shapeSamples` at the new width).
      expect(s.samples.x.length).toBeGreaterThan(0);
    }
    expect(t.read('line').style.width).toBe(Math.fround(width));
    expect(t.read('line').shape).toEqual(SEEDS[2]?.[1].shape);
    expect(t.read('ink').style.width).toBe(Math.fround(width));
    expect(t.history.undo()).not.toBeNull();
    expect(t.snapshot()).toBe(before);
  });
});

describe('C3 item 6: shaft nodes and moves', () => {
  it('shapeNodes gives the shaft vertices only', () => {
    expect(shapeNodes(ARROW)).toEqual([
      { x: 100, y: 100 },
      { x: 300, y: 100 },
    ]);
    expect(shapeNodes(TWO)).toHaveLength(3);
  });

  it('dragging the tip rewrites the arrow under its id; the head rides with the end segment', async () => {
    const t = await arrowEnv();
    t.select(['arrow']);
    const fit = must(t.ctrl.api.get().shape);
    const node = must(shapeNodes(fit)[1]);
    const claim = startShapeClaim(
      t.env,
      t.ctrl,
      1,
      pointer(node),
      { label: 'Edit shape', failed: 'Shape edit failed', prompt: 'Tap where the point goes' },
      vi.fn(),
    );
    claim.onPointerMove(pointer({ x: 340, y: 160 }));
    claim.onPointerUp(pointer({ x: 340, y: 160 }));
    const after = must(t.read('arrow').shape);
    const parts = must(parseArrow(after));
    expect(parts.heads).toEqual(END);
    const [, , tx = 0, ty = 0] = parts.shaft.params;
    expect(Math.hypot(tx - 340, ty - 160)).toBeLessThan(12);
    for (const b of barbLengths(after)) expect(b).toBeCloseTo(expectedHead(2), 2);
    expect(t.history.undo()).not.toBeNull();
    expect(t.read('arrow').shape).toEqual(ARROW);
  });
});

describe('C3 item 12: consumers keep the arrow', () => {
  it('the outline (tiles, stroke cache, selection PNG, SVG and PDF export, thumbnails) covers the tip and barb ends', () => {
    for (const [id, stroke] of SEEDS.slice(0, 2)) {
      const outline = outlineStroke(stroke);
      expect(outline.points.length, id).toBeGreaterThan(0);
      expect(outline.points.every(Number.isFinite), id).toBe(true);
      const box = must(outlineBounds(outline));
      const p = must(stroke.shape).params;
      for (let i = 0; i < p.length; i += 2) {
        const x = p[i] ?? Number.NaN;
        const y = p[i + 1] ?? Number.NaN;
        expect(x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h, id).toBe(true);
      }
    }
  });

  it('recolour keeps the arrow form bit for bit', async () => {
    const t = await arrowEnv();
    t.select(['arrow', 'two']);
    expect(recolorSelection(t.env, t.ctrl, '#C0392B', 'Recolour')).toBe(true);
    expect(t.read('arrow').shape).toEqual(ARROW);
    expect(t.read('two').shape).toEqual(TWO);
    expect(t.read('arrow').style.color.startsWith('#C0392B')).toBe(true);
  });

  it('bake (rotate, scale, move) keeps parseable heads, scaled with the arrow; a shear still parses', async () => {
    const t = await arrowEnv();
    const c = 1.5 * Math.cos(Math.PI / 6);
    const s = 1.5 * Math.sin(Math.PI / 6);
    const similarity: Matrix = [c, s, -s, c, 40, -20];
    t.select(['arrow', 'two']);
    expect(applyMatrixToSelection(t.env, t.ctrl, similarity, 'Rotate')).toBe(true);
    const a = must(t.read('arrow').shape);
    expect(parseArrow(a)?.heads).toEqual(END);
    for (const b of barbLengths(a)) expect(b).toBeCloseTo(expectedHead(2) * 1.5, 2);
    expect(parseArrow(must(t.read('two').shape))?.heads).toEqual(BOTH);
    expect(applyMatrixToSelection(t.env, t.ctrl, [1, 0, 0.4, 1, 0, 0], 'Skew')).toBe(true);
    expect(parseArrow(must(t.read('arrow').shape))?.heads).toEqual(END);
    expect(parseArrow(must(t.read('two').shape))?.heads).toEqual(BOTH);
  });

  it('C8 Option-drag duplicate (commitDuplicateAtDelta) copies the arrow, moved, heads intact', async () => {
    const t = await arrowEnv();
    t.select(['arrow']);
    const res = must(await commitDuplicateAtDelta(t.env, t.ctrl, 30, 40));
    expect(res.strokeIds).toHaveLength(1);
    const copy = must(t.read(must(res.strokeIds[0])).shape);
    expect(parseArrow(copy)?.heads).toEqual(END);
    copy.params.forEach((v, i) => {
      expect(v - (ARROW.params[i] ?? 0)).toBeCloseTo(i % 2 === 0 ? 30 : 40, 3);
    });
    expect(t.read('arrow').shape).toEqual(ARROW);
  });

  it('tap hits a barb, and the lasso selects by the 60 % rule', async () => {
    const t = await arrowEnv();
    const parts = barbLengths(ARROW);
    expect(parts).toHaveLength(2);
    // The left barb's end, well off the shaft.
    const barb = {
      x: ARROW.params[ARROW.params.length - 8] ?? 0,
      y: ARROW.params[ARROW.params.length - 7] ?? 0,
    };
    expect(Math.abs(barb.y - 100)).toBeGreaterThan(5);
    expect(hitAt(t.env, 'p', barb).strokeId).toBe('arrow');
    const filters = { handwriting: true, shapes: true, images: true, text: true, studyTape: true };
    const around: Point[] = [
      { x: 90, y: 80 },
      { x: 320, y: 80 },
      { x: 320, y: 120 },
      { x: 90, y: 120 },
    ];
    expect(lassoHits(t.env, 'p', around, filters as never).strokeIds).toContain('arrow');
    const headOnly: Point[] = [
      { x: 270, y: 80 },
      { x: 320, y: 80 },
      { x: 320, y: 120 },
      { x: 270, y: 120 },
    ];
    expect(lassoHits(t.env, 'p', headOnly, filters as never).strokeIds).not.toContain('arrow');
  });

  it('the stroke eraser hits a barb; the precise eraser splits the arrow into plain pieces', async () => {
    const t = await arrowEnv();
    const barbEnd = {
      x: ARROW.params[ARROW.params.length - 8] ?? 0,
      y: ARROW.params[ARROW.params.length - 7] ?? 0,
    };
    expect(t.index.strokesTouching([barbEnd, { x: barbEnd.x + 1, y: barbEnd.y }], 2)).toContain(
      'arrow',
    );
    const pieces = must(
      preciseErase(
        t.read('arrow'),
        [
          { x: 200, y: 50 },
          { x: 200, y: 150 },
        ],
        4,
      ),
    );
    expect(pieces.length).toBeGreaterThanOrEqual(2);
    for (const piece of pieces) {
      expect(piece.shape).toBeUndefined();
      expect(decodeStroke(encodeStroke(piece)).ok).toBe(true);
    }
  });
});
