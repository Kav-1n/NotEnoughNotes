import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Q3 Zero-Data-Loss Fault-Injection Gate runner (`npm run test:faults`, `Q3.md` §5).
 *
 * Runs the composed storage (`D1`–`D11`), sync (`S1`–`S10`), and audio/backup suites at `NEN_FC_RUNS=1000` (or
 * `--runs N`) under one base seed (`--seed S` or `NEN_FC_SEED`; without either it picks one and prints it, so every
 * run can be replayed). Every gate block appends its measured numbers to a JSON-lines summary
 * (`src/test/faults/fcConfig.ts`, `recordFaultSummary`); this script reads that file, prints each block, and fails
 * when a block is missing, made fewer runs than asked, left out a measurement, checked no stroke, lost a stroke,
 * failed to converge, broke its latency budget, or lost more audio than its bound. The last line prints only what
 * the blocks measured.
 */

/** One block's line in the summary; mirrors `FaultSummaryEntry` in `src/test/faults/fcConfig.ts`. */
interface FaultSummaryEntry {
  readonly block: string;
  readonly file: string;
  readonly runs: number;
  readonly seed?: number;
  readonly regressionSeeds?: readonly number[];
  readonly checkedStrokes?: number;
  readonly lostStrokes?: number;
  readonly convergenceFailures?: number;
  readonly idbFaults?: number;
  readonly p95Ms?: number;
  readonly p95BudgetMs?: number;
  readonly baselineP95Ms?: number;
  readonly audioLossMs?: number;
  readonly audioBoundMs?: number;
}

const SUMMARY_PATH = resolve('test-results', 'q3-fault-summary.jsonl');
const FAULT_FILES = [
  'src/test/faults/invariants-d.test.ts',
  'src/test/faults/invariants-s.test.ts',
  'src/test/faults/audio-and-archives.test.ts',
];

function parseArgs(argv: readonly string[]): { runs: number; seed: number } {
  let runs = Number.parseInt(process.env.NEN_FC_RUNS ?? '1000', 10);
  if (!Number.isFinite(runs) || runs <= 0) {
    runs = 1000;
  }
  let seed = Number.parseInt(process.env.NEN_FC_SEED ?? '', 10);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--runs' && next !== undefined) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        runs = parsed;
      }
      i += 1;
    } else if (arg === '--seed' && next !== undefined) {
      seed = Number.parseInt(next, 10);
      i += 1;
    }
  }
  if (!Number.isFinite(seed)) {
    seed = Math.floor(Math.random() * 0x7fffffff);
  }
  return { runs, seed };
}

/** What each gate block must report: the runs it makes, and the measurements its summary entry carries. */
interface BlockRequirement {
  readonly runs: number;
  readonly measures: readonly (keyof FaultSummaryEntry)[];
}

/** S5 repeats `s5Runs()` in `invariants-s.test.ts`; S1 and B8 are single cases. */
function blockRequirements(runs: number): ReadonlyMap<string, BlockRequirement> {
  return new Map<string, BlockRequirement>([
    [
      'S10',
      { runs, measures: ['checkedStrokes', 'lostStrokes', 'convergenceFailures', 'idbFaults'] },
    ],
    ['D6', { runs, measures: ['checkedStrokes', 'lostStrokes'] }],
    ['S5', { runs: Math.max(4, Math.ceil(runs / 10)), measures: [] }],
    ['S1', { runs: 1, measures: ['p95Ms', 'p95BudgetMs', 'baselineP95Ms'] }],
    ['B8', { runs: 1, measures: ['audioLossMs', 'audioBoundMs'] }],
  ]);
}

function readSummary(): FaultSummaryEntry[] {
  let text: string;
  try {
    text = readFileSync(SUMMARY_PATH, 'utf-8');
  } catch {
    return [];
  }
  return text
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as FaultSummaryEntry);
}

