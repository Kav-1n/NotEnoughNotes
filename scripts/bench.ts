/**
 * `npm run bench` (Q1, ADR-0007 §9): the PRD §10 Ink & Perf benchmarks, in two groups.
 *
 * 1. `vitest bench --run --project "node*"`: Vitest 5 names the bench projects `node (bench)` and `jsdom (bench)`, so the
 *    glob runs the node one. `NEN_BENCH_PAGES` defaults to 1000 here: `src/test/bench/search.bench.ts` times every
 *    keystroke on the 10,000-page corpus, so B10's `core.bench.ts` runs its 1,000-page case only.
 * 2. `playwright test --project=perf-chromium --workers=1` (and `--project=perf-webkit` with `--webkit`), with
 *    `NEN_PERF=1` so the `@perf` projects exist. It serves the current `dist-e2e` (`npm run build:e2e` first).
 *
 * Every bench appends its rows (`src/test/bench/rows.ts`) to one JSON-lines file (`NEN_BENCH_OUT`). This script adds the
 * machine block, each group's load averages (1, 5 and 15 minutes, at its start and end) and calibration time, the
 * p50/calibration ratio of every millisecond row and a `not measured` row for any PRD id no bench recorded, then writes
 * `docs/perf/bench-baseline.json` (under 32 KB).
 *
 * Only a queued run writes the baseline: one with the shared server queue (`heavy.sh`, which `ci-slot.sh` joins) among
 * its ancestors, or `NEN_BENCH_WRITE=1` (`NEN_BENCH_WRITE=0` never writes). Any other run is a dev run: it logs
 * `/proc/loadavg` and writes its JSON to the temp folder. Run it through the queue:
 *
 *   /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5895 -r "$PWD" -c 'timeout 1800 npm run bench'
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  BENCH_SEED,
  MIN_SAMPLES,
  MIN_WARMUPS,
  ROW_IDS,
  calibrate,
  round,
  type BenchRow,
  type LoadCell,
  type RowId,
  type RowUnit,
} from '../src/test/bench/rows.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE_PATH = path.join(ROOT_DIR, 'docs', 'perf', 'bench-baseline.json');
export const BASELINE_SCHEMA = 1;
/** The committed JSON stays under 32 KB (Q1 §2). */
export const BASELINE_MAX_BYTES = 32 * 1024;

export const GROUP_IDS = ['vitest', 'playwright'] as const;
export type GroupId = (typeof GROUP_IDS)[number];

/** The group a PRD id's `not measured` row joins when no bench recorded it. */
export const ROW_GROUP: Readonly<Record<RowId, GroupId>> = {
  'P-WET': 'playwright',
  'P-MOVE': 'vitest',
  'P-PAN': 'playwright',
  'P-COMMIT': 'vitest',
  'P-XFORM': 'vitest',
  'P-OPEN': 'playwright',
  'P-COLD': 'playwright',
  'P-PDF': 'vitest',
  'P-MEM': 'playwright',
  'P-SRCH': 'vitest',
  'P-HWR': 'playwright',
  'P-AUD': 'vitest',
};

const UNITS: readonly RowUnit[] = ['ms', 'fps', 'MB', 'KB', 'B', 'count', 'ratio'];

export interface Machine {
  readonly cpuModel: string;
  readonly vcpus: number;
  readonly totalMemGB: number;
  readonly gitSha: string;
  /** Tracked files differed from `gitSha` when the run started. */
  readonly gitDirty: boolean;
  readonly node: string;
  readonly vitest: string;
  readonly playwright: string;
  readonly browsers: Readonly<Record<string, string>>;
  readonly startedAt: string;
  /** `queued, nice 10` for the queued run; `dev, nice 0` otherwise. */
  readonly mode: string;
}

export interface LoadAverages {
  readonly start: readonly number[];
  readonly end: readonly number[];
}

/** A row as stored: the bench row without its `source` (the group says it), plus `ratio` = p50 / calibrationMs. */
export type BaselineRow = Omit<BenchRow, 'source'> & { readonly ratio?: number | null };

export interface BaselineGroup {
  readonly id: GroupId;
  readonly command: string;
  readonly exitCode: number | null;
  readonly durationS: number;
  readonly loadavg: LoadAverages;
  /** Median ms of `calibrationWorkload` in this script's process just before the group ran. */
  readonly calibrationMs: number;
  readonly rows: readonly BaselineRow[];
}

