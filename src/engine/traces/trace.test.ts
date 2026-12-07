import { describe, expect, it } from 'vitest';
import type { RawPointerEvent } from '../input/router';
import {
  createTraceRecorder,
  parseTrace,
  replayTrace,
  TRACE_FORMAT,
  type TraceRecorderDeps,
  type TraceViewport,
} from './trace';

const VIEWPORT: TraceViewport = {
  width: 1024,
  height: 768,
  dpr: 2,
  zoom: 1,
  fitWidth: true,
  pageId: 'p1',
  topPt: 0,
};

function raw(kind: RawPointerEvent['kind'], x: number, y: number, t: number): RawPointerEvent {
  const reading = {
    x,
    y,
    t,
    pressure: 0.5,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    altitudeAngle: 1.2,
    buttons: 1,
  };
  return {
    kind,
    pointerId: 7,
    pointerType: 'pen',
    button: 0,
    buttons: 1,
    t,
    x,
    y,
    width: 1,
    height: 1,
    pressure: 0.5,
    shiftKey: false,
    altKey: false,
    samples: [reading],
    predicted: kind === 'move' ? [{ ...reading, x: x + 1, t: t + 8 }] : [],
  };
}

function recorder(enabled: boolean): ReturnType<typeof createTraceRecorder> {
  const deps: TraceRecorderDeps = {
    enabled: () => enabled,
    origin: () => ({ left: 100, top: 50 }),
    viewport: () => VIEWPORT,
    now: () => 1000,
    isoNow: () => '2026-12-07T12:00:00.000Z',
    userAgent: () => 'test',
    maxEvents: 3,
  };
  return createTraceRecorder(deps);
}

describe('traces', () => {
  it('records only behind the diagnostics flag', () => {
    const r = recorder(false);
    r.start();
    r.tap(raw('down', 110, 60, 1000));
    expect(r.recording).toBe(false);
    expect(r.stop()).toBeNull();
  });

  it('records viewport-relative, rebased events and replays them at a new origin', async () => {
    const r = recorder(true);
    r.start();
    r.tap(raw('down', 110, 60, 1000));
    r.tap(raw('move', 120, 70, 1016));
    r.tap(raw('up', 130, 80, 1032));
    r.tap(raw('move', 140, 90, 1048)); // over the cap
    const trace = r.stop();
    expect(trace).not.toBeNull();
    if (trace === null) return;
    expect(trace.format).toBe(TRACE_FORMAT);
    expect(trace.viewport).toEqual(VIEWPORT);
    expect(trace.events).toHaveLength(3);
    expect(trace.events[1]).toMatchObject({ x: 20, y: 20, t: 16 });
    expect(trace.events[1]?.predicted[0]).toMatchObject({ x: 21, t: 24 });
    expect(trace.events[0]?.samples[0]?.altitudeAngle).toBe(1.2);

    const parsed = parseTrace(JSON.parse(JSON.stringify(trace)));
    const injected: RawPointerEvent[] = [];
    const waits: number[] = [];
    const n = await replayTrace(parsed, {
      origin: { left: 0, top: 0, t0: 5000 },
      inject: (e) => injected.push(e),
      wait: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });
    expect(n).toBe(3);
    expect(injected.map((e) => [e.kind, e.x, e.y, e.t])).toEqual([
      ['down', 10, 10, 5000],
      ['move', 20, 20, 5016],
      ['up', 30, 30, 5032],
    ]);
    expect(waits).toEqual([16, 16]);
  });

  it('rejects malformed traces', () => {
    expect(() => parseTrace(null)).toThrow('not an object');
    expect(() => parseTrace({ format: 'x' })).toThrow('wrong format');
    expect(() => parseTrace({ format: TRACE_FORMAT, version: 2 })).toThrow('unsupported version');
    expect(() =>
      parseTrace({
        format: TRACE_FORMAT,
        version: 1,
        viewport: VIEWPORT,
        events: [{ kind: 'down' }],
      }),
    ).toThrow('malformed event');
  });
});
