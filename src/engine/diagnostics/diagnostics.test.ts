import { describe, expect, it } from 'vitest';
import {
  CADENCE_MIN_FRAMES,
  FRAME_WINDOW,
  createDiagnostics,
  frameStats,
  percentile,
  type PenTelemetry,
} from './diagnostics';
import { probeCanvases, type ProbeCanvas } from './probe';

const PEN: PenTelemetry = {
  pointerType: 'pen',
  pressure: 0.5,
  tiltX: -12,
  tiltY: 30,
  altitude: 1,
  azimuth: 0,
  twist: 0,
  widthPx: 1,
  heightPx: 1,
};

/** A diagnostics instance whose animation frames the test runs by hand. */
function manual() {
  let t = 0;
  let nextId = 0;
  let requested = 0;
  const frames = new Map<number, (t: number) => void>();
  const d = createDiagnostics({
    now: () => t,
    requestFrame: (cb) => {
      requested += 1;
      nextId += 1;
      frames.set(nextId, cb);
      return nextId;
    },
    cancelFrame: (id) => {
      frames.delete(id);
    },
    tileBytes: () => 0,
  });
  return {
    d,
    get requested() {
      return requested;
    },
    get pending() {
      return frames.size;
    },
    /** Runs the oldest pending frame callback at time `at`. */
    frame(at: number) {
      t = at;
      const first = frames.entries().next();
      if (first.done === true) return;
      const [id, cb] = first.value;
      frames.delete(id);
      cb(at);
    },
  };
}

