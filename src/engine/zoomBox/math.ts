/**
 * Pure Zoom Box geometry and camera maths (INK-8; B3x items 10–12).
 *
 * All constants are documented with rationale (B3x Hand-off extras).
 */
import type { Point, Rect } from '@/lib/pure/geometry';
import { MAX_ZOOM, MIN_ZOOM_ABSOLUTE } from '../camera/constants';
import type { CameraState } from '../types';

/** Minimum Zoom Box magnification (inside PAGE-1 camera clamp 0.25–8). */
export const ZOOM_BOX_MIN_MAG = 1.5;

/** Maximum Zoom Box magnification (inside PAGE-1 camera clamp 0.25–8). */
export const ZOOM_BOX_MAX_MAG = 4.0;

/** Default Zoom Box magnification (250%). */
export const ZOOM_BOX_DEFAULT_MAG = 2.5;

/** Magnification stepper increment (50% steps: 1.5, 2.0, 2.5, 3.0, 3.5, 4.0). */
export const ZOOM_BOX_MAG_STEP = 0.5;

/**
 * Right auto-advance zone: a stroke ending at or past this fraction of the frame width
 * triggers auto-advance after commit (right 28% of the strip).
 */
export const ZOOM_BOX_ADVANCE_ZONE_FRACTION = 0.72;

/**
 * Horizontal step fraction of frame width for Advance / Back / auto-advance
 * (moves 55%, leaving 45% overlap for handwriting continuity).
 */
export const ZOOM_BOX_ADVANCE_STEP_FRACTION = 0.55;

/** Default line-start x offset in page pt when wrapping with Return / New line. */
export const ZOOM_BOX_LINE_START_X_PT = 0;

/**
 * Page-edge wrap tolerance (pt) for `stepFrameNewLine` (`atBottom`) and `stepFramePreviousLine`
 * (`atTop`). `camera.restore` snaps `y` to integer device pixels (up to `0.5 / (zoom * dpr)` pt,
 * ~0.14–0.33 pt at Zoom Box magnifications), so a 1 pt tolerance ensures a frame snapped just
 * inside a page edge still wraps cleanly to the next or previous page.
 */
const PAGE_EDGE_SNAP_TOLERANCE_PT = 1;

export interface Size2D {
  readonly w: number;
  readonly h: number;
}

export interface PageExtent {
  readonly id: string;
  readonly w: number;
  readonly h: number;
}

export interface ZoomBounds {
  readonly min: number;
  readonly max: number;
}

function clamp(v: number, lo: number, hi: number): number {
  if (hi < lo) return lo;
  return Math.min(hi, Math.max(lo, v));
}

/** Clamps a Zoom Box magnification to `[ZOOM_BOX_MIN_MAG, ZOOM_BOX_MAX_MAG]` intersected with camera bounds. */
export function clampMagnification(
  mag: number,
  bounds: ZoomBounds = { min: MIN_ZOOM_ABSOLUTE, max: MAX_ZOOM },
): number {
  const lo = Math.max(ZOOM_BOX_MIN_MAG, bounds.min);
  const hi = Math.min(ZOOM_BOX_MAX_MAG, bounds.max);
  if (!Number.isFinite(mag)) return clamp(ZOOM_BOX_DEFAULT_MAG, lo, hi);
  return clamp(mag, lo, hi);
}

/** Derives the target frame (visible page rect in page pt) from `camera`, viewport CSS px and `pageSize`. */
export function frameFromCamera(camera: CameraState, viewportPx: Size2D, pageSize: Size2D): Rect {
  const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const visW = Math.max(0, viewportPx.w) / zoom;
  const visH = Math.max(0, viewportPx.h) / zoom;
  const rawX = Number.isFinite(camera.xPt) ? (camera.xPt ?? 0) : 0;
  const rawY = Number.isFinite(camera.topPt) ? camera.topPt : 0;
  const x = clamp(rawX, 0, Math.max(0, pageSize.w));
  const y = clamp(rawY, 0, Math.max(0, pageSize.h));
  const x2 = clamp(rawX + visW, x, Math.max(0, pageSize.w));
  const y2 = clamp(rawY + visH, y, Math.max(0, pageSize.h));
  return { x, y, w: x2 - x, h: y2 - y };
}

/** Builds a clamped `CameraState` positioning the strip at `origin` on `pageId` at `zoom`. */
export function cameraForFrame(
  pageId: string,
  origin: Point,
  zoom: number,
  pageSize: Size2D,
  viewportPx: Size2D,
  zoomBounds: ZoomBounds = { min: MIN_ZOOM_ABSOLUTE, max: MAX_ZOOM },
): CameraState {
  const clampedZoom = clamp(
    Number.isFinite(zoom) ? zoom : ZOOM_BOX_DEFAULT_MAG,
    zoomBounds.min,
    zoomBounds.max,
  );
  const visW = Math.max(0, viewportPx.w) / clampedZoom;
  const visH = Math.max(0, viewportPx.h) / clampedZoom;
  const maxX = Math.max(0, pageSize.w - visW);
  const maxY = Math.max(0, pageSize.h - visH);
  const xPt = clamp(Number.isFinite(origin.x) ? origin.x : 0, 0, maxX);
  const topPt = clamp(Number.isFinite(origin.y) ? origin.y : 0, 0, maxY);
  return {
    pageId,
    xPt,
    topPt,
    zoom: clampedZoom,
    fitWidth: false,
  };
}

