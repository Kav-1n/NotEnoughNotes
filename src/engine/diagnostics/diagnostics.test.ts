import { describe, expect, it } from 'vitest';
import { createDiagnostics, percentile } from './diagnostics';
import { probeCanvases, type ProbeCanvas } from './probe';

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
    d.recordMove(1, 3, 2);
    d.recordMove(3, 1, 0);
    d.recordWet(0.5);
    d.recordPen({
      pointerType: 'pen',
      pressure: 0.5,
      altitude: 1,
      azimuth: 0,
      twist: 0,
      widthPx: 1,
      heightPx: 1,
    });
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
    t = 1000;
    d.reset();
    expect(d.snapshot().moves).toBe(0);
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
