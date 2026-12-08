import { defineConfig } from '@playwright/test';
import { REPO_ROOT, resolvePort } from '../../scripts/port.ts';

/**
 * The SP1a check page's local run (B11w Deliverable 9): one Chromium flow against the SP1 build in `dist/`
 * (`VITE_NEN_SP1=1 npx vite build`), served by `vite preview` exactly as on the owner's laptop, with a fake Google
 * answering every Google request (`sp1-flow.sp1.ts`). Separate from `playwright.config.ts` on purpose: its files are
 * `*.sp1.ts`, which the CI suite never collects, because CI serves `dist-e2e/`, which holds no check page.
 *
 * Run: `E2E_PORT=5878 timeout 600 npx playwright test -c e2e/sp1/playwright.sp1.config.ts`.
 */
const port = resolvePort();
const baseURL = `http://localhost:${String(port)}/`;

export default defineConfig({
  testDir: '.',
  testMatch: '*.sp1.ts',
  timeout: 180_000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  outputDir: `${REPO_ROOT}/test-results/sp1`,
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 1180, height: 820 },
    deviceScaleFactor: 2,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `"${process.execPath}" ./node_modules/vite/bin/vite.js preview --outDir dist --host localhost --port ${String(port)} --strictPort`,
    cwd: REPO_ROOT,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
