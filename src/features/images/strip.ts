/**
 * Lossless in-house metadata strip (spec Deliverable 2, I3). The pixel data of a JPEG or PNG is copied byte for
 * byte; only whole metadata segments or chunks are left out, so no CRC is recomputed and no pixel changes.
 * - JPEG: keeps SOI, APP0 (JFIF), APP2 (ICC), APP14 (Adobe), DQT, DHT, SOF, DRI and every other non-metadata marker;
 *   an APP0, APP2 or APP14 segment stays only when it starts with that identifier (`JPEG_KEEP_APP`). Drops APP1 (EXIF
 *   and XMP), APP13 (IPTC and Photoshop), COM and the remaining APPn wherever they sit, also between the scans of a
 *   progressive JPEG; copies each scan's entropy-coded data untouched and stops at the first EOI, so trailers after
 *   it (motion-photo video, secondary MPF images with their own EXIF) are left out (S1-F1).
 * - PNG: keeps the four critical chunks and the ancillary chunks that only affect display (`PNG_KEEP_ANCILLARY`);
 *   drops every other ancillary chunk: `eXIf`, `tEXt`, `zTXt`, `iTXt`, `tIME` and private ones such as `caBX` or
 *   `exIf`. An unknown critical chunk (such as `EXIF`) makes the file malformed, so it is re-encoded instead.
 */

const PNG_CRITICAL = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND']);

const PNG_KEEP_ANCILLARY = new Set([
  'tRNS',
  'cHRM',
  'gAMA',
  'iCCP',
  'sBIT',
  'sRGB',
  'cICP',
  'mDCV',
  'cLLI',
  'bKGD',
  'pHYs',
  'acTL',
  'fcTL',
  'fdAT',
]);

function ascii(text: string): readonly number[] {
  return Array.from(text, (ch) => ch.charCodeAt(0));
}

/** The APPn segments kept, each with the identifier its body starts with (JFXX, MPF, FPXR and the like go). */
const JPEG_KEEP_APP: ReadonlyMap<number, readonly number[]> = new Map([
  [0xe0, ascii('JFIF\0')],
  [0xe2, ascii('ICC_PROFILE\0')],
  [0xee, ascii('Adobe')],
]);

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

/**
 * The end of the entropy-coded data that starts at `o`: the index of the first `FF` that begins a marker, that is
 * one followed by a byte other than `00` (stuffing), `D0`..`D7` (restart) or `FF` (fill); `b.length` when the scan
 * runs to the end of the bytes.
 */
function scanEnd(b: Uint8Array, o: number): number {
  let i = o;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) {
      i += 1;
      continue;
    }
    const next = b[i + 1] ?? 0;
    if (next === 0xff) {
      i += 1;
      continue;
    }
    if (next !== 0x00 && (next < 0xd0 || next > 0xd7)) return i;
    i += 2;
  }
  return b.length;
}

/** True when the bytes from `start` begin with `prefix` and the prefix ends by `end`. */
function startsWith(b: Uint8Array, start: number, end: number, prefix: readonly number[]): boolean {
  if (start + prefix.length > end) return false;
  return prefix.every((byte, i) => b[start + i] === byte);
}

/** The stripped JPEG, or `null` when the bytes are not a well-formed JPEG up to its scan. */
export function stripJpeg(b: Uint8Array): Uint8Array | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let o = 2;
  let sawScan = false;
  while (o + 2 <= b.length) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1] ?? 0;
    if (marker === 0xff) {
      o += 1;
      continue;
    }
    if (marker === 0xd9) {
      if (!sawScan) return null;
      parts.push(b.subarray(o, o + 2));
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
      const end = scanEnd(b, o + 2 + len);
      parts.push(b.subarray(o, end));
      sawScan = true;
      o = end;
      continue;
    }
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const id = isApp ? JPEG_KEEP_APP.get(marker) : undefined;
    const drop =
      marker === 0xfe || (isApp && (id === undefined || !startsWith(b, o + 4, o + 2 + len, id)));
    if (!drop) parts.push(b.subarray(o, o + 2 + len));
    o += 2 + len;
  }
  return sawScan ? concat(parts) : null;
}

/** The eight-byte PNG file signature; all of it must match (S1 fix round 1, nit 5). */
const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The stripped PNG, or `null` when the signature or chunk structure is broken or `IEND` is missing. */
export function stripPng(b: Uint8Array): Uint8Array | null {
  if (!startsWith(b, 0, b.length, PNG_SIGNATURE)) return null;
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let o = 8;
  let sawEnd = false;
  while (o + 12 <= b.length) {
    const len = u32(b, o);
    const end = o + 12 + len;
    if (end > b.length) return null;
    const type = String.fromCharCode(b[o + 4] ?? 0, b[o + 5] ?? 0, b[o + 6] ?? 0, b[o + 7] ?? 0);
    const critical = ((b[o + 4] ?? 0) & 0x20) === 0;
    if (critical && !PNG_CRITICAL.has(type)) return null;
    if (critical || PNG_KEEP_ANCILLARY.has(type)) parts.push(b.subarray(o, end));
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
