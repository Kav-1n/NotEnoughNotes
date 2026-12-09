/**
 * Stroke-level validation and the id/time ranges the codec stores (ADR-0003 §1, §3). Shared by
 * the builder, the codec and the slicing and transform helpers.
 */
import { invariant } from '@/lib/pure/assert';
import { MAX_ABS_POSITION, isColorHex } from './quant';
import { SHAPE_KIND, type AudioRef, type HlcStamp, type ShapeFit, type StrokeData } from './types';

/** Largest HLC milliseconds (u48). */
export const MAX_HLC_MS = 2 ** 48 - 1;
/** Largest HLC counter (u16). */
export const MAX_HLC_COUNTER = 0xffff;
/** Largest audio offset (u32 ms). */
export const MAX_AUDIO_OFFSET_MS = 2 ** 32 - 1;
/** Most samples one record holds (callers split longer strokes with `sliceStroke`). */
export const MAX_SAMPLES = 20000;

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** True for a 16-character base64url id (12 bytes, ADR-0003 §1). */
export function isRecordingId(id: string): boolean {
  return /^[A-Za-z0-9_-]{16}$/.test(id);
}

/** The 12 bytes behind a 16-character base64url id (converted by hand, no `atob`). */
export function recordingIdToBytes(id: string): Uint8Array {
  invariant(isRecordingId(id), 'recordingId must be 16 base64url characters');
  const out = new Uint8Array(12);
  for (let g = 0; g < 4; g++) {
    let v = 0;
    for (let c = 0; c < 4; c++) {
      v = v * 64 + B64URL.indexOf(id.charAt(g * 4 + c));
    }
    out[g * 3] = (v >> 16) & 0xff;
    out[g * 3 + 1] = (v >> 8) & 0xff;
    out[g * 3 + 2] = v & 0xff;
  }
  return out;
}

/** The 16-character base64url id of 12 bytes. */
export function bytesToRecordingId(bytes: Uint8Array, offset = 0): string {
  let s = '';
  for (let g = 0; g < 4; g++) {
    const v =
      ((bytes[offset + g * 3] ?? 0) << 16) |
      ((bytes[offset + g * 3 + 1] ?? 0) << 8) |
      (bytes[offset + g * 3 + 2] ?? 0);
    s +=
      B64URL.charAt((v >> 18) & 63) +
      B64URL.charAt((v >> 12) & 63) +
      B64URL.charAt((v >> 6) & 63) +
      B64URL.charAt(v & 63);
  }
  return s;
}

/** True when the HLC fields fit the codec (integer u48 ms, u16 counter). */
export function isValidHlc(h: HlcStamp): boolean {
  return (
    Number.isInteger(h.ms) &&
    h.ms >= 0 &&
    h.ms <= MAX_HLC_MS &&
    Number.isInteger(h.counter) &&
    h.counter >= 0 &&
    h.counter <= MAX_HLC_COUNTER
  );
}

/** True for a valid recording id and an integer u32 offset. */
export function isValidAudio(a: AudioRef): boolean {
  return (
    isRecordingId(a.recordingId) &&
    Number.isInteger(a.offsetMs) &&
    a.offsetMs >= 0 &&
    a.offsetMs <= MAX_AUDIO_OFFSET_MS
  );
}

/** Valid parameter counts per shape kind (codec §6). */
export function isValidShapeCount(kind: number, n: number): boolean {
  switch (kind) {
    case SHAPE_KIND.line:
      return n === 4;
    case SHAPE_KIND.polyline:
      return n % 2 === 0 && n >= 6 && n <= 254;
    case SHAPE_KIND.triangle:
      return n === 6;
    case SHAPE_KIND.rectangle:
    case SHAPE_KIND.ellipse:
      return n === 5;
    case SHAPE_KIND.polygon:
      return n % 2 === 0 && n >= 8 && n <= 16;
    default:
      return false;
  }
}

