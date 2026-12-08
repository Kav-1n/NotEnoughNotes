import { describe, expect, it } from 'vitest';
import { MAX_HEADER_SCAN_BYTES } from './constants';
import { parseImageHeader, readImageHeader, sniffFormat } from './header';
import { blobOf, makeHeic, makeJpeg, makePng, makeWebp } from './__fixtures__/images';

describe('image header reader', () => {
  it('reads a JPEG size and EXIF orientation 6 (upright swaps the axes)', () => {
    const info = parseImageHeader(makeJpeg({ width: 4000, height: 3000, orientation: 6 }));
    expect(info).toMatchObject({ format: 'jpeg', width: 4000, height: 3000, orientation: 6 });
    expect(info?.uprightWidth).toBe(3000);
    expect(info?.uprightHeight).toBe(4000);
  });

  it.each([
    { bigEndian: false, long: false },
    { bigEndian: true, long: false },
    { bigEndian: false, long: true },
    { bigEndian: true, long: true },
  ])('reads orientation 8 stored as $long (long) in big-endian $bigEndian', (exifLayout) => {
    const info = parseImageHeader(makeJpeg({ width: 40, height: 20, orientation: 8, exifLayout }));
    expect(info?.orientation).toBe(8);
    expect(info?.uprightWidth).toBe(20);
  });

  it('treats a JPEG without EXIF as orientation 1', () => {
    expect(parseImageHeader(makeJpeg({ width: 10, height: 20 }))).toMatchObject({
      orientation: 1,
      uprightWidth: 10,
    });
  });

  it('reads PNG size and alpha from the colour type and tRNS', () => {
    expect(parseImageHeader(makePng({ width: 30, height: 20, colourType: 2 }))).toMatchObject({
      format: 'png',
      width: 30,
      height: 20,
      hasAlpha: false,
    });
    expect(parseImageHeader(makePng({ width: 30, height: 20, colourType: 6 }))?.hasAlpha).toBe(
      true,
    );
  });

  it('reads WebP VP8X size and alpha flag', () => {
    expect(parseImageHeader(makeWebp(640, 480, true))).toMatchObject({
      format: 'webp',
      width: 640,
      height: 480,
      hasAlpha: true,
    });
    expect(parseImageHeader(makeWebp(640, 480, false))?.hasAlpha).toBe(false);
  });

  it('returns null for HEIC (decoded in full), junk and truncated files', () => {
    expect(sniffFormat(makeHeic())).toBe('heic');
    expect(parseImageHeader(makeHeic())).toBeNull();
    expect(parseImageHeader(Uint8Array.from([1, 2, 3, 4]))).toBeNull();
    expect(parseImageHeader(makeJpeg({ width: 10, height: 10 }).subarray(0, 8))).toBeNull();
  });

  it('reads at most MAX_HEADER_SCAN_BYTES of a file', async () => {
    const calls: number[] = [];
    const bytes = makeJpeg({ width: 100, height: 50 });
    const file = blobOf(bytes, 'image/jpeg');
    const spy = {
      size: 10 * MAX_HEADER_SCAN_BYTES,
      type: 'image/jpeg',
      slice(start: number, end: number) {
        calls.push(end - start);
        return file.slice(start, end);
      },
    } as unknown as Blob;
    const info = await readImageHeader(spy);
    expect(info?.width).toBe(100);
    expect(Math.max(...calls)).toBeLessThanOrEqual(MAX_HEADER_SCAN_BYTES);
  });
});
