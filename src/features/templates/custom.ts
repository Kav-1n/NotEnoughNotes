import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { BlobStore } from '@/storage';
import type { CustomTemplateSpec } from './procedural';
import type { PageSizePt } from './sizes';

export const MAX_CUSTOM_TEMPLATE_BYTES = 20 * 1024 * 1024; // 20 MiB (20,971,520 B)
export const MAX_CUSTOM_TEMPLATE_DIM_PX = 4096;

export const ALLOWED_IMAGE_TEMPLATE_MIMES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

export interface CustomTemplateRecord {
  readonly id: string;
  readonly name: string;
  readonly blob: string;
  readonly mime: string;
  readonly bytes: number;
  readonly sourceKind: 'image' | 'pdf';
  readonly naturalSize: PageSizePt;
  readonly createdAt: number;
}

export interface CustomTemplateDeviceStore {
  get(key: 'pages.customTemplates'): readonly CustomTemplateRecord[];
  set(
    key: 'pages.customTemplates',
    value: readonly CustomTemplateRecord[],
    options?: { readonly strict?: boolean },
  ): Promise<void>;
  subscribe(key: 'pages.customTemplates', listener: () => void): Unsubscribe;
}

export interface ImportImageTemplateDeps {
  readonly blobStore: BlobStore;
  readonly device: CustomTemplateDeviceStore;
  readonly ids: IdFactory;
  readonly clock: Clock;
  /** Optional override for tests where OffscreenCanvas / createImageBitmap are unavailable. */
  readonly reencode?: (file: Blob) => Promise<{
    readonly blob: Blob;
    readonly mime: 'image/jpeg' | 'image/png';
    readonly naturalSize: PageSizePt;
  }>;
}

export type ImportTemplateResult =
  | { readonly ok: true; readonly record: CustomTemplateRecord }
  | {
      readonly ok: false;
      readonly errorKey: 'pages.customTemplateTooLarge' | 'pages.customTemplateInvalidType';
    };

