import { describe, expect, it } from 'vitest';
import * as ink from './index';
import { INK_ALGORITHM_VERSION } from './index';

/** Every runtime (non-type) public name of the ink module; types are checked by `tsc`. */
const RUNTIME_EXPORTS = [
  // Geometry.
  'IDENTITY',
  'applyMatrix',
  'containsPoint',
  'determinant',
  'fromPoints',
  'inflate',
  'intersects',
  'invertMatrix',
  'multiplyMatrix',
  'union',
  // Types.
  'SHAPE_KIND',
  'TOOL',
  // Quantisation.
  'HALF_PI',
  'MAX_ABS_POSITION',
  'MAX_ABS_POSITION_CODE',
  'NIB_AUTO_CODE',
  'POS_SCALE',
  'TIME_SCALE',
  'TWO_PI',
  'clampPosition',
  'dequantAltitude',
  'dequantAngle',
  'dequantNib',
  'dequantPos',
  'dequantPressure',
  'dequantTime',
  'isColorHex',
  'quantAltitude',
  'quantAngle',
  'quantNib',
  'quantPos',
  'quantPressure',
  'quantTime',
  'snapNib',
  'snapPos',
  // Samples and the stabiliser.
  'PRESSURE_PROBE_READINGS',
  'createSamplePool',
  'pressureSource',
  'reserveSample',
  'tiltToSpherical',
  'toSample',
  'MIN_DT_MS',
  'createStabilizerState',
  'filterBatch',
  'stabilizerParams',
  'stepStabilizer',
  // Pens.
  'AUTO_NIB_MIN_WEIGHT',
  'AUTO_NIB_TAU_MS',
  'FOUNTAIN_DEFAULT_NIB_DEG',
  'HIGHLIGHTER_DEFAULT_NIB_DEG',
  'MIN_RADIUS',
  'calligraphyToPageRadians',
  'canRender',
  'maxFootprintRadius',
  'maxHalfWidth',
  'nibAngleFor',
  'penHalfWidth',
  'penProfile',
  // Validation.
  'MAX_AUDIO_OFFSET_MS',
  'MAX_HLC_COUNTER',
  'MAX_HLC_MS',
  'MAX_SAMPLES',
  'assertValidStroke',
  'isRecordingId',
  'isValidAudio',
  'isValidHlc',
  'isValidShape',
  // Outlines.
  'INK_ALGORITHM_VERSION',
  'OUTLINE_FILL_RULE',
  'SUPPORTED_ALGORITHM_VERSIONS',
  'outlineBounds',
  'outlineStroke',
  'strokeSpine',
  'traceOutline',
  'createOutlineBuilder',
  // Hit-testing, erasing, transforms.
  'LASSO_LENGTH_FRACTION',
  'LASSO_MIN_SAMPLES',
  'lassoAreaFraction',
  'lassoSelectsStroke',
  'pointInPolygon',
  'strokeBounds',
  'strokeTouches',
  'ERASE_CUT_STEPS',
  'ERASE_MIN_STEPS',
  'preciseErase',
  'sliceStroke',
  'SIMILARITY_TOLERANCE',
  'bakeTransform',
  'isSimilarity',
  // Shapes.
  'SHAPE_CONFIG',
  'recognizeShape',
  'shapeSamples',
  'shapeVertices',
  'snapAngle',
  'straightLine',
  // Codec.
  'CODEC_VERSION',
  'CODEC_FLAG',
  'HEADER_BYTES',
  'decodeStroke',
  'encodeStroke',
  // Colour.
  'ADAPTIVE_RULE',
  'CHROMATIC_LIFT',
  'CHROMATIC_LIFT_PIVOT',
  'CONTRAST_LOOP_MAX_L',
  'CONTRAST_LOOP_STEP',
  'DEFAULT_DARK_PAPER',
  'GAMUT_BISECTION_STEPS',
  'GAMUT_EPSILON',
  'HIGHLIGHTER_COMPOSITE',
  'HIGHLIGHTER_L_SCALE',
  'HIGHLIGHTER_MAX_L',
  'HIGHLIGHTER_MIN_L',
  'HIGHLIGHTER_PALETTE',
  'NEUTRAL_CAST_HUE',
  'NEUTRAL_HUE_CHROMA_MIN',
  'NEUTRAL_L_INTERCEPT',
  'NEUTRAL_L_SLOPE',
  'NEUTRAL_MAX_CHROMA',
  'OKABE_ITO_PALETTE',
  'PEN_PALETTE',
  'adaptCustomInk',
  'contrastRatio',
  'highlighterComposite',
  'oklchToHexClamped',
  'relativeLuminance',
  'resolveHighlighterInk',
  'resolveInkColor',
  'resolvePenInk',
  'splitInkHex',
  'srgbToOklch',
  // Scribble-to-erase (B12).
  'SCRIBBLE_CONFIG',
  'SCRIBBLE_TOOLS',
  'findScribbleEraseTargets',
  'isScribbleStroke',
] as const;

describe('src/ink/index.ts', () => {
  it('exposes the deterministic ink algorithm version', () => {
    expect(INK_ALGORITHM_VERSION).toBe(1);
  });

  it('exports exactly the documented runtime names, all defined', () => {
    expect(Object.keys(ink).sort()).toEqual([...RUNTIME_EXPORTS].sort());
    const record: Record<string, unknown> = ink;
    for (const name of RUNTIME_EXPORTS) {
      expect(record[name], name).toBeDefined();
    }
  });
});
