import { describe, expect, it } from 'vitest';
import { makeStroke } from '@/test/ink/fixtures';
import {
  MAX_AUDIO_OFFSET_MS,
  MAX_HLC_COUNTER,
  MAX_HLC_MS,
  assertValidStroke,
  bytesToRecordingId,
  isRecordingId,
  isValidAudio,
  isValidHlc,
  isValidShape,
  isValidShapeCount,
  recordingIdToBytes,
} from './stroke';
import { SHAPE_KIND, type StrokeData } from './types';

const ID = 'AbCdEfGhIjKlMnOp';

describe('recording ids', () => {
  it('accepts exactly 16 base64url characters', () => {
    expect(isRecordingId(ID)).toBe(true);
    expect(isRecordingId('-_-_-_-_-_-_-_-_')).toBe(true);
    expect(isRecordingId('AbCdEfGhIjKlMnO')).toBe(false);
    expect(isRecordingId('AbCdEfGhIjKlMnOpQ')).toBe(false);
    expect(isRecordingId('AbCdEfGhIjKlMn+/')).toBe(false);
    expect(isRecordingId('AbCdEfGhIjKlMnO=')).toBe(false);
  });

  it('round-trips through 12 bytes, honouring the offset', () => {
    const bytes = recordingIdToBytes(ID);
    expect(bytes).toHaveLength(12);
    expect(bytesToRecordingId(bytes)).toBe(ID);
    const all = recordingIdToBytes('AAAAAAAAAAAAAAAA');
    expect(Array.from(all)).toEqual(new Array<number>(12).fill(0));
    const ones = recordingIdToBytes('________________');
    expect(Array.from(ones)).toEqual(new Array<number>(12).fill(255));
    const padded = new Uint8Array(15);
    padded.set(bytes, 3);
    expect(bytesToRecordingId(padded, 3)).toBe(ID);
    expect(() => recordingIdToBytes('short')).toThrow(/recordingId/);
  });
});

describe('HLC and audio ranges', () => {
  it('checks the HLC fits u48 ms and a u16 counter', () => {
    expect(isValidHlc({ ms: 0, counter: 0 })).toBe(true);
    expect(isValidHlc({ ms: MAX_HLC_MS, counter: MAX_HLC_COUNTER })).toBe(true);
    expect(isValidHlc({ ms: MAX_HLC_MS + 1, counter: 0 })).toBe(false);
    expect(isValidHlc({ ms: -1, counter: 0 })).toBe(false);
    expect(isValidHlc({ ms: 1.5, counter: 0 })).toBe(false);
    expect(isValidHlc({ ms: 1, counter: MAX_HLC_COUNTER + 1 })).toBe(false);
    expect(isValidHlc({ ms: 1, counter: -1 })).toBe(false);
    expect(isValidHlc({ ms: 1, counter: 0.5 })).toBe(false);
  });

  it('checks the audio reference', () => {
    expect(isValidAudio({ recordingId: ID, offsetMs: 0 })).toBe(true);
    expect(isValidAudio({ recordingId: ID, offsetMs: MAX_AUDIO_OFFSET_MS })).toBe(true);
    expect(isValidAudio({ recordingId: ID, offsetMs: MAX_AUDIO_OFFSET_MS + 1 })).toBe(false);
    expect(isValidAudio({ recordingId: ID, offsetMs: -1 })).toBe(false);
    expect(isValidAudio({ recordingId: ID, offsetMs: 2.5 })).toBe(false);
    expect(isValidAudio({ recordingId: 'nope', offsetMs: 0 })).toBe(false);
  });
});

