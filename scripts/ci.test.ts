import { describe, expect, it } from 'vitest';
import {
  REQUIRED_PLAYWRIGHT_PROJECTS,
  STAGES,
  formatCiSummary,
  parseStartIndex,
  verifyPlaywrightProjectReport,
  verifyVitestProjectReport,
} from './ci.ts';

describe('scripts/ci.ts', () => {
  it('parses --from stage names and numbers and rejects unknown stages', () => {
    expect(parseStartIndex([])).toEqual({ startIndex: 0, fromRaw: null });
    expect(parseStartIndex(['--from', 'e2e'])).toEqual({ startIndex: 6, fromRaw: 'e2e' });
    expect(parseStartIndex(['--from', '8'])).toEqual({ startIndex: 7, fromRaw: '8' });
    expect(() => parseStartIndex(['--from'])).toThrow(/Missing stage/);
    expect(() => parseStartIndex(['--from', 'nope'])).toThrow(/Unknown stage/);
  });

  it('verifies both Vitest projects (node and jsdom) executed >= 1 test', () => {
    const valid = verifyVitestProjectReport(
      JSON.stringify({
        projects: {
          node: { executed: 31, skipped: 0 },
          jsdom: { executed: 3, skipped: 1 },
        },
      }),
    );
    expect(valid.ok).toBe(true);
    expect(valid.stats).toEqual([
      { project: 'node', executed: 31, skipped: 0 },
      { project: 'jsdom', executed: 3, skipped: 1 },
    ]);

    const missingJsdom = verifyVitestProjectReport(
      JSON.stringify({
        projects: {
          node: { executed: 31, skipped: 0 },
          jsdom: { executed: 0, skipped: 3 },
        },
      }),
    );
    expect(missingJsdom.ok).toBe(false);
    expect(missingJsdom.errors[0]).toContain('jsdom');
  });

  it('verifies all 8 Playwright projects executed >= 1 test and records skipped counts', () => {
    const suites = [
      {
        specs: [
          {
            tests: REQUIRED_PLAYWRIGHT_PROJECTS.map((projectName, idx) => ({
              projectName,
              status: 'expected',
              id: idx,
            })),
          },
          {
            tests: [
              { projectName: 'webkit-landscape', status: 'skipped' },
              { projectName: 'webkit-portrait', status: 'skipped' },
            ],
          },
        ],
      },
    ];

    const valid = verifyPlaywrightProjectReport(JSON.stringify({ suites }));
    expect(valid.ok).toBe(true);
    expect(valid.stats.find((s) => s.project === 'webkit-landscape')).toEqual({
      project: 'webkit-landscape',
      executed: 1,
      skipped: 1,
    });

    const missingDesktop = verifyPlaywrightProjectReport(
      JSON.stringify({
        suites: [
          {
            specs: [
              {
                tests: REQUIRED_PLAYWRIGHT_PROJECTS.filter((p) => p !== 'chromium-desktop').map(
                  (projectName) => ({ projectName, status: 'expected' }),
                ),
              },
            ],
          },
        ],
      }),
    );
    expect(missingDesktop.ok).toBe(false);
    expect(missingDesktop.errors[0]).toContain('chromium-desktop');
  });

  it('prints PARTIAL - NOT A MERGE PASS for --from runs and per-project skipped counts', () => {
    const stage5 = STAGES[4];
    if (!stage5) throw new Error('Expected stage 5');
    const text = formatCiSummary(
      [
        {
          stage: stage5,
          status: 'PASS',
          durationMs: 1234,
          projectStats: [
            { project: 'node', executed: 35, skipped: 0 },
            { project: 'jsdom', executed: 3, skipped: 1 },
          ],
        },
      ],
      1234,
      true,
    );
    expect(text).toContain('PARTIAL - NOT A MERGE PASS');
    expect(text).toContain('node: 35 ran, 0 skipped');
    expect(text).toContain('jsdom: 3 ran, 1 skipped');
  });
});
