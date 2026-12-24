import fs from 'node:fs';
import path from 'node:path';
import {
  test as base,
  expect,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

export interface SecurityPolicyViolationRecord {
  readonly blockedURI: string;
  readonly violatedDirective: string;
  readonly effectiveDirective: string;
  readonly disposition: string;
  readonly sourceFile: string;
  readonly lineNumber: number;
}

export interface ErrorGuard {
  /** Declares an expected `console.error` message (substring or RegExp) for the current test. */
  allowConsoleError: (matcher: string | RegExp) => void;
  /** Declares an expected uncaught `pageerror` message (substring or RegExp) for the current test. */
  allowPageError: (matcher: string | RegExp) => void;
  /**
   * Declares an expected CSP `securitypolicyviolation` matching `expected` (substring or RegExp
   * tested against directive/URI and the browser's companion CSP `console.error`).
   * Unrelated CSP violations still fail the test.
   */
  allowCspViolation: (expected: string | RegExp) => void;
  /** Returns all CSP `securitypolicyviolation` events captured during the test so far. */
  cspViolations: () => readonly SecurityPolicyViolationRecord[];
}

function matchesPattern(text: string, pattern: string | RegExp): boolean {
  return typeof pattern === 'string' ? text.includes(pattern) : pattern.test(text);
}

/**
 * Waits until `window.__nen` is installed by `main.tsx` and its post-commit `ready` promise resolves.
 */
export async function waitForAppReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const g = globalThis as unknown as { __nen?: { ready?: Promise<void> } };
    return Boolean(g.__nen?.ready);
  });
  await page.evaluate(async () => {
    const g = globalThis as unknown as { __nen: { ready: Promise<void> } };
    await g.__nen.ready;
  });
}

/**
 * Deletes what finished tests left in this worker's trace scratch folder (T14r). Playwright 1.65 keeps every context's
 * trace, network log, screencast frames and snapshot resources under `<outputDir>/.playwright-artifacts-<n>/traces`
 * until the worker exits, so a long run piles up gigabytes. A kept trace is already a zip in the test's own output
 * folder, and each new context writes again every resource it needs. The running test's own files (named after its id)
 * stay. Not with a reused context (UI mode), which assumes its earlier files are still there.
 */
function dropFinishedTraceFiles(testInfo: TestInfo): void {
  if (process.env.PW_TEST_REUSE_CONTEXT) return;
  const traces = path.join(
    testInfo.project.outputDir,
    `.playwright-artifacts-${String(testInfo.workerIndex)}`,
    'traces',
  );
  if (!fs.existsSync(traces)) return;
  for (const entry of fs.readdirSync(traces, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && !entry.name.startsWith(testInfo.testId)) {
      fs.rmSync(path.join(entry.parentPath, entry.name), { force: true });
    }
  }
}

interface NenFixtures {
  leanTraceFolder: undefined;
  errorGuard: ErrorGuard;
  autoErrorMonitor: undefined;
  // region B13 first run
  firstRun: boolean;
  // endregion B13 first run
}

