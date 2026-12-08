/**
 * Drive error classes and the pure response classifier (ADR-0004 §12, B11 Deliverable 2).
 * Messages carry only an HTTP status and a Google `reason` code: never a token, header, URL,
 * query, body or title.
 */

export type DriveErrorCode =
  | 'retryable'
  | 'auth'
  | 'storageFull'
  | 'notFound'
  | 'conflict'
  | 'fatal'
  | 'invalidPageToken'
  | 'aborted';

export class DriveError extends Error {
  readonly code: DriveErrorCode;
  /** HTTP status, or `null` for network errors, timeouts and aborts. */
  readonly status: number | null;
  /** Google error `reason` (e.g. `rateLimitExceeded`), or a local reason (`network`, `timeout`). */
  readonly reason: string | null;

  constructor(code: DriveErrorCode, status: number | null, reason: string | null) {
    super(
      `Drive request failed (${code}${status === null ? '' : ` ${String(status)}`}${reason === null ? '' : ` ${reason}`})`,
    );
    this.name = 'DriveError';
    this.code = code;
    this.status = status;
    this.reason = reason;
  }
}

/** 5xx, 408, 429, rate-limit 403, network errors and timeouts: retry with backoff. */
export class RetryableError extends DriveError {
  /** Server-requested delay from `Retry-After`, in ms. */
  readonly retryAfterMs: number | null;

  constructor(status: number | null, reason: string | null, retryAfterMs: number | null = null) {
    super('retryable', status, reason);
    this.name = 'RetryableError';
    this.retryAfterMs = retryAfterMs;
  }
}

/** 401 (expired or revoked token), no token, or an insufficient scope. */
export class AuthError extends DriveError {
  /** True when the token lacks the `drive.file` scope (→ `sync.missingPermission`). */
  readonly insufficientScope: boolean;

  constructor(status: number | null, reason: string | null, insufficientScope = false) {
    super('auth', status, reason);
    this.name = 'AuthError';
    this.insufficientScope = insufficientScope;
  }
}

/** 403 `storageQuotaExceeded` (→ `sync.driveFull`). */
export class StorageFullError extends DriveError {
  constructor(status: number | null, reason: string | null) {
    super('storageFull', status, reason);
    this.name = 'StorageFullError';
  }
}

export class NotFoundError extends DriveError {
  constructor(status: number | null, reason: string | null) {
    super('notFound', status, reason);
    this.name = 'NotFoundError';
  }
}

/**
 * A `404` on a create (multipart, or the start of a resumable session): a parent folder no longer
 * exists, so the folder tree must be rediscovered. Unlike a `404` on a chunk or a session query,
 * it never means an expired upload session.
 */
export class ParentGoneError extends NotFoundError {
  constructor(status: number | null, reason: string | null) {
    super(status, reason);
    this.name = 'ParentGoneError';
  }
}

/** A create with a client-generated id that already exists. */
export class ConflictError extends DriveError {
  constructor(status: number | null, reason: string | null) {
    super('conflict', status, reason);
    this.name = 'ConflictError';
  }
}

export class FatalError extends DriveError {
  constructor(status: number | null, reason: string | null, code: DriveErrorCode = 'fatal') {
    super(code, status, reason);
    this.name = 'FatalError';
  }
}

/** `changes.list` rejected the stored page token (→ full reconciliation, §7.7). */
export class InvalidPageTokenError extends FatalError {
  constructor(status: number | null, reason: string | null) {
    super(status, reason, 'invalidPageToken');
    this.name = 'InvalidPageTokenError';
  }
}

/** The caller aborted (engine stop, dispose, or `pushOnHide` preempting a cycle). Never retried. */
export class AbortedError extends DriveError {
  constructor() {
    super('aborted', null, null);
    this.name = 'AbortedError';
  }
}

interface GoogleErrorItem {
  readonly reason?: unknown;
  readonly location?: unknown;
  readonly message?: unknown;
}

