/**
 * Pure model of the selection action bar (B3s item 6 and 7; B3s-fix rulings 5, 13 and 15): which palette a selection
 * gets, the swatch names and colour tokens, the width Stepper's index over the pen quick widths, the Size Stepper's
 * step, the selection key that resets the bar's popups, which controls move into More on a narrow window (C6b T14p)
 * and which edges of the More menu hide rows (C6b T14o).
 */
import { SIZE_PX, SPACE_PX } from '@/design/tokens';
import type { SelectionSnapshot } from '@/engine';
import { QUICK_WIDTHS_PT } from '@/engine/selection/constants';
import { HIGHLIGHTER_PALETTE, PEN_PALETTE, type PenSwatch } from '@/ink';
import type { StringKeyWithoutParams } from '@/ui/strings';
import { BAR_MAX_WIDTH } from './placeSelectionBar';

/** One recolour swatch: what the bar draws and what it sends. */
export interface BarSwatch {
  readonly id: string;
  /** Sent to `selection.recolor` (the light-paper value; the renderer adapts it to the paper). */
  readonly value: string;
  /** The dot's colour, a design token (`--ink-*` or `--hl-*`). */
  readonly token: string;
  readonly labelKey: StringKeyWithoutParams;
}

/** The colour names of `PEN_PALETTE` (03-tool-options §2.1). */
export const PEN_SWATCH_LABELS: Readonly<Record<string, StringKeyWithoutParams>> = {
  obsidian: 'color.obsidian',
  graphite: 'color.graphite',
  lavender: 'color.lavender',
  indigo: 'color.indigo',
  cobalt: 'color.cobalt',
  teal: 'color.teal',
  forest: 'color.forest',
  ochre: 'color.ochre',
  sienna: 'color.sienna',
  crimson: 'color.crimson',
  plum: 'color.plum',
  espresso: 'color.espresso',
};

/** The colour names of `HIGHLIGHTER_PALETTE` (03-tool-options §2.2). */
export const HIGHLIGHTER_SWATCH_LABELS: Readonly<Record<string, StringKeyWithoutParams>> = {
  yellow: 'color.highlighterYellow',
  lavender: 'color.highlighterLavender',
  mint: 'color.mint',
  sky: 'color.sky',
  peach: 'color.peach',
  rose: 'color.rose',
};

function swatches(
  palette: readonly PenSwatch[],
  labels: Readonly<Record<string, StringKeyWithoutParams>>,
  tokenPrefix: '--ink-' | '--hl-',
): readonly BarSwatch[] {
  const out: BarSwatch[] = [];
  for (const sw of palette) {
    const labelKey = labels[sw.id];
    // A swatch with no name is never drawn (a colour is never announced as raw hex); a unit test keeps the maps whole.
    if (labelKey !== undefined) {
      out.push({ id: sw.id, value: sw.light, token: `var(${tokenPrefix}${sw.id})`, labelKey });
    }
  }
  return out;
}

const PEN_SWATCHES = swatches(PEN_PALETTE, PEN_SWATCH_LABELS, '--ink-');
const HIGHLIGHTER_SWATCHES = swatches(HIGHLIGHTER_PALETTE, HIGHLIGHTER_SWATCH_LABELS, '--hl-');

/** The recolour palette for a selection: the highlighter palette when every selected stroke is a highlighter. */
export function paletteFor(snap: Pick<SelectionSnapshot, 'highlighterOnly'>): readonly BarSwatch[] {
  return snap.highlighterOnly ? HIGHLIGHTER_SWATCHES : PEN_SWATCHES;
}

/**
 * The swatch matching the selection's ink (`inkColor`, `#rrggbb`), compared without the value's alpha and case; null
 * when the strokes differ or the colour is not on the palette (B3s-fix2 ruling 3).
 */
export function inkSwatchFor(
  palette: readonly BarSwatch[],
  inkColor: string | null,
): BarSwatch | null {
  if (inkColor === null) return null;
  const ink = inkColor.slice(0, 7).toLowerCase();
  return palette.find((sw) => sw.value.slice(0, 7).toLowerCase() === ink) ?? null;
}

/**
 * The Stroke width Stepper (in the recolour row) shows only when a pen stroke is selected (B3s-fix ruling 5;
 * B3s-fix2 ruling 1): highlighters and tape keep their own widths.
 */
export function showsWidthStepper(
  actions: { get: (id: string) => unknown },
  snap: Pick<SelectionSnapshot, 'hasPen' | 'penWidth'>,
): boolean {
  return snap.hasPen && snap.penWidth !== null && actions.get('selection.reweight') !== undefined;
}

