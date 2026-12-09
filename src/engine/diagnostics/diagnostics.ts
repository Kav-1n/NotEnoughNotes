/**
 * INK-9 diagnostics (B1b item 22; Q1 §4): a subscribable counter source for B12's HUD and the harness. While disabled
 * every recorder returns on one boolean check (no allocation, no clock read, the snapshot stays the same object) and
 * no rAF loop runs; while enabled, recording costs a few typed-array writes per pointer event.
 */
import type { Unsubscribe } from '@/lib/pure/geometry';

/** Samples kept for the p95 figures (≈ 500 moves, the trace-replay size the review uses). */
export const DIAGNOSTICS_WINDOW = 512;

/** Frames in the HUD's frame-time histogram (Q1 §4: a 120-frame ring). */
export const FRAME_WINDOW = 120;

/** The frame-time budget behind `over20MsCount` (PRD §7.1: pan and zoom ≥ 55 fps, p95 frame ≤ 20 ms). */
export const FRAME_BUDGET_MS = 20;

/**
 * Median frame time under which the display is named 120 Hz (8.3 ms frames) rather than 60 Hz (16.7 ms). Not a low
 * percentile: after a stall the next frames can come early, so a janky 60 Hz display has frame times under 12.5 ms
 * (the Q1 review saw a p10 name 120 Hz at 3 to 32 fps), but those move the median only once they are half of all
 * frames. In return, a 120 Hz display reads 60 Hz while more than half its frame times run long (under about 80 fps),
 * the cadence its frames then mostly run at.
 */
export const CADENCE_120HZ_MS = 12.5;

/** Fewest frame times before the cadence is named. */
export const CADENCE_MIN_FRAMES = 10;

/** rAF timestamps kept for `rafHz`: one second at up to 240 Hz. */
const RAF_RING = 256;

export type DisplayCadence = '60Hz' | '120Hz';

export interface PenTelemetry {
  readonly pointerType: string;
  readonly pressure: number;
  /** `PointerEvent.tiltX` / `tiltY` in degrees, as the browser reports them. */
  readonly tiltX: number;
  readonly tiltY: number;
  readonly altitude: number | null;
  readonly azimuth: number | null;
  readonly twist: number;
  readonly widthPx: number;
  readonly heightPx: number;
}

/** The router's prediction caps in effect (`predictionMaxSamples`, `predictionMaxMs`; ADR-0002 §6). */
export interface PredictionCaps {
  readonly maxSamples: number;
  readonly maxMs: number;
}

export interface DiagnosticsSnapshot {
  readonly enabled: boolean;
  /** Animation frames per second over the last second (0 while disabled). */
  readonly rafHz: number;
  /** Frame times over the last `FRAME_WINDOW` frames, ms (0 until the second frame). */
  readonly frameMsP50: number;
  readonly frameMsP95: number;
  readonly frameMsMax: number;
  /** Frames of that window over `FRAME_BUDGET_MS`. */
  readonly over20MsCount: number;
  /** Frame times the window holds now (up to `FRAME_WINDOW`). */
  readonly frameCount: number;
  /** The display cadence the frame times show, `null` until `CADENCE_MIN_FRAMES` frames. */
  readonly cadence: DisplayCadence | null;
  readonly moves: number;
  readonly coalescedPerMove: number;
  readonly predictedPerMove: number;
  /** JS time per pointermove (router + tool + wet draw), ms. */
  readonly moveMsP95: number;
  readonly moveMsMax: number;
  readonly wetMsP95: number;
  readonly pen: PenTelemetry | null;
  readonly tileMB: number;
  /** The prediction caps the engine resolved last, `null` before it reports any. */
  readonly prediction: PredictionCaps | null;
}

export interface DiagnosticsDeps {
  readonly now: () => number;
  readonly requestFrame: (cb: (t: number) => void) => number;
  readonly cancelFrame: (id: number) => void;
  /** Pool bytes for the tile MB figure. */
  readonly tileBytes: () => number;
}

