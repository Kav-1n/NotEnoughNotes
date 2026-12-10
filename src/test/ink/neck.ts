/**
 * Neck and missing-ink measurement for pen strokes (HF4a, 2026-12-09). Pure Node (zlib only), no
 * canvas.
 *
 * Adapted from the HF4 dotted-stroke investigation harness (`dotlib.ts` and `beads.test.ts`, the
 * coordinator's scratch folder `brain/d4b39bf1-…/scratch/dotted/`, not in the repo): the cross
 * sections, the gap runs, the missing-ink regions, the PNG sheet and the PRNG keep that harness's
 * definitions. The change: coverage is computed lazily per device pixel from the repo's banded
 * nonzero winding field (`windingField` in `raster.ts`, the fill rule the app uses), so a matrix of
 * thousands of strokes runs in seconds instead of rasterising each stroke's whole box.
 *
 * - `CoverageField`: anti-aliased coverage (0..1) of an outline on a page-anchored device-pixel
 *   grid (`scale` device px per pt; device px i spans [i/scale, (i+1)/scale) pt), `ss`×`ss`
 *   supersamples per pixel.
 * - `crossSections`: ink per cross-section (device px) along a reference polyline; `gaps`: runs
 *   of sections below a limit (a "neck" is a run below half the nominal width).
 * - `missingInk`: device pixels well inside the disc-swept spine that end up less than half
 *   covered, and their 8-connected regions.
 * - `Sheet` + `writePng`: RGB PNGs with ink composited over paper as a canvas would (Node's
 *   `fs` and `zlib` through `process.getBuiltinModule`, as `src/test/nodeFs.ts` does, so the
 *   file stays inside the app's TypeScript and lint boundaries).
 */
import type { Outline } from '@/ink/outline';
import { windingField } from './raster';

interface NodeIo {
  writeFileSync(path: string, data: Uint8Array): void;
  deflateSync(data: Uint8Array, options: { level: number }): Uint8Array;
}

/** Node's `fs.writeFileSync` and `zlib.deflateSync` (test-only; Node 22.3+). */
function nodeIo(): NodeIo {
  const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;
  const fs = proc?.getBuiltinModule?.('node:fs') as Pick<NodeIo, 'writeFileSync'> | undefined;
  const zlib = proc?.getBuiltinModule?.('node:zlib') as Pick<NodeIo, 'deflateSync'> | undefined;
  if (!fs || !zlib) throw new Error('writePng needs Node.js (process.getBuiltinModule).');
  return { writeFileSync: fs.writeFileSync, deflateSync: zlib.deflateSync };
}

/** Lazy anti-aliased coverage of an outline (nonzero rule) on a page-anchored device grid. */
export class CoverageField {
  private readonly wind: (x: number, y: number) => number;
  private readonly memo = new Map<number, number>();
  constructor(
    outline: Outline,
    readonly scale: number,
    readonly ss = 4,
  ) {
    this.wind = windingField(outline);
  }

  /** Coverage of device pixel (i, j). */
  pixel(i: number, j: number): number {
    const key = (i + 1_000_000) * 2_000_003 + (j + 1_000_000);
    const hit = this.memo.get(key);
    if (hit !== undefined) {
      return hit;
    }
    let n = 0;
    const ss = this.ss;
    for (let b = 0; b < ss; b++) {
      const y = (j + (b + 0.5) / ss) / this.scale;
      for (let a = 0; a < ss; a++) {
        if (this.wind((i + (a + 0.5) / ss) / this.scale, y) !== 0) n++;
      }
    }
    const c = n / (ss * ss);
    this.memo.set(key, c);
    return c;
  }

  /** Bilinear coverage at a page point (pt), pixel centres at (i + 0.5) / scale. */
  at(xPt: number, yPt: number): number {
    const fx = xPt * this.scale - 0.5;
    const fy = yPt * this.scale - 0.5;
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const ax = fx - i;
    const ay = fy - j;
    return (
      (1 - ax) * (1 - ay) * this.pixel(i, j) +
      ax * (1 - ay) * this.pixel(i + 1, j) +
      (1 - ax) * ay * this.pixel(i, j + 1) +
      ax * ay * this.pixel(i + 1, j + 1)
    );
  }
}

