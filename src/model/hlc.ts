import type { Clock } from '@/lib/clock';

/**
 * Hybrid Logical Clock (ADR-0003 §1, §3 as amended A4 F2 & F13; ARCHITECTURE §6.2).
 * - `ms` fits in unsigned 48-bit integer (`0 .. 2^48 - 1`).
 * - `counter` fits in unsigned 16-bit integer (`0 .. 65535`); overflows into `ms + 1`.
 * - `observe(remote)` never advances the local clock past `clock.now() + 24 h`; timestamps
 *   further in the future stay preserved as data without dragging the device clock forward.
 */

export const MAX_HLC_MS = 0xffff_ffff_ffff; // 2^48 - 1
export const MAX_HLC_COUNTER = 0xffff; // 65535 (u16)
export const HLC_FUTURE_DRIFT_CAP_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface HlcTimestamp {
  readonly ms: number;
  readonly counter: number;
}

export interface Hlc {
  now(): HlcTimestamp;
  observe(remote: HlcTimestamp): HlcTimestamp;
  current(): HlcTimestamp;
}

export interface CreateHlcOptions {
  readonly clock: Clock;
  readonly initial?: HlcTimestamp;
}

function clampWallMs(rawMs: number): number {
  if (!Number.isFinite(rawMs)) {
    return 0;
  }
  return Math.max(0, Math.min(MAX_HLC_MS, Math.floor(rawMs)));
}

/**
 * Validates untrusted values as canonical `HlcTimestamp` records.
 */
export function isHlc(value: unknown): value is HlcTimestamp {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const rec = value as { readonly ms?: unknown; readonly counter?: unknown };
  return (
    typeof rec.ms === 'number' &&
    Number.isSafeInteger(rec.ms) &&
    rec.ms >= 0 &&
    rec.ms <= MAX_HLC_MS &&
    typeof rec.counter === 'number' &&
    Number.isInteger(rec.counter) &&
    rec.counter >= 0 &&
    rec.counter <= MAX_HLC_COUNTER
  );
}

/**
 * Total ordering on `HlcTimestamp`: compares `ms`, then `counter`.
 */
export function compareHlc(a: HlcTimestamp, b: HlcTimestamp): -1 | 0 | 1 {
  if (a.ms !== b.ms) {
    return a.ms < b.ms ? -1 : 1;
  }
  if (a.counter !== b.counter) {
    return a.counter < b.counter ? -1 : 1;
  }
  return 0;
}

export function maxHlc(a: HlcTimestamp, b: HlcTimestamp | null | undefined): HlcTimestamp;
export function maxHlc(a: HlcTimestamp | null | undefined, b: HlcTimestamp): HlcTimestamp;
export function maxHlc(
  a: HlcTimestamp | null | undefined,
  b: HlcTimestamp | null | undefined,
): HlcTimestamp | null;
export function maxHlc(
  a: HlcTimestamp | null | undefined,
  b: HlcTimestamp | null | undefined,
): HlcTimestamp | null {
  const validA = isHlc(a) ? a : null;
  const validB = isHlc(b) ? b : null;
  if (validA === null) {
    return validB !== null ? { ms: validB.ms, counter: validB.counter } : null;
  }
  if (validB === null) {
    return { ms: validA.ms, counter: validA.counter };
  }
  return compareHlc(validA, validB) >= 0
    ? { ms: validA.ms, counter: validA.counter }
    : { ms: validB.ms, counter: validB.counter };
}

export function createHlc(options: CreateHlcOptions): Hlc {
  const { clock } = options;
  let last: HlcTimestamp | null =
    options.initial !== undefined && isHlc(options.initial)
      ? { ms: options.initial.ms, counter: options.initial.counter }
      : null;

  return {
    now(): HlcTimestamp {
      const wall = clampWallMs(clock.now());
      if (last === null || wall > last.ms) {
        last = { ms: wall, counter: 0 };
      } else if (last.counter < MAX_HLC_COUNTER) {
        last = { ms: last.ms, counter: last.counter + 1 };
      } else {
        // At `ms = MAX_HLC_MS` (2^48 - 1, year 10889 CE) with `counter = 65535`, clamping `nextMs`
        // wraps to `{ MAX_HLC_MS, 0 }`; unreachable in practice because `observe` rejects values past `now + 24 h`.
        const nextMs = Math.min(MAX_HLC_MS, last.ms + 1);
        last = { ms: nextMs, counter: 0 };
      }
      return { ms: last.ms, counter: last.counter };
    },

    observe(remote: HlcTimestamp): HlcTimestamp {
      if (!isHlc(remote)) {
        return this.current();
      }
      const wall = clampWallMs(clock.now());
      const maxAllowedMs = Math.min(MAX_HLC_MS, wall + HLC_FUTURE_DRIFT_CAP_MS);
      if (remote.ms > maxAllowedMs) {
        // ADR-0003 §1 (A4 F13): remote timestamps past `now + 24 h` stay as data without moving the clock.
        return this.current();
      }
      if (last === null || compareHlc(remote, last) > 0) {
        last = { ms: remote.ms, counter: remote.counter };
      }
      return { ms: last.ms, counter: last.counter };
    },

    current(): HlcTimestamp {
      if (last !== null) {
        return { ms: last.ms, counter: last.counter };
      }
      return { ms: clampWallMs(clock.now()), counter: 0 };
    },
  };
}
