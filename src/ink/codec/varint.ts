/**
 * Minimal unsigned LEB128 varints (≤ `Number.MAX_SAFE_INTEGER`) and arithmetic zigzag, with
 * a growable byte writer. Arithmetic only (no 32-bit bit operations), so values up to 2⁵³ − 1
 * are exact.
 */

/** Longest varint a safe integer needs (8 × 7 = 56 bits ≥ 53). */
export const MAX_VARINT_BYTES = 8;

/** `n ≥ 0 ? 2n : −2n − 1`. */
export function zigzag(n: number): number {
  return n >= 0 ? 2 * n : -2 * n - 1;
}

/** Inverse of `zigzag`. */
export function unzigzag(z: number): number {
  return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
}

/** A growable little-endian byte writer. */
export class ByteWriter {
  private bytes: Uint8Array;
  private view: DataView;
  length = 0;

  constructor(capacity = 256) {
    this.bytes = new Uint8Array(capacity);
    this.view = new DataView(this.bytes.buffer);
  }

  private reserve(extra: number): void {
    if (this.length + extra <= this.bytes.length) {
      return;
    }
    const next = new Uint8Array(Math.max(this.length + extra, this.bytes.length * 2));
    next.set(this.bytes.subarray(0, this.length));
    this.bytes = next;
    this.view = new DataView(next.buffer);
  }

  u8(v: number): void {
    this.reserve(1);
    this.bytes[this.length++] = v;
  }

  u16(v: number): void {
    this.reserve(2);
    this.view.setUint16(this.length, v, true);
    this.length += 2;
  }

  u32(v: number): void {
    this.reserve(4);
    this.view.setUint32(this.length, v, true);
    this.length += 4;
  }

  f32(v: number): void {
    this.reserve(4);
    this.view.setFloat32(this.length, v, true);
    this.length += 4;
  }

  raw(b: Uint8Array): void {
    this.reserve(b.length);
    this.bytes.set(b, this.length);
    this.length += b.length;
  }

  /** Minimal unsigned LEB128 of a safe non-negative integer. */
  varuint(v: number): void {
    this.reserve(MAX_VARINT_BYTES);
    let rest = v;
    while (rest >= 128) {
      this.bytes[this.length++] = (rest % 128) + 128;
      rest = Math.floor(rest / 128);
    }
    this.bytes[this.length++] = rest;
  }

  /** A copy of the written bytes. */
  finish(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }
}

/** Result of reading one varint: the value and the next offset, or an error. */
export type VarintRead =
  | { readonly ok: true; readonly value: number; readonly next: number }
  | { readonly ok: false; readonly reason: 'truncated' | 'bad-varint' };

/**
 * Reads a minimal unsigned LEB128 at `pos`: `'truncated'` when the bytes run out,
 * `'bad-varint'` when it is overlong (a final zero byte after the first), longer than 8 bytes
 * or above `Number.MAX_SAFE_INTEGER`.
 */
export function readVarint(bytes: Uint8Array, pos: number): VarintRead {
  let value = 0;
  let scale = 1;
  for (let i = 0; i < MAX_VARINT_BYTES; i++) {
    if (pos + i >= bytes.length) {
      return { ok: false, reason: 'truncated' };
    }
    const b = bytes[pos + i] ?? 0;
    value += (b % 128) * scale;
    if (b < 128) {
      if (i > 0 && b === 0) {
        return { ok: false, reason: 'bad-varint' };
      }
      if (value > Number.MAX_SAFE_INTEGER) {
        return { ok: false, reason: 'bad-varint' };
      }
      return { ok: true, value, next: pos + i + 1 };
    }
    scale *= 128;
  }
  return { ok: false, reason: 'bad-varint' };
}