export interface Diagnostics {
  readonly enabled: boolean;
  setEnabled(on: boolean): void;
  recordMove(ms: number, coalesced: number, predicted: number): void;
  recordWet(ms: number): void;
  recordPen(pen: PenTelemetry): void;
  snapshot(): DiagnosticsSnapshot;
  subscribe(cb: () => void): Unsubscribe;
  reset(): void;
  destroy(): void;
  /**
   * The HUD's `predictionMaxSamples` override (Q1 R7: `?predict=` or the Stroke prediction switch, only while the HUD
   * shows), `null` for the default.
   */
  readonly predictionOverride: number | null;
  setPredictionOverride(samples: number | null): void;
  /** Called when the override changes, so the engine re-resolves the router config. */
  onPredictionOverride(cb: () => void): Unsubscribe;
  /** The caps the engine resolved (its router config), for the HUD's predict line. */
  setPredictionCaps(config: {
    readonly predictionMaxSamples: number;
    readonly predictionMaxMs: number;
  }): void;
}

/** p95 of the first `n` values of `buf` (copied; called only for snapshots). */
export function percentile(buf: Float64Array, n: number, p: number): number {
  if (n === 0) return 0;
  const sorted = Array.from(buf.subarray(0, n)).sort((a, b) => a - b);
  return rank(sorted, p);
}

/** The `p` quantile of an ascending list (nearest rank). */
function rank(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] ?? 0;
}

interface FrameStats {
  readonly frameMsP50: number;
  readonly frameMsP95: number;
  readonly frameMsMax: number;
  readonly over20MsCount: number;
  readonly frameCount: number;
  readonly cadence: DisplayCadence | null;
}

/** Histogram figures over the first `n` frame times of `buf` (one sorted copy; snapshots only). */
export function frameStats(buf: Float64Array, n: number): FrameStats {
  if (n === 0) {
    return {
      frameMsP50: 0,
      frameMsP95: 0,
      frameMsMax: 0,
      over20MsCount: 0,
      frameCount: 0,
      cadence: null,
    };
  }
  const sorted = Array.from(buf.subarray(0, n)).sort((a, b) => a - b);
  const p50 = rank(sorted, 0.5);
  let over = 0;
  for (const ms of sorted) if (ms > FRAME_BUDGET_MS) over += 1;
  return {
    frameMsP50: p50,
    frameMsP95: rank(sorted, 0.95),
    frameMsMax: sorted[n - 1] ?? 0,
    over20MsCount: over,
    frameCount: n,
    cadence: n < CADENCE_MIN_FRAMES ? null : p50 < CADENCE_120HZ_MS ? '120Hz' : '60Hz',
  };
}

/** Snapshots are published at most this often (ms). */
const PUBLISH_MS = 250;

