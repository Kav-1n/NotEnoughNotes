import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildReport,
  isSensitiveKey,
  REDACTED,
  redactEvidence,
  redactText,
  redactValue,
  serializeReport,
  SP1_CHECK_IDS,
  TRUNCATED,
  type Sp1ReportInput,
} from './report';

const AT = Date.parse('2026-12-08T10:31:00Z');

function input(overrides: Partial<Sp1ReportInput> = {}): Sp1ReportInput {
  return {
    commit: '0123456789ab',
    appVersion: '0.1.0',
    generatedAt: AT,
    origin: 'http://localhost:5878',
    browser: { userAgent: 'Mozilla/5.0 Chrome/131.0.0.0' },
    environment: { serviceWorkerControlled: false },
    results: {},
    cspViolations: [],
    diagnostics: [],
    secrets: [],
    ...overrides,
  };
}

describe('redactText', () => {
  it.each([
    [
      'a query parameter',
      'https://x.test/cb?code=abc123&scope=email',
      'https://x.test/cb?code=[redacted]&scope=email',
    ],
    [
      'a fragment parameter',
      '#access_token=abc&expires_in=3599',
      '#access_token=[redacted]&expires_in=3599',
    ],
    ['state and login_hint', 'state=s-1&login_hint=k', 'state=[redacted]&login_hint=[redacted]'],
    ['everything after a sensitive value up to & or #', 'state=s-1;x=2#y', 'state=[redacted]#y'],
    [
      'an upload session id',
      '?uploadType=resumable&upload_id=AB12',
      '?uploadType=resumable&upload_id=[redacted]',
    ],
    ['an access token', 'token ya29.a0AfB_byC-xyz.123 used', 'token [redacted] used'],
    ['a refresh token', 'got 1//0gAbC-def_ghi', 'got [redacted]'],
    ['an authorization code', 'code 4/0AeanS0abcdefghijk', 'code [redacted]'],
    ['a JWT', 'id eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln end', 'id [redacted] end'],
    ['a client secret', 'secret GOCSPX-abcDEF_123', 'secret [redacted]'],
    ['a client id', 'client 123-abc.apps.googleusercontent.com', 'client [client-id]'],
    ['an email address', 'account kavin.test+sp1@example.co.uk here', 'account [email] here'],
    [
      'a Bearer header',
      'Authorization: Bearer abc.def~ghi/jk+lmnop==',
      'Authorization: Bearer [redacted]',
    ],
    ['a DPoP header', 'DPoP abcdefgh.ijklmnop', 'DPoP [redacted]'],
    ['a long id', `file ${'a'.repeat(33)} gone`, 'file [redacted] gone'],
  ])('redacts %s', (_label, text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it('keeps prose about Bearer and DPoP readable', () => {
    const text =
      'Google ignored the DPoP proof; WWW-Authenticate: Bearer realm="https://accounts.google.com/"';
    expect(redactText(text)).toBe(text);
  });

  it('keeps ordinary evidence text', () => {
    const text = 'HTTP 400 (invalid_request: client_secret is missing.) from oauth2.googleapis.com';
    expect(redactText(text)).toBe(text);
  });

  it('scrubs exact secrets of six characters or more, longest first', () => {
    expect(redactText('abcdef and abcdefgh', ['abcdef', 'abcdefgh'])).toBe(
      `${REDACTED} and ${REDACTED}`,
    );
    expect(redactText('short abc stays', ['abc'])).toBe('short abc stays');
  });

  it('caps long text', () => {
    const out = redactText('word '.repeat(200));
    expect(out).toHaveLength(601);
    expect(out.endsWith('…')).toBe(true);
  });

  it('never lets an exact secret through, whatever surrounds it', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 6, maxLength: 40 }),
        fc.string({ maxLength: 40 }),
        fc.string({ maxLength: 40 }),
        (secret, before, after) => {
          fc.pre(!REDACTED.includes(secret));
          const out = redactText(`${before}${secret}${after}`, [secret]);
          // The cap may cut the text, but a whole secret never survives.
          expect(out.includes(secret)).toBe(false);
        },
      ),
    );
  });
});

