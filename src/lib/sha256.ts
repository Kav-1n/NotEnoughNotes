/**
 * Worker-safe content-addressed SHA-256 digest helper (ADR-0003 §6, ADR-0002 §2).
 * Uses WebCrypto (`crypto.subtle.digest`) up to `SHA256_STREAM_THRESHOLD` (32 MiB = 33,554,432 bytes),
 * and streams `Blob.slice` / `Uint8Array.subarray` chunks through lazy `@noble/hashes/sha2.js` above it.
 * Contains zero DOM APIs so it compiles cleanly under `tsconfig.worker.json`.
 */

export const SHA256_STREAM_THRESHOLD = 33_554_432;
const STREAM_CHUNK_BYTES = 4 * 1024 * 1024;

const HEX_TABLE: readonly string[] = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, '0'),
);

function bytesToLowerHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    out += HEX_TABLE[bytes[i] ?? 0] ?? '00';
  }
  return out;
}

function toArrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

async function streamBytesDigest(data: Uint8Array): Promise<string> {
  const { sha256 } = await import('@noble/hashes/sha2.js');
  const hasher = sha256.create();
  for (let offset = 0; offset < data.byteLength; offset += STREAM_CHUNK_BYTES) {
    const end = Math.min(offset + STREAM_CHUNK_BYTES, data.byteLength);
    hasher.update(data.subarray(offset, end));
  }
  return bytesToLowerHex(hasher.digest());
}

async function streamBlobDigest(blob: Blob): Promise<string> {
  const { sha256 } = await import('@noble/hashes/sha2.js');
  const hasher = sha256.create();
  for (let offset = 0; offset < blob.size; offset += STREAM_CHUNK_BYTES) {
    const end = Math.min(offset + STREAM_CHUNK_BYTES, blob.size);
    const chunkBuffer = await blob.slice(offset, end).arrayBuffer();
    hasher.update(new Uint8Array(chunkBuffer));
  }
  return bytesToLowerHex(hasher.digest());
}

/**
 * Computes the lowercase hexadecimal SHA-256 digest of `data` (`Blob` or `Uint8Array`).
 */
export async function sha256Hex(data: Blob | Uint8Array): Promise<string> {
  const subtle: SubtleCrypto | undefined = (
    globalThis.crypto as { readonly subtle?: SubtleCrypto } | undefined
  )?.subtle;

  if (data instanceof Uint8Array) {
    if (data.byteLength <= SHA256_STREAM_THRESHOLD && subtle !== undefined) {
      const digest = await subtle.digest('SHA-256', toArrayBufferView(data));
      return bytesToLowerHex(new Uint8Array(digest));
    }
    return streamBytesDigest(data);
  }

  if (data.size <= SHA256_STREAM_THRESHOLD && subtle !== undefined) {
    const ab = await data.arrayBuffer();
    const digest = await subtle.digest('SHA-256', ab);
    return bytesToLowerHex(new Uint8Array(digest));
  }

  return streamBlobDigest(data);
}