export interface Baseline {
  readonly schema: number;
  readonly seed: string;
  readonly machine: Machine;
  /** Fields dropped from every row to stay under 32 KB (normally empty). */
  readonly compacted: readonly string[];
  readonly groups: readonly BaselineGroup[];
}

export type GroupRun = Omit<BaselineGroup, 'rows'>;

export interface BenchArgs {
  readonly webkit: boolean;
}

export function parseArgs(argv: readonly string[]): BenchArgs {
  for (const arg of argv) {
    if (arg !== '--webkit')
      throw new Error(`Unknown argument "${arg}". Usage: npm run bench [-- --webkit]`);
  }
  return { webkit: argv.includes('--webkit') };
}

/** The parent pid in a `/proc/<pid>/stat` line (the command name may hold spaces and parentheses). */
export function parseStatPpid(stat: string): number | null {
  const close = stat.lastIndexOf(')');
  if (close === -1) return null;
  const fields = stat
    .slice(close + 1)
    .trim()
    .split(/\s+/);
  const ppid = Number(fields[1]);
  return Number.isInteger(ppid) && ppid >= 0 ? ppid : null;
}

export interface ProcReader {
  stat(pid: number): string | null;
  cmdline(pid: number): string | null;
}

const procReader: ProcReader = {
  stat: (pid) => readOrNull(`/proc/${String(pid)}/stat`),
  cmdline: (pid) => readOrNull(`/proc/${String(pid)}/cmdline`)?.replaceAll('\0', ' ') ?? null,
};

function readOrNull(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** True when an ancestor of `pid` runs the shared server queue (`heavy.sh`). */
export function hasQueueAncestor(pid: number, proc: ProcReader = procReader): boolean {
  let current = pid;
  for (let depth = 0; current > 1 && depth < 64; depth++) {
    const stat = proc.stat(current);
    if (stat === null) return false;
    const parent = parseStatPpid(stat);
    if (parent === null || parent <= 1) return false;
    if (proc.cmdline(parent)?.includes('heavy.sh') === true) return true;
    current = parent;
  }
  return false;
}

/** Whether this run writes `docs/perf/bench-baseline.json`. */
export function shouldWriteBaseline(env: NodeJS.ProcessEnv, queued: boolean): boolean {
  if (env.NEN_BENCH_WRITE === '1') return true;
  if (env.NEN_BENCH_WRITE === '0') return false;
  return queued;
}

/** Parses the JSON lines the benches appended; malformed lines are reported, not fatal. */
export function parseRows(text: string): { rows: BenchRow[]; bad: number } {
  const rows: BenchRow[] = [];
  let bad = 0;
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    try {
      const row = JSON.parse(line) as Partial<BenchRow> | null;
      if (row !== null && (ROW_IDS as readonly unknown[]).includes(row.id))
        rows.push(row as BenchRow);
      else bad++;
    } catch {
      bad++;
    }
  }
  return { rows, bad };
}

function roundLoad(load: LoadCell | null): LoadCell | null {
  if (load === null) return null;
  return {
    start: Math.round(load.start * 100) / 100,
    end: Math.round(load.end * 100) / 100,
    cpus: load.cpus,
  };
}

function toBaselineRow(row: BenchRow, calibrationMs: number): BaselineRow {
  const { source: _source, ...rest } = row;
  const ratio =
    row.unit === 'ms' && row.p50 !== null && calibrationMs > 0
      ? Math.round((row.p50 / calibrationMs) * 1000) / 1000
      : null;
  return { ...rest, load: roundLoad(row.load), ratio };
}

/** The `not measured` row of a PRD id no bench recorded (its bench failed, was skipped or does not exist). */
export function missingRow(id: RowId): BaselineRow {
  return {
    id,
    metric: 'missing',
    name: `${id}: no bench recorded a row in this run`,
    unit: 'ms',
    p50: null,
    p95: null,
    n: 0,
    warmups: 0,
    target: 'see PRD §10',
    pass: null,
    labels: [],
    load: null,
    status: 'not measured',
    reason: 'no row reached NEN_BENCH_OUT (the bench failed or was skipped); see the run log',
  };
}

