/**
 * Solid heads on dashed and dotted arrows (C6b T14m): which strokes wait for the arrow kit, and what a dashed arrow
 * draws before and after the kit loads. This file never loads the arrow kit before its last test (a fresh module
 * graph per test file), so `arrowKit()` starts null as it does when the editor opens.
 */
import { describe, expect, it } from 'vitest';
import { encodeStroke } from './codec';
import { dashOutline, styledOutline } from './dash';
import { needsArrowKit } from './dashHeads';
import { withLineStyle, type LineStyle } from './lineStyle';
import { shapeSamples } from './shapes';
import { withArrowheads } from './shapes/arrow';
import { arrowKit, loadArrowKit } from './shapes/arrowKit';
import { SHAPE_KIND, TOOL, type ShapeFit, type StrokeData, type ToolCode } from './types';
import { makeStroke, style } from '@/test/ink/fixtures';

const POLYLINE: ShapeFit = { kind: SHAPE_KIND.polyline, params: [100, 400, 250, 300, 420, 360] };
const LINE: ShapeFit = { kind: SHAPE_KIND.line, params: [160, 480, 420, 480] };
const RECTANGLE: ShapeFit = { kind: SHAPE_KIND.rectangle, params: [300, 300, 240, 130, 0.2] };

/** What `needsArrowKit` reads of a stroke drawn with `tool` in line style `ls`, with fit `shape` (none: freehand). */
function probe(
  tool: ToolCode,
  ls: LineStyle,
  shape?: ShapeFit,
): Pick<StrokeData, 'tool' | 'style' | 'shape'> {
  const st = withLineStyle(style({ width: 2 }), ls);
  return shape === undefined ? { tool, style: st } : { tool, style: st, shape };
}

/** A snapped dashed or dotted arrow with both heads, as the editor commits one. */
function arrow(ls: LineStyle): StrokeData {
  const raw = makeStroke({
    tool: TOOL.ballpoint,
    style: withLineStyle(style({ width: 2.5 }), ls),
    x: [160, 290, 420],
    y: [480, 480, 480],
    pressure: [0.5, 0.5, 0.5],
  });
  const s = shapeSamples(withArrowheads(LINE, { start: true, end: true }, 2.5), raw);
  if (s === null) throw new Error('invalid fit');
  return s;
}

describe('needsArrowKit (C6b T14m)', () => {
  it('is true for a dashed or dotted polyline drawn with a tool C6 dashes', () => {
    expect(needsArrowKit(probe(TOOL.ballpoint, 'dashed', POLYLINE))).toBe(true);
    expect(needsArrowKit(probe(TOOL.ballpoint, 'dotted', POLYLINE))).toBe(true);
    expect(needsArrowKit(probe(TOOL.fineliner, 'dashed', POLYLINE))).toBe(true);
    expect(needsArrowKit(probe(TOOL.fineliner, 'dotted', POLYLINE))).toBe(true);
  });

  it('is false for a solid polyline, a tool C6 does not dash, a line, a closed shape and freehand ink', () => {
    expect(needsArrowKit(probe(TOOL.ballpoint, 'solid', POLYLINE))).toBe(false);
    for (const tool of [TOOL.fountain, TOOL.highlighter, TOOL.pencil]) {
      expect(needsArrowKit(probe(tool, 'dashed', POLYLINE)), String(tool)).toBe(false);
    }
    expect(needsArrowKit(probe(TOOL.ballpoint, 'dashed', LINE))).toBe(false);
    expect(needsArrowKit(probe(TOOL.fineliner, 'dotted', RECTANGLE))).toBe(false);
    expect(needsArrowKit(probe(TOOL.ballpoint, 'dashed'))).toBe(false);
  });
});

describe('before and after the arrow kit loads (C6b T14m)', () => {
  it('draws the heads dashed until the kit loads, then whole; the stroke itself never changes', async () => {
    expect(arrowKit()).toBeNull();
    for (const ls of ['dashed', 'dotted'] as const) {
      const s = arrow(ls);
      expect(needsArrowKit(s)).toBe(true);
      expect(styledOutline(s)).toEqual(dashOutline(s));
    }
    const kit = await loadArrowKit();
    expect(kit).not.toBeNull();
    for (const ls of ['dashed', 'dotted'] as const) {
      const s = arrow(ls);
      // The stroke's own bytes (tool, style with its line style bits, fit and samples) and its fit, before drawing.
      const bytes = encodeStroke(s);
      const params = [...(s.shape?.params ?? [])];
      const whole = styledOutline(s);
      expect(whole.contours.length).toBeLessThan(dashOutline(s).contours.length);
      expect(encodeStroke(s)).toEqual(bytes);
      expect(s.shape?.params).toEqual(params);
    }
  });
});
