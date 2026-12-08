/**
 * C6a (coordinator ruling 3): edits keep codec flag bits 7 (`filled`) and 8 (`dotted`), because
 * every op spreads the stroke's style. Real page documents and the real `NotebookHistory`, as in
 * selection.history.test.ts. Each case reads the stored bytes back: every record decodes, each
 * stroke (or piece, or copy) carries exactly the keys and bits of the stroke it came from, the
 * plain control stroke never gains them, and the edit itself happened.
 *
 * Precise erase runs `preciseErase` and `encodeStroke` against the page as the eraser tool does
 * (src/engine/tools/eraser.ts), without the pointer rig. Elements (B3e) is not in this base: its
 * case joins this file at the B3e merge.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  CODEC_FLAG,
  decodeStroke,
  encodeStroke,
  preciseErase,
  shapeSamples,
  SHAPE_KIND,
  TOOL,
  type ShapeFit,
  type StrokeData,
  type StrokeStyle,
  type ToolCode,
} from '@/ink';
import type { Matrix, Point } from '@/lib/pure/geometry';
import { createNotebookHistory, type PageAccessor } from '@/model';
import { createFakeClock } from '@/test/data';
import { makeStroke } from '@/test/ink/fixtures';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createPageDocs } from '../layout/docs';
import type { HistoryMeta, ToolPointer } from '../types';
import { copySelection, duplicateSelection, pasteInternal, resetClipboard } from './clipboard';
import { createSelection, type SelectionEnv } from './index';
import { applyMatrixToSelection, recolorSelection, reweightSelection } from './ops';
import { shapeNodes, startShapeClaim } from './shapeEdit';
import { controllerFor } from './state';
import { selectionStrings } from './strings';

type Keys = Pick<StrokeStyle, 'filled' | 'dotted'>;

const BOTH: Keys = { filled: true, dotted: true };
const FILLED: Keys = { filled: true };
const DOTTED: Keys = { dotted: true };
const NONE: Keys = {};
const KEY_NAMES = ['filled', 'dotted'] as const;
const C6A_BITS = CODEC_FLAG.filled | CODEC_FLAG.dotted;

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('expected a value');
  return v;
}

const hex = (b: Uint8Array): string => [...b].map((v) => v.toString(16).padStart(2, '0')).join('');

const flagsOf = (b: Uint8Array): number => (b[2] ?? 0) | ((b[3] ?? 0) << 8);

const bitsOf = (keys: Keys): number =>
  (keys.filled === true ? CODEC_FLAG.filled : 0) | (keys.dotted === true ? CODEC_FLAG.dotted : 0);

/** A closed or open shape stroke, sampled from `fit` as the shape tools write it. */
function shape(tool: ToolCode, keys: Keys, fit: ShapeFit): StrokeData {
  const raw = makeStroke({
    tool,
    style: { ...keys, width: 3 },
    x: [fit.params[0] ?? 0, fit.params[2] ?? 0],
    y: [fit.params[1] ?? 0, fit.params[3] ?? 0],
    pressure: [0.5, 0.5],
  });
  return must(shapeSamples(fit, raw));
}

/** A freehand stroke from x 100 to 220 around `y`. */
function freehand(tool: ToolCode, keys: Keys, y: number): StrokeData {
  return makeStroke({
    tool,
    style: { ...keys, width: 3 },
    x: [100, 130, 160, 190, 220],
    y: [y, y - 10, y + 10, y - 5, y + 5],
    pressure: [0.4, 0.5, 0.6, 0.5, 0.4],
  });
}

interface Seed {
  readonly id: string;
  readonly keys: Keys;
  readonly stroke: StrokeData;
}

/**
 * Closed shapes on the fill tools (1, 2, 3, 5), an open dotted line, dotted freehand ink and a
 * plain control stroke. Writers set at most one of `dashed` and `dotted`, so `dashed` is false.
 */
const SEEDS: readonly Seed[] = [
  {
    id: 'rect',
    keys: BOTH,
    stroke: shape(TOOL.ballpoint, BOTH, {
      kind: SHAPE_KIND.rectangle,
      params: [150, 120, 80, 50, 0.2],
    }),
  },
  {
    id: 'tri',
    keys: BOTH,
    stroke: shape(TOOL.fineliner, BOTH, {
      kind: SHAPE_KIND.triangle,
      params: [260, 100, 330, 110, 290, 170],
    }),
  },
  {
    id: 'ellipse',
    keys: FILLED,
    stroke: shape(TOOL.pencil, FILLED, {
      kind: SHAPE_KIND.ellipse,
      params: [140, 260, 45, 28, 0.3],
    }),
  },
  {
    id: 'poly',
    keys: FILLED,
    stroke: shape(TOOL.fountain, FILLED, {
      kind: SHAPE_KIND.polygon,
      params: [300, 300, 360, 300, 370, 350, 310, 360],
    }),
  },
  {
    id: 'line',
    keys: DOTTED,
    stroke: shape(TOOL.fineliner, DOTTED, { kind: SHAPE_KIND.line, params: [60, 400, 260, 430] }),
  },
  { id: 'ink', keys: DOTTED, stroke: freehand(TOOL.ballpoint, DOTTED, 480) },
  { id: 'plain', keys: NONE, stroke: freehand(TOOL.ballpoint, NONE, 530) },
];

