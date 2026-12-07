/**
 * Stroke codec v1 (ADR-0003 §3 plus the A4 wave-1 rules; B1a §6). Little-endian header:
 *
 * | bytes | field |
 * |---|---|
 * | 0 | version (1) |
 * | 1 | tool (1–6) |
 * | 2–3 | flags u16: 0 pressure plane, 1 altitude + azimuth planes, 2 twist plane, 3 simulated pressure, 4 shape, 5 audio, 6 dashed; 7–15 reserved (0) |
 * | 4 | algorithmVersion |
 * | 5 | stabiliser 0–100 |
 * | 6–7 | nib angle u16, 0.01° (0–17999) or 0xFFFF auto |
 * | 8–11 | colour R, G, B, A |
 * | 12–15 | width f32 |
 * | 16–21 | createdAt ms u48 |
 * | 22–23 | createdAt counter u16 |
 *
 * Then the audio reference (12 id bytes + offset u32) and the shape (kind u8, n u8, n × f32)
 * when flagged, then `count` (varuint) and the planes x, y, dt, [pressure], [altitude,
 * azimuth], [twist]. `decodeStroke` is total and never repairs (D3).
 */
import { invariant } from '@/lib/pure/assert';
import { SUPPORTED_ALGORITHM_VERSIONS } from '../outline';
import {
  MAX_ABS_POSITION,
  MAX_ABS_POSITION_CODE,
  NIB_AUTO_CODE,
  dequantAltitude,
  dequantAngle,
  dequantNib,
  dequantPos,
  dequantPressure,
  dequantTime,
  quantAltitude,
  quantAngle,
  quantNib,
  quantPos,
  quantPressure,
  quantTime,
} from '../quant';
import {
  MAX_SAMPLES,
  assertValidStroke,
  bytesToRecordingId,
  isValidAudio,
  isValidHlc,
  isValidShapeCount,
  recordingIdToBytes,
} from '../stroke';
import { SHAPE_KIND, type ShapeKind, type StrokeData, type ToolCode } from '../types';
import { ByteWriter, readVarint, unzigzag, zigzag } from './varint';

export { MAX_SAMPLES } from '../stroke';

/** Codec version byte. */
export const CODEC_VERSION = 1;
/** Fixed header length in bytes. */
export const HEADER_BYTES = 24;

/** Flag bits (header bytes 2–3). */
export const FLAG = Object.freeze({
  pressure: 1 << 0,
  angles: 1 << 1,
  twist: 1 << 2,
  simulated: 1 << 3,
  shape: 1 << 4,
  audio: 1 << 5,
  dashed: 1 << 6,
} as const);

const RESERVED_FLAGS = 0xffff & ~0x7f;

/** Why `decodeStroke` refused a record. */
export type DecodeFailure =
  | 'truncated'
  | 'unknown-version'
  | 'unknown-tool'
  | 'unknown-flags'
  | 'bad-flags'
  | 'unsupported-algorithm'
  | 'bad-header'
  | 'bad-shape'
  | 'bad-count'
  | 'bad-varint'
  | 'out-of-range'
  | 'trailing-bytes';

/** `decodeStroke`'s result. */
export type DecodeResult =
  | { readonly ok: true; readonly stroke: StrokeData }
  | { readonly ok: false; readonly reason: DecodeFailure };

function hexByte(color: string, i: number): number {
  return parseInt(color.slice(1 + i * 2, 3 + i * 2), 16);
}

function wrapDelta(d: number): number {
  return ((((d + 128) % 256) + 256) % 256) - 128;
}

/**
 * Encodes a stroke. Clamps pressure and altitude to their ranges, wraps angles and clamps
 * negative time steps to 0. Throws (`invariant`) on 0 or more than `MAX_SAMPLES` samples,
 * non-finite values, |x| or |y| above 2⁴⁴ pt, an unsupported `algorithmVersion`, a bad shape,
 * id, HLC or offset.
 */