/** Assembles the baseline: rows by group, ratios, and a `not measured` row for every PRD id no bench recorded. */
export function buildBaseline(
  machine: Machine,
  runs: readonly GroupRun[],
  rows: readonly BenchRow[],
): Baseline {
  const byGroup = new Map<GroupId, BaselineRow[]>(runs.map((run) => [run.id, []]));
  const calibration = new Map<GroupId, number>(runs.map((run) => [run.id, run.calibrationMs]));
  for (const row of rows) {
    const group = row.source === 'playwright' ? 'playwright' : 'vitest';
    byGroup.get(group)?.push(toBaselineRow(row, calibration.get(group) ?? 0));
  }
  const seen = new Set(rows.map((row) => row.id));
  for (const id of ROW_IDS) {
    if (seen.has(id)) continue;
    const group = byGroup.has(ROW_GROUP[id]) ? ROW_GROUP[id] : runs[0]?.id;
    if (group !== undefined) byGroup.get(group)?.push(missingRow(id));
  }
  const order = (row: BaselineRow): number => ROW_IDS.indexOf(row.id);
  return {
    schema: BASELINE_SCHEMA,
    seed: `0x${BENCH_SEED.toString(16)}`,
    machine,
    compacted: [],
    groups: runs.map((run) => ({
      ...run,
      // A stable sort: rows of one id keep the order their bench recorded them in.
      rows: [...(byGroup.get(run.id) ?? [])].sort((a, b) => order(a) - order(b)),
    })),
  };
}

/** Pretty JSON with one line per row, so diffs of a re-run read row by row. */
export function serializeBaseline(baseline: Baseline): string {
  const flat: BaselineRow[] = [];
  const text = JSON.stringify(
    baseline,
    (key, value: unknown) =>
      key === 'rows' && Array.isArray(value)
        ? (value as BaselineRow[]).map((row) => `@@row${String(flat.push(row) - 1)}@@`)
        : value,
    2,
  );
  return `${text.replace(/"@@row(\d+)@@"/g, (_match, index: string) => JSON.stringify(flat[Number(index)]))}\n`;
}

