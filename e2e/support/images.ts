import { invokeAction } from './selection.ts';
import { expect, type Page } from './test.ts';

/** Minimal browser types for `page.evaluate` bodies (the e2e project has no DOM lib). */
interface Ctx2d {
  fillStyle: string;
  fillRect(x: number, y: number, w: number, h: number): void;
}
interface CanvasLike {
  width: number;
  height: number;
  getContext(kind: string): Ctx2d | null;
  toBlob(cb: (b: BlobLike | null) => void, mime: string, quality: number): void;
}
interface BlobLike {
  arrayBuffer(): Promise<ArrayBuffer>;
}
interface DataTransferLike {
  items: { add(file: unknown): void };
}
interface TargetLike {
  dispatchEvent(e: unknown): boolean;
}
interface Browser {
  document: {
    createElement(tag: string): CanvasLike;
    activeElement: TargetLike | null;
    body: TargetLike;
    elementFromPoint(x: number, y: number): TargetLike | null;
  };
  DataTransfer: new () => DataTransferLike;
  File: new (parts: unknown[], name: string, init: { type: string }) => unknown;
  ClipboardEvent: new (type: string, init: Record<string, unknown>) => unknown;
  DragEvent: new (type: string, init: Record<string, unknown>) => { defaultPrevented: boolean };
}

export interface ImageItemHook {
  readonly id: string;
  readonly blob: string;
  readonly mime: string;
  readonly px: { readonly w: number; readonly h: number } | readonly [number, number];
  readonly crop: { x: number; y: number; w: number; h: number } | null;
  readonly frame: { x: number; y: number; w: number; h: number; rot: number };
  readonly z: string;
}

interface ImagesHooks {
  items(): readonly ImageItemHook[];
  hasBlob(sha256: string): Promise<boolean>;
  blobBase64(sha256: string): Promise<string | null>;
}

export interface TestImage {
  readonly name: string;
  readonly mimeType: string;
  readonly buffer: Buffer;
}

export interface MakeImageOptions {
  readonly name?: string;
  readonly width?: number;
  readonly height?: number;
  readonly mime?: 'image/jpeg' | 'image/png';
  readonly color?: string;
  readonly exif?: { readonly orientation?: number; readonly gps?: boolean };
}

/** Builds an APP1 Exif segment (big-endian TIFF): optional Orientation and a GPS IFD with a latitude reference. */
function exifSegment(orientation: number | undefined, gps: boolean): Buffer {
  const entries: Buffer[] = [];
  const gpsOffset = 8 + 2 + (orientation === undefined ? 0 : 12) + (gps ? 12 : 0) + 4;
  if (orientation !== undefined) {
    const e = Buffer.alloc(12);
    e.writeUInt16BE(0x0112, 0);
    e.writeUInt16BE(3, 2);
    e.writeUInt32BE(1, 4);
    e.writeUInt16BE(orientation, 8);
    entries.push(e);
  }
  if (gps) {
    const e = Buffer.alloc(12);
    e.writeUInt16BE(0x8825, 0);
    e.writeUInt16BE(4, 2);
    e.writeUInt32BE(1, 4);
    e.writeUInt32BE(gpsOffset, 8);
    entries.push(e);
  }
  const ifd0 = Buffer.alloc(2 + entries.length * 12 + 4);
  ifd0.writeUInt16BE(entries.length, 0);
  entries.forEach((e, i) => e.copy(ifd0, 2 + i * 12));
  const parts = [Buffer.from('MM\0*\0\0\0\b', 'latin1'), ifd0];
  if (gps) {
    const g = Buffer.alloc(2 + 12 + 4);
    g.writeUInt16BE(1, 0);
    g.writeUInt16BE(1, 2); // GPSLatitudeRef
    g.writeUInt16BE(2, 4);
    g.writeUInt32BE(2, 6);
    g.write('N\0', 10, 'latin1');
    parts.push(g);
  }
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), ...parts]);
  const header = Buffer.alloc(4);
  header.writeUInt16BE(0xffe1, 0);
  header.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([header, body]);
}

/** A real, decodable image drawn by the browser; JPEGs can carry an EXIF Orientation and a GPS block. */
export async function makeImage(page: Page, opts: MakeImageOptions = {}): Promise<TestImage> {
  const width = opts.width ?? 320;
  const height = opts.height ?? 240;
  const mime = opts.mime ?? 'image/jpeg';
  const color = opts.color ?? '#d95a4e';
  const b64 = await page.evaluate(
    async ({ width: w, height: h, mime: m, color: c }) => {
      const g = globalThis as unknown as Browser;
      const canvas = g.document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w / 4, h / 4);
      const blob = await new Promise<BlobLike | null>((resolve) => {
        canvas.toBlob(resolve, m, 0.92);
      });
      if (blob === null) throw new Error('encode failed');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    },
    { width, height, mime, color },
  );
  let buffer = Buffer.from(b64, 'base64');
  if (mime === 'image/jpeg' && opts.exif !== undefined) {
    buffer = Buffer.concat([
      buffer.subarray(0, 2),
      exifSegment(opts.exif.orientation, opts.exif.gps === true),
      buffer.subarray(2),
    ]);
  }
  const ext = mime === 'image/png' ? 'png' : 'jpg';
  return { name: opts.name ?? `photo.${ext}`, mimeType: mime, buffer };
}