function hasTransparency(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
): boolean {
  try {
    // Sample down to at most 128x128 to keep transparency detection fast on large images.
    const sampleW = Math.min(width, 128);
    const sampleH = Math.min(height, 128);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    for (let i = 3; i < data.length; i += 4) {
      if ((data[i] ?? 255) < 255) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

const ALPHA_CAPABLE_MIMES = new Set([
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

async function sniffImageMime(file: Blob): Promise<string | null> {
  try {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (
      header.length >= 4 &&
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47
    ) {
      return 'image/png';
    }
    if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
      return 'image/jpeg';
    }
    if (
      header.length >= 12 &&
      header[0] === 0x52 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x46 &&
      header[8] === 0x57 &&
      header[9] === 0x45 &&
      header[10] === 0x42 &&
      header[11] === 0x50
    ) {
      return 'image/webp';
    }
    if (
      header.length >= 4 &&
      header[0] === 0x47 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x38
    ) {
      return 'image/gif';
    }
    if (
      header.length >= 12 &&
      header[4] === 0x66 &&
      header[5] === 0x74 &&
      header[6] === 0x79 &&
      header[7] === 0x70
    ) {
      const brand = String.fromCharCode(
        header[8] ?? 0,
        header[9] ?? 0,
        header[10] ?? 0,
        header[11] ?? 0,
      );
      if (brand === 'heic' || brand === 'heix' || brand === 'mif1' || brand === 'hevc') {
        return 'image/heic';
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function defaultReencodeImage(
  file: Blob,
  detectedMime: string,
): Promise<{
  readonly blob: Blob;
  readonly mime: 'image/jpeg' | 'image/png';
  readonly naturalSize: PageSizePt;
}> {
  if (typeof createImageBitmap !== 'function') {
    throw new Error('createImageBitmap unavailable');
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = await createImageBitmap(file);
  }

  try {
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    if (!(srcW > 0) || !(srcH > 0)) {
      throw new Error('Decoded image has zero dimensions');
    }
    const maxDim = Math.max(srcW, srcH);
    const scale = maxDim > MAX_CUSTOM_TEMPLATE_DIM_PX ? MAX_CUSTOM_TEMPLATE_DIM_PX / maxDim : 1;
    const outW = Math.max(1, Math.round(srcW * scale));
    const outH = Math.max(1, Math.round(srcH * scale));
    const keepPng = ALPHA_CAPABLE_MIMES.has(detectedMime);

    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(outW, outH);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('2D context unavailable');
      ctx.drawImage(bitmap, 0, 0, outW, outH);
      const transparent = keepPng || hasTransparency(ctx, outW, outH);
      const mime: 'image/jpeg' | 'image/png' = transparent ? 'image/png' : 'image/jpeg';
      const blob = await canvas.convertToBlob(
        transparent ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.9 },
      );
      return { blob, mime, naturalSize: { w: outW, h: outH } };
    }

    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('2D context unavailable');
      ctx.drawImage(bitmap, 0, 0, outW, outH);
      const transparent = keepPng || hasTransparency(ctx, outW, outH);
      const mime: 'image/jpeg' | 'image/png' = transparent ? 'image/png' : 'image/jpeg';
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => {
            if (result) resolve(result);
            else reject(new Error('Canvas encode failed'));
          },
          mime,
          transparent ? undefined : 0.9,
        );
      });
      return { blob, mime, naturalSize: { w: outW, h: outH } };
    }

    throw new Error('No canvas implementation available');
  } finally {
    bitmap.close();
  }
}

/**
 * Adds a record to the device-local picker list. Rejects when the list cannot be written, after taking the record out
 * again: it would otherwise be listed until reload and then vanish.
 */
export async function addCustomTemplate(
  device: Pick<CustomTemplateDeviceStore, 'get' | 'set'>,
  record: CustomTemplateRecord,
): Promise<void> {
  const existing = device.get('pages.customTemplates');
  try {
    await device.set('pages.customTemplates', [...existing, record], { strict: true });
  } catch (err) {
    await device.set(
      'pages.customTemplates',
      device.get('pages.customTemplates').filter((entry) => entry.id !== record.id),
    );
    throw err;
  }
}

/**
 * Validates, decodes (with EXIF orientation applied and EXIF stripped via re-encode), stores in
 * `BlobStore`, and persists a device-local custom template record in `pages.customTemplates` (PAGE-4, N5).
 * Rejects when storage fails, leaving no record in the list.
 */
export async function importImageTemplate(
  file: Blob,
  name: string,
  deps: ImportImageTemplateDeps,
): Promise<ImportTemplateResult> {
  if (file.size > MAX_CUSTOM_TEMPLATE_BYTES) {
    return { ok: false, errorKey: 'pages.customTemplateTooLarge' };
  }
  let normalizedMime = file.type.toLowerCase().trim();
  if (normalizedMime.length === 0) {
    normalizedMime = (await sniffImageMime(file)) ?? '';
  }
  if (!ALLOWED_IMAGE_TEMPLATE_MIMES.has(normalizedMime)) {
    return { ok: false, errorKey: 'pages.customTemplateInvalidType' };
  }

  let encoded: {
    readonly blob: Blob;
    readonly mime: 'image/jpeg' | 'image/png';
    readonly naturalSize: PageSizePt;
  };
  try {
    encoded = await (deps.reencode
      ? deps.reencode(file)
      : defaultReencodeImage(file, normalizedMime));
  } catch {
    return { ok: false, errorKey: 'pages.customTemplateInvalidType' };
  }

  const sha256 = await deps.blobStore.put(encoded.blob, encoded.mime);
  const trimmedName = name.trim() || 'Custom template';
  const record: CustomTemplateRecord = {
    id: deps.ids.newId(),
    name: trimmedName,
    blob: sha256,
    mime: encoded.mime,
    bytes: encoded.blob.size,
    sourceKind: 'image',
    naturalSize: encoded.naturalSize,
    createdAt: deps.clock.now(),
  };

  await addCustomTemplate(deps.device, record);
  return { ok: true, record };
}

/**
 * Removes a custom template from the device-local picker list only.
 * Pages already using it retain `template.blob` and continue to render across reloads/devices (N5).
 */
export async function deleteCustomTemplate(
  id: string,
  device: CustomTemplateDeviceStore,
): Promise<void> {
  const existing = device.get('pages.customTemplates');
  const next = existing.filter((entry) => entry.id !== id);
  if (next.length !== existing.length) {
    await device.set('pages.customTemplates', next);
  }
}

export function toCustomTemplateSpec(record: CustomTemplateRecord): CustomTemplateSpec {
  return {
    kind: 'custom',
    customId: record.id,
    name: record.name,
    blob: record.blob,
    mime: record.mime,
    bytes: record.bytes,
    sourceKind: record.sourceKind,
    naturalSize: record.naturalSize,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// B7 seams: PDF custom-template importer & Outline sources (PDF-3, N10)
// ---------------------------------------------------------------------------------------------------------------

export type PdfTemplateImporter = (
  file: Blob,
  name: string,
) => Promise<
  | { readonly ok: true; readonly record: CustomTemplateRecord }
  | { readonly ok: false; readonly errorKey: string }
>;

let pdfImporter: PdfTemplateImporter | null = null;
const pdfImporterListeners = new Set<() => void>();

export function registerPdfTemplateImporter(importer: PdfTemplateImporter): Unsubscribe {
  pdfImporter = importer;
  for (const listener of pdfImporterListeners) listener();
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    if (pdfImporter === importer) {
      pdfImporter = null;
      for (const listener of pdfImporterListeners) listener();
    }
  };
}

export function getPdfTemplateImporter(): PdfTemplateImporter | null {
  return pdfImporter;
}

export function subscribePdfTemplateImporter(cb: () => void): Unsubscribe {
  pdfImporterListeners.add(cb);
  return () => {
    pdfImporterListeners.delete(cb);
  };
}

export interface OutlineEntry {
  readonly id: string;
  readonly title: string;
  readonly pageId: string;
  readonly pageNumber: number;
  readonly level: number;
  readonly children?: readonly OutlineEntry[];
}

export interface OutlineSource {
  readonly id: string;
  getEntries(notebookId: string): readonly OutlineEntry[];
  subscribe?(notebookId: string, cb: () => void): Unsubscribe;
}

const outlineSources = new Map<string, OutlineSource>();
const outlineSourceListeners = new Set<() => void>();
let cachedOutlineSources: readonly OutlineSource[] = [];

function publishOutlineSources(): void {
  cachedOutlineSources = Object.freeze([...outlineSources.values()]);
  for (const listener of outlineSourceListeners) listener();
}

export function registerOutlineSource(source: OutlineSource): Unsubscribe {
  outlineSources.set(source.id, source);
  publishOutlineSources();
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    if (outlineSources.get(source.id) === source) {
      outlineSources.delete(source.id);
      publishOutlineSources();
    }
  };
}

export function getOutlineSources(): readonly OutlineSource[] {
  return cachedOutlineSources;
}

export function subscribeOutlineSources(cb: () => void): Unsubscribe {
  outlineSourceListeners.add(cb);
  return () => {
    outlineSourceListeners.delete(cb);
  };
}
