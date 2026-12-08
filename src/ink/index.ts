/**
 * The pure ink module (B1a). Every public name lives here; deep imports are for tests only.
 * Compiled under `tsconfig.ink.json` (`lib: ["ES2023"]`, `types: []`): no DOM, no Node.
 * See `README.md` for the module map and the E1 and D3 guarantees.
 */

// Shared geometry (home: src/lib/pure/geometry.ts).
export {
  IDENTITY,
  applyMatrix,
  containsPoint,
  determinant,
  fromPoints,
  inflate,
  intersects,
  invertMatrix,
  multiplyMatrix,
  union,
  type Matrix,
  type Point,
  type Rect,
  type Unsubscribe,
} from '@/lib/pure/geometry';

// Data types.
export {
  SHAPE_KIND,
  TOOL,
  type AudioRef,
  type HlcStamp,
  type PressureMode,
  type SampleColumns,
  type ShapeFit,
  type ShapeKind,
  type StrokeData,
  type StrokeStyle,
  type ToolCode,
} from './types';

// The codec grid.
export {
  HALF_PI,
  MAX_ABS_POSITION,
  MAX_ABS_POSITION_CODE,
  NIB_AUTO_CODE,
  POS_SCALE,
  TIME_SCALE,
  TWO_PI,
  clampPosition,
  dequantAltitude,
  dequantAngle,
  dequantNib,
  dequantPos,
  dequantPressure,
  dequantTime,
  isColorHex,
  quantAltitude,
  quantAngle,
  quantNib,
  quantPos,
  quantPressure,
  quantTime,
  snapNib,
  snapPos,
} from './quant';

// Samples and the stabiliser.
export {
  PRESSURE_PROBE_READINGS,
  createSamplePool,
  pressureSource,
  reserveSample,
  tiltToSpherical,
  toSample,
  type PointerReading,
  type PointerType,
  type PressureSource,
  type Sample,
  type SampleBuffer,
  type SamplePool,
} from './sample';
export {
  MIN_DT_MS,
  createStabilizerState,
  filterBatch,
  stabilizerParams,
  stepStabilizer,
  type StabilizerParams,
  type StabilizerState,
} from './stabilizer';

// Pens.
export {
  AUTO_NIB_MIN_WEIGHT,
  AUTO_NIB_TAU_MS,
  FOUNTAIN_DEFAULT_NIB_DEG,
  HIGHLIGHTER_DEFAULT_NIB_DEG,
  MIN_RADIUS,
  calligraphyToPageRadians,
  canRender,
  maxFootprintRadius,
  maxHalfWidth,
  nibAngleFor,
  penHalfWidth,
  penProfile,
  type CapStyle,
  type PenProfile,
} from './pens';

// Stroke validation.
export {
  MAX_AUDIO_OFFSET_MS,
  MAX_HLC_COUNTER,
  MAX_HLC_MS,
  MAX_SAMPLES,
  assertValidStroke,
  isRecordingId,
  isValidAudio,
  isValidHlc,
  isValidShape,
} from './stroke';

// Outlines.
export {
  INK_ALGORITHM_VERSION,
  OUTLINE_FILL_RULE,
  SUPPORTED_ALGORITHM_VERSIONS,
  outlineBounds,
  outlineStroke,
  strokeSpine,
  traceOutline,
  type Outline,
  type PathSink,
  type StrokeSpine,
} from './outline';
export {
  createOutlineBuilder,
  type FinishOptions,
  type FinishedStroke,
  type OutlineBuilder,
  type OutlineBuilderOptions,
} from './builder';

// Hit-testing, erasing, transforms.
export {
  LASSO_LENGTH_FRACTION,
  LASSO_MIN_SAMPLES,
  lassoAreaFraction,
  lassoSelectsStroke,
  pointInPolygon,
  strokeBounds,
  strokeTouches,
} from './hit';
export {
  ERASE_CUT_STEPS,
  ERASE_MIN_STEPS,
  preciseErase,
  sliceStroke,
  type SampleRange,
} from './erase';
export { SIMILARITY_TOLERANCE, bakeTransform, isSimilarity, type BakeOptions } from './transform';

// Shapes.
export {
  SHAPE_CONFIG,
  recognizeShape,
  shapeSamples,
  shapeVertices,
  snapAngle,
  straightLine,
  type PointColumns,
  type RecognizeOptions,
  type ShapeConfig,
} from './shapes';

// Codec v1.
export {
  CODEC_VERSION,
  FLAG as CODEC_FLAG,
  HEADER_BYTES,
  decodeStroke,
  encodeStroke,
  type DecodeFailure,
  type DecodeResult,
} from './codec';

// Colour.
export {
  ADAPTIVE_RULE,
  CHROMATIC_LIFT,
  CHROMATIC_LIFT_PIVOT,
  CONTRAST_LOOP_MAX_L,
  CONTRAST_LOOP_STEP,
  DEFAULT_DARK_PAPER,
  GAMUT_BISECTION_STEPS,
  GAMUT_EPSILON,
  HIGHLIGHTER_COMPOSITE,
  HIGHLIGHTER_L_SCALE,
  HIGHLIGHTER_MAX_L,
  HIGHLIGHTER_MIN_L,
  HIGHLIGHTER_PALETTE,
  NEUTRAL_CAST_HUE,
  NEUTRAL_HUE_CHROMA_MIN,
  NEUTRAL_L_INTERCEPT,
  NEUTRAL_L_SLOPE,
  NEUTRAL_MAX_CHROMA,
  OKABE_ITO_PALETTE,
  PEN_PALETTE,
  adaptCustomInk,
  contrastRatio,
  highlighterComposite,
  oklchToHexClamped,
  relativeLuminance,
  resolveHighlighterInk,
  resolveInkColor,
  resolvePenInk,
  splitInkHex,
  srgbToOklch,
  type HighlighterBlend,
  type HighlighterCompositeSpec,
  type HighlighterSwatch,
  type InkRole,
  type OkabeItoSwatch,
  type PaperMode,
  type PenSwatch,
} from './color';

export * from './scribble';