/** Arc length of a polyline at each vertex. */
export function cumulative(xs: ArrayLike<number>, ys: ArrayLike<number>): number[] {
  const cum = [0];
  for (let i = 1; i < xs.length; i++) {
    cum.push(
      (cum[i - 1] ?? 0) +
        Math.hypot((xs[i] ?? 0) - (xs[i - 1] ?? 0), (ys[i] ?? 0) - (ys[i - 1] ?? 0)),
    );
  }
  return cum;
}

/**
 * Ink per cross-section in device px (the integral of coverage along the normal over ±`reachPt`)
 * every `stepDpx` along the polyline (pt), skipping `skipPt` at both ends. `seg` is the index of
 * each section's polyline vertex (the segment's end).
 */
export function crossSections(
  cv: CoverageField,
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  reachPt: number,
  skipPt = 0,
  stepDpx = 0.5,
): { width: number[]; at: number[]; seg: number[] } {
  const width: number[] = [];
  const at: number[] = [];
  const segs: number[] = [];
  const cum = cumulative(xs, ys);
  const total = cum[cum.length - 1] ?? 0;
  const step = stepDpx / cv.scale;
  const du = 0.25 / cv.scale;
  let seg = 1;
  for (let s = skipPt; s <= total - skipPt; s += step) {
    while (seg < xs.length - 1 && (cum[seg] ?? 0) < s) seg++;
    const ax = xs[seg - 1] ?? 0;
    const ay = ys[seg - 1] ?? 0;
    const bx = xs[seg] ?? 0;
    const by = ys[seg] ?? 0;
    const l = Math.hypot(bx - ax, by - ay) || 1;
    const f = Math.min(1, Math.max(0, (s - (cum[seg - 1] ?? 0)) / l));
    const px = ax + (bx - ax) * f;
    const py = ay + (by - ay) * f;
    const nx = -(by - ay) / l;
    const ny = (bx - ax) / l;
    let acc = 0;
    for (let u = -reachPt; u <= reachPt; u += du) acc += cv.at(px + nx * u, py + ny * u);
    width.push(acc * 0.25);
    at.push(s);
    segs.push(seg);
  }
  return { width, at, seg: segs };
}

/** Runs of cross-sections below `limit` (necks), and the share of sections below it. */
export function gaps(width: readonly number[], limit: number): { runs: number; share: number } {
  let runs = 0;
  let below = 0;
  let inRun = false;
  for (const w of width) {
    if (w < limit) {
      below++;
      if (!inRun) runs++;
      inRun = true;
    } else inRun = false;
  }
  return { runs, share: width.length ? below / width.length : 0 };
}

export function quantile(a: readonly number[], q: number): number {
  if (a.length === 0) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))] ?? NaN;
}

/**
 * Device pixels whose centre lies well inside the disc-swept spine (closer to a spine segment
 * than the interpolated half-width minus `marginDpx`, at an arc length more than `skipPt` from
 * either end) yet are covered less than `thr`, and the number of 8-connected regions they form.
 * For the pencil, measure the body outline (its grain holes are intended).
 */
export function missingInk(
  cv: CoverageField,
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  hw: ArrayLike<number>,
  skipPt = 1.5,
  marginDpx = 0.75,
  thr = 0.5,
  marginFrac = 0,
): { pixels: number; regions: number; first: [number, number] | null; list: [number, number][] } {
  const n = xs.length;
  if (n < 2) return { pixels: 0, regions: 0, first: null, list: [] };
  const cum = cumulative(xs, ys);
  const total = cum[n - 1] ?? 0;
  const scale = cv.scale;
  const margin = marginDpx / scale;
  const inside = new Set<number>();
  const KEY = 2_000_003;
  for (let k = 1; k < n; k++) {
    const ax = xs[k - 1] ?? 0;
    const ay = ys[k - 1] ?? 0;
    const bx = xs[k] ?? 0;
    const by = ys[k] ?? 0;
    const ha = hw[k - 1] ?? 0;
    const hb = hw[k] ?? 0;
    const h = Math.max(ha, hb);
    if (h <= margin) continue;
    const i0 = Math.floor((Math.min(ax, bx) - h) * scale);
    const i1 = Math.ceil((Math.max(ax, bx) + h) * scale);
    const j0 = Math.floor((Math.min(ay, by) - h) * scale);
    const j1 = Math.ceil((Math.max(ay, by) + h) * scale);
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    for (let j = j0; j <= j1; j++) {
      const py = (j + 0.5) / scale;
      for (let i = i0; i <= i1; i++) {
        const px = (i + 0.5) / scale;
        const f = l2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
        const s = (cum[k - 1] ?? 0) + f * Math.sqrt(l2);
        if (s <= skipPt || s >= total - skipPt) continue;
        const d = Math.hypot(px - ax - f * dx, py - ay - f * dy);
        const hf = ha + f * (hb - ha);
        if (d < hf - Math.max(margin, marginFrac * hf))
          inside.add((i + 1_000_000) * KEY + (j + 1_000_000));
      }
    }
  }
  const miss = new Set<number>();
  const list: [number, number][] = [];
  let first: [number, number] | null = null;
  for (const key of inside) {
    const i = Math.floor(key / KEY) - 1_000_000;
    const j = (key % KEY) - 1_000_000;
    if (cv.pixel(i, j) < thr) {
      miss.add(key);
      list.push([i, j]);
      first ??= [(i + 0.5) / scale, (j + 0.5) / scale];
    }
  }
  let regions = 0;
  const seen = new Set<number>();
  for (const key of miss) {
    if (seen.has(key)) continue;
    regions++;
    const stack = [key];
    seen.add(key);
    while (stack.length) {
      const q = stack.pop() ?? 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const r = q + di * KEY + dj;
          if (miss.has(r) && !seen.has(r)) {
            seen.add(r);
            stack.push(r);
          }
        }
    }
  }
  return { pixels: miss.size, regions, first, list };
}

