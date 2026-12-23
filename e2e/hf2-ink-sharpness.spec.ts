import { inflateSync } from 'node:zlib';
import { editorViewport, openNotebook, strokeCount } from './support/editor.ts';
import { fingerDrag, fingerPinch } from './support/fingers.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { expect, test, type Locator, type Page, type TestInfo } from './support/test.ts';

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

async function waitTwoFrames(page: Page): Promise<void> {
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
}

/**
 * Waits until the tiles exist and every one maps 1:1 to device pixels (T14q: this was a fixed 300 ms wait and then one
 * read, which a loaded run could take before the tiles had settled; the zoom and scroll steps below already poll).
 */
async function waitForSettledTiles(page: Page): Promise<TileMetrics[]> {
  await expect.poll(async () => (await readTileMetrics(page)).length).toBeGreaterThan(0);
  await expect.poll(async () => tileAlignmentErrors(await readTileMetrics(page))).toEqual([]);
  await waitTwoFrames(page);
  return readTileMetrics(page);
}

async function selectTool(page: Page, name: string): Promise<void> {
  const btn = page.getByRole('button', { name, exact: true });
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    return;
  }
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name }).click();
}

interface GestureSnapshotView {
  readonly seq: number;
  readonly last: { readonly kind: string } | null;
}

async function gestureSnapshot(page: Page): Promise<GestureSnapshotView> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: {
        editor?: { snapshot(topic: 'gesture'): GestureSnapshotView };
      };
    };
    return g.__nen?.editor?.snapshot('gesture') ?? { seq: 0, last: null };
  });
}

async function disablePenSnap(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: {
        services?: {
          services?: {
            prefs?: { accessor?: { setGesture(key: string, value: unknown): void } };
          };
        };
      };
    };
    g.__nen?.services?.services?.prefs?.accessor?.setGesture('snap.enabled', false);
  });
}

async function disableHighlighterStraight(page: Page): Promise<void> {
  await selectTool(page, 'Highlighter');
  const btn = page.getByRole('button', { name: 'Highlighter', exact: true }).first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
  } else {
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Highlighter' }).click();
  }
  const sw = page.getByRole('switch', { name: 'Hold to snap straight line' });
  await expect(sw).toBeVisible();
  if ((await sw.getAttribute('aria-checked')) === 'true') {
    await sw.click();
  }
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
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

interface TimedSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
}

/** Builds a smooth 14-sample curve inside the page with gentle vertical modulation. */
function buildCurveSamples(startX: number, centerY: number, lengthPx = 195): TimedSample[] {
  const count = 14;
  const out: TimedSample[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const x = startX + lengthPx * t;
    const y = centerY + Math.sin(t * Math.PI * 2) * 9;
    const pressure = 0.48 + 0.14 * Math.sin(t * Math.PI);
    out.push({ x, y, pressure });
  }
  return out;
}

interface InkComparison {
  readonly unionInkPixels: number;
  readonly directMatchRatio: number;
  readonly edgeTolerantMatchRatio: number;
  readonly moveToUpGapMs?: number;
  /** `performance.now()` stamp of the pen lift (`pointerup`), page clock. */
  readonly endStamp?: number;
}

/**
 * Compares wet and committed crops over the union of ink pixels in either image (not the whole clip).
 * - `directMatchRatio`: fraction of ink-union pixels matching within 8/255 per channel at the same `(x, y)`.
 * - `edgeTolerantMatchRatio`: same, allowing a 1-device-px border exclusion around the clip edge and matching
 *   within 8/255 per channel at `(x, y)` (so a 0.3+ device-px sub-pixel shift still fails).
 */
