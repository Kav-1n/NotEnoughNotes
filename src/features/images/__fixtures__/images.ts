/** Byte-level image fixtures and a fake codec for the B6 tests (no real decoder in Node or jsdom). */
import type { DecodedImage, ImageCodec } from '../codec';

const enc = (s: string): number[] => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i));
const be16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
const be32 = (n: number): number[] => [
  (n >>> 24) & 0xff,
  (n >>> 16) & 0xff,
  (n >>> 8) & 0xff,
  n & 0xff,
];
const le16 = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff];
const le32 = (n: number): number[] => [
  n & 0xff,
  (n >> 8) & 0xff,
  (n >> 16) & 0xff,
  (n >>> 24) & 0xff,
];

function segment(marker: number, body: readonly number[]): number[] {
  return [0xff, marker, ...be16(body.length + 2), ...body];
}

/** TIFF block with one `Orientation` entry; `SHORT` (type 3) or `LONG` (type 4), either byte order. */
function exifBody(
  orientation: number,
  extra: readonly number[] = [],
  layout: { readonly bigEndian?: boolean; readonly long?: boolean } = {},
): number[] {
  const be = layout.bigEndian === true;
  const long = layout.long === true;
  const u16 = be ? be16 : le16;
  const u32 = be ? be32 : le32;
  return [
    ...enc('Exif'),
    0,
    0,
    ...enc(be ? 'MM' : 'II'),
    ...u16(42),
    ...u32(8),
    ...u16(1),
    ...u16(0x0112),
    ...u16(long ? 4 : 3),
    ...u32(1),
    ...(long ? u32(orientation) : [...u16(orientation), 0, 0]),
    ...u32(0),
    ...extra,
  ];
}

export interface JpegOptions {
  readonly width: number;
  readonly height: number;
  readonly orientation?: number;
  /** Byte order and TIFF type of the orientation entry (default little-endian `SHORT`). */
  readonly exifLayout?: { readonly bigEndian?: boolean; readonly long?: boolean };
  readonly gps?: boolean;
  readonly icc?: boolean;
  readonly iptc?: boolean;
  readonly comment?: boolean;
}

export const GPS_MARKER = 'GPSLatitude-51.5';
export const ICC_MARKER = 'ICC_PROFILE';
export const SCAN_BYTES = [0x12, 0x34, 0x56, 0x78, 0xff, 0x00, 0x9a];

