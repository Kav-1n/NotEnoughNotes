/**
 * Shared ink types (ADR-0003 §3, B1a §1). Data is plain and readonly; `src/ink` mints no ids
 * and reads no clock: callers pass `createdAt` and audio references in.
 */

/** Codec tool byte: 1 ballpoint, 2 fountain, 3 fineliner, 4 highlighter, 5 pencil (P1), 6 tape (P1). */
export type ToolCode = 1 | 2 | 3 | 4 | 5 | 6;

/** Named tool codes. */
export const TOOL = Object.freeze({
  ballpoint: 1,
  fountain: 2,
  fineliner: 3,
  highlighter: 4,
  pencil: 5,
  tape: 6,
} as const);

/** Codec shape kind byte: 1 line, 2 polyline, 3 triangle, 4 rectangle, 5 ellipse, 6 polygon. */
export type ShapeKind = 1 | 2 | 3 | 4 | 5 | 6;

/** Named shape kinds. A square is a rectangle with `w = h`; a circle an ellipse with `rx = ry`. */
export const SHAPE_KIND = Object.freeze({
  line: 1,
  polyline: 2,
  triangle: 3,
  rectangle: 4,
  ellipse: 5,
  polygon: 6,
} as const);

/**
 * A recognised shape (codec shape block). Parameters are page pt and radians (y-down page
 * angles: the rectangle's `w` axis and the ellipse's `rx` axis point along (cos θ, sin θ)):
 * line [x0, y0, x1, y1]; polyline [x0, y0, …] (3–127 vertices); triangle (3 vertices);
 * rectangle [cx, cy, w, h, θ]; ellipse [cx, cy, rx, ry, θ]; polygon (4–8 vertices, closed,
 * drawing order).
 */
export interface ShapeFit {
  readonly kind: ShapeKind;
  readonly params: readonly number[];
}

/** Stroke render parameters. */
export interface StrokeStyle {
  /** `'#RRGGBBAA'`, the canonical light-paper colour (dark paper adapts at render time). */
  readonly color: string;
  /** Base width in pt: finite, > 0 (stored as f32). */
  readonly width: number;
  /** Stabiliser strength, integer 0–100 (0 = off). */
  readonly stabiliser: number;
  /** Dashed is P1 and renders solid in P0. */
  readonly dashed: boolean;
  /** Calligraphy degrees (counter-clockwise from the page horizontal on screen), 0 ≤ a < 180 in 0.01° steps, or `'auto'`. */
  readonly nibAngle: number | 'auto';
  // region C6a
  /**
   * Translucent shape fill (flag bit 7): `true` or absent, never `false`. C6 draws it on closed
   * shape kinds 3–6 with tools 1, 2, 3 and 5; until then the stroke draws unfilled.
   */
  readonly filled?: true;
  /**
   * Dotted line (flag bit 8): `true` or absent, never `false`. C6 draws it with tools 1 and 3,
   * where it wins over `dashed` (writers set at most one); until then the stroke draws solid.
   */
  readonly dotted?: true;
  // endregion C6a
}

/** How a stroke's pressure is obtained: a stored plane (flag bit 0), the simulated model (bit 3) or a constant 0.5. */
export type PressureMode = 'measured' | 'simulated' | 'none';

/**
 * Exact-length sample columns. `x`, `y` in page pt; `t` in ms from the first sample;
 * `pressure` 0–1 (present exactly when `pressureMode` is `'measured'`); `altitude` 0–π/2 and
 * `azimuth` 0–2π radians (both or neither); `twist` 0–2π radians.
 */
export interface SampleColumns {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly t: Float64Array;
  readonly pressure?: Float64Array;
  readonly altitude?: Float64Array;
  readonly azimuth?: Float64Array;
  readonly twist?: Float64Array;
}

/** The HLC fields the codec stores (u48 ms, u16 counter). */
export interface HlcStamp {
  readonly ms: number;
  readonly counter: number;
}

/** A recording reference: 16 base64url characters (12 bytes) and the offset (u32 ms) where the stroke began. */
export interface AudioRef {
  readonly recordingId: string;
  readonly offsetMs: number;
}

/** One stroke as stored by codec v1. */
export interface StrokeData {
  readonly tool: ToolCode;
  readonly style: StrokeStyle;
  readonly algorithmVersion: number;
  readonly createdAt: HlcStamp;
  readonly audio?: AudioRef;
  readonly shape?: ShapeFit;
  readonly pressureMode: PressureMode;
  readonly samples: SampleColumns;
}
