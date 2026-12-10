/**
 * Solid heads on dashed and dotted arrows (C6b T14m). An arrow is a polyline whose heads are its first and last five
 * vertices (C3, `shapes/arrow.ts`). A dashed or dotted arrow draws each head whole, as the dash geometry's
 * `styledOutline` reads the heads from the arrow kit (`arrowHeadRanges`). Until the arrow kit loads, such a stroke
 * draws its heads dashed, so every renderer that keeps or ships what it draws waits for the kit first (library
 * thumbnails, the thumbnail worker, the export worker), and the editor's caches redraw these strokes once the kit
 * lands (`path2dCache.ts`, `tiles.ts`, `replay.ts`). Only the drawing changes: the stroke's line style bits and its
 * fit stay as they are in the model and in the saved bytes.
 *
 * Pure and light (it stays in the editor chunk): imports the line style keys and the types only, never the arrow or
 * dash geometry.
 */
import { lineStyleOf } from './lineStyle';
import { SHAPE_KIND, type StrokeData } from './types';

/**
 * True for a dashed or dotted polyline: the strokes that can carry arrow heads, whose heads draw whole only once the
 * arrow kit (`loadArrowKit`) has loaded. A line has no heads, and a solid stroke draws its heads in its outline.
 */
export function needsArrowKit(stroke: Pick<StrokeData, 'tool' | 'style' | 'shape'>): boolean {
  return stroke.shape?.kind === SHAPE_KIND.polyline && lineStyleOf(stroke) !== 'solid';
}
