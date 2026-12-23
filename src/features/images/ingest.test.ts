import { describe, expect, it, vi } from 'vitest';
import type { ItemRecord } from '@/model';
import {
  ImageImportError,
  acceptedImageMime,
  acceptsImageTypes,
  besideFrame,
  decodeAndNormalizeImage,
  initialSize,
  insertImageFiles,
  placeFrame,
  type InsertEnv,
} from './ingest';
import {
  GPS_MARKER,
  blobOf,
  createFakeCodec,
  indexOfBytes,
  makeHeic,
  makeJpeg,
  makePng,
  makeWebp,
} from './__fixtures__/images';

const bytesOf = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer());

describe('decodeAndNormalizeImage', () => {
  it('stores an EXIF-1 JPEG byte for byte after a lossless strip (GPS gone, no re-encode)', async () => {
    const codec = createFakeCodec();
    const src = makeJpeg({ width: 1200, height: 800, orientation: 1, gps: true, icc: true });
    const out = await decodeAndNormalizeImage(blobOf(src, 'image/jpeg', 'a.jpg'), codec);
    expect(out.mime).toBe('image/jpeg');
    expect(out.px).toEqual({ w: 1200, h: 800 });
    expect(indexOfBytes(await bytesOf(out.blob), GPS_MARKER)).toBe(-1);
    expect(codec.encodes).toHaveLength(0);
    expect(codec.closed.length).toBe(codec.decodes.length); // verification bitmap closed
  });

  it('stores a PNG ≤ 4096 px stripped of tEXt/eXIf', async () => {
    const codec = createFakeCodec();
    const out = await decodeAndNormalizeImage(
      blobOf(
        makePng({ width: 300, height: 200, colourType: 6, text: true, exif: true }),
        'image/png',
      ),
      codec,
    );
    expect(out.mime).toBe('image/png');
    expect(indexOfBytes(await bytesOf(out.blob), 'tEXt')).toBe(-1);
    expect(codec.encodes).toHaveLength(0);
  });

  it('re-encodes an orientation-6 JPEG upright', async () => {
    const codec = createFakeCodec({ size: () => ({ width: 3000, height: 4000 }) });
    const out = await decodeAndNormalizeImage(
      blobOf(makeJpeg({ width: 4000, height: 3000, orientation: 6, gps: true }), 'image/jpeg'),
      codec,
    );
    expect(out.mime).toBe('image/jpeg');
    expect(out.px).toEqual({ w: 3000, h: 4000 });
    expect(codec.encodes).toEqual([{ width: 3000, height: 4000, mime: 'image/jpeg' }]);
    expect(indexOfBytes(await bytesOf(out.blob), GPS_MARKER)).toBe(-1);
  });

  it('downscales a > 4096 px image through decode resize options', async () => {
    const codec = createFakeCodec();
    const out = await decodeAndNormalizeImage(
      blobOf(makeJpeg({ width: 8000, height: 6000 }), 'image/jpeg'),
      codec,
    );
    expect(codec.resizes.at(-1)).toEqual({ width: 4096, height: 3072 });
    expect(Math.max(out.px.w, out.px.h)).toBeLessThanOrEqual(4096);
    expect(out.px).toEqual({ w: 4096, h: 3072 });
  });

  it('falls back to canvas re-encoding when the stripped bytes fail to decode', async () => {
    let first = true;
    const codec = createFakeCodec({
      failDecode: () => {
        const fail = first;
        first = false;
        return fail;
      },
    });
    const out = await decodeAndNormalizeImage(
      blobOf(makeJpeg({ width: 100, height: 80 }), 'image/jpeg'),
      codec,
    );
    expect(codec.encodes).toHaveLength(1);
    expect(out.mime).toBe('image/jpeg');
  });

  it('re-encodes opaque WebP as JPEG and alpha WebP as PNG', async () => {
    const opaque = await decodeAndNormalizeImage(
      blobOf(makeWebp(64, 48, false), 'image/webp'),
      createFakeCodec(),
    );
    expect(opaque.mime).toBe('image/jpeg');
    const alpha = await decodeAndNormalizeImage(
      blobOf(makeWebp(64, 48, true), 'image/webp'),
      createFakeCodec(),
    );
    expect(alpha.mime).toBe('image/png');
  });

  it('decodes HEIC in full and stores JPEG; uses the extension when the type is empty', async () => {
    const codec = createFakeCodec();
    const out = await decodeAndNormalizeImage(blobOf(makeHeic(), '', 'IMG_0001.HEIC'), codec);
    expect(out.mime).toBe('image/jpeg');
    expect(codec.decodes).toHaveLength(1);
    expect(acceptedImageMime({ type: '', name: 'x.heif' })).toBe('image/heif');
    expect(acceptedImageMime({ type: 'application/pdf', name: 'x.pdf' })).toBeNull();
  });

  it('rejects files that cannot be decoded', async () => {
    const codec = createFakeCodec({ failDecode: () => true });
    await expect(
      decodeAndNormalizeImage(blobOf(Uint8Array.from([1, 2, 3]), 'image/png'), codec),
    ).rejects.toBeInstanceOf(ImageImportError);
    await expect(
      decodeAndNormalizeImage(blobOf(Uint8Array.from([1]), 'application/pdf'), createFakeCodec()),
    ).rejects.toBeInstanceOf(ImageImportError);
    await expect(
      decodeAndNormalizeImage(
        blobOf(makeWebp(8, 8, false), 'image/webp'),
        createFakeCodec({ failEncode: true }),
      ),
    ).rejects.toBeInstanceOf(ImageImportError);
  });

  it('accepts only image mime types', () => {
    expect(acceptsImageTypes(['text/plain', 'image/png'])).toBe(true);
    expect(acceptsImageTypes(['text/plain', 'application/pdf'])).toBe(false);
  });
});