describe('diagnostics', () => {
  it('computes p95 over the window', () => {
    const buf = new Float64Array([5, 1, 3, 2, 4, 6, 7, 8, 9, 10]);
    expect(percentile(buf, 10, 0.95)).toBe(10);
    expect(percentile(buf, 4, 0.5)).toBe(2);
    expect(percentile(buf, 0, 0.95)).toBe(0);
  });

  it('records moves, wet draws and pen telemetry into a reference-stable snapshot', () => {
    let t = 0;
    const d = createDiagnostics({
      now: () => t,
      requestFrame: () => 1,
      cancelFrame: () => undefined,
      tileBytes: () => 2 * 1024 * 1024,
    });
    d.setEnabled(true);
    d.recordMove(1, 3, 2);
    d.recordMove(3, 1, 0);
    d.recordWet(0.5);
    d.recordPen(PEN);
    const a = d.snapshot();
    expect(a).toBe(d.snapshot());
    expect(a).toMatchObject({
      moves: 2,
      coalescedPerMove: 2,
      predictedPerMove: 1,
      moveMsP95: 3,
      moveMsMax: 3,
      wetMsP95: 0.5,
      tileMB: 2,
    });
    expect(a.pen?.pressure).toBe(0.5);
    expect(a.pen).toMatchObject({ tiltX: -12, tiltY: 30 });
    t = 1000;
    d.reset();
    expect(d.snapshot().moves).toBe(0);
    expect(d.snapshot().pen).toBeNull();
  });

  it('[INK-9] costs nothing while disabled: no rAF, and every recorder leaves the snapshot object as it was', () => {
    const m = manual();
    const before = m.d.snapshot();
    m.d.recordMove(9, 4, 2);
    m.d.recordWet(3);
    m.d.recordPen(PEN);
    expect(m.requested).toBe(0);
    expect(m.d.snapshot()).toBe(before);
    expect(before).toMatchObject({ enabled: false, moves: 0, wetMsP95: 0, pen: null, rafHz: 0 });
  });

  it('runs the rAF meter only while enabled and notifies at most 4 Hz', () => {
    let t = 0;
    const frames: ((t: number) => void)[] = [];
    const d = createDiagnostics({
      now: () => t,
      requestFrame: (cb) => frames.push(cb),
      cancelFrame: () => undefined,
      tileBytes: () => 0,
    });
    let notified = 0;
    d.subscribe(() => {
      notified += 1;
    });
    expect(frames).toHaveLength(0);
    d.setEnabled(true);
    expect(notified).toBe(1);
    for (let i = 0; i < 60; i += 1) {
      t = 1 + i * 16.7;
      frames.shift()?.(t);
    }
    expect(d.snapshot().rafHz).toBe(60);
    expect(notified).toBeLessThanOrEqual(6);
    d.setEnabled(false);
    expect(d.snapshot().rafHz).toBe(0);
    d.destroy();
  });

  it('[INK-9] keeps a 120-frame histogram with p50, p95, max and the frames over 20 ms', () => {
    const m = manual();
    m.d.setEnabled(true);
    let at = 1000;
    m.frame(at);
    // 150 frames: the first 30 are slow (40 ms) and must leave the 120-frame window; then 110 at 16 ms, 10 at 25 ms.
    for (let i = 0; i < 30; i += 1) m.frame((at += 40));
    for (let i = 0; i < 110; i += 1) m.frame((at += 16));
    for (let i = 0; i < 10; i += 1) m.frame((at += 25));
    const snap = m.d.snapshot();
    expect(FRAME_WINDOW).toBe(120);
    expect(snap).toMatchObject({
      frameMsP50: 16,
      frameMsP95: 25,
      frameMsMax: 25,
      over20MsCount: 10,
      frameCount: 120,
      cadence: '60Hz',
    });
    m.d.reset();
    expect(m.d.snapshot()).toMatchObject({
      frameMsP95: 0,
      over20MsCount: 0,
      frameCount: 0,
      cadence: null,
    });
  });

  it('[INK-9] names the display cadence 120 Hz or 60 Hz from the frame times', () => {
    const fast = manual();
    fast.d.setEnabled(true);
    let at = 0;
    fast.frame(at);
    for (let i = 0; i < CADENCE_MIN_FRAMES - 1; i += 1) fast.frame((at += 8.3));
    expect(fast.d.snapshot().cadence).toBeNull();
    fast.frame((at += 8.3));
    // A few dropped frames (16.6 ms) do not turn a 120 Hz display into a 60 Hz one.
    fast.frame((at += 16.6));
    fast.frame(at + 16.6);
    expect(fast.d.snapshot().cadence).toBe('120Hz');
    expect(fast.d.snapshot().rafHz).toBe(CADENCE_MIN_FRAMES + 3);

    const slow = manual();
    slow.d.setEnabled(true);
    at = 0;
    slow.frame(at);
    for (let i = 0; i < 30; i += 1) slow.frame((at += 16.7));
    expect(slow.d.snapshot().cadence).toBe('60Hz');
  });

  /** A snapshot after frame times cycling through `pattern` fill the 120-frame window. */
  function fill(pattern: readonly number[]) {
    const m = manual();
    m.d.setEnabled(true);
    let at = 0;
    m.frame(at);
    for (let i = 0; i < FRAME_WINDOW; i += 1) m.frame((at += pattern[i % pattern.length] ?? 0));
    return m.d.snapshot();
  }

  it('[INK-9] names a janky 60 Hz display 60 Hz, though the frames after its stalls come early', () => {
    // Each 50 ms stall is followed by two early catch-up frames (4 and 8 ms): a third of all frame times are under
    // 12.5 ms, so a low percentile such as the p10 reads 120 Hz. The median stays at 16.7 ms.
    const snap = fill([16.7, 16.7, 50, 4, 8, 16.7]);
    expect(snap.frameCount).toBe(FRAME_WINDOW);
    expect(snap.frameMsP50).toBeCloseTo(16.7);
    expect(snap.cadence).toBe('60Hz');
  });

  it('[INK-9] names a 120 Hz display 120 Hz while fewer than half its frames run long, and 60 Hz past that', () => {
    // 3 frames in 10 dropped (16.7 ms, about 92 fps): still 120 Hz.
    expect(fill([8.3, 8.3, 16.7, 8.3, 8.3, 16.7, 8.3, 8.3, 16.7, 8.3]).cadence).toBe('120Hz');
    // 6 in 10 dropped (about 75 fps): most frames take 16.7 ms, and the cadence says 60 Hz.
    expect(fill([8.3, 16.7, 16.7, 8.3, 16.7, 16.7, 8.3, 16.7, 16.7, 8.3]).cadence).toBe('60Hz');
  });

  it('[INK-9] starts a fresh histogram each time it is enabled', () => {
    const m = manual();
    m.d.setEnabled(true);
    m.frame(0);
    m.frame(50);
    expect(m.d.snapshot().over20MsCount).toBe(1);
    m.d.setEnabled(false);
    expect(m.pending).toBe(0);
    m.d.setEnabled(true);
    // The gap while disabled is not a frame time.
    m.frame(5000);
    m.frame(5016);
    expect(m.d.snapshot()).toMatchObject({ over20MsCount: 0, frameMsMax: 16 });
  });

  it('[INK-9] holds the prediction override and the caps the engine resolved', () => {
    const m = manual();
    const seen: (number | null)[] = [];
    const off = m.d.onPredictionOverride(() => seen.push(m.d.predictionOverride));
    expect(m.d.predictionOverride).toBeNull();
    m.d.setPredictionOverride(0);
    m.d.setPredictionOverride(0);
    m.d.setPredictionOverride(null);
    expect(seen).toEqual([0, null]);
    off();
    m.d.setPredictionOverride(1);
    expect(seen).toEqual([0, null]);

    expect(m.d.snapshot().prediction).toBeNull();
    m.d.setPredictionCaps({ predictionMaxSamples: 2, predictionMaxMs: 16 });
    expect(m.d.snapshot().prediction).toEqual({ maxSamples: 2, maxMs: 16 });
    let notified = 0;
    m.d.subscribe(() => {
      notified += 1;
    });
    m.d.setEnabled(true);
    expect(notified).toBe(1);
    const caps = m.d.snapshot().prediction;
    m.d.setPredictionCaps({ predictionMaxSamples: 2, predictionMaxMs: 16 });
    expect(m.d.snapshot().prediction).toBe(caps);
    expect(notified).toBe(1);
    m.d.setPredictionCaps({ predictionMaxSamples: 0, predictionMaxMs: 16 });
    expect(notified).toBe(2);
    expect(m.d.snapshot().prediction).toEqual({ maxSamples: 0, maxMs: 16 });
  });
});

