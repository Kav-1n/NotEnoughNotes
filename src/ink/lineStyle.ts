/**
 * Line style keys (C6 items 6 and 7; ADR-0002 §7 as amended). Pure and light: the editor chunk keeps these helpers,
 * while the dash geometry (`dash.ts`) loads in its own chunk through `dashKit.ts`. A ballpoint or fineliner stroke
 * whose style has `dashed` (or flag bit 8, `dotted`, which wins) draws dashed or dotted; every other tool draws solid.
 */
import { TOOL, type StrokeData, type StrokeStyle, type ToolCode } from './types';

/** How a line draws. */
export type LineStyle = 'solid' | 'dashed' | 'dotted';

/**
 * The dash pattern, in pt of the style width `w` (C6 ruling 5): a visible dash of `max(4w, 4)` (round caps
 * included), a visible gap of `max(2w, 2.5)`, a dot pitch (centre to centre) of `max(2w, w + 2)`; round caps and
 * round dots.
 */
export const DASH_CONFIG = Object.freeze({
  dashPerWidth: 4,
  dashMin: 4,
  gapPerWidth: 2,
  gapMin: 2.5,
  dotPitchPerWidth: 2,
  dotPitchPlus: 2,
  cap: 'round',
  dot: 'round',
} as const);

/** True for the tools that draw dashed and dotted lines: the ballpoint and the fineliner. */
export function isDashable(tool: ToolCode): boolean {
  return tool === TOOL.ballpoint || tool === TOOL.fineliner;
}

/** The line style a stroke draws: dotted wins over dashed, and tools other than 1 and 3 always draw solid. */
export function lineStyleOf(stroke: Pick<StrokeData, 'tool' | 'style'>): LineStyle {
  if (!isDashable(stroke.tool)) {
    return 'solid';
  }
  if (stroke.style.dotted === true) {
    return 'dotted';
  }
  return stroke.style.dashed ? 'dashed' : 'solid';
}

/** `style` drawing `lineStyle`: at most one of `dashed` and `dotted` is set; `dotted` is omitted unless true. */
export function withLineStyle(style: StrokeStyle, lineStyle: LineStyle): StrokeStyle {
  const dashed = lineStyle === 'dashed';
  const dotted = lineStyle === 'dotted';
  if (
    style.dashed === dashed &&
    (style.dotted === true) === dotted &&
    (dotted || !('dotted' in style))
  ) {
    return style;
  }
  const { dotted: _dotted, ...rest } = style;
  return dotted ? { ...rest, dashed: false, dotted: true } : { ...rest, dashed };
}
