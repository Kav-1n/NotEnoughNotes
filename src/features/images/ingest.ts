/**
 * Image ingest (spec Deliverables 2 and 3): normalises a picked, pasted or dropped file to JPEG or PNG bytes,
 * deduplicates them in the `BlobStore`, and inserts the items in ONE undo step with `registerAsset` before
 * `createItem` (D5).
 */
import type { PagesApi, SelectionApi } from '@/engine';
import { LOCAL_ORIGIN, orderBetween } from '@/model';
import type { BlobStore } from '@/storage';
import {
  BESIDE_GAP_PT,
  IMAGE_EXTENSIONS,
  IMAGE_MIME_TYPES,
  INITIAL_MAX_PT,
  INITIAL_PAGE_FRACTION,
  JPEG_ENCODE_QUALITY,
  MAX_IMAGE_EDGE_PX,
  PASTE_OFFSET_PT,
} from './constants';
import type { DecodedImage, ImageCodec } from './codec';
import { readImageHeader, sniffFormat, type ImageHeaderInfo } from './header';
import { stripImageMetadata } from './strip';

export interface NormalizedImage {
  readonly blob: Blob;
  readonly mime: 'image/jpeg' | 'image/png';
  /** Upright pixel size. */
  readonly px: { readonly w: number; readonly h: number };
}

/** The file is not a decodable image (shown as `state.importError`). */
export class ImageImportError extends Error {
  constructor(message = 'The image could not be decoded.') {
    super(message);
    this.name = 'ImageImportError';
  }
}

/**
 * The MIME type to treat `file` as: its own, or one derived from the extension when it is empty. Only the table's
 * own keys count, so a name such as `x.__proto__` or `x.constructor` gets `null`, not an inherited value (S1-F3).
 */
export function acceptedImageMime(
  file: Pick<Blob, 'type'> & { readonly name?: string },
): string | null {
  const type = file.type.toLowerCase();
  if ((IMAGE_MIME_TYPES as readonly string[]).includes(type)) return type;
  if (type !== '') return null;
  const ext = file.name?.split('.').pop()?.toLowerCase() ?? '';
  return Object.hasOwn(IMAGE_EXTENSIONS, ext) ? (IMAGE_EXTENSIONS[ext] ?? null) : null;
}

/** `accepts` of the paste source: true when any type is an accepted image MIME type. */
export function acceptsImageTypes(types: readonly string[]): boolean {
  return types.some((t) => (IMAGE_MIME_TYPES as readonly string[]).includes(t.toLowerCase()));
}

async function verifyDecodes(codec: ImageCodec, blob: Blob): Promise<boolean> {
  let decoded: DecodedImage | null = null;
  try {
    decoded = await codec.decode(blob);
    return decoded.width > 0 && decoded.height > 0;
  } catch {
    return false;
  } finally {
    decoded?.close();
  }
}