/**
 * True for a fit that can always be drawn, sampled and encoded: a known kind with its
 * parameter count, every parameter finite as f32, non-negative rectangle and ellipse sizes,
 * and every point the fit draws within ±`MAX_ABS_POSITION`. The bound is checked on the
 * f32-rounded parameters without trigonometry: each point pair for line, polyline, triangle
 * and polygon; `|cx| + (w + h) / 2` and `|cy| + (w + h) / 2` for a rectangle;
 * `|cx| + max(rx, ry)` and `|cy| + max(rx, ry)` for an ellipse. The codec's encoder and
 * decoder use this predicate.
 */
export function isValidShape(fit: ShapeFit): boolean {
  const n = fit.params.length;
  if (!isValidShapeCount(fit.kind, n)) {
    return false;
  }
  const p: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = Math.fround(fit.params[i] ?? NaN);
    if (!Number.isFinite(v)) {
      return false;
    }
    p.push(v);
  }
  if (fit.kind === SHAPE_KIND.rectangle || fit.kind === SHAPE_KIND.ellipse) {
    const [cx = 0, cy = 0, a = -1, b = -1] = p;
    if (!(a >= 0 && b >= 0)) {
      return false;
    }
    const reach = fit.kind === SHAPE_KIND.rectangle ? (a + b) / 2 : Math.max(a, b);
    return Math.abs(cx) + reach <= MAX_ABS_POSITION && Math.abs(cy) + reach <= MAX_ABS_POSITION;
  }
  for (const v of p) {
    if (Math.abs(v) > MAX_ABS_POSITION) {
      return false;
    }
  }
  return true;
}

function allFinite(a: Float64Array): boolean {
  for (const v of a) {
    if (!Number.isFinite(v)) {
      return false;
    }
  }
  return true;
}

/**
 * Throws (`invariant`) unless the stroke is structurally sound: tool 1–6, a valid style (its
 * width finite and > 0 once rounded to f32, as the codec stores it and the core uses it), at
 * least one sample, equal-length finite columns, a pressure plane exactly when measured,
 * altitude and azimuth together. Sample count and the codec's position range are not
 * checked here (the encoder checks them).
 */
export function assertValidStroke(stroke: StrokeData): void {
  invariant(Number.isInteger(stroke.tool) && stroke.tool >= 1 && stroke.tool <= 6, 'bad tool');
  const st = stroke.style;
  invariant(isColorHex(st.color), 'style.color must be #RRGGBBAA');
  const width32 = Math.fround(st.width);
  invariant(Number.isFinite(width32) && width32 > 0, 'style.width must be finite and > 0 as f32');
  invariant(
    Number.isInteger(st.stabiliser) && st.stabiliser >= 0 && st.stabiliser <= 100,
    'style.stabiliser must be an integer 0–100',
  );
  invariant(
    st.nibAngle === 'auto' ||
      (Number.isFinite(st.nibAngle) && st.nibAngle >= 0 && st.nibAngle < 180),
    'style.nibAngle must be auto or 0 ≤ a < 180',
  );
  // region C6a
  // Render flags are `true` or absent (never `false`), so encode(decode(b)) = b holds.
  const renderFlags: { readonly filled?: unknown; readonly dotted?: unknown } = st;
  invariant(
    renderFlags.filled === undefined || renderFlags.filled === true,
    'style.filled must be true or absent',
  );
  invariant(
    renderFlags.dotted === undefined || renderFlags.dotted === true,
    'style.dotted must be true or absent',
  );
  // endregion C6a
  const s = stroke.samples;
  const n = s.x.length;
  invariant(n >= 1, 'a stroke needs at least one sample');
  invariant(s.y.length === n && s.t.length === n, 'x, y and t must have equal lengths');
  invariant(allFinite(s.x) && allFinite(s.y) && allFinite(s.t), 'samples must be finite');
  invariant(
    (s.pressure !== undefined) === (stroke.pressureMode === 'measured'),
    'a pressure plane exists exactly when pressureMode is measured',
  );
  invariant(
    (s.altitude === undefined) === (s.azimuth === undefined),
    'altitude and azimuth go together',
  );
  for (const plane of [s.pressure, s.altitude, s.azimuth, s.twist]) {
    if (plane !== undefined) {
      invariant(plane.length === n && allFinite(plane), 'planes must match x and be finite');
    }
  }
}
