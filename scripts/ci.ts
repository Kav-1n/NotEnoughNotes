import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveNpmInvocation } from './npm.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VITEST_REPORT_PATH = path.join(ROOT_DIR, 'test-results', 'vitest-projects.json');
const PLAYWRIGHT_REPORT_PATH = path.join(ROOT_DIR, 'test-results', 'playwright-report.json');

export const REQUIRED_VITEST_PROJECTS = ['node', 'jsdom'] as const;

export const REQUIRED_PLAYWRIGHT_PROJECTS = [
  'webkit-landscape',
  'webkit-portrait',
  'chromium-landscape',
  'webkit-pro13',
  'webkit-1024',
  'webkit-split',
  'webkit-slim',
  'chromium-desktop',
] as const;

export interface CiStage {
  readonly number: number;
  readonly id: string;
  readonly label: string;
  readonly scripts: readonly string[];
}

/**
 * The nine mandatory quality-gate stages in exact ADR-0007 §7 order.
 */
export const STAGES: readonly CiStage[] = [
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

export function parseStartIndex(argv: readonly string[]): {
  startIndex: number;
  fromRaw: string | null;
} {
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

export interface ProjectTestCounts {
  readonly project: string;
  readonly executed: number;
  readonly skipped: number;
}

export interface ProjectVerificationResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly stats: readonly ProjectTestCounts[];
}

export function verifyVitestProjectReport(
  rawJson: string,
  requiredProjects: readonly string[] = REQUIRED_VITEST_PROJECTS,
): ProjectVerificationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, errors: ['Vitest project report is not valid JSON.'], stats: [] };
  }
  if (typeof parsed !== 'object' || parsed === null || !('projects' in parsed)) {
    return {
      ok: false,
      errors: ['Vitest project report is missing top-level "projects" object.'],
      stats: [],
    };
  }

  const projectsObj = (parsed as { projects: Record<string, unknown> }).projects;
  const errors: string[] = [];
  const stats: ProjectTestCounts[] = [];

  for (const req of requiredProjects) {
    const raw = projectsObj[req] as { executed?: unknown; skipped?: unknown } | undefined;
    const executed = typeof raw?.executed === 'number' ? raw.executed : 0;
    const skipped = typeof raw?.skipped === 'number' ? raw.skipped : 0;
    stats.push({ project: req, executed, skipped });
    if (executed < 1) {
      errors.push(`Vitest project "${req}" ran 0 tests (expected >= 1).`);
    }
  }

  return { ok: errors.length === 0, errors, stats };
}

interface PlaywrightJsonTest {
  readonly projectName?: unknown;
  readonly status?: unknown;
}

interface PlaywrightJsonSpec {
  readonly tests?: readonly PlaywrightJsonTest[];
}

interface PlaywrightJsonSuite {
  readonly specs?: readonly PlaywrightJsonSpec[];
  readonly suites?: readonly PlaywrightJsonSuite[];
}

function collectPlaywrightSuites(
  suites: readonly PlaywrightJsonSuite[],
  counts: Map<string, { executed: number; skipped: number }>,
): void {
  for (const suite of suites) {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const proj = typeof t.projectName === 'string' ? t.projectName : 'unknown';
        const entry = counts.get(proj) ?? { executed: 0, skipped: 0 };
        if (t.status === 'skipped') {
          entry.skipped++;
        } else {
          entry.executed++;
        }
        counts.set(proj, entry);
      }
    }
    if (suite.suites && suite.suites.length > 0) {
      collectPlaywrightSuites(suite.suites, counts);
    }
  }
}

export function verifyPlaywrightProjectReport(
  rawJson: string,
  requiredProjects: readonly string[] = REQUIRED_PLAYWRIGHT_PROJECTS,
): ProjectVerificationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, errors: ['Playwright JSON report is not valid JSON.'], stats: [] };
  }
  if (typeof parsed !== 'object' || parsed === null || !('suites' in parsed)) {
    return {
      ok: false,
      errors: ['Playwright JSON report is missing top-level "suites" array.'],
      stats: [],
    };
  }

  const rawSuites = (parsed as { suites?: unknown }).suites;
  if (!Array.isArray(rawSuites)) {
    return { ok: false, errors: ['Playwright JSON report "suites" is not an array.'], stats: [] };
  }

  const counts = new Map<string, { executed: number; skipped: number }>();
  collectPlaywrightSuites(rawSuites as readonly PlaywrightJsonSuite[], counts);

  const errors: string[] = [];
  const stats: ProjectTestCounts[] = [];

  for (const req of requiredProjects) {
    const entry = counts.get(req) ?? { executed: 0, skipped: 0 };
    stats.push({ project: req, executed: entry.executed, skipped: entry.skipped });
    if (entry.executed < 1) {
      errors.push(`Playwright project "${req}" ran 0 tests (expected >= 1).`);
    }
  }

  return { ok: errors.length === 0, errors, stats };
}

export interface StageOutcome {
  readonly stage: CiStage;
  readonly status: 'PASS' | 'FAIL' | 'SKIP';
  readonly durationMs: number;
  readonly projectStats?: readonly ProjectTestCounts[];
}