/** Sums a block's counters over its lines (a block normally writes one); keeps the worst latency and audio loss. */
function mergeBlock(entries: readonly FaultSummaryEntry[]): FaultSummaryEntry {
  const first = entries[0];
  if (first === undefined) {
    throw new Error('mergeBlock: no entries');
  }
  const sum = (pick: (e: FaultSummaryEntry) => number | undefined): number | undefined => {
    const values = entries.map(pick).filter((v): v is number => v !== undefined);
    return values.length === 0 ? undefined : values.reduce((a, b) => a + b, 0);
  };
  const max = (pick: (e: FaultSummaryEntry) => number | undefined): number | undefined => {
    const values = entries.map(pick).filter((v): v is number => v !== undefined);
    return values.length === 0 ? undefined : Math.max(...values);
  };
  const min = (pick: (e: FaultSummaryEntry) => number | undefined): number | undefined => {
    const values = entries.map(pick).filter((v): v is number => v !== undefined);
    return values.length === 0 ? undefined : Math.min(...values);
  };
  const merged: Record<string, unknown> = {
    block: first.block,
    file: first.file,
    runs: sum((e) => e.runs) ?? 0,
    seed: first.seed,
    regressionSeeds: first.regressionSeeds,
    checkedStrokes: sum((e) => e.checkedStrokes),
    lostStrokes: sum((e) => e.lostStrokes),
    convergenceFailures: sum((e) => e.convergenceFailures),
    idbFaults: sum((e) => e.idbFaults),
    p95Ms: max((e) => e.p95Ms),
    p95BudgetMs: min((e) => e.p95BudgetMs),
    baselineP95Ms: max((e) => e.baselineP95Ms),
    audioLossMs: max((e) => e.audioLossMs),
    audioBoundMs: min((e) => e.audioBoundMs),
  };
  // Drop the counters no line of this block reported, so `describeBlock` prints only measured numbers.
  return Object.fromEntries(
    Object.entries(merged).filter(([, value]) => value !== undefined),
  ) as unknown as FaultSummaryEntry;
}

function ms(value: number): string {
  return `${value.toFixed(1)} ms`;
}

function describeBlock(entry: FaultSummaryEntry): string {
  const parts = [`${entry.block}: ${String(entry.runs)} runs`];
  if (entry.seed !== undefined) {
    parts.push(`seed ${String(entry.seed)}`);
  }
  if (entry.regressionSeeds !== undefined && entry.regressionSeeds.length > 0) {
    parts.push(`regression seeds ${entry.regressionSeeds.join(',')}`);
  }
  if (entry.checkedStrokes !== undefined) {
    parts.push(
      `${String(entry.lostStrokes ?? 0)} of ${String(entry.checkedStrokes)} checked strokes lost`,
    );
  }
  if (entry.convergenceFailures !== undefined) {
    parts.push(`${String(entry.convergenceFailures)} convergence failures`);
  }
  if (entry.idbFaults !== undefined) {
    parts.push(`${String(entry.idbFaults)} IndexedDB faults fired`);
  }
  if (entry.p95Ms !== undefined) {
    parts.push(
      `commit p95 ${ms(entry.p95Ms)} (budget ${ms(entry.p95BudgetMs ?? Number.NaN)}, healthy baseline ${ms(entry.baselineP95Ms ?? Number.NaN)})`,
    );
  }
  if (entry.audioLossMs !== undefined) {
    parts.push(
      `audio lost ${ms(entry.audioLossMs)} (bound ${ms(entry.audioBoundMs ?? Number.NaN)})`,
    );
  }
  return parts.join(', ');
}

/** Every reason the summary fails the gate; empty when it passes. */
function gateProblems(
  blocks: ReadonlyMap<string, FaultSummaryEntry>,
  required: ReadonlyMap<string, BlockRequirement>,
): string[] {
  const problems: string[] = [];
  for (const [block, { runs, measures }] of required) {
    const entry = blocks.get(block);
    if (entry === undefined) {
      problems.push(`${block}: no summary entry (the block did not run or did not finish)`);
      continue;
    }
    if (entry.runs < runs) {
      problems.push(`${block}: ${String(entry.runs)} runs, fewer than ${String(runs)}`);
    }
    for (const measure of measures) {
      if (entry[measure] === undefined) {
        problems.push(`${block}: the summary entry has no ${measure}`);
      }
    }
    if (entry.checkedStrokes === 0) {
      problems.push(`${block}: checked no strokes`);
    }
    if (measures.includes('idbFaults') && entry.idbFaults === 0) {
      problems.push(`${block}: no IndexedDB fault fired`);
    }
  }
  for (const entry of blocks.values()) {
    if ((entry.lostStrokes ?? 0) > 0) {
      problems.push(`${entry.block}: ${String(entry.lostStrokes)} lost strokes`);
    }
    if ((entry.convergenceFailures ?? 0) > 0) {
      problems.push(`${entry.block}: ${String(entry.convergenceFailures)} convergence failures`);
    }
    if (entry.p95Ms !== undefined && !(entry.p95Ms <= (entry.p95BudgetMs ?? Number.NaN))) {
      problems.push(`${entry.block}: commit p95 ${ms(entry.p95Ms)} over its budget`);
    }
    if (
      entry.audioLossMs !== undefined &&
      !(entry.audioLossMs <= (entry.audioBoundMs ?? Number.NaN))
    ) {
      problems.push(`${entry.block}: lost ${ms(entry.audioLossMs)} of audio, over its bound`);
    }
  }
  return problems;
}

