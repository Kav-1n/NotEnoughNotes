/**
 * Unit & property tests for Study Tape, Pencil tool defaults, eraser shield, and renderer proof
 * (INK-1, INK-2, INK-7; B3x items 1, 3–8, 14, 15, B1p Seams).
 */
import fc from 'fast-check';
import * as Y from 'yjs';
import { describe, expect, it, vi } from 'vitest';
import {
  encodeStroke,
  decodeStroke,
  INK_ALGORITHM_VERSION,
  isTapeRevealed,
  maxFootprintRadius,
  OUTLINE_FILL_RULE,
  outlineStroke,
  PEN_PALETTE,
  strokeBounds,
  strokeTouches,
  TAPE_REVEALED_ALPHA,
  TOOL,
  type PathSink,
  type Point,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import { createActionRegistry } from '@/engine/actions';
import { createPath2DCache, inkColor } from '@/engine/render/path2dCache';
import { createTileRenderer, type TileSource } from '@/engine/render/tileRenderer';
import { compareZ, createStrokeIndex, type IndexedStroke } from '@/engine/spatial/strokeIndex';
import {
  createEraser,
  DEFAULT_PENCIL_STYLE,
  DEFAULT_TAPE_STYLE,
  DEFAULT_TOOL_STYLES,
  parsePresets,
  PENCIL_ID,
} from '@/engine/tools';
import { isTransientToolId } from '@/engine/tools/toolsState';
import type { Ctx2D, EraserOptions, TileView, ToolContext } from '@/engine/types';
import { createNotebookHistory, pageOf } from '@/model';
import { createIdFactory } from '@/lib/ids';
import { createFakeClock } from '@/test/data/fakeClock';
import { createMemoryDocs, createModelKit } from '@/engine/__fixtures__/model';
import { createPageDocs } from '@/engine/layout/docs';
import {
  compareStrokeOrder,
  createTapeExtension,
  createTapeShieldSession,
  createTapeTool,
  pageHasTapeInState,
  setAllTapeRevealed,
  TAPE_ID,
  tapeShield,
  toCoveredColor,
  toggledTapeColor,
  toggleTapeOnPage,
  withTapeRevealed,
  type OrderedStroke,
} from './index';

function makeStroke(
  tool: ToolCode,
  color: string,
  width: number,
  pts: readonly Point[],
  createdAt: { ms: number; counter: number } = { ms: 1_700_000_000_000, counter: 0 },
): StrokeData {
  const n = pts.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const pressure = new Float64Array(n);
  const t = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = pts[i]?.x ?? 0;
    y[i] = pts[i]?.y ?? 0;
    pressure[i] = 0.5;
    t[i] = i * 8;
  }
  return {
    tool,
    algorithmVersion: INK_ALGORITHM_VERSION,
    style: { color, width, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    pressureMode: 'measured',
    createdAt,
    samples: { x, y, pressure, t },
  };
}

function horizontalLine(y: number, x0 = 50, x1 = 200, steps = 10): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    pts.push({ x: x0 + ((x1 - x0) * i) / steps, y });
  }
  return pts;
}

describe('[INK-1][INK-2] Pencil defaults, presets and icon', () => {
  it('defaults Pencil to Graphite (#544F66FF) at 2 pt, stabiliser 0', () => {
    const graphite = PEN_PALETTE.find((s) => s.id === 'graphite');
    expect(graphite).toBeDefined();
    expect(DEFAULT_PENCIL_STYLE.color).toBe(`${(graphite?.light ?? '').toUpperCase()}FF`);
    expect(DEFAULT_PENCIL_STYLE.width).toBe(2);
    expect(DEFAULT_PENCIL_STYLE.stabiliser).toBe(0);
    expect(DEFAULT_TOOL_STYLES.pencil).toEqual(DEFAULT_PENCIL_STYLE);
    expect(DEFAULT_TOOL_STYLES.tape).toEqual(DEFAULT_TAPE_STYLE);
  });

  it('parsePresets accepts tool code 5 (Pencil)', () => {
    const presets = parsePresets([
      {
        id: 'p1',
        order: 'a0',
        value: { tool: TOOL.pencil, color: '#544F66', width: 3, stabiliser: 10 },
      },
    ]);
    expect(presets).toHaveLength(1);
    expect(presets[0]?.tool).toBe(TOOL.pencil);
    expect(presets[0]?.color).toBe('#544F66FF');
    expect(presets[0]?.width).toBe(3);
  });
});

describe('[INK-7] Study Tape reveal convention round-trip', () => {
  it('round-trips covered and revealed alpha through encodeStroke/decodeStroke/isTapeRevealed', () => {
    const covered = makeStroke(TOOL.tape, toCoveredColor('#7151B8'), 24, horizontalLine(100));
    expect(isTapeRevealed(covered)).toBe(false);

    const decodedCovered = decodeStroke(encodeStroke(covered));
    expect(decodedCovered.ok).toBe(true);
    if (decodedCovered.ok) {
      expect(isTapeRevealed(decodedCovered.stroke)).toBe(false);
      expect(decodedCovered.stroke.style.color).toBe('#7151B8FF');
    }

    const revealed = withTapeRevealed(covered, true);
    expect(revealed.style.color).toBe(`#7151B8${TAPE_REVEALED_ALPHA}`);
    expect(isTapeRevealed(revealed)).toBe(true);
    expect(toggledTapeColor(revealed)).toBe('#7151B8FF');
    expect(toggledTapeColor(covered)).toBe(`#7151B8${TAPE_REVEALED_ALPHA}`);

    const decodedRevealed = decodeStroke(encodeStroke(revealed));
    expect(decodedRevealed.ok).toBe(true);
    if (decodedRevealed.ok) {
      expect(isTapeRevealed(decodedRevealed.stroke)).toBe(true);
    }
  });
});

