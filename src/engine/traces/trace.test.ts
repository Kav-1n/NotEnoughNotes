import { describe, expect, it } from 'vitest';
import type { RawPointerEvent } from '../input/router';
import {
  createTraceRecorder,
  parseTrace,
  replayTrace,
  TRACE_FORMAT,
  TRACE_RING_MAX_EVENTS,
  TRACE_RING_MS,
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

/** A pointer event for `pointerId` (the `raw` helper's pen, moved to another id). */
function ev(
  kind: RawPointerEvent['kind'],
  pointerId: number,
  x: number,
  y: number,
  t: number,
): RawPointerEvent {
  return { ...raw(kind, x, y, t), pointerId };
}

/** Mutable recorder deps for the rolling ring: diagnostics on/off, the viewport origin and view, and the clocks. */
function ringRig(): {
  readonly state: { enabled: boolean; left: number; top: number; view: TraceViewport; now: number };
  readonly r: ReturnType<typeof createTraceRecorder>;
} {
  const state = { enabled: true, left: 100, top: 50, view: VIEWPORT, now: 0 };
  const r = createTraceRecorder({
    enabled: () => state.enabled,
    origin: () => ({ left: state.left, top: state.top }),
    viewport: () => state.view,
    now: () => state.now,
    // The wall clock reads 12:00:00.000 at monotonic `now`.
    isoNow: () => new Date(Date.parse('2026-12-09T12:00:00.000Z')).toISOString(),
    userAgent: () => 'test',
  });
  return { state, r };
}

describe('[INK-9] rolling trace ring (Q1, R8)', () => {
  it('[INK-9] returns on one boolean check while diagnostics are off: no read of the event, no other dep', () => {
    let checks = 0;
    const fail = (): never => {
      throw new Error('read while diagnostics are off');
    };
    const r = createTraceRecorder({
      enabled: () => {
        checks += 1;
        return false;
      },
      origin: fail,
      viewport: fail,
      now: fail,
      isoNow: fail,
      userAgent: fail,
    });
    // Any property read of this event throws, so the tap cannot copy, inspect or hold it.
    const untouchable = new Proxy({} as RawPointerEvent, { get: fail, has: fail, ownKeys: fail });
    for (let i = 0; i < 1000; i += 1) r.tap(untouchable);
    expect(checks).toBe(1000);
    expect(r.ringSize).toBe(0);
    expect(r.recording).toBe(false);
  });

  it('[INK-9] keeps the last events as a trace that parses and replays at a new origin', async () => {
    const { state, r } = ringRig();
    state.now = 5000;
    r.tap(ev('down', 1, 110, 60, 1000));
    r.tap(ev('move', 1, 120, 70, 1016));
    // The editor moved (Split View resize): positions stay relative to the viewport each event was taken against.
    state.left = 200;
    r.tap(ev('move', 1, 230, 80, 1032));
    r.tap(ev('up', 1, 240, 90, 1048));
    expect(r.ringSize).toBe(4);

    const trace = parseTrace(JSON.parse(JSON.stringify(r.recent())));
    expect(trace.viewport).toEqual(VIEWPORT);
    expect(trace.userAgent).toBe('test');
    // The first event was 4 s before `now`, when the wall clock read 12:00:00.
    expect(trace.recordedAt).toBe('2026-12-09T11:59:56.000Z');
    expect(trace.events.map((e) => [e.kind, e.x, e.y, e.t])).toEqual([
      ['down', 10, 10, 0],
      ['move', 20, 20, 16],
      ['move', 30, 30, 32],
      ['up', 40, 40, 48],
    ]);
    expect(trace.events[1]?.samples[0]).toMatchObject({ x: 20, y: 20, t: 16 });
    expect(trace.events[1]?.predicted[0]).toMatchObject({ x: 21, t: 24 });

    const injected: RawPointerEvent[] = [];
    await replayTrace(trace, {
      origin: { left: 0, top: 0, t0: 9000 },
      inject: (e) => injected.push(e),
    });
    expect(injected.map((e) => [e.kind, e.x, e.t])).toEqual([
      ['down', 10, 9000],
      ['move', 20, 9016],
      ['move', 30, 9032],
      ['up', 40, 9048],
    ]);
    // Reading the ring does not drain it.
    expect(r.ringSize).toBe(4);
  });

  it('[INK-9] starts each pointer at its first retained down, so a replay never starts mid-stroke', () => {
    const { r } = ringRig();
    r.tap(ev('move', 1, 110, 60, 1000)); // the tail of a stroke whose down came before the ring
    r.tap(ev('hover', 2, 300, 300, 1004)); // a Pencil that only hovers
    r.tap(ev('up', 1, 112, 62, 1008));
    r.tap(ev('down', 3, 150, 150, 1010));
    r.tap(ev('hover', 2, 301, 301, 1012));
    r.tap(ev('down', 1, 120, 70, 1020));
    r.tap(ev('move', 3, 160, 160, 1026));
    r.tap(ev('up', 3, 170, 170, 1030));
    r.tap(ev('up', 1, 130, 80, 1040));
    r.tap(ev('hover', 1, 131, 81, 1050)); // after its own down, a pointer's hover is part of the replay

    const { events } = r.recent();
    expect(events.map((e) => [e.kind, e.pointerId, e.t])).toEqual([
      ['down', 3, 0],
      ['down', 1, 10],
      ['move', 3, 16],
      ['up', 3, 20],
      ['up', 1, 30],
      ['hover', 1, 40],
    ]);
    for (const id of new Set(events.map((e) => e.pointerId))) {
      expect(events.find((e) => e.pointerId === id)?.kind).toBe('down');
    }
  });

  it('[INK-9] holds 60 s: an old stroke leaves whole, and the header has the viewport of the first returned down', () => {
    const { state, r } = ringRig();
    r.tap(ev('down', 1, 110, 60, 1000));
    r.tap(ev('move', 1, 120, 70, 2000));
    const zoomed: TraceViewport = { ...VIEWPORT, zoom: 2, pageId: 'p2', topPt: 400 };
    state.view = zoomed;
    r.tap(ev('down', 2, 150, 150, 30_000));
    r.tap(ev('up', 2, 160, 160, 30_100));
    // 60.5 s after the first down: it left the window, so its later move must go too (no mid-stroke start).
    r.tap(ev('move', 1, 130, 80, 61_500));
    r.tap(ev('up', 1, 140, 90, 61_600));

    const trace = r.recent();
    expect(trace.viewport).toEqual(zoomed);
    expect(trace.events.map((e) => [e.kind, e.pointerId, e.t])).toEqual([
      ['down', 2, 0],
      ['up', 2, 100],
    ]);
    // The ring released the events that fell out of the window.
    expect(r.ringSize).toBe(5);
    // 60 s after stroke 2's down, it and stroke 1's first move go: 3 remain, plus the new down.
    r.tap(ev('down', 3, 100, 100, 30_000 + TRACE_RING_MS + 1));
    expect(r.ringSize).toBe(4);
  });

  it('[INK-9] caps the ring at TRACE_RING_MAX_EVENTS, dropping the oldest first', () => {
    const { r } = ringRig();
    r.tap(ev('down', 1, 0, 0, 0));
    for (let i = 1; i < TRACE_RING_MAX_EVENTS + 10; i += 1) r.tap(ev('move', 1, i, 0, i));
    expect(r.ringSize).toBe(TRACE_RING_MAX_EVENTS);
    // The down fell out with the oldest moves: nothing of that stroke replays.
    expect(r.recent().events).toHaveLength(0);
    r.tap(ev('down', 2, 5, 5, TRACE_RING_MAX_EVENTS + 20));
    expect(r.recent().events.map((e) => e.pointerId)).toEqual([2]);
  });

  it('[INK-9] is cleared when diagnostics turn off, even before the next event', () => {
    const { state, r } = ringRig();
    r.tap(ev('down', 1, 110, 60, 1000));
    r.tap(ev('up', 1, 120, 70, 1016));
    state.enabled = false;
    expect(r.recent().events).toHaveLength(0);
    expect(r.ringSize).toBe(0);

    state.enabled = true;
    r.tap(ev('down', 1, 110, 60, 2000));
    expect(r.ringSize).toBe(1);
    state.enabled = false;
    r.tap(ev('move', 1, 111, 61, 2016));
    expect(r.ringSize).toBe(0);
    state.enabled = true;
    expect(r.recent().events).toHaveLength(0);
  });

  it('[INK-9] turns off and on for the bench A/B, and clears on request', () => {
    const { r } = ringRig();
    r.tap(ev('down', 1, 110, 60, 1000));
    r.setRing(false);
    expect(r.ringSize).toBe(0);
    r.tap(ev('down', 2, 110, 60, 1100));
    expect(r.ringSize).toBe(0);
    r.setRing(true);
    r.tap(ev('down', 3, 110, 60, 1200));
    expect(r.recent().events.map((e) => e.pointerId)).toEqual([3]);
    r.clearRing();
    expect(r.ringSize).toBe(0);
  });

  it('[INK-9] gives a valid 0-event trace when nothing is held', () => {
    const { state, r } = ringRig();
    state.now = 1234;
    const trace = parseTrace(JSON.parse(JSON.stringify(r.recent())));
    expect(trace).toEqual({
      format: TRACE_FORMAT,
      version: 1,
      recordedAt: '2026-12-09T12:00:00.000Z',
      userAgent: 'test',
      viewport: VIEWPORT,
      events: [],
    });
  });

  it('[INK-9] leaves start and stop recording as they were alongside the ring', () => {
    const { r } = ringRig();
    r.start();
    r.tap(ev('down', 1, 110, 60, 1000));
    r.tap(ev('up', 1, 120, 70, 1016));
    const trace = r.stop();
    expect(trace?.events.map((e) => [e.kind, e.x, e.t])).toEqual([
      ['down', 10, 0],
      ['up', 20, 16],
    ]);
    expect(r.recent().events).toHaveLength(2);
  });
});
