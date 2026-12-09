/* v8 ignore file -- @preserve: a benchmark, never part of coverage. */
/**
 * The trace ring's per-event cost (Q1 §4, coordinator answer 1 on msg_f571860aceac): `TraceRecorder.tap()` with
 * diagnostics off (the shipped default: one boolean check), with diagnostics on and the ring off, and with the ring on
 * (the HUD's default while it shows). Each sample is one 240-event Pencil stroke (down, 238 moves of 2 coalesced and
 * 1 predicted readings, up); the row reports ms per 1,000 events (= µs per event). Recorded under P-MOVE, whose
 * browser A/B is the `@perf` spec's. Run alone:
 *
 *   npx vitest bench --run src/test/bench/trace.bench.ts --project "node*"
 */
import { describe, expect, test } from 'vitest';
import type { RawPointerEvent, RawReading } from '@/engine/input/router';
import {
  createTraceRecorder,
  TRACE_RING_MAX_EVENTS,
  type TraceViewport,
} from '@/engine/traces/trace';
import { measure, recordRow, rowFrom, type Measurement } from './rows';

const BENCH_TIMEOUT_MS = 300_000;
const EVENTS_PER_STROKE = 240;
const STROKES_PER_SAMPLE = 20;
const LABELS = ['before D4 (glass chrome)'] as const;

const VIEWPORT: TraceViewport = {
  width: 1180,
  height: 820,
  dpr: 2,
  zoom: 1,
  fitWidth: true,
  pageId: 'p1',
  topPt: 0,
};

function reading(x: number, y: number, t: number): RawReading {
  return {
    x,
    y,
    t,
    pressure: 0.5,
    tiltX: 20,
    tiltY: -10,
    twist: 0,
    altitudeAngle: 1.1,
    buttons: 1,
  };
}

/** One stroke of router events, built once and reused (the router makes each event once, as here). */
function strokeEvents(t0: number): RawPointerEvent[] {
  const out: RawPointerEvent[] = [];
  for (let i = 0; i < EVENTS_PER_STROKE; i++) {
    const kind: RawPointerEvent['kind'] =
      i === 0 ? 'down' : i === EVENTS_PER_STROKE - 1 ? 'up' : 'move';
    const t = t0 + i * (1000 / 120);
    const x = 100 + i * 2;
    const y = 200 + 10 * Math.sin(i / 8);
    out.push({
      kind,
      pointerId: 7,
      pointerType: 'pen',
      button: 0,
      buttons: kind === 'up' ? 0 : 1,
      t,
      x,
      y,
      width: 1,
      height: 1,
      pressure: 0.5,
      shiftKey: false,
      altKey: false,
      samples: kind === 'move' ? [reading(x - 1, y, t - 4), reading(x, y, t)] : [reading(x, y, t)],
      predicted: kind === 'move' ? [reading(x + 1, y, t + 8)] : [],
    });
  }
  return out;
}

type Mode = 'off' | 'ring-off' | 'ring-on';

function measureMode(mode: Mode): { m: Measurement; ringSize: number } {
  let clock = 0;
  const r = createTraceRecorder({
    enabled: () => mode !== 'off',
    origin: () => ({ left: 0, top: 0 }),
    viewport: () => VIEWPORT,
    now: () => clock,
    isoNow: () => '2026-12-09T00:00:00.000Z',
    userAgent: () => 'bench',
  });
  r.setRing(mode === 'ring-on');
  // 400 strokes of 240 events, 2 s apart: the clock passes the 60 s window, so evictions run while timing.
  const strokes = Array.from({ length: 400 }, (_, s) => strokeEvents(s * 2000));
  let next = 0;
  const m = measure(
    () => {
      for (let k = 0; k < STROKES_PER_SAMPLE; k++) {
        const events = strokes[next % strokes.length] ?? [];
        next += 1;
        for (const e of events) {
          clock = e.t;
          r.tap(e);
        }
      }
    },
    { warmups: 5, n: 15 },
  );
  // Per 1,000 events, in ms (= µs per event).
  const scale = 1000 / (STROKES_PER_SAMPLE * EVENTS_PER_STROKE);
  return {
    m: {
      ...m,
      p50: m.p50 * scale,
      p95: m.p95 * scale,
      max: m.max * scale,
      samples: m.samples.map((v) => v * scale),
    },
    ringSize: r.ringSize,
  };
}

describe('trace ring: tap() per event (P-MOVE)', () => {
  test(
    'diagnostics off, ring off, ring on',
    () => {
      // Alternate the modes over 3 rounds so load drift hits each of them alike.
      const results: Record<Mode, Measurement[]> = { off: [], 'ring-off': [], 'ring-on': [] };
      let ringSize = 0;
      for (let round = 0; round < 3; round++) {
        for (const mode of ['off', 'ring-off', 'ring-on'] as const) {
          const { m, ringSize: size } = measureMode(mode);
          results[mode].push(m);
          if (mode === 'ring-on') ringSize = size;
          if (mode !== 'ring-on') expect(size).toBe(0);
        }
      }
      expect(ringSize).toBeGreaterThan(0);
      expect(ringSize).toBeLessThanOrEqual(TRACE_RING_MAX_EVENTS);
      for (const mode of ['off', 'ring-off', 'ring-on'] as const) {
        const rounds = results[mode];
        const best = [...rounds].sort((a, b) => a.p50 - b.p50)[1] ?? rounds[0];
        if (best === undefined) continue;
        recordRow(
          rowFrom(best, {
            id: 'P-MOVE',
            metric: `trace-tap-${mode}`,
            name: `TraceRecorder.tap() per 1,000 events, ${
              mode === 'off'
                ? 'diagnostics off'
                : mode === 'ring-off'
                  ? 'diagnostics on, ring off'
                  : 'diagnostics on, ring on (60 s, 16,384 events)'
            } (median round of 3)`,
            unit: 'ms',
            target: 'recorded only',
            labels: LABELS,
            source: 'vitest',
            extra: {
              unitNote: 'ms per 1,000 events (= µs per event)',
              roundP50s: rounds.map((m) => Math.round(m.p50 * 1000) / 1000).join(' / '),
              ...(mode === 'ring-on' ? { ringSize } : {}),
            },
          }),
        );
      }
    },
    BENCH_TIMEOUT_MS,
  );
});
