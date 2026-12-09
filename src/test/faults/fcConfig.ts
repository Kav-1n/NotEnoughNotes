import * as fc from 'fast-check';

/**
 * Shared `fast-check` configuration and gate summary for the Q3 fault-injection suites (`Q3.md` §5, ruling R4).
 *
 * - Default run count: `NEN_FC_RUNS=25`. Gate run count: `NEN_FC_RUNS=1000` via `npm run test:faults`.
 * - Base seed: `NEN_FC_SEED`. The gate runner always passes one and prints it; without it, fast-check picks a seed
 *   and the summary records the one it used.
 * - A failure prints `NEN_FC_SEED=<seed> NEN_FC_PATH="<path>"`; that line replays the failing case.
 * - Gate metrics: when `NEN_FAULT_SUMMARY` names a file, every block appends one {@link FaultSummaryEntry} as a JSON
 *   line, and `scripts/fault-audit.ts` reads and prints them (Q3 fix round 1, review issue 10).
 */

export const DEFAULT_FC_RUNS = 25;

interface NodeProcessLike {
  readonly env?: Record<string, string | undefined>;
  readonly getBuiltinModule?: (id: string) => unknown;
}

function nodeProcess(): NodeProcessLike | undefined {
  return (globalThis as { process?: NodeProcessLike }).process;
}

function getEnv(name: string): string | undefined {
  return nodeProcess()?.env?.[name];
}

export function getFcRuns(override?: number): number {
  if (override !== undefined && Number.isFinite(override) && override > 0) {
    return Math.floor(override);
  }
  const raw = getEnv('NEN_FC_RUNS');
  if (raw !== undefined) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return DEFAULT_FC_RUNS;
}