describe('[INK-7] tapeShield truth table and fast-check property', () => {
  const olderInk = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(100), {
    ms: 1000,
    counter: 0,
  });
  const coveredTape = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100), {
    ms: 2000,
    counter: 0,
  });
  const revealedTape = withTapeRevealed(coveredTape, true);
  const newerInk = makeStroke(TOOL.pencil, '#544F66FF', 2, horizontalLine(100), {
    ms: 3000,
    counter: 0,
  });
  const separateInk = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(300), {
    ms: 1000,
    counter: 1,
  });

  it('shields older non-tape ink under a covered strip, keeps strip, newer ink, and non-overlapping ink erasable', () => {
    const strokes: OrderedStroke[] = [
      { id: 'ink-new', stroke: newerInk },
      { id: 'tape-1', stroke: coveredTape },
      { id: 'ink-old', stroke: olderInk },
      { id: 'ink-far', stroke: separateInk },
    ];
    const result = tapeShield(
      strokes,
      ['ink-old', 'tape-1', 'ink-new', 'ink-far'],
      [{ x: 100, y: 100 }],
      12,
    );
    expect(result).toEqual(['tape-1', 'ink-new', 'ink-far']);
  });

  it('revealed strip shields nothing', () => {
    const strokes: OrderedStroke[] = [
      { id: 'ink-old', stroke: olderInk },
      { id: 'tape-1', stroke: revealedTape },
    ];
    const result = tapeShield(strokes, ['ink-old', 'tape-1'], [{ x: 100, y: 100 }], 12);
    expect(result).toEqual(['ink-old', 'tape-1']);
  });

  it('precise eraser contact outside the covered strip (beyond radius) shields nothing', () => {
    const strokes: OrderedStroke[] = [
      { id: 'ink-old', stroke: olderInk },
      { id: 'tape-1', stroke: coveredTape },
    ];
    const result = tapeShield(strokes, ['ink-old', 'tape-1'], [{ x: 100, y: 300 }], 12, 'precise');
    expect(result).toEqual(['ink-old', 'tape-1']);
  });

  it('[fast-check] compareStrokeOrder agrees with compareZ', () => {
    const itemArb = fc.record({
      id: fc.string({ minLength: 1, maxLength: 8 }),
      ms: fc.integer({ min: 0, max: 5 }),
      counter: fc.integer({ min: 0, max: 5 }),
    });
    fc.assert(
      fc.property(itemArb, itemArb, (a, b) => {
        const sa = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(100), {
          ms: a.ms,
          counter: a.counter,
        });
        const sb = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(100), {
          ms: b.ms,
          counter: b.counter,
        });
        const ia = { id: a.id, data: sa } as IndexedStroke;
        const ib = { id: b.id, data: sb } as IndexedStroke;
        expect(Math.sign(compareStrokeOrder(a.id, sa, b.id, sb))).toBe(Math.sign(compareZ(ia, ib)));
      }),
      { numRuns: 200, seed: 0xb302 },
    );
  });

  it('[fast-check] shields by z-order (not map order), protects highlighters, honours radius, and keeps tape erasable', () => {
    const kindArb = fc.constantFrom<
      'pen' | 'pencil' | 'highlighter' | 'coveredTape' | 'revealedTape'
    >('pen', 'pencil', 'highlighter', 'coveredTape', 'revealedTape');
    const rowArb = fc.constantFrom(100, 110, 260);
    const itemArb = fc.record({
      kind: kindArb,
      y: rowArb,
      ms: fc.integer({ min: 1000, max: 1005 }),
      counter: fc.integer({ min: 0, max: 4 }),
    });
    fc.assert(
      fc.property(
        fc.array(itemArb, { minLength: 1, maxLength: 10 }),
        fc.constantFrom<'stroke' | 'precise'>('stroke', 'precise'),
        fc.constantFrom(100, 116, 260),
        (items, mode, eraseY) => {
          // Shuffle map order independently of createdAt order
          const indexed = items.map((it, i) => {
            const id = `s${String(i).padStart(2, '0')}`;
            const createdAt = { ms: it.ms, counter: it.counter };
            const y = it.kind === 'coveredTape' || it.kind === 'revealedTape' ? 100 : it.y;
            let stroke: StrokeData;
            if (it.kind === 'pen') {
              stroke = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(y), createdAt);
            } else if (it.kind === 'pencil') {
              stroke = makeStroke(TOOL.pencil, '#544F66FF', 2, horizontalLine(y), createdAt);
            } else if (it.kind === 'highlighter') {
              stroke = makeStroke(TOOL.highlighter, '#FACC1566', 16, horizontalLine(y), createdAt);
            } else if (it.kind === 'coveredTape') {
              stroke = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100), createdAt);
            } else {
              stroke = withTapeRevealed(
                makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100), createdAt),
                true,
              );
            }
            return { id, stroke, kind: it.kind, y };
          });
          // Reverse map order relative to index so map order != createdAt order
          const strokes: OrderedStroke[] = [...indexed]
            .reverse()
            .map(({ id, stroke }) => ({ id, stroke }));
          const candidateIds = strokes.map((s) => s.id);
          const result = tapeShield(strokes, candidateIds, [{ x: 100, y: eraseY }], 12, mode);
          const resultSet = new Set(result);

          const coveredStrips = indexed.filter((x) => x.kind === 'coveredTape');
          for (const item of indexed) {
            if (item.kind === 'coveredTape' || item.kind === 'revealedTape') {
              expect(resultSet.has(item.id)).toBe(true);
              continue;
            }
            const meetsStrip = item.y === 100 || item.y === 110;
            const underSomeCovered = coveredStrips.some(
              (strip) =>
                item.kind === 'highlighter' ||
                compareStrokeOrder(item.id, item.stroke, strip.id, strip.stroke) < 0,
            );
            // Strip at y=100 (width 24 -> edge y=112): eraser radius 12 at y=100 or y=116 reaches strip, y=260 does not
            const eraserReachesStrip = eraseY === 100 || eraseY === 116;
            const expectedShielded =
              meetsStrip && underSomeCovered && (mode === 'stroke' || eraserReachesStrip);
            expect(resultSet.has(item.id)).toBe(!expectedShielded);
          }
        },
      ),
      { numRuns: 120, seed: 0xb301 },
    );
  });
});