const { runs, seed } = parseArgs(process.argv.slice(2));
mkdirSync(resolve('test-results'), { recursive: true });
writeFileSync(SUMMARY_PATH, '', 'utf-8');
const env: NodeJS.ProcessEnv = {
  ...process.env,
  NEN_FC_RUNS: String(runs),
  NEN_FC_SEED: String(seed),
  NEN_FAULT_SUMMARY: SUMMARY_PATH,
};

console.log(
  `[Q3 fault-audit] Zero-Data-Loss gate: NEN_FC_RUNS=${String(runs)} NEN_FC_SEED=${String(seed)} (replay: npm run test:faults -- --runs ${String(runs)} --seed ${String(seed)})`,
);
const t0 = Date.now();
const res = spawnSync(
  'npx',
  [
    'vitest',
    'run',
    ...FAULT_FILES,
    '--maxWorkers=1',
    ...(runs > 25 ? ['--testTimeout=1800000'] : []),
  ],
  { stdio: 'inherit', env },
);
const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

const byBlock = new Map<string, FaultSummaryEntry[]>();
for (const entry of readSummary()) {
  byBlock.set(entry.block, [...(byBlock.get(entry.block) ?? []), entry]);
}
const blocks = new Map([...byBlock].map(([block, entries]) => [block, mergeBlock(entries)]));
console.log(`[Q3 fault-audit] Summary (${SUMMARY_PATH}):`);
for (const entry of blocks.values()) {
  console.log(`[Q3 fault-audit]   ${describeBlock(entry)}`);
}

const problems = gateProblems(blocks, blockRequirements(runs));
if (res.status !== 0) {
  problems.unshift(`vitest exited with ${String(res.status ?? res.signal ?? 'no status')}`);
}
if (problems.length > 0) {
  for (const problem of problems) {
    console.error(`[Q3 fault-audit]   FAIL ${problem}`);
  }
  console.error(`[Q3 fault-audit] FAILED after ${elapsedSec}s (base seed ${String(seed)})`);
  process.exit(res.status !== null && res.status !== 0 ? res.status : 1);
}

const strokeBlocks = [...blocks.values()].filter((e) => e.checkedStrokes !== undefined);
const checked = strokeBlocks.reduce((total, e) => total + (e.checkedStrokes ?? 0), 0);
const lost = strokeBlocks.reduce((total, e) => total + (e.lostStrokes ?? 0), 0);
const convergenceRuns = [...blocks.values()]
  .filter((e) => e.convergenceFailures !== undefined)
  .reduce((total, e) => total + e.runs, 0);
const convergenceFailures = [...blocks.values()].reduce(
  (total, e) => total + (e.convergenceFailures ?? 0),
  0,
);
const s1 = blocks.get('S1');
const b8 = blocks.get('B8');
console.log(
  [
    `[Q3 fault-audit] PASSED in ${elapsedSec}s (base seed ${String(seed)})`,
    `${String(lost)} of ${String(checked)} checked strokes lost (${strokeBlocks.map((e) => `${e.block} ${String(e.runs)} runs`).join(', ')})`,
    `${String(convergenceFailures)} of ${String(convergenceRuns)} runs failed to converge`,
    `S1 commit p95 ${ms(s1?.p95Ms ?? Number.NaN)} (budget ${ms(s1?.p95BudgetMs ?? Number.NaN)})`,
    `B8 audio lost ${ms(b8?.audioLossMs ?? Number.NaN)} (bound ${ms(b8?.audioBoundMs ?? Number.NaN)})`,
  ].join('; '),
);
