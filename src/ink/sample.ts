/**
 * Pointer readings, samples, pooled sample buffers and the pressure-source rule (B1a §2).
 */
import { HALF_PI, TWO_PI } from './quant';

/** Pointer kinds the engine forwards. */
export type PointerType = 'pen' | 'touch' | 'mouse';

/**
 * One coalesced pointer reading in page space, built by B1b. Angles follow Pointer Events
 * Level 3: `tiltX`, `tiltY`, `twist` in degrees; `altitudeAngle`, `azimuthAngle` in radians
 * (azimuth clockwise on screen from the page's +x axis, pointing at the pen's cap).
 */
export interface PointerReading {
  readonly x: number;
  readonly y: number;
  /** Milliseconds (any origin; the builder stores time relative to the first reading). */
  readonly t: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly altitudeAngle?: number;
  readonly azimuthAngle?: number;
  readonly buttons: number;
  readonly pointerType: PointerType;
}

/** A reading after `toSample`: finite position and time; absent values are `undefined`. */
export interface Sample {
  readonly x: number;
  readonly y: number;
  readonly t: number;
  /** 0–1, or `undefined` when the reading had none. */
  readonly pressure: number | undefined;
  /** Radians 0–π/2, `undefined` without tilt or angles. */
  readonly altitude: number | undefined;
  /** Radians 0–2π, `undefined` without tilt or angles. */
  readonly azimuth: number | undefined;
  /** Radians, `undefined` when not finite. */
  readonly twist: number | undefined;
  /** True when the reading carried angles or a non-zero tilt. */
  readonly hasAngles: boolean;
}

/** Pointer Events Level 3 tilt → spherical conversion (§ "Converting between tiltX/tiltY and altitudeAngle/azimuthAngle"). */
export function tiltToSpherical(
  tiltX: number,
  tiltY: number,
): { altitude: number; azimuth: number } {
  const tx = (tiltX * Math.PI) / 180;
  const ty = (tiltY * Math.PI) / 180;
  let azimuth = 0;
  if (tiltX === 0) {
    if (tiltY > 0) azimuth = HALF_PI;
    else if (tiltY < 0) azimuth = 3 * HALF_PI;
  } else if (tiltY === 0) {
    if (tiltX < 0) azimuth = Math.PI;
  } else if (Math.abs(tiltX) === 90 || Math.abs(tiltY) === 90) {
    azimuth = 0;
  } else {
    azimuth = Math.atan2(Math.tan(ty), Math.tan(tx));
    if (azimuth < 0) azimuth += TWO_PI;
  }
  let altitude: number;
  if (Math.abs(tiltX) === 90 || Math.abs(tiltY) === 90) {
    altitude = 0;
  } else if (tiltX === 0) {
    altitude = HALF_PI - Math.abs(ty);
  } else if (tiltY === 0) {
    altitude = HALF_PI - Math.abs(tx);
  } else {
    altitude = Math.atan(1 / Math.sqrt(Math.tan(tx) ** 2 + Math.tan(ty) ** 2));
  }
  return { altitude, azimuth };
}

function finiteOrUndefined(v: number | undefined): number | undefined {
  return v !== undefined && Number.isFinite(v) ? v : undefined;
}

/**
 * Validates and converts a reading: `null` when `x`, `y` or `t` is not finite. Pressure is
 * clamped to 0–1, missing angles derive from tilt, twist becomes radians, and other
 * non-finite values are treated as absent.
 */
export function toSample(reading: PointerReading): Sample | null {
  if (!Number.isFinite(reading.x) || !Number.isFinite(reading.y) || !Number.isFinite(reading.t)) {
    return null;
  }
  const p = finiteOrUndefined(reading.pressure);
  const pressure = p === undefined ? undefined : Math.min(1, Math.max(0, p));
  let altitude = finiteOrUndefined(reading.altitudeAngle);
  let azimuth = finiteOrUndefined(reading.azimuthAngle);
  const tiltX = finiteOrUndefined(reading.tiltX) ?? 0;
  const tiltY = finiteOrUndefined(reading.tiltY) ?? 0;
  const hasAngles = altitude !== undefined || azimuth !== undefined || tiltX !== 0 || tiltY !== 0;
  if (hasAngles && (altitude === undefined || azimuth === undefined)) {
    const derived = tiltToSpherical(
      Math.max(-90, Math.min(90, tiltX)),
      Math.max(-90, Math.min(90, tiltY)),
    );
    altitude ??= derived.altitude;
    azimuth ??= derived.azimuth;
  }
  if (altitude !== undefined) altitude = Math.min(HALF_PI, Math.max(0, altitude));
  if (azimuth !== undefined) azimuth = ((azimuth % TWO_PI) + TWO_PI) % TWO_PI;
  const tw = finiteOrUndefined(reading.twist);
  return {
    x: reading.x,
    y: reading.y,
    t: reading.t,
    pressure,
    altitude: hasAngles ? altitude : undefined,
    azimuth: hasAngles ? azimuth : undefined,
    twist: tw === undefined ? undefined : (tw * Math.PI) / 180,
    hasAngles,
  };
}

