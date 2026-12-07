import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { chromium } from '@playwright/test';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const BRAND_DIR = path.join(ROOT_DIR, 'docs', 'design', 'brand');
const OUT_DIR = path.join(ROOT_DIR, 'public', 'icons');

interface IconTarget {
  readonly sourceSvg: string;
  readonly outFile: string;
  readonly size: number;
}

const ICON_TARGETS: readonly IconTarget[] = [
  // Standard PWA icons (`purpose: "any"`) from the full-bleed opaque master.
  { sourceSvg: 'app-icon.svg', outFile: 'icon-192.png', size: 192 },
  { sourceSvg: 'app-icon.svg', outFile: 'icon-512.png', size: 512 },
  // Maskable PWA icon (`purpose: "maskable"`) with artwork inside W3C 80% safe circle.
  { sourceSvg: 'app-icon-maskable.svg', outFile: 'icon-512-maskable.png', size: 512 },
  // iOS/iPadOS Home Screen icon — full-bleed, opaque 180x180 (`app-icon.svg`).
  { sourceSvg: 'app-icon.svg', outFile: 'apple-touch-icon.png', size: 180 },
];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Buffer {
  const chunk = Buffer.alloc(12 + data.byteLength);
  chunk.writeUInt32BE(data.byteLength, 0);
  chunk.write(type, 4, 4, 'ascii');
  Buffer.from(data.buffer, data.byteOffset, data.byteLength).copy(chunk, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.byteLength));
  chunk.writeUInt32BE(crc, 8 + data.byteLength);
  return chunk;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Encodes RGBA pixel data into an opaque 24-bit RGB PNG (`colorType = 2`) with adaptive scanline
 * filtering and level-9 deflate compression (`quantizeMask` optionally masks sub-perceptual
 * 8-bit SVG gradient dithering if needed to stay well below 100 KB).
 */
function encodeOpaqueRgbPng(
  rgba: Uint8Array,
  width: number,
  height: number,
  quantizeMask = 0xff,
): Buffer {
  const bpp = 3;
  const stride = width * bpp;
  const rgb = new Uint8Array(height * stride);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = (rgba[i] ?? 0) & quantizeMask;
    rgb[j + 1] = (rgba[i + 1] ?? 0) & quantizeMask;
    rgb[j + 2] = (rgba[i + 2] ?? 0) & quantizeMask;
  }

  const rawScanlines = new Uint8Array(height * (1 + stride));
  const candidates = [
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
    new Uint8Array(stride),
  ];

  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    const prevOff = (y - 1) * stride;

    let bestFilter = 0;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const [filter, dst] of candidates.entries()) {
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const cur = rgb[rowOff + x] ?? 0;
        const left = x >= bpp ? (rgb[rowOff + x - bpp] ?? 0) : 0;
        const up = y > 0 ? (rgb[prevOff + x] ?? 0) : 0;
        const upLeft = y > 0 && x >= bpp ? (rgb[prevOff + x - bpp] ?? 0) : 0;

        let pred = 0;
        if (filter === 1) pred = left;
        else if (filter === 2) pred = up;
        else if (filter === 3) pred = (left + up) >> 1;
        else if (filter === 4) pred = paethPredictor(left, up, upLeft);

        const diff = (cur - pred) & 0xff;
        dst[x] = diff;
        score += diff < 128 ? diff : 256 - diff;
      }
      if (score < bestScore) {
        bestScore = score;
        bestFilter = filter;
      }
    }

    const outOff = y * (1 + stride);
    rawScanlines[outOff] = bestFilter;
    const chosen = candidates[bestFilter];
    if (chosen) {
      rawScanlines.set(chosen, outOff + 1);
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // colorType 2 = opaque truecolor RGB (no alpha channel)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idatData = zlib.deflateSync(rawScanlines, { level: 9 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idatData),
    makePngChunk('IEND', new Uint8Array(0)),
  ]);
}

async function generateIcons(): Promise<void> {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const target of ICON_TARGETS) {
      const svgPath = path.join(BRAND_DIR, target.sourceSvg);
      const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from(fs.readFileSync(svgPath, 'utf-8'), 'utf-8').toString('base64')}`;

      const context = await browser.newContext({
        viewport: { width: target.size, height: target.size },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      const base64Rgba = await page.evaluate(
        async ({ src, size }: { src: string; size: number }) => {
          const doc = (
            globalThis as unknown as { document: { createElement: (t: string) => unknown } }
          ).document;
          const img = doc.createElement('img') as {
            src: string;
            width: number;
            height: number;
            decode: () => Promise<void>;
          };
          img.width = size;
          img.height = size;
          img.src = src;
          await img.decode();

          const canvas = doc.createElement('canvas') as {
            width: number;
            height: number;
            getContext: (id: string) => {
              fillStyle: string;
              fillRect: (x: number, y: number, w: number, h: number) => void;
              drawImage: (image: unknown, x: number, y: number, w: number, h: number) => void;
              getImageData: (
                x: number,
                y: number,
                w: number,
                h: number,
              ) => { data: Uint8ClampedArray };
            };
          };
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#5E3FA3';
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, 0, 0, size, size);
          const pixels = ctx.getImageData(0, 0, size, size).data;
          let binary = '';
          const chunk = 0x8000;
          for (let i = 0; i < pixels.length; i += chunk) {
            binary += String.fromCharCode(...pixels.subarray(i, i + chunk));
          }
          return (globalThis as unknown as { btoa: (s: string) => string }).btoa(binary);
        },
        { src: svgDataUrl, size: target.size },
      );
      await context.close();

      const rgba = new Uint8Array(Buffer.from(base64Rgba, 'base64'));
      let pngBuffer = encodeOpaqueRgbPng(rgba, target.size, target.size, 0xff);
      // If gradient Band-dither noise pushes a 512px PNG near 80 KB, mask 1-2 LSBs (imperceptible < 1/64 step).
      for (const mask of [0xfe, 0xfc]) {
        if (pngBuffer.byteLength <= 75 * 1024) break;
        pngBuffer = encodeOpaqueRgbPng(rgba, target.size, target.size, mask);
      }

      const outPath = path.join(OUT_DIR, target.outFile);
      fs.writeFileSync(outPath, pngBuffer);

      const bytes = pngBuffer.byteLength;
      const kb = (bytes / 1024).toFixed(1);
      if (bytes >= 100 * 1024) {
        throw new Error(`Generated icon ${target.outFile} exceeds 100 KB (${kb} KB).`);
      }
      process.stdout.write(
        `Generated public/icons/${target.outFile} (${String(target.size)}x${String(target.size)}, opaque RGB, ${kb} KB)\n`,
      );
    }
  } finally {
    await browser.close();
  }
}

await generateIcons();
