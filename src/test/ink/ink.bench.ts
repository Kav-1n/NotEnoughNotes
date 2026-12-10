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
 * per-pointermove tests also print p50/p95/max over every individual move, because the
 * budget is a p95 per event and the table reports per-iteration statistics.
 *
 * B1p adds the pencil (tool 5) and tape (tool 6) rows in the last describe: push + peek per
 * pointermove, the pencil's `outlineStroke` at 100 and 1,000 pt (with vertex counts) and a
 * whole stroke of each. Q1 runs them on an iPad.
 *
 * Q1 adds the PRD §10 rows in the last describe ('Q1 rows'), recorded for `npm run bench`
 * (`../bench/rows.ts`): push + peek per pointermove for every pen (P-MOVE, the builder's share
 * of the move budget), the B3s 1,000-stroke `bakeTransform` + `encodeStroke` through direct
 * function references (P-XFORM, outside the module runner's export getters) and the rbush
 * queries on the 3,000-stroke P-PAN page (`createStrokeIndex`: a tile query, P-PAN; an eraser
 * move, P-MOVE).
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
import { transformMeasureFixture } from '@/engine/selection/transform';
import { createStrokeIndex } from '@/engine/spatial/strokeIndex';
import { generateStrokeData, mulberry32 } from '../bench/fixtures';
import { load1, measure, recordRow, rowFrom, summarize, vcpus } from '../bench/rows';
import { HLC, makeStroke, reading, style } from './fixtures';
import { bodyEnd } from './raster';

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

function draw(
  tool: ToolCode,
  readings: readonly PointerReading[],
  width = tool === 4 ? 12 : 2.5,
): StrokeData {
  const b = createOutlineBuilder({
    tool,
    style: style({ width }),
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

/** The shortest prefix of a handwriting path whose polyline is at least `length` pt long. */
function handwritingOfLength(length: number): PointerReading[] {
  // Samples advance about 1.2 pt on average; the path doubles until it is long enough.
  for (let n = Math.ceil(length) + 2; ; n *= 2) {
    const all = handwriting(n, 50, 100, 0);
    let acc = 0;
    for (let i = 1; i < all.length; i++) {
      const a = all[i - 1];
      const b = all[i];
      if (a === undefined || b === undefined) break;
      acc += Math.hypot(b.x - a.x, b.y - a.y);
      if (acc >= length) return all.slice(0, i + 1);
    }
  }
}

/** One `STROKE_READINGS` stroke as 240 moves of push (2 coalesced) + peek (2 predicted). */
function strokeMoves(
  tool: ToolCode,
  width: number,
  onMove: (ms: number) => void = () => undefined,
): void {
  const b = createOutlineBuilder({
    tool,
    style: style({ width }),
    pointerType: 'pen',
    twistSeen: false,
  });
  for (let i = 0; i + COALESCED <= STROKE_READINGS.length; i += COALESCED) {
    const t0 = performance.now();
    b.push(STROKE_READINGS.slice(i, i + COALESCED));
    b.peek(STROKE_READINGS.slice(i + COALESCED, i + 2 * COALESCED));
    onMove(performance.now() - t0);
  }
  b.finish({ createdAt: HLC });
}

/** Prints p50/p95/max of the push + peek time of every move over `strokes` strokes. */
function logPointermoves(label: string, tool: ToolCode, width: number, strokes: number): void {
  const moves: number[] = [];
  for (let s = 0; s < strokes; s++) {
    strokeMoves(tool, width, (ms) => moves.push(ms));
  }
  moves.sort((a, b) => a - b);
  console.info(
    `[bench] ${label} pointermove (push + peek): n=${String(moves.length)} p50=${percentile(moves, 0.5).toFixed(4)} ms ` +
      `p95=${percentile(moves, 0.95).toFixed(4)} ms max=${(moves[moves.length - 1] ?? NaN).toFixed(3)} ms`,
  );
}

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

describe('pencil and tape (B1p)', () => {
  test(
    'pencil push + peek per pointermove (480-sample stroke, 2 coalesced, 2 predicted)',
    async ({ bench }) => {
      logPointermoves('pencil 2.5 pt', 5, 2.5, 40);
      logPointermoves('pencil 8 pt', 5, 8, 40);
      const result = await bench(
        'whole stroke: 240 moves of push + peek, then finish (pencil 2.5 pt)',
        () => {
          strokeMoves(5, 2.5);
        },
      ).run(RUN);
      expect(result.latency.mean).toBeGreaterThan(0);
    },
    BENCH_TIMEOUT_MS,
  );

  test(
    'pencil outlineStroke per stroke at 100 and 1,000 pt',
    async ({ bench }) => {
      const short = draw(5, handwritingOfLength(100));
      const long = draw(5, handwritingOfLength(1000));
      // The vertex budget's worst case: 16 pt at the lowest coverage, tilted flat (wider).
      const path = handwritingOfLength(1000);
      const worst = makeStroke({
        tool: 5,
        style: { width: 16 },
        x: path.map((r) => r.x),
        y: path.map((r) => r.y),
        t: path.map((r) => r.t),
        pressure: path.map(() => 0),
        altitude: path.map(() => 0.3),
        azimuth: path.map(() => 1),
      });
      const rows: [string, StrokeData][] = [
        ['pencil 100 pt (2.5 pt, handwriting)', short],
        ['pencil 1,000 pt (2.5 pt, handwriting)', long],
        ['pencil 1,000 pt (16 pt, pressure 0, altitude 0.3)', worst],
      ];
      for (const [label, s] of rows) {
        const o = outlineStroke(s);
        const vertices = o.points.length / 2;
        const body = bodyEnd(o);
        console.info(
          `[bench] ${label}: ${String(s.samples.x.length)} samples, ${String(vertices)} vertices ` +
            `(${String(body)} body, ${String((vertices - body) / 4)} holes)`,
        );
      }
      await bench.compare(
        bench('pencil 100 pt (2.5 pt, handwriting)', () => outlineStroke(short)),
        bench('pencil 1,000 pt (2.5 pt, handwriting)', () => outlineStroke(long)),
        bench('pencil 1,000 pt (16 pt, pressure 0, altitude 0.3)', () => outlineStroke(worst)),
        RUN,
      );
    },
    BENCH_TIMEOUT_MS,
  );

  test(
    'tape push + peek per pointermove (480-sample stroke, 2 coalesced, 2 predicted)',
    async ({ bench }) => {
      logPointermoves('tape 12 pt', 6, 12, 40);
      const result = await bench(
        'whole stroke: 240 moves of push + peek, then finish (tape 12 pt)',
        () => {
          strokeMoves(6, 12);
        },
      ).run(RUN);
      expect(result.latency.mean).toBeGreaterThan(0);
    },
    BENCH_TIMEOUT_MS,
  );
});

describe('Q1 rows', () => {
  const MOVE_LABELS = ['after D4 (glass chrome)'] as const;

  test(
    'P-MOVE: push + peek per pointermove, every pen',
    () => {
      const tools: readonly [ToolCode, number][] = [
        [1, 2.5],
        [2, 2.5],
        [3, 2.5],
        [4, 12],
        [5, 2.5],
      ];
      // Three untimed strokes per pen, then 20 timed strokes per pen; every move is one sample.
      for (let w = 0; w < 3; w++) for (const [tool, width] of tools) strokeMoves(tool, width);
      const start = load1();
      const moves: number[] = [];
      for (let s = 0; s < 20; s++) {
        for (const [tool, width] of tools) strokeMoves(tool, width, (ms) => moves.push(ms));
      }
      const m = summarize(moves, 3, { start, end: load1(), cpus: vcpus() });
      expect(m.n).toBeGreaterThan(1000);
      recordRow(
        rowFrom(m, {
          id: 'P-MOVE',
          metric: 'builder-push-peek',
          name: 'Outline builder push (2 coalesced) + peek (2 predicted) per pointermove; ballpoint, fountain, fineliner, highlighter, pencil (node)',
          unit: 'ms',
          target: '<= 4 ms p95 per move (the builder share; the @perf rows time the whole handler)',
          pass: m.p95 <= 4,
          labels: MOVE_LABELS,
          source: 'vitest',
          reason: 'warm-ups are 3 strokes per pen; samples are single moves',
        }),
      );
    },
    BENCH_TIMEOUT_MS,
  );
  // region C6
  /** One `STROKE_READINGS` stroke as `strokeMoves` draws it at 2.5 pt, with the style overrides `line` (C6). */
  function lineMoves(
    tool: ToolCode,
    line: Parameters<typeof style>[0],
    onMove: (ms: number) => void = () => undefined,
  ): void {
    const b = createOutlineBuilder({
      tool,
      style: style({ width: 2.5, ...line }),
      pointerType: 'pen',
      twistSeen: false,
    });
    for (let i = 0; i + COALESCED <= STROKE_READINGS.length; i += COALESCED) {
      const t0 = performance.now();
      b.push(STROKE_READINGS.slice(i, i + COALESCED));
      b.peek(STROKE_READINGS.slice(i + COALESCED, i + 2 * COALESCED));
      onMove(performance.now() - t0);
    }
    b.finish({ createdAt: HLC });
  }

  test(
    'P-MOVE: push + peek per pointermove, dashed and dotted against solid (ballpoint, fineliner)',
    async () => {
      // The dash geometry loads in its own chunk (C6 split); without it the builder streams solid outlines.
      const { loadDashKit } = await import('@/ink');
      expect(await loadDashKit()).not.toBeNull();
      const lines = { solid: {}, dashed: { dashed: true }, dotted: { dotted: true } } as const;
      const names = ['solid', 'dashed', 'dotted'] as const;
      const moves: Record<(typeof names)[number], number[]> = { solid: [], dashed: [], dotted: [] };
      // Three untimed strokes per pen and line style, then 20 rounds that time every pen in each line style in turn,
      // so a change of load falls on all three alike; every move is one sample (C6 ruling 7: at most 1.25x solid).
      for (let w = 0; w < 3; w++) {
        for (const tool of [1, 3] as const) for (const name of names) lineMoves(tool, lines[name]);
      }
      const start = load1();
      for (let s = 0; s < 20; s++) {
        for (const tool of [1, 3] as const) {
          for (const name of names) lineMoves(tool, lines[name], (ms) => moves[name].push(ms));
        }
      }
      const load = { start, end: load1(), cpus: vcpus() };
      const solid = summarize(moves.solid, 3, load);
      expect(solid.n).toBeGreaterThan(1000);
      const r3 = (v: number): number => Math.round(v * 1000) / 1000;
      for (const name of ['dashed', 'dotted'] as const) {
        const m = summarize(moves[name], 3, load);
        const ratio = m.p95 / solid.p95;
        console.info(
          `[bench] ${name} vs solid pointermove (push + peek): p50 ${m.p50.toFixed(4)} / ${solid.p50.toFixed(4)} ms, ` +
            `p95 ${m.p95.toFixed(4)} / ${solid.p95.toFixed(4)} ms (${ratio.toFixed(3)}x; the cap is 1.25x)`,
        );
        recordRow(
          rowFrom(m, {
            id: 'P-MOVE',
            metric: `builder-push-peek-${name}`,
            name: `Outline builder push (2 coalesced) + peek (2 predicted) per pointermove; ${name} ballpoint and fineliner (node)`,
            unit: 'ms',
            target: '<= 1.25 x the solid p95 of the same pens and moves (C6 ruling 7)',
            pass: ratio <= 1.25,
            labels: MOVE_LABELS,
            source: 'vitest',
            reason:
              'interleaved with solid strokes of the same pens; warm-ups are 3 strokes per pen and line style',
            extra: {
              solidP50: r3(solid.p50),
              solidP95: r3(solid.p95),
              ratioP50: r3(m.p50 / solid.p50),
              ratioP95: r3(ratio),
            },
          }),
        );
      }
    },
    BENCH_TIMEOUT_MS,
  );
  // endregion C6

  test(
    'P-XFORM: bakeTransform + encodeStroke on 1,000 strokes (direct references)',
    () => {
      const { strokes, matrix } = transformMeasureFixture(1000);
      // Direct references: Vitest's module runner wraps exports in getters, which a hot loop would pay per call.
      const bake = bakeTransform;
      const encode = encodeStroke;
      let bytes = 0;
      const m = measure(
        () => {
          bytes = 0;
          for (const s of strokes) bytes += encode(bake(s, matrix)).byteLength;
        },
        { warmups: 3, n: 15 },
      );
      expect(bytes).toBeGreaterThan(0);
      recordRow(
        rowFrom(m, {
          id: 'P-XFORM',
          metric: 'bake-encode-1000',
          name: 'bakeTransform + encodeStroke, 1,000 strokes (B3s transformMeasureFixture), direct references (node)',
          unit: 'ms',
          target: '< 20 ms',
          pass: m.p95 < 20,
          labels: [],
          source: 'vitest',
          extra: { strokes: strokes.length, bytes },
        }),
      );
    },
    BENCH_TIMEOUT_MS,
  );

  test(
    'rbush on the 3,000-stroke page: tile query and eraser move',
    () => {
      const index = createStrokeIndex();
      generateStrokeData(3000).forEach((stroke, i) => {
        index.put(`s${String(i)}`, stroke);
      });
      expect(index.size).toBe(3000);
      const random = mulberry32(0x5101);
      // A 512 px tile at 2x is 256 pt at 100 %; tiles land anywhere on the 612 x 792 pt page.
      const tiles = Array.from({ length: 200 }, () => ({
        x: random() * (612 - 256),
        y: random() * (792 - 256),
        w: 256,
        h: 256,
      }));
      let found = 0;
      const tile = measure(
        (i) => {
          const r = tiles[(i + tiles.length) % tiles.length] ?? { x: 0, y: 0, w: 256, h: 256 };
          found += index.search(r).length;
        },
        { warmups: 20, n: 200 },
      );
      expect(found).toBeGreaterThan(0);
      recordRow(
        rowFrom(tile, {
          id: 'P-PAN',
          metric: 'rbush-tile-query-3000',
          name: 'StrokeIndex.search of one 256 x 256 pt tile on the 3,000-stroke page (node)',
          unit: 'ms',
          target: 'recorded only (part of the <= 20 ms frame and the <= 250 ms settle)',
          labels: ['after D4 (glass chrome)'],
          source: 'vitest',
          extra: { meanHits: Math.round(found / (tile.n + tile.warmups)) },
        }),
      );
      // One eraser pointermove: a 4 pt segment at a seeded spot, 6 pt radius (the brute-force row above scans all).
      // The outline cache is warm, as on a real page whose tiles drew every stroke before the eraser came.
      let warmed = 0;
      for (const e of index.all()) if (index.outline(e.id)) warmed++;
      expect(warmed).toBe(3000);
      const segments = Array.from({ length: 200 }, () => {
        const x = 40 + random() * 530;
        const y = 40 + random() * 710;
        return [
          { x, y },
          { x: x + 4, y: y + 1 },
        ];
      });
      let erased = 0;
      const eraser = measure(
        (i) => {
          const path = segments[(i + segments.length) % segments.length] ?? [];
          erased += index.strokesTouching(path, 6).length;
        },
        { warmups: 20, n: 200 },
      );
      recordRow(
        rowFrom(eraser, {
          id: 'P-MOVE',
          metric: 'rbush-eraser-3000',
          name: 'StrokeIndex.strokesTouching of one eraser move (4 pt, radius 6 pt) on the 3,000-stroke page (node)',
          unit: 'ms',
          target: 'recorded only (part of the <= 4 ms move)',
          labels: MOVE_LABELS,
          source: 'vitest',
          reason: 'outline cache warm (the tiles drew the page first)',
          extra: { meanHits: Math.round((erased / (eraser.n + eraser.warmups)) * 100) / 100 },
        }),
      );
    },
    BENCH_TIMEOUT_MS,
  );
});