export function createDiagnostics(deps: DiagnosticsDeps): Diagnostics {
  const moveMs = new Float64Array(DIAGNOSTICS_WINDOW);
  const wetMs = new Float64Array(DIAGNOSTICS_WINDOW);
  const frameMs = new Float64Array(FRAME_WINDOW);
  const rafTimes = new Float64Array(RAF_RING);
  let moveN = 0;
  let moveAt = 0;
  let wetN = 0;
  let wetAt = 0;
  let frameN = 0;
  let frameAt = 0;
  let lastFrame = -1;
  let rafAt = 0;
  let rafN = 0;
  let moves = 0;
  let coalesced = 0;
  let predicted = 0;
  let moveMax = 0;
  let pen: PenTelemetry | null = null;
  let enabled = false;
  let rafHz = 0;
  let frame: number | null = null;
  let snap: DiagnosticsSnapshot | null = null;
  let lastPublish = -Infinity;
  let override: number | null = null;
  let caps: PredictionCaps | null = null;
  const subs = new Set<() => void>();
  const overrideSubs = new Set<() => void>();

  const publish = (force: boolean): void => {
    snap = null;
    const t = deps.now();
    if (!force && t - lastPublish < PUBLISH_MS) return;
    lastPublish = t;
    for (const cb of [...subs]) cb();
  };

  const clearFrames = (): void => {
    frameN = 0;
    frameAt = 0;
    lastFrame = -1;
    rafAt = 0;
    rafN = 0;
  };

  const tick = (t: number): void => {
    frame = null;
    if (!enabled) return;
    if (lastFrame >= 0) {
      frameMs[frameAt] = t - lastFrame;
      frameAt = (frameAt + 1) % FRAME_WINDOW;
      frameN = Math.min(frameN + 1, FRAME_WINDOW);
    }
    lastFrame = t;
    rafTimes[rafAt] = t;
    rafAt = (rafAt + 1) % RAF_RING;
    rafN = Math.min(rafN + 1, RAF_RING);
    // Timestamps only grow, so the oldest ones leave the one-second window first.
    while (rafN > 0 && t - (rafTimes[(rafAt - rafN + RAF_RING) % RAF_RING] ?? t) > 1000) rafN -= 1;
    rafHz = rafN;
    publish(false);
    frame = deps.requestFrame(tick);
  };

  return {
    get enabled() {
      return enabled;
    },
    setEnabled(on: boolean): void {
      if (on === enabled) return;
      enabled = on;
      if (on) {
        clearFrames();
        frame = deps.requestFrame(tick);
      } else {
        if (frame !== null) deps.cancelFrame(frame);
        frame = null;
        rafHz = 0;
      }
      publish(true);
    },
    recordMove(ms: number, c: number, p: number): void {
      if (!enabled) return;
      moveMs[moveAt] = ms;
      moveAt = (moveAt + 1) % DIAGNOSTICS_WINDOW;
      moveN = Math.min(moveN + 1, DIAGNOSTICS_WINDOW);
      moves += 1;
      coalesced += c;
      predicted += p;
      if (ms > moveMax) moveMax = ms;
      publish(false);
    },
    recordWet(ms: number): void {
      if (!enabled) return;
      wetMs[wetAt] = ms;
      wetAt = (wetAt + 1) % DIAGNOSTICS_WINDOW;
      wetN = Math.min(wetN + 1, DIAGNOSTICS_WINDOW);
      snap = null;
    },
    recordPen(next: PenTelemetry): void {
      if (!enabled) return;
      pen = next;
      snap = null;
    },
    snapshot(): DiagnosticsSnapshot {
      snap ??= Object.freeze({
        enabled,
        rafHz,
        ...frameStats(frameMs, frameN),
        moves,
        coalescedPerMove: moves === 0 ? 0 : coalesced / moves,
        predictedPerMove: moves === 0 ? 0 : predicted / moves,
        moveMsP95: percentile(moveMs, moveN, 0.95),
        moveMsMax: moveMax,
        wetMsP95: percentile(wetMs, wetN, 0.95),
        pen,
        tileMB: deps.tileBytes() / (1024 * 1024),
        prediction: caps,
      });
      return snap;
    },
    subscribe(cb: () => void): Unsubscribe {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    reset(): void {
      moveN = 0;
      moveAt = 0;
      wetN = 0;
      wetAt = 0;
      moves = 0;
      coalesced = 0;
      predicted = 0;
      moveMax = 0;
      pen = null;
      clearFrames();
      publish(true);
    },
    destroy(): void {
      if (frame !== null) deps.cancelFrame(frame);
      frame = null;
      enabled = false;
      subs.clear();
      overrideSubs.clear();
    },
    get predictionOverride() {
      return override;
    },
    setPredictionOverride(samples: number | null): void {
      if (samples === override) return;
      override = samples;
      for (const cb of [...overrideSubs]) cb();
    },
    onPredictionOverride(cb: () => void): Unsubscribe {
      overrideSubs.add(cb);
      return () => {
        overrideSubs.delete(cb);
      };
    },
    setPredictionCaps(config): void {
      const maxSamples = config.predictionMaxSamples;
      const maxMs = config.predictionMaxMs;
      if (caps?.maxSamples === maxSamples && caps.maxMs === maxMs) return;
      caps = Object.freeze({ maxSamples, maxMs });
      if (enabled) publish(true);
      else snap = null;
    },
  };
}
