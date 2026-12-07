/**
 * Pixel probe (B1b item 22; E1): reads what the user sees at a client point from the engine's canvases, top-most
 * layer first. Used by the harness and `__nen.editor` E2E checks; never on a hot path (it reads layout).
 */

export interface ProbeLayer {
  /** `wet`, `ink` or `base` (the canvas's layer class). */
  readonly layer: string;
  readonly rgba: readonly [number, number, number, number];
}

export interface ProbeResult {
  /** The top-most non-transparent layer, or `null` when every layer is transparent there. */
  readonly top: ProbeLayer | null;
  readonly layers: readonly ProbeLayer[];
}

export interface ProbeCanvas {
  readonly width: number;
  readonly height: number;
  readonly classList: { contains(token: string): boolean };
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  getContext(
    type: '2d',
    options?: { willReadFrequently?: boolean },
  ): {
    getImageData(sx: number, sy: number, sw: number, sh: number): { data: ArrayLike<number> };
  } | null;
}

const LAYERS = ['wet', 'ink', 'base'] as const;

function layerOf(canvas: ProbeCanvas): string {
  for (const layer of LAYERS) if (canvas.classList.contains(layer)) return layer;
  return 'other';
}

/** Probes `canvases` (in paint order, bottom first) at a client point. */
export function probeCanvases(
  canvases: readonly ProbeCanvas[],
  clientX: number,
  clientY: number,
): ProbeResult {
  const layers: ProbeLayer[] = [];
  for (let i = canvases.length - 1; i >= 0; i -= 1) {
    const canvas = canvases[i];
    if (canvas === undefined || canvas.width === 0 || canvas.height === 0) continue;
    const r = canvas.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (
      clientX < r.left ||
      clientY < r.top ||
      clientX >= r.left + r.width ||
      clientY >= r.top + r.height
    )
      continue;
    const x = Math.floor(((clientX - r.left) / r.width) * canvas.width);
    const y = Math.floor(((clientY - r.top) / r.height) * canvas.height);
    const ctx = canvas.getContext('2d');
    if (ctx === null) continue;
    const d = ctx.getImageData(x, y, 1, 1).data;
    layers.push({ layer: layerOf(canvas), rgba: [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, d[3] ?? 0] });
  }
  return { top: layers.find((l) => l.rgba[3] > 0) ?? null, layers };
}