describe('isSensitiveKey', () => {
  it.each([
    'access_token',
    'accessToken',
    'Access-Token',
    'refresh_token',
    'id_token',
    'code',
    'state',
  ])('flags %s', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each([
    'email',
    'login_hint',
    'client_id',
    'clientSecret',
    'Authorization',
    'upload_id',
    'location',
  ])('flags %s', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each(['accessTokenPresent', 'status', 'host', 'scopes', 'errorDescription', 'dateReadable'])(
    'keeps %s',
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );
});

describe('redactValue', () => {
  it('drops sensitive keys at any depth and redacts texts', () => {
    expect(
      redactValue({
        status: 200,
        access_token: 'ya29.secret',
        nested: { Location: 'https://x.test/?upload_id=1', note: 'by ya29.abc' },
        list: ['kavin@example.com', 3, true, null],
      }),
    ).toEqual({
      status: 200,
      access_token: REDACTED,
      nested: { Location: REDACTED, note: `by ${REDACTED}` },
      list: ['[email]', 3, true, null],
    });
  });

  it('turns undefined, functions and non-finite numbers into null', () => {
    expect(
      redactValue({ a: undefined, b: Number.NaN, c: Number.POSITIVE_INFINITY, d: () => 1 }),
    ).toEqual({ a: null, b: null, c: null, d: null });
  });

  it('caps arrays, keys and depth', () => {
    const many = Array.from({ length: 80 }, (_, i) => i);
    expect(redactValue(many)).toHaveLength(50);
    const wide = Object.fromEntries(Array.from({ length: 90 }, (_, i) => [`k${String(i)}`, i]));
    expect(Object.keys(redactValue(wide) as object)).toHaveLength(60);
    const deep = { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } };
    expect(JSON.stringify(redactValue(deep))).toContain(TRUNCATED);
  });

  it('wraps a non-object as evidence', () => {
    expect(redactEvidence('ok')).toEqual({ value: 'ok' });
    expect(redactEvidence([1])).toEqual({ value: [1] });
    expect(redactEvidence({ ok: true })).toEqual({ ok: true });
  });
});

describe('buildReport', () => {
  it('lists every check in run order and reports the ones that never ran as skipped', () => {
    const report = buildReport(
      input({
        results: {
          'redirect.signIn': {
            outcome: 'passed',
            evidence: { status: 'ok' },
            note: null,
            durationMs: 12.6,
            at: AT,
          },
          'pkce.dpop': {
            outcome: 'info',
            evidence: {},
            note: 'DPoP ignored',
            durationMs: Number.NaN,
            at: AT,
          },
          'drive.headers': {
            outcome: 'failed',
            evidence: { dateReadable: false },
            note: 'Ruling 15',
            durationMs: null,
            at: Number.NaN,
          },
        },
      }),
    );
    expect(report.checks.map((check) => check.id)).toEqual(SP1_CHECK_IDS);
    expect(report.summary).toEqual({ passed: 1, failed: 1, skipped: 20, info: 1, total: 23 });
    expect(report.checks[0]).toMatchObject({
      outcome: 'passed',
      durationMs: 13,
      at: '2026-12-08T10:31:00.000Z',
    });
    const dpop = report.checks.find((check) => check.id === 'pkce.dpop');
    expect(dpop).toMatchObject({ outcome: 'info', durationMs: null, note: 'DPoP ignored' });
    const headers = report.checks.find((check) => check.id === 'drive.headers');
    expect(headers?.at).toBeNull();
    const notRun = report.checks.find((check) => check.id === 'cleanup');
    expect(notRun).toMatchObject({ outcome: 'skipped', note: 'not run', evidence: {}, at: null });
    expect(report).toMatchObject({
      report: 'nen-sp1a',
      version: 1,
      commit: '0123456789ab',
      generatedAt: '2026-12-08T10:31:00.000Z',
    });
  });

  it('redacts every part that could carry a secret', () => {
    const secret = 'sp1-exact-secret-value';
    const report = buildReport(
      input({
        results: {
          'auth.userinfo': {
            outcome: 'failed',
            evidence: { echoed: `x ${secret} y`, email: 'kavin@example.com' },
            note: `failed for kavin@example.com with ${secret}`,
            durationMs: 1,
            at: AT,
          },
        },
        browser: { userAgent: secret },
        cspViolations: [
          { blockedURI: 'https://evil.test/?access_token=abc', directive: 'connect-src' },
        ],
        diagnostics: [`auth.${secret}`],
        secrets: [secret],
      }),
    );
    const text = serializeReport(report, [secret]);
    expect(text).not.toContain(secret);
    expect(text).not.toContain('kavin@example.com');
    expect(text).not.toContain('access_token=abc');
    expect(JSON.parse(text)).toMatchObject({ summary: { failed: 1 } });
  });

  it('caps diagnostics and violations and survives a bad clock', () => {
    const report = buildReport(
      input({
        generatedAt: Number.NaN,
        diagnostics: Array.from({ length: 130 }, (_, i) => `diag.${String(i)}`),
        cspViolations: Array.from({ length: 70 }, () => ({ directive: 'img-src' })),
      }),
    );
    expect(report.generatedAt).toBe('unknown');
    expect(report.diagnostics).toHaveLength(100);
    expect(report.cspViolations).toHaveLength(50);
  });
});

describe('serializeReport', () => {
  it('scrubs exact secrets and token shapes from the whole text and stays valid JSON', () => {
    const report = buildReport(input({ commit: 'abc' }));
    const text = serializeReport({ ...report, commit: 'ya29.leaked-token' }, ['0123456789']);
    expect(text).not.toContain('ya29.leaked-token');
    expect(() => JSON.parse(text) as unknown).not.toThrow();
  });
});
