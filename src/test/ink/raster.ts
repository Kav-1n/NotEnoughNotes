/**
 * Test helpers for an outline's traced path under `OUTLINE_FILL_RULE` (nonzero), pure (no DOM):
 * the filled area by scanline rasterisation (unlike the shoelace formula it counts overlapping
 * regions, for example a round cap that wraps 1.5 turns, once); winding numbers at points
 * (`windingAt`, and `windingField` for many points); a page-anchored pixel raster
 * (`rasterize`, whose pixel centres depend only on the global pixel index, so tiles and the
 * whole window sample the same points); and, for the pencil (B1p), the body and hole split
 * (`bodyOutline`, `holeQuads`) and the body and filled areas on page-anchored scanlines
 * (`gridAreas`).
 */
import { OUTLINE_FILL_RULE, traceOutline, type Outline, type PathSink } from '@/ink/outline';

/** Line segments per quadratic when flattening. */
const FLATTEN_STEPS = 16;

/** Flattens the traced path into closed polylines (x, y pairs). */
export function flattenOutline(outline: Outline): number[][] {
  const rings: number[][] = [];
  let ring: number[] = [];
  let cx = 0;
  let cy = 0;
  const sink: PathSink = {
    moveTo(x, y) {
      ring = [x, y];
      rings.push(ring);
      cx = x;
      cy = y;
    },
    lineTo(x, y) {
      ring.push(x, y);
      cx = x;
      cy = y;
    },
    quadraticCurveTo(qx, qy, x, y) {
      for (let s = 1; s <= FLATTEN_STEPS; s++) {
        const t = s / FLATTEN_STEPS;
        const u = 1 - t;
        ring.push(u * u * cx + 2 * u * t * qx + t * t * x, u * u * cy + 2 * u * t * qy + t * t * y);
      }
      cx = x;
      cy = y;
    },
    closePath() {
      // Rings are closed implicitly.
    },
  };
  traceOutline(outline, sink);
  return rings;
}

/**
 * The area (pt²) covered by the outline's traced path with the nonzero rule, sampled on
 * `scanlines` horizontal lines across its bounding box (exact crossings along each line).
 */
export function filledArea(outline: Outline, scanlines = 400): number {
  const rings = flattenOutline(outline);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of rings) {
    for (let i = 1; i < r.length; i += 2) {
      const y = r[i] ?? 0;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!(maxY > minY)) {
    return 0;
  }
  const dy = (maxY - minY) / scanlines;
  const rows: { x: number; w: number }[][] = Array.from({ length: scanlines }, () => []);
  for (const r of rings) {
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = r[i * 2] ?? 0;
      const y0 = r[i * 2 + 1] ?? 0;
      const x1 = r[j * 2] ?? 0;
      const y1 = r[j * 2 + 1] ?? 0;
      if (y0 === y1) {
        continue;
      }
      const lo = Math.min(y0, y1);
      const hi = Math.max(y0, y1);
      // Scanline k samples y = minY + (k + 0.5)·dy; an edge covers lines with lo <= y < hi.
      const k0 = Math.max(0, Math.ceil((lo - minY) / dy - 0.5));
      const k1 = Math.min(scanlines - 1, Math.ceil((hi - minY) / dy - 0.5) - 1);
      const w = y1 > y0 ? 1 : -1;
      for (let k = k0; k <= k1; k++) {
        const y = minY + (k + 0.5) * dy;
        if (y < lo || y >= hi) {
          continue;
        }
        rows[k]?.push({ x: x0 + ((y - y0) / (y1 - y0)) * (x1 - x0), w });
      }
    }
  }
  let area = 0;
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let winding = 0;
    for (let i = 0; i < row.length; i++) {
      const c = row[i];
      if (c === undefined) continue;
      winding += c.w;
      const next = row[i + 1];
      if (winding !== 0 && next !== undefined) {
        area += (next.x - c.x) * dy;
      }
    }
  }
  return area;
}

/** Compile-time guard: `filledArea` implements the nonzero rule only. */
export const FILL_RULE_CHECKED: 'nonzero' = OUTLINE_FILL_RULE;

/**
 * The body and the full filled area (pt², nonzero rule) of an outline in one pass, on
 * page-anchored scanlines y = (k + 0.5)·dy with exact crossings along each line. Unlike
 * `filledArea`, the lines do not depend on the outline's bounds, so two outlines are sampled on
 * the same lines and a hole they share is measured identically in both (B1p monotonicity).
 */
