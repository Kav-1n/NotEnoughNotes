/**
 * Test helper: the filled area of an outline's traced path under `OUTLINE_FILL_RULE`
 * (nonzero), by scanline rasterisation. Unlike the shoelace formula it counts overlapping
 * regions (for example a round cap that wraps 1.5 turns) once. Pure: no DOM.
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
