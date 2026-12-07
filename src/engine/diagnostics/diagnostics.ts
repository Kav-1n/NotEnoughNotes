/**
 * INK-9 diagnostics (B1b item 22): a subscribable counter source for B12's HUD and the harness. Recording costs a
 * few array writes per pointer event (no allocation); the rAF meter runs only while diagnostics are enabled.
 */
import type { Unsubscribe } from '@/lib/pure/geometry';

/** Samples kept for the p95 figures (≈ 500 moves, the trace-replay size the review uses). */
export const DIAGNOSTICS_WINDOW = 512;

export interface PenTelemetry {
  readonly pointerType: string;
  readonly pressure: number;
  readonly altitude: number | null;
  readonly azimuth: number | null;
  readonly twist: number;
  readonly widthPx: number;
  readonly heightPx: number;
}

export interface DiagnosticsSnapshot {
  readonly enabled: boolean;
  /** Animation frames per second over the last second (0 while disabled). */
  readonly rafHz: number;
  readonly moves: number;
  readonly coalescedPerMove: number;
  readonly predictedPerMove: number;
  /** JS time per pointermove (router + tool + wet draw), ms. */
  readonly moveMsP95: number;
  readonly moveMsMax: number;
  readonly wetMsP95: number;
  readonly pen: PenTelemetry | null;
  readonly tileMB: number;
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
}

/** p95 of the first `n` values of `buf` (copied; called only for snapshots). */
export function percentile(buf: Float64Array, n: number, p: number): number {
  if (n === 0) return 0;
  const sorted = Array.from(buf.subarray(0, n)).sort((a, b) => a - b);
  const index = Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1));
  return sorted[index] ?? 0;
}

/** Snapshots are published at most this often (ms). */
const PUBLISH_MS = 250;

export function createDiagnostics(deps: DiagnosticsDeps): Diagnostics {
  const moveMs = new Float64Array(DIAGNOSTICS_WINDOW);
  const wetMs = new Float64Array(DIAGNOSTICS_WINDOW);
  let moveN = 0;
  let moveAt = 0;
  let wetN = 0;
  let wetAt = 0;
  let moves = 0;
  let coalesced = 0;
  let predicted = 0;
  let moveMax = 0;
  let pen: PenTelemetry | null = null;
  let enabled = false;
  let rafHz = 0;
  let frameTimes: number[] = [];
  let frame: number | null = null;
  let snap: DiagnosticsSnapshot | null = null;
  let lastPublish = -Infinity;
  const subs = new Set<() => void>();

  const publish = (force: boolean): void => {
    snap = null;
    const t = deps.now();
    if (!force && t - lastPublish < PUBLISH_MS) return;
    lastPublish = t;
    for (const cb of [...subs]) cb();
  };

  const tick = (t: number): void => {
    frame = null;
    if (!enabled) return;
    frameTimes.push(t);
    while (frameTimes.length > 0 && t - (frameTimes[0] ?? t) > 1000) frameTimes.shift();
    rafHz = frameTimes.length;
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
        frameTimes = [];
        frame = deps.requestFrame(tick);
      } else {
        if (frame !== null) deps.cancelFrame(frame);
        frame = null;
        rafHz = 0;
      }
      publish(true);
    },
    recordMove(ms: number, c: number, p: number): void {
      moveMs[moveAt] = ms;
      moveAt = (moveAt + 1) % DIAGNOSTICS_WINDOW;
      moveN = Math.min(moveN + 1, DIAGNOSTICS_WINDOW);
      moves += 1;
      coalesced += c;
      predicted += p;
      if (ms > moveMax) moveMax = ms;
      if (enabled) publish(false);
      else snap = null;
    },
    recordWet(ms: number): void {
      wetMs[wetAt] = ms;
      wetAt = (wetAt + 1) % DIAGNOSTICS_WINDOW;
      wetN = Math.min(wetN + 1, DIAGNOSTICS_WINDOW);
      snap = null;
    },
    recordPen(next: PenTelemetry): void {
      pen = next;
      snap = null;
    },
    snapshot(): DiagnosticsSnapshot {
      snap ??= Object.freeze({
        enabled,
        rafHz,
        moves,
        coalescedPerMove: moves === 0 ? 0 : coalesced / moves,
        predictedPerMove: moves === 0 ? 0 : predicted / moves,
        moveMsP95: percentile(moveMs, moveN, 0.95),
        moveMsMax: moveMax,
        wetMsP95: percentile(wetMs, wetN, 0.95),
        pen,
        tileMB: deps.tileBytes() / (1024 * 1024),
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
      publish(true);
    },
    destroy(): void {
      if (frame !== null) deps.cancelFrame(frame);
      frame = null;
      enabled = false;
      subs.clear();
    },
  };
}
