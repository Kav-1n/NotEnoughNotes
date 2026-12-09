/**
 * Unit tests of the export's font files (B7 item 9): `data:` URI decoding, the canvas font of an uncovered run, the
 * session cache (one load per file, fresh copies, a retry after a failed load, B5's face mapping) and the 13 bundled
 * WOFF 1.0 files.
 */
import { describe, expect, it } from 'vitest';

import { fontFileKey, type NoteFace } from '@/features/text';

import {
  createFontFiles,
  cssFontOf,
  dataUriBytes,
  FONT_FILE_LOADERS,
  type FontFetch,
} from './fontFiles';

const FACES: readonly NoteFace[] = ['inter', 'newsreader', 'jetbrains-mono', 'patrick-hand'];

function bytesOf(buffer: ArrayBuffer): number[] {
  return [...new Uint8Array(buffer)];
}

function textOf(bytes: ArrayBuffer | Uint8Array | null): string | null {
  return bytes === null ? null : new TextDecoder().decode(bytes);
}

/** A font fetch that answers each `@fontsource/` key with the key's own bytes, and fails the keys in `failNext` once. */
function fakeFetch(): {
  readonly calls: string[];
  readonly failNext: Set<string>;
  readonly fetchFont: FontFetch;
} {
  const calls: string[] = [];
  const failNext = new Set<string>();
  const fetchFont: FontFetch = (key) => {
    calls.push(key);
    if (!key.startsWith('@fontsource/')) return null;
    if (failNext.delete(key)) return Promise.reject(new Error('offline'));
    return Promise.resolve(new TextEncoder().encode(key).buffer);
  };
  return { calls, failNext, fetchFont };
}

describe('dataUriBytes', () => {
  it('decodes base64 data', () => {
    expect(bytesOf(dataUriBytes('data:font/woff;base64,d09GRg=='))).toEqual([
      0x77, 0x4f, 0x46, 0x46,
    ]);
    expect(bytesOf(dataUriBytes('data:;base64,'))).toEqual([]);
  });

  it('reads percent escapes as bytes and any other character as its UTF-8 bytes', () => {
    expect(bytesOf(dataUriBytes('data:text/plain,a%20b%E2%82%ac€%zz😀%4'))).toEqual([
      0x61, 0x20, 0x62, 0xe2, 0x82, 0xac, 0xe2, 0x82, 0xac, 0x25, 0x7a, 0x7a, 0xf0, 0x9f, 0x98,
      0x80, 0x25, 0x34,
    ]);
    expect(bytesOf(dataUriBytes('data:,'))).toEqual([]);
  });

  it('rejects anything that is not a data URI', () => {
    expect(() => dataUriBytes('https://example.com/font.woff')).toThrow('not a data URI');
    expect(() => dataUriBytes('blob:,abc')).toThrow('not a data URI');
    expect(() => dataUriBytes('data:font/woff;base64')).toThrow('not a data URI');
  });
});

describe('cssFontOf', () => {
  it('names the app’s family, weight and style of each face', () => {
    expect(cssFontOf(fontFileKey('inter', 400, 'normal'), 12)).toBe(
      "400 12px 'Inter Variable', 'Inter', sans-serif",
    );
    expect(cssFontOf(fontFileKey('newsreader', 700, 'italic'), 18.5)).toBe(
      "italic 700 18.5px 'Newsreader Variable', 'Newsreader', serif",
    );
    expect(cssFontOf(fontFileKey('jetbrains-mono', 700, 'normal'), 14)).toBe(
      "700 14px 'JetBrains Mono Variable', 'JetBrains Mono', monospace",
    );
    expect(cssFontOf(fontFileKey('patrick-hand', 700, 'italic'), 20)).toBe(
      "400 20px 'Patrick Hand', cursive",
    );
  });

  it('falls back to a regular sans-serif of at least 1 px', () => {
    expect(cssFontOf('mystery', 0.4)).toBe('400 1px sans-serif');
    expect(cssFontOf('@fontsource/comic/files/comic-latin-700-italic.woff2', 16)).toBe(
      'italic 700 16px sans-serif',
    );
    expect(cssFontOf('@fontsource/inter/files/inter-latin-500-normal.woff2', 16)).toBe(
      '400 16px sans-serif',
    );
  });
});