describe('[INK-7] Page tape helpers, history undo and D3 safety', () => {
  it('toggleTapeOnPage and setAllTapeRevealed mutate in place, undo in one step, and ignore undecodable/non-tape strokes', async () => {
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
    pages.setWanted(['p1']);
    const page = await pages.opened('p1');
    if (page === null) throw new Error('expected page');
    page.ensureMeta({ notebookId: 'nb1' }, 'seed');

    const penStroke = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(50));
    const tape1 = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100));
    const tape2 = makeStroke(TOOL.tape, '#0E7278FF', 24, horizontalLine(150));

    page.setStroke('pen1', encodeStroke(penStroke), 'seed');
    page.setStroke('t1', encodeStroke(tape1), 'seed');
    page.setStroke('t2', encodeStroke(tape2), 'seed');
    // D3: malformed / unknown stroke bytes
    page.setStroke('bad1', new Uint8Array([1, 99, 0, 0]), 'seed');

    expect(pageHasTapeInState(page, false)).toBe(true);
    expect(pageHasTapeInState(page, true)).toBe(false);

    // Non-tape and bad strokes are never toggled
    expect(toggleTapeOnPage(page, 'pen1').toggled).toBe(false);
    expect(toggleTapeOnPage(page, 'bad1').toggled).toBe(false);

    // Toggle t1 -> revealed in one history.run, keeping the exact same stroke id (M-a)
    const idsBeforeToggle = page.strokeIds();
    const r1 = history.run('Reveal or hide tape', {}, () => toggleTapeOnPage(page, 't1'));
    expect(r1).toEqual({ toggled: true, revealed: true });
    expect(page.strokeIds()).toEqual(idsBeforeToggle);
    expect(pageHasTapeInState(page, true)).toBe(true);
    expect(pageHasTapeInState(page, false)).toBe(true);

    // Undo restores t1 to covered in one step
    history.undo();
    expect(pageHasTapeInState(page, true)).toBe(false);
    expect(pageHasTapeInState(page, false)).toBe(true);

    // Reveal all -> both t1 and t2 change in one history.run
    const revealedCount = history.run('Reveal all tape', {}, () => setAllTapeRevealed(page, true));
    expect(revealedCount).toBe(2);
    expect(pageHasTapeInState(page, false)).toBe(false);
    expect(pageHasTapeInState(page, true)).toBe(true);

    // One undo hides both again
    history.undo();
    expect(pageHasTapeInState(page, true)).toBe(false);
    expect(pageHasTapeInState(page, false)).toBe(true);

    // Reveal all then Hide all in one history.run
    history.run('Reveal all tape', {}, () => setAllTapeRevealed(page, true));
    const hiddenCount = history.run('Hide all tape', {}, () => setAllTapeRevealed(page, false));
    expect(hiddenCount).toBe(2);
    expect(pageHasTapeInState(page, true)).toBe(false);
    expect(pageHasTapeInState(page, false)).toBe(true);

    // D3 bytes untouched
    expect(Array.from(page.stroke('bad1') ?? [])).toEqual([1, 99, 0, 0]);

    await pages.destroy();
    history.destroy();
  });

  it('tape tool forces alpha FF on creation and never calls strokeEnd.run; read-only disables actions', () => {
    const committed: Uint8Array[] = [];
    const strokeEndRun = vi.fn(() => false);
    const wetDraw = vi.fn();
    const wetClear = vi.fn();
    let readOnly = false;

    const fakeCtx = {
      settings: {
        style: () => ({
          color: '#7151B84D',
          width: 24,
          stabiliser: 0,
          dashed: false,
          nibAngle: 'auto' as const,
        }),
        hoverPreview: () => false,
      },
      camera: { zoom: () => 1 },
      wet: { draw: wetDraw, clear: wetClear },
      overlay: { request: vi.fn() },
      hlc: { now: () => ({ ms: 1_700_000_000_000, counter: 0 }) },
      ids: createIdFactory(),
      strings: { strokeLabel: 'stroke', tapeToggle: 'Reveal or hide tape' },
      strokeEnd: { run: strokeEndRun },
      hit: { strokesAt: () => [], stroke: () => null },
      pages: {
        edit: (
          _pageId: string,
          _label: string,
          fn: (page: { setStroke: (id: string, b: Uint8Array) => void }) => unknown,
        ) => ({
          value: fn({
            setStroke: (_id, bytes) => {
              committed.push(bytes);
            },
          }),
        }),
      },
      readOnly: () => readOnly,
    } as unknown as Parameters<typeof createTapeTool>[0];

    const tool = createTapeTool(fakeCtx);
    const pt = (x: number, y: number, t: number) => ({
      x,
      y,
      pressure: 0.5,
      t,
      altitude: Math.PI / 2,
      azimuth: 0,
      tiltX: 0,
      tiltY: 0,
      twist: 0,
      buttons: 1,
      pointerType: 'pen' as const,
    });
    tool.onPointerDown({
      pointerId: 1,
      pointerType: 'pen',
      pageId: 'p1',
      at: { x: 10, y: 50 },
      client: { x: 10, y: 50 },
      samples: [pt(10, 50, 0)],
      predicted: [],
      t: 0,
      buttons: 1,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    tool.onPointerMove({
      pointerId: 1,
      pointerType: 'pen',
      pageId: 'p1',
      at: { x: 120, y: 50 },
      client: { x: 120, y: 50 },
      samples: [pt(60, 50, 10), pt(120, 50, 20)],
      predicted: [],
      t: 20,
      buttons: 1,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    tool.onPointerUp({
      pointerId: 1,
      pointerType: 'pen',
      pageId: 'p1',
      at: { x: 120, y: 50 },
      client: { x: 120, y: 50 },
      samples: [],
      predicted: [],
      t: 25,
      buttons: 0,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });

    expect(strokeEndRun).not.toHaveBeenCalled();
    expect(committed).toHaveLength(1);
    const firstBytes = committed[0];
    if (firstBytes === undefined) throw new Error('expected committed stroke');
    const decoded = decodeStroke(firstBytes);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.stroke.tool).toBe(TOOL.tape);
      expect(decoded.stroke.style.color).toBe('#7151B8FF');
      expect(isTapeRevealed(decoded.stroke)).toBe(false);
    }

    // Palm cancel (E3) rolls back without committing (nit 20: clear spy first)
    wetClear.mockClear();
    tool.onPointerDown({
      pointerId: 2,
      pointerType: 'pen',
      pageId: 'p1',
      at: { x: 10, y: 100 },
      client: { x: 10, y: 100 },
      samples: [pt(10, 100, 30)],
      predicted: [],
      t: 30,
      buttons: 1,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    tool.onPointerCancel(
      {
        pointerId: 2,
        pointerType: 'pen',
        pageId: 'p1',
        at: { x: 60, y: 100 },
        client: { x: 60, y: 100 },
        samples: [],
        predicted: [],
        t: 40,
        buttons: 0,
        twistSeen: false,
        shiftKey: false,
        altKey: false,
      },
      'palm',
    );
    expect(committed).toHaveLength(1);
    expect(wetClear).toHaveBeenCalledTimes(1);

    // Lost capture (E2) rolls back cleanly without committing
    wetClear.mockClear();
    tool.onPointerDown({
      pointerId: 3,
      pointerType: 'pen',
      pageId: 'p1',
      at: { x: 10, y: 140 },
      client: { x: 10, y: 140 },
      samples: [pt(10, 140, 50)],
      predicted: [],
      t: 50,
      buttons: 1,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    tool.onPointerCancel(
      {
        pointerId: 3,
        pointerType: 'pen',
        pageId: 'p1',
        at: { x: 40, y: 140 },
        client: { x: 40, y: 140 },
        samples: [],
        predicted: [],
        t: 60,
        buttons: 0,
        twistSeen: false,
        shiftKey: false,
        altKey: false,
      },
      'system',
    );
    expect(committed).toHaveLength(1);
    expect(wetClear).toHaveBeenCalledTimes(1);

    // Read-only (M-e2): no wet ink and no pages.edit call
    readOnly = true;
    wetDraw.mockClear();
    tool.onPointerDown({
      pointerId: 4,
      pointerType: 'pen',
      pageId: 'p1',
      at: { x: 10, y: 180 },
      client: { x: 10, y: 180 },
      samples: [pt(10, 180, 70)],
      predicted: [],
      t: 70,
      buttons: 1,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    tool.onPointerMove({
      pointerId: 4,
      pointerType: 'pen',
      pageId: 'p1',
      at: { x: 80, y: 180 },
      client: { x: 80, y: 180 },
      samples: [pt(80, 180, 80)],
      predicted: [],
      t: 80,
      buttons: 1,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    tool.onPointerUp({
      pointerId: 4,
      pointerType: 'pen',
      pageId: 'p1',
      at: { x: 80, y: 180 },
      client: { x: 80, y: 180 },
      samples: [],
      predicted: [],
      t: 90,
      buttons: 0,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    expect(wetDraw).not.toHaveBeenCalled();
    expect(committed).toHaveLength(1);

    // Hover & deactivate paths
    readOnly = false;
    tool.onHover?.({
      pointerId: 5,
      pointerType: 'pen',
      pageId: 'p1',
      at: { x: 40, y: 40 },
      client: { x: 40, y: 40 },
      samples: [],
      predicted: [],
      t: 100,
      buttons: 0,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    expect(tool.cursor().hoverRadiusPt).toBe(12);
    tool.deactivate();
    expect(TAPE_ID).toBe('tape');
  });

  it('ruling 6 (M-b1, M-b2, E1, nit 23) & ruling 14: real extension and tool taps undo in one step, honour zoom slop, announce once, and read-only gates all actions', async () => {
    const docs = createMemoryDocs();
    const kit = createModelKit(docs, createFakeClock());
    const history = createNotebookHistory({ docs, origins: kit.model.origins });
    const pageId = 'p1';
    const pages = createPageDocs({
      docs,
      model: kit.model,
      history,
      onOpened: vi.fn(),
      onClosing: vi.fn(),
    });
    pages.setWanted([pageId]);
    const page = await pages.opened(pageId);
    if (page === null) throw new Error('expected page');
    page.ensureMeta({ notebookId: 'nb1' }, 'seed');

    const index = createStrokeIndex();
    const syncIndex = () => {
      index.clear();
      for (const id of page.strokeIds()) {
        const bytes = page.stroke(id);
        if (bytes !== null) index.upsert(id, bytes);
      }
    };
    page.observe(() => {
      syncIndex();
    });

    const covered = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100));
    const revealed = withTapeRevealed(
      makeStroke(TOOL.tape, '#0E7278FF', 24, horizontalLine(180)),
      true,
    );
    page.setStroke('t-cov', encodeStroke(covered), 'seed');
    page.setStroke('t-rev', encodeStroke(revealed), 'seed');
    syncIndex();

    let readOnly = false;
    let activeTool = 'ballpoint';
    let zoom = 1;
    const announce = vi.fn();
    const actions = createActionRegistry({ strict: true });
    const fakeEngine = {
      getSnapshot: () => ({ readOnly }),
      subscribe: () => () => undefined,
    };

    const pagesApi = {
      currentId: () => pageId,
      page: (id: string) => (id === pageId ? page : null),
      pageAt: (pt: Point) => ({ pageId, at: pt }),
      subscribe: () => () => undefined,
      edit: <T>(id: string, label: string, fn: (p: typeof page) => T) => {
        if (readOnly || id !== pageId) return null;
        return { value: history.run(label, {}, () => fn(page)) };
      },
    };
    const hitApi = {
      strokesAt: (_pid: string, at: Point, tol: number) => index.strokesAt(at, tol),
      stroke: (_pid: string, id: string) => index.get(id)?.data ?? null,
    };

    const ext = createTapeExtension({
      actions,
      tools: {
        activeId: () => activeTool,
        select: (id: string) => {
          activeTool = id;
          return true;
        },
      },
      engine: fakeEngine,
      pages: pagesApi,
      hit: hitApi,
      strings: {
        pencil: 'Pencil',
        tape: 'Study Tape',
        tapeToggle: 'Reveal or hide tape',
        tapeRevealAll: 'Reveal all tape',
        tapeHideAll: 'Hide all tape',
        tapeRevealed: 'Tape revealed',
        tapeHidden: 'Tape hidden',
      },
      announce,
    } as unknown as Parameters<typeof createTapeExtension>[0]);

    const tb = { screen: 'editor', source: 'toolbar' } as const;
    const tapCtx = { screen: 'editor', source: 'gesture', point: { x: 100, y: 100 } } as const;

    // Nit 23: with both covered and revealed strips on the page, every action is enabled when writable
    expect(actions.get('tool.select:pencil')?.enabled(tb)).toBe(true);
    expect(actions.get('tool.select:tape')?.enabled(tb)).toBe(true);
    expect(actions.get('tape.toggleAt')?.enabled(tapCtx)).toBe(true);
    expect(actions.get('tape.revealAll')?.enabled(tb)).toBe(true);
    expect(actions.get('tape.hideAll')?.enabled(tb)).toBe(true);

    // And every action disables when readOnly is true
    readOnly = true;
    expect(actions.get('tool.select:pencil')?.enabled(tb)).toBe(false);
    expect(actions.get('tool.select:tape')?.enabled(tb)).toBe(false);
    expect(actions.get('tape.toggleAt')?.enabled(tapCtx)).toBe(false);
    expect(actions.get('tape.revealAll')?.enabled(tb)).toBe(false);
    expect(actions.get('tape.hideAll')?.enabled(tb)).toBe(false);
    readOnly = false;

    // Select pencil & tape via actions
    await actions.invoke('tool.select:pencil', tb);
    expect(activeTool).toBe(PENCIL_ID);
    expect(actions.get('tool.select:pencil')?.checked?.(tb)).toBe(true);
    await actions.invoke('tool.select:tape', tb);
    expect(activeTool).toBe(TAPE_ID);
    expect(actions.get('tool.select:tape')?.checked?.(tb)).toBe(true);

    // M-b1: tape.toggleAt goes through real pages.edit and undoes in one step (keeping stroke id)
    await actions.invoke('tape.toggleAt', tapCtx);
    expect(page.strokeIds()).toEqual(['t-cov', 't-rev']);
    expect(pageHasTapeInState(page, false)).toBe(false);
    expect(announce).toHaveBeenLastCalledWith('Tape revealed');
    history.undo();
    expect(pageHasTapeInState(page, false)).toBe(true);

    // M-b1: tape.revealAll undoes in one step
    await actions.invoke('tape.revealAll', tb);
    expect(pageHasTapeInState(page, false)).toBe(false);
    expect(announce).toHaveBeenLastCalledWith('Tape revealed');
    history.undo();
    expect(pageHasTapeInState(page, false)).toBe(true);

    // M-b1: tape.hideAll undoes in one step
    await actions.invoke('tape.hideAll', tb);
    expect(pageHasTapeInState(page, true)).toBe(false);
    expect(announce).toHaveBeenLastCalledWith('Tape hidden');
    history.undo();
    expect(pageHasTapeInState(page, true)).toBe(true);

    // M-b2 & Ruling 14: tape tool tap at zoom 1 (5 pt move < 8 pt panSlopPt) toggles via pages.edit,
    // announces once, and undoes in one step; at zoom 2.5 a 5 pt dash (12.5 >= 8) draws a strip
    const wetOutlines: number[] = [];
    const tool = createTapeTool({
      camera: { zoom: () => zoom },
      settings: {
        style: () => ({
          color: '#7151B8FF',
          width: 24,
          stabiliser: 0,
          dashed: false,
          nibAngle: 'auto' as const,
        }),
        hoverPreview: () => false,
      },
      wet: {
        draw: (_pid: string, outline: { points: Float32Array }) => {
          wetOutlines.push(outline.points.length);
        },
        clear: vi.fn(),
      },
      overlay: { request: vi.fn() },
      hlc: { now: () => ({ ms: 1_700_000_000_500, counter: 0 }) },
      ids: createIdFactory(),
      strings: {
        strokeLabel: 'stroke',
        tapeToggle: 'Reveal or hide tape',
        tapeRevealed: 'Tape revealed',
        tapeHidden: 'Tape hidden',
      },
      strokeEnd: { run: () => false },
      hit: hitApi,
      pages: pagesApi,
      engine: fakeEngine,
      readOnly: () => readOnly,
    } as unknown as Parameters<typeof createTapeTool>[0]);

    const reading = (x: number, y: number, t: number) => ({
      x,
      y,
      pressure: 0.5,
      t,
      tiltX: 0,
      tiltY: 0,
      twist: 0,
      buttons: 1,
      pointerType: 'pen' as const,
    });

    // Zoom 1, 5 pt move on covered strip t-cov -> toggles & announces once, undoes in 1 step
    announce.mockClear();
    zoom = 1;
    tool.onPointerDown({
      pointerId: 10,
      pointerType: 'pen',
      pageId,
      at: { x: 100, y: 100 },
      client: { x: 100, y: 100 },
      samples: [reading(100, 100, 0)],
      predicted: [],
      t: 0,
      buttons: 1,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    tool.onPointerUp({
      pointerId: 10,
      pointerType: 'pen',
      pageId,
      at: { x: 105, y: 100 },
      client: { x: 105, y: 100 },
      samples: [reading(105, 100, 10)],
      predicted: [],
      t: 10,
      buttons: 0,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Tape revealed');
    expect(pageHasTapeInState(page, false)).toBe(false);
    history.undo();
    expect(pageHasTapeInState(page, false)).toBe(true);

    // Zoom 2.5, 5 pt dash on bare paper (5 * 2.5 = 12.5 >= 8) -> draws a new strip (E1 wet + commit)
    const countBeforeDash = page.strokeIds().length;
    wetOutlines.length = 0;
    zoom = 2.5;
    tool.onPointerDown({
      pointerId: 11,
      pointerType: 'pen',
      pageId,
      at: { x: 50, y: 260 },
      client: { x: 50, y: 260 },
      samples: [reading(50, 260, 20)],
      predicted: [],
      t: 20,
      buttons: 1,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    tool.onPointerUp({
      pointerId: 11,
      pointerType: 'pen',
      pageId,
      at: { x: 55, y: 260 },
      client: { x: 55, y: 260 },
      samples: [reading(55, 260, 30)],
      predicted: [],
      t: 30,
      buttons: 0,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    expect(wetOutlines.length).toBeGreaterThan(0);
    expect(page.strokeIds().length).toBe(countBeforeDash + 1);

    ext.destroy();
    await pages.destroy();
    history.destroy();
  });
});

describe('[B1p Seams] Renderer proof: one fill with OUTLINE_FILL_RULE and role pen for pencil & tape', () => {
  it('fills each pencil and tape stroke once with OUTLINE_FILL_RULE and role pen', () => {
    const pencil = makeStroke(TOOL.pencil, '#544F66FF', 4, horizontalLine(60));
    const tape = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(120));

    const index = createStrokeIndex();
    index.upsert('pencil-1', encodeStroke(pencil));
    index.upsert('tape-1', encodeStroke(tape));

    const fills: { color: string; rule: CanvasFillRule | undefined }[] = [];
    const fakePath = (): PathSink => ({
      moveTo: () => undefined,
      lineTo: () => undefined,
      quadraticCurveTo: () => undefined,
      closePath: () => undefined,
    });
    const cache = createPath2DCache(fakePath);
    const renderer = createTileRenderer(null);

    let fillStyle = '';
    const ctx = {
      save: () => undefined,
      restore: () => undefined,
      setTransform: () => undefined,
      beginPath: () => undefined,
      rect: () => undefined,
      clip: () => undefined,
      clearRect: () => undefined,
      get fillStyle() {
        return fillStyle;
      },
      set fillStyle(v: string) {
        fillStyle = v;
      },
      fill: (_path: Path2D, rule?: CanvasFillRule) => {
        fills.push({ color: fillStyle, rule });
      },
    } as unknown as Ctx2D;

    const tile: TileView = {
      pageId: 'p1',
      rect: { x: 0, y: 0, w: 300, h: 300 },
      zoom: 1,
      dpr: 1,
      scale: 1,
      widthPx: 300,
      heightPx: 300,
    };

    const src: TileSource = {
      pageId: 'p1',
      page: {
        id: 'p1',
        order: 'a0',
        template: 'blank',
        paper: 'white',
        size: { w: 612, h: 792 },
        bookmarked: false,
        createdAt: { ms: 0, counter: 0 },
      },
      tone: 'light',
      background: null,
      strokes: (rect) => index.search(rect),
      path: (s) => cache.get('p1', s.id, s.data, s.bounds, () => outlineStroke(s.data)),
      canvasItems: () => [],
      itemEnv: null,
      isExcluded: () => false,
    };

    renderer.renderInk(ctx, tile, src);
    expect(fills).toHaveLength(2);
    expect(fills[0]).toEqual({
      color: inkColor('#544F66FF', TOOL.pencil, 'light'),
      rule: OUTLINE_FILL_RULE,
    });
    expect(fills[1]).toEqual({
      color: inkColor('#7151B8FF', TOOL.tape, 'light'),
      rule: OUTLINE_FILL_RULE,
    });
    expect(strokeBounds(pencil).w).toBeGreaterThan(0);
    renderer.destroy();
  });

  it('keeps pencil and tape non-transient (B14p seam)', () => {
    expect(isTransientToolId(PENCIL_ID)).toBe(false);
    expect(isTransientToolId(TAPE_ID)).toBe(false);
  });
});

async function createRealEraserHarness(eraserOpts: Partial<EraserOptions> = {}) {
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, createFakeClock());
  const history = createNotebookHistory({ docs, origins: kit.model.origins });
  const index = createStrokeIndex();
  const pageId = 'p1';
  const pages = createPageDocs({
    docs,
    model: kit.model,
    history,
    onOpened: vi.fn(),
    onClosing: vi.fn(),
  });
  pages.setWanted([pageId]);
  const page = await pages.opened(pageId);
  if (page === null) throw new Error('expected page');
  page.ensureMeta({ notebookId: 'nb1' }, 'seed');
  const syncIndex = () => {
    index.clear();
    for (const id of page.strokeIds()) {
      const bytes = page.stroke(id);
      if (bytes !== null) index.upsert(id, bytes);
    }
  };
  page.observe(() => {
    syncIndex();
  });

  let opts: EraserOptions = {
    mode: 'stroke',
    size: 12,
    highlighterOnly: false,
    autoDeselect: false,
    ...eraserOpts,
  };
  let nextPiece = 1;
  const toolCtx = {
    pages: {
      page: (id: string) => (id === pageId ? page : null),
    },
    hit: {
      strokesTouching: (_pid: string, path: readonly Point[], radius: number) =>
        index.strokesTouching(path, radius),
      stroke: (_pid: string, id: string) => index.get(id)?.data ?? null,
    },
    history: {
      group: (label: string) => history.group(label),
    },
    settings: {
      snapshot: () => ({ eraser: opts }),
      hoverPreview: () => false,
    },
    overlay: { request: vi.fn() },
    ids: { newId: () => `piece${String(nextPiece++)}` },
    meta: () => ({ pageId }),
    readOnly: () => false,
    strings: { eraseLabel: 'Erase' },
  } as unknown as ToolContext;

  const eraser = createEraser(toolCtx);

  function gesture(batches: readonly (readonly Point[])[], pointerId = 1) {
    const firstBatch = batches[0];
    const start = firstBatch?.[0];
    if (firstBatch === undefined || start === undefined) return;
    const makeEvt = (pts: readonly Point[], t: number) => ({
      pointerId,
      pointerType: 'pen' as const,
      pageId,
      at: pts[pts.length - 1] ?? start,
      client: pts[pts.length - 1] ?? start,
      samples: pts.map((pt, i) => ({
        x: pt.x,
        y: pt.y,
        pressure: 0.5,
        t: t + i,
        tiltX: 0,
        tiltY: 0,
        twist: 0,
        buttons: 1,
        pointerType: 'pen' as const,
      })),
      predicted: [],
      t,
      buttons: 1,
      twistSeen: false,
      shiftKey: false,
      altKey: false,
    });
    eraser.onPointerDown(makeEvt(firstBatch, 0));
    for (let i = 1; i < batches.length; i++) {
      const b = batches[i];
      if (b !== undefined) eraser.onPointerMove(makeEvt(b, i * 16));
    }
    const lastBatch = batches[batches.length - 1];
    const end = lastBatch?.[lastBatch.length - 1] ?? start;
    eraser.onPointerUp({ ...makeEvt([end], batches.length * 16), buttons: 0 });
  }

  return {
    page,
    pageId,
    index,
    syncIndex,
    history,
    setOpts(next: Partial<EraserOptions>) {
      opts = { ...opts, ...next };
    },
    gesture,
    dispose: () => {
      void pages.destroy();
      history.destroy();
    },
  };
}

describe('[INK-7] Eraser shield regression probes (rulings 1, 2, 3)', () => {
  it('P1: protects older ink under a covered strip across multi-batch gestures in stroke and precise modes', async () => {
    // P1(b): stroke mode approaching from below in 2 pt steps
    const hStroke = await createRealEraserHarness({ mode: 'stroke', size: 12 });
    const inkX = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(100, 100, 260), {
      ms: 1000,
      counter: 0,
    });
    const tapeT = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100, 80, 280), {
      ms: 2000,
      counter: 0,
    });
    hStroke.page.setStroke('ink-x', encodeStroke(inkX), 'local');
    hStroke.page.setStroke('tape-t', encodeStroke(tapeT), 'local');
    hStroke.syncIndex();

    const approach: Point[][] = [];
    for (let y = 130; y >= 94; y -= 2) {
      approach.push([{ x: 180, y }]);
    }
    hStroke.gesture(approach);
    expect(hStroke.page.strokeIds()).toEqual(['ink-x']);
    hStroke.dispose();

    // P1(d): precise mode approaching from below
    const hPrecise = await createRealEraserHarness({ mode: 'precise', size: 12 });
    hPrecise.page.setStroke('ink-x', encodeStroke(inkX), 'local');
    hPrecise.page.setStroke('tape-t', encodeStroke(tapeT), 'local');
    hPrecise.syncIndex();
    hPrecise.gesture(approach);
    expect(hPrecise.page.stroke('ink-x')).not.toBeNull();
    hPrecise.dispose();
  });

  it('P2: shields hidden piece after precise erase re-keys it later in Y.Map order', async () => {
    const h = await createRealEraserHarness({ mode: 'precise', size: 12 });
    const inkX = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(100, 50, 300, 50), {
      ms: 1000,
      counter: 0,
    });
    const tapeT = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100, 150, 300, 30), {
      ms: 2000,
      counter: 0,
    });
    h.page.setStroke('ink-x', encodeStroke(inkX), 'local');
    h.page.setStroke('tape-t', encodeStroke(tapeT), 'local');
    h.syncIndex();

    // Cut X's visible tail at x = 80 (re-keys pieces after tape-t in Y.Map)
    h.gesture([
      [
        { x: 80, y: 92 },
        { x: 80, y: 108 },
      ],
    ]);
    const idsAfterCut = h.page.strokeIds().filter((id) => id !== 'tape-t');
    expect(idsAfterCut.length).toBeGreaterThanOrEqual(2);

    // Stroke erase inside T at (220, 100) must delete tape-t but keep the hidden piece
    h.setOpts({ mode: 'stroke' });
    h.gesture([[{ x: 220, y: 100 }]]);
    expect(h.page.stroke('tape-t')).toBeNull();
    const survivingNonTape = h.page.strokeIds().filter((id) => id !== 'tape-t');
    expect(survivingNonTape).toEqual(idsAfterCut);
    h.dispose();
  });

  it('P3: shields older ink even when Y.Map order is reversed by Y.Doc clientIDs on reload/sync', () => {
    const docs = createMemoryDocs();
    const kit = createModelKit(docs, createFakeClock());
    const doc1 = new Y.Doc();
    doc1.clientID = 100;
    const doc2 = new Y.Doc();
    doc2.clientID = 900;
    const fresh = new Y.Doc();

    const inkX = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(100), {
      ms: 1000,
      counter: 0,
    });
    const tapeT = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100), {
      ms: 2000,
      counter: 0,
    });

    const p1 = pageOf(doc1, kit.model);
    p1.setStroke('ink-x', encodeStroke(inkX), 'local');
    const p2 = pageOf(doc2, kit.model);
    p2.setStroke('tape-t', encodeStroke(tapeT), 'local');

    Y.applyUpdate(
      fresh,
      Y.mergeUpdates([Y.encodeStateAsUpdate(doc1), Y.encodeStateAsUpdate(doc2)]),
    );
    const pFresh = pageOf(fresh, kit.model);
    const ordered: OrderedStroke[] = [];
    for (const id of pFresh.strokeIds()) {
      const bytes = pFresh.stroke(id);
      if (bytes === null) continue;
      const decoded = decodeStroke(bytes);
      if (decoded.ok) ordered.push({ id, stroke: decoded.stroke });
    }
    expect(ordered.map((o) => o.id)).toEqual(['tape-t', 'ink-x']);
    expect(tapeShield(ordered, ['tape-t', 'ink-x'], [{ x: 100, y: 100 }], 12)).toEqual(['tape-t']);
  });

  it('P4: honours the eraser disc radius when the centre is outside the strip edge', () => {
    // Strip centred at y=100, width 24 -> bottom edge at y=112. Ink at y=110. Eraser radius 12 at y=116.
    const ink = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(110), {
      ms: 1000,
      counter: 0,
    });
    const strip = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100), {
      ms: 2000,
      counter: 0,
    });
    const ordered: OrderedStroke[] = [
      { id: 'ink', stroke: ink },
      { id: 'strip', stroke: strip },
    ];
    expect(tapeShield(ordered, ['ink', 'strip'], [{ x: 100, y: 116 }], 12)).toEqual(['strip']);
  });

  it('ruling 2: highlighter newer than a covered strip it crosses is still under the strip and shielded', () => {
    const strip = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100), {
      ms: 1000,
      counter: 0,
    });
    const hi = makeStroke(TOOL.highlighter, '#FACC1566', 16, horizontalLine(100), {
      ms: 2000,
      counter: 0,
    });
    const ordered: OrderedStroke[] = [
      { id: 'strip', stroke: strip },
      { id: 'hi', stroke: hi },
    ];
    expect(tapeShield(ordered, ['strip', 'hi'], [{ x: 100, y: 100 }], 12)).toEqual(['strip']);
  });

  it('ruling 1 & 3: real createEraser covers P1(a)/(c), all directions, notch follow-up, visible tail, revealed strip, highlighter-only, P4 both modes, and remote mid-gesture strip', async () => {
    const inkX = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(100, 120, 240, 24), {
      ms: 1000,
      counter: 0,
    });
    const tapeT = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100, 80, 280, 24), {
      ms: 2000,
      counter: 0,
    });

    // P1(a) pen-down inside T on X, P1(c) pen-down inside T's left end then along T over X,
    // plus approaches from top, bottom, left, right, and diagonal in both modes
    const paths: readonly Point[][] = [
      [{ x: 180, y: 100 }], // P1(a)
      [
        { x: 90, y: 100 },
        { x: 120, y: 100 },
        { x: 160, y: 100 },
        { x: 200, y: 100 },
      ], // P1(c) from left end along strip
      [
        { x: 180, y: 70 },
        { x: 180, y: 84 },
        { x: 180, y: 100 },
      ], // from top
      [
        { x: 180, y: 130 },
        { x: 180, y: 116 },
        { x: 180, y: 100 },
      ], // from bottom
      [
        { x: 60, y: 100 },
        { x: 90, y: 100 },
        { x: 180, y: 100 },
      ], // from left
      [
        { x: 300, y: 100 },
        { x: 260, y: 100 },
        { x: 180, y: 100 },
      ], // from right
      [
        { x: 140, y: 70 },
        { x: 160, y: 88 },
        { x: 180, y: 100 },
        { x: 200, y: 116 },
      ], // diagonal
    ];

    for (const mode of ['stroke', 'precise'] as const) {
      for (const pts of paths) {
        const h = await createRealEraserHarness({ mode, size: 12 });
        h.page.setStroke('ink-x', encodeStroke(inkX), 'local');
        h.page.setStroke('tape-t', encodeStroke(tapeT), 'local');
        h.syncIndex();
        h.gesture(pts.map((pt) => [pt]));
        expect(h.page.stroke('ink-x')).not.toBeNull();
        h.dispose();
      }
    }

    // Later precise gesture in a cut notch erases the now-visible ink
    {
      const h = await createRealEraserHarness({ mode: 'precise', size: 16 });
      h.page.setStroke('ink-x', encodeStroke(inkX), 'local');
      h.page.setStroke('tape-t', encodeStroke(tapeT), 'local');
      h.syncIndex();
      // First gesture cuts a wide notch in tape-t at x=180 (ink-x stays intact)
      h.gesture([
        [
          { x: 165, y: 100 },
          { x: 195, y: 100 },
        ],
      ]);
      expect(h.page.stroke('ink-x')).not.toBeNull();
      // Second gesture inside the open notch cuts ink-x
      h.setOpts({ size: 8 });
      h.gesture([
        [
          { x: 180, y: 98 },
          { x: 180, y: 102 },
        ],
      ]);
      expect(h.page.stroke('ink-x')).toBeNull();
      h.dispose();
    }

    // Visible tail: stroke mode keeps stroke, precise mode cuts only the visible tail
    {
      const longInk = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(100, 40, 260, 40), {
        ms: 1000,
        counter: 0,
      });
      const rightTape = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100, 150, 260, 20), {
        ms: 2000,
        counter: 0,
      });
      const hStroke = await createRealEraserHarness({ mode: 'stroke', size: 12 });
      hStroke.page.setStroke('ink-long', encodeStroke(longInk), 'local');
      hStroke.page.setStroke('tape-r', encodeStroke(rightTape), 'local');
      hStroke.syncIndex();
      hStroke.gesture([[{ x: 60, y: 100 }]]);
      expect(hStroke.page.stroke('ink-long')).not.toBeNull();
      hStroke.dispose();

      const hPrecise = await createRealEraserHarness({ mode: 'precise', size: 12 });
      hPrecise.page.setStroke('ink-long', encodeStroke(longInk), 'local');
      hPrecise.page.setStroke('tape-r', encodeStroke(rightTape), 'local');
      hPrecise.syncIndex();
      hPrecise.gesture([
        [
          { x: 60, y: 94 },
          { x: 60, y: 106 },
        ],
      ]);
      expect(hPrecise.page.stroke('ink-long')).toBeNull();
      expect(
        hPrecise.page.strokeIds().filter((id) => id !== 'tape-r').length,
      ).toBeGreaterThanOrEqual(2);
      hPrecise.dispose();
    }

    // Revealed strip shields nothing
    {
      const h = await createRealEraserHarness({ mode: 'stroke', size: 12 });
      h.page.setStroke('ink-x', encodeStroke(inkX), 'local');
      h.page.setStroke('tape-rev', encodeStroke(withTapeRevealed(tapeT, true)), 'local');
      h.syncIndex();
      h.gesture([[{ x: 180, y: 100 }]]);
      expect(h.page.stroke('ink-x')).toBeNull();
      h.dispose();
    }

    // Highlighter-only mode: highlighter under covered strip stays, separate highlighter erases
    {
      const h = await createRealEraserHarness({ mode: 'stroke', size: 12, highlighterOnly: true });
      const hiUnder = makeStroke(TOOL.highlighter, '#FACC1566', 16, horizontalLine(100, 120, 240), {
        ms: 3000,
        counter: 0,
      });
      const hiFree = makeStroke(TOOL.highlighter, '#FACC1566', 16, horizontalLine(200, 120, 240), {
        ms: 3000,
        counter: 1,
      });
      h.page.setStroke('tape-t', encodeStroke(tapeT), 'local');
      h.page.setStroke('hi-under', encodeStroke(hiUnder), 'local');
      h.page.setStroke('hi-free', encodeStroke(hiFree), 'local');
      h.syncIndex();
      h.gesture([[{ x: 180, y: 100 }], [{ x: 180, y: 200 }]]);
      expect(h.page.stroke('hi-under')).not.toBeNull();
      expect(h.page.stroke('hi-free')).toBeNull();
      expect(h.page.stroke('tape-t')).not.toBeNull();
      h.dispose();
    }

    // P4 in both modes through real createEraser
    for (const mode of ['stroke', 'precise'] as const) {
      const h = await createRealEraserHarness({ mode, size: 24 });
      const ink110 = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(110, 100, 240), {
        ms: 1000,
        counter: 0,
      });
      h.page.setStroke('ink-110', encodeStroke(ink110), 'local');
      h.page.setStroke('tape-t', encodeStroke(tapeT), 'local');
      h.syncIndex();
      h.gesture([[{ x: 180, y: 116 }]]);
      expect(h.page.stroke('ink-110')).not.toBeNull();
      h.dispose();
    }

    // Ruling 3 (m3, kills M-R3b): thick candidate (width 20 -> footprint radius 10) under strip
    // edge (y=111, strip bottom y=112), precise eraser (size 12 -> radius 6) passing at y=121
    // (9 pt from strip edge: > radius 6, <= radius + candRadius 16, and <= 16 from spine y=111)
    {
      const h = await createRealEraserHarness({ mode: 'precise', size: 12 });
      const thickInk = makeStroke(
        TOOL.ballpoint,
        '#191820FF',
        20,
        horizontalLine(111, 100, 240, 24),
        {
          ms: 1000,
          counter: 0,
        },
      );
      h.page.setStroke('ink-thick', encodeStroke(thickInk), 'local');
      h.page.setStroke('tape-t', encodeStroke(tapeT), 'local');
      h.syncIndex();
      h.gesture([
        [
          { x: 160, y: 121 },
          { x: 200, y: 121 },
        ],
      ]);
      expect(h.page.stroke('ink-thick')).not.toBeNull();
      h.dispose();
    }

    // Remote covered strip appearing mid-gesture joins when candidates include it
    {
      const strokes = new Map<string, StrokeData>([['ink-x', inkX]]);
      const session = createTapeShieldSession(
        { strokeIds: () => [...strokes.keys()] },
        (id) => strokes.get(id) ?? null,
      );
      // Batch 1: no tape yet
      expect(session.filter(['ink-x'], [{ x: 180, y: 100 }], 6, 'stroke')).toEqual(['ink-x']);
      // Remote tape arrives before batch 2
      strokes.set('tape-remote', tapeT);
      expect(session.filter(['tape-remote', 'ink-x'], [{ x: 180, y: 100 }], 6, 'stroke')).toEqual([
        'tape-remote',
      ]);
    }
  });

  it('[fast-check] ruling 1 & m3 multi-batch session property over random strip position, angle, width, ink, highlighters, and batch splits', async () => {
    const strokeSpecArb = fc.record({
      kind: fc.constantFrom<'pen' | 'highlighter' | 'coveredTape' | 'revealedTape'>(
        'pen',
        'highlighter',
        'coveredTape',
        'revealedTape',
      ),
      y: fc.constantFrom(100, 112, 180),
      stripX0: fc.integer({ min: 110, max: 160 }),
      stripY: fc.integer({ min: 92, max: 124 }),
      stripDy: fc.integer({ min: -24, max: 24 }),
      stripWidth: fc.integer({ min: 12, max: 36 }),
      ms: fc.integer({ min: 1000, max: 1004 }),
      counter: fc.integer({ min: 0, max: 3 }),
    });

    function linePts(x0: number, y0: number, x1: number, y1: number, steps = 20): Point[] {
      const pts: Point[] = [];
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        pts.push({ x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f });
      }
      return pts;
    }

    await fc.assert(
      fc.asyncProperty(
        fc.array(strokeSpecArb, { minLength: 2, maxLength: 6 }),
        fc.constantFrom<'stroke' | 'precise'>('stroke', 'precise'),
        fc.constantFrom(80, 140),
        fc.constantFrom(100, 116, 180),
        fc.integer({ min: 1, max: 3 }),
        async (specs, mode, eraseX0, eraseY, batchCount) => {
          const hWithTape = await createRealEraserHarness({ mode, size: 12 });
          const hNoTape = await createRealEraserHarness({ mode, size: 12 });

          const items = specs.map((spec, i) => {
            const id = `k${String(i)}`;
            const createdAt = { ms: spec.ms, counter: spec.counter };
            let stroke: StrokeData;
            if (spec.kind === 'pen') {
              stroke = makeStroke(
                TOOL.ballpoint,
                '#191820FF',
                2,
                horizontalLine(spec.y, 60, 240, 24),
                createdAt,
              );
            } else if (spec.kind === 'highlighter') {
              stroke = makeStroke(
                TOOL.highlighter,
                '#FACC1566',
                16,
                horizontalLine(spec.y, 60, 240, 24),
                createdAt,
              );
            } else if (spec.kind === 'coveredTape') {
              stroke = makeStroke(
                TOOL.tape,
                '#7151B8FF',
                spec.stripWidth,
                linePts(spec.stripX0, spec.stripY, spec.stripX0 + 100, spec.stripY + spec.stripDy),
                createdAt,
              );
            } else {
              stroke = withTapeRevealed(
                makeStroke(
                  TOOL.tape,
                  '#7151B8FF',
                  spec.stripWidth,
                  linePts(
                    spec.stripX0,
                    spec.stripY,
                    spec.stripX0 + 100,
                    spec.stripY + spec.stripDy,
                  ),
                  createdAt,
                ),
                true,
              );
            }
            return { id, stroke, kind: spec.kind };
          });

          // Insert in reverse order so map order != createdAt order
          for (const item of [...items].reverse()) {
            const bytes = encodeStroke(item.stroke);
            hWithTape.page.setStroke(item.id, bytes, 'local');
            if (item.kind !== 'coveredTape' && item.kind !== 'revealedTape') {
              hNoTape.page.setStroke(item.id, bytes, 'local');
            }
          }
          hWithTape.syncIndex();
          hNoTape.syncIndex();

          const batches: Point[][] = [];
          for (let b = 0; b < batchCount; b++) {
            const x = eraseX0 + b * 20;
            batches.push([{ x, y: eraseY }]);
          }
          hWithTape.gesture(batches);
          hNoTape.gesture(batches);

          const coveredStrips = items
            .filter((it) => it.kind === 'coveredTape')
            .map((s) => ({ ...s, outline: outlineStroke(s.stroke) }));

          for (const item of items) {
            if (item.kind === 'coveredTape' || item.kind === 'revealedTape') continue;
            const candPts: Point[] = [];
            for (let i = 0; i < item.stroke.samples.x.length; i++) {
              candPts.push({
                x: item.stroke.samples.x[i] ?? 0,
                y: item.stroke.samples.y[i] ?? 0,
              });
            }
            const candRadius = maxFootprintRadius(item.stroke);
            const underCovered = coveredStrips.some(
              (strip) =>
                (item.kind === 'highlighter' ||
                  compareStrokeOrder(item.id, item.stroke, strip.id, strip.stroke) < 0) &&
                strokeTouches(strip.outline, candPts, candRadius),
            );

            if (underCovered) {
              if (mode === 'stroke') {
                expect(hWithTape.page.stroke(item.id)).not.toBeNull();
              } else {
                // Every spine point inside a covered strip must stay on a surviving stroke
                const surviving = hWithTape.page
                  .strokeIds()
                  .map((sid) => hWithTape.index.get(sid)?.data)
                  .filter((s): s is StrokeData => s?.tool === item.stroke.tool);
                for (const pt of candPts) {
                  const insideStrip = coveredStrips.some(
                    (strip) =>
                      (item.kind === 'highlighter' ||
                        compareStrokeOrder(item.id, item.stroke, strip.id, strip.stroke) < 0) &&
                      strokeTouches(strip.outline, [pt], 0),
                  );
                  if (!insideStrip) continue;
                  const kept = surviving.some((s) => {
                    for (let j = 0; j < s.samples.x.length; j++) {
                      if (
                        Math.abs((s.samples.x[j] ?? 0) - pt.x) < 1e-3 &&
                        Math.abs((s.samples.y[j] ?? 0) - pt.y) < 1e-3
                      ) {
                        return true;
                      }
                    }
                    return false;
                  });
                  expect(kept).toBe(true);
                }
              }
            } else {
              // Every other stroke ends exactly as it would with no tape
              const withTapeExists = hWithTape.page.stroke(item.id) !== null;
              const noTapeExists = hNoTape.page.stroke(item.id) !== null;
              expect(withTapeExists).toBe(noTapeExists);
            }
          }

          hWithTape.dispose();
          hNoTape.dispose();
        },
      ),
      { numRuns: 40, seed: 0xb303 },
    );
  });
});
