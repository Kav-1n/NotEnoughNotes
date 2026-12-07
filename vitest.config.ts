import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(ROOT_DIR, 'src'),
    },
  },
  test: {
    // Run one reusable worker process per project (`node`, then `jsdom`) so Windows Defender
    // scans on fresh `npm ci` checkouts and parallel worktrees never cause fork startup contention.
    pool: 'forks',
    maxWorkers: 1,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          isolate: false,
          include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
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
        'src/workers/**',
        'src/test/**',
        'src/harness/**',
      ],
      // ADR-0007 §4 thresholds for folders containing code after B0.
      // Later tasks add their folder's threshold line when populating that folder.
      thresholds: {
        'src/ink/**': { lines: 85, branches: 80 },
        'src/lib/**': { lines: 85, branches: 80 },
        'src/app/**': { lines: 60, branches: 50 },
      },
    },
  },
});