export function imageItems(page: Page): Promise<readonly ImageItemHook[]> {
  return page.evaluate(() => {
    const hooks = (globalThis as unknown as { __nen: { images?: ImagesHooks } }).__nen.images;
    return hooks ? hooks.items() : [];
  });
}

/** Waits until the current page holds `count` image items. */
export async function expectImageCount(page: Page, count: number): Promise<void> {
  await expect.poll(async () => (await imageItems(page)).length, { timeout: 15_000 }).toBe(count);
}

export function blobBytes(page: Page, sha256: string): Promise<Buffer | null> {
  return page
    .evaluate(async (sha) => {
      const hooks = (globalThis as unknown as { __nen: { images?: ImagesHooks } }).__nen.images;
      return hooks ? hooks.blobBase64(sha) : null;
    }, sha256)
    .then((b64) => (b64 === null ? null : Buffer.from(b64, 'base64')));
}

/** Runs the Insert image action and answers its native file chooser with `files` (or cancels with `[]`). */
export async function insertViaPicker(page: Page, files: readonly TestImage[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  const done = invokeAction(page, 'image.insert', undefined, 'toolbar');
  await (await chooser).setFiles([...files]);
  await done;
}

/** Deletes the stored bytes of a blob from IndexedDB, as if the file had never been downloaded to this device. */
export function deleteStoredBlob(page: Page, sha256: string): Promise<void> {
  return page.evaluate(async (sha) => {
    const hooks = (
      globalThis as unknown as {
        __nen: {
          services?: {
            services: {
              store: {
                tx(
                  stores: string[],
                  mode: 'readwrite',
                  fn: (tx: {
                    objectStore(name: string): { delete(key: string): Promise<void> };
                  }) => Promise<void>,
                ): Promise<void>;
              };
            };
          };
        };
      }
    ).__nen.services;
    if (!hooks) throw new Error('no services hooks');
    await hooks.services.store.tx(['blobs'], 'readwrite', (tx) =>
      tx.objectStore('blobs').delete(sha),
    );
  }, sha256);
}

/** Dispatches a paste with `files` on the focused element (or the viewport). */
export function pasteFiles(page: Page, files: readonly TestImage[]): Promise<void> {
  return page.evaluate(
    (list) => {
      const g = globalThis as unknown as Browser;
      const dt = new g.DataTransfer();
      for (const f of list) {
        const bytes = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
        dt.items.add(new g.File([bytes], f.name, { type: f.mimeType }));
      }
      const target = g.document.activeElement ?? g.document.body;
      target.dispatchEvent(
        new g.ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
      );
    },
    files.map((f) => ({ name: f.name, mimeType: f.mimeType, b64: f.buffer.toString('base64') })),
  );
}

/** Dispatches dragover then drop of `files` at a client point. */
export function dropFiles(
  page: Page,
  at: { x: number; y: number },
  files: readonly TestImage[],
): Promise<boolean> {
  return page.evaluate(
    ({ at: p, list }) => {
      const g = globalThis as unknown as Browser;
      const dt = new g.DataTransfer();
      for (const f of list) {
        const bytes = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
        dt.items.add(new g.File([bytes], f.name, { type: f.mimeType }));
      }
      const target = g.document.elementFromPoint(p.x, p.y) ?? g.document.body;
      const init = {
        dataTransfer: dt,
        bubbles: true,
        cancelable: true,
        clientX: p.x,
        clientY: p.y,
      };
      target.dispatchEvent(new g.DragEvent('dragover', init));
      const drop = new g.DragEvent('drop', init);
      target.dispatchEvent(drop);
      return drop.defaultPrevented;
    },
    {
      at,
      list: files.map((f) => ({
        name: f.name,
        mimeType: f.mimeType,
        b64: f.buffer.toString('base64'),
      })),
    },
  );
}

/** Counts `navigator.clipboard.read()` calls; when `image` is given, `read()` answers with that image. */
export function stubSystemClipboard(page: Page, image: TestImage | null): Promise<void> {
  return page.evaluate(
    (img) => {
      const g = globalThis as unknown as {
        __clipReads: number;
        navigator: { clipboard: object };
        ClipboardItem: new (data: Record<string, unknown>) => unknown;
        Blob: new (parts: unknown[], init: { type: string }) => unknown;
      };
      g.__clipReads = 0;
      const read = (): Promise<unknown[]> => {
        g.__clipReads += 1;
        if (img === null) return Promise.resolve([]);
        const bytes = Uint8Array.from(atob(img.b64), (c) => c.charCodeAt(0));
        const blob = new g.Blob([bytes], { type: img.mimeType });
        return Promise.resolve([new g.ClipboardItem({ [img.mimeType]: blob })]);
      };
      Object.defineProperty(g.navigator.clipboard, 'read', { value: read, configurable: true });
    },
    image === null
      ? null
      : { b64: image.buffer.toString('base64'), mimeType: image.mimeType, name: image.name },
  );
}

export function clipboardReadCount(page: Page): Promise<number> {
  return page.evaluate(() => (globalThis as unknown as { __clipReads?: number }).__clipReads ?? 0);
}
