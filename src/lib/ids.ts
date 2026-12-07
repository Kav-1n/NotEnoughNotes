/**
 * Worker-safe 96-bit random ID generator (ADR-0003 §1, ADR-0002 §2).
 * Encodes 12 random bytes as 16 RFC 4648 §5 base64url characters without padding.
 * Contains zero DOM APIs so it compiles cleanly under `tsconfig.worker.json`.
 */

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const ID_BYTE_LENGTH = 12;
const ID_CHAR_LENGTH = 16;
const ID_PATTERN = /^[A-Za-z0-9_-]{16}$/;

/**
 * Random source accepted by `createIdFactory`:
 * - `(bytes: Uint8Array) => void` fills `bytes` in place (matches `crypto.getRandomValues`), or
 * - `() => number` returns uniform floats in `[0, 1)`.
 */
export type RandomSource = ((bytes: Uint8Array) => unknown) | (() => number);

export interface IdFactory {
  newId(): string;
}

/**
 * Encodes a 12-byte buffer into 16 base64url characters.
 */
export function encodeIdBytes(bytes: Uint8Array): string {
  if (bytes.byteLength !== ID_BYTE_LENGTH) {
    throw new RangeError(
      `Expected ${String(ID_BYTE_LENGTH)} bytes for ID, got ${String(bytes.byteLength)}.`,
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, ID_BYTE_LENGTH);
  let out = '';
  for (let i = 0; i < ID_BYTE_LENGTH; i += 3) {
    const b0 = view.getUint8(i);
    const b1 = view.getUint8(i + 1);
    const b2 = view.getUint8(i + 2);
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64URL_ALPHABET.charAt((triple >>> 18) & 0x3f);
    out += BASE64URL_ALPHABET.charAt((triple >>> 12) & 0x3f);
    out += BASE64URL_ALPHABET.charAt((triple >>> 6) & 0x3f);
    out += BASE64URL_ALPHABET.charAt(triple & 0x3f);
  }
  return out;
}

function defaultRandomBytes(target: Uint8Array<ArrayBuffer>): void {
  globalThis.crypto.getRandomValues(target);
}

function fillBytesFromFloatRng(target: Uint8Array, nextFloat: () => number): void {
  for (let i = 0; i < target.byteLength; i++) {
    const sample = nextFloat();
    const clamped = Number.isFinite(sample) ? sample - Math.floor(sample) : 0;
    target[i] = Math.floor(clamped * 256) & 0xff;
  }
}

/**
 * Creates an injectable `IdFactory` (ADR-0003 §1, ADR-0007 §4).
 */
export function createIdFactory(random?: RandomSource): IdFactory {
  return {
    newId(): string {
      const buf = new Uint8Array(ID_BYTE_LENGTH);
      if (random === undefined) {
        defaultRandomBytes(buf);
      } else {
        const result = random(buf);
        if (typeof result === 'number') {
          const first = Number.isFinite(result) ? result - Math.floor(result) : 0;
          buf[0] = Math.floor(first * 256) & 0xff;
          fillBytesFromFloatRng(buf.subarray(1), random as () => number);
        }
      }
      return encodeIdBytes(buf);
    },
  };
}

const defaultFactory = createIdFactory();

/**
 * Generates a 16-character base64url identifier from 12 CSPRNG bytes (`crypto.getRandomValues`).
 */
export function newId(): string {
  return defaultFactory.newId();
}

/**
 * Checks whether `value` is a canonical 16-character base64url NotEnoughNotes identifier.
 */
export function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length === ID_CHAR_LENGTH && ID_PATTERN.test(value);
}
