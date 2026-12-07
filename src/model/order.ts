import { BASE_62_DIGITS, generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

/**
 * Total fractional-indexing wrappers over `fractional-indexing` 4.0.0 (ADR-0003 §2, B2 §2).
 * - Never throws on equal (`a === b`), inverted (`a > b`), or untrusted/corrupt keys.
 * - `ordersBetween` normalizes inverted bounds before calling `generateNKeysBetween` so the
 *   returned keys are always strictly ascending (`result[i] < result[i + 1]`).
 */

const SECOND_DIGIT = BASE_62_DIGITS[1] ?? '1'; // '1' > '0' (no trailing zero)
const BASE_62_KEY_RE = /^[0-9A-Za-z]+$/;

export function isValidOrderKey(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || !BASE_62_KEY_RE.test(value)) {
    return false;
  }
  try {
    // Validating via both bounds checks BASE-62 digits, head, integer length,
    // smallest-integer ban, and trailing-zero ban in fractional-indexing 4.0.0.
    generateKeyBetween(value, null);
    generateKeyBetween(null, value);
    return true;
  } catch {
    return false;
  }
}

function normalizeBounds(
  rawA: string | null | undefined,
  rawB: string | null | undefined,
): readonly [string | null, string | null] {
  let a = rawA != null && isValidOrderKey(rawA) ? rawA : null;
  let b = rawB != null && isValidOrderKey(rawB) ? rawB : null;

  if (a !== null && b !== null) {
    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
    } else if (a === b) {
      // Equal valid keys: `${a}1` is always a valid fractional key strictly > `a`.
      b = `${a}${SECOND_DIGIT}`;
    }
  }
  return [a, b];
}

export function orderBetween(a: string | null | undefined, b: string | null | undefined): string {
  const [lo, hi] = normalizeBounds(a, b);
  try {
    return generateKeyBetween(lo, hi);
  } catch {
    // Extreme head underflow/overflow fallback (`A0...01` or `zz...z`): subdivide or reset safely.
    if (lo !== null) {
      try {
        return generateKeyBetween(lo, `${lo}${SECOND_DIGIT}`);
      } catch {
        return generateKeyBetween(null, null);
      }
    }
    return generateKeyBetween(null, null);
  }
}

export function ordersBetween(
  a: string | null | undefined,
  b: string | null | undefined,
  n: number,
): string[] {
  if (!Number.isFinite(n) || n <= 0) {
    return [];
  }
  const count = Math.floor(n);
  const [lo, hi] = normalizeBounds(a, b);
  try {
    return generateNKeysBetween(lo, hi, count);
  } catch {
    if (lo !== null) {
      try {
        return generateNKeysBetween(lo, `${lo}${SECOND_DIGIT}`, count);
      } catch {
        return generateNKeysBetween(null, null, count);
      }
    }
    return generateNKeysBetween(null, null, count);
  }
}

/**
 * Deterministic code-unit comparison of `(order, id)` pairs.
 * Never uses `localeCompare`, because fractional-indexing relies on ASCII code-point order (`'Z' < 'a'`).
 */
export function compareOrderAndId(
  orderA: string,
  idA: string,
  orderB: string,
  idB: string,
): -1 | 0 | 1 {
  if (orderA !== orderB) {
    return orderA < orderB ? -1 : 1;
  }
  if (idA !== idB) {
    return idA < idB ? -1 : 1;
  }
  return 0;
}