describe('placement', () => {
  it('fits min(page × 0.6, 360) pt and never enlarges small images', () => {
    expect(initialSize({ w: 4000, h: 2000 }, { w: 612, h: 792 })).toEqual({ w: 360, h: 180 });
    expect(initialSize({ w: 100, h: 50 }, { w: 612, h: 792 })).toEqual({ w: 100, h: 50 });
  });

  it('cascades multiple images and clamps to the page', () => {
    const page = { w: 612, h: 792 };
    const a = placeFrame({ w: 200, h: 100 }, page, { x: 306, y: 396 }, 0);
    const b = placeFrame({ w: 200, h: 100 }, page, { x: 306, y: 396 }, 1);
    expect(b.x - a.x).toBe(16);
    expect(placeFrame({ w: 200, h: 100 }, page, { x: 0, y: 0 }, 0)).toMatchObject({ x: 0, y: 0 });
  });

  it('puts an image to the right of a text box, else below it', () => {
    const page = { w: 612, h: 792 };
    const right = besideFrame({ w: 100, h: 50 }, page, { x: 40, y: 100, w: 200, h: 80 }, 0);
    expect(right).toMatchObject({ x: 252, y: 100 });
    const below = besideFrame({ w: 400, h: 50 }, page, { x: 40, y: 100, w: 200, h: 80 }, 0);
    expect(below).toMatchObject({ x: 40, y: 192 });
  });
});