export function makeJpeg(o: JpegOptions): Uint8Array {
  const bytes: number[] = [
    0xff,
    0xd8,
    ...segment(0xe0, [...enc('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
  ];
  if (o.orientation !== undefined || o.gps === true) {
    bytes.push(
      ...segment(
        0xe1,
        exifBody(o.orientation ?? 1, o.gps === true ? enc(GPS_MARKER) : [], o.exifLayout),
      ),
    );
  }
  if (o.icc === true) bytes.push(...segment(0xe2, [...enc(ICC_MARKER), 0, 1, 1, 9, 9, 9]));
  if (o.iptc === true) bytes.push(...segment(0xed, [...enc('Photoshop 3.0'), 0, 8, 66, 73, 77]));
  if (o.comment === true) bytes.push(...segment(0xfe, enc('shot at home')));
  bytes.push(...segment(0xdb, [0, ...new Array<number>(64).fill(8)]));
  bytes.push(...segment(0xc0, [8, ...be16(o.height), ...be16(o.width), 1, 1, 0x11, 0]));
  bytes.push(...segment(0xda, [1, 1, 0, 0, 63, 0]), ...SCAN_BYTES, 0xff, 0xd9);
  return Uint8Array.from(bytes);
}

function crc32(data: Uint8Array): number {
  let c = ~0;
  for (const byte of data) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type: string, body: readonly number[]): number[] {
  const typed = Uint8Array.from([...enc(type), ...body]);
  return [...be32(body.length), ...typed, ...be32(crc32(typed))];
}

export interface PngOptions {
  readonly width: number;
  readonly height: number;
  /** 6 = RGBA, 2 = RGB. */
  readonly colourType?: 2 | 6;
  readonly text?: boolean;
  readonly exif?: boolean;
}

export const PNG_TEXT_MARKER = 'Author';

export function makePng(o: PngOptions): Uint8Array {
  const bytes: number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  bytes.push(
    ...chunk('IHDR', [...be32(o.width), ...be32(o.height), 8, o.colourType ?? 2, 0, 0, 0]),
  );
  if (o.text === true) bytes.push(...chunk('tEXt', [...enc(PNG_TEXT_MARKER), 0, ...enc('Kav1n')]));
  if (o.exif === true) bytes.push(...chunk('eXIf', [...enc('MM'), 0, 42, 0, 0, 0, 8]));
  bytes.push(...chunk('IDAT', [0x78, 0x9c, 0x63, 0, 0, 0, 2, 0, 1]));
  bytes.push(...chunk('IEND', []));
  return Uint8Array.from(bytes);
}

export function makeWebp(width: number, height: number, alpha: boolean): Uint8Array {
  const w = width - 1;
  const h = height - 1;
  const vp8x = [
    alpha ? 0x10 : 0,
    0,
    0,
    0,
    w & 0xff,
    (w >> 8) & 0xff,
    (w >> 16) & 0xff,
    h & 0xff,
    (h >> 8) & 0xff,
    (h >> 16) & 0xff,
  ];
  const body = [
    ...enc('WEBP'),
    ...enc('VP8X'),
    ...le32(vp8x.length),
    ...vp8x,
    ...enc('VP8 '),
    ...le32(4),
    0,
    0,
    0,
    0,
  ];
  return Uint8Array.from([...enc('RIFF'), ...le32(body.length), ...body]);
}

export function makeHeic(): Uint8Array {
  return Uint8Array.from([
    ...be32(24),
    ...enc('ftyp'),
    ...enc('heic'),
    0,
    0,
    0,
    0,
    ...enc('mif1'),
    ...enc('heic'),
  ]);
}

export function blobOf(bytes: Uint8Array, type: string, name?: string): File {
  return new File([bytes as BlobPart], name ?? 'image', { type });
}

export function indexOfBytes(haystack: Uint8Array, needle: string): number {
  const n = enc(needle);
  outer: for (let i = 0; i + n.length <= haystack.length; i += 1) {
    for (let j = 0; j < n.length; j += 1) if (haystack[i + j] !== n[j]) continue outer;
    return i;
  }
  return -1;
}

export interface FakeCodecOptions {
  /** Pixel size `decode` reports for a file (default 800 × 600). */
  readonly size?: (blob: Blob) => { width: number; height: number };
  /** Rejects decoding when it returns true. */
  readonly failDecode?: (blob: Blob) => boolean;
  readonly failEncode?: boolean;
}

export interface FakeCodec extends ImageCodec {
  readonly decodes: Blob[];
  readonly resizes: ({ width: number; height: number } | undefined)[];
  readonly encodes: { width: number; height: number; mime: string }[];
  readonly closed: number[];
  /** Number of decoded images not yet closed. */
  open(): number;
}

export function createFakeCodec(options: FakeCodecOptions = {}): FakeCodec {
  const decodes: Blob[] = [];
  const resizes: ({ width: number; height: number } | undefined)[] = [];
  const encodes: { width: number; height: number; mime: string }[] = [];
  const closed: number[] = [];
  let nextId = 0;
  let opened = 0;
  return {
    decodes,
    resizes,
    encodes,
    closed,
    open: () => opened - closed.length,
    decode(blob, resize) {
      decodes.push(blob);
      resizes.push(resize);
      if (options.failDecode?.(blob) === true) throw new Error('decode failed');
      const size = resize ?? options.size?.(blob) ?? { width: 800, height: 600 };
      const id = nextId;
      nextId += 1;
      opened += 1;
      const image: DecodedImage = {
        width: size.width,
        height: size.height,
        source: { id } as unknown as CanvasImageSource,
        close: () => {
          closed.push(id);
        },
      };
      return Promise.resolve(image);
    },
    encode(_src, width, height, mime) {
      if (options.failEncode === true) return Promise.reject(new Error('encode failed'));
      encodes.push({ width, height, mime });
      return Promise.resolve(
        new Blob([`encoded:${mime}:${String(width)}x${String(height)}`], { type: mime }),
      );
    },
  };
}
