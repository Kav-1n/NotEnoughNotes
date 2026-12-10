export { createEngine } from './core/engine';
// Render-a-page seam (B1b item 23) and the input thresholds, for thumbnails, exports and gestures (B1b-fix ruling 4).
export { renderPageToCanvas, renderedPageSize } from './render/renderPage';
export type { RenderPageEnv } from './render/renderPage';
export type { RenderResult } from './render/tileRenderer';
export { INPUT_CONFIG, clampConfig, resolveInputConfig } from './input/config';
export type { InputConfigName } from './input/config';
// The attribute that lets a finger or Pencil tap press a button inside the canvas (HF7).
export { CANVAS_CONTROL_ATTRIBUTE } from './input/canvasControls';
// Pure alignment-guide helpers for focused B5 text-box handles (C4 ruling 1).
export {
  collectSnapCandidates,
  EMPTY_SNAP_CANDIDATES,
  snapBoxCornerResize,
  snapBoxEdgeResize,
  snapBoxMove,
  snapThresholdPt,
} from './selection/guides';
export type {
  CollectSnapCandidatesInput,
  SnapCandidates,
  SnapCornerResizeResult,
  SnapEdgeResizeResult,
  SnapLine,
  SnapMoveResult,
} from './selection/guides';
export type * from './types';
export type * from './actions/types';