describe('insertImageFiles (D5)', () => {
  function harness(opts: { readOnly?: boolean; codec?: ReturnType<typeof createFakeCodec> } = {}) {
    const log: string[] = [];
    const created: Record<string, unknown>[] = [];
    const puts: Blob[] = [];
    let edits = 0;
    const edit = vi.fn(<T>(_id: string, label: string, fn: (p: never) => T) => {
      edits += 1;
      log.push(`edit:${label}`);
      const accessor = {
        item: () => null,
        items: () => [] as ItemRecord[],
        createItem: (input: Record<string, unknown>) => {
          log.push('createItem');
          created.push(input);
          return { id: `item-${String(created.length)}` };
        },
      };
      return { value: fn(accessor as never) };
    });
    const set = vi.fn();
    const announce = vi.fn();
    const onImportError = vi.fn();
    const onImportNotSaved = vi.fn();
    const env: InsertEnv = {
      pages: {
        bounds: () => ({ x: 0, y: 0, w: 612, h: 792 }),
        edit: edit as never,
        notebook: () =>
          ({
            registerAsset: (input: { sha256: string }) => {
              log.push(`registerAsset:${input.sha256}`);
            },
          }) as never,
        page: () => null,
      },
      selection: { set },
      blobStore: {
        put: (blob) => {
          puts.push(blob);
          log.push('put');
          return Promise.resolve(`sha-${String(puts.length)}`);
        },
      },
      codec: opts.codec ?? createFakeCodec(),
      readOnly: () => opts.readOnly === true,
      announce,
      onImportError,
      onImportNotSaved,
      insertedAnnouncement: () => 'Image inserted',
    };
    return {
      env,
      log,
      created,
      puts,
      set,
      announce,
      onImportError,
      onImportNotSaved,
      edits: () => edits,
    };
  }

  const target = { pageId: 'p1', at: { x: 306, y: 396 }, besideItemId: null };

  it('puts blobs first, then registerAsset before createItem in ONE edit, selects and announces', async () => {
    const h = harness();
    const files = [
      blobOf(makeJpeg({ width: 400, height: 300 }), 'image/jpeg', 'a.jpg'),
      blobOf(makePng({ width: 100, height: 100 }), 'image/png', 'b.png'),
    ];
    const ids = await insertImageFiles(h.env, files, target);
    expect(ids).toEqual(['item-1', 'item-2']);
    expect(h.edits()).toBe(1);
    expect(h.log).toEqual([
      'put',
      'put',
      'edit:image.insert',
      'registerAsset:sha-1',
      'createItem',
      'registerAsset:sha-2',
      'createItem',
    ]);
    expect(h.created[0]).toMatchObject({
      kind: 'image',
      blob: 'sha-1',
      crop: null,
      mime: 'image/jpeg',
    });
    expect((h.created[1]?.z as string) > (h.created[0]?.z as string)).toBe(true);
    expect(h.set).toHaveBeenCalledWith({
      empty: false,
      pageId: 'p1',
      strokeIds: [],
      itemIds: ['item-1', 'item-2'],
    });
    expect(h.announce).toHaveBeenCalledWith('Image inserted');
  });

  it('shows the import error toast for a corrupt file and writes nothing', async () => {
    const h = harness({ codec: createFakeCodec({ failDecode: () => true }) });
    const ids = await insertImageFiles(
      h.env,
      [blobOf(Uint8Array.from([0, 1, 2]), 'image/png', 'broken.png')],
      target,
    );
    expect(ids).toEqual([]);
    expect(h.onImportError).toHaveBeenCalledWith('broken.png');
    expect(h.edits()).toBe(0);
    expect(h.puts).toHaveLength(0);
    expect(h.set).not.toHaveBeenCalled();
  });

  it('reports a storage failure as not saved, not as a damaged picture', async () => {
    const h = harness();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failing: InsertEnv = {
      ...h.env,
      blobStore: {
        put: () => Promise.reject(new DOMException('bad record', 'DataError')),
      },
    };
    const ids = await insertImageFiles(
      failing,
      [blobOf(makePng({ width: 20, height: 20 }), 'image/png', 'fine.png')],
      target,
    );
    expect(ids).toEqual([]);
    expect(h.onImportNotSaved).toHaveBeenCalledWith('fine.png');
    expect(h.onImportError).not.toHaveBeenCalled();
    expect(h.edits()).toBe(0);
    error.mockRestore();
  });

  it('imports the good files and reports the bad one', async () => {
    const h = harness();
    const ids = await insertImageFiles(
      h.env,
      [
        blobOf(Uint8Array.from([1]), 'application/pdf', 'x.pdf'),
        blobOf(makePng({ width: 20, height: 20 }), 'image/png', 'ok.png'),
      ],
      target,
    );
    expect(ids).toHaveLength(1);
    expect(h.onImportError).toHaveBeenCalledWith('x.pdf');
  });

  it('does nothing in a read-only notebook', async () => {
    const h = harness({ readOnly: true });
    expect(
      await insertImageFiles(
        h.env,
        [blobOf(makePng({ width: 20, height: 20 }), 'image/png')],
        target,
      ),
    ).toEqual([]);
    expect(h.puts).toHaveLength(0);
  });
});
