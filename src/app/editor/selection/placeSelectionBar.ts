/**
 * Pure placement of the selection action bar and its satellites (the recolour row, the More menu); B3s item 7 and
 * B3s-fix ruling 7. All values are client px (1 CSS px = 1 pt).
 *
 * The bar never covers a drawn handle's 44 × 44 hit zone:
 * - above the box, its bottom edge sits at the rotate pill's top − 14 pt and never inside the engine's rotate hit
 *   zone. The drawn 26 pt pill (04 §1.1) is centred on that zone, `ROTATE_HANDLE_OFFSET_PX` above the box, so what
 *   the user sees is where the engine hits; the stem fills the rest (16 pt once the offset is 04 §1.1's 29 pt);
 * - below the box, its top edge sits 22 pt under the box, outside the bottom handles' zones;
 * - with no handles drawn (read-only), it sits 14 pt from the box either way (04 §1).
 * When neither side fits inside the safe area (a box taller than the window), the bar goes inside the box just above
 * the bottom handles' zones; only when that fails too is it clamped over the box.
 */
import { SIZE_PX, SPACE_PX } from '@/design/tokens';
import { HANDLE_ZONE_PT, ROTATE_HANDLE_OFFSET_PX } from '@/engine/selection/transform';

export interface BarRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Size {
  readonly w: number;
  readonly h: number;
}

/** The rotate pill's height (04 §1.1). Its centre is the engine's rotate zone centre. */
export const ROTATE_PILL_PT = 26;
/** The stem from the box's top edge to the pill's bottom edge (04 §1.1 draws 16 pt). */
export const ROTATE_STEM_PX: number = ROTATE_HANDLE_OFFSET_PX - ROTATE_PILL_PT / 2;
/** Bar to box, or bar to rotate pill, gap (04 §1). */
export const BAR_GAP = 14;
/** With handles: from the box's top edge up to the bar's bottom edge (pill top − 14, clear of the rotate zone). */
export const BAR_ABOVE_OFFSET: number =
  ROTATE_HANDLE_OFFSET_PX + Math.max(ROTATE_PILL_PT / 2 + BAR_GAP, HANDLE_ZONE_PT / 2);
/** With handles: from the box's bottom edge down to the bar's top edge (outside the bottom handles' zones). */
export const BAR_BELOW_OFFSET = HANDLE_ZONE_PT / 2;
/** 04 §1: the bar flips below when the box's top edge is within 136 pt of the viewport top (with the 14 pt gap). */
export const BAR_FLIP_BELOW_WITHIN = 136;
export const BAR_EDGE_MIN: number = SIZE_PX.edgeBand;
export const BAR_BOTTOM_MIN: number = SIZE_PX.bottomSafeMin;
export const BAR_MAX_WIDTH = 460;
export const BAR_HEIGHT: number = SIZE_PX.toolbarHeight;
export const BAR_HEIGHT_COMPACT: number = SIZE_PX.toolbarHeightCompact;
/** Bar to satellite gap: `space.2`, the popover anchor gap (components.md §2.1). */
export const SATELLITE_GAP: number = SPACE_PX['2'];
/**
 * When a satellite fits on neither side, it stays on its preferred side (away from the box) while the room there shows
 * at least this share of it; below that share, a capped satellite is too short to use and it takes the roomier side.
 */
export const SATELLITE_MIN_SHOWN = 0.5;

export interface BarPlacement {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** The bar sits under the box; satellites then open below the bar, away from the box. */
  readonly below: boolean;
}

export interface BarOptions {
  /** Handles are drawn (false in read-only), so the bar keeps clear of their hit zones. Default `true`. */
  readonly handles?: boolean | undefined;
  /** The bar's laid-out height when taller than the toolbar height (a wrapped Move here prompt). */
  readonly height?: number | undefined;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}

