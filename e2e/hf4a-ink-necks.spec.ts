/**
 * HF4a: no paper inside a pen stroke at Kavin's zoom (203 %) and at 179 %, wet (before pointerup) and committed.
 *
 * Kavin's iPad showed thin white cuts across Ballpoint strokes, while writing and after the lift. Their cause was the
 * outline, not the renderer: where the input turned back by less than the stroke's half-width, the outline's left and
 * right edges crossed and the nonzero fill left the spine bare. These strokes go through the real input path (timed
 * pen PointerEvents on the viewport, with snapping off) and every interior column of device pixels across the stroke
 * must keep its core inked: a pixel over half ink, no paper-coloured pixel between the inked rows, and at least half
 * the median ink. The jittered stroke is `necks.test.ts`'s lateral zigzag (0.2 pt forward and 0.3 pt across per
 * sample, 10 pt/s, pressure 0.3); the staircase is a 10 pt/s line whose samples fall on whole CSS pixels (a 1/zoom pt
 * staircase, with repeats) after a little noise.
 *
 * This is a guard, not the fail-first proof: on 68f6943 these inputs left the spine bare only in slivers much thinner
 * than a device pixel (the unit tests find them by winding number), so this spec passes there too. Its shots show the
 * difference: 68f6943 drew the zigzag about a quarter thinner and pinched the staircase to 54 % of its median column
 * ink at 203 %, HF4a to 68 %.
 *
 * With `SHOTS=1` each clip is saved, at device pixels 1:1, as `.shots/HF4a/<HF4A_BUILD or head>-<project>-<label>.png`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { editorViewport, openNotebook, strokeCount } from './support/editor.ts';
import { expect, test, type Locator, type Page, type TestInfo } from './support/test.ts';

const TARGET_PROJECTS = ['chromium-landscape', 'webkit-landscape'] as const;
const WHEEL_ZOOM_FACTOR = 0.01;
const SHOTS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '.shots',
  'HF4a',
);

function onlyOnTargetProjects(testInfo: TestInfo): void {
  test.skip(
    !(TARGET_PROJECTS as readonly string[]).includes(testInfo.project.name),
    'HF4a stroke pixel checks run on chromium-landscape and webkit-landscape (dpr 2)',
  );
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A pen sample in page points from the stroke's origin, with its time in ms from the first sample. */
interface PtSample {
  readonly x: number;
  readonly y: number;
  readonly t: number;
  readonly pressure: number;
}

async function waitTwoFrames(page: Page): Promise<void> {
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
}

async function disablePenSnap(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: {
        services?: {
          services?: { prefs?: { accessor?: { setGesture(key: string, value: unknown): void } } };
        };
      };
    };
    g.__nen?.services?.services?.prefs?.accessor?.setGesture('snap.enabled', false);
  });
}

/** Zooms to `target` around `at` in one Ctrl+wheel step (`zoom × exp(−deltaY × 0.01)`) and waits for the camera. */
async function zoomTo(page: Page, viewport: Locator, target: number, at: Point): Promise<number> {
  const from = (await editorViewport(page))?.zoom;
  if (from === undefined) throw new Error('No viewport');
  const deltaY = -Math.log(target / from) / WHEEL_ZOOM_FACTOR;
  await viewport.evaluate(
    (el, p) => {
      const g = globalThis as unknown as { WheelEvent: new (type: string, init: object) => object };
      const node = el as unknown as { dispatchEvent(event: object): boolean };
      node.dispatchEvent(
        new g.WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          deltaY: p.deltaY,
          clientX: p.x,
          clientY: p.y,
        }),
      );
    },
    { x: at.x, y: at.y, deltaY },
  );
  await expect
    .poll(async () => Math.abs(((await editorViewport(page))?.zoom ?? 0) / target - 1))
    .toBeLessThan(0.02);
  await page.waitForTimeout(300);
  await waitTwoFrames(page);
  return (await editorViewport(page))?.zoom ?? target;
}

/** A small seeded generator (mulberry32), so the noisy staircase is the same on every run. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `necks.test.ts`'s lateral zigzag, 150 samples long (30 pt), timed at 10 pt/s along its path. */
function zigzag(): PtSample[] {
  const out: PtSample[] = [];
  let t = 0;
  for (let i = 0; i < 150; i += 1) {
    if (i > 0) t += (Math.hypot(0.2, 0.3) / 10) * 1000;
    out.push({ x: i * 0.2, y: (i % 2) * 0.3, t, pressure: 0.3 });
  }
  return out;
}

/** A 30 pt line rising 0.3 pt per pt at 10 pt/s, sampled at 240 Hz; rounded to whole CSS pixels later. */
function staircase(): PtSample[] {
  const random = seeded(4242);
  const gauss = (): number =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const out: PtSample[] = [];
  const count = Math.round((30 / 10) * 240);
  for (let i = 0; i <= count; i += 1) {
    const x = (30 * i) / count;
    out.push({
      x: x + 0.05 * gauss(),
      y: -0.3 * x + 0.05 * gauss(),
      t: (i * 1000) / 240,
      pressure: 0.4,
    });
  }
  return out;
}

