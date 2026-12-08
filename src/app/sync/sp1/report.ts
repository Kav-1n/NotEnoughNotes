/**
 * The SP1a report (B11w Deliverable 9, SP1a amendment 2026-12-08): JSON with the commit, the browser, and each
 * check's outcome and evidence (status codes, error codes, hosts). Never a token, code, `state`, verifier, email,
 * client id, session URI or file content: evidence passes `redactValue` when it is recorded, and
 * `serializeReport` scrubs the final text again. Pure (no DOM), unit-tested.
 */

export const SP1_REPORT_KIND = 'nen-sp1a';
export const SP1_REPORT_VERSION = 1;
export const REDACTED = '[redacted]';
export const TRUNCATED = '[truncated]';

const MAX_TEXT = 600;
const MAX_ARRAY = 50;
const MAX_KEYS = 60;
const MAX_DEPTH = 6;
const MIN_SECRET_LENGTH = 6;

export type Sp1Outcome = 'passed' | 'failed' | 'skipped' | 'info';
export const SP1_OUTCOMES: readonly Sp1Outcome[] = ['passed', 'failed', 'skipped', 'info'];

export type Sp1Value =
  string | number | boolean | null | readonly Sp1Value[] | { readonly [key: string]: Sp1Value };
export type Sp1Evidence = Readonly<Record<string, Sp1Value>>;
export type Sp1Pass = 1 | 2 | 3;

/** Every SP1a check, in run order, with the Google pass it belongs to. */
export const SP1_CHECKS = [
  { id: 'redirect.signIn', pass: 1, title: 'Redirect sign-in (token response)' },
  { id: 'auth.userinfo', pass: 1, title: 'userinfo verify (account and drive.file grant)' },
  { id: 'drive.headers', pass: 1, title: 'Drive response headers readable (Date)' },
  { id: 'drive.folder', pass: 1, title: 'Create the test folder' },
  { id: 'drive.generateIds', pass: 1, title: 'Generate file ids' },
  { id: 'drive.duplicateId', pass: 1, title: 'Create twice with one generated id' },
  { id: 'drive.checksum', pass: 1, title: 'sha256Checksum and size after upload' },
  { id: 'drive.resumable', pass: 1, title: 'Resumable session without Authorization' },
  { id: 'drive.media', pass: 1, title: 'Media download host and Range' },
  { id: 'drive.tidy', pass: 1, title: 'Delete the pass 1 files (keep one probe)' },
  { id: 'auth.promptNone', pass: 1, title: 'Silent renewal (prompt=none)' },
  { id: 'pkce.signIn', pass: 2, title: 'Code + PKCE sign-in' },
  { id: 'pkce.exchange', pass: 2, title: 'Secretless code exchange from the browser (CORS)' },
  { id: 'pkce.refresh', pass: 2, title: 'Refresh token grant' },
  { id: 'pkce.drive', pass: 2, title: 'Drive call with the exchanged token' },
  { id: 'pkce.dpop', pass: 2, title: 'Token request with a DPoP proof' },
  { id: 'revoke.cors', pass: 2, title: 'Remove access: revoke endpoint (CORS)' },
  { id: 'revoke.accessAfter', pass: 2, title: 'Tokens rejected after revoke' },
  { id: 'revoke.promptNone', pass: 2, title: 'prompt=none fails after revoke' },
  { id: 'reconsent.signIn', pass: 3, title: 'Sign in again (re-consent)' },
  { id: 'reconsent.oldFiles', pass: 3, title: 'Files from before the revoke after re-consent' },
  { id: 'cleanup', pass: 3, title: 'Delete the test folder' },
  { id: 'final.signOut', pass: 3, title: 'Sign out (revoke and delete the token)' },
] as const satisfies readonly {
  readonly id: string;
  readonly pass: Sp1Pass;
  readonly title: string;
}[];

export type Sp1CheckId = (typeof SP1_CHECKS)[number]['id'];
export const SP1_CHECK_IDS: readonly Sp1CheckId[] = SP1_CHECKS.map((check) => check.id);