/** The index of the quick width nearest `width` (pt); a tie goes to the thinner width. */
export function nearestQuickWidthIndex(
  width: number,
  widths: readonly number[] = QUICK_WIDTHS_PT,
): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  widths.forEach((w, i) => {
    const distance = Math.abs(w - width);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  return best;
}

/** The quick width (pt) at `index`, clamped into the list. */
export function quickWidthAt(index: number, widths: readonly number[] = QUICK_WIDTHS_PT): number {
  const i = Math.min(Math.max(Math.round(index), 0), widths.length - 1);
  return widths[i] ?? 0;
}

/**
 * The Size Stepper shows the size relative to when More opened (100%) and steps by `SIZE_STEP_PCT`; each step scales
 * the selection by `next / prev`, which `selection.scale` takes as a percent.
 */
export function sizeStepPercent(prev: number, next: number): number {
  return prev > 0 ? (next * 100) / prev : 100;
}

/** Every selected object is an image (Crop and the z-order rows show only then). */
export function imagesOnly(snap: Pick<SelectionSnapshot, 'hasInk' | 'kinds'>): boolean {
  return !snap.hasInk && snap.kinds.length > 0 && snap.kinds.every((k) => k === 'image');
}

/** Identifies the selected set; the bar's popups close when it changes. */
export function selectionKey(
  snap: Pick<SelectionSnapshot, 'pageId' | 'strokeIds' | 'itemIds'>,
): string {
  return `${snap.pageId ?? ''}|${snap.strokeIds.join(',')}|${snap.itemIds.join(',')}`;
}

/** Phases in which a pointer gesture is under way: the bar fades out of the way (B3s-fix ruling 7). */
export function barFaded(snap: Pick<SelectionSnapshot, 'phase'>): boolean {
  return snap.phase === 'lasso' || snap.phase === 'transform' || snap.phase === 'shape';
}

/** The Move to page picker starts on the next page, or the previous one from the last page (1-based numbers). */
export function defaultTargetPage(ownPageNo: number, total: number): number {
  return ownPageNo < total ? ownPageNo + 1 : Math.max(1, ownPageNo - 1);
}

// region C6b
/** The bar's controls that move to the top of More while the bar does not fit, in this order (C6b T14p ruling). */
export const BAR_OVERFLOW_ORDER = ['saveElement', 'edit.duplicate'] as const;
export type BarOverflowId = (typeof BAR_OVERFLOW_ORDER)[number];

/** The width (px) of `count` 44 pt controls in a row with the bar's 2 pt gaps (`--space-0-5`). */
export function barControlsWidth(count: number): number {
  return count > 0 ? count * SIZE_PX.touchMin + (count - 1) * SPACE_PX['0.5'] : 0;
}

/**
 * The room (px) for the bar's controls at its widest: min(460, window − 2 × 20) (components.md D2.1), less the inline
 * padding (2 pt compact, 4 pt otherwise) and the border (`border`: 1 pt, 2 pt with Increase Contrast) at each end.
 * The compact bar (under 507 pt) hides its dividers and the Convert label, so its controls are 44 pt squares and
 * `barControlsWidth` is its whole content; from 507 pt the room (450 pt) clears the full bar (385 pt measured, C6b).
 */
export function barControlsRoom(viewportWidth: number, compact: boolean, border: number): number {
  const width = Math.min(BAR_MAX_WIDTH, viewportWidth - 2 * SIZE_PX.edgeBand);
  return width - 2 * ((compact ? SPACE_PX['0.5'] : SPACE_PX['1']) + border);
}

/**
 * The controls that move from the bar to the top of More so the rest fit `room` (C6b T14p): none while every control
 * fits, else Save as Element, then Duplicate, each only when the bar shows it. `controls` are the bar's controls before
 * More, by their roving keys; More counts once it shows (`hasMore`, or anything moved into it). No control shrinks.
 */
export function barOverflow(
  controls: readonly string[],
  hasMore: boolean,
  room: number,
): BarOverflowId[] {
  const moved: BarOverflowId[] = [];
  const count = (): number =>
    controls.length - moved.length + (hasMore || moved.length > 0 ? 1 : 0);
  for (const id of BAR_OVERFLOW_ORDER) {
    if (barControlsWidth(count()) <= room) break;
    if (controls.includes(id)) moved.push(id);
  }
  return moved;
}

/** The edges of a vertical scroller that hide content, which the More menu fades (C6b T14o; the swatches' D2.2). */
export type EdgeFade = '' | 'top' | 'bottom' | 'both';

/** Which edges hide content, from the scroller's `scrollTop`, `clientHeight` and `scrollHeight` (1 px slack). */
export function verticalFade(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
): EdgeFade {
  const top = scrollTop > 1;
  const bottom = scrollTop + clientHeight < scrollHeight - 1;
  if (top && bottom) return 'both';
  if (top) return 'top';
  return bottom ? 'bottom' : '';
}
// endregion C6b

/**
 * Roving focus in a horizontal row (WAI-ARIA toolbar pattern): the index to focus after `key`, or `null` when the key
 * does not move focus. The arrows wrap and follow the reading direction; Home and End jump to the ends.
 */
export function nextRovingIndex(
  count: number,
  index: number,
  key: string,
  rtl = false,
): number | null {
  if (count <= 0) return null;
  const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
  const back = rtl ? 'ArrowRight' : 'ArrowLeft';
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === forward) return index < 0 ? 0 : (index + 1) % count;
  if (key === back) return index < 0 ? count - 1 : (index - 1 + count) % count;
  return null;
}
