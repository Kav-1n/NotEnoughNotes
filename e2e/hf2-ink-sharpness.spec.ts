import { inflateSync } from 'node:zlib';
import { editorViewport, openNotebook, strokeCount } from './support/editor.ts';
import { fingerDrag, fingerPinch } from './support/fingers.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { expect, test, type Page, type TestInfo } from './support/test.ts';

const TARGET_PROJECTS = ['chromium-landscape', 'webkit-landscape', 'webkit-portrait'] as const;

function onlyOnTargetProjects(testInfo: TestInfo): void {
  test.skip(
    !(TARGET_PROJECTS as readonly string[]).includes(testInfo.project.name),
    'HF2 ink sharpness checks run on chromium-landscape, webkit-landscape, and webkit-portrait (dpr 2)',
  );
}

interface TileMetrics {
  readonly className: string;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly rectLeft: number;
  readonly rectTop: number;
  readonly rectWidth: number;
  readonly rectHeight: number;
  readonly dpr: number;
}

async function readTileMetrics(page: Page): Promise<TileMetrics[]> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      devicePixelRatio: number;
      document: {
        querySelectorAll(sel: string): Iterable<{
          className: string;
          width: number;
          height: number;
          getBoundingClientRect(): { left: number; top: number; width: number; height: number };
        }>;
      };
    };
    const dpr = g.devicePixelRatio || 1;
    const out: TileMetrics[] = [];
    for (const el of g.document.querySelectorAll('.viewport canvas.tile')) {
      const r = el.getBoundingClientRect();
      out.push({
        className: el.className,
        canvasWidth: el.width,
        canvasHeight: el.height,
        rectLeft: r.left,
        rectTop: r.top,
        rectWidth: r.width,
        rectHeight: r.height,
        dpr,
      });
    }
    return out;
  });
}

function tileAlignmentErrors(tiles: readonly TileMetrics[]): string[] {
  const errors: string[] = [];
  for (let i = 0; i < tiles.length; i += 1) {
    const t = tiles[i];
    if (!t) continue;
    const wErr = Math.abs(t.rectWidth * t.dpr - t.canvasWidth);
    const hErr = Math.abs(t.rectHeight * t.dpr - t.canvasHeight);
    const leftDev = t.rectLeft * t.dpr;
    const topDev = t.rectTop * t.dpr;
    const lErr = Math.abs(leftDev - Math.round(leftDev));
    const tErr = Math.abs(topDev - Math.round(topDev));
    if (wErr >= 0.01 || hErr >= 0.01 || lErr >= 0.01 || tErr >= 0.01) {
      errors.push(
        `tile[${String(i)}] (${t.className} ${String(t.canvasWidth)}x${String(t.canvasHeight)}): ` +
          `wErr=${wErr.toFixed(4)} hErr=${hErr.toFixed(4)} lErr=${lErr.toFixed(4)} tErr=${tErr.toFixed(4)}`,
      );
    }
  }
  return errors;
}

async function waitForSettledTiles(page: Page): Promise<TileMetrics[]> {
  // Give the 120 ms settle timer + tile render time to complete, then wait for two animation frames.
  await page.waitForTimeout(300);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as {
          requestAnimationFrame(cb: () => void): number;
        };
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
  const tiles = await readTileMetrics(page);
  expect(tiles.length).toBeGreaterThan(0);
  return tiles;
}

interface DecodedPng {
  readonly width: number;
  readonly height: number;
  /** RGBA bytes, 4 bytes per pixel. */
  readonly rgba: Uint8Array;
}

