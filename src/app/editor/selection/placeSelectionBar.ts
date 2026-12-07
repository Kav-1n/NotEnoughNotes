/** Pure placement of the selection action bar (B3s item 7). All values in client px; provisional geometry. */
export interface BarRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export const BAR_GAP = 14;
export const BAR_FLIP_BELOW_WITHIN = 136;
export const BAR_EDGE_MIN = 20;
export const BAR_BOTTOM_MIN = 24;
export const BAR_MAX_WIDTH = 460;
export const BAR_HEIGHT = 52;
export const BAR_HEIGHT_COMPACT = 48;

export interface BarPlacement {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly below: boolean;
}

export function placeSelectionBar(
  box: BarRect,
  viewport: { readonly w: number; readonly h: number },
  compact: boolean,
  contentWidth: number = BAR_MAX_WIDTH,
): BarPlacement {
  const height = compact ? BAR_HEIGHT_COMPACT : BAR_HEIGHT;
  const maxWidth = Math.max(0, Math.min(BAR_MAX_WIDTH, viewport.w - 2 * BAR_EDGE_MIN));
  const width = Math.min(maxWidth, Math.max(0, contentWidth));
  const below = box.y < BAR_FLIP_BELOW_WITHIN;
  const rawTop = below ? box.y + box.h + BAR_GAP : box.y - BAR_GAP - height;
  const maxTop = Math.max(BAR_EDGE_MIN, viewport.h - BAR_BOTTOM_MIN - height);
  const top = Math.min(Math.max(rawTop, BAR_EDGE_MIN), maxTop);
  const rawLeft = box.x + box.w / 2 - width / 2;
  const maxLeft = Math.max(BAR_EDGE_MIN, viewport.w - BAR_EDGE_MIN - width);
  const left = Math.min(Math.max(rawLeft, BAR_EDGE_MIN), maxLeft);
  return { left, top, width, height, below };
}
