/**
 * Shape recogniser constants (B1a §5). Each has its source or rationale. Hold timing and
 * drift (450 ms, 4 pt), lock angles and ±5° belong to the engine config (ADR-0006 §11) and
 * reach `straightLine` / `snapAngle` as parameters.
 */
export const SHAPE_CONFIG = Object.freeze({
  /** ShortStraw resampling: the bounding-box diagonal / 40 (Wolin, Eoff, Hammond 2008). */
  resampleDivisions: 40,
  /** Jitter smoothing: the raw path is first resampled this many times finer than ShortStraw's spacing ... */
  smoothOversample: 4,
  /** ... and averaged over this many fine points each side (± diagonal / 40: hand jitter, not corners). */
  smoothRadius: 4,
  /** ShortStraw straw window W = 3 (paper). */
  strawWindow: 3,
  /** ShortStraw corner threshold: median straw × 0.95 (paper). */
  strawThreshold: 0.95,
  /** ShortStraw `IsLine`: chord / path length above 0.95 (paper). */
  lineRatio: 0.95,
  /** Halfway-corner passes before giving up (bounded; the paper loops until stable). */
  maxRefinePasses: 8,
  /** Smallest shape: diagonal of the bounding box in pt (below this, a tap or a dot). */
  minDiagonal: 6,
  /** A straight segment deviates at most this fraction of its chord ... */
  lineDeviation: 0.06,
  /** ... or this many pt (hand jitter on short segments). */
  lineDeviationAbs: 1.5,
  /** Closed when the end is within this fraction of the diagonal from the start. */
  closeGap: 0.18,
  /** ... and the path is at least this many diagonals long (a thin rectangle is just above 2). */
  closeMinLength: 1.5,
  /** The closing point is searched in this last share of the path (overshoot trimming). */
  closeSearch: 0.25,
  /** A closed stroke must enclose at least this share of diagonal² (rejects out-and-back retraces). */
  minClosedArea: 0.03,
  /** An open end segment shorter than this share of the path is a pen-down/up hook and is dropped. */
  hookFraction: 0.08,
  /** A segment between corners shorter than this share of the path is noise (a closing seam or a doubled corner): its gentler corner merges away. */
  minSegmentFraction: 0.06,
  /** Least-squares vertex fits use the middle of each segment, skipping this share at each end (rounded corners). */
  segmentTrim: 0.1,
  /** A vertex must turn the path by at least this (radians, 25°); gentler bends are merged. */
  minTurn: (25 * Math.PI) / 180,
  /** An open polyline turning back more than this (radians, 160°) is a retrace: a scribble. */
  maxTurn: (160 * Math.PI) / 180,
  /** Most polyline vertices the recogniser returns (the codec allows 127). */
  maxPolylineVertices: 12,
  /** Polygons have 4–8 corners (ADR-0002 §7 and PRD SHP-1 as amended, B1a review). */
  minPolygonCorners: 4,
  maxPolygonCorners: 8,
  /** Rectangle: every corner within 20° of a right angle. */
  rectAngleTolerance: (20 * Math.PI) / 180,
  /** Rectangle axis snap within 10° (ADR-0002 §7). */
  rectAxisSnap: (10 * Math.PI) / 180,
  /** Square when short side / long side > 0.9 (by analogy with the circle rule; no doc gives one). */
  squareRatio: 0.9,
  /** Circle when ry / rx > 0.9 (ADR-0002 §7). */
  circleRatio: 0.9,
  /** Ellipse fit: mean radial error / half-diagonal at most this. */
  ellipseError: 0.06,
  /** Polygon fit: mean edge distance / half-diagonal at most this. */
  polygonError: 0.05,
  /** Near ties go to the ellipse: it wins unless the polygon's error is below this share of it. */
  ellipseTieFactor: 0.6,
  /** `shapeSamples` spacing in pt (B1a §5: ≤ 2 pt). */
  sampleSpacing: 2,
});