/** Where a stroke's pressure comes from; `'pending'` resolves within 3 readings or at `finish`. */
export type PressureSource = 'measured' | 'simulated' | 'pending';

/** Readings a pen needs before a zero-pressure contact counts as pressure-less (USB-C Pencil). */
export const PRESSURE_PROBE_READINGS = 3;

/**
 * The pressure source for a stroke from its first readings: touch and mouse are simulated; a
 * pen whose first 3 readings all have pressure 0 while a button is down is simulated (a
 * USB-C Pencil reports no pressure), `'pending'` until 3 such readings arrive, else measured.
 */
export function pressureSource(
  pointerType: PointerType,
  firstReadings: readonly Pick<PointerReading, 'pressure' | 'buttons'>[],
): PressureSource {
  if (pointerType !== 'pen') {
    return 'simulated';
  }
  let zeros = 0;
  for (const r of firstReadings.slice(0, PRESSURE_PROBE_READINGS)) {
    const p = Number.isFinite(r.pressure) ? r.pressure : 0;
    if (p > 0 || r.buttons === 0) {
      return 'measured';
    }
    zeros++;
  }
  return zeros >= PRESSURE_PROBE_READINGS ? 'simulated' : 'pending';
}

/** Growable structure-of-arrays sample storage (quantised values). */
export interface SampleBuffer {
  x: Float64Array;
  y: Float64Array;
  t: Float64Array;
  pressure: Float64Array;
  altitude: Float64Array;
  azimuth: Float64Array;
  twist: Float64Array;
  length: number;
}

/** Reusable sample buffers (ADR-0006 §1: no per-sample allocation). */
export interface SamplePool {
  acquire(): SampleBuffer;
  release(buffer: SampleBuffer): void;
}

const INITIAL_CAPACITY = 256;

function newBuffer(capacity: number): SampleBuffer {
  return {
    x: new Float64Array(capacity),
    y: new Float64Array(capacity),
    t: new Float64Array(capacity),
    pressure: new Float64Array(capacity),
    altitude: new Float64Array(capacity),
    azimuth: new Float64Array(capacity),
    twist: new Float64Array(capacity),
    length: 0,
  };
}

function grown(a: Float64Array, capacity: number): Float64Array {
  const next = new Float64Array(capacity);
  next.set(a);
  return next;
}

/** Ensures room for one more sample (amortised doubling). */
export function reserveSample(buffer: SampleBuffer): void {
  if (buffer.length < buffer.x.length) {
    return;
  }
  const capacity = Math.max(INITIAL_CAPACITY, buffer.x.length * 2);
  buffer.x = grown(buffer.x, capacity);
  buffer.y = grown(buffer.y, capacity);
  buffer.t = grown(buffer.t, capacity);
  buffer.pressure = grown(buffer.pressure, capacity);
  buffer.altitude = grown(buffer.altitude, capacity);
  buffer.azimuth = grown(buffer.azimuth, capacity);
  buffer.twist = grown(buffer.twist, capacity);
}

/** A pool of sample buffers. Pools hold no global state; create one per engine. */
export function createSamplePool(): SamplePool {
  const free: SampleBuffer[] = [];
  return {
    acquire() {
      const buffer = free.pop() ?? newBuffer(INITIAL_CAPACITY);
      buffer.length = 0;
      return buffer;
    },
    release(buffer) {
      buffer.length = 0;
      if (!free.includes(buffer)) {
        free.push(buffer);
      }
    },
  };
}
