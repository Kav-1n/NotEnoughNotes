/** B6 constants (spec Deliverable 1; ADR-0005 §7 as amended 2026-12-07; ADR-0002 §11). */

/** Longest stored edge in px; larger sources are downscaled while decoding. */
export const MAX_IMAGE_EDGE_PX = 4096;
/** The header reader looks at no more than this many leading bytes (I3). */
export const MAX_HEADER_SCAN_BYTES = 1024 * 1024;
/** Canvas JPEG quality for every re-encode. */
export const JPEG_ENCODE_QUALITY = 0.9;
/** A side shorter than this (pt) is inflated to it for hit-testing and clamped to it on a resize (I7). */
export const MIN_IMAGE_PT = 24;
/** `ImageBitmap` LRU cache budget (decoded RGBA bytes). */
export const BITMAP_CACHE_MAX_BYTES = 48 * 1024 * 1024;
/** Initial frame fits inside `min(page * 0.6, 360)` pt. */
export const INITIAL_MAX_PT = 360;
export const INITIAL_PAGE_FRACTION = 0.6;
/** Offset (pt) between the images of one multi-file insert; equals B3s's paste offset. */
export const PASTE_OFFSET_PT = 16;
/** Gap (pt) between a text box and an image pasted beside it. */
export const BESIDE_GAP_PT = 12;
/** A missing blob shows its message only after this long (ms): a local blob never flashes it. */
export const MISSING_FLASH_MS = 250;
/** Smallest crop edge as a fraction of the source. */
export const MIN_CROP_FRACTION = 0.05;
/** Keyboard steps for a crop handle (fractions of the source). */
export const CROP_STEP = 0.01;
export const CROP_STEP_LARGE = 0.05;

export const IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'image/heif',
] as const;

export const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

/** The id of the `editor.overlay` fill and of the paste source. */
export const IMAGES_PASTE_SOURCE_ID = 'b6.images';