function compareWetAndCommittedInk(wet: DecodedPng, committed: DecodedPng): InkComparison {
  expect(committed.width).toBe(wet.width);
  expect(committed.height).toBe(wet.height);

  const { width, height } = wet;
  const bgR = wet.rgba[0] ?? 255;
  const bgG = wet.rgba[1] ?? 255;
  const bgB = wet.rgba[2] ?? 255;

  const isInk = (img: DecodedPng, idx: number): boolean => {
    const r = img.rgba[idx] ?? 0;
    const g = img.rgba[idx + 1] ?? 0;
    const b = img.rgba[idx + 2] ?? 0;
    return Math.abs(r - bgR) > 10 || Math.abs(g - bgG) > 10 || Math.abs(b - bgB) > 10;
  };

  let unionInkPixels = 0;
  let directMatches = 0;
  let edgeTolerantMatches = 0;

  const within8 = (a: DecodedPng, ai: number, b: DecodedPng, bi: number): boolean =>
    Math.abs((a.rgba[ai] ?? 0) - (b.rgba[bi] ?? 0)) <= 8 &&
    Math.abs((a.rgba[ai + 1] ?? 0) - (b.rgba[bi + 1] ?? 0)) <= 8 &&
    Math.abs((a.rgba[ai + 2] ?? 0) - (b.rgba[bi + 2] ?? 0)) <= 8;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const wetInk = isInk(wet, idx);
      const commInk = isInk(committed, idx);
      if (!wetInk && !commInk) continue;

      unionInkPixels += 1;
      if (within8(wet, idx, committed, idx)) {
        directMatches += 1;
        edgeTolerantMatches += 1;
        continue;
      }

      // 1-device-px edge tolerance: only pixels on the 1-px outer ink boundary may match a 4-neighbor within 8/255.
      const isEdge =
        x === 0 ||
        x === width - 1 ||
        y === 0 ||
        y === height - 1 ||
        !isInk(wet, ((y - 1) * width + x) * 4) ||
        !isInk(wet, ((y + 1) * width + x) * 4) ||
        !isInk(wet, (y * width + x - 1) * 4) ||
        !isInk(wet, (y * width + x + 1) * 4);
      if (isEdge) {
        const neighbors = [
          x > 0 ? idx - 4 : -1,
          x < width - 1 ? idx + 4 : -1,
          y > 0 ? idx - width * 4 : -1,
          y < height - 1 ? idx + width * 4 : -1,
        ];
        if (neighbors.some((ni) => ni >= 0 && within8(wet, idx, committed, ni))) {
          edgeTolerantMatches += 1;
        }
      }
    }
  }

  return {
    unionInkPixels,
    directMatchRatio: unionInkPixels > 0 ? directMatches / unionInkPixels : 0,
    edgeTolerantMatchRatio: unionInkPixels > 0 ? edgeTolerantMatches / unionInkPixels : 0,
  };
}

/**
 * Draws a timed synthetic pen stroke (14 samples, 8 ms deterministic `timeStamp` spacing and real 8 ms waits between
 * moves, matching `drawPenStroke`), captures the wet screenshot before `pointerup`, lifts the pen, captures the
 * committed screenshot after the tile renders, and returns the ink-union comparison.
 * The clip excludes the start and end caps so the cap added on `pointerup` does not skew the diff.
 */
async function measureWetVsCommitted(
  page: Page,
  viewport: Locator,
  box: { readonly x: number; readonly y: number },
  samples: readonly TimedSample[],
  clip: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  pointerId: number,
  testInfo: TestInfo,
  label: string,
): Promise<InkComparison> {
  const beforeCount = await strokeCount(page);
  const gestureBefore = await gestureSnapshot(page);
  const stepMs = 8;

  // Dispatch pointerdown + timed pointermoves without pointerup so the stroke stays on canvas.wet.
  const { endStamp, lastMoveWallMs } = await viewport.evaluate(
    async (el, payload) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
        performance: { now(): number };
      };
      const target = el as unknown as { dispatchEvent(ev: unknown): boolean };
      const startedAt = g.performance.now();
      const stamp = (ev: unknown, at: number): unknown => {
        Object.defineProperty(ev, 'timeStamp', { value: at, configurable: true });
        return ev;
      };
      const send = (
        type: string,
        s: { x: number; y: number; pressure: number },
        at: number,
      ): void => {
        target.dispatchEvent(
          stamp(
            new g.PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              composed: true,
              pointerId: payload.pointerId,
              pointerType: 'pen',
              isPrimary: true,
              clientX: payload.originX + s.x,
              clientY: payload.originY + s.y,
              pressure: s.pressure,
              tiltX: 0,
              tiltY: 0,
              twist: 0,
              width: 0.5,
              height: 0.5,
              button: type === 'pointermove' ? -1 : 0,
              buttons: 1,
            }),
            at,
          ),
        );
      };
      const first = payload.samples[0];
      if (!first) return { endStamp: startedAt, lastMoveWallMs: g.performance.now() };
      send('pointerdown', first, startedAt);
      let lastAt = startedAt;
      for (let i = 1; i < payload.samples.length; i += 1) {
        const s = payload.samples[i];
        if (!s) continue;
        await new Promise<void>((resolve) => {
          setTimeout(resolve, payload.stepMs);
        });
        lastAt = startedAt + i * payload.stepMs;
        send('pointermove', s, lastAt);
      }
      return { endStamp: lastAt, lastMoveWallMs: g.performance.now() };
    },
    { originX: box.x, originY: box.y, samples, pointerId, stepMs },
  );

  await waitTwoFrames(page);
  const wetPng = await page.screenshot({ clip });

  const last = samples[samples.length - 1];
  if (!last) throw new Error('Missing last sample');
  const pointerUpWallMs = await viewport.evaluate(
    (el, payload) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
        performance: { now(): number };
      };
      const target = el as unknown as { dispatchEvent(ev: unknown): boolean };
      const upNow = g.performance.now();
      const ev = new g.PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: payload.pointerId,
        pointerType: 'pen',
        isPrimary: true,
        clientX: payload.clientX,
        clientY: payload.clientY,
        pressure: 0,
        tiltX: 0,
        tiltY: 0,
        twist: 0,
        width: 0.5,
        height: 0.5,
        button: 0,
        buttons: 0,
      });
      Object.defineProperty(ev, 'timeStamp', { value: payload.at, configurable: true });
      target.dispatchEvent(ev);
      return upNow;
    },
    { clientX: box.x + last.x, clientY: box.y + last.y, pointerId, at: endStamp },
  );

  const moveToUpGapMs = pointerUpWallMs - lastMoveWallMs;
  testInfo.annotations.push({
    type: 'hf2-move-to-up-ms',
    description: `${label}: ${moveToUpGapMs.toFixed(1)} ms`,
  });

  await expect.poll(() => strokeCount(page)).toBe(beforeCount + 1);
  const gestureAfter = await gestureSnapshot(page);
  expect(
    gestureAfter.seq,
    `draw-and-hold snap fired (${gestureAfter.last?.kind ?? 'unknown'}, gap=${moveToUpGapMs.toFixed(1)} ms)`,
  ).toBe(gestureBefore.seq);

  await waitTwoFrames(page);
  const committedPng = await page.screenshot({ clip });

  return {
    ...compareWetAndCommittedInk(decodePng(wetPng), decodePng(committedPng)),
    moveToUpGapMs,
    endStamp,
  };
}