function fitLongEdge(w: number, h: number): { w: number; h: number } {
  const longest = Math.max(w, h);
  if (longest <= MAX_IMAGE_EDGE_PX) return { w, h };
  const scale = MAX_IMAGE_EDGE_PX / longest;
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/**
 * ADR-0005 §7 as amended: a JPEG with EXIF orientation 1, or a PNG, whose upright long edge is within 4096 px is stored
 * byte for byte after a lossless metadata strip (verified by decoding); everything else re-encodes upright.
 */
export async function decodeAndNormalizeImage(
  file: Blob & { readonly name?: string },
  codec: ImageCodec,
): Promise<NormalizedImage> {
  const declared = acceptedImageMime(file);
  if (declared === null) throw new ImageImportError('Unsupported image type.');
  const info: ImageHeaderInfo | null = await readImageHeader(file);
  const longest = info === null ? 0 : Math.max(info.uprightWidth, info.uprightHeight);

  if (
    info !== null &&
    (info.format === 'png' || (info.format === 'jpeg' && info.orientation === 1))
  ) {
    if (longest <= MAX_IMAGE_EDGE_PX) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const stripped = stripImageMetadata(bytes, info.format);
      if (stripped !== null) {
        const mime = info.format === 'png' ? 'image/png' : 'image/jpeg';
        const blob = new Blob([stripped as BlobPart], { type: mime });
        if (await verifyDecodes(codec, blob)) {
          return { blob, mime, px: { w: info.uprightWidth, h: info.uprightHeight } };
        }
      }
    }
  }

  // Re-encode upright.
  const target = info === null ? null : fitLongEdge(info.uprightWidth, info.uprightHeight);
  const resize =
    info !== null && target !== null && longest > MAX_IMAGE_EDGE_PX
      ? { width: target.w, height: target.h }
      : undefined;
  let decoded: DecodedImage;
  try {
    decoded = await codec.decode(file, resize);
  } catch {
    throw new ImageImportError();
  }
  try {
    const fit = fitLongEdge(decoded.width, decoded.height);
    const sniffed = sniffFormat(new Uint8Array(await file.slice(0, 32).arrayBuffer()));
    const isPng = info?.format === 'png' || sniffed === 'png' || declared === 'image/png';
    const mime: 'image/png' | 'image/jpeg' =
      isPng || info?.hasAlpha === true ? 'image/png' : 'image/jpeg';
    let out: Blob;
    try {
      out = await codec.encode(decoded, fit.w, fit.h, mime, JPEG_ENCODE_QUALITY);
    } catch {
      throw new ImageImportError();
    }
    return { blob: out, mime, px: { w: fit.w, h: fit.h } };
  } finally {
    decoded.close();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Placement and insertion
// ---------------------------------------------------------------------------------------------------------------

export interface InsertTarget {
  readonly pageId: string;
  /** Page pt the image is centred on. */
  readonly at: { readonly x: number; readonly y: number };
  /** A B5 text box the image goes beside. */
  readonly besideItemId?: string | null;
}

export interface InsertEnv {
  readonly pages: Pick<PagesApi, 'bounds' | 'edit' | 'notebook' | 'page'>;
  readonly selection: Pick<SelectionApi, 'set'>;
  readonly blobStore: Pick<BlobStore, 'put'>;
  readonly codec: ImageCodec;
  readonly readOnly: () => boolean;
  announce(message: string): void;
  /** `state.importError` toast for a file that could not be imported. */
  onImportError(filename: string): void;
  readonly insertedAnnouncement: () => string;
}

export interface PlacedFrame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rot: 0;
}

/** Initial frame: fits `min(page * 0.6, 360)` pt, true aspect ratio, never enlarged past its pixel size. */
export function initialSize(
  px: { readonly w: number; readonly h: number },
  page: { readonly w: number; readonly h: number },
): { w: number; h: number } {
  const maxW = Math.min(page.w * INITIAL_PAGE_FRACTION, INITIAL_MAX_PT);
  const maxH = Math.min(page.h * INITIAL_PAGE_FRACTION, INITIAL_MAX_PT);
  const scale = Math.min(maxW / px.w, maxH / px.h, 1);
  return { w: px.w * scale, h: px.h * scale };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}

/** Frame for the `index`-th image of an insert, centred on `centre` (cascading), clamped to the page. */
export function placeFrame(
  size: { readonly w: number; readonly h: number },
  page: { readonly w: number; readonly h: number },
  centre: { readonly x: number; readonly y: number },
  index: number,
): PlacedFrame {
  const cx = centre.x + index * PASTE_OFFSET_PT;
  const cy = centre.y + index * PASTE_OFFSET_PT;
  return {
    x: clamp(cx - size.w / 2, 0, page.w - size.w),
    y: clamp(cy - size.h / 2, 0, page.h - size.h),
    w: size.w,
    h: size.h,
    rot: 0,
  };
}

/** Top-left beside a text box: to its right when it fits on the page, else below it (spec Deliverable 3). */
export function besideFrame(
  size: { readonly w: number; readonly h: number },
  page: { readonly w: number; readonly h: number },
  box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  index: number,
): PlacedFrame {
  const right = box.x + box.w + BESIDE_GAP_PT;
  const fits = right + size.w <= page.w;
  const x = (fits ? right : box.x) + index * PASTE_OFFSET_PT;
  const y = (fits ? box.y : box.y + box.h + BESIDE_GAP_PT) + index * PASTE_OFFSET_PT;
  return {
    x: clamp(x, 0, page.w - size.w),
    y: clamp(y, 0, page.h - size.h),
    w: size.w,
    h: size.h,
    rot: 0,
  };
}

/**
 * Imports `files` as image items on one page in a single undo step. Returns the ids of the new items (empty when
 * nothing was imported, the notebook is read-only or the page is not open).
 */
export async function insertImageFiles(
  env: InsertEnv,
  files: readonly (Blob & { readonly name?: string })[],
  target: InsertTarget,
): Promise<string[]> {
  if (env.readOnly()) return [];
  const page = env.pages.bounds(target.pageId);
  if (page === null) return [];
  const prepared: { image: NormalizedImage; sha256: string }[] = [];
  for (const file of files) {
    try {
      const image = await decodeAndNormalizeImage(file, env.codec);
      const sha256 = await env.blobStore.put(image.blob, image.mime);
      prepared.push({ image, sha256 });
    } catch (err) {
      if (!(err instanceof ImageImportError)) {
        console.error('[images] import failed', err);
      }
      env.onImportError(file.name === undefined || file.name === '' ? 'image' : file.name);
    }
  }
  if (prepared.length === 0) return [];
  const created: string[] = [];
  const result = env.pages.edit(target.pageId, 'image.insert', (accessor) => {
    const notebook = env.pages.notebook();
    const box =
      target.besideItemId === undefined || target.besideItemId === null
        ? null
        : (accessor.item(target.besideItemId)?.frame ?? null);
    let lastZ =
      accessor
        .items()
        .filter((i) => i.kind === 'image')
        .at(-1)?.z ?? null;
    prepared.forEach(({ image, sha256 }, index) => {
      const size = initialSize(image.px, { w: page.w, h: page.h });
      const frame =
        box === null
          ? placeFrame(size, page, target.at, index)
          : besideFrame(size, page, box, index);
      notebook?.registerAsset(
        { sha256, kind: 'image', mime: image.mime, bytes: image.blob.size },
        LOCAL_ORIGIN,
      );
      const z = orderBetween(lastZ, null);
      lastZ = z;
      const item = accessor.createItem(
        { kind: 'image', frame, z, blob: sha256, crop: null, px: image.px, mime: image.mime },
        LOCAL_ORIGIN,
      );
      created.push(item.id);
    });
    return created.length;
  });
  if (result === null || created.length === 0) return [];
  env.selection.set({ empty: false, pageId: target.pageId, strokeIds: [], itemIds: created });
  env.announce(env.insertedAnnouncement());
  return created;
}