/** Minimal PNG decoder for 8-bit RGB/RGBA non-interlaced screenshots emitted by Chromium/WebKit. */
function decodePng(buf: Buffer): DecodedPng {
  if (buf.length < 33 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    throw new Error('Not a PNG buffer');
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8] ?? 0;
      colorType = data[9] ?? 0;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(
      `Unsupported PNG format: bitDepth=${String(bitDepth)} colorType=${String(colorType)}`,
    );
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idatChunks));
  const recon = new Uint8Array(height * stride);
  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  };
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)] ?? 0;
    const rowStart = y * (stride + 1) + 1;
    const outStart = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const byte = raw[rowStart + x] ?? 0;
      const a = x >= bpp ? (recon[outStart + x - bpp] ?? 0) : 0;
      const b = y > 0 ? (recon[outStart - stride + x] ?? 0) : 0;
      const c = y > 0 && x >= bpp ? (recon[outStart - stride + x - bpp] ?? 0) : 0;
      let val = byte;
      if (filter === 1) val = (byte + a) & 0xff;
      else if (filter === 2) val = (byte + b) & 0xff;
      else if (filter === 3) val = (byte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (byte + paeth(a, b, c)) & 0xff;
      recon[outStart + x] = val;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  if (bpp === 4) {
    rgba.set(recon);
  } else {
    for (let i = 0, j = 0; i < recon.length; i += 3, j += 4) {
      rgba[j] = recon[i] ?? 0;
      rgba[j + 1] = recon[i + 1] ?? 0;
      rgba[j + 2] = recon[i + 2] ?? 0;
      rgba[j + 3] = 255;
    }
  }
  return { width, height, rgba };
}

const STROKE_POINTS: readonly PenStrokePoint[] = [
  { x: 240, y: 260, pressure: 0.45 },
  { x: 270, y: 272, pressure: 0.6 },
  { x: 300, y: 264, pressure: 0.55 },
  { x: 330, y: 278, pressure: 0.5 },
  { x: 360, y: 268, pressure: 0.45 },
];

test('[HF2] settled tiles map 1:1 to device pixels at fit width, non-grid zoom, and fractional scroll', async ({
  page,
}, testInfo) => {
  onlyOnTargetProjects(testInfo);
  await openNotebook(page, 2);

  const dpr = await page.evaluate(
    () => (globalThis as unknown as { devicePixelRatio: number }).devicePixelRatio,
  );
  expect(dpr).toBe(2);

  const viewport = page.locator('.viewport');
  await drawPenStroke(page, viewport, STROKE_POINTS);
  await expect.poll(() => strokeCount(page)).toBe(1);

  // 1. Fit width
  const fitTiles = await waitForSettledTiles(page);
  expect(tileAlignmentErrors(fitTiles)).toEqual([]);

  // 2. Non-grid zoom via pinch (1.37x from fit width)
  const beforeZoom = (await editorViewport(page))?.zoom ?? 0;
  expect(beforeZoom).toBeGreaterThan(0);
  const box = await viewport.boundingBox();
  if (!box) throw new Error('Missing .viewport');
  await fingerPinch(viewport, {
    center: { x: box.width / 2, y: box.height / 2 },
    startDistance: 200,
    endDistance: 274,
    steps: 8,
  });
  await expect
    .poll(async () => Math.abs(((await editorViewport(page))?.zoom ?? 0) - beforeZoom))
    .toBeGreaterThan(0.05);
  await expect.poll(async () => tileAlignmentErrors(await readTileMetrics(page))).toEqual([]);

  // 3. Scroll by a fractional amount
  const beforeTop = (await editorViewport(page))?.topPt ?? 0;
  await fingerDrag(
    viewport,
    [{ x: box.width / 2, y: box.height * 0.65 }],
    { x: 0, y: -73.7 },
    { steps: 6 },
  );
  await expect
    .poll(async () => Math.abs(((await editorViewport(page))?.topPt ?? 0) - beforeTop))
    .toBeGreaterThan(5);
  await expect.poll(async () => tileAlignmentErrors(await readTileMetrics(page))).toEqual([]);
});

