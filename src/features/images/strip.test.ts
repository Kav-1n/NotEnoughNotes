import { describe, expect, it } from 'vitest';
import { stripImageMetadata, stripJpeg, stripPng } from './strip';
import {
  GPS_MARKER,
  ICC_MARKER,
  PNG_TEXT_MARKER,
  SCAN_BYTES,
  indexOfBytes,
  makeJpeg,
  makePng,
} from './__fixtures__/images';
import { parseImageHeader } from './header';

describe('metadata strip', () => {
  it('drops APP1 (EXIF/GPS), APP13 and COM from a JPEG but keeps the ICC profile and the scan byte for byte', () => {
    const src = makeJpeg({
      width: 40,
      height: 30,
      orientation: 1,
      gps: true,
      icc: true,
      iptc: true,
      comment: true,
    });
    expect(indexOfBytes(src, GPS_MARKER)).toBeGreaterThan(0);
    const out = stripJpeg(src);
    expect(out).not.toBeNull();
    if (out === null) throw new Error('strip returned null');
    expect(indexOfBytes(out, GPS_MARKER)).toBe(-1);
    expect(indexOfBytes(out, 'Photoshop')).toBe(-1);
    expect(indexOfBytes(out, 'shot at home')).toBe(-1);
    expect(indexOfBytes(out, 'Exif')).toBe(-1);
    expect(indexOfBytes(out, ICC_MARKER)).toBeGreaterThan(0);
    expect([...out.subarray(out.length - SCAN_BYTES.length - 2)]).toEqual([
      ...SCAN_BYTES,
      0xff,
      0xd9,
    ]);
    expect(parseImageHeader(out)).toMatchObject({ width: 40, height: 30, orientation: 1 });
  });

  it('removes tEXt and eXIf chunks from a PNG and keeps the rest', () => {
    const src = makePng({ width: 8, height: 8, text: true, exif: true });
    const out = stripPng(src);
    expect(out).not.toBeNull();
    if (out === null) throw new Error('strip returned null');
    expect(indexOfBytes(out, 'tEXt')).toBe(-1);
    expect(indexOfBytes(out, PNG_TEXT_MARKER)).toBe(-1);
    expect(indexOfBytes(out, 'eXIf')).toBe(-1);
    expect(indexOfBytes(out, 'IDAT')).toBeGreaterThan(0);
    expect(parseImageHeader(out)).toMatchObject({ width: 8, height: 8 });
  });

  it('returns null for malformed bytes', () => {
    expect(stripImageMetadata(Uint8Array.from([0xff, 0xd8, 0x00]), 'jpeg')).toBeNull();
    expect(stripImageMetadata(makePng({ width: 4, height: 4 }).subarray(0, 40), 'png')).toBeNull();
    expect(stripImageMetadata(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9]), 'png')).toBeNull();
  });

  it('returns null for a PNG whose signature matches only in its first two bytes (S1 nit 5)', () => {
    const src = makePng({ width: 4, height: 4, text: true });
    expect(stripPng(src)).not.toBeNull();
    for (let i = 2; i < 8; i += 1) {
      const bad = src.slice();
      bad[i] = (bad[i] ?? 0) ^ 0xff;
      expect(stripPng(bad)).toBeNull();
    }
    const twoBytes = src.slice();
    twoBytes.fill(0, 2, 8);
    expect(stripImageMetadata(twoBytes, 'png')).toBeNull();
  });
});
