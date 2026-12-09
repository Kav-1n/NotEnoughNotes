import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  decodeStroke,
  encodeStroke,
  INK_ALGORITHM_VERSION,
  SHAPE_KIND,
  strokeBounds,
  TOOL,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import { createIdFactory } from '@/lib/ids';
import {
  compareHlc,
  createHlc,
  createNotebookHistory,
  createOriginRegistry,
  ElementLimitError,
  MAX_ELEMENT_STROKES,
  pageOf,
  type ModelContext,
} from '@/model';
import { createFakeClock, installUnhandledRejectionGuard } from '@/test/data';
import { fcRuns } from '@/test/sync/arbitraries';
import {
  buildStampedStrokes,
  extractElementFromSelection,
  normalizeColorOverride,
  translateMatrix,
  unionBounds,
} from './index';

installUnhandledRejectionGuard();

function makeModelCtx(initialMs = 1_700_000_000_000): ModelContext {
  const clock = createFakeClock(initialMs, 0);
  return {
    origins: createOriginRegistry(),
    hlc: createHlc({ clock }),
    clock,
    ids: createIdFactory(),
    deviceId: 'dev-el-engine',
    isReadOnly: () => false,
  };
}

function makeStroke(opts: {
  tool?: ToolCode;
  color?: string;
  width?: number;
  points?: readonly (readonly [number, number])[];
  withAudio?: boolean;
  withShape?: boolean;
}): StrokeData {
  const pts = opts.points ?? [
    [100, 200],
    [140, 220],
    [180, 260],
  ];
  const x = new Float64Array(pts.map((p) => p[0]));
  const y = new Float64Array(pts.map((p) => p[1]));
  const t = new Float64Array(pts.map((_, i) => i * 16));
  return {
    tool: opts.tool ?? TOOL.ballpoint,
    style: {
      color: opts.color ?? '#191820ff',
      width: opts.width ?? 2,
      stabiliser: 20,
      dashed: false,
      nibAngle: 'auto',
    },
    algorithmVersion: INK_ALGORITHM_VERSION,
    createdAt: { ms: 1_700_000_000_000, counter: 0 },
    ...(opts.withAudio ? { audio: { recordingId: 'rec1234567890123', offsetMs: 1200 } } : {}),
    ...(opts.withShape
      ? {
          shape: {
            kind: SHAPE_KIND.rectangle,
            params: [140, 230, 80, 60, 0],
          },
        }
      : {}),
    pressureMode: 'none',
    samples: { x, y, t },
  };
}