export function isSp1CheckId(value: unknown): value is Sp1CheckId {
  return typeof value === 'string' && (SP1_CHECK_IDS as readonly string[]).includes(value);
}

export interface Sp1CheckResult {
  readonly outcome: Sp1Outcome;
  readonly evidence: Sp1Evidence;
  readonly note: string | null;
  readonly durationMs: number | null;
  /** Wall-clock time the check finished. */
  readonly at: number;
}

export type Sp1Results = Readonly<Partial<Record<Sp1CheckId, Sp1CheckResult>>>;

export interface Sp1ReportCheck {
  readonly id: Sp1CheckId;
  readonly pass: Sp1Pass;
  readonly title: string;
  readonly outcome: Sp1Outcome;
  readonly evidence: Sp1Evidence;
  readonly note: string | null;
  readonly durationMs: number | null;
  readonly at: string | null;
}

export interface Sp1Report {
  readonly report: typeof SP1_REPORT_KIND;
  readonly version: typeof SP1_REPORT_VERSION;
  readonly commit: string;
  readonly appVersion: string;
  readonly generatedAt: string;
  readonly origin: string;
  readonly browser: Sp1Evidence;
  readonly environment: Sp1Evidence;
  readonly summary: {
    readonly passed: number;
    readonly failed: number;
    readonly skipped: number;
    readonly info: number;
    readonly total: number;
  };
  readonly checks: readonly Sp1ReportCheck[];
  readonly cspViolations: readonly Sp1Evidence[];
  readonly diagnostics: readonly string[];
}

/**
 * Keys whose values never enter a report, compared lowercase without `_` and `-` (so `access_token`,
 * `accessToken` and `Access-Token` all match). Flags such as `accessTokenPresent` are different keys and stay.
 */
const SENSITIVE_KEYS: ReadonlySet<string> = new Set([
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'token',
  'code',
  'codeverifier',
  'verifier',
  'state',
  'email',
  'loginhint',
  'secret',
  'clientsecret',
  'clientid',
  'authorization',
  'password',
  'content',
  'body',
  'uploadid',
  'location',
  'url',
  'href',
  'sessionuri',
  'dpop',
  'proof',
  'jwt',
  'jwk',
  'sub',
]);

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.has(key.toLowerCase().replace(/[_-]/g, ''));
}

const SENSITIVE_PARAMS =
  'access_token|refresh_token|id_token|code|code_verifier|state|upload_id|token|login_hint|client_id|client_secret';

/** Shape rules, applied after the exact secrets. Order matters: client ids before the long-run rule. */
const TEXT_RULES: readonly (readonly [RegExp, string])[] = [
  [new RegExp(`(^|[?&#;\\s"'])((?:${SENSITIVE_PARAMS})=)[^&#\\s"']*`, 'gi'), `$1$2${REDACTED}`],
  [/\bya29\.[\w.-]+/g, REDACTED],
  [/\b1\/\/[\w.-]+/g, REDACTED],
  [/\b4\/[\w.-]{10,}/g, REDACTED],
  [/\beyJ[\w-]*\.[\w-]+\.[\w-]*/g, REDACTED],
  [/GOCSPX-[\w-]+/g, REDACTED],
  [/[\w-]+\.apps\.googleusercontent\.com/g, '[client-id]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  // Header values only: real tokens are long, so prose such as "the DPoP proof" stays readable.
  [/\b(Bearer|DPoP)\s+[\w.~+/-]{16,}=*/g, `$1 ${REDACTED}`],
  [/[\w-]{32,}/g, REDACTED],
];

function scrubSecrets(text: string, secrets: Iterable<string>): string {
  const sorted = [...new Set(secrets)]
    .filter((secret) => typeof secret === 'string' && secret.length >= MIN_SECRET_LENGTH)
    .sort((a, b) => b.length - a.length);
  let out = text;
  for (const secret of sorted) {
    out = out.split(secret).join(REDACTED);
  }
  return out;
}

function applyRules(text: string): string {
  let out = text;
  for (const [pattern, replacement] of TEXT_RULES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/** Redacts one text: exact secrets (≥ 6 characters) first, then token, code, email and id shapes; capped. */
export function redactText(text: string, secrets: Iterable<string> = []): string {
  const out = applyRules(scrubSecrets(text, secrets));
  return out.length > MAX_TEXT ? `${out.slice(0, MAX_TEXT)}…` : out;
}

/** Turns anything into report-safe evidence: sensitive keys dropped, texts redacted, sizes capped. */
export function redactValue(value: unknown, secrets: Iterable<string> = [], depth = 0): Sp1Value {
  const list = [...secrets];
  return redactInner(value, list, depth);
}

function redactInner(value: unknown, secrets: readonly string[], depth: number): Sp1Value {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    return redactText(value, secrets);
  }
  if (typeof value !== 'object') {
    return null;
  }
  if (depth >= MAX_DEPTH) {
    return TRUNCATED;
  }
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY).map((item: unknown) => redactInner(item, secrets, depth + 1));
  }
  const out: Record<string, Sp1Value> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, MAX_KEYS)) {
    out[key] = isSensitiveKey(key) ? REDACTED : redactInner(item, secrets, depth + 1);
  }
  return out;
}