/** Drops `extra`, then `name`, from every row until the JSON fits in 32 KB. */
export function fitBaseline(baseline: Baseline): { baseline: Baseline; text: string } {
  let current = baseline;
  let text = serializeBaseline(current);
  for (const field of ['extra', 'name'] as const) {
    if (Buffer.byteLength(text) < BASELINE_MAX_BYTES) break;
    current = {
      ...current,
      compacted: [...current.compacted, field],
      groups: current.groups.map((group) => ({
        ...group,
        rows: group.rows.map((row) => {
          const { [field]: _dropped, ...rest } = row;
          return rest as BaselineRow;
        }),
      })),
    };
    text = serializeBaseline(current);
  }
  return { baseline: current, text };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isTriple(value: unknown): boolean {
  return Array.isArray(value) && value.length === 3 && (value as unknown[]).every(isFiniteNumber);
}

function isLoadAverages(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as { readonly start?: unknown; readonly end?: unknown };
  return isTriple(v.start) && isTriple(v.end);
}

function rowProblems(row: Partial<BaselineRow>, where: string, queued: boolean): string[] {
  const problems: string[] = [];
  if (!(ROW_IDS as readonly unknown[]).includes(row.id))
    problems.push(`${where}: unknown id ${String(row.id)}`);
  if (typeof row.metric !== 'string' || row.metric === '') problems.push(`${where}: no metric`);
  if (!(UNITS as readonly unknown[]).includes(row.unit))
    problems.push(`${where}: bad unit ${String(row.unit)}`);
  if (typeof row.target !== 'string' || row.target === '') problems.push(`${where}: no target`);
  if (!Array.isArray(row.labels)) problems.push(`${where}: labels must be a list`);
  else if (queued && row.labels.includes('dev'))
    problems.push(`${where}: a dev number in a queued baseline`);
  if (row.status === 'measured') {
    if (!isFiniteNumber(row.p50) || !isFiniteNumber(row.p95))
      problems.push(`${where}: p50/p95 missing`);
    // A deterministic count (bytes of a seeded export) is the same every run: one sample is the measurement.
    const deterministic = Array.isArray(row.labels) && row.labels.includes('deterministic');
    const minN = deterministic ? 1 : MIN_SAMPLES;
    const minWarmups = deterministic ? 0 : MIN_WARMUPS;
    if (!isFiniteNumber(row.n) || row.n < minN) problems.push(`${where}: n < ${String(minN)}`);
    if (!isFiniteNumber(row.warmups) || row.warmups < minWarmups) {
      problems.push(`${where}: warm-ups < ${String(minWarmups)}`);
    }
    const load = row.load;
    if (
      load === null ||
      load === undefined ||
      ![load.start, load.end, load.cpus].every(isFiniteNumber)
    ) {
      problems.push(`${where}: no load cell`);
    }
    if (row.pass !== null && typeof row.pass !== 'boolean')
      problems.push(`${where}: pass must be a boolean or null`);
  } else if (row.status === 'not measured') {
    if (typeof row.reason !== 'string' || row.reason === '')
      problems.push(`${where}: not measured without a reason`);
  } else {
    problems.push(`${where}: bad status ${String(row.status)}`);
  }
  return problems;
}

/** Every schema problem of a parsed baseline (empty when valid). `text` adds the 32 KB check. */
export function validateBaseline(value: unknown, text?: string): string[] {
  const problems: string[] = [];
  const b = value as Partial<Baseline> | null;
  if (typeof b !== 'object' || b === null) return ['not an object'];
  if (b.schema !== BASELINE_SCHEMA) problems.push(`schema must be ${String(BASELINE_SCHEMA)}`);
  if (b.seed !== `0x${BENCH_SEED.toString(16)}`) problems.push('seed must be 0x5101');
  if (text !== undefined && Buffer.byteLength(text) >= BASELINE_MAX_BYTES) {
    problems.push(
      `${String(Buffer.byteLength(text))} bytes; the limit is ${String(BASELINE_MAX_BYTES)}`,
    );
  }
  const m = b.machine;
  if (typeof m !== 'object') {
    problems.push('no machine block');
  } else {
    for (const key of ['cpuModel', 'node', 'vitest', 'playwright', 'mode'] as const) {
      if (typeof m[key] !== 'string' || m[key] === '') problems.push(`machine.${key} missing`);
    }
    if (!isFiniteNumber(m.vcpus) || m.vcpus < 1) problems.push('machine.vcpus missing');
    if (!isFiniteNumber(m.totalMemGB) || m.totalMemGB <= 0)
      problems.push('machine.totalMemGB missing');
    if (typeof m.gitSha !== 'string' || !/^[0-9a-f]{7,40}$/.test(m.gitSha))
      problems.push('machine.gitSha missing');
    if (typeof m.startedAt !== 'string' || Number.isNaN(Date.parse(m.startedAt))) {
      problems.push('machine.startedAt must be an ISO time');
    }
    if (typeof m.browsers !== 'object') problems.push('machine.browsers missing');
  }
  const queued = typeof m === 'object' && typeof m.mode === 'string' && m.mode.startsWith('queued');
  if (!Array.isArray(b.groups) || b.groups.length === 0) return [...problems, 'no groups'];
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const group of b.groups as Partial<BaselineGroup>[]) {
    const where = `group ${String(group.id)}`;
    if (!(GROUP_IDS as readonly unknown[]).includes(group.id))
      problems.push(`${where}: unknown group`);
    if (!isLoadAverages(group.loadavg))
      problems.push(`${where}: loadavg needs 3 start and 3 end values`);
    if (!isFiniteNumber(group.calibrationMs) || group.calibrationMs <= 0)
      problems.push(`${where}: no calibrationMs`);
    if (!Array.isArray(group.rows)) {
      problems.push(`${where}: no rows`);
      continue;
    }
    for (const row of group.rows as Partial<BaselineRow>[]) {
      const key = `${String(row.id)}/${String(row.metric)}/${row.project ?? ''}`;
      problems.push(...rowProblems(row, `${where} ${key}`, queued));
      if (keys.has(key)) problems.push(`${where}: duplicate row ${key}`);
      keys.add(key);
      ids.add(String(row.id));
    }
  }
  for (const id of ROW_IDS) if (!ids.has(id)) problems.push(`no row for ${id}`);
  return problems;
}

function packageVersion(name: string): string {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'node_modules', name, 'package.json'), 'utf8'),
    ) as { version?: string };
    return pkg.version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