export function getFcSeed(): number | undefined {
  const raw = getEnv('NEN_FC_SEED');
  if (raw !== undefined) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

export function getFcPath(): string | undefined {
  const raw = getEnv('NEN_FC_PATH');
  return raw !== undefined && raw.length > 0 ? raw : undefined;
}

export interface FaultPropertyOptions {
  /** Gate block id, such as `S10`; also the `-t` filter of the printed reproduction command. */
  readonly block: string;
  readonly file: string;
  readonly runs?: number;
  readonly regressionSeeds?: readonly number[];
  readonly endOnFailure?: boolean;
  /**
   * Counters the property body adds to; recorded with the block's summary entry. On a failure they also
   * hold fast-check's shrinking runs, so a failing block over-counts its lost strokes (it fails either way).
   */
  readonly tally?: FaultTally;
}

export interface FaultPropertyResult {
  /** Runs that passed: the main run's runs plus one per regression seed. */
  readonly runs: number;
  /** Base seed of the main run (`NEN_FC_SEED`, or the one fast-check picked). */
  readonly seed: number;
  readonly regressionSeeds: readonly number[];
}

/** The reproduction line printed under a failing property. */
export function reproLine(
  file: string,
  block: string,
  seed: number,
  path: string | null | undefined,
): string {
  const pathPart =
    path !== null && path !== undefined && path.length > 0 ? ` NEN_FC_PATH="${path}"` : '';
  return `Reproduce with: NEN_FC_SEED=${String(seed)}${pathPart} npx vitest run ${file} -t "${block}" --maxWorkers=1`;
}

/**
 * Runs an async `fast-check` property with `NEN_FC_RUNS` (or `runs`) under the base seed, then every seed in
 * `regressionSeeds` (also when `NEN_FC_SEED` is set; not when `NEN_FC_PATH` replays one case). Uses `fc.check`, so a
 * failure's seed and path come from its `RunDetails` and go into a copy-pasteable reproduction line. Records the
 * block's summary entry (runs made, base seed, `tally`) whether the property passes or fails.
 */
export async function assertFaultProperty<Ts extends [unknown, ...unknown[]]>(
  property: fc.IAsyncProperty<Ts>,
  options: FaultPropertyOptions,
): Promise<FaultPropertyResult> {
  const numRuns = getFcRuns(options.runs);
  const explicitSeed = getFcSeed();
  const explicitPath = getFcPath();
  const regressionSeeds = explicitPath !== undefined ? [] : [...(options.regressionSeeds ?? [])];
  let runs = 0;
  let baseSeed = explicitSeed;

  const runOnce = async (params: fc.Parameters<Ts>): Promise<fc.RunDetails<Ts>> => {
    const details = await fc.check(property, {
      ...params,
      endOnFailure: options.endOnFailure ?? false,
    });
    runs += details.numRuns;
    if (details.failed || details.interrupted) {
      const report = fc.defaultReportMessage(details) ?? `Property ${options.block} failed`;
      const repro = reproLine(
        options.file,
        options.block,
        details.seed,
        details.counterexamplePath,
      );
      throw new Error(`${report}\n${repro}`, { cause: details.errorInstance });
    }
    return details;
  };

  try {
    const main = await runOnce({
      numRuns: explicitPath !== undefined ? 1 : numRuns,
      ...(explicitSeed !== undefined ? { seed: explicitSeed } : {}),
      ...(explicitPath !== undefined ? { path: explicitPath } : {}),
    });
    baseSeed = main.seed;
    for (const seed of regressionSeeds) {
      await runOnce({ numRuns: 1, seed });
    }
    return { runs, seed: main.seed, regressionSeeds };
  } finally {
    recordFaultSummary({
      block: options.block,
      file: options.file,
      runs,
      ...(baseSeed !== undefined ? { seed: baseSeed } : {}),
      regressionSeeds,
      ...(options.tally ?? {}),
    });
  }
}

/** What a block's property bodies checked, summed over its runs. */
export interface FaultTally {
  /** Strokes the oracle compared against the script model (or the test's own expectation). */
  checkedStrokes: number;
  /** Strokes found lost, changed, or not kept after a purge. */
  lostStrokes: number;
  /** Runs whose devices did not end in the same state; absent for a block with one device. */
  convergenceFailures?: number;
  /** IndexedDB transaction faults that fired during the block's runs; absent for a block without them. */
  idbFaults?: number;
}

/** A zeroed tally; `convergence` adds the convergence counter, for blocks that sync several devices. */
export function newFaultTally(convergence: boolean): FaultTally {
  return convergence
    ? { checkedStrokes: 0, lostStrokes: 0, convergenceFailures: 0 }
    : { checkedStrokes: 0, lostStrokes: 0 };
}

/** One gate block's measured numbers, as `scripts/fault-audit.ts` reads them. */
export interface FaultSummaryEntry {
  readonly block: string;
  readonly file: string;
  readonly runs: number;
  readonly seed?: number;
  readonly regressionSeeds?: readonly number[];
  readonly checkedStrokes?: number;
  readonly lostStrokes?: number;
  readonly convergenceFailures?: number;
  /** IndexedDB transaction faults that fired during the block's runs. */
  readonly idbFaults?: number;
  /** p95 of the block's measured local commit latencies, the budget it was held to, and the healthy baseline. */
  readonly p95Ms?: number;
  readonly p95BudgetMs?: number;
  readonly baselineP95Ms?: number;
  /** Recorded audio the block lost to a crash, and the bound it was held to. */
  readonly audioLossMs?: number;
  readonly audioBoundMs?: number;
}

interface NodeFsLike {
  appendFileSync(path: string, data: string, encoding: 'utf-8'): void;
}

/**
 * Appends `entry` to the JSON-lines file `NEN_FAULT_SUMMARY` names; does nothing when it is unset. Uses
 * `process.getBuiltinModule` (Node 22.3+) because the app's TypeScript project carries no Node types.
 */
export function recordFaultSummary(entry: FaultSummaryEntry): void {
  const path = getEnv('NEN_FAULT_SUMMARY');
  if (path === undefined || path.length === 0) {
    return;
  }
  const fs = nodeProcess()?.getBuiltinModule?.('node:fs') as NodeFsLike | undefined;
  if (fs === undefined) {
    throw new Error('NEN_FAULT_SUMMARY needs process.getBuiltinModule (Node 22.3 or later)');
  }
  fs.appendFileSync(path, `${JSON.stringify(entry)}\n`, 'utf-8');
}

/** p95 of `values` (nearest rank); 0 for an empty list. */
export function p95(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[idx] ?? 0;
}
