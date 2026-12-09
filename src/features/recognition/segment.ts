/**
 * Line segmentation (B10 item 10). `segmentLines` is pure and ignores input order: it sorts the strokes into one
 * canonical order first, so the same strokes always give the same lines. `lineHash` keys a line by its stroke ids.
 */
import { TOOL, type Rect, type StrokeData } from '@/ink';
import { sha256Hex } from '@/lib/sha256';
import {
  LINE_GAP_RATIO,
  LINE_OVERLAP_RATIO,
  MAX_STROKE_RATIO,
  MIN_STROKE_HEIGHT,
  SMALL_MARK_RATIO,
  SMALL_MARK_REACH,
} from './constants';

/** A stroke as segmentation sees it: its id and its page-space bounds. */
export interface SegmentStroke {
  readonly id: string;
  readonly bounds: Rect;
}

/** One handwritten line: its strokes left to right and their union bounds (page pt). */
export interface SegmentLine {
  readonly strokeIds: readonly string[];
  readonly bounds: Rect;
}

const WRITING_TOOLS: ReadonlySet<number> = new Set([
  TOOL.ballpoint,
  TOOL.fountain,
  TOOL.fineliner,
  TOOL.pencil,
]);

/** Writing strokes are pens and pencil without a shape fit (highlighter, tape and shapes are not writing). */
export function isWritingStroke(stroke: Pick<StrokeData, 'tool' | 'shape'>): boolean {
  return WRITING_TOOLS.has(stroke.tool) && stroke.shape === undefined;
}

function validRect(r: Rect): boolean {
  return (
    Number.isFinite(r.x) &&
    Number.isFinite(r.y) &&
    Number.isFinite(r.w) &&
    Number.isFinite(r.h) &&
    r.w >= 0 &&
    r.h >= 0
  );
}

function heightOf(r: Rect): number {
  return Math.max(r.h, MIN_STROKE_HEIGHT);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length === 0) return MIN_STROKE_HEIGHT;
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? MIN_STROKE_HEIGHT)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function compareStrokes(a: SegmentStroke, b: SegmentStroke): number {
  const ca = a.bounds.y + a.bounds.h / 2;
  const cb = b.bounds.y + b.bounds.h / 2;
  if (ca !== cb) return ca - cb;
  if (a.bounds.x !== b.bounds.x) return a.bounds.x - b.bounds.x;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function unionOf(strokes: readonly SegmentStroke[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { bounds } of strokes) {
    minX = Math.min(minX, bounds.x);
    minY = Math.min(minY, bounds.y);
    maxX = Math.max(maxX, bounds.x + bounds.w);
    maxY = Math.max(maxY, bounds.y + bounds.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

interface Band {
  readonly strokes: SegmentStroke[];
  /** Sum and count of the centres of the strokes that formed the band (small marks never move it). */
  centreSum: number;
  count: number;
}

/** Splits one band's strokes (left to right) where the horizontal gap exceeds `LINE_GAP_RATIO` medians. */
function splitAtGaps(strokes: readonly SegmentStroke[], gap: number): SegmentStroke[][] {
  const sorted = [...strokes].sort(
    (a, b) => a.bounds.x - b.bounds.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const parts: SegmentStroke[][] = [];
  let current: SegmentStroke[] = [];
  let right = -Infinity;
  for (const stroke of sorted) {
    if (current.length > 0 && stroke.bounds.x - right > gap) {
      parts.push(current);
      current = [];
      right = -Infinity;
    }
    current.push(stroke);
    right = Math.max(right, stroke.bounds.x + stroke.bounds.w);
  }
  if (current.length > 0) parts.push(current);
  return parts;
}

/**
 * Groups writing strokes into lines, top to bottom (then left to right). Strokes with invalid bounds, and strokes
 * taller than `MAX_STROKE_RATIO` medians, are skipped. Bands form from the regular strokes first; small marks (dots,
 * commas, accents: under `SMALL_MARK_RATIO` medians) then join the band whose centre is nearest within
 * `SMALL_MARK_REACH` medians, so an i-dot above its line never starts a line of its own. Thresholds: `constants.ts`.
 */
export function segmentLines(strokes: readonly SegmentStroke[]): SegmentLine[] {
  const valid = strokes.filter((s) => validRect(s.bounds));
  if (valid.length === 0) return [];
  const med = median(valid.map((s) => heightOf(s.bounds)));
  const kept = valid.filter((s) => s.bounds.h <= med * MAX_STROKE_RATIO).sort(compareStrokes);
  const regular = kept.filter((s) => s.bounds.h >= med * SMALL_MARK_RATIO);
  const small = kept.filter((s) => s.bounds.h < med * SMALL_MARK_RATIO);

  const bands: Band[] = [];
  const centreOf = (band: Band): number => band.centreSum / band.count;
  const addToBands = (stroke: SegmentStroke): void => {
    // Overlap uses at least `MIN_STROKE_HEIGHT` around the centre, so dots and dashes can share a band.
    const centre = stroke.bounds.y + stroke.bounds.h / 2;
    const half = heightOf(stroke.bounds) / 2;
    const top = centre - half;
    const bottom = centre + half;
    const need = LINE_OVERLAP_RATIO * Math.min(heightOf(stroke.bounds), med);
    let best: Band | null = null;
    let bestOverlap = -Infinity;
    for (const band of bands) {
      const bandCentre = centreOf(band);
      const overlap = Math.min(bottom, bandCentre + med / 2) - Math.max(top, bandCentre - med / 2);
      if (overlap >= need && overlap > bestOverlap) {
        best = band;
        bestOverlap = overlap;
      }
    }
    if (best === null) {
      bands.push({ strokes: [stroke], centreSum: centre, count: 1 });
    } else {
      best.strokes.push(stroke);
      best.centreSum += centre;
      best.count++;
    }
  };
  for (const stroke of regular) addToBands(stroke);

  // Small marks attach to the regular bands, which they never move; the rest form bands of their own.
  const regularBands = [...bands];
  const leftovers: SegmentStroke[] = [];
  for (const mark of small) {
    const centre = mark.bounds.y + mark.bounds.h / 2;
    let best: Band | null = null;
    let bestDistance = Infinity;
    for (const band of regularBands) {
      const distance = Math.abs(centre - centreOf(band));
      if (distance <= med * SMALL_MARK_REACH && distance < bestDistance) {
        best = band;
        bestDistance = distance;
      }
    }
    if (best === null) leftovers.push(mark);
    else best.strokes.push(mark);
  }
  for (const mark of leftovers) addToBands(mark);

  const lines: SegmentLine[] = [];
  for (const band of bands) {
    for (const part of splitAtGaps(band.strokes, med * LINE_GAP_RATIO)) {
      lines.push({ strokeIds: part.map((s) => s.id), bounds: unionOf(part) });
    }
  }
  return lines.sort(
    (a, b) =>
      a.bounds.y + a.bounds.h / 2 - (b.bounds.y + b.bounds.h / 2) ||
      a.bounds.x - b.bounds.x ||
      ((a.strokeIds[0] ?? '') < (b.strokeIds[0] ?? '') ? -1 : 1),
  );
}

/** The line's `derived` key: SHA-256 of its stroke ids, sorted and joined by `,` (order-free). */
export function lineHash(strokeIds: readonly string[]): Promise<string> {
  const joined = [...strokeIds].sort().join(',');
  return sha256Hex(new TextEncoder().encode(joined));
}