describe('[INK-9] frameStats', () => {
  it('is empty without frames and nearest-rank otherwise', () => {
    expect(frameStats(new Float64Array(4), 0)).toEqual({
      frameMsP50: 0,
      frameMsP95: 0,
      frameMsMax: 0,
      over20MsCount: 0,
      frameCount: 0,
      cadence: null,
    });
    const buf = new Float64Array([8, 8, 9, 8, 21, 8, 8, 8, 8, 30]);
    expect(frameStats(buf, 10)).toEqual({
      frameMsP50: 8,
      frameMsP95: 30,
      frameMsMax: 30,
      over20MsCount: 2,
      frameCount: 10,
      cadence: '120Hz',
    });
    // Exactly 20 ms is within the budget.
    expect(frameStats(new Float64Array([20, 20]), 2).over20MsCount).toBe(0);
  });
});

describe('probeCanvases', () => {
  const canvas = (layer: string, alpha: number, left = 0): ProbeCanvas => ({
    width: 200,
    height: 200,
    classList: { contains: (token) => token === layer },
    getBoundingClientRect: () => ({ left, top: 0, width: 100, height: 100 }),
    getContext: () => ({ getImageData: () => ({ data: [10, 20, 30, alpha] }) }),
  });

  it('reports the top-most opaque layer at a client point', () => {
    const result = probeCanvases(
      [canvas('base', 255), canvas('ink', 255), canvas('wet', 0)],
      50,
      50,
    );
    expect(result.layers.map((l) => l.layer)).toEqual(['wet', 'ink', 'base']);
    expect(result.top?.layer).toBe('ink');
    expect(probeCanvases([canvas('ink', 255, 500)], 50, 50).top).toBeNull();
  });
});
