/**
 * Q1 bench rows: the timing helpers every Q1 bench uses and the row records `scripts/bench.ts` collects into
 * `docs/perf/bench-baseline.json`. Self-contained (no imports), so the Node script, the Vitest benches and the
 * `@perf` Playwright spec all load this one file.
 *
 * A bench measures with `measure`/`measureAsync` (at least 3 warm-ups, then at least 7 timed samples; p50 and p95 by
 * nearest rank, as the B1a/B10 benches compute them) and records a row with `recordRow`. With `NEN_BENCH_OUT` set
 * (`scripts/bench.ts` sets it), the row is appended there as one JSON line; it is always logged as `[bench-row] {…}`.
 */

/** The 12 PRD §10 Ink & Perf rows, in table order. */
export const ROW_IDS = [
  'P-WET',
  'P-MOVE',
  'P-PAN',
  'P-COMMIT',
  'P-XFORM',
  'P-OPEN',
  'P-COLD',
  'P-PDF',
  'P-MEM',
  'P-SRCH',
  'P-HWR',
  'P-AUD',
] as const;

export type RowId = (typeof ROW_IDS)[number];

/** The seed of every Q1 fixture and of the calibration workload. */
export const BENCH_SEED = 0x5101;
export const MIN_WARMUPS = 3;
export const MIN_SAMPLES = 7;

/** A small, fast, seeded PRNG (mulberry32) giving floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 1-minute load average at the start and end of a measurement, and the machine's vCPU count. */
export interface LoadCell {
  readonly start: number;
  readonly end: number;
  readonly cpus: number;
}

interface NodeOsLike {
  loadavg(): number[];
  availableParallelism(): number;
}

interface NodeFsAppendLike {
  appendFileSync(path: string, data: string): void;
}

interface NodeProcessLike {
  readonly env: Record<string, string | undefined>;
  getBuiltinModule?(id: string): unknown;
}

function nodeProcess(): NodeProcessLike | null {
  const proc = (globalThis as { process?: NodeProcessLike }).process;
  return proc !== undefined && typeof proc.getBuiltinModule === 'function' ? proc : null;
}

function nodeOs(): NodeOsLike | null {
  return (nodeProcess()?.getBuiltinModule?.('node:os') as NodeOsLike | undefined) ?? null;
}

/** The 1-minute load average (NaN outside Node). */
export function load1(): number {
  return nodeOs()?.loadavg()[0] ?? NaN;
}

/** `os.availableParallelism()` (NaN outside Node). */
export function vcpus(): number {
  return nodeOs()?.availableParallelism() ?? NaN;
}

/** `31.4→33.0 / 16`: the load cell every Q1 number carries. */
export function formatLoad(load: LoadCell | null): string {
  if (load === null) return 'n/a';
  return `${load.start.toFixed(1)}→${load.end.toFixed(1)} / ${String(load.cpus)}`;
}

/** Nearest-rank percentile of an ascending list (the B1a/B10 benches' definition). */
export function percentile(sorted: readonly number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? NaN;
}

export interface Measurement {
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
  readonly n: number;
  readonly warmups: number;
  readonly load: LoadCell;
  /** The timed samples, ascending. */
  readonly samples: readonly number[];
}

export interface MeasureOptions {
  readonly warmups?: number;
  readonly n?: number;
}

/** p50/p95/max of `samples` (any order) with their warm-up count and load cell. */
export function summarize(
  samples: readonly number[],
  warmups: number,
  load: LoadCell,
): Measurement {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1] ?? NaN,
    n: sorted.length,
    warmups,
    load,
    samples: sorted,
  };
}

function counts(options: MeasureOptions): { warmups: number; n: number } {
  return {
    warmups: Math.max(MIN_WARMUPS, options.warmups ?? MIN_WARMUPS),
    n: Math.max(MIN_SAMPLES, options.n ?? MIN_SAMPLES),
  };
}