export function gridAreas(outline: Outline, dy: number): { body: number; full: number } {
  const bodyRings = flattenOutline(bodyOutline(outline)).length;
  const rings = flattenOutline(outline);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of rings) {
    for (let i = 1; i < r.length; i += 2) {
      const y = r[i] ?? 0;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!(maxY > minY)) {
    return { body: 0, full: 0 };
  }
  const k0 = Math.floor(minY / dy - 0.5);
  const lines = Math.ceil(maxY / dy - 0.5) - k0 + 1;
  const rows: { x: number; w: number; body: boolean }[][] = Array.from({ length: lines }, () => []);
  rings.forEach((r, ri) => {
    const body = ri < bodyRings;
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = r[i * 2] ?? 0;
      const y0 = r[i * 2 + 1] ?? 0;
      const x1 = r[j * 2] ?? 0;
      const y1 = r[j * 2 + 1] ?? 0;
      if (y0 === y1) {
        continue;
      }
      const lo = Math.min(y0, y1);
      const hi = Math.max(y0, y1);
      const first = Math.max(0, Math.floor(lo / dy - 0.5) - k0);
      const last = Math.min(lines - 1, Math.ceil(hi / dy - 0.5) - k0);
      for (let k = first; k <= last; k++) {
        const y = (k0 + k + 0.5) * dy;
        if (y < lo || y >= hi) {
          continue;
        }
        rows[k]?.push({ x: x0 + ((y - y0) / (y1 - y0)) * (x1 - x0), w: y1 > y0 ? 1 : -1, body });
      }
    }
  });
  let body = 0;
  let full = 0;
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let windBody = 0;
    let windFull = 0;
    for (let i = 0; i + 1 < row.length; i++) {
      const c = row[i];
      const next = row[i + 1];
      if (c === undefined || next === undefined) continue;
      if (c.body) windBody += c.w;
      windFull += c.w;
      if (windBody !== 0) body += (next.x - c.x) * dy;
      if (windFull !== 0) full += (next.x - c.x) * dy;
    }
  }
  return { body, full };
}

/** Index of the first vertex after an outline's body contours (all vertices when it has none). */
export function bodyEnd(outline: Outline): number {
  const total = outline.points.length / 2;
  const nb = outline.bodyContours;
  return nb === undefined ? total : (outline.contours[nb] ?? total);
}

/** The body of an outline: its first `bodyContours` contours (the whole outline when absent). */
export function bodyOutline(outline: Outline): Outline {
  const nb = outline.bodyContours;
  if (nb === undefined) {
    return outline;
  }
  return {
    points: outline.points.subarray(0, bodyEnd(outline) * 2),
    contours: outline.contours.subarray(0, Math.min(nb, outline.contours.length)),
    bodyContours: nb,
  };
}

/** The pencil's grain hole quads after the body (8 numbers each; empty for other outlines). */
export function holeQuads(outline: Outline): Float64Array {
  return outline.points.subarray(bodyEnd(outline) * 2);
}

/** Calls `edge` for every edge of every flattened ring of the traced path. */
function forEachEdge(
  rings: readonly number[][],
  edge: (x0: number, y0: number, x1: number, y1: number) => void,
): void {
  for (const r of rings) {
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      edge(r[i * 2] ?? 0, r[i * 2 + 1] ?? 0, r[j * 2] ?? 0, r[j * 2 + 1] ?? 0);
    }
  }
}

/**
 * Winding number of the traced path (flattened like `filledArea`) around (px, py): the signed
 * crossings left of the point on its horizontal line, with `filledArea`'s half-open edge rule.
 * Inside under nonzero fill when it is not 0.
 */
export function windingAt(outline: Outline, px: number, py: number): number {
  let winding = 0;
  forEachEdge(flattenOutline(outline), (x0, y0, x1, y1) => {
    const lo = Math.min(y0, y1);
    const hi = Math.max(y0, y1);
    if (y0 === y1 || py < lo || py >= hi) {
      return;
    }
    if (x0 + ((py - y0) / (y1 - y0)) * (x1 - x0) < px) {
      winding += y1 > y0 ? 1 : -1;
    }
  });
  return winding;
}

