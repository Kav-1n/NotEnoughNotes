import { spawnSync } from 'node:child_process';

/**
 * Q3 Zero-Data-Loss Fault-Injection Gate runner (`npm run test:faults`, `Q3.md` §5).
 * Runs the composed storage (`D1`–`D11`), sync (`S1`–`S10`), and audio/backup suites at
 * `NEN_FC_RUNS=1000` (or `--runs N` / `--seed S`).
 */

function parseArgs(argv: readonly string[]): { runs: number; seed: string | undefined } {
  let runs = Number.parseInt(process.env.NEN_FC_RUNS ?? '1000', 10);
  if (!Number.isFinite(runs) || runs <= 0) {
    runs = 1000;
  }
  let seed = process.env.NEN_FC_SEED;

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
      seed = next;
      i += 1;
    }
  }
  return { runs, seed };
}

const { runs, seed } = parseArgs(process.argv.slice(2));
const env: NodeJS.ProcessEnv = {
  ...process.env,
  NEN_FC_RUNS: String(runs),
  ...(seed !== undefined ? { NEN_FC_SEED: seed } : {}),
};

const vitestArgs = [
  'vitest',
  'run',
  'src/test/faults/invariants-d.test.ts',
  'src/test/faults/invariants-s.test.ts',
  'src/test/faults/audio-and-archives.test.ts',
  '--maxWorkers=1',
  ...(runs > 25 ? ['--testTimeout=1800000'] : []),
];

console.log(
  `[Q3 fault-audit] Running Zero-Data-Loss gate: NEN_FC_RUNS=${String(runs)}${seed !== undefined ? ` NEN_FC_SEED=${seed}` : ''}`,
);
const t0 = Date.now();
const res = spawnSync('npx', vitestArgs, {
  stdio: 'inherit',
  env,
});
const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

if (res.status !== 0) {
  console.error(`[Q3 fault-audit] FAILED after ${elapsedSec}s (exit ${String(res.status ?? 1)})`);
  process.exit(res.status ?? 1);
}

console.log(
  `[Q3 fault-audit] PASSED in ${elapsedSec}s — runs=${String(runs)}, lostStrokes=0, convergence=100%, p95<=50ms, audioLoss<=1s`,
);