const STROKE_POINTS: readonly PenStrokePoint[] = [
  { x: 240, y: 260, pressure: 0.45 },
  { x: 270, y: 272, pressure: 0.6, delayMs: 8 },
  { x: 300, y: 264, pressure: 0.55, delayMs: 8 },
  { x: 330, y: 278, pressure: 0.5, delayMs: 8 },
  { x: 360, y: 268, pressure: 0.45, delayMs: 8 },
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
  await disablePenSnap(page);
  await drawPenStroke(page, viewport, STROKE_POINTS);
  await expect.poll(() => strokeCount(page)).toBe(1);

  // 1. Fit width
  const fitTiles = await waitForSettledTiles(page);
  expect(tileAlignmentErrors(fitTiles)).toEqual([]);

  // 2. Non-grid zoom via pinch (1.37x from fit width; page snap >= 0.3 device px on both orientations)
  const beforeZoom = (await editorViewport(page))?.zoom ?? 0;
  expect(beforeZoom).toBeGreaterThan(0);
  const box = await viewport.boundingBox();
  if (!box) throw new Error('Missing .viewport');
  await fingerPinch(viewport, {
    center: { x: box.width / 2, y: box.height / 2 },
    startDistance: 200,
    endDistance: box.width > box.height ? 286 : 274,
    steps: 8,
  });
  await expect
    .poll(async () => Math.abs(((await editorViewport(page))?.zoom ?? 0) - beforeZoom))
    .toBeGreaterThan(0.05);
  await expect.poll(async () => tileAlignmentErrors(await readTileMetrics(page))).toEqual([]);

  // Verify the settled non-grid zoom has a page-origin snap >= 0.3 device px (F4: catches unsnapped wet origin m3).
  const settledZoom = (await editorViewport(page))?.zoom ?? 0;
  const maxSnapPx = await page.evaluate(
    ({ z, scaleDpr }) => {
      const g = globalThis as unknown as {
        document: { querySelector(sel: string): { style: { transform: string } } | null };
      };
      const pageEl = g.document.querySelector('.viewport .page');
      const m = /translate\(\s*([^,)]+)px(?:\s*,\s*([^)]+)px)?\s*\)/.exec(
        pageEl?.style.transform ?? '',
      );
      if (!m) return 0;
      const px = Number.parseFloat(m[1] ?? '0');
      const py = m[2] !== undefined ? Number.parseFloat(m[2]) : 0;
      const s = z * scaleDpr;
      const sx = Math.abs(Math.floor(px * s + 0.5) - px * s);
      const sy = Math.abs(Math.floor(py * s + 0.5) - py * s);
      return Math.max(sx, sy);
    },
    { z: settledZoom, scaleDpr: dpr },
  );
  expect(maxSnapPx).toBeGreaterThanOrEqual(0.3);

  // Wet vs committed ink-union check at this settled non-grid zoom (F4).
  await disablePenSnap(page);
  const zoomSamples = buildCurveSamples(190, 380, 195);
  const zoomClip = {
    x: Math.floor(box.x + 215),
    y: Math.floor(box.y + 356),
    width: 140,
    height: 48,
  };
  const zoomCmp = await measureWetVsCommitted(
    page,
    viewport,
    box,
    zoomSamples,
    zoomClip,
    79,
    testInfo,
    'non-grid-pen',
  );
  expect(zoomCmp.unionInkPixels).toBeGreaterThan(400);
  expect(
    zoomCmp.edgeTolerantMatchRatio,
    `Non-grid zoom wet-vs-committed ink match: ${(zoomCmp.edgeTolerantMatchRatio * 100).toFixed(2)}% ` +
      `over ${String(zoomCmp.unionInkPixels)} ink pixels (gap=${(zoomCmp.moveToUpGapMs ?? 0).toFixed(1)} ms)`,
  ).toBeGreaterThanOrEqual(0.95);

  // 3. Scroll by a fractional amount. The pen lift above sets `penBusyUntil = endStamp + penLockoutMs` (300 ms,
  // `src/engine/input/router.ts:444`) and the router ignores every touch before it (`:667`), two-finger pans
  // included, so a pan that starts earlier does nothing (ticket 204 on chromium-landscape: `Received: 0`).
  // Wait on the page clock until the lockout has passed (plus 20 ms of margin) before the drag.
  const penLiftStamp = zoomCmp.endStamp;
  if (penLiftStamp === undefined)
    throw new Error('measureWetVsCommitted returned no pen lift stamp');
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          (globalThis as unknown as { performance: { now(): number } }).performance.now(),
        ),
      {
        message: 'pen lockout (300 ms after the pen lift) has passed',
      },
    )
    .toBeGreaterThan(penLiftStamp + 320);
  const beforeTop = (await editorViewport(page))?.topPt ?? 0;
  await fingerDrag(
    viewport,
    [
      { x: box.width / 2 - 40, y: box.height * 0.65 },
      { x: box.width / 2 + 40, y: box.height * 0.65 },
    ],
    { x: 0, y: -73.7 },
    { steps: 6 },
  );
  await expect
    .poll(async () => Math.abs(((await editorViewport(page))?.topPt ?? 0) - beforeTop))
    .toBeGreaterThan(5);
  await expect.poll(async () => tileAlignmentErrors(await readTileMetrics(page))).toEqual([]);
});

