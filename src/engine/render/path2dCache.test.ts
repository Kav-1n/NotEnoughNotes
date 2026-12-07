import { describe, expect, it, vi } from 'vitest';
import { OUTLINE_FILL_RULE, outlineStroke, resolveInkColor, TOOL, type PathSink } from '@/ink';
import { makeStroke } from '@/test/ink/fixtures';
import { createRecordingContext } from '@/test/recordingContext';
import type { Ctx2D } from '../types';
import { createPath2DCache, fillOutline, inkColor, type PathFactory } from './path2dCache';

class SinkRecorder implements PathSink {
  readonly ops: string[] = [];
  moveTo(x: number, y: number): void {
    this.ops.push(`M${x.toFixed(3)},${y.toFixed(3)}`);
  }
  lineTo(x: number, y: number): void {
    this.ops.push(`L${x.toFixed(3)},${y.toFixed(3)}`);
  }
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this.ops.push(`Q${cpx.toFixed(3)},${cpy.toFixed(3)},${x.toFixed(3)},${y.toFixed(3)}`);
  }
  closePath(): void {
    this.ops.push('Z');
  }
}

const makeSink: PathFactory = () => new SinkRecorder();
const bbox = { x: 0, y: 0, w: 10, h: 10 };

describe('createPath2DCache', () => {
  it('builds a path once per stroke record and rebuilds when the record changes', () => {
    const cache = createPath2DCache(makeSink);
    const data = makeStroke({ x: [0, 10, 20], y: [0, 5, 0] });
    const outline = vi.fn(() => outlineStroke(data));
    const first = cache.get('p1', 's1', data, bbox, outline);
    const again = cache.get('p1', 's1', data, bbox, outline);
    expect(again).toBe(first);
    expect(outline).toHaveBeenCalledTimes(1);
    expect(first?.createdAt).toBe(data.createdAt);
    expect((first?.path as SinkRecorder).ops.length).toBeGreaterThan(2);
    const changed = { ...data };
    const next = cache.get('p1', 's1', changed, bbox, () => outlineStroke(changed));
    expect(next).not.toBe(first);
    expect(cache.size).toBe(1);
  });

  it('evicts a stroke, a whole page, or everything', () => {
    const cache = createPath2DCache(makeSink);
    const data = makeStroke({ x: [0, 10], y: [0, 0] });
    const o = () => outlineStroke(data);
    cache.get('p1', 'a', data, bbox, o);
    cache.get('p1', 'b', data, bbox, o);
    cache.get('p2', 'c', data, bbox, o);
    expect(cache.size).toBe(3);
    cache.evict('p1', 'a');
    cache.evict('p1', 'missing');
    expect(cache.size).toBe(2);
    cache.evictPage('p1');
    expect(cache.size).toBe(1);
    cache.clear();
    expect(cache.size).toBe(0);
  });

  it('returns null when there is no outline', () => {
    const cache = createPath2DCache(makeSink);
    expect(cache.get('p', 's', makeStroke({ x: [0], y: [0] }), bbox, () => null)).toBeNull();
    expect(cache.size).toBe(0);
  });
});

describe('fillOutline and inkColor', () => {
  it('fills with the shared fill rule and the given colour', () => {
    const rc = createRecordingContext();
    const data = makeStroke({ x: [0, 10, 20], y: [0, 5, 0] });
    const path = fillOutline(rc as unknown as Ctx2D, outlineStroke(data), '#112233FF', makeSink);
    const fills = rc.calls('fill');
    expect(fills).toHaveLength(1);
    expect(fills[0]?.args).toEqual([path, OUTLINE_FILL_RULE]);
    expect(rc.fillStyle).toBe('#112233FF');
  });

  it('adapts colours through resolveInkColor by tone and memoises', () => {
    expect(inkColor('#191820FF', TOOL.ballpoint, 'light')).toBe(
      resolveInkColor('#191820FF', 'light', 'pen'),
    );
    const dark = inkColor('#191820FF', TOOL.ballpoint, 'dark');
    expect(dark).toBe(resolveInkColor('#191820FF', 'dark', 'pen'));
    expect(inkColor('#191820FF', TOOL.ballpoint, 'dark')).toBe(dark);
    expect(inkColor('#FFE45C80', TOOL.highlighter, 'dark')).toBe(
      resolveInkColor('#FFE45C80', 'dark', 'highlighter'),
    );
  });
});
