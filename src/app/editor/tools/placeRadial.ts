/**
 * Pure radial quick palette placement (B3 item 14; 03-tool-options §3.1).
 *
 * 216×216 pt circular halo (radius 108 pt), clamped ≥ 20 pt from all four window edges and
 * outside the top-left 72×44 pt iPadOS window control zone.
 */
export const RADIAL_DIAMETER_PT = 216;
export const RADIAL_RADIUS_PT = RADIAL_DIAMETER_PT / 2;
export const RADIAL_ORBIT_PT = 72;
export const RADIAL_EDGE_BAND_PT = 20;
export const WINDOW_CONTROL_WIDTH_PT = 72;
export const WINDOW_CONTROL_HEIGHT_PT = 44;

export interface RadialPlacement {
  readonly cx: number;
  readonly cy: number;
  readonly left: number;
  readonly top: number;
}

export function placeRadial(
  point: { readonly x: number; readonly y: number },
  viewport: { readonly width: number; readonly height: number },
): RadialPlacement {
  const vw = Math.max(RADIAL_DIAMETER_PT + 2 * RADIAL_EDGE_BAND_PT, viewport.width);
  const vh = Math.max(RADIAL_DIAMETER_PT + 2 * RADIAL_EDGE_BAND_PT, viewport.height);

  const minX = RADIAL_EDGE_BAND_PT + RADIAL_RADIUS_PT;
  const maxX = vw - RADIAL_EDGE_BAND_PT - RADIAL_RADIUS_PT;
  const minY = RADIAL_EDGE_BAND_PT + RADIAL_RADIUS_PT;
  const maxY = vh - RADIAL_EDGE_BAND_PT - RADIAL_RADIUS_PT;

  let cx = Math.min(maxX, Math.max(minX, Number.isFinite(point.x) ? point.x : vw / 2));
  let cy = Math.min(maxY, Math.max(minY, Number.isFinite(point.y) ? point.y : vh / 2));

  // Keep the halo bounding box clear of the top-left 72×44 pt window-control zone.
  const left = cx - RADIAL_RADIUS_PT;
  const top = cy - RADIAL_RADIUS_PT;
  if (left < WINDOW_CONTROL_WIDTH_PT && top < WINDOW_CONTROL_HEIGHT_PT) {
    const pushDownY = Math.min(maxY, WINDOW_CONTROL_HEIGHT_PT + RADIAL_RADIUS_PT);
    const pushRightX = Math.min(maxX, WINDOW_CONTROL_WIDTH_PT + RADIAL_RADIUS_PT);
    if (pushDownY - cy <= pushRightX - cx) {
      cy = pushDownY;
    } else {
      cx = pushRightX;
    }
  }

  return {
    cx,
    cy,
    left: cx - RADIAL_RADIUS_PT,
    top: cy - RADIAL_RADIUS_PT,
  };
}