function browserVersions(): Record<string, string> {
  try {
    const file = path.join(ROOT_DIR, 'node_modules', 'playwright-core', 'browsers.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      browsers: { name: string; revision: string; browserVersion?: string }[];
    };
    const out: Record<string, string> = {};
    for (const b of data.browsers) {
      if (b.name === 'chromium' || b.name === 'webkit') {
        out[b.name] = `${b.browserVersion ?? 'unknown'} (r${b.revision})`;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function git(args: readonly string[]): string {
  const res = spawnSync('git', args, { cwd: ROOT_DIR, encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : '';
}

function loadavg(): number[] {
  return os.loadavg().map((v) => Math.round(v * 100) / 100);
}

function logLoad(label: string): void {
  const proc = readOrNull('/proc/loadavg')?.trim() ?? os.loadavg().join(' ');
  process.stdout.write(`[bench] ${new Date().toISOString()} ${label}: /proc/loadavg ${proc}\n`);
}

function runGroup(id: GroupId, args: readonly string[], env: NodeJS.ProcessEnv): GroupRun {
  const calibrationMs = round(calibrate()) ?? 0;
  const start = loadavg();
  logLoad(`${id} start (calibration ${String(calibrationMs)} ms)`);
  const t0 = performance.now();
  const res = spawnSync(process.execPath, args, { cwd: ROOT_DIR, env, stdio: 'inherit' });
  const durationS = Math.round((performance.now() - t0) / 100) / 10;
  const end = loadavg();
  logLoad(`${id} end (${String(durationS)} s, exit ${String(res.status)})`);
  const command = [
    'node',
    ...args.map((a) => (a.startsWith(ROOT_DIR) ? path.relative(ROOT_DIR, a) : a)),
  ].join(' ');
  return { id, command, exitCode: res.status, durationS, loadavg: { start, end }, calibrationMs };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const queued = hasQueueAncestor(process.pid);
  const write = shouldWriteBaseline(process.env, queued);
  const startedAt = new Date().toISOString();
  const outFile = path.join(
    os.tmpdir(),
    `nen-bench-${String(process.pid)}-${String(Date.now())}.jsonl`,
  );
  fs.writeFileSync(outFile, '');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NEN_PERF: '1',
    NEN_BENCH_OUT: outFile,
    NEN_BENCH_PAGES: process.env.NEN_BENCH_PAGES ?? '1000',
  };
  const machine: Machine = {
    cpuModel: os.cpus()[0]?.model.trim() ?? 'unknown',
    vcpus: os.availableParallelism(),
    totalMemGB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10,
    gitSha: git(['rev-parse', '--short=12', 'HEAD']) || 'unknown',
    gitDirty: git(['status', '--porcelain', '--untracked-files=no']) !== '',
    node: process.version,
    vitest: packageVersion('vitest'),
    playwright: packageVersion('@playwright/test'),
    browsers: browserVersions(),
    startedAt,
    mode: `${queued ? 'queued' : 'dev'}, nice ${String(os.getPriority())}`,
  };
  process.stdout.write(
    `[bench] ${machine.mode}; ${write ? `writes ${path.relative(ROOT_DIR, BASELINE_PATH)}` : 'dev run (no baseline)'}; rows -> ${outFile}\n`,
  );
  if (!fs.existsSync(path.join(ROOT_DIR, 'dist-e2e', 'index.html'))) {
    process.stdout.write(
      '[bench] dist-e2e/index.html is missing: run `npm run build:e2e` first.\n',
    );
  }

  const runs: GroupRun[] = [
    runGroup(
      'vitest',
      [
        path.join(ROOT_DIR, 'node_modules', 'vitest', 'vitest.mjs'),
        'bench',
        '--run',
        '--project',
        'node*',
      ],
      env,
    ),
    runGroup(
      'playwright',
      [
        path.join(ROOT_DIR, 'node_modules', '@playwright', 'test', 'cli.js'),
        'test',
        '--project=perf-chromium',
        ...(args.webkit ? ['--project=perf-webkit'] : []),
        '--workers=1',
      ],
      env,
    ),
  ];

  const { rows, bad } = parseRows(fs.readFileSync(outFile, 'utf8'));
  if (bad > 0) process.stdout.write(`[bench] ${String(bad)} malformed row line(s) skipped\n`);
  const { baseline, text } = fitBaseline(buildBaseline(machine, runs, rows));
  const problems = validateBaseline(baseline, text);
  const target = write ? BASELINE_PATH : path.join(os.tmpdir(), 'nen-bench-dev.json');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  fs.rmSync(outFile, { force: true });
  process.stdout.write(
    `[bench] ${String(rows.length)} rows, ${String(Buffer.byteLength(text))} bytes -> ${target}` +
      `${baseline.compacted.length > 0 ? ` (compacted: ${baseline.compacted.join(', ')})` : ''}\n`,
  );
  for (const problem of problems) process.stdout.write(`[bench] schema: ${problem}\n`);
  const failed = runs.filter((run) => run.exitCode !== 0).map((run) => run.id);
  if (failed.length > 0) process.stdout.write(`[bench] failed groups: ${failed.join(', ')}\n`);
  process.exitCode = failed.length > 0 || problems.length > 0 ? 1 : 0;
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  main();
}