/** Times `fn` `n` times after `warmups` untimed runs (at least 3 and 7). */
export function measure(fn: (i: number) => unknown, options: MeasureOptions = {}): Measurement {
  const { warmups, n } = counts(options);
  const start = load1();
  for (let i = 0; i < warmups; i++) fn(-1 - i);
  const samples: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    fn(i);
    samples.push(performance.now() - t0);
  }
  return summarize(samples, warmups, { start, end: load1(), cpus: vcpus() });
}

/** `measure` for an async `fn`; each sample waits for its promise. */
export async function measureAsync(
  fn: (i: number) => Promise<unknown>,
  options: MeasureOptions = {},
): Promise<Measurement> {
  const { warmups, n } = counts(options);
  const start = load1();
  for (let i = 0; i < warmups; i++) await fn(-1 - i);
  const samples: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    await fn(i);
    samples.push(performance.now() - t0);
  }
  return summarize(samples, warmups, { start, end: load1(), cpus: vcpus() });
}

/** The fixed pure-JS calibration workload: fill, sort and hash 200,000 seeded floats. Returns the hash. */
export function calibrationWorkload(seed = BENCH_SEED): number {
  const random = mulberry32(seed);
  const values = new Float64Array(200_000);
  for (let i = 0; i < values.length; i++) values[i] = random();
  values.sort();
  let hash = 0;
  for (let i = 0; i < values.length; i += 97) {
    hash = (Math.imul(hash, 31) + Math.floor((values[i] ?? 0) * 1e6)) >>> 0;
  }
  return hash;
}

/** Median time of the calibration workload (3 warm-ups, 7 samples): the machine-speed yardstick of a group. */
export function calibrate(): number {
  return measure(() => calibrationWorkload()).p50;
}

export type RowUnit = 'ms' | 'fps' | 'MB' | 'KB' | 'B' | 'count' | 'ratio';

/** One measured (or explicitly not measured) metric of a row; a row id may have several metrics. */
export interface BenchRow {
  readonly id: RowId;
  /** Short metric key, unique within the row id (`commit`, `replay-1000`, …). */
  readonly metric: string;
  readonly name: string;
  readonly unit: RowUnit;
  readonly p50: number | null;
  readonly p95: number | null;
  readonly max?: number | null;
  readonly n: number;
  readonly warmups: number;
  /** The PRD target in words (`<= 50 ms p95`), or `recorded only`. */
  readonly target: string;
  /** Against the target; `null` when the row is recorded only or not measured. */
  readonly pass: boolean | null;
  /** `before D4`, `before Q3`, `dev`, … */
  readonly labels: readonly string[];
  readonly load: LoadCell | null;
  readonly status: 'measured' | 'not measured';
  /** Why a metric is not measured on the server, or a note on how it was measured. */
  readonly reason?: string;
  readonly source: 'vitest' | 'playwright';
  readonly project?: string;
  readonly extra?: Readonly<Record<string, number | string | boolean | null>>;
}

/** Rounds a duration for the JSON: 3 decimals under 10 ms, 2 under 1 s, else 1. */
export function round(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const abs = Math.abs(value);
  const digits = abs < 10 ? 3 : abs < 1000 ? 2 : 1;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

/** A measured row from a `Measurement`. */
export function rowFrom(
  m: Measurement,
  row: Omit<BenchRow, 'p50' | 'p95' | 'max' | 'n' | 'warmups' | 'load' | 'status' | 'pass'> & {
    readonly pass?: boolean | null;
  },
): BenchRow {
  return {
    ...row,
    p50: round(m.p50),
    p95: round(m.p95),
    max: round(m.max),
    n: m.n,
    warmups: m.warmups,
    load: m.load,
    status: 'measured',
    pass: row.pass ?? null,
  };
}

/** Appends `row` to `NEN_BENCH_OUT` (one JSON line) when set, and logs it. Returns the row. */
export function recordRow(row: BenchRow): BenchRow {
  const line = JSON.stringify(row);
  const proc = nodeProcess();
  const out = proc?.env.NEN_BENCH_OUT;
  if (proc !== null && out !== undefined && out !== '') {
    (proc.getBuiltinModule?.('node:fs') as NodeFsAppendLike).appendFileSync(out, `${line}\n`);
  }
  console.info(`[bench-row] ${line}`);
  return row;
}
