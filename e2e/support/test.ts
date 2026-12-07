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
   * Declares an expected CSP `securitypolicyviolation` event (matching `effectiveDirective` or `violatedDirective`,
   * plus the browser's companion console CSP error message).
   */
  allowCspViolation: (directiveMatcher?: string | RegExp) => void;
  /** Returns all CSP `securitypolicyviolation` events captured during the test so far. */
  cspViolations: () => readonly SecurityPolicyViolationRecord[];
}

function matchesAny(text: string, matchers: readonly (string | RegExp)[]): boolean {
  return matchers.some((m) => (typeof m === 'string' ? text.includes(m) : m.test(text)));
}

interface NenFixtures {
  errorGuard: ErrorGuard;
  autoErrorMonitor: undefined;
}

export const test = base.extend<NenFixtures>({
  errorGuard: async ({ page }, use) => {
    const allowedConsole: (string | RegExp)[] = [];
    const allowedPageErrors: (string | RegExp)[] = [];
    const allowedCspDirectives: (string | RegExp)[] = [];

    const unexpectedConsoleErrors: string[] = [];
    const unexpectedPageErrors: string[] = [];
    const unexpectedCspViolations: SecurityPolicyViolationRecord[] = [];
    const allCspViolations: SecurityPolicyViolationRecord[] = [];

    await page.exposeFunction('__nenRecordCspViolation', (rec: SecurityPolicyViolationRecord) => {
      allCspViolations.push(rec);
      const text = `${rec.effectiveDirective} ${rec.violatedDirective} ${rec.blockedURI}`;
      if (!matchesAny(text, allowedCspDirectives)) {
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

    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const text = msg.text();
      if (!matchesAny(text, allowedConsole)) {
        unexpectedConsoleErrors.push(text);
      }
    });

    page.on('pageerror', (err) => {
      const text = `${err.name}: ${err.message}`;
      if (!matchesAny(text, allowedPageErrors)) {
        unexpectedPageErrors.push(text);
      }
    });

    const guard: ErrorGuard = {
      allowConsoleError(matcher) {
        allowedConsole.push(matcher);
      },
      allowPageError(matcher) {
        allowedPageErrors.push(matcher);
      },
      allowCspViolation(directiveMatcher = /.*/) {
        allowedCspDirectives.push(directiveMatcher);
        // Browsers also log a companion console.error when blocking a CSP violation.
        allowedConsole.push(/Content[ -]Security[ -]Policy/i);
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