/** Evidence as a report-safe object (a non-object input becomes `{ value }`). */
export function redactEvidence(evidence: unknown, secrets: Iterable<string> = []): Sp1Evidence {
  const value = redactValue(evidence, secrets);
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Sp1Evidence;
  }
  return { value };
}

export interface Sp1ReportInput {
  readonly commit: string;
  readonly appVersion: string;
  readonly generatedAt: number;
  readonly origin: string;
  readonly browser: unknown;
  readonly environment: unknown;
  readonly results: Sp1Results;
  readonly cspViolations: readonly unknown[];
  readonly diagnostics: readonly string[];
  readonly secrets: Iterable<string>;
}

function isoOrNull(at: number | null): string | null {
  if (at === null || !Number.isFinite(at)) {
    return null;
  }
  try {
    return new Date(at).toISOString();
  } catch {
    return null;
  }
}

/** Builds the report: every check in run order (a check that never ran is `skipped`, "not run"). */
export function buildReport(input: Sp1ReportInput): Sp1Report {
  const secrets = [...input.secrets];
  const checks: Sp1ReportCheck[] = SP1_CHECKS.map((check) => {
    const result = input.results[check.id];
    if (result === undefined) {
      return {
        id: check.id,
        pass: check.pass,
        title: check.title,
        outcome: 'skipped',
        evidence: {},
        note: 'not run',
        durationMs: null,
        at: null,
      };
    }
    return {
      id: check.id,
      pass: check.pass,
      title: check.title,
      outcome: result.outcome,
      evidence: redactEvidence(result.evidence, secrets),
      note: result.note === null ? null : redactText(result.note, secrets),
      durationMs:
        result.durationMs === null || !Number.isFinite(result.durationMs)
          ? null
          : Math.round(result.durationMs),
      at: isoOrNull(result.at),
    };
  });
  const count = (outcome: Sp1Outcome): number =>
    checks.filter((check) => check.outcome === outcome).length;
  return {
    report: SP1_REPORT_KIND,
    version: SP1_REPORT_VERSION,
    commit: redactText(input.commit, secrets),
    appVersion: redactText(input.appVersion, secrets),
    generatedAt: isoOrNull(input.generatedAt) ?? 'unknown',
    origin: redactText(input.origin, secrets),
    browser: redactEvidence(input.browser, secrets),
    environment: redactEvidence(input.environment, secrets),
    summary: {
      passed: count('passed'),
      failed: count('failed'),
      skipped: count('skipped'),
      info: count('info'),
      total: checks.length,
    },
    checks,
    cspViolations: input.cspViolations
      .slice(0, MAX_ARRAY)
      .map((violation) => redactEvidence(violation, secrets)),
    diagnostics: input.diagnostics.slice(0, 100).map((id) => redactText(id, secrets).slice(0, 120)),
  };
}

/** The report as pretty JSON, scrubbed once more as a whole (exact secrets and every shape rule). */
export function serializeReport(report: Sp1Report, secrets: Iterable<string> = []): string {
  return applyRules(scrubSecrets(JSON.stringify(report, null, 2), secrets));
}