const ALL_IDS = SEEDS.map((s) => s.id);

function seed(id: string): Seed {
  return must(SEEDS.find((s) => s.id === id));
}

function read(page: PageAccessor, id: string): { bytes: Uint8Array; stroke: StrokeData } {
  const bytes = must(page.stroke(id));
  const r = decodeStroke(bytes);
  if (!r.ok) throw new Error(`${id}: decode failed (${r.reason})`);
  return { bytes, stroke: r.stroke };
}

/** The stored record `id` carries exactly `keys`: as decoded style keys and as flag bits 7 and 8. */
function expectKeys(page: PageAccessor, id: string, keys: Keys): StrokeData {
  const { bytes, stroke } = read(page, id);
  expect(
    KEY_NAMES.filter((k) => k in stroke.style),
    `${id}: style keys`,
  ).toEqual(KEY_NAMES.filter((k) => k in keys));
  expect(stroke.style.filled, `${id}: filled`).toBe(keys.filled);
  expect(stroke.style.dotted, `${id}: dotted`).toBe(keys.dotted);
  expect(flagsOf(bytes) & C6A_BITS, `${id}: flag bits 7 and 8`).toBe(bitsOf(keys));
  return stroke;
}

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

async function flaggedEnv() {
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
  const seeded = new Map<string, string>();
  for (const s of SEEDS) {
    const bytes = encodeStroke(s.stroke);
    page.setStroke(s.id, bytes, 'seed');
    seeded.set(s.id, hex(bytes));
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
      toClient: (_p: string, pt: Point) => pt,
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
  const select = (strokeIds: readonly string[]): void => {
    sel.set({ empty: false, pageId: 'p', strokeIds, itemIds: [] });
  };
  const snapshot = (): string =>
    page
      .strokeIds()
      .sort()
      .map((id) => `${id}:${hex(must(page.stroke(id)))}`)
      .join('|');
  /** True when the seeded record `id` still holds its seeded bytes. */
  const untouched = (id: string): boolean => hex(must(page.stroke(id))) === seeded.get(id);
  return { env, ctrl, history, page, select, snapshot, untouched };
}

const strings = selectionStrings({} as never);

describe('[C6a] edits keep flag bits 7 (filled) and 8 (dotted)', () => {
  it('the seeded records carry the bits they were written with', async () => {
    const t = await flaggedEnv();
    expect(t.page.strokeIds().sort()).toEqual([...ALL_IDS].sort());
    for (const s of SEEDS) expectKeys(t.page, s.id, s.keys);
  });

  it('recolour keeps the bits on every recoloured stroke; undo restores the exact bytes', async () => {
    const t = await flaggedEnv();
    const before = t.snapshot();
    t.select(ALL_IDS);
    expect(recolorSelection(t.env, t.ctrl, '#C0392B', 'Recolour')).toBe(true);
    for (const s of SEEDS) {
      const after = expectKeys(t.page, s.id, s.keys);
      expect(after.style.color).toBe(`#C0392B${s.stroke.style.color.slice(7)}`);
      expect(after.style.color).not.toBe(s.stroke.style.color);
    }
    expect(t.history.undo()).not.toBeNull();
    expect(t.snapshot()).toBe(before);
  });

  it('re-weight keeps the bits', async () => {
    const t = await flaggedEnv();
    t.select(ALL_IDS);
    expect(reweightSelection(t.env, t.ctrl, 5, 'Weight')).toBe(true);
    for (const s of SEEDS) {
      expect(expectKeys(t.page, s.id, s.keys).style.width).toBe(5);
    }
  });

  it('bake with a similarity (rotate, scale, move) keeps the bits and every shape kind', async () => {
    const t = await flaggedEnv();
    const c = 1.5 * Math.cos(Math.PI / 6);
    const s = 1.5 * Math.sin(Math.PI / 6);
    const similarity: Matrix = [c, s, -s, c, 40, -20];
    t.select(ALL_IDS);
    expect(applyMatrixToSelection(t.env, t.ctrl, similarity, 'Rotate')).toBe(true);
    for (const sd of SEEDS) {
      const after = expectKeys(t.page, sd.id, sd.keys);
      expect(after.shape?.kind).toBe(sd.stroke.shape?.kind);
      expect(after.style.width).toBeCloseTo(4.5, 5);
      expect(t.untouched(sd.id)).toBe(false);
    }
  });

  it('bake with a shear keeps the bits; the rectangle becomes a polygon, the ellipse is refitted', async () => {
    const t = await flaggedEnv();
    const shear: Matrix = [1, 0, 0.4, 1, 0, 0];
    t.select(ALL_IDS);
    expect(applyMatrixToSelection(t.env, t.ctrl, shear, 'Skew')).toBe(true);
    const kinds = new Map<string, number | undefined>();
    for (const sd of SEEDS) {
      const after = expectKeys(t.page, sd.id, sd.keys);
      kinds.set(sd.id, after.shape?.kind);
      expect(t.untouched(sd.id)).toBe(false);
    }
    expect(Object.fromEntries(kinds)).toEqual({
      rect: SHAPE_KIND.polygon,
      tri: SHAPE_KIND.triangle,
      ellipse: SHAPE_KIND.ellipse,
      poly: SHAPE_KIND.polygon,
      line: SHAPE_KIND.line,
      ink: undefined,
      plain: undefined,
    });
  });

  it('precise-erase pieces keep the bits and drop the shape (written as the eraser tool does)', async () => {
    const t = await flaggedEnv();
    // A vertical pass at x = 150 crosses rect, ellipse, line, ink and plain; tri and poly stay whole.
    const path: Point[] = [
      { x: 150, y: 0 },
      { x: 150, y: 600 },
    ];
    const radius = 4;
    const toReplace: { readonly id: string; readonly pieces: Uint8Array[] }[] = [];
    for (const id of t.page.strokeIds()) {
      const stroke = must(t.env.hit.stroke('p', id));
      const pieces = preciseErase(stroke, path, radius);
      if (pieces !== null) {
        toReplace.push({ id, pieces: pieces.map((piece) => encodeStroke(piece)) });
      }
    }
    const sourceOf = new Map<string, string>();
    const res = t.env.pages.edit('p', 'Erase', (page) => {
      for (const entry of toReplace) {
        page.deleteStroke(entry.id, 'local');
        for (const bytes of entry.pieces) {
          const id = t.env.ids.newId();
          page.setStroke(id, bytes, 'local');
          sourceOf.set(id, entry.id);
        }
      }
      return true;
    });
    expect(res).not.toBeNull();
    expect(toReplace.map((e) => e.id).sort()).toEqual(['ellipse', 'ink', 'line', 'plain', 'rect']);
    for (const entry of toReplace) {
      expect(entry.pieces.length, `${entry.id}: pieces`).toBeGreaterThanOrEqual(2);
      expect(t.page.stroke(entry.id)).toBeNull();
    }
    expect(sourceOf.size).toBe(toReplace.reduce((n, e) => n + e.pieces.length, 0));
    for (const [pieceId, sourceId] of sourceOf) {
      const piece = expectKeys(t.page, pieceId, seed(sourceId).keys);
      expect(piece.shape).toBeUndefined();
    }
    expect(t.untouched('tri')).toBe(true);
    expect(t.untouched('poly')).toBe(true);
  });

  it('paste keeps the bits on every copy and leaves the originals alone', async () => {
    resetClipboard();
    const t = await flaggedEnv();
    t.select(ALL_IDS);
    const order = [...t.ctrl.api.get().strokeIds];
    expect(order).toHaveLength(SEEDS.length);
    expect(copySelection(t.env, t.ctrl, { strings, announce: vi.fn() })).toBe(true);
    const res = must(
      await pasteInternal(t.env, t.ctrl, {
        pageId: 'p',
        place: { anchor: null, viewportAt: null },
        strings,
        announce: vi.fn(),
      }),
    );
    expect(res.strokeIds).toHaveLength(order.length);
    res.strokeIds.forEach((id, i) => {
      const source = seed(must(order[i]));
      const copy = expectKeys(t.page, id, source.keys);
      expect(copy.shape?.kind).toBe(source.stroke.shape?.kind);
    });
    for (const s of SEEDS) expect(t.untouched(s.id)).toBe(true);
    resetClipboard();
  });

  it('duplicate keeps the bits on every copy', async () => {
    resetClipboard();
    const t = await flaggedEnv();
    t.select(ALL_IDS);
    const order = [...t.ctrl.api.get().strokeIds];
    expect(await duplicateSelection(t.env, t.ctrl, strings, vi.fn())).toBe(true);
    const copies = t.ctrl.api.get().strokeIds;
    expect(copies).toHaveLength(order.length);
    expect(copies.some((id) => ALL_IDS.includes(id))).toBe(false);
    copies.forEach((id, i) => {
      expectKeys(t.page, id, seed(must(order[i])).keys);
    });
    for (const s of SEEDS) expect(t.untouched(s.id)).toBe(true);
  });

  it('a shape vertex drag rewrites the shape under its id and keeps the bits', async () => {
    const t = await flaggedEnv();
    const drags: readonly (readonly [string, number, Point])[] = [
      ['tri', 2, { x: 300, y: 200 }],
      ['rect', 0, { x: 95, y: 85 }],
    ];
    for (const [id, index, to] of drags) {
      t.select([id]);
      const fit = must(t.ctrl.api.get().shape);
      const node = must(shapeNodes(fit)[index]);
      const claim = startShapeClaim(
        t.env,
        t.ctrl,
        index,
        pointer(node),
        { label: 'Edit shape', failed: 'Shape edit failed', prompt: 'Tap where the point goes' },
        vi.fn(),
      );
      claim.onPointerMove(pointer(to));
      claim.onPointerUp(pointer(to));
      const after = expectKeys(t.page, id, seed(id).keys);
      expect(after.shape?.kind).toBe(fit.kind);
      expect(after.shape?.params).not.toEqual(fit.params);
    }
  });
});