describe('shape fits', () => {
  it('knows the parameter count of every kind', () => {
    expect(isValidShapeCount(SHAPE_KIND.line, 4)).toBe(true);
    expect(isValidShapeCount(SHAPE_KIND.line, 6)).toBe(false);
    expect(isValidShapeCount(SHAPE_KIND.polyline, 6)).toBe(true);
    expect(isValidShapeCount(SHAPE_KIND.polyline, 254)).toBe(true);
    expect(isValidShapeCount(SHAPE_KIND.polyline, 256)).toBe(false);
    expect(isValidShapeCount(SHAPE_KIND.polyline, 7)).toBe(false);
    expect(isValidShapeCount(SHAPE_KIND.polyline, 4)).toBe(false);
    expect(isValidShapeCount(SHAPE_KIND.triangle, 6)).toBe(true);
    expect(isValidShapeCount(SHAPE_KIND.rectangle, 5)).toBe(true);
    expect(isValidShapeCount(SHAPE_KIND.ellipse, 5)).toBe(true);
    expect(isValidShapeCount(SHAPE_KIND.ellipse, 4)).toBe(false);
    expect(isValidShapeCount(SHAPE_KIND.polygon, 8)).toBe(true);
    expect(isValidShapeCount(SHAPE_KIND.polygon, 16)).toBe(true);
    expect(isValidShapeCount(SHAPE_KIND.polygon, 18)).toBe(false);
    expect(isValidShapeCount(SHAPE_KIND.polygon, 9)).toBe(false);
    expect(isValidShapeCount(0, 4)).toBe(false);
    expect(isValidShapeCount(7, 4)).toBe(false);
  });

  it('rejects non-finite values and negative sizes', () => {
    expect(isValidShape({ kind: SHAPE_KIND.line, params: [0, 0, 1, 1] })).toBe(true);
    expect(isValidShape({ kind: SHAPE_KIND.line, params: [0, 0, 1, NaN] })).toBe(false);
    expect(isValidShape({ kind: SHAPE_KIND.line, params: [0, 0, 1] })).toBe(false);
    expect(isValidShape({ kind: SHAPE_KIND.rectangle, params: [0, 0, 4, 2, 0.3] })).toBe(true);
    expect(isValidShape({ kind: SHAPE_KIND.rectangle, params: [0, 0, 0, 0, 0] })).toBe(true);
    expect(isValidShape({ kind: SHAPE_KIND.rectangle, params: [0, 0, -1, 2, 0] })).toBe(false);
    expect(isValidShape({ kind: SHAPE_KIND.ellipse, params: [0, 0, 1, -2, 0] })).toBe(false);
    expect(isValidShape({ kind: SHAPE_KIND.ellipse, params: [0, 0, 1, 2, Infinity] })).toBe(false);
  });
});

describe('assertValidStroke', () => {
  const good = makeStroke({
    x: [0, 1, 2],
    y: [0, 1, 0],
    pressure: [0.1, 0.2, 0.3],
    altitude: [1, 1, 1],
    azimuth: [0, 0, 0],
    twist: [0, 0, 0],
  });
  const bare = makeStroke({ x: [0, 1, 2], y: [0, 1, 0] });
  const withSamples = (over: Partial<StrokeData['samples']>): StrokeData => ({
    ...good,
    samples: { ...good.samples, ...over },
  });

  it('accepts a sound stroke and a single sample', () => {
    expect(() => {
      assertValidStroke(good);
    }).not.toThrow();
    expect(() => {
      assertValidStroke(makeStroke({ x: [1], y: [2] }));
    }).not.toThrow();
  });

  it.each<[string, StrokeData, RegExp]>([
    ['tool 0', { ...good, tool: 0 as StrokeData['tool'] }, /tool/],
    ['tool 7', { ...good, tool: 7 as StrokeData['tool'] }, /tool/],
    ['a short colour', { ...good, style: { ...good.style, color: '#123456' } }, /color/],
    ['width 0', { ...good, style: { ...good.style, width: 0 } }, /width/],
    ['width NaN', { ...good, style: { ...good.style, width: NaN } }, /width/],
    ['width 1e40 (Infinity as f32)', { ...good, style: { ...good.style, width: 1e40 } }, /width/],
    ['width 1e-50 (0 as f32)', { ...good, style: { ...good.style, width: 1e-50 } }, /width/],
    ['stabiliser 101', { ...good, style: { ...good.style, stabiliser: 101 } }, /stabiliser/],
    ['stabiliser 2.5', { ...good, style: { ...good.style, stabiliser: 2.5 } }, /stabiliser/],
    ['nib 180', { ...good, style: { ...good.style, nibAngle: 180 } }, /nibAngle/],
    ['nib -1', { ...good, style: { ...good.style, nibAngle: -1 } }, /nibAngle/],
    [
      'no samples',
      {
        ...good,
        pressureMode: 'none',
        samples: { x: new Float64Array(0), y: new Float64Array(0), t: new Float64Array(0) },
      },
      /at least one/,
    ],
    ['short y', withSamples({ y: new Float64Array(2) }), /equal lengths/],
    ['short t', withSamples({ t: new Float64Array(4) }), /equal lengths/],
    ['NaN x', withSamples({ x: Float64Array.of(0, NaN, 2) }), /finite/],
    ['Infinity t', withSamples({ t: Float64Array.of(0, 8, Infinity) }), /finite/],
    [
      'measured without pressure',
      makeStroke({ x: [0, 1], y: [0, 0], pressureMode: 'measured' }),
      /pressure plane/,
    ],
    ['pressure while simulated', { ...good, pressureMode: 'simulated' }, /pressure plane/],
    [
      'altitude alone',
      { ...bare, samples: { ...bare.samples, altitude: Float64Array.of(1, 1, 1) } },
      /together/,
    ],
    ['a short plane', withSamples({ twist: new Float64Array(2) }), /planes/],
    ['a NaN plane', withSamples({ pressure: Float64Array.of(0.1, NaN, 0.3) }), /planes/],
  ])('rejects %s', (_name, stroke, message) => {
    expect(() => {
      assertValidStroke(stroke);
    }).toThrow(message);
  });
});
