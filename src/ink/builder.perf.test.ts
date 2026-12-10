/**
 * HF4a (2026-12-09) micro benchmark: the builder's per-sample cost (push in pairs, as the app's
 * coalesced events arrive, plus finish; and push + peek on 400-sample strokes), 10,000 samples per
 * case, median of 5 runs. Skipped unless `HF4A_PERF=1`; `docs/notes/HF4a.md` has the numbers
 * before and after (budget: at most +15 %). Run:
 * `HF4A_PERF=1 npx vitest run src/ink/builder.perf.test.ts --project node`.
 */
import { test } from 'vitest';
import { createOutlineBuilder, type PointerReading, type ToolCode } from '@/ink';
import { HLC, reading, style } from '@/test/ink/fixtures';

/** The clock and the log, read off `globalThis` (the ink project's types have no DOM or Node). */
const host = globalThis as unknown as {
  performance: { now(): number };
  console: { log(text: string): void };
};

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Handwriting loops at `speed` pt/s sampled at `hz`, with tremor and whole-CSS-px rounding at zoom 2.03. */
function input(
  n: number,
  speed: number,
  hz: number,
  tremor: number,
  seed: number,
): PointerReading[] {
  const r = rng(seed);
  const out: PointerReading[] = [];
  const dt = 1000 / hz;
  let s = 0;
  for (let i = 0; i < n; i++) {
    s += speed / hz;
    const a = s / 6;
    const x = 40 + s * 0.35 + 5 * Math.cos(a) + tremor * Math.sin(i * 1.7) + (r() - 0.5) * 0.1;
    const y = 300 + 7 * Math.sin(a) + tremor * Math.cos(i * 2.3) + (r() - 0.5) * 0.1;
    const z = 2.03;
    out.push(
      reading(Math.round(x * z) / z, Math.round(y * z) / z, i * dt, {
        pressure: 0.3 + 0.2 * Math.sin(i * 0.05),
      }),
    );
  }
  return out;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? NaN;
}

function pushAll(
  tool: ToolCode,
  width: number,
  rs: readonly PointerReading[],
  stabiliser: number,
): void {
  const b = createOutlineBuilder({
    tool,
    style: style({ width, stabiliser }),
    pointerType: 'pen',
    twistSeen: false,
  });
  for (let i = 0; i < rs.length; i += 2) b.push(rs.slice(i, i + 2));
  b.finish({ createdAt: HLC });
}

function pushPeek(tool: ToolCode, width: number, rs: readonly PointerReading[], per: number): void {
  for (let s0 = 0; s0 < rs.length; s0 += per) {
    const part = rs.slice(s0, s0 + per);
    const b = createOutlineBuilder({
      tool,
      style: style({ width }),
      pointerType: 'pen',
      twistSeen: false,
    });
    for (let i = 0; i + 2 <= part.length; i += 2) {
      b.push(part.slice(i, i + 2));
      const last = part[i + 1];
      if (last !== undefined) b.peek([{ ...last, x: last.x + 0.5, t: last.t + 4 }]);
    }
    b.finish({ createdAt: HLC });
  }
}

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;

test.skipIf(env?.HF4A_PERF !== '1')(
  'HF4a per-sample builder cost (10,000 samples, median of 5)',
  { timeout: 600_000 },
  () => {
    const rows: string[] = [];
    const cases: [string, number, number, number][] = [
      ['slow 2.5 pt/s 240 Hz tremor 0.2', 2.5, 240, 0.2],
      ['handwriting 40 pt/s 240 Hz tremor 0.1', 40, 240, 0.1],
      ['fast 160 pt/s 120 Hz', 160, 120, 0],
    ];
    for (const [name, speed, hz, tremor] of cases) {
      const rs = input(10_000, speed, hz, tremor, 7);
      for (const [tool, width] of [
        [1, 2],
        [2, 2.5],
        [3, 2],
        [5, 2],
      ] as [ToolCode, number][]) {
        for (const stab of [0, 10]) {
          pushAll(tool, width, rs, stab);
          const t: number[] = [];
          for (let k = 0; k < 5; k++) {
            const t0 = host.performance.now();
            pushAll(tool, width, rs, stab);
            t.push(host.performance.now() - t0);
          }
          rows.push(
            `push   tool ${String(tool)} w${String(width)} s${String(stab)} ${name}: ${((median(t) * 1000) / rs.length).toFixed(3)} us/sample [${t.map((v) => v.toFixed(1)).join(' ')}] ms`,
          );
        }
        pushPeek(tool, width, rs, 400);
        const t: number[] = [];
        for (let k = 0; k < 5; k++) {
          const t0 = host.performance.now();
          pushPeek(tool, width, rs, 400);
          t.push(host.performance.now() - t0);
        }
        rows.push(
          `p+peek tool ${String(tool)} w${String(width)} ${name}: ${((median(t) * 1000) / rs.length).toFixed(3)} us/sample [${t.map((v) => v.toFixed(1)).join(' ')}] ms`,
        );
      }
    }
    host.console.log(rows.join('\n'));
  },
);