test('[HF2] wet stroke before pointerup matches committed tile stroke on light paper (pen and highlighter)', async ({
  page,
}, testInfo) => {
  onlyOnTargetProjects(testInfo);
  await openNotebook(page, 1);

  const dpr = await page.evaluate(
    () => (globalThis as unknown as { devicePixelRatio: number }).devicePixelRatio,
  );
  expect(dpr).toBe(2);

  const viewport = page.locator('.viewport');
  const box = await viewport.boundingBox();
  if (!box) throw new Error('Missing .viewport');

  // 1. Pen stroke (14 timed samples; clip excludes start and end caps).
  await disablePenSnap(page);
  const penSamples = buildCurveSamples(190, 260, 195);
  const penClip = {
    x: Math.floor(box.x + 215),
    y: Math.floor(box.y + 236),
    width: 140,
    height: 48,
  };
  const penCmp = await measureWetVsCommitted(
    page,
    viewport,
    box,
    penSamples,
    penClip,
    77,
    testInfo,
    'fit-pen',
  );
  expect(penCmp.unionInkPixels).toBeGreaterThan(400);
  expect(
    penCmp.edgeTolerantMatchRatio,
    `Pen wet-vs-committed ink match: ${(penCmp.edgeTolerantMatchRatio * 100).toFixed(2)}% ` +
      `over ${String(penCmp.unionInkPixels)} ink pixels (gap=${(penCmp.moveToUpGapMs ?? 0).toFixed(1)} ms)`,
  ).toBeGreaterThanOrEqual(0.95);

  // 2. Highlighter stroke on light paper (14 timed samples; clip excludes start and end caps).
  await disableHighlighterStraight(page);
  const hiSamples = buildCurveSamples(190, 360, 195);
  const hiClip = {
    x: Math.floor(box.x + 215),
    y: Math.floor(box.y + 332),
    width: 140,
    height: 56,
  };
  const hiCmp = await measureWetVsCommitted(
    page,
    viewport,
    box,
    hiSamples,
    hiClip,
    78,
    testInfo,
    'fit-highlighter',
  );
  expect(hiCmp.unionInkPixels).toBeGreaterThan(800);
  expect(
    hiCmp.edgeTolerantMatchRatio,
    `Highlighter wet-vs-committed ink match: ${(hiCmp.edgeTolerantMatchRatio * 100).toFixed(2)}% ` +
      `over ${String(hiCmp.unionInkPixels)} ink pixels (gap=${(hiCmp.moveToUpGapMs ?? 0).toFixed(1)} ms)`,
  ).toBeGreaterThanOrEqual(0.95);
});
