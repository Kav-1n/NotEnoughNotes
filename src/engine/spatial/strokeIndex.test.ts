import { describe, expect, it } from 'vitest';
import { encodeStroke, TOOL, type ToolCode } from '@/ink';
import { makeStroke, type StrokeParts } from '@/test/ink/fixtures';
import { compareZ, createStrokeIndex, INDEX_PAD_PT } from './strokeIndex';

function line(x0: number, y0: number, x1: number, y1: number, extra: Partial<StrokeParts> = {}) {
  return makeStroke({ x: [x0, (x0 + x1) / 2, x1], y: [y0, (y0 + y1) / 2, y1], ...extra });
}

describe('createStrokeIndex', () => {
  it('decodes, indexes and searches strokes in z-order', () => {
    const idx = createStrokeIndex();
    const a = { ...line(10, 10, 50, 10), createdAt: { ms: 5, counter: 0 } };
    const b = { ...line(10, 12, 50, 12), createdAt: { ms: 3, counter: 1 } };
    const c = { ...line(10, 14, 50, 14), createdAt: { ms: 3, counter: 1 } };
    expect(idx.upsert('a', encodeStroke(a)).kind).toBe('ok');
    expect(idx.upsert('b', encodeStroke(b)).kind).toBe('ok');
    expect(idx.upsert('c', encodeStroke(c)).kind).toBe('ok');
    expect(idx.size).toBe(3);
    expect(idx.search({ x: 0, y: 0, w: 100, h: 100 }).map((e) => e.id)).toEqual(['b', 'c', 'a']);
    expect(idx.all().map((e) => e.id)).toEqual(['b', 'c', 'a']);
    expect(idx.search({ x: 200, y: 200, w: 10, h: 10 })).toEqual([]);
    const entry = idx.get('a');
    expect(entry?.minX).toBeCloseTo((entry?.bounds.x ?? 0) - INDEX_PAD_PT, 9);
  });

  it('reports the previous entry on update so both rects can be invalidated', () => {
    const idx = createStrokeIndex();
    idx.upsert('a', encodeStroke(line(0, 0, 10, 0)));
    const r = idx.upsert('a', encodeStroke(line(100, 100, 110, 100)));
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') {
      expect(r.prev?.bounds.x).toBeLessThan(10);
      expect(r.next.bounds.x).toBeGreaterThan(90);
    }
    expect(idx.size).toBe(1);
    expect(idx.remove('a')?.id).toBe('a');
    expect(idx.remove('a')).toBeNull();
    expect(idx.size).toBe(0);
  });

  it('counts decode failures and skips strokes it cannot render', () => {
    const idx = createStrokeIndex();
    idx.upsert('ok', encodeStroke(line(0, 0, 10, 0)));
    const bad = idx.upsert('ok', new Uint8Array([1, 2, 3]));
    expect(bad).toMatchObject({ kind: 'skipped', reason: 'decode' });
    expect(idx.decodeFailures).toBe(1);
    expect(idx.size).toBe(0);
    // Tools 1–6 all render since B1p, so an out-of-range code stands in for an unrenderable stroke.
    const unknown = idx.put('unknown', line(0, 0, 10, 0, { tool: 7 as ToolCode }));
    expect(unknown).toBeNull();
    expect(idx.unrenderable).toBe(1);
    expect(idx.size).toBe(0);
    idx.remove('ok');
    idx.remove('unknown');
    expect(idx.decodeFailures).toBe(0);
    expect(idx.unrenderable).toBe(0);
    const pencil = idx.put('pencil', line(0, 0, 10, 0, { tool: TOOL.pencil }));
    expect(pencil?.id).toBe('pencil');
    expect(idx.unrenderable).toBe(0);
  });

  it('hit-tests points and eraser paths top-most first', () => {
    const idx = createStrokeIndex();
    idx.put('low', { ...line(0, 50, 100, 50), createdAt: { ms: 1, counter: 0 } });
    idx.put('high', { ...line(50, 0, 50, 100), createdAt: { ms: 2, counter: 0 } });
    expect(idx.strokesAt({ x: 50, y: 50 }, 2)).toEqual(['high', 'low']);
    expect(idx.strokesAt({ x: 10, y: 50 }, 2)).toEqual(['low']);
    expect(idx.strokesAt({ x: 10, y: 10 }, 2)).toEqual([]);
    expect(
      idx.strokesTouching(
        [
          { x: 40, y: 10 },
          { x: 60, y: 10 },
        ],
        2,
      ),
    ).toEqual(['high']);
    expect(idx.strokesTouching([], 2)).toEqual([]);
    expect(idx.outline('high')).not.toBeNull();
    expect(idx.outline('nope')).toBeNull();
  });

  it('knows whether a rect holds highlighter strokes', () => {
    const idx = createStrokeIndex();
    idx.put('pen', line(0, 0, 10, 0));
    expect(idx.hasHighlighterIn({ x: -5, y: -5, w: 20, h: 10 })).toBe(false);
    idx.put(
      'hl',
      line(200, 0, 210, 0, { tool: TOOL.highlighter, style: { color: '#FFE45C80', width: 12 } }),
    );
    expect(idx.hasHighlighterIn({ x: -5, y: -5, w: 20, h: 10 })).toBe(false);
    expect(idx.hasHighlighterIn({ x: 190, y: -10, w: 30, h: 20 })).toBe(true);
    idx.clear();
    expect(idx.size).toBe(0);
  });

  it('orders equal stamps by id', () => {
    const s = line(0, 0, 1, 1);
    const idx = createStrokeIndex();
    const x = idx.put('x', s);
    const y = idx.put('y', s);
    if (x === null || y === null) throw new Error('expected entries');
    expect(compareZ(x, y)).toBeLessThan(0);
    expect(compareZ(y, x)).toBeGreaterThan(0);
    expect(compareZ(x, x)).toBe(0);
  });
});
