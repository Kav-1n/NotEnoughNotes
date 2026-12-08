/**
 * Pure Study Tape eraser shield (INK-7; B3x item 6).
 *
 * Removes from the eraser's candidate list every non-tape stroke that is older (earlier in page
 * stroke order, ADR-0003 §2) than a covered Study Tape strip whose body contains an eraser
 * contact point, so hidden ink underneath a covered strip is never erased.
 * The tape strip itself remains erasable; revealed strips shield nothing.
 */
import {
  canRender,
  isTapeRevealed,
  outlineStroke,
  strokeTouches,
  TOOL,
  type Point,
  type StrokeData,
} from '@/ink';

export interface OrderedStroke {
  readonly id: string;
  readonly stroke: StrokeData;
}

/**
 * Filters `candidateIds` so non-tape strokes older than any covered tape strip containing an
 * eraser contact point are removed. Tape candidates and newer strokes are always kept.
 */
export function tapeShield(
  strokes: readonly OrderedStroke[],
  candidateIds: readonly string[],
  eraserPath: readonly Point[],
  radius: number,
): string[] {
  if (
    candidateIds.length === 0 ||
    eraserPath.length === 0 ||
    !Number.isFinite(radius) ||
    radius < 0
  ) {
    return [...candidateIds];
  }

  let highestCoveredIndex = -1;
  const byId = new Map<string, { readonly index: number; readonly stroke: StrokeData }>();

  for (let i = 0; i < strokes.length; i++) {
    const entry = strokes[i];
    if (entry === undefined) continue;
    byId.set(entry.id, { index: i, stroke: entry.stroke });
    if (
      canRender(entry.stroke) &&
      entry.stroke.tool === TOOL.tape &&
      !isTapeRevealed(entry.stroke) &&
      strokeTouches(outlineStroke(entry.stroke), eraserPath, 0)
    ) {
      highestCoveredIndex = i;
    }
  }

  if (highestCoveredIndex < 0) {
    return [...candidateIds];
  }

  const out: string[] = [];
  for (const id of candidateIds) {
    const entry = byId.get(id);
    if (entry === undefined) {
      out.push(id);
      continue;
    }
    if (entry.stroke.tool === TOOL.tape || entry.index >= highestCoveredIndex) {
      out.push(id);
    }
  }
  return out;
}
