/**
 * Ink benchmarks (B1a). Not part of `ci`; Q1 owns the budgets (ADR-0002 §11) and judges them
 * on a real iPad. Run locally with:
 *
 *   npx vitest bench --run src/test/ink/ink.bench.ts
 *
 * It runs once per Vitest project (node and jsdom); the node run is the reference. Vitest
 * warns that the module runner's export getters add overhead, so the numbers are upper bounds.
 *
 * Each benchmark is a Vitest 5 context `bench`, reported in the table after its test. The
 * per-pointermove test also prints p50/p95/max over every individual move, because the
 * budget is a p95 per event and the table reports per-iteration statistics.
 */
import { describe, expect, test } from 'vitest';
import {
  bakeTransform,
  createOutlineBuilder,
  decodeStroke,
  encodeStroke,
  lassoSelectsStroke,
  outlineStroke,
  strokeTouches,
  type Matrix,
  type Outline,
  type Point,
  type PointerReading,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import { HLC, reading, style } from './fixtures';

const RUN = { time: 400, warmupTime: 100 } as const;
/** Building the 3,000-stroke page and the brute-force lasso pass outlast the 60 s default. */
const BENCH_TIMEOUT_MS = 300_000;
/** Readings per pointermove at 240 Hz Pencil input coalesced into 120 Hz events. */
const COALESCED = 2;
const DT = 1000 / 240;

/** A deterministic handwriting-like path: loops along a baseline with varying pressure and tilt. */
function handwriting(n: number, x0: number, y0: number, phase: number): PointerReading[] {
  const out: PointerReading[] = [];
  for (let i = 0; i < n; i++) {
    const a = i * 0.21 + phase;
    out.push(
      reading(
        x0 + i * 0.45 + 4 * Math.cos(a),
        y0 + 6 * Math.sin(a) + 2 * Math.sin(a * 0.37),
        i * DT,
        {
          pressure: 0.35 + 0.3 * Math.abs(Math.sin(a * 0.5)),
          tiltX: 25 + 10 * Math.sin(a * 0.1),
          tiltY: -15,
          twist: 0,
        },
      ),
    );
  }
  return out;
}

function draw(tool: ToolCode, readings: readonly PointerReading[]): StrokeData {
  const b = createOutlineBuilder({
    tool,
    style: style({ width: tool === 4 ? 12 : 2.5 }),
    pointerType: 'pen',
    twistSeen: false,
  });
  b.push(readings);
  return b.finish({ createdAt: HLC }).stroke;
}

/** 3,000 strokes of 60 samples on a 600 × 800 pt page (a dense handwritten page). */
function page(): StrokeData[] {
  const strokes: StrokeData[] = [];
  for (let i = 0; i < 3000; i++) {
    const col = i % 20;
    const row = Math.floor(i / 20);
    const tool = ((i % 4) + 1) as ToolCode;
    strokes.push(draw(tool, handwriting(60, 20 + col * 28, 20 + row * 5.2, i * 0.7)));
  }
  return strokes;
}

function percentile(sorted: readonly number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? NaN;
}

const STROKE_READINGS = handwriting(480, 50, 100, 0);

describe('builder', () => {
  test(
    'push + peek per pointermove (480-sample stroke, 2 coalesced, 2 predicted)',
    async ({ bench }) => {
      const moves: number[] = [];
      for (let s = 0; s < 20; s++) {
        for (const tool of [1, 2, 3, 4] as const) {
          const b = createOutlineBuilder({
            tool,
            style: style(),
            pointerType: 'pen',
            twistSeen: false,
          });
          for (let i = 0; i + COALESCED <= STROKE_READINGS.length; i += COALESCED) {
            const t0 = performance.now();
            b.push(STROKE_READINGS.slice(i, i + COALESCED));
            b.peek(STROKE_READINGS.slice(i + COALESCED, i + 2 * COALESCED));
            moves.push(performance.now() - t0);
          }
          b.finish({ createdAt: HLC });
        }
      }
      moves.sort((a, b) => a - b);
      console.info(
        `[bench] pointermove (push + peek): n=${String(moves.length)} p50=${percentile(moves, 0.5).toFixed(4)} ms ` +
          `p95=${percentile(moves, 0.95).toFixed(4)} ms max=${(moves[moves.length - 1] ?? NaN).toFixed(3)} ms`,
      );

      const result = await bench(
        'whole stroke: 240 moves of push + peek, then finish (fountain)',
        () => {
          const b = createOutlineBuilder({
            tool: 2,
            style: style(),
            pointerType: 'pen',
            twistSeen: false,
          });
          for (let i = 0; i + COALESCED <= STROKE_READINGS.length; i += COALESCED) {
            b.push(STROKE_READINGS.slice(i, i + COALESCED));
            b.peek(STROKE_READINGS.slice(i + COALESCED, i + 2 * COALESCED));
          }
          b.finish({ createdAt: HLC });
        },
      ).run(RUN);
      expect(result.latency.mean).toBeGreaterThan(0);
    },
    BENCH_TIMEOUT_MS,
  );
});

describe('outline', () => {
  const path = handwriting(120, 50, 100, 0);
  const ballpoint = draw(1, path);
  const fountain = draw(2, path);
  const fineliner = draw(3, path);
  const highlighter = draw(4, path);

  test(
    'outlineStroke per stroke (120 samples)',
    async ({ bench }) => {
      await bench.compare(
        bench('ballpoint', () => outlineStroke(ballpoint)),
        bench('fountain', () => outlineStroke(fountain)),
        bench('fineliner', () => outlineStroke(fineliner)),
        bench('highlighter', () => outlineStroke(highlighter)),
        RUN,
      );
    },
    BENCH_TIMEOUT_MS,
  );
});

describe('hit-testing on 3,000 strokes', () => {
  const strokes = page();
  const outlines: Outline[] = strokes.map((s) => outlineStroke(s));
  // One eraser pointermove: a short segment through the middle of the page.
  const eraser: Point[] = [
    { x: 300, y: 400 },
    { x: 304, y: 401 },
  ];
  // A lasso around roughly a quarter of the page (a 32-gon).
  const lasso: Point[] = Array.from({ length: 32 }, (_, k) => {
    const a = (k / 32) * 2 * Math.PI;
    return { x: 300 + 160 * Math.cos(a), y: 400 + 200 * Math.sin(a) };
  });

  test(
    'eraser and lasso (brute force, no spatial index)',
    async ({ bench }) => {
      await bench.compare(
        bench('strokeTouches, one eraser move, all 3,000 outlines', () => {
          let hits = 0;
          for (const o of outlines) {
            if (strokeTouches(o, eraser, 6)) hits++;
          }
          return hits;
        }),
        bench('lassoSelectsStroke, all 3,000 strokes', () => {
          let hits = 0;
          for (const s of strokes) {
            if (lassoSelectsStroke(lasso, s)) hits++;
          }
          return hits;
        }),
        RUN,
      );
    },
    BENCH_TIMEOUT_MS,
  );
});

describe('codec', () => {
  const strokes = page().slice(0, 1000);
  const records = strokes.map((s) => encodeStroke(s));
  const rotateScale: Matrix = [
    1.2 * Math.cos(0.3),
    1.2 * Math.sin(0.3),
    -1.2 * Math.sin(0.3),
    1.2 * Math.cos(0.3),
    15,
    -7,
  ];

  test(
    '1,000 strokes: decode + outline, bake + encode',
    async ({ bench }) => {
      await bench.compare(
        bench('decode + outline 1,000 strokes', () => {
          let points = 0;
          for (const r of records) {
            const d = decodeStroke(r);
            if (d.ok) points += outlineStroke(d.stroke).points.length;
          }
          return points;
        }),
        bench('bake (rotate + scale) + encode 1,000 strokes', () => {
          let bytes = 0;
          for (const s of strokes) bytes += encodeStroke(bakeTransform(s, rotateScale)).length;
          return bytes;
        }),
        RUN,
      );
    },
    BENCH_TIMEOUT_MS,
  );
});
