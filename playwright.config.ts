import { defineConfig } from '@playwright/test';
import { resolvePort } from './scripts/port.ts';

function normalizeBase(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === '/') {
    return '/';
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

function resolveWorkerCount(): number {
  const raw = process.env.E2E_WORKERS?.trim();
  if (!raw) {
    return 2;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    throw new Error(`Invalid E2E_WORKERS="${raw}": expected a positive integer.`);
  }
  return parsed;
}

const port = resolvePort();
const base = normalizeBase(process.env.NEN_BASE);
const baseURL = `http://localhost:${String(port)}${base}`;

/**
 * Q1 `@perf` benchmarks (`e2e/perf/**`, ADR-0007 §9) stay out of the 8 default projects (R5): every default project
 * ignores the folder and inverts `@perf`. `perf-chromium` and `perf-webkit` exist only when `NEN_PERF=1`, which
 * `npm run bench` (`scripts/bench.ts`) sets, so `npm run e2e` and CI never list them. The perf projects match only
 * `*.perf.spec.ts`, so the folder's helpers are never loaded as test files, and record no Playwright trace, which
 * would add its own work to every timed frame.
 */
const PERF_SPECS = '**/perf/**';
const DEFAULT_TEST_IGNORE: string[] = [
  PERF_SPECS,
  ...(process.env.D4_SHOTS?.trim() ? [] : ['**/d4-shots.spec.ts']),
  ...(process.env.NEN_SHEETS === '1' ? [] : ['**/u2-sheet.spec.ts']),
];
const CHROMIUM_TEST_IGNORE: string[] = [...DEFAULT_TEST_IGNORE, '**/v1-visual-baselines.spec.ts'];
const PERF_TESTS = '**/perf/**/*.perf.spec.ts';
const PERF_USE = {
  viewport: { width: 1180, height: 820 },
  deviceScaleFactor: 2,
  hasTouch: true,
  trace: 'off',
} as const;
const perfProjects =
  process.env.NEN_PERF === '1'
    ? [
        {
          name: 'perf-chromium',
          testMatch: PERF_TESTS,
          grep: /@perf/,
          timeout: 900_000,
          use: { browserName: 'chromium' as const, ...PERF_USE },
        },
        {
          name: 'perf-webkit',
          testMatch: PERF_TESTS,
          grep: /@perf/,
          timeout: 900_000,
          use: { browserName: 'webkit' as const, ...PERF_USE },
        },
      ]
    : [];

/**
 * Playwright configuration implementing the exact 8 projects from ADR-0007 §5.
 */
export default defineConfig({
  testDir: './e2e',
  // 120 s per test until train 9: at a load average near 55 the selection anatomy test ran 1.9 min in landscape and
  // timed out at 120 s in portrait (ticket 223, 2026-12-09).
  timeout: 240_000,
  // Web-first assertions wait 15 s, not the 5 s default: on the shared server (load 40 to 55 on 8 vCPUs) opening a
  // notebook in WebKit alone took over 5 s (merge train 2, 2026-12-08). Speed budgets keep their own timed checks.
  // Linux-only WebKit baselines (no `{platform}` segment; macOS runs would compare against Linux PNGs).
  snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}-{projectName}{ext}',
  expect: {
    timeout: 15_000,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      maxDiffPixels: 10,
      threshold: 0.05,
    },
  },
  // Raised from 600_000 to avoid spurious timeouts on a heavily loaded shared machine (F8), then from 1_800_000:
  // the merged suite runs 538+ tests at 2 workers, about 3.2 s each under load (merge train 2, 2026-12-08). Then
  // from 3_600_000: train 6 reached 746 of 807 tests in 60 minutes at a load average near 45 (ticket 157). Then
  // from 5_400_000: train 9's 970 tests ran about 3.4 a minute at a load average near 55 (ticket 223, 2026-12-09).
  // Then from 10_800_000: ticket 223 averaged 3.4 to 5.4 tests a minute at a load average of 50 to 68, and B3e, B10
  // and B7 take the suite past 1,000 tests, so the final train 9 run needs 3 to 5 hours on a server this busy.
  globalTimeout: 21_600_000,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: resolveWorkerCount(),
  reporter: [['list'], ['json', { outputFile: 'test-results/playwright-report.json' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `"${process.execPath}" ./node_modules/vite/bin/vite.js preview --mode e2e --outDir dist-e2e --host localhost --port ${String(port)} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
  projects: [
    // Full-suite touch projects (DPR 2, hasTouch: true; skip @desktop-only and layout-pinned tests)
    {
      name: 'webkit-landscape',
      testIgnore: DEFAULT_TEST_IGNORE,
      grepInvert: /@desktop|@perf|@layout-only|@slim-only|@1024-only|@split-only/,
      use: {
        browserName: 'webkit',
        viewport: { width: 1180, height: 820 },
        deviceScaleFactor: 2,
        hasTouch: true,
      },
    },
    {
      name: 'webkit-portrait',
      testIgnore: DEFAULT_TEST_IGNORE,
      grepInvert: /@desktop|@perf|@layout-only|@slim-only|@1024-only|@split-only/,
      use: {
        browserName: 'webkit',
        viewport: { width: 820, height: 1180 },
        deviceScaleFactor: 2,
        hasTouch: true,
      },
    },
    {
      name: 'chromium-landscape',
      testIgnore: CHROMIUM_TEST_IGNORE,
      grepInvert: /@desktop|@perf|@layout-only|@slim-only|@1024-only|@split-only/,
      use: {
        browserName: 'chromium',
        viewport: { width: 1180, height: 820 },
        deviceScaleFactor: 2,
        hasTouch: true,
      },
    },

    // @layout responsive matrix projects (DPR 2, hasTouch: true)
    {
      name: 'webkit-pro13',
      testIgnore: DEFAULT_TEST_IGNORE,
      grep: /@layout/,
      grepInvert: /@perf|@slim-only|@1024-only|@split-only/,
      use: {
        browserName: 'webkit',
        viewport: { width: 1366, height: 1024 },
        deviceScaleFactor: 2,
        hasTouch: true,
      },
    },
    {
      name: 'webkit-1024',
      testIgnore: DEFAULT_TEST_IGNORE,
      grep: /@layout/,
      grepInvert: /@perf|@slim-only|@split-only/,
      use: {
        browserName: 'webkit',
        viewport: { width: 1024, height: 768 },
        deviceScaleFactor: 2,
        hasTouch: true,
      },
    },
    {
      name: 'webkit-split',
      testIgnore: DEFAULT_TEST_IGNORE,
      grep: /@layout/,
      grepInvert: /@perf|@slim-only|@1024-only/,
      use: {
        browserName: 'webkit',
        viewport: { width: 507, height: 1180 },
        deviceScaleFactor: 2,
        hasTouch: true,
      },
    },
    {
      name: 'webkit-slim',
      testIgnore: DEFAULT_TEST_IGNORE,
      grep: /@layout/,
      grepInvert: /@perf|@1024-only|@split-only/,
      use: {
        browserName: 'webkit',
        viewport: { width: 320, height: 800 },
        deviceScaleFactor: 2,
        hasTouch: true,
      },
    },

    // @desktop pointer/keyboard project (1440x900, no touch, DPR 1)
    {
      name: 'chromium-desktop',
      testIgnore: CHROMIUM_TEST_IGNORE,
      grep: /@desktop/,
      grepInvert: /@perf/,
      use: {
        browserName: 'chromium',
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        hasTouch: false,
      },
    },

    // Q1 @perf benchmarks, only with NEN_PERF=1 (see PERF_SPECS above)
    ...perfProjects,
  ],
});