/** Steps the frame left (`-1`) or right (`+1`), stopping cleanly at the page edges. */
export function stepFrameHorizontal(frame: Rect, pageSize: Size2D, direction: -1 | 1): Point {
  const step = Math.max(1, frame.w * ZOOM_BOX_ADVANCE_STEP_FRACTION);
  const maxX = Math.max(0, pageSize.w - frame.w);
  const x = clamp(frame.x + direction * step, 0, maxX);
  const maxY = Math.max(0, pageSize.h - frame.h);
  const y = clamp(frame.y, 0, maxY);
  return { x, y };
}

/** Moves the frame to `lineStartX` and down one frame height, wrapping to the next page at the bottom. */
export function stepFrameNewLine(
  pages: readonly PageExtent[],
  pageIndex: number,
  frame: Rect,
  lineStartX = ZOOM_BOX_LINE_START_X_PT,
): { readonly pageId: string; readonly xPt: number; readonly topPt: number } {
  if (pages.length === 0) {
    return { pageId: '', xPt: 0, topPt: 0 };
  }
  const idx = clamp(Math.floor(pageIndex), 0, pages.length - 1);
  const cur = pages[idx];
  if (cur === undefined) {
    return { pageId: '', xPt: 0, topPt: 0 };
  }
  const stepH = Math.max(1, frame.h);
  const maxY = Math.max(0, cur.h - frame.h);
  const atBottom = frame.y >= maxY - PAGE_EDGE_SNAP_TOLERANCE_PT;
  if (!atBottom) {
    const xPt = clamp(lineStartX, 0, Math.max(0, cur.w - frame.w));
    const topPt = clamp(frame.y + stepH, 0, maxY);
    return { pageId: cur.id, xPt, topPt };
  }
  const next = pages[idx + 1];
  if (next !== undefined) {
    const xPt = clamp(lineStartX, 0, Math.max(0, next.w - frame.w));
    return { pageId: next.id, xPt, topPt: 0 };
  }
  const xPt = clamp(lineStartX, 0, Math.max(0, cur.w - frame.w));
  return { pageId: cur.id, xPt, topPt: maxY };
}

/**
 * Inverse of `stepFrameNewLine` (ruling 17): moves the frame to `lineStartX` and up one frame
 * height, continuing on the last line of the previous page when at the top of the current page.
 */
export function stepFramePreviousLine(
  pages: readonly PageExtent[],
  pageIndex: number,
  frame: Rect,
  lineStartX = ZOOM_BOX_LINE_START_X_PT,
): { readonly pageId: string; readonly xPt: number; readonly topPt: number } {
  if (pages.length === 0) {
    return { pageId: '', xPt: 0, topPt: 0 };
  }
  const idx = clamp(Math.floor(pageIndex), 0, pages.length - 1);
  const cur = pages[idx];
  if (cur === undefined) {
    return { pageId: '', xPt: 0, topPt: 0 };
  }
  const stepH = Math.max(1, frame.h);
  const maxY = Math.max(0, cur.h - frame.h);
  const atTop = frame.y <= PAGE_EDGE_SNAP_TOLERANCE_PT;
  if (!atTop) {
    const xPt = clamp(lineStartX, 0, Math.max(0, cur.w - frame.w));
    const topPt = clamp(frame.y - stepH, 0, maxY);
    return { pageId: cur.id, xPt, topPt };
  }
  const prev = pages[idx - 1];
  if (prev !== undefined) {
    const xPt = clamp(lineStartX, 0, Math.max(0, prev.w - frame.w));
    const prevMaxY = Math.max(0, prev.h - frame.h);
    return { pageId: prev.id, xPt, topPt: prevMaxY };
  }
  const xPt = clamp(lineStartX, 0, Math.max(0, cur.w - frame.w));
  return { pageId: cur.id, xPt, topPt: 0 };
}

/** True when `strokeBounds` ends inside the right auto-advance zone of `frame`. */
export function shouldAutoAdvance(strokeBounds: Rect, frame: Rect): boolean {
  if (frame.w <= 0) return false;
  const zoneStart = frame.x + frame.w * ZOOM_BOX_ADVANCE_ZONE_FRACTION;
  return strokeBounds.x + strokeBounds.w >= zoneStart;
}

/** Computes a clamped frame origin centred on an overview tap point `tapPt` (page pt). */
export function frameOriginForOverviewTap(tapPt: Point, frame: Rect, pageSize: Size2D): Point {
  const maxX = Math.max(0, pageSize.w - frame.w);
  const maxY = Math.max(0, pageSize.h - frame.h);
  return {
    x: clamp(tapPt.x - frame.w / 2, 0, maxX),
    y: clamp(tapPt.y - frame.h / 2, 0, maxY),
  };
}
