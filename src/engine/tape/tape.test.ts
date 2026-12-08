/**
 * Unit & property tests for Study Tape, Pencil tool defaults, eraser shield, and renderer proof
 * (INK-1, INK-2, INK-7; B3x items 1, 3–8, 14, 15, B1p Seams).
 */
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
  encodeStroke,
  decodeStroke,
  INK_ALGORITHM_VERSION,
  isTapeRevealed,
  OUTLINE_FILL_RULE,
  outlineStroke,
  PEN_PALETTE,
  strokeBounds,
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
import { createStrokeIndex } from '@/engine/spatial/strokeIndex';
import {
  DEFAULT_PENCIL_STYLE,
  DEFAULT_TAPE_STYLE,
  DEFAULT_TOOL_STYLES,
  parsePresets,
  PENCIL_ID,
} from '@/engine/tools';
import { isTransientToolId } from '@/engine/tools/toolsState';
import type { Ctx2D, TileView } from '@/engine/types';
import { createNotebookHistory } from '@/model';
import { createIdFactory } from '@/lib/ids';
import { createFakeClock } from '@/test/data/fakeClock';
import { createMemoryDocs, createModelKit } from '@/engine/__fixtures__/model';
import { createPageDocs } from '@/engine/layout/docs';
import {
  createTapeExtension,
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
    createdAt: { ms: 1_700_000_000_000, counter: 0 },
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
  const olderInk = makeStroke(TOOL.ballpoint, '#191820FF', 2, horizontalLine(100));
  const coveredTape = makeStroke(TOOL.tape, '#7151B8FF', 24, horizontalLine(100));
  const revealedTape = withTapeRevealed(coveredTape, true);
  const newerInk = makeStroke(TOOL.pencil, '#544F66FF', 2, horizontalLine(100));

  it('shields older non-tape ink under a covered strip, keeps strip and newer ink erasable', () => {
    const strokes: OrderedStroke[] = [
      { id: 'ink-old', stroke: olderInk },
      { id: 'tape-1', stroke: coveredTape },
      { id: 'ink-new', stroke: newerInk },
    ];
    const result = tapeShield(strokes, ['ink-old', 'tape-1', 'ink-new'], [{ x: 100, y: 100 }], 12);
    expect(result).toEqual(['tape-1', 'ink-new']);
  });

  it('revealed strip shields nothing', () => {
    const strokes: OrderedStroke[] = [
      { id: 'ink-old', stroke: olderInk },
      { id: 'tape-1', stroke: revealedTape },
    ];
    const result = tapeShield(strokes, ['ink-old', 'tape-1'], [{ x: 100, y: 100 }], 12);
    expect(result).toEqual(['ink-old', 'tape-1']);
  });

  it('eraser contact outside the covered strip shields nothing', () => {
    const strokes: OrderedStroke[] = [
      { id: 'ink-old', stroke: olderInk },
      { id: 'tape-1', stroke: coveredTape },
    ];
    const result = tapeShield(strokes, ['ink-old', 'tape-1'], [{ x: 100, y: 300 }], 12);
    expect(result).toEqual(['ink-old', 'tape-1']);
  });

  it('[fast-check] never returns ink under a covered, newer strip, and never drops a tape candidate', () => {
    const kindArb = fc.constantFrom<'pen' | 'pencil' | 'coveredTape' | 'revealedTape'>(
      'pen',
      'pencil',
      'coveredTape',
      'revealedTape',
    );
    fc.assert(
      fc.property(
        fc.array(kindArb, { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 60, max: 190 }),
        (kinds, hitX) => {
          const strokes: OrderedStroke[] = kinds.map((k, i) => {
            const id = `s${String(i)}`;
            if (k === 'pen') return { id, stroke: olderInk };
            if (k === 'pencil') return { id, stroke: newerInk };
            if (k === 'coveredTape') return { id, stroke: coveredTape };
            return { id, stroke: revealedTape };
          });
          const candidateIds = strokes.map((s) => s.id);
          const result = tapeShield(strokes, candidateIds, [{ x: hitX, y: 100 }], 10);
          const resultSet = new Set(result);

          let highestCovered = -1;
          for (let i = 0; i < kinds.length; i++) {
            if (kinds[i] === 'coveredTape') highestCovered = i;
          }

          for (let i = 0; i < kinds.length; i++) {
            const id = `s${String(i)}`;
            const isTape = kinds[i] === 'coveredTape' || kinds[i] === 'revealedTape';
            if (isTape) {
              expect(resultSet.has(id)).toBe(true);
            } else if (highestCovered > i) {
              expect(resultSet.has(id)).toBe(false);
            } else {
              expect(resultSet.has(id)).toBe(true);
            }
          }
        },
      ),
      { numRuns: 100, seed: 0xb301 },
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

    // Toggle t1 -> revealed in one history.run
    const r1 = history.run('Reveal or hide tape', {}, () => toggleTapeOnPage(page, 't1'));
    expect(r1).toEqual({ toggled: true, revealed: true });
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

    // Palm cancel (E3) rolls back without committing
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
    expect(wetClear).toHaveBeenCalled();

    // Read-only disables extension actions (D4)
    readOnly = true;
    const actions = createActionRegistry({ strict: true });
    const ext = createTapeExtension({
      actions,
      tools: { activeId: () => PENCIL_ID, select: () => true },
      engine: {
        getSnapshot: () => ({ readOnly }),
        subscribe: () => () => undefined,
      },
      pages: {
        currentId: () => 'p1',
        page: () => null,
        pageAt: () => null,
        subscribe: () => () => undefined,
      },
      hit: { strokesAt: () => [], stroke: () => null },
      strings: {},
      announce: vi.fn(),
    } as unknown as Parameters<typeof createTapeExtension>[0]);

    const ctx = { screen: 'editor', source: 'toolbar' } as const;
    expect(actions.get('tool.select:pencil')?.enabled(ctx)).toBe(false);
    expect(actions.get('tool.select:tape')?.enabled(ctx)).toBe(false);
    expect(actions.get('tape.toggleAt')?.enabled(ctx)).toBe(false);
    expect(actions.get('tape.revealAll')?.enabled(ctx)).toBe(false);
    expect(actions.get('tape.hideAll')?.enabled(ctx)).toBe(false);
    ext.destroy();
    expect(TAPE_ID).toBe('tape');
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