interface DecodedPng {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

/** Minimal PNG decoder for 8-bit RGB/RGBA non-interlaced screenshots (as in `hf2-ink-sharpness.spec.ts`). */
function decodePng(buf: Buffer): DecodedPng {
  if (buf.length < 33 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    throw new Error('Not a PNG buffer');
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat: Buffer[] = [];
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
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG: bitDepth=${String(bitDepth)} colorType=${String(colorType)}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const recon = new Uint8Array(height * stride);
  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    return pb <= pc ? b : c;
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
  for (let i = 0, j = 0; i < recon.length; i += bpp, j += 4) {
    rgba[j] = recon[i] ?? 0;
    rgba[j + 1] = recon[i + 1] ?? 0;
    rgba[j + 2] = recon[i + 2] ?? 0;
    rgba[j + 3] = bpp === 4 ? (recon[i + 3] ?? 0) : 255;
  }
  return { width, height, rgba };
}

interface NeckScan {
  /** Interior columns scanned (the caps and tapers are left out). */
  readonly columns: number;
  /** Interior columns with no pixel over half ink: a cut right across the stroke. */
  readonly bare: number;
  /** Interior columns with a paper-coloured pixel between their inked rows: a hole or a bare spine. */
  readonly paperInside: number;
  /** Interior columns with less than half the median column ink: a neck. */
  readonly thin: number;
  readonly firstIssue: string;
}

/**
 * Scans the stroke in `png` column by column (the strokes run left to right). Ink is measured by luminance between the
 * paper (the brightest corner) and the pen (#191820); `marginPx` device pixels are left out at each end.
 */
function scanStroke(png: DecodedPng, marginPx: number): NeckScan {
  const lum = (i: number): number =>
    0.299 * (png.rgba[i] ?? 0) + 0.587 * (png.rgba[i + 1] ?? 0) + 0.114 * (png.rgba[i + 2] ?? 0);
  const corners = [0, png.width - 1, (png.height - 1) * png.width, png.height * png.width - 1];
  const paper = Math.max(...corners.map((p) => lum(p * 4)));
  const pen = 0.299 * 0x19 + 0.587 * 0x18 + 0.114 * 0x20;
  const ink = (x: number, y: number): number =>
    Math.min(1, Math.max(0, (paper - lum((y * png.width + x) * 4)) / (paper - pen)));
  const inked: number[] = [];
  for (let x = 0; x < png.width; x += 1) {
    for (let y = 0; y < png.height; y += 1) {
      if (ink(x, y) > 0.5) {
        inked.push(x);
        break;
      }
    }
  }
  const first = inked[0] ?? 0;
  const last = inked[inked.length - 1] ?? -1;
  const sums: number[] = [];
  let bare = 0;
  let paperInside = 0;
  let firstIssue = '';
  for (let x = first + marginPx; x <= last - marginPx; x += 1) {
    let top = -1;
    let bottom = -1;
    let sum = 0;
    for (let y = 0; y < png.height; y += 1) {
      const v = ink(x, y);
      sum += v;
      if (v > 0.5) {
        if (top < 0) top = y;
        bottom = y;
      }
    }
    sums.push(sum);
    if (top < 0) {
      bare += 1;
      firstIssue ||= `column ${String(x)}: no pixel over half ink`;
      continue;
    }
    for (let y = top; y <= bottom; y += 1) {
      if (ink(x, y) < 0.2) {
        paperInside += 1;
        firstIssue ||= `column ${String(x)}: paper at row ${String(y)} between inked rows ${String(top)}-${String(bottom)}`;
        break;
      }
    }
  }
  const sorted = [...sums].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  let thin = 0;
  sums.forEach((sum, i) => {
    if (sum < 0.5 * median) {
      thin += 1;
      firstIssue ||= `column ${String(first + marginPx + i)}: ${sum.toFixed(2)} ink, median ${median.toFixed(2)}`;
    }
  });
  return { columns: sums.length, bare, paperInside, thin, firstIssue };
}

function saveShot(testInfo: TestInfo, label: string, png: Buffer): void {
  if (process.env.SHOTS !== '1') return;
  const build = (process.env.HF4A_BUILD ?? 'head').replace(/[^A-Za-z0-9_-]/g, '_');
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.writeFileSync(path.join(SHOTS_DIR, `${build}-${testInfo.project.name}-${label}.png`), png);
}

/**
 * Draws `samples` with timed pen PointerEvents (stamped with their own times, dispatched at the same pace) at `origin`
 * (CSS px in the viewport) and `zoom` CSS px per pt, rounding each position to whole CSS px when `whole` is set. Scans
 * the stroke before pointerup (the wet layer) and after the commit.
 */
async function drawAndScan(
  page: Page,
  viewport: Locator,
  box: { readonly x: number; readonly y: number },
  stroke: {
    readonly label: string;
    readonly samples: readonly PtSample[];
    readonly origin: Point;
    readonly zoom: number;
    readonly whole: boolean;
    readonly pointerId: number;
  },
  testInfo: TestInfo,
): Promise<{ readonly wet: NeckScan; readonly committed: NeckScan }> {
  const before = await strokeCount(page);
  const css = stroke.samples.map((s) => {
    const x = box.x + stroke.origin.x + s.x * stroke.zoom;
    const y = box.y + stroke.origin.y + s.y * stroke.zoom;
    return {
      x: stroke.whole ? Math.round(x) : x,
      y: stroke.whole ? Math.round(y) : y,
      t: s.t,
      pressure: s.pressure,
    };
  });
  const xs = css.map((s) => s.x);
  const ys = css.map((s) => s.y);
  const clip = {
    x: Math.floor(Math.min(...xs) - 12),
    y: Math.floor(Math.min(...ys) - 12),
    width: Math.ceil(Math.max(...xs) - Math.min(...xs) + 24),
    height: Math.ceil(Math.max(...ys) - Math.min(...ys) + 24),
  };
  const end = await viewport.evaluate(
    async (el, payload) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
        performance: { now(): number };
      };
      const node = el as unknown as { dispatchEvent(ev: unknown): boolean };
      const started = g.performance.now();
      const send = (
        type: string,
        s: { x: number; y: number; pressure: number },
        at: number,
      ): void => {
        const ev = new g.PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: payload.pointerId,
          pointerType: 'pen',
          isPrimary: true,
          clientX: s.x,
          clientY: s.y,
          pressure: s.pressure,
          tiltX: 0,
          tiltY: 0,
          twist: 0,
          width: 0.5,
          height: 0.5,
          button: type === 'pointermove' ? -1 : 0,
          buttons: 1,
        });
        Object.defineProperty(ev, 'timeStamp', { value: at, configurable: true });
        node.dispatchEvent(ev);
      };
      const head = payload.samples[0];
      if (!head) return started;
      send('pointerdown', head, started);
      let at = started;
      for (let i = 1; i < payload.samples.length; i += 1) {
        const s = payload.samples[i];
        if (!s) continue;
        at = started + s.t;
        const wait = at - g.performance.now();
        if (wait > 1) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, wait);
          });
        }
        send('pointermove', s, at);
      }
      return at;
    },
    { samples: css, pointerId: stroke.pointerId },
  );
  await waitTwoFrames(page);
  const wetPng = await page.screenshot({ clip });
  const last = css[css.length - 1];
  if (!last) throw new Error('No samples');
  await viewport.evaluate(
    (el, payload) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
      };
      const node = el as unknown as { dispatchEvent(ev: unknown): boolean };
      const ev = new g.PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: payload.pointerId,
        pointerType: 'pen',
        isPrimary: true,
        clientX: payload.x,
        clientY: payload.y,
        pressure: 0,
        button: 0,
        buttons: 0,
      });
      Object.defineProperty(ev, 'timeStamp', { value: payload.at, configurable: true });
      node.dispatchEvent(ev);
    },
    { x: last.x, y: last.y, at: end, pointerId: stroke.pointerId },
  );
  await expect.poll(() => strokeCount(page)).toBe(before + 1);
  await page.waitForTimeout(150);
  await waitTwoFrames(page);
  const committedPng = await page.screenshot({ clip });
  saveShot(testInfo, `${stroke.label}-wet`, wetPng);
  saveShot(testInfo, `${stroke.label}-committed`, committedPng);
  // Six points at each end hold the caps and the Ballpoint's tapers.
  const margin = Math.ceil(6 * stroke.zoom * 2);
  return {
    wet: scanStroke(decodePng(wetPng), margin),
    committed: scanStroke(decodePng(committedPng), margin),
  };
}