export function encodeStroke(stroke: StrokeData): Uint8Array {
  assertValidStroke(stroke);
  invariant(
    SUPPORTED_ALGORITHM_VERSIONS.includes(stroke.algorithmVersion),
    'unsupported algorithmVersion',
  );
  const s = stroke.samples;
  const count = s.x.length;
  invariant(count >= 1 && count <= MAX_SAMPLES, 'count must be 1–20,000 (split first)');
  invariant(isValidHlc(stroke.createdAt), 'createdAt out of range');
  invariant(stroke.audio === undefined || isValidAudio(stroke.audio), 'bad audio reference');
  const width = Math.fround(stroke.style.width);
  invariant(Number.isFinite(width) && width > 0, 'width must stay finite and > 0 as f32');
  const shape = stroke.shape;
  if (shape !== undefined) {
    const f = shape.params.map((v) => Math.fround(v));
    invariant(
      isValidShapeCount(shape.kind, f.length) && f.every((v) => Number.isFinite(v)),
      'bad shape',
    );
    if (shape.kind === SHAPE_KIND.rectangle || shape.kind === SHAPE_KIND.ellipse) {
      invariant((f[2] ?? -1) >= 0 && (f[3] ?? -1) >= 0, 'shape sizes must be ≥ 0');
    }
  }
  for (let i = 0; i < count; i++) {
    invariant(
      Math.abs(s.x[i] ?? 0) <= MAX_ABS_POSITION && Math.abs(s.y[i] ?? 0) <= MAX_ABS_POSITION,
      '|x|, |y| must be ≤ 2^44 pt',
    );
  }

  let flags = 0;
  if (stroke.pressureMode === 'measured') flags |= FLAG.pressure;
  if (stroke.pressureMode === 'simulated') flags |= FLAG.simulated;
  if (s.altitude !== undefined) flags |= FLAG.angles;
  if (s.twist !== undefined) flags |= FLAG.twist;
  if (shape !== undefined) flags |= FLAG.shape;
  if (stroke.audio !== undefined) flags |= FLAG.audio;
  if (stroke.style.dashed) flags |= FLAG.dashed;

  const w = new ByteWriter(HEADER_BYTES + 16 + count * 8);
  w.u8(CODEC_VERSION);
  w.u8(stroke.tool);
  w.u16(flags);
  w.u8(stroke.algorithmVersion);
  w.u8(stroke.style.stabiliser);
  w.u16(quantNib(stroke.style.nibAngle));
  for (let i = 0; i < 4; i++) {
    w.u8(hexByte(stroke.style.color, i));
  }
  w.f32(width);
  const ms = stroke.createdAt.ms;
  w.u32(ms % 2 ** 32);
  w.u16(Math.floor(ms / 2 ** 32));
  w.u16(stroke.createdAt.counter);

  if (stroke.audio !== undefined) {
    w.raw(recordingIdToBytes(stroke.audio.recordingId));
    w.u32(stroke.audio.offsetMs);
  }
  if (shape !== undefined) {
    w.u8(shape.kind);
    w.u8(shape.params.length);
    for (const v of shape.params) {
      w.f32(v);
    }
  }

  w.varuint(count);
  for (const col of [s.x, s.y]) {
    let prev = 0;
    for (let i = 0; i < count; i++) {
      const q = quantPos(col[i] ?? 0);
      w.varuint(zigzag(q - prev));
      prev = q;
    }
  }
  const t0 = s.t[0] ?? 0;
  let prevT = 0;
  for (let i = 1; i < count; i++) {
    const q = Math.max(prevT, quantTime((s.t[i] ?? 0) - t0));
    invariant(q <= Number.MAX_SAFE_INTEGER, 'stroke duration too long to encode');
    w.varuint(q - prevT);
    prevT = q;
  }
  const bytePlane = (col: Float64Array, quant: (v: number) => number, wrap: boolean): void => {
    let prev = quant(col[0] ?? 0);
    w.u8(prev);
    for (let i = 1; i < count; i++) {
      const q = quant(col[i] ?? 0);
      w.varuint(zigzag(wrap ? wrapDelta(q - prev) : q - prev));
      prev = q;
    }
  };
  if (s.pressure !== undefined) bytePlane(s.pressure, quantPressure, false);
  if (s.altitude !== undefined && s.azimuth !== undefined) {
    bytePlane(s.altitude, quantAltitude, false);
    bytePlane(s.azimuth, quantAngle, true);
  }
  if (s.twist !== undefined) bytePlane(s.twist, quantAngle, true);
  return w.finish();
}

