/**
 * Lossless in-house metadata strip (spec Deliverable 2, I3). The pixel data of a JPEG or PNG is copied byte for
 * byte; only whole metadata segments or chunks are left out, so no CRC is recomputed and no pixel changes.
 * - JPEG: keeps SOI, APP0 (JFIF), APP2 (ICC), APP14 (Adobe), DQT, DHT, SOF, DRI and every other non-metadata marker;
 *   drops APP1 (EXIF and XMP), APP13 (IPTC and Photoshop), COM and the remaining APPn; copies SOS..EOI untouched.
 * - PNG: drops `eXIf`, `tEXt`, `zTXt`, `iTXt` and `tIME`; keeps every other chunk.
 */

const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);
const JPEG_KEEP_APP = new Set([0xe0, 0xe2, 0xee]);

function u16(b: Uint8Array, o: number): number {
  return ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);
}
function u32(b: Uint8Array, o: number): number {
  return (
    ((b[o] ?? 0) * 0x1000000 +
      ((b[o + 1] ?? 0) << 16) +
      ((b[o + 2] ?? 0) << 8) +
      (b[o + 3] ?? 0)) >>>
    0
  );
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** The stripped JPEG, or `null` when the bytes are not a well-formed JPEG up to its scan. */
export function stripJpeg(b: Uint8Array): Uint8Array | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let o = 2;
  while (o + 2 <= b.length) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1] ?? 0;
    if (marker === 0xff) {
      o += 1;
      continue;
    }
    if (marker === 0xd9) {
      parts.push(b.subarray(o));
      return concat(parts);
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(b.subarray(o, o + 2));
      o += 2;
      continue;
    }
    if (o + 4 > b.length) return null;
    const len = u16(b, o + 2);
    if (len < 2 || o + 2 + len > b.length) return null;
    if (marker === 0xda) {
      parts.push(b.subarray(o));
      return concat(parts);
    }
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const drop = marker === 0xfe || (isApp && !JPEG_KEEP_APP.has(marker));
    if (!drop) parts.push(b.subarray(o, o + 2 + len));
    o += 2 + len;
  }
  return null;
}

/** The stripped PNG, or `null` when the chunk structure is broken or `IEND` is missing. */
export function stripPng(b: Uint8Array): Uint8Array | null {
  if (b.length < 8 || b[0] !== 0x89 || b[1] !== 0x50) return null;
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let o = 8;
  let sawEnd = false;
  while (o + 12 <= b.length) {
    const len = u32(b, o);
    const end = o + 12 + len;
    if (end > b.length) return null;
    const type = String.fromCharCode(b[o + 4] ?? 0, b[o + 5] ?? 0, b[o + 6] ?? 0, b[o + 7] ?? 0);
    if (!PNG_DROP.has(type)) parts.push(b.subarray(o, end));
    o = end;
    if (type === 'IEND') {
      sawEnd = true;
      break;
    }
  }
  return sawEnd ? concat(parts) : null;
}

/** Strips metadata from a JPEG or PNG; `null` when `format` is neither or the bytes are malformed. */
export function stripImageMetadata(bytes: Uint8Array, format: 'jpeg' | 'png'): Uint8Array | null {
  return format === 'jpeg' ? stripJpeg(bytes) : stripPng(bytes);
}