for (const zoom of [2.03, 1.79]) {
  test(`[HF4a] no paper inside Ballpoint strokes at ${String(Math.round(zoom * 100))} %, wet and committed`, async ({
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
    await disablePenSnap(page);
    const actual = await zoomTo(page, viewport, zoom, {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    });
    const strokes = [
      {
        label: `z${String(Math.round(zoom * 100))}-zigzag`,
        samples: zigzag(),
        dy: -60,
        whole: false,
      },
      {
        label: `z${String(Math.round(zoom * 100))}-staircase`,
        samples: staircase(),
        dy: 60,
        whole: true,
      },
    ];
    let pointerId = 91;
    for (const { label, samples, dy, whole } of strokes) {
      const result = await drawAndScan(
        page,
        viewport,
        box,
        {
          label,
          samples,
          origin: { x: box.width / 2 - 15 * actual, y: box.height / 2 + dy },
          zoom: actual,
          whole,
          pointerId,
        },
        testInfo,
      );
      pointerId += 1;
      for (const phase of ['wet', 'committed'] as const) {
        const scan = result[phase];
        testInfo.annotations.push({
          type: 'hf4a-scan',
          description: `${label} ${phase}: ${JSON.stringify(scan)}`,
        });
        expect(scan.columns, `${label} ${phase}: interior columns`).toBeGreaterThan(40);
        expect(
          { bare: scan.bare, paperInside: scan.paperInside, thin: scan.thin },
          `${label} ${phase}: ${scan.firstIssue}`,
        ).toEqual({ bare: 0, paperInside: 0, thin: 0 });
      }
    }
  });
}