const HEX = '0123456789ABCDEF';

function hex2(b: number): string {
  return HEX.charAt(b >> 4) + HEX.charAt(b & 15);
}

interface Fail {
  readonly ok: false;
  readonly reason: DecodeFailure;
}

function fail(reason: DecodeFailure): Fail {
  return { ok: false, reason };
}

/**
 * Decodes one record. Total: never throws, never mutates or aliases `bytes`, checks bounds
 * before allocating, and returns `{ ok: false, reason }` for anything that is not a
 * canonical v1 record (D3: the caller keeps the bytes; there is no repair API).
 */
export function decodeStroke(bytes: Uint8Array): DecodeResult {
  try {
    return decodeUnchecked(bytes);
  } catch {
    // Unreachable by construction; kept so a decoder bug can never throw into storage code.
    return fail('truncated');
  }
}

function decodeUnchecked(bytes: Uint8Array): DecodeResult {
  const len = bytes.length;
  if (len === 0) return fail('truncated');
  if (bytes[0] !== CODEC_VERSION) return fail('unknown-version');
  if (len < HEADER_BYTES) return fail('truncated');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tool = bytes[1] ?? 0;
  if (tool < 1 || tool > 6) return fail('unknown-tool');
  const flags = view.getUint16(2, true);
  if ((flags & RESERVED_FLAGS) !== 0) return fail('unknown-flags');
  if ((flags & FLAG.pressure) !== 0 && (flags & FLAG.simulated) !== 0) return fail('bad-flags');
  const algorithmVersion = bytes[4] ?? 0;
  if (!SUPPORTED_ALGORITHM_VERSIONS.includes(algorithmVersion)) {
    return fail('unsupported-algorithm');
  }
  const stabiliser = bytes[5] ?? 0;
  const nib = view.getUint16(6, true);
  const width = view.getFloat32(12, true);
  if (
    stabiliser > 100 ||
    (nib > 17999 && nib !== NIB_AUTO_CODE) ||
    !(width > 0) ||
    width === Infinity
  ) {
    return fail('bad-header');
  }
  const color = `#${hex2(bytes[8] ?? 0)}${hex2(bytes[9] ?? 0)}${hex2(bytes[10] ?? 0)}${hex2(bytes[11] ?? 0)}`;
  const ms = view.getUint32(16, true) + view.getUint16(20, true) * 2 ** 32;
  const counter = view.getUint16(22, true);
  let pos = HEADER_BYTES;

  let audio: StrokeData['audio'];
  if ((flags & FLAG.audio) !== 0) {
    if (len - pos < 16) return fail('truncated');
    audio = {
      recordingId: bytesToRecordingId(bytes, pos),
      offsetMs: view.getUint32(pos + 12, true),
    };
    pos += 16;
  }

  let shape: StrokeData['shape'];
  if ((flags & FLAG.shape) !== 0) {
    if (len - pos < 2) return fail('truncated');
    const kind = bytes[pos] ?? 0;
    const n = bytes[pos + 1] ?? 0;
    if (!isValidShapeCount(kind, n)) return fail('bad-shape');
    pos += 2;
    if (len - pos < n * 4) return fail('truncated');
    const params: number[] = [];
    for (let i = 0; i < n; i++) {
      const v = view.getFloat32(pos + i * 4, true);
      if (!Number.isFinite(v)) return fail('bad-shape');
      params.push(v);
    }
    pos += n * 4;
    if (
      (kind === SHAPE_KIND.rectangle || kind === SHAPE_KIND.ellipse) &&
      ((params[2] ?? -1) < 0 || (params[3] ?? -1) < 0)
    ) {
      return fail('bad-shape');
    }
    shape = { kind: kind as ShapeKind, params: Object.freeze(params) };
  }

  const countRead = readVarint(bytes, pos);
  if (!countRead.ok) return fail(countRead.reason);
  const count = countRead.value;
  pos = countRead.next;
  const hasP = (flags & FLAG.pressure) !== 0;
  const hasA = (flags & FLAG.angles) !== 0;
  const hasT = (flags & FLAG.twist) !== 0;
  const planes = 3 + (hasP ? 1 : 0) + (hasA ? 2 : 0) + (hasT ? 1 : 0);
  if (count < 1 || count > MAX_SAMPLES || len - pos < planes * count - 1) return fail('bad-count');

  const x = new Float64Array(count);
  const y = new Float64Array(count);
  for (const col of [x, y]) {
    let q = 0;
    for (let i = 0; i < count; i++) {
      const r = readVarint(bytes, pos);
      if (!r.ok) return fail(r.reason);
      pos = r.next;
      q += unzigzag(r.value);
      if (Math.abs(q) > MAX_ABS_POSITION_CODE) return fail('out-of-range');
      col[i] = dequantPos(q) + 0;
    }
  }
  const t = new Float64Array(count);
  let qt = 0;
  for (let i = 1; i < count; i++) {
    const r = readVarint(bytes, pos);
    if (!r.ok) return fail(r.reason);
    pos = r.next;
    qt += r.value;
    if (qt > Number.MAX_SAFE_INTEGER) return fail('out-of-range');
    t[i] = dequantTime(qt);
  }

  const bytePlane = (dequant: (q: number) => number, wrap: boolean): Float64Array | Fail => {
    if (pos >= len) return fail('truncated');
    const out = new Float64Array(count);
    let q = bytes[pos] ?? 0;
    pos++;
    out[0] = dequant(q);
    for (let i = 1; i < count; i++) {
      const r = readVarint(bytes, pos);
      if (!r.ok) return fail(r.reason);
      pos = r.next;
      if (wrap) {
        if (r.value > 255) return fail('out-of-range');
        q = (((q + unzigzag(r.value)) % 256) + 256) % 256;
      } else {
        q += unzigzag(r.value);
        if (q < 0 || q > 255) return fail('out-of-range');
      }
      out[i] = dequant(q);
    }
    return out;
  };

  let pressure: Float64Array | undefined;
  let altitude: Float64Array | undefined;
  let azimuth: Float64Array | undefined;
  let twist: Float64Array | undefined;
  if (hasP) {
    const r = bytePlane(dequantPressure, false);
    if (!(r instanceof Float64Array)) return r;
    pressure = r;
  }
  if (hasA) {
    const a = bytePlane(dequantAltitude, false);
    if (!(a instanceof Float64Array)) return a;
    const z = bytePlane(dequantAngle, true);
    if (!(z instanceof Float64Array)) return z;
    altitude = a;
    azimuth = z;
  }
  if (hasT) {
    const r = bytePlane(dequantAngle, true);
    if (!(r instanceof Float64Array)) return r;
    twist = r;
  }
  if (pos !== len) return fail('trailing-bytes');

  const stroke: StrokeData = {
    tool: tool as ToolCode,
    style: {
      color,
      width,
      stabiliser,
      dashed: (flags & FLAG.dashed) !== 0,
      nibAngle: dequantNib(nib),
    },
    algorithmVersion,
    createdAt: { ms, counter },
    ...(audio === undefined ? {} : { audio }),
    ...(shape === undefined ? {} : { shape }),
    pressureMode: hasP ? 'measured' : (flags & FLAG.simulated) !== 0 ? 'simulated' : 'none',
    samples: {
      x,
      y,
      t,
      ...(pressure === undefined ? {} : { pressure }),
      ...(altitude === undefined || azimuth === undefined ? {} : { altitude, azimuth }),
      ...(twist === undefined ? {} : { twist }),
    },
  };
  return { ok: true, stroke };
}
