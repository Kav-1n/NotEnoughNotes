import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NPM_CLI = path.join(
  path.dirname(process.execPath),
  'node_modules',
  'npm',
  'bin',
  'npm-cli.js',
);

interface CiStage {
  readonly number: number;
  readonly id: string;
  readonly label: string;
  readonly scripts: readonly string[];
}

/**
 * The nine mandatory quality-gate stages in exact ADR-0007 §7 order.
 */
const STAGES: readonly CiStage[] = [
  { number: 1, id: 'format:check', label: 'Prettier format check', scripts: ['format:check'] },
  { number: 2, id: 'lint', label: 'ESLint (max warnings 0 + boundaries)', scripts: ['lint'] },
  { number: 3, id: 'typecheck', label: 'TypeScript (4 isolated projects)', scripts: ['typecheck'] },
  {
    number: 4,
    id: 'tokens:check',
    label: 'Design tokens & WCAG contrast audit',
    scripts: ['tokens:check'],
  },
  {
    number: 5,
    id: 'test:coverage',
    label: 'Vitest unit tests & coverage thresholds',
    scripts: ['test:coverage'],
  },
  {
    number: 6,
    id: 'build',
    label: 'Production build, dist hygiene & bundle budgets',
    scripts: ['build', 'check:dist', 'check:bundle'],
  },
  {
    number: 7,
    id: 'e2e',
    label: 'E2E build & Playwright (8 WebKit/Chromium projects)',
    scripts: ['build:e2e', 'e2e'],
  },
  {
    number: 8,
    id: 'check:deps',
    label: 'Licences, singletons & exclusions',
    scripts: ['check:deps'],
  },
  { number: 9, id: 'audit', label: 'Security vulnerability audit', scripts: ['audit'] },
];

function parseStartIndex(argv: readonly string[]): { startIndex: number; fromRaw: string | null } {
  const fromIdx = argv.indexOf('--from');
  if (fromIdx === -1) {
    return { startIndex: 0, fromRaw: null };
  }
  const value = argv[fromIdx + 1];
  if (!value) {
    throw new Error('Missing stage name or number after `--from`.');
  }
  const found = STAGES.findIndex(
    (s) => s.id === value || String(s.number) === value || s.scripts.includes(value),
  );
  if (found === -1) {
    const valid = STAGES.map((s) => `${String(s.number)}:${s.id}`).join(', ');
    throw new Error(`Unknown stage "${value}" for \`--from\`. Valid stages: ${valid}`);
  }
  return { startIndex: found, fromRaw: value };
}

interface StageOutcome {
  readonly stage: CiStage;
  readonly status: 'PASS' | 'FAIL' | 'SKIP';
  readonly durationMs: number;
}

function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

function printSummary(
  outcomes: readonly StageOutcome[],
  totalMs: number,
  isPartial: boolean,
): void {
  const sep = '='.repeat(82);
  process.stdout.write(`\n${sep}\n`);
  process.stdout.write(
    `NotEnoughNotes CI Summary${isPartial ? ' (PARTIAL --from run; full run required for merge)' : ''}\n`,
  );
  process.stdout.write(`${sep}\n`);
  for (const item of outcomes) {
    const num = `[${String(item.stage.number)}/9]`;
    const id = item.stage.id.padEnd(14, ' ');
    const st = item.status.padEnd(6, ' ');
    const dur =
      item.status === 'SKIP' ? '   -   ' : formatSeconds(item.durationMs).padStart(7, ' ');
    process.stdout.write(`  ${num} ${id} ${st} ${dur}  ${item.stage.label}\n`);
  }
  process.stdout.write(`${'-'.repeat(82)}\n`);
  const failed = outcomes.find((o) => o.status === 'FAIL');
  const overall = failed
    ? `FAILED at stage ${String(failed.stage.number)} (${failed.stage.id})`
    : 'ALL STAGES PASSED';
  process.stdout.write(`  Result: ${overall} · Total duration: ${formatSeconds(totalMs)}\n`);
  process.stdout.write(`${sep}\n`);
}

function main(): void {
  const { startIndex, fromRaw } = parseStartIndex(process.argv.slice(2));
  const outcomes: StageOutcome[] = [];
  const overallStart = performance.now();

  for (const [i, stage] of STAGES.entries()) {
    if (i < startIndex) {
      outcomes.push({ stage, status: 'SKIP', durationMs: 0 });
      continue;
    }

    process.stdout.write(`\n>>> [${String(stage.number)}/9] ${stage.id} — ${stage.label}\n`);
    const stageStart = performance.now();
    let failed = false;

    for (const scriptName of stage.scripts) {
      const res = spawnSync(process.execPath, [NPM_CLI, 'run', scriptName], {
        cwd: ROOT_DIR,
        stdio: 'inherit',
      });
      if (res.status !== 0) {
        failed = true;
        break;
      }
    }

    const durationMs = performance.now() - stageStart;
    if (failed) {
      outcomes.push({ stage, status: 'FAIL', durationMs });
      printSummary(outcomes, performance.now() - overallStart, fromRaw !== null);
      process.exit(1);
    }

    process.stdout.write(
      `<<< [${String(stage.number)}/9] ${stage.id} passed in ${formatSeconds(durationMs)}\n`,
    );
    outcomes.push({ stage, status: 'PASS', durationMs });
  }

  printSummary(outcomes, performance.now() - overallStart, fromRaw !== null);
}

main();