function errorItems(body: unknown): { reasons: string[]; locations: string[]; texts: string[] } {
  const reasons: string[] = [];
  const locations: string[] = [];
  const texts: string[] = [];
  if (typeof body !== 'object' || body === null) {
    return { reasons, locations, texts };
  }
  const error = (body as { error?: unknown }).error;
  if (typeof error === 'string') {
    reasons.push(error);
    return { reasons, locations, texts };
  }
  if (typeof error !== 'object' || error === null) {
    return { reasons, locations, texts };
  }
  const e = error as { errors?: unknown; status?: unknown; message?: unknown; details?: unknown };
  if (typeof e.status === 'string') {
    reasons.push(e.status);
  }
  if (typeof e.message === 'string') {
    texts.push(e.message);
  }
  if (Array.isArray(e.errors)) {
    for (const item of e.errors as GoogleErrorItem[]) {
      if (typeof item.reason === 'string') {
        reasons.push(item.reason);
      }
      if (typeof item.location === 'string') {
        locations.push(item.location);
      }
      if (typeof item.message === 'string') {
        texts.push(item.message);
      }
    }
  }
  if (Array.isArray(e.details)) {
    for (const detail of e.details as { reason?: unknown }[]) {
      if (typeof detail.reason === 'string') {
        reasons.push(detail.reason);
      }
    }
  }
  return { reasons, locations, texts };
}

const RATE_LIMIT_REASONS = new Set([
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'dailyLimitExceeded',
  'backendError',
  'RESOURCE_EXHAUSTED',
]);
const SCOPE_REASONS = new Set([
  'insufficientPermissions',
  'insufficientScopes',
  'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
  'insufficient_scope',
]);
const CONFLICT_REASONS = new Set(['duplicate', 'fileIdInUse', 'alreadyExists', 'ALREADY_EXISTS']);

export interface ClassifyInput {
  readonly status: number;
  /** Parsed JSON error body, or `null`. */
  readonly body: unknown;
  /** `Retry-After` header value, if any. */
  readonly retryAfter?: string | null;
  /** `WWW-Authenticate` header value, if any. */
  readonly wwwAuthenticate?: string | null;
  /** True for `changes.list` (enables `InvalidPageTokenError`). */
  readonly changesList?: boolean;
  /** Wall-clock ms used to resolve an HTTP-date `Retry-After`. */
  readonly now: number;
}

/** `Retry-After` as delta-seconds or an HTTP date, in ms (≥ 0), or `null`. */
export function parseRetryAfter(value: string | null | undefined, now: number): number | null {
  if (value === null || value === undefined || value.trim() === '') {
    return null;
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) {
    return null;
  }
  return Math.max(0, at - now);
}

/** Classifies a non-2xx Drive response. Pure. */
export function classifyResponse(input: ClassifyInput): DriveError {
  const { status } = input;
  const { reasons, locations, texts } = errorItems(input.body);
  const reason =
    reasons.find((r) => r !== 'PERMISSION_DENIED' && r !== 'UNAUTHENTICATED') ?? reasons[0] ?? null;
  const retryAfterMs = parseRetryAfter(input.retryAfter, input.now);
  const has = (set: ReadonlySet<string>): boolean => reasons.some((r) => set.has(r));

  if (status === 401) {
    return new AuthError(status, reason);
  }
  if (status === 403) {
    if (reasons.includes('storageQuotaExceeded')) {
      return new StorageFullError(status, 'storageQuotaExceeded');
    }
    if (has(RATE_LIMIT_REASONS)) {
      return new RetryableError(status, reason, retryAfterMs);
    }
    if (has(SCOPE_REASONS) || /insufficient_scope/i.test(input.wwwAuthenticate ?? '')) {
      return new AuthError(status, reason ?? 'insufficientScope', true);
    }
    return new FatalError(status, reason);
  }
  if (status === 404) {
    return new NotFoundError(status, reason);
  }
  if (status === 409 || has(CONFLICT_REASONS)) {
    return new ConflictError(status, reason);
  }
  if (status === 408 || status === 429 || status >= 500) {
    return new RetryableError(status, reason, retryAfterMs);
  }
  if (
    input.changesList === true &&
    (status === 400 || status === 410) &&
    (locations.includes('pageToken') || texts.some((t) => /page ?token/i.test(t)) || status === 410)
  ) {
    return new InvalidPageTokenError(status, reason);
  }
  return new FatalError(status, reason);
}

/** An `AbortedError`, or a DOM `AbortError` (e.g. from `Scheduler.quiet` or `AbortSignal`). */
export function isAbort(error: unknown): boolean {
  return error instanceof AbortedError || (error instanceof Error && error.name === 'AbortError');
}
