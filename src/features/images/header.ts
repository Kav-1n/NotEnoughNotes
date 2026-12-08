/**
 * Bounded, zero-dependency image header reader (spec Deliverable 2, I3). It reads at most `MAX_HEADER_SCAN_BYTES`
 * from the start of a file and returns the pixel size, the JPEG EXIF orientation and whether the image has alpha.
 */
import { MAX_HEADER_SCAN_BYTES } from './constants';

export type ImageFormat = 'png' | 'jpeg' | 'webp' | 'heic';

export interface ImageHeaderInfo {
  readonly format: ImageFormat;
  /** Stored pixel size, before the EXIF orientation is applied. */
  readonly width: number;
  readonly height: number;
  /** JPEG EXIF Orientation `1`..`8`; `1` for every other source. */
  readonly orientation: number;
  readonly hasAlpha: boolean;
  /** Size after the orientation: `5`..`8` swap the axes. */
  readonly uprightWidth: number;
  readonly uprightHeight: number;
}

function u16be(b: Uint8Array, o: number): number {
  return ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);
}
function u32be(b: Uint8Array, o: number): number {
  return (
    ((b[o] ?? 0) * 0x1000000 +
      ((b[o + 1] ?? 0) << 16) +
      ((b[o + 2] ?? 0) << 8) +
      (b[o + 3] ?? 0)) >>>
    0
  );
}
function u16le(b: Uint8Array, o: number): number {
  return (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8);
}
function u24le(b: Uint8Array, o: number): number {
  return (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8) | ((b[o + 2] ?? 0) << 16);
}
function u32le(b: Uint8Array, o: number): number {
  return (u16le(b, o) | (u16le(b, o + 2) << 16)) >>> 0;
}
function ascii(b: Uint8Array, o: number, n: number): string {
  let s = '';
  for (let i = 0; i < n; i += 1) s += String.fromCharCode(b[o + i] ?? 0);
  return s;
}

function finish(
  format: ImageFormat,
  width: number,
  height: number,
  orientation: number,
  hasAlpha: boolean,
): ImageHeaderInfo | null {
  if (!(width > 0 && height > 0)) return null;
  const o = orientation >= 1 && orientation <= 8 ? orientation : 1;
  const swap = o >= 5;
  return {
    format,
    width,
    height,
    orientation: o,
    hasAlpha,
    uprightWidth: swap ? height : width,
    uprightHeight: swap ? width : height,
  };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function parsePng(b: Uint8Array): ImageHeaderInfo | null {
  if (b.length < 33 || ascii(b, 12, 4) !== 'IHDR') return null;
  const width = u32be(b, 16);
  const height = u32be(b, 20);
  const colourType = b[25] ?? 0;
  let alpha = colourType === 4 || colourType === 6;
  let o = 8;
  while (!alpha && o + 8 <= b.length) {
    const len = u32be(b, o);
    const type = ascii(b, o + 4, 4);
    if (type === 'tRNS') alpha = true;
    if (type === 'IDAT' || type === 'IEND') break;
    o += 12 + len;
  }
  return finish('png', width, height, 1, alpha);
}

/** EXIF `Orientation` from a TIFF block (`o` is the offset of the TIFF header), or `1`. */
function tiffOrientation(b: Uint8Array, o: number, end: number): number {
  const little = ascii(b, o, 2) === 'II';
  if (!little && ascii(b, o, 2) !== 'MM') return 1;
  const r16 = (p: number): number => (little ? u16le(b, p) : u16be(b, p));
  const r32 = (p: number): number => (little ? u32le(b, p) : u32be(b, p));
  if (r16(o + 2) !== 42) return 1;
  const ifd = o + r32(o + 4);
  if (ifd + 2 > end) return 1;
  const count = r16(ifd);
  for (let i = 0; i < count; i += 1) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > end) break;
    if (r16(e) === 0x0112) {
      // TIFF type 4 (LONG) keeps the value in all four bytes (right-aligned in big-endian files).
      const v = r16(e + 2) === 4 ? r32(e + 8) : r16(e + 8);
      return v >= 1 && v <= 8 ? v : 1;
    }
  }
  return 1;
}

function parseJpeg(b: Uint8Array): ImageHeaderInfo | null {
  let o = 2;
  let width = 0;
  let height = 0;
  let orientation = 1;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) {
      o += 1;
      continue;
    }
    const marker = b[o + 1] ?? 0;
    if (marker === 0xff) {
      o += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      o += 2;
      continue;
    }
    if (marker === 0xd9) break;
    const len = u16be(b, o + 2);
    if (len < 2) break;
    if (marker === 0xda) break;
    const body = o + 4;
    const end = Math.min(o + 2 + len, b.length);
    if (marker === 0xe1 && ascii(b, body, 4) === 'Exif' && b[body + 4] === 0) {
      orientation = tiffOrientation(b, body + 6, end);
    }
    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof && width === 0) {
      height = u16be(b, body + 1);
      width = u16be(b, body + 3);
    }
    o += 2 + len;
  }
  return finish('jpeg', width, height, orientation, false);
}

function parseWebp(b: Uint8Array): ImageHeaderInfo | null {
  let o = 12;
  while (o + 8 <= b.length) {
    const type = ascii(b, o, 4);
    const len = u32le(b, o + 4);
    const d = o + 8;
    if (type === 'VP8X') {
      const flags = b[d] ?? 0;
      return finish('webp', u24le(b, d + 4) + 1, u24le(b, d + 7) + 1, 1, (flags & 0x10) !== 0);
    }
    if (type === 'VP8L') {
      if (b[d] !== 0x2f) return null;
      const bits = u32le(b, d + 1);
      return finish(
        'webp',
        (bits & 0x3fff) + 1,
        ((bits >>> 14) & 0x3fff) + 1,
        1,
        ((bits >>> 28) & 1) === 1,
      );
    }
    if (type === 'VP8 ') {
      if (b[d + 3] !== 0x9d || b[d + 4] !== 0x01 || b[d + 5] !== 0x2a) return null;
      return finish('webp', u16le(b, d + 6) & 0x3fff, u16le(b, d + 8) & 0x3fff, 1, false);
    }
    o = d + len + (len % 2);
  }
  return null;
}

const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1', 'avif'];

/** What the leading bytes say the file is, or `null` (HEIC and HEIF are recognised but their size needs a decode). */
export function sniffFormat(b: Uint8Array): ImageFormat | null {
  if (b.length >= 8 && PNG_SIGNATURE.every((v, i) => b[i] === v)) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp' && HEIF_BRANDS.includes(ascii(b, 8, 4)))
    return 'heic';
  return null;
}

/** Parses already-read bytes; `null` when the format is unknown or no size lies inside them. */
export function parseImageHeader(bytes: Uint8Array): ImageHeaderInfo | null {
  const b = bytes.length > MAX_HEADER_SCAN_BYTES ? bytes.subarray(0, MAX_HEADER_SCAN_BYTES) : bytes;
  switch (sniffFormat(b)) {
    case 'png':
      return parsePng(b);
    case 'jpeg':
      return parseJpeg(b);
    case 'webp':
      return parseWebp(b);
    default:
      return null;
  }
}

/** Reads the head of `file` (at most `MAX_HEADER_SCAN_BYTES`) and parses it. */
export async function readImageHeader(file: Blob): Promise<ImageHeaderInfo | null> {
  const head = await file.slice(0, MAX_HEADER_SCAN_BYTES).arrayBuffer();
  return parseImageHeader(new Uint8Array(head));
}
