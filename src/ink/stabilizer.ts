/**
 * The stabiliser: a 2D One Euro filter (Casiez, Roussel and Vogel, CHI 2012,
 * https://gery.casiez.net/1euro/) with one cutoff per sample from the speed magnitude, so it
 * commutes with rotation (per-axis cutoffs would not). The streaming filter is the only
 * implementation; `filterBatch` runs it, so streaming equals batch bit for bit.
 */

/** One Euro parameters: cutoffs in Hz, `beta` in Hz per (pt/s). */
export interface StabilizerParams {
  readonly minCutoff: number;
  readonly beta: number;
  readonly dCutoff: number;
}

/**
 * Shortest time step: steps under 1/4 ms (shared, reversed or sub-grid timestamps) count as
 * 1/4 ms, so the velocity estimate never divides by an underflowed step. Grid-snapped input
 * (ink's 1/4 ms clock) only ever has 0 or ≥ 1/4 ms.
 */
export const MIN_DT_MS = 0.25;

/**
 * Maps the 0–100 stabiliser setting monotonically to One Euro parameters. 0 is the identity
 * (`minCutoff` = ∞). Above 0: `minCutoff` = 60/s Hz (60 Hz at 1, 0.6 Hz at 100) and
 * `beta` = 2/s per pt/s (fast strokes keep up), `dCutoff` = 1 Hz (the paper's default). The
 * rationale is in `docs/notes/B1a.md`.
 */
export function stabilizerParams(strength: number): StabilizerParams {
  const s = Math.min(100, Math.max(0, strength));
  if (!(s > 0)) {
    return { minCutoff: Infinity, beta: 0, dCutoff: 1 };
  }
  return { minCutoff: 60 / s, beta: 2 / s, dCutoff: 1 };
}

/** Mutable state of one streaming filter. */
export interface StabilizerState {
  initialised: boolean;
  x: number;
  y: number;
  dx: number;
  dy: number;
  t: number;
}

/** A fresh filter state. */
export function createStabilizerState(): StabilizerState {
  return { initialised: false, x: 0, y: 0, dx: 0, dy: 0, t: 0 };
}

function smoothing(cutoff: number, dtSeconds: number): number {
  const r = 2 * Math.PI * cutoff * dtSeconds;
  return r / (r + 1);
}

function between(v: number, a: number, b: number): number {
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Feeds one sample (`t` in ms) and updates `state.x`, `state.y` to the filtered position. The
 * output always lies between the previous output and the new input, so it stays inside the
 * raw samples' bounding box.
 */
export function stepStabilizer(
  state: StabilizerState,
  params: StabilizerParams,
  x: number,
  y: number,
  t: number,
): void {
  if (!state.initialised || params.minCutoff === Infinity) {
    state.initialised = true;
    state.x = x;
    state.y = y;
    state.dx = 0;
    state.dy = 0;
    state.t = t;
    return;
  }
  const dtMs = t - state.t >= MIN_DT_MS ? t - state.t : MIN_DT_MS;
  const dts = dtMs / 1000;
  const ad = smoothing(params.dCutoff, dts);
  state.dx += ad * ((x - state.x) / dts - state.dx);
  state.dy += ad * ((y - state.y) / dts - state.dy);
  const speed = Math.sqrt(state.dx * state.dx + state.dy * state.dy);
  const a = smoothing(params.minCutoff + params.beta * speed, dts);
  state.x = between(state.x + a * (x - state.x), state.x, x);
  state.y = between(state.y + a * (y - state.y), state.y, y);
  state.t = t;
}

/** Runs the streaming filter over whole columns. */
export function filterBatch(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  ts: ArrayLike<number>,
  strength: number,
): { x: Float64Array; y: Float64Array } {
  const n = Math.min(xs.length, ys.length, ts.length);
  const params = stabilizerParams(strength);
  const state = createStabilizerState();
  const outX = new Float64Array(n);
  const outY = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    stepStabilizer(state, params, xs[i] ?? 0, ys[i] ?? 0, ts[i] ?? 0);
    outX[i] = state.x;
    outY[i] = state.y;
  }
  return { x: outX, y: outY };
}