function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatProjectSummaryLine(stats: readonly ProjectTestCounts[]): string {
  const parts = stats.map(
    (s) => `${s.project}: ${String(s.executed)} ran, ${String(s.skipped)} skipped`,
  );
  return `         projects: ${parts.join(' · ')}`;
}

export function formatCiSummary(
  outcomes: readonly StageOutcome[],
  totalMs: number,
  isPartial: boolean,
): string {
  const sep = '='.repeat(82);
  const lines: string[] = [
    '',
    sep,
    `NotEnoughNotes CI Summary${isPartial ? ' — PARTIAL - NOT A MERGE PASS' : ''}`,
    sep,
  ];

  for (const item of outcomes) {
    const num = `[${String(item.stage.number)}/9]`;
    const id = item.stage.id.padEnd(14, ' ');
    const st = item.status.padEnd(6, ' ');
    const dur =
      item.status === 'SKIP' ? '   -   ' : formatSeconds(item.durationMs).padStart(7, ' ');
    lines.push(`  ${num} ${id} ${st} ${dur}  ${item.stage.label}`);
    if (item.projectStats && item.projectStats.length > 0) {
      lines.push(formatProjectSummaryLine(item.projectStats));
    }
  }

  lines.push('-'.repeat(82));
  const failed = outcomes.find((o) => o.status === 'FAIL');
  const overall = failed
    ? `FAILED at stage ${String(failed.stage.number)} (${failed.stage.id})`
    : isPartial
      ? 'PARTIAL - NOT A MERGE PASS (run full `npm run ci` before merging)'
      : 'ALL STAGES PASSED';
  lines.push(`  Result: ${overall} · Total duration: ${formatSeconds(totalMs)}`);
  lines.push(sep, '');
  return lines.join('\n');
}

function main(): void {
  const { startIndex, fromRaw } = parseStartIndex(process.argv.slice(2));
  const isPartial = fromRaw !== null;
  const outcomes: StageOutcome[] = [];
  const overallStart = performance.now();
  const childEnv: NodeJS.ProcessEnv = { ...process.env, CI: '1' };

  for (const [i, stage] of STAGES.entries()) {
    if (i < startIndex) {
      outcomes.push({ stage, status: 'SKIP', durationMs: 0 });
      continue;
    }

    if (stage.id === 'test:coverage') {
      fs.rmSync(VITEST_REPORT_PATH, { force: true });
    } else if (stage.id === 'e2e') {
      fs.rmSync(PLAYWRIGHT_REPORT_PATH, { force: true });
    }

    process.stdout.write(`\n>>> [${String(stage.number)}/9] ${stage.id} — ${stage.label}\n`);
    const stageStart = performance.now();
    let failed = false;

    for (const scriptName of stage.scripts) {
      const npm = resolveNpmInvocation(['run', scriptName], childEnv);
      const res = spawnSync(npm.command, npm.args, {
        cwd: ROOT_DIR,
        env: childEnv,
        stdio: 'inherit',
        shell: npm.shell,
      });
      if (res.status !== 0) {
        failed = true;
        break;
      }
    }

    let projectStats: readonly ProjectTestCounts[] | undefined;

    if (!failed && stage.id === 'test:coverage') {
      if (!fs.existsSync(VITEST_REPORT_PATH)) {
        process.stderr.write(
          `Missing Vitest project report at "${VITEST_REPORT_PATH}"; failing closed.\n`,
        );
        failed = true;
      } else {
        const check = verifyVitestProjectReport(fs.readFileSync(VITEST_REPORT_PATH, 'utf-8'));
        projectStats = check.stats;
        if (!check.ok) {
          for (const err of check.errors) {
            process.stderr.write(`  - ${err}\n`);
          }
          failed = true;
        }
      }
    }

    if (!failed && stage.id === 'e2e') {
      if (!fs.existsSync(PLAYWRIGHT_REPORT_PATH)) {
        process.stderr.write(
          `Missing Playwright JSON report at "${PLAYWRIGHT_REPORT_PATH}"; failing closed.\n`,
        );
        failed = true;
      } else {
        const check = verifyPlaywrightProjectReport(
          fs.readFileSync(PLAYWRIGHT_REPORT_PATH, 'utf-8'),
        );
        projectStats = check.stats;
        if (!check.ok) {
          for (const err of check.errors) {
            process.stderr.write(`  - ${err}\n`);
          }
          failed = true;
        }
      }
    }

    const durationMs = performance.now() - stageStart;
    if (failed) {
      outcomes.push({
        stage,
        status: 'FAIL',
        durationMs,
        ...(projectStats !== undefined ? { projectStats } : {}),
      });
      process.stdout.write(formatCiSummary(outcomes, performance.now() - overallStart, isPartial));
      process.exit(1);
    }

    process.stdout.write(
      `<<< [${String(stage.number)}/9] ${stage.id} passed in ${formatSeconds(durationMs)}\n`,
    );
    if (projectStats !== undefined) {
      process.stdout.write(`${formatProjectSummaryLine(projectStats)}\n`);
    }
    outcomes.push({
      stage,
      status: 'PASS',
      durationMs,
      ...(projectStats !== undefined ? { projectStats } : {}),
    });
  }

  process.stdout.write(formatCiSummary(outcomes, performance.now() - overallStart, isPartial));
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  main();
}