describe('src/engine/elements — extractElementFromSelection & buildStampedStrokes', () => {
  it('translates freehand and shape strokes to (0, 0), strips audio, and skips items/tape/corrupt strokes', () => {
    const doc = new Y.Doc({ guid: 'pg:p1' });
    const ctx = makeModelCtx();
    const page = pageOf(doc, ctx);

    const pen = makeStroke({
      tool: TOOL.ballpoint,
      withAudio: true,
      points: [
        [120, 200],
        [160, 240],
      ],
    });
    const shape = makeStroke({
      tool: TOOL.fineliner,
      withShape: true,
      points: [
        [100, 200],
        [180, 260],
      ],
    });
    const tape = makeStroke({
      tool: TOOL.tape,
      points: [
        [110, 210],
        [150, 210],
      ],
    });

    const penId = ctx.ids.newId();
    const shapeId = ctx.ids.newId();
    const tapeId = ctx.ids.newId();
    const corruptId = ctx.ids.newId();
    page.setStroke(penId, encodeStroke(pen));
    page.setStroke(shapeId, encodeStroke(shape));
    page.setStroke(tapeId, encodeStroke(tape));
    // Corrupt/future codec bytes (D3)
    page.setStroke(corruptId, new Uint8Array([0xff, 0x00, 0x01]));

    const extracted = extractElementFromSelection(
      page,
      [penId, shapeId, tapeId, corruptId],
      ['text-item-1'],
    );
    expect(extracted).not.toBeNull();
    if (extracted === null) return;
    expect(extracted.skippedNonInk).toBe(true);
    expect(extracted.strokes).toHaveLength(2);
    expect(extracted.bounds.w).toBeGreaterThan(70);
    expect(extracted.bounds.h).toBeGreaterThan(50);

    const firstBytes = extracted.strokes[0];
    const secondBytes = extracted.strokes[1];
    expect(firstBytes).toBeDefined();
    expect(secondBytes).toBeDefined();
    if (!firstBytes || !secondBytes) return;
    const dec0 = decodeStroke(firstBytes);
    const dec1 = decodeStroke(secondBytes);
    expect(dec0.ok).toBe(true);
    expect(dec1.ok).toBe(true);
    if (dec0.ok && dec1.ok) {
      expect(dec0.stroke.audio).toBeUndefined();
      expect(dec1.stroke.shape).toBeDefined();
      const b = unionBounds([strokeBounds(dec0.stroke), strokeBounds(dec1.stroke)]);
      expect(b).not.toBeNull();
      expect(b?.x).toBeCloseTo(0, 0);
      expect(b?.y).toBeCloseTo(0, 0);
    }

    // Tape-only selection returns null
    expect(extractElementFromSelection(page, [tapeId], [])).toBeNull();

    // Pure ink selection with no items has skippedNonInk === false
    const pureOnly = extractElementFromSelection(page, [penId], []);
    expect(pureOnly?.skippedNonInk).toBe(false);

    doc.destroy();
  });

  it('throws ElementLimitError(tooLarge) when stroke count exceeds MAX_ELEMENT_STROKES', () => {
    const encoded = encodeStroke(makeStroke({}));
    const fakePage = { stroke: () => encoded };
    const ids = Array.from({ length: MAX_ELEMENT_STROKES + 1 }, (_, i) => `s${String(i)}`);
    let caught: unknown;
    try {
      extractElementFromSelection(fakePage, ids, []);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ElementLimitError);
    expect((caught as ElementLimitError).kind).toBe('tooLarge');
  });

  it('stamps with fresh IDs, monotonic HLCs, clamping, Original vs Active color (preserving highlighter), and skips corrupt records (D3)', () => {
    const ctx = makeModelCtx();
    const pen = makeStroke({
      tool: TOOL.ballpoint,
      color: '#191820ff',
      points: [
        [10, 10],
        [50, 40],
      ],
    });
    const hl = makeStroke({
      tool: TOOL.highlighter,
      color: '#f5d74280',
      points: [
        [10, 20],
        [50, 20],
      ],
    });
    const pencil = makeStroke({
      tool: TOOL.pencil,
      color: '#191820ff',
      points: [
        [15, 15],
        [45, 35],
      ],
    });

    const element = {
      bounds: { w: 60, h: 50 },
      strokes: [
        encodeStroke(pen),
        encodeStroke(hl),
        encodeStroke(pencil),
        new Uint8Array([0xfe, 0x01]), // corrupt D3 record
      ],
    };

    // Stamp near bottom-right corner to verify clamping
    const stamped = buildStampedStrokes(
      element,
      { x: 600, y: 800 },
      { w: 612, h: 792 },
      ctx,
      '#9373d1',
    );
    expect(stamped.strokeIds).toHaveLength(3);
    expect(new Set(stamped.strokeIds).size).toBe(3);
    expect(stamped.bounds.x).toBe(612 - 60);
    expect(stamped.bounds.y).toBe(792 - 50);

    const decoded = stamped.encodedStrokes.map((b) => decodeStroke(b));
    expect(decoded.every((d) => d.ok)).toBe(true);
    const d0 = decoded[0];
    const d1 = decoded[1];
    const d2 = decoded[2];
    const s0 = d0?.ok ? d0.stroke : null;
    const s1 = d1?.ok ? d1.stroke : null;
    const s2 = d2?.ok ? d2.stroke : null;
    expect(s0?.style.color).toBe('#9373D1FF');
    // Highlighter must NOT be recoloured (E3)
    expect(s1?.style.color).toBe('#F5D74280');
    // Pencil IS recoloured
    expect(s2?.style.color).toBe('#9373D1FF');
    // Monotonic HLCs
    expect(s0).not.toBeNull();
    expect(s1).not.toBeNull();
    expect(s2).not.toBeNull();
    if (s0 && s1 && s2) {
      expect(compareHlc(s0.createdAt, s1.createdAt)).toBeLessThan(0);
      expect(compareHlc(s1.createdAt, s2.createdAt)).toBeLessThan(0);
    }
  });

  it('groups all stamped strokes into a single Undo/Redo step via NotebookHistory', () => {
    const doc = new Y.Doc({ guid: 'pg:p1' });
    const ctx = makeModelCtx();
    const page = pageOf(doc, ctx);
    const history = createNotebookHistory<{ pageId: string }>({
      docs: {
        open: () => Promise.resolve(doc),
        retain: () => undefined,
        release: () => undefined,
        isReadOnly: () => false,
      },
      origins: ctx.origins,
    });
    history.attach('pg:p1', doc);

    const element = {
      bounds: { w: 40, h: 40 },
      strokes: [
        encodeStroke(
          makeStroke({
            points: [
              [0, 0],
              [20, 20],
            ],
          }),
        ),
        encodeStroke(
          makeStroke({
            points: [
              [20, 0],
              [40, 20],
            ],
          }),
        ),
      ],
    };
    const stamped = buildStampedStrokes(element, { x: 200, y: 200 }, { w: 612, h: 792 }, ctx);

    history.run('elements.stamp', { pageId: 'p1' }, () => {
      page.ensureMeta({ notebookId: 'nb1' });
      for (let i = 0; i < stamped.strokeIds.length; i++) {
        const sid = stamped.strokeIds[i];
        const bytes = stamped.encodedStrokes[i];
        if (sid !== undefined && bytes !== undefined) {
          page.setStroke(sid, bytes);
        }
      }
    });
    expect(page.strokeIds()).toHaveLength(2);

    history.undo();
    expect(page.strokeIds()).toHaveLength(0);

    history.redo();
    expect(page.strokeIds()).toHaveLength(2);

    history.destroy();
    doc.destroy();
  });

  it('normalizes color overrides and handles translateMatrix', () => {
    expect(normalizeColorOverride('#9373d1', '#19182080')).toBe('#9373d180');
    expect(normalizeColorOverride('#9373d1ff', '#19182080')).toBe('#9373d1ff');
    expect(normalizeColorOverride('not-a-color', '#191820ff')).toBeNull();
    expect(translateMatrix(5, -3)).toEqual([1, 0, 0, 1, 5, -3]);
  });

  it('preserves C6a filled and dotted flag bits (codec v1 bits 7 and 8) through Save to Elements and stamping', () => {
    const doc = new Y.Doc({ guid: 'pg:c6a' });
    const ctx = makeModelCtx();
    const page = pageOf(doc, ctx);

    const base = makeStroke({ tool: TOOL.ballpoint, withShape: true });
    const withBits: StrokeData = {
      ...base,
      style: { ...base.style, filled: true, dotted: true },
    };
    const origId = ctx.ids.newId();
    page.setStroke(origId, encodeStroke(withBits));

    const extracted = extractElementFromSelection(page, [origId], []);
    expect(extracted).not.toBeNull();
    const savedBytes = extracted?.strokes[0];
    expect(savedBytes).toBeDefined();
    if (!extracted || !savedBytes) return;

    // Codec v1 header bytes 2-3 (u16 LE): bits 7 (filled) and 8 (dotted)
    const savedFlags = (savedBytes[2] ?? 0) | ((savedBytes[3] ?? 0) << 8);
    expect(savedFlags & (1 << 7)).not.toBe(0);
    expect(savedFlags & (1 << 8)).not.toBe(0);
    const decSaved = decodeStroke(savedBytes);
    expect(decSaved.ok).toBe(true);
    if (decSaved.ok) {
      expect(decSaved.stroke.style.filled).toBe(true);
      expect(decSaved.stroke.style.dotted).toBe(true);
    }

    // Stamp with Active color override -> both bits still preserved
    const stamped = buildStampedStrokes(
      extracted,
      { x: 250, y: 300 },
      { w: 612, h: 792 },
      ctx,
      '#9373d1',
    );
    const stampedBytes = stamped.encodedStrokes[0];
    expect(stampedBytes).toBeDefined();
    if (!stampedBytes) return;
    const stampedFlags = (stampedBytes[2] ?? 0) | ((stampedBytes[3] ?? 0) << 8);
    expect(stampedFlags & (1 << 7)).not.toBe(0);
    expect(stampedFlags & (1 << 8)).not.toBe(0);
    const decStamped = decodeStroke(stampedBytes);
    expect(decStamped.ok).toBe(true);
    if (decStamped.ok) {
      expect(decStamped.stroke.style.filled).toBe(true);
      expect(decStamped.stroke.style.dotted).toBe(true);
      expect(decStamped.stroke.style.color).toBe('#9373D1FF');
    }

    doc.destroy();
  });

  it(
    'preserves inter-stroke relative geometry within codec quantisation tolerance and mints distinct strokeIds (property, E7)',
    { timeout: 30_000 },
    () => {
      const strokeArb = fc.record({
        x0: fc.double({ min: 10, max: 300, noNaN: true }),
        y0: fc.double({ min: 10, max: 300, noNaN: true }),
        dx: fc.double({ min: 5, max: 80, noNaN: true }),
        dy: fc.double({ min: 5, max: 80, noNaN: true }),
      });

      const numRuns = fcRuns(100);
      fc.assert(
        fc.property(
          fc.array(strokeArb, { minLength: 2, maxLength: 8 }),
          fc.double({ min: 100, max: 500, noNaN: true }),
          fc.double({ min: 100, max: 650, noNaN: true }),
          (specs, cx, cy) => {
            const doc = new Y.Doc({ guid: 'pg:prop' });
            const ctx = makeModelCtx();
            const page = pageOf(doc, ctx);

            const origIds: string[] = [];
            const origStrokes: StrokeData[] = [];
            for (const sp of specs) {
              const s = makeStroke({
                points: [
                  [sp.x0, sp.y0],
                  [sp.x0 + sp.dx, sp.y0 + sp.dy],
                ],
              });
              const id = ctx.ids.newId();
              page.setStroke(id, encodeStroke(s));
              origIds.push(id);
              const raw = page.stroke(id);
              const dec = raw ? decodeStroke(raw) : null;
              if (dec?.ok) origStrokes.push(dec.stroke);
            }

            const extracted = extractElementFromSelection(page, origIds, []);
            expect(extracted).not.toBeNull();
            if (extracted === null) return;

            const stamped = buildStampedStrokes(
              extracted,
              { x: cx, y: cy },
              { w: 612, h: 792 },
              ctx,
            );
            expect(stamped.strokeIds).toHaveLength(origIds.length);
            // Strictly distinct strokeIds from originals and from each other
            const allIds = new Set([...origIds, ...stamped.strokeIds]);
            expect(allIds.size).toBe(origIds.length + stamped.strokeIds.length);

            const stampedStrokes: StrokeData[] = [];
            for (const b of stamped.encodedStrokes) {
              const d = decodeStroke(b);
              expect(d.ok).toBe(true);
              if (d.ok) stampedStrokes.push(d.stroke);
            }

            // Relative offsets between stroke i and stroke 0 are preserved within codec quantisation (0.5 pt)
            const refOrig = origStrokes[0];
            const refNew = stampedStrokes[0];
            if (!refOrig || !refNew) return;
            const refOrigX = refOrig.samples.x[0] ?? 0;
            const refOrigY = refOrig.samples.y[0] ?? 0;
            const refNewX = refNew.samples.x[0] ?? 0;
            const refNewY = refNew.samples.y[0] ?? 0;

            for (let i = 1; i < origStrokes.length; i++) {
              const oi = origStrokes[i];
              const ni = stampedStrokes[i];
              if (!oi || !ni) continue;
              const origDx = (oi.samples.x[0] ?? 0) - refOrigX;
              const origDy = (oi.samples.y[0] ?? 0) - refOrigY;
              const newDx = (ni.samples.x[0] ?? 0) - refNewX;
              const newDy = (ni.samples.y[0] ?? 0) - refNewY;
              expect(Math.abs(newDx - origDx)).toBeLessThanOrEqual(0.5);
              expect(Math.abs(newDy - origDy)).toBeLessThanOrEqual(0.5);
            }

            doc.destroy();
          },
        ),
        { numRuns },
      );
    },
  );
});