/**
 * A winding-number oracle for many points (same rule as `windingAt`): the traced path is
 * flattened once and its edges are bucketed by horizontal band.
 */
export function windingField(outline: Outline): (px: number, py: number) => number {
  const edges: number[] = [];
  let minY = Infinity;
  let maxY = -Infinity;
  forEachEdge(flattenOutline(outline), (x0, y0, x1, y1) => {
    if (y0 !== y1) {
      edges.push(x0, y0, x1, y1);
      minY = Math.min(minY, y0, y1);
      maxY = Math.max(maxY, y0, y1);
    }
  });
  const count = edges.length / 4;
  if (count === 0) {
    return () => 0;
  }
  const bands = Math.max(1, Math.min(4096, Math.ceil(count / 4)));
  const height = (maxY - minY) / bands;
  const band = (y: number): number =>
    height > 0 ? Math.min(bands - 1, Math.max(0, Math.floor((y - minY) / height))) : 0;
  const buckets: number[][] = Array.from({ length: bands }, () => []);
  for (let e = 0; e < count; e++) {
    const y0 = edges[e * 4 + 1] ?? 0;
    const y1 = edges[e * 4 + 3] ?? 0;
    for (let b = band(Math.min(y0, y1)); b <= band(Math.max(y0, y1)); b++) {
      buckets[b]?.push(e);
    }
  }
  return (px, py) => {
    if (!(py >= minY && py < maxY)) {
      return 0;
    }
    let winding = 0;
    for (const e of buckets[band(py)] ?? []) {
      const x0 = edges[e * 4] ?? 0;
      const y0 = edges[e * 4 + 1] ?? 0;
      const x1 = edges[e * 4 + 2] ?? 0;
      const y1 = edges[e * 4 + 3] ?? 0;
      if (py < Math.min(y0, y1) || py >= Math.max(y0, y1)) {
        continue;
      }
      if (x0 + ((py - y0) / (y1 - y0)) * (x1 - x0) < px) {
        winding += y1 > y0 ? 1 : -1;
      }
    }
    return winding;
  };
}

/**
 * A page-anchored raster of the traced path under nonzero fill: pixel (i, j) of the `cols` ×
 * `rows` window is 1 when the centre ((i0 + i + 0.5)·step, (j0 + j + 0.5)·step) is inside
 * (`windingAt`'s rule). Pixel centres depend only on the global pixel index, so a window and
 * any tile of it sample the same points. Rings whose bounds miss the window are skipped: a
 * closed ring wholly left of a pixel adds no winding.
 */
export function rasterize(
  outline: Outline,
  i0: number,
  j0: number,
  cols: number,
  rows: number,
  step: number,
): Uint8Array {
  const out = new Uint8Array(cols * rows);
  const left = i0 * step;
  const right = (i0 + cols) * step;
  const top = j0 * step;
  const bottom = (j0 + rows) * step;
  const kept = flattenOutline(outline).filter((r) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i + 1 < r.length; i += 2) {
      const x = r[i] ?? 0;
      const y = r[i + 1] ?? 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return maxX >= left && minX <= right && maxY >= top && minY <= bottom;
  });
  const crossings: { x: number; w: number }[][] = Array.from({ length: rows }, () => []);
  forEachEdge(kept, (x0, y0, x1, y1) => {
    if (y0 === y1) {
      return;
    }
    const lo = Math.min(y0, y1);
    const hi = Math.max(y0, y1);
    const first = Math.max(0, Math.floor(lo / step - 0.5) - j0);
    const last = Math.min(rows - 1, Math.ceil(hi / step - 0.5) - j0);
    for (let j = first; j <= last; j++) {
      const py = (j0 + j + 0.5) * step;
      if (py < lo || py >= hi) {
        continue;
      }
      crossings[j]?.push({ x: x0 + ((py - y0) / (y1 - y0)) * (x1 - x0), w: y1 > y0 ? 1 : -1 });
    }
  });
  crossings.forEach((row, j) => {
    row.sort((a, b) => a.x - b.x);
    let k = 0;
    let winding = 0;
    for (let i = 0; i < cols; i++) {
      const px = (i0 + i + 0.5) * step;
      while (k < row.length && (row[k]?.x ?? Infinity) < px) {
        winding += row[k]?.w ?? 0;
        k++;
      }
      out[j * cols + i] = winding !== 0 ? 1 : 0;
    }
  });
  return out;
}