export const test = base.extend<NenFixtures>({
  // Automatic and without dependencies, so it runs before this test opens any context.
  leanTraceFolder: [
    // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructuring first argument
    async ({}, use, testInfo) => {
      dropFinishedTraceFiles(testInfo);
      await use(undefined);
    },
    { auto: true },
  ],
  // region B13 first run
  firstRun: [false, { option: true }],
  errorGuard: async ({ page, firstRun }, use) => {
    // endregion B13 first run
    const allowedConsolePredicates: ((text: string) => boolean)[] = [];
    const allowedPageErrorPredicates: ((text: string) => boolean)[] = [];
    const allowedCspMatchers: (string | RegExp)[] = [];

    const unexpectedConsoleErrors: string[] = [];
    const unexpectedPageErrors: string[] = [];
    const unexpectedCspViolations: SecurityPolicyViolationRecord[] = [];
    const allCspViolations: SecurityPolicyViolationRecord[] = [];

    await page.exposeFunction('__nenRecordCspViolation', (rec: SecurityPolicyViolationRecord) => {
      allCspViolations.push(rec);
      const summary = `${rec.effectiveDirective} ${rec.violatedDirective} ${rec.blockedURI} ${rec.sourceFile}`;
      if (!allowedCspMatchers.some((m) => matchesPattern(summary, m))) {
        unexpectedCspViolations.push(rec);
      }
    });

    await page.addInitScript(() => {
      const g = globalThis as unknown as {
        addEventListener: (type: string, listener: (ev: unknown) => void) => void;
        __nenRecordCspViolation?: (rec: SecurityPolicyViolationRecord) => void;
      };
      g.addEventListener('securitypolicyviolation', (rawEvent: unknown) => {
        const ev = rawEvent as Partial<SecurityPolicyViolationRecord>;
        g.__nenRecordCspViolation?.({
          blockedURI: typeof ev.blockedURI === 'string' ? ev.blockedURI : '',
          violatedDirective: typeof ev.violatedDirective === 'string' ? ev.violatedDirective : '',
          effectiveDirective:
            typeof ev.effectiveDirective === 'string' ? ev.effectiveDirective : '',
          disposition: typeof ev.disposition === 'string' ? ev.disposition : '',
          sourceFile: typeof ev.sourceFile === 'string' ? ev.sourceFile : '',
          lineNumber: typeof ev.lineNumber === 'number' ? ev.lineNumber : 0,
        });
      });
    });

    // region B13 first run
    // On the context, so second tabs from `context.newPage()` skip the first run too.
    if (!firstRun) {
      await page.context().addInitScript(() => {
        (globalThis as unknown as { __nenSkipFirstRun?: boolean }).__nenSkipFirstRun = true;
      });
    }
    // endregion B13 first run

    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const text = msg.text();
      if (!allowedConsolePredicates.some((pred) => pred(text))) {
        unexpectedConsoleErrors.push(text);
      }
    });

    page.on('pageerror', (err) => {
      const text = `${err.name}: ${err.message}`;
      if (!allowedPageErrorPredicates.some((pred) => pred(text))) {
        unexpectedPageErrors.push(text);
      }
    });

    const guard: ErrorGuard = {
      allowConsoleError(matcher) {
        if (typeof matcher === 'string' && matcher.trim() === '') {
          throw new Error('allowConsoleError requires a non-empty string or RegExp.');
        }
        allowedConsolePredicates.push((text) => matchesPattern(text, matcher));
      },
      allowPageError(matcher) {
        if (typeof matcher === 'string' && matcher.trim() === '') {
          throw new Error('allowPageError requires a non-empty string or RegExp.');
        }
        allowedPageErrorPredicates.push((text) => matchesPattern(text, matcher));
      },
      allowCspViolation(expected) {
        if (typeof expected === 'string' && expected.trim() === '') {
          throw new Error(
            'allowCspViolation requires a non-empty expected directive or message matcher.',
          );
        }
        allowedCspMatchers.push(expected);
        // Browsers log a companion console.error when blocking a CSP violation; allow only
        // console CSP messages that also match the declared expected directive/message.
        allowedConsolePredicates.push(
          (text) => /Content[ -]Security[ -]Policy/i.test(text) && matchesPattern(text, expected),
        );
      },
      cspViolations() {
        return allCspViolations;
      },
    };

    await use(guard);

    const failureLines: string[] = [];
    if (unexpectedConsoleErrors.length > 0) {
      failureLines.push(
        `Unexpected console.error (${String(unexpectedConsoleErrors.length)}):\n  ${unexpectedConsoleErrors.join('\n  ')}`,
      );
    }
    if (unexpectedPageErrors.length > 0) {
      failureLines.push(
        `Unexpected pageerror (${String(unexpectedPageErrors.length)}):\n  ${unexpectedPageErrors.join('\n  ')}`,
      );
    }
    if (unexpectedCspViolations.length > 0) {
      const formatted = unexpectedCspViolations
        .map(
          (v) =>
            `${v.effectiveDirective || v.violatedDirective} (blocked: ${v.blockedURI || 'inline'})`,
        )
        .join('\n  ');
      failureLines.push(
        `Unexpected CSP securitypolicyviolation (${String(unexpectedCspViolations.length)}):\n  ${formatted}`,
      );
    }

    expect(failureLines, failureLines.join('\n\n')).toEqual([]);
  },

  autoErrorMonitor: [
    async ({ errorGuard: _errorGuard }, use) => {
      await use(undefined);
    },
    { auto: true },
  ],
});

export { expect };
export type { BrowserContext, Locator, Page, TestInfo };