/**
 * Enclosed holes: device pixels near the spine (closer than the interpolated half-width plus
 * `bandDpx`) covered less than `thr` that no 8-connected path of such pixels links to a pixel
 * outside that band (paper). A clean nonzero outline has none; a twisted one leaves a white
 * island inside the ink. Pixels within `skipPt` of either end count too (caps can twist).
 * A region counts only if one of its pixels lies inside the ideal disc-swept stroke by more
 * than `insideDpx`: the open middle of a loop that the spine itself draws (a tremor curl wider
 * than the pen) is paper in the ideal stroke too, not a hole in the ink.
 */
export function enclosedHoles(
  cv: CoverageField,
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  hw: ArrayLike<number>,
  bandDpx = 2,
  thr = 0.5,
  insideDpx = 0.75,
): { pixels: number; regions: number; first: [number, number] | null } {
  const n = xs.length;
  if (n < 2) return { pixels: 0, regions: 0, first: null };
  const scale = cv.scale;
  const band = bandDpx / scale;
  const inside = insideDpx / scale;
  const KEY = 2_000_003;
  const inBand = new Set<number>();
  const deep = new Set<number>();
  for (let k = 1; k < n; k++) {
    const ax = xs[k - 1] ?? 0;
    const ay = ys[k - 1] ?? 0;
    const bx = xs[k] ?? 0;
    const by = ys[k] ?? 0;
    const ha = (hw[k - 1] ?? 0) + band;
    const hb = (hw[k] ?? 0) + band;
    const h = Math.max(ha, hb);
    const i0 = Math.floor((Math.min(ax, bx) - h) * scale);
    const i1 = Math.ceil((Math.max(ax, bx) + h) * scale);
    const j0 = Math.floor((Math.min(ay, by) - h) * scale);
    const j1 = Math.ceil((Math.max(ay, by) + h) * scale);
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    for (let j = j0; j <= j1; j++) {
      const py = (j + 0.5) / scale;
      for (let i = i0; i <= i1; i++) {
        const px = (i + 0.5) / scale;
        const f = l2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
        const d = Math.hypot(px - ax - f * dx, py - ay - f * dy);
        const hf = ha + f * (hb - ha);
        if (d < hf) {
          const key = (i + 1_000_000) * KEY + (j + 1_000_000);
          inBand.add(key);
          if (d < hf - band - inside) deep.add(key);
        }
      }
    }
  }
  const low = new Set<number>();
  for (const key of inBand) {
    const i = Math.floor(key / KEY) - 1_000_000;
    const j = (key % KEY) - 1_000_000;
    if (cv.pixel(i, j) < thr) low.add(key);
  }
  // Flood from low pixels touching a pixel outside the band (paper).
  const reached = new Set<number>();
  const stack: number[] = [];
  for (const key of low) {
    let edge = false;
    for (let dj = -1; dj <= 1 && !edge; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!inBand.has(key + di * KEY + dj)) {
          edge = true;
          break;
        }
      }
    if (edge) {
      reached.add(key);
      stack.push(key);
    }
  }
  while (stack.length) {
    const q = stack.pop() ?? 0;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const r = q + di * KEY + dj;
        if (low.has(r) && !reached.has(r)) {
          reached.add(r);
          stack.push(r);
        }
      }
  }
  const holes = new Set<number>();
  for (const key of low) {
    if (!reached.has(key)) holes.add(key);
  }
  let first: [number, number] | null = null;
  let regions = 0;
  let pixels = 0;
  const seen = new Set<number>();
  for (const key of holes) {
    if (seen.has(key)) continue;
    const region = [key];
    const st = [key];
    seen.add(key);
    while (st.length) {
      const q = st.pop() ?? 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const r = q + di * KEY + dj;
          if (holes.has(r) && !seen.has(r)) {
            seen.add(r);
            st.push(r);
            region.push(r);
          }
        }
    }
    if (!region.some((k) => deep.has(k))) continue;
    regions++;
    pixels += region.length;
    if (first === null) {
      const i = Math.floor(key / KEY) - 1_000_000;
      const j = (key % KEY) - 1_000_000;
      first = [(i + 0.5) / scale, (j + 0.5) / scale];
    }
  }
  return { pixels, regions, first };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Writes an 8-bit RGB PNG. */