/** True when the two rectangles overlap by more than a shared edge. */
export function rectsIntersect(a: BarRect, b: BarRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * The 44 × 44 hit zones of the drawn handles (client px): the 8 box handles and the rotate pill, which is drawn
 * centred on the engine's rotate zone (`hitHandle` centres it `ROTATE_HANDLE_OFFSET_PX` above the box).
 */
export function handleZones(box: BarRect): BarRect[] {
  const half = HANDLE_ZONE_PT / 2;
  const zone = (cx: number, cy: number): BarRect => ({
    x: cx - half,
    y: cy - half,
    w: HANDLE_ZONE_PT,
    h: HANDLE_ZONE_PT,
  });
  const cx = box.x + box.w / 2;
  const zones = [zone(cx, box.y - ROTATE_HANDLE_OFFSET_PX)];
  for (const fx of [0, 0.5, 1]) {
    for (const fy of [0, 0.5, 1]) {
      if (fx !== 0.5 || fy !== 0.5) zones.push(zone(box.x + fx * box.w, box.y + fy * box.h));
    }
  }
  return zones;
}

export function placeSelectionBar(
  box: BarRect,
  viewport: Size,
  compact: boolean,
  contentWidth: number = BAR_MAX_WIDTH,
  opts: BarOptions = {},
): BarPlacement {
  const handles = opts.handles ?? true;
  const height = Math.max(compact ? BAR_HEIGHT_COMPACT : BAR_HEIGHT, opts.height ?? 0);
  const maxWidth = Math.max(0, Math.min(BAR_MAX_WIDTH, viewport.w - 2 * BAR_EDGE_MIN));
  const width = Math.min(maxWidth, Math.max(0, contentWidth));
  const left = clamp(
    box.x + box.w / 2 - width / 2,
    BAR_EDGE_MIN,
    viewport.w - BAR_EDGE_MIN - width,
  );
  const minTop = BAR_EDGE_MIN;
  const maxTop = Math.max(minTop, viewport.h - BAR_BOTTOM_MIN - height);
  const aboveOffset = handles ? BAR_ABOVE_OFFSET : BAR_GAP;
  const belowOffset = handles ? BAR_BELOW_OFFSET : BAR_GAP;
  const aboveTop = box.y - aboveOffset - height;
  const belowTop = box.y + box.h + belowOffset;
  // 04 §1's 136 pt assumes the 14 pt gap. The rotate pill moves the bar up, so the threshold moves down by the same
  // amount: at the flip point the bar's top edge is where 04 §1 puts it, clear of the top chrome.
  const preferBelow = box.y < BAR_FLIP_BELOW_WITHIN + aboveOffset - BAR_GAP;
  const zones = handles ? handleZones(box) : [];
  const usable = (top: number): boolean =>
    top >= minTop &&
    top <= maxTop &&
    !zones.some((z) => rectsIntersect({ x: left, y: top, w: width, h: height }, z));
  const sides = preferBelow ? [belowTop, aboveTop] : [aboveTop, belowTop];
  for (const top of sides) {
    if (usable(top)) return { left, top, width, height, below: top === belowTop };
  }
  if (handles) {
    const inside = box.y + box.h - BAR_BELOW_OFFSET - BAR_GAP - height;
    if (usable(inside)) return { left, top: inside, width, height, below: false };
  }
  const top = clamp(preferBelow ? belowTop : aboveTop, minTop, maxTop);
  return { left, top, width, height, below: preferBelow };
}

export interface SatellitePlacement {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  /** The satellite opened above its anchor. */
  readonly above: boolean;
  /** The room on that side: a taller satellite is capped to it and scrolls (the More menu). */
  readonly maxHeight: number;
}

/**
 * Places a satellite of `size` next to `anchor` (the bar): on the `preferAbove` side (away from the box) when it fits
 * in the safe area, else on the other side. When it fits on neither, it stays on the preferred side while the room
 * there shows at least `SATELLITE_MIN_SHOWN` of it, so the selection stays visible for live previews (the page remains
 * visible: components.md §2.1), else it takes the roomier side. `maxHeight` caps it to the room on its side, where it
 * scrolls, so it never covers its anchor. `align` lines it up with the anchor: `center`, `start` (left edges, so it
 * extends right) or `end` (right edges, so it extends left).
 */
export function placeBeside(
  anchor: BarRect,
  size: Size,
  viewport: Size,
  preferAbove: boolean,
  align: 'center' | 'start' | 'end' = 'center',
): SatellitePlacement {
  const width = Math.min(Math.max(0, size.w), Math.max(0, viewport.w - 2 * BAR_EDGE_MIN));
  const rawLeft =
    align === 'start'
      ? anchor.x
      : align === 'end'
        ? anchor.x + anchor.w - width
        : anchor.x + anchor.w / 2 - width / 2;
  const left = clamp(rawLeft, BAR_EDGE_MIN, viewport.w - BAR_EDGE_MIN - width);
  const minTop = BAR_EDGE_MIN;
  const maxBottom = Math.max(minTop, viewport.h - BAR_BOTTOM_MIN);
  // Above, the satellite's bottom edge is the gap above the anchor; below, its top edge is the gap under it.
  const aboveBottom = Math.min(anchor.y - SATELLITE_GAP, maxBottom);
  const belowTop = Math.max(anchor.y + anchor.h + SATELLITE_GAP, minTop);
  const roomAbove = Math.max(0, aboveBottom - minTop);
  const roomBelow = Math.max(0, maxBottom - belowTop);
  const fitsAbove = size.h <= roomAbove;
  const fitsBelow = size.h <= roomBelow;
  const roomPreferred = preferAbove ? roomAbove : roomBelow;
  let above: boolean;
  if (preferAbove ? fitsAbove : fitsBelow) above = preferAbove;
  else if (preferAbove ? fitsBelow : fitsAbove) above = !preferAbove;
  else if (roomPreferred >= size.h * SATELLITE_MIN_SHOWN) above = preferAbove;
  else above = roomAbove >= roomBelow;
  const maxHeight = above ? roomAbove : roomBelow;
  const height = Math.min(Math.max(0, size.h), maxHeight);
  const top = clamp(above ? aboveBottom - height : belowTop, minTop, maxBottom - height);
  return { left, top, width, above, maxHeight };
}

/**
 * Places a menu of `size` at a press `point` (the canvas context menu): it extends away from the writing hand (left of
 * the point for a right hand, right of it for a left hand) and down from the point, flipping up when there is no room
 * below, and stays inside the safe area.
 */
export function placeAtPoint(
  point: { readonly x: number; readonly y: number },
  size: Size,
  viewport: Size,
  hand: 'left' | 'right',
): { readonly left: number; readonly top: number } {
  const rawLeft = hand === 'right' ? point.x - size.w : point.x;
  const left = clamp(rawLeft, BAR_EDGE_MIN, viewport.w - BAR_EDGE_MIN - size.w);
  const maxTop = viewport.h - BAR_BOTTOM_MIN - size.h;
  const rawTop = point.y <= maxTop ? point.y : point.y - size.h;
  return { left, top: clamp(rawTop, BAR_EDGE_MIN, maxTop) };
}
