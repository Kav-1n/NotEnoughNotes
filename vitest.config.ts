import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import type { Reporter } from 'vitest/node';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const VITEST_PROJECT_REPORT_PATH = path.join(ROOT_DIR, 'test-results', 'vitest-projects.json');

interface VitestProjectCounts {
  passed: number;
  failed: number;
  skipped: number;
  executed: number;
}

/**
 * Writes per-project test execution and skip counts (`node` & `jsdom`) to
 * `test-results/vitest-projects.json` so `scripts/ci.ts` can fail closed if any
 * project ran zero tests and report per-project skips.
 */
function nenProjectSummaryReporter(): Reporter {
  return {
    onTestRunEnd(testModules) {
      const projects: Record<string, VitestProjectCounts> = {};
      for (const mod of testModules) {
        const projName = mod.project.name || 'default';
        const entry =
          projects[projName] ??
          (projects[projName] = { passed: 0, failed: 0, skipped: 0, executed: 0 });
        for (const testCase of mod.children.allTests()) {
          const state = testCase.result().state;
          if (state === 'passed') {
            entry.passed++;
            entry.executed++;
          } else if (state === 'failed') {
            entry.failed++;
            entry.executed++;
          } else {
            entry.skipped++;
          }
        }
      }
      fs.mkdirSync(path.dirname(VITEST_PROJECT_REPORT_PATH), { recursive: true });
      fs.writeFileSync(VITEST_PROJECT_REPORT_PATH, JSON.stringify({ projects }, null, 2), 'utf-8');
    },
  };
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(ROOT_DIR, 'src'),
    },
  },
  test: {
    allowOnly: !process.env.CI,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    // Run one reusable worker process per project (`node`, then `jsdom`) so Windows Defender
    // scans on fresh `npm ci` checkouts and parallel worktrees never cause fork startup contention.
    pool: 'forks',
    maxWorkers: 1,
    // CI runs through the shared server queue at load 20-30 on 8 vCPU with v8 coverage on, where
    // seeded fast-check properties that take about 1 s idle reach 5-6 s (B3s CI, 2026-12-08).
    // 20 s keeps a real hang failing fast while ending those false timeouts.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    reporters: ['default', nenProjectSummaryReporter()],
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          setupFiles: ['src/test/setupCatalogues.ts'],
          environment: 'node',
          // A fresh module graph per test file. With `isolate: false`, the `vi.mock` calls in
          // `src/engine/core/engine.test.ts` leaked into later files that import the engine, and an
          // earlier file importing the real engine broke those mocks (B3-fix and B5 CIs, 2026-12-08).
          // Measured on the B3 tree at load 23: 111 s isolated, 122 s shared.
          isolate: true,
          include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          setupFiles: ['src/test/setupCatalogues.ts'],
          environment: 'jsdom',
          include: ['src/**/*.test.tsx'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: [
        'src/**/*.d.ts',
        'src/**/*.test.ts',
        'src/**/*.test.tsx',
        'src/main.tsx',
        'src/app/e2eHooks.ts',
        'src/app/gallery/**',
        'src/workers/**',
        'src/test/**',
        'src/harness/**',
      ],
      // All 10 ADR-0007 §4 folder thresholds are declared up front so no future task can forget
      // its threshold line (verified on Vitest 5.1.2: empty folder globs pass until populated).
      thresholds: {
        'src/ink/**': { lines: 85, branches: 80 },
        'src/model/**': { lines: 85, branches: 80 },
        'src/storage/**': { lines: 85, branches: 80 },
        'src/sync/**': { lines: 85, branches: 80 },
        'src/lib/**': { lines: 85, branches: 80 },
        'src/engine/**': { lines: 75, branches: 65 },
        'src/features/**': { lines: 75, branches: 65 },
        'src/ui/**': { lines: 60, branches: 50 },
        'src/app/**': { lines: 60, branches: 50 },
        'src/platform/**': { lines: 60, branches: 50 },
      },
    },
  },
});
