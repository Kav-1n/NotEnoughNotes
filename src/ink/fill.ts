/**
 * Closed-shape fill (C6 item 2; ADR-0002 §6 and ADR-0003 §3 as amended). Pure: a snapped triangle, rectangle,
 * ellipse or polygon drawn with the ballpoint, fountain pen, fineliner or pencil may carry flag bit 7 (`filled`),
 * and readers paint a translucent wash of the stroke's own ink colour inside the fit's outline, under the
 * highlighter composite of the paper tone, at `SHAPE_FILL_ALPHA` times the colour's alpha. Freehand strokes,
 * open kinds and other tools never draw a fill, even with the bit set (a later freehand fill takes a new bit).
 */
import type { Point } from '@/lib/pure/geometry';
import { highlighterComposite, splitInkHex, type HighlighterCompositeSpec, type PaperMode } from './color';
import { shapeVertices } from './shapes';
import { SHAPE_KIND, TOOL, type StrokeData, type StrokeStyle } from './types';

/** The fill's opacity before the colour's own alpha (`03-tool-options.md` §2.5). */
export const SHAPE_FILL_ALPHA = 0.18;

/** True for a stroke whose fit is a closed kind (3–6) drawn with tool 1, 2, 3 or 5. */
export function canFill(stroke: Pick<StrokeData, 'tool' | 'shape'>): boolean {
  const kind = stroke.shape?.kind;
  if (kind === undefined || kind < SHAPE_KIND.triangle || kind > SHAPE_KIND.polygon) {
    return false;
  }
  const t = stroke.tool;
  return (
    t === TOOL.ballpoint || t === TOOL.fountain || t === TOOL.fineliner || t === TOOL.pencil
  );
}

/** True when the stroke draws a fill: its `filled` bit is set and it `canFill`. */
export function isFilled(stroke: Pick<StrokeData, 'tool' | 'shape' | 'style'>): boolean {
  return stroke.style.filled === true && canFill(stroke);
}

/**
 * The polygon a filled stroke paints (page pt): the fit's closed `shapeVertices`, first vertex repeated at the end.
 * `null` when the stroke does not draw a fill or its fit is invalid.
 */
export function fillPolygon(stroke: Pick<StrokeData, 'tool' | 'shape' | 'style'>): Point[] | null {
  if (!isFilled(stroke) || stroke.shape === undefined) {
    return null;
  }
  const vs = shapeVertices(stroke.shape);
  return vs.length >= 4 ? vs : null;
}

/**
 * The fill's composite on a paper tone: the highlighter's blend (`multiply` on light paper, `screen` on dark) at
 * `SHAPE_FILL_ALPHA` times the alpha of `color` (`#RRGGBB` or `#RRGGBBAA`; omitted or malformed counts as opaque).
 */
export function fillComposite(tone: PaperMode, color?: string): HighlighterCompositeSpec {
  let alpha = 1;
  if (color !== undefined) {
    try {
      const a = splitInkHex(color).alpha;
      if (a !== '') alpha = parseInt(a, 16) / 255;
    } catch {
      alpha = 1;
    }
  }
  return { blend: highlighterComposite(tone).blend, alpha: SHAPE_FILL_ALPHA * alpha };
}

/** `style` with the fill on (`filled: true`) or off (the key omitted, for `exactOptionalPropertyTypes`). */
export function withFill(style: StrokeStyle, on: boolean): StrokeStyle {
  if (on) {
    return style.filled === true ? style : { ...style, filled: true };
  }
  if (!('filled' in style)) {
    return style;
  }
  const { filled: _filled, ...rest } = style;
  return rest;
}