test('[HF2] wet stroke before pointerup matches committed tile stroke (>= 99% pixels within 8/255)', async ({
  page,
}, testInfo) => {
  onlyOnTargetProjects(testInfo);
  await openNotebook(page, 1);

  const viewport = page.locator('.viewport');
  const box = await viewport.boundingBox();
  if (!box) throw new Error('Missing .viewport');

  // Coordinates relative to .viewport (guaranteed inside page 1 in both landscape and portrait).
  const pts = [
    { x: 220, y: 260, pressure: 0.5 },
    { x: 250, y: 274, pressure: 0.6 },
    { x: 280, y: 262, pressure: 0.55 },
    { x: 310, y: 276, pressure: 0.5 },
    { x: 340, y: 266, pressure: 0.45 },
  ];

  const clip = {
    x: Math.floor(box.x + 205),
    y: Math.floor(box.y + 245),
    width: 150,
    height: 48,
  };

  // Dispatch pointerdown + pointermoves WITHOUT pointerup, so the stroke sits on canvas.wet.
  await viewport.evaluate(
    (el, { originX, originY, samples }) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
      };
      const target = el as unknown as { dispatchEvent(ev: unknown): boolean };
      const send = (type: string, s: { x: number; y: number; pressure: number }) => {
        target.dispatchEvent(
          new g.PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: 77,
            pointerType: 'pen',
            isPrimary: true,
            clientX: originX + s.x,
            clientY: originY + s.y,
            pressure: s.pressure,
            width: 1,
            height: 1,
            button: 0,
            buttons: 1,
          }),
        );
      };
      const first = samples[0];
      if (!first) return;
      send('pointerdown', first);
      for (let i = 1; i < samples.length; i += 1) {
        const s = samples[i];
        if (s) send('pointermove', s);
      }
    },
    { originX: box.x, originY: box.y, samples: pts },
  );

  // Wait two frames so the wet canvas is painted on screen.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as { requestAnimationFrame(cb: () => void): number };
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );

  const wetPng = await page.screenshot({ clip });

  // Lift the pen: commits stroke to ink tile and clears canvas.wet.
  const last = pts[pts.length - 1];
  if (!last) throw new Error('Missing last point');
  await viewport.evaluate(
    (el, { clientX, clientY }) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
      };
      const target = el as unknown as { dispatchEvent(ev: unknown): boolean };
      target.dispatchEvent(
        new g.PointerEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 77,
          pointerType: 'pen',
          isPrimary: true,
          clientX,
          clientY,
          pressure: 0,
          width: 1,
          height: 1,
          button: 0,
          buttons: 0,
        }),
      );
    },
    { clientX: box.x + last.x, clientY: box.y + last.y },
  );

  await expect.poll(() => strokeCount(page)).toBe(1);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as { requestAnimationFrame(cb: () => void): number };
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );

  const committedPng = await page.screenshot({ clip });

  const wet = decodePng(wetPng);
  const committed = decodePng(committedPng);
  expect(committed.width).toBe(wet.width);
  expect(committed.height).toBe(wet.height);

  const totalPixels = wet.width * wet.height;
  let matching = 0;
  let inkPixels = 0;
  // Paper background color from top-left pixel of the clip.
  const bgR = wet.rgba[0] ?? 255;
  const bgG = wet.rgba[1] ?? 255;
  const bgB = wet.rgba[2] ?? 255;

  for (let i = 0; i < totalPixels * 4; i += 4) {
    const r1 = wet.rgba[i] ?? 0;
    const g1 = wet.rgba[i + 1] ?? 0;
    const b1 = wet.rgba[i + 2] ?? 0;
    const r2 = committed.rgba[i] ?? 0;
    const g2 = committed.rgba[i + 1] ?? 0;
    const b2 = committed.rgba[i + 2] ?? 0;

    if (Math.abs(r1 - bgR) > 10 || Math.abs(g1 - bgG) > 10 || Math.abs(b1 - bgB) > 10) {
      inkPixels += 1;
    }
    if (Math.abs(r1 - r2) <= 8 && Math.abs(g1 - g2) <= 8 && Math.abs(b1 - b2) <= 8) {
      matching += 1;
    }
  }

  expect(inkPixels).toBeGreaterThan(200);
  const matchRatio = matching / totalPixels;
  expect(
    matchRatio,
    `Expected >= 99% matching pixels within 8/255 per channel, got ${(matchRatio * 100).toFixed(2)}%`,
  ).toBeGreaterThanOrEqual(0.99);
});
