/**
 * Pure Study Tape reveal/hide helpers (INK-7; B3x items 4, 8; B1p `TAPE_REVEALED_ALPHA`, `isTapeRevealed`).
 *
 * Reveal state is stored solely in the colour alpha of a tool-6 stroke:
 * - covered: `#RRGGBBFF`
 * - revealed: `#RRGGBB` + `TAPE_REVEALED_ALPHA` (`4D`)
 */
import {
  canRender,
  decodeStroke,
  encodeStroke,
  isTapeRevealed,
  TAPE_REVEALED_ALPHA,
  TOOL,
  type StrokeData,
} from '@/ink';
import type { PageAccessor } from '@/model';

/** Returns `#RRGGBBFF` (opaque covered tape colour) for any valid `#RRGGBB` or `#RRGGBBAA` hex. */
export function toCoveredColor(color: string): string {
  return `${color.slice(0, 7).toUpperCase()}FF`;
}

/** Returns `#RRGGBB4D` (revealed tape colour) for any valid `#RRGGBB` or `#RRGGBBAA` hex. */
export function toRevealedColor(color: string): string {
  return `${color.slice(0, 7).toUpperCase()}${TAPE_REVEALED_ALPHA}`;
}

/** Returns the opposite reveal-state colour for a tool-6 stroke. */
export function toggledTapeColor(stroke: StrokeData): string {
  return isTapeRevealed(stroke)
    ? toCoveredColor(stroke.style.color)
    : toRevealedColor(stroke.style.color);
}

/** Returns a copy of `stroke` with its colour alpha set to covered (`false`) or revealed (`true`). */
export function withTapeRevealed(stroke: StrokeData, revealed: boolean): StrokeData {
  return {
    ...stroke,
    style: {
      ...stroke.style,
      color: revealed ? toRevealedColor(stroke.style.color) : toCoveredColor(stroke.style.color),
    },
  };
}

/** Toggles one tool-6 stroke on `page` in place (same id); ignores non-tape or undecodable strokes (D3). */
export function toggleTapeOnPage(
  page: PageAccessor,
  strokeId: string,
): { readonly toggled: boolean; readonly revealed: boolean } {
  const bytes = page.stroke(strokeId);
  if (bytes === null) return { toggled: false, revealed: false };
  const decoded = decodeStroke(bytes);
  if (!decoded.ok || !canRender(decoded.stroke) || decoded.stroke.tool !== TOOL.tape) {
    return { toggled: false, revealed: false };
  }
  const nextRevealed = !isTapeRevealed(decoded.stroke);
  const updated = withTapeRevealed(decoded.stroke, nextRevealed);
  page.setStroke(strokeId, encodeStroke(updated), 'local');
  return { toggled: true, revealed: nextRevealed };
}

/** Sets every tool-6 stroke on `page` to `revealed`; returns how many strokes changed. */
export function setAllTapeRevealed(page: PageAccessor, revealed: boolean): number {
  let changed = 0;
  for (const id of page.strokeIds()) {
    const bytes = page.stroke(id);
    if (bytes === null) continue;
    const decoded = decodeStroke(bytes);
    if (!decoded.ok || !canRender(decoded.stroke) || decoded.stroke.tool !== TOOL.tape) continue;
    if (isTapeRevealed(decoded.stroke) === revealed) continue;
    page.setStroke(id, encodeStroke(withTapeRevealed(decoded.stroke, revealed)), 'local');
    changed += 1;
  }
  return changed;
}

/** True when `page` has at least one valid tool-6 stroke in the given reveal state. */
export function pageHasTapeInState(page: PageAccessor, revealed: boolean): boolean {
  for (const id of page.strokeIds()) {
    const bytes = page.stroke(id);
    if (bytes === null) continue;
    const decoded = decodeStroke(bytes);
    if (!decoded.ok || !canRender(decoded.stroke) || decoded.stroke.tool !== TOOL.tape) continue;
    if (isTapeRevealed(decoded.stroke) === revealed) return true;
  }
  return false;
}