describe('createFontFiles', () => {
  it('loads each file once and hands out a fresh copy every time', async () => {
    const { calls, fetchFont } = fakeFetch();
    const files = createFontFiles(fetchFont);
    const key = fontFileKey('inter', 400, 'normal');

    const [a, b] = await Promise.all([files.bytes(key), files.bytes(key)]);
    expect(calls).toEqual([key]);
    expect(textOf(a)).toBe(key);
    expect(textOf(b)).toBe(key);
    expect(a?.buffer).not.toBe(b?.buffer);

    // A plan transfers (detaches) its buffers; the cache keeps its own copy.
    a?.fill(0);
    expect(textOf(await files.bytes(key))).toBe(key);
    expect(calls).toEqual([key]);
  });

  it('answers null for an unknown key or a failed load, and loads a failed file again next time', async () => {
    const { calls, failNext, fetchFont } = fakeFetch();
    const files = createFontFiles(fetchFont);
    const key = fontFileKey('newsreader', 400, 'italic');

    expect(await files.bytes('unknown')).toBeNull();
    failNext.add(key);
    expect(await files.bytes(key)).toBeNull();
    expect(textOf(await files.bytes(key))).toBe(key);
    expect(textOf(await files.bytes(key))).toBe(key);
    expect(calls).toEqual(['unknown', key, key]);
  });

  it('maps B5’s faces, weights and styles to the font files, sharing the cache with bytes()', async () => {
    const { calls, failNext, fetchFont } = fakeFetch();
    const files = createFontFiles(fetchFont);

    expect(textOf(await files.faceBytes('newsreader', 650, 'italic'))).toBe(
      fontFileKey('newsreader', 700, 'italic'),
    );
    expect(textOf(await files.faceBytes('jetbrains-mono', 599, 'normal'))).toBe(
      fontFileKey('jetbrains-mono', 400, 'normal'),
    );
    expect(textOf(await files.faceBytes('patrick-hand', 700, 'italic'))).toBe(
      fontFileKey('patrick-hand', 400, 'normal'),
    );
    // An unknown face is drawn in Inter.
    expect(textOf(await files.faceBytes('comic', 500, 'normal'))).toBe(
      fontFileKey('inter', 400, 'normal'),
    );

    const one = await files.faceBytes('inter', 400, 'normal');
    const two = await files.faceBytes('inter', 400, 'normal');
    expect(one).not.toBe(two);
    expect(textOf(await files.bytes(fontFileKey('inter', 400, 'normal')))).toBe(
      fontFileKey('inter', 400, 'normal'),
    );
    expect(calls.filter((key) => key === fontFileKey('inter', 400, 'normal'))).toHaveLength(1);

    const bold = fontFileKey('inter', 700, 'italic');
    failNext.add(bold);
    await expect(files.faceBytes('inter', 700, 'italic')).rejects.toThrow('offline');
    expect(textOf(await files.faceBytes('inter', 700, 'italic'))).toBe(bold);
  });

  it('rejects a face whose file it cannot name', async () => {
    const files = createFontFiles(() => null);
    await expect(files.faceBytes('inter', 400, 'normal')).rejects.toThrow(
      `no font file for ${fontFileKey('inter', 400, 'normal')}`,
    );
    expect(await files.bytes(fontFileKey('inter', 400, 'normal'))).toBeNull();
  });

  it('bundles a WOFF 1.0 file for every face, weight and style B5 can name', async () => {
    const keys = new Set(
      FACES.flatMap((face) =>
        ([400, 700] as const).flatMap((weight) =>
          (['normal', 'italic'] as const).map((style) => fontFileKey(face, weight, style)),
        ),
      ),
    );
    expect([...keys].sort()).toEqual(Object.keys(FONT_FILE_LOADERS).sort());
    expect(keys.size).toBe(13);

    const files = createFontFiles();
    expect(await files.bytes('@fontsource/inter/files/inter-latin-500-normal.woff2')).toBeNull();
    for (const key of keys) {
      const bytes = await files.bytes(key);
      expect(bytes?.byteLength ?? 0, key).toBeGreaterThan(4096);
      expect(textOf(bytes?.subarray(0, 4) ?? null), key).toBe('wOFF');
    }
  });
});