export function writePng(path: string, w: number, h: number, rgb: Uint8Array): void {
  const io = nodeIo();
  const raw = new Uint8Array((w * 3 + 1) * h);
  for (let j = 0; j < h; j++) {
    raw[j * (w * 3 + 1)] = 0;
    raw.set(rgb.subarray(j * w * 3, (j + 1) * w * 3), j * (w * 3 + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, w);
  view.setUint32(4, h);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', new Uint8Array(io.deflateSync(raw, { level: 9 }))),
    chunk('IEND', new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    png.set(p, at);
    at += p.length;
  }
  io.writeFileSync(path, png);
}

function hexRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

/** A device-pixel sheet: coverage composited over paper. */
export class Sheet {
  readonly rgb: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
    paper = '#FFFFFF',
  ) {
    this.rgb = new Uint8Array(w * h * 3);
    const [r, g, b] = hexRgb(paper);
    for (let k = 0; k < w * h; k++) {
      this.rgb[3 * k] = r;
      this.rgb[3 * k + 1] = g;
      this.rgb[3 * k + 2] = b;
    }
  }

  /**
   * Composites the field's device pixels [i0, i0 + w) × [j0, j0 + h) with pixel (i0, j0) at
   * sheet pixel (ox, oy), with alpha `alpha` (the highlighter's translucency).
   */
  blit(
    cv: CoverageField,
    i0: number,
    j0: number,
    w: number,
    h: number,
    ox: number,
    oy: number,
    ink = '#191820',
    alpha = 1,
  ): void {
    const [r, g, b] = hexRgb(ink);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const X = ox + i;
        const Y = oy + j;
        if (X < 0 || Y < 0 || X >= this.w || Y >= this.h) continue;
        const a = cv.pixel(i0 + i, j0 + j) * alpha;
        if (a <= 0) continue;
        const k = 3 * (Y * this.w + X);
        this.rgb[k] = Math.round((this.rgb[k] ?? 0) * (1 - a) + r * a);
        this.rgb[k + 1] = Math.round((this.rgb[k + 1] ?? 0) * (1 - a) + g * a);
        this.rgb[k + 2] = Math.round((this.rgb[k + 2] ?? 0) * (1 - a) + b * a);
      }
  }

  /** Writes the sheet, optionally magnified `zoom`× (nearest neighbour, to show device pixels). */
  png(path: string, zoom = 1): void {
    if (zoom === 1) {
      writePng(path, this.w, this.h, this.rgb);
      return;
    }
    const W = this.w * zoom;
    const H = this.h * zoom;
    const out = new Uint8Array(W * H * 3);
    for (let Y = 0; Y < H; Y++)
      for (let X = 0; X < W; X++) {
        const s = 3 * (((Y / zoom) | 0) * this.w + ((X / zoom) | 0));
        const d = 3 * (Y * W + X);
        out[d] = this.rgb[s] ?? 0;
        out[d + 1] = this.rgb[s + 1] ?? 0;
        out[d + 2] = this.rgb[s + 2] ?? 0;
      }
    writePng(path, W, H, out);
  }
}

/** Deterministic PRNG (mulberry32) and a Gaussian from it. */
export function rng(seed: number): { u: () => number; g: () => number } {
  let a = seed >>> 0;
  const u = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const g = (): number => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  return { u, g };
}
