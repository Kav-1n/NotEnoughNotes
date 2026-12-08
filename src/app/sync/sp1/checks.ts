import type { AuthMetaRecord } from '@/storage';
import { DRIVE_SCOPE } from '@/sync';
import {
  base64UrlEncode,
  GOOGLE_REVOKE_URL,
  GOOGLE_TOKEN_URL,
  GOOGLE_USERINFO_URL,
  PENDING_STATE_MAX_AGE_MS,
  RECONNECT_OUTCOMES,
  type AuthRedirectResult,
  type WebTokenAuth,
} from '@/sync/auth';
import {
  googleError,
  header,
  hostOf,
  probe,
  readBytes,
  readJson,
  type ProbeEnv,
  type ProbeResult,
} from './http';
import { createDpopKey, createDpopProof, summarizeTokenBody, type TokenGrant } from './pkce';
import type { Sp1CheckId, Sp1Evidence, Sp1Outcome } from './report';
import type { Sp1RunState } from './state';

/**
 * The SP1a checks (B11w Deliverable 9, SP1a amendment 2026-12-08; ADR-0004 Verification). Each check asks one
 * question of the real Google endpoints and answers with an outcome plus report-safe evidence: status codes, Google
 * error codes, hosts, header names and flags. Drive ids, tokens, codes and the email stay in memory or in
 * `sessionStorage`; the runner redacts every result before it is stored.
 */

export const SP1_FOLDER_NAME = 'NotEnoughNotes SP1 check (safe to delete)';
export const DRIVE_API = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
/** B11's `checkSession` accepts only session URIs that start with this. */
export const B11_SESSION_PREFIX = `${DRIVE_UPLOAD}?`;
/** Resumable chunks must be multiples of 256 KiB (B11 uses 4 MiB; only the multiple matters here). */
export const CHUNK_BYTES = 256 * 1024;
export const RESUMABLE_BYTES = 2 * CHUNK_BYTES + 1000;
export const PROBE_BYTES = 4096;
export const DUPLICATE_BYTES = 64;
export const PROBE_SEED = 11;
const RESUMABLE_SEED = 23;
const DUPLICATE_SEED = 7;
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const FILE_MIME = 'application/octet-stream';
const APP_PROPERTIES = { nenSp1: '1' } as const;
/** B11's `errors.ts` conflict reasons (a 409, or one of these on a status other than 401, 403 and 404). */
const CONFLICT_REASONS: ReadonlySet<string> = new Set([
  'duplicate',
  'fileIdInUse',
  'alreadyExists',
  'ALREADY_EXISTS',
]);
export const CHECKSUM_ATTEMPTS = 3;
export const CHECKSUM_RETRY_MS = 2000;
export const REVOKE_ATTEMPTS = 3;
export const REVOKE_RETRY_MS = 3000;
/** `securitypolicyviolation` events are queued as tasks; wait a little before counting them. */
export const CSP_SETTLE_MS = 250;
const SENSITIVE_URL_PARAMS = /(?:^|[?&#])(?:access_token|id_token|code|state)=/;
const encoder = new TextEncoder();

export interface Sp1Env extends ProbeEnv {
  /** Wall-clock milliseconds. */
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly randomBytes: (length: number) => Uint8Array;
  readonly subtle: SubtleCrypto;
}

/** What the page URL held when it loaded (captured, then removed from the address bar, before anything else). */
export interface Sp1Captured {
  readonly search: string;
  readonly hash: string;
}

/** Secrets for this page load only: never stored, never reported. */
export interface Sp1Memory {
  pkceCode: string | null;
  pkceVerifier: string | null;
  /** The code exchange's grant (it carries the refresh token). */
  pkceGrant: TokenGrant | null;
  /** Every access token the code + PKCE flow produced, oldest first. */
  readonly pkceAccessTokens: string[];
  readonly generatedIds: string[];
}

export function createMemory(): Sp1Memory {
  return {
    pkceCode: null,
    pkceVerifier: null,
    pkceGrant: null,
    pkceAccessTokens: [],
    generatedIds: [],
  };
}

export type Sp1RunPatch = Partial<
  Pick<Sp1RunState, 'folderId' | 'probeFileId' | 'fileIds' | 'pkce'>
>;

export interface Sp1Context {
  readonly env: Sp1Env;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly auth: WebTokenAuth;
  readonly captured: Sp1Captured;
  /** Boot step 2's answer for this page load (`completeAuthRedirect`). */
  readonly redirectResult: AuthRedirectResult;
  readonly memory: Sp1Memory;
  run(): Sp1RunState;
  /** Updates and persists the run state. */
  patch(update: Sp1RunPatch): void;
  /** Adds a value the report must never hold (ignored when shorter than 6 characters). */
  addSecret(value: string | null | undefined): void;
  /** The stored `meta.auth` record of the check page's own database (its token becomes a secret). */
  storedAuth(): Promise<AuthMetaRecord | null>;
  currentUrl(): string;
  cspCount(): number;
  cspSince(mark: number): readonly Sp1Evidence[];
  diagnosticsCount(): number;
  diagnosticsSince(mark: number): readonly string[];
}

export interface Sp1CheckOutput {
  readonly outcome: Sp1Outcome;
  readonly evidence: Readonly<Record<string, unknown>>;
  readonly note?: string | undefined;
}

export type Sp1CheckRunner = (ctx: Sp1Context) => Promise<Sp1CheckOutput> | Sp1CheckOutput;

/** Pass 1: after the first interactive sign-in (the silent renewal follows). */
export const SEGMENT_A: readonly Sp1CheckId[] = [
  'redirect.signIn',
  'auth.userinfo',
  'drive.headers',
  'drive.folder',
  'drive.generateIds',
  'drive.duplicateId',
  'drive.checksum',
  'drive.resumable',
  'drive.media',
  'drive.tidy',
];
/** Pass 2: after the code + PKCE sign-in (the revoked `prompt=none` follows). */
export const SEGMENT_C: readonly Sp1CheckId[] = [
  'pkce.signIn',
  'pkce.exchange',
  'pkce.refresh',
  'pkce.drive',
  'pkce.dpop',
  'revoke.cors',
  'revoke.accessAfter',
];
/** Pass 3: after signing in again. */
export const SEGMENT_E: readonly Sp1CheckId[] = [
  'reconsent.signIn',
  'reconsent.oldFiles',
  'cleanup',
  'final.signOut',
];
/** "Finish now" still deletes the test files and signs out. */
export const FINISH_CHECKS: readonly Sp1CheckId[] = ['cleanup', 'final.signOut'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function field(body: unknown, key: string): string | null {
  return isRecord(body) ? text(body[key]) : null;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** Deterministic test content: `(i * 31 + seed) & 0xff`. */
export function testBytes(length: number, seed: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = (i * 31 + seed) & 0xff;
  }
  return bytes;
}

export async function sha256Hex(
  bytes: Uint8Array<ArrayBuffer>,
  subtle: SubtleCrypto,
): Promise<string> {
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function sameBytes(actual: Uint8Array | null, expected: Uint8Array): boolean {
  if (actual?.length !== expected.length) {
    return false;
  }
  return actual.every((byte, index) => byte === expected[index]);
}

/** A Drive `multipart/related` body (the shape B11's client sends). */
export function multipartBody(
  metadata: Readonly<Record<string, unknown>>,
  bytes: Uint8Array,
  mime: string,
): { readonly body: Uint8Array<ArrayBuffer>; readonly contentType: string } {
  // The test bytes step by 31 per byte, so they can never contain this boundary.
  const boundary = 'nen_sp1_boundary';
  const head = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
  );
  const tail = encoder.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);
  return { body, contentType: `multipart/related; boundary=${boundary}` };
}

/** Parameter names (never values) of a `?query` or a `#fragment`, sorted. */
export function paramNames(raw: string): string[] {
  const trimmed = raw.replace(/^[?#]/, '');
  if (trimmed.length === 0) {
    return [];
  }
  return [...new Set(new URLSearchParams(trimmed).keys())].sort();
}

/** True when the address bar holds no token, code or `state`. */
export function urlScrubbed(url: string): boolean {
  return !SENSITIVE_URL_PARAMS.test(url);
}

/** A Google error code as report text: word characters, dots and dashes only. */
export function safeCode(value: string): string {
  return value.replace(/[^\w.-]/g, '').slice(0, 60);
}

export function isB11Conflict(status: number | null, reasons: readonly string[]): boolean {
  if (status === null || status === 401 || status === 403 || status === 404) {
    return false;
  }
  return status === 409 || reasons.some((reason) => CONFLICT_REASONS.has(reason));
}

function isGone(status: number | null): boolean {
  return status === 200 || status === 204 || status === 404;
}

function isRejected(status: number | null): boolean {
  return status === 400 || status === 401 || status === 403;
}

function bearer(
  token: string,
  extra: Readonly<Record<string, string>> = {},
): Record<string, string> {
  return { ...extra, Authorization: `Bearer ${token}` };
}

function fileUrl(id: string, query: string): string {
  return `${DRIVE_API}/files/${encodeURIComponent(id)}?${query}`;
}

function skipped(note: string, evidence: Readonly<Record<string, unknown>> = {}): Sp1CheckOutput {
  return { outcome: 'skipped', evidence, note };
}

const NO_TOKEN = 'No unexpired token.';

function roundTripMs(ctx: Sp1Context): number | null {
  const started = ctx.run().navStartedAt;
  return started === null ? null : Math.max(0, ctx.env.now() - started);
}

function redirectEvidence(ctx: Sp1Context): Record<string, unknown> {
  const result = ctx.redirectResult;
  return {
    handled: result.handled,
    outcome: result.handled ? result.outcome : null,
    mode: result.handled ? result.mode : null,
    responseKeys: paramNames(ctx.captured.hash),
    roundTripMs: roundTripMs(ctx),
    urlScrubbed: urlScrubbed(ctx.currentUrl()),
  };
}

async function liveToken(ctx: Sp1Context): Promise<string | null> {
  const record = await ctx.storedAuth();
  return record !== null && record.expiresAt > ctx.env.now() ? record.accessToken : null;
}

function driveGet(
  ctx: Sp1Context,
  token: string,
  url: string,
  extra: Readonly<Record<string, string>> = {},
): Promise<ProbeResult> {
  return probe(ctx.env, new Request(url, { headers: bearer(token, extra) }));
}

function driveDelete(ctx: Sp1Context, token: string, id: string): Promise<ProbeResult> {
  return probe(
    ctx.env,
    new Request(`${DRIVE_API}/files/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: bearer(token),
    }),
  );
}

function multipartCreate(
  ctx: Sp1Context,
  token: string,
  metadata: Readonly<Record<string, unknown>>,
  bytes: Uint8Array,
  fields: string,
): Promise<ProbeResult> {
  const { body, contentType } = multipartBody(metadata, bytes, FILE_MIME);
  return probe(
    ctx.env,
    new Request(`${DRIVE_UPLOAD}?uploadType=multipart&fields=${fields}`, {
      method: 'POST',
      headers: bearer(token, { 'Content-Type': contentType }),
      body,
    }),
  );
}

function tokenRequest(
  ctx: Sp1Context,
  form: Readonly<Record<string, string>>,
  extra: Readonly<Record<string, string>> = {},
): Promise<ProbeResult> {
  return probe(
    ctx.env,
    new Request(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { ...extra, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    }),
  );
}

/** Keeps a token endpoint grant in memory and marks its tokens as secrets. */
function keepGrant(ctx: Sp1Context, grant: TokenGrant | null, primary: boolean): void {
  if (grant === null) {
    return;
  }
  ctx.addSecret(grant.accessToken);
  ctx.addSecret(grant.refreshToken);
  ctx.addSecret(grant.idToken);
  ctx.memory.pkceAccessTokens.push(grant.accessToken);
  if (primary) {
    ctx.memory.pkceGrant = grant;
  }
}

function tokenFailureNote(result: ProbeResult, evidence: Sp1Evidence): string {
  if (result.status === null) {
    return "The browser could not read the token endpoint's answer (CORS or network).";
  }
  const error = typeof evidence.error === 'string' ? evidence.error : 'no error code';
  const description =
    typeof evidence.errorDescription === 'string' ? `: ${evidence.errorDescription}` : '';
  return `The token endpoint answered ${String(result.status)} (${error}${description}).`;
}

function tokenEvidence(result: ProbeResult, evidence: Sp1Evidence): Record<string, unknown> {
  return {
    status: result.status,
    error: result.error,
    errorName: result.errorName,
    corsReadable: result.status !== null,
    headerNames: result.headerNames,
    ...evidence,
  };
}

async function generateIds(
  ctx: Sp1Context,
  token: string,
  count: number,
): Promise<{ readonly result: ProbeResult; readonly ids: string[]; readonly body: unknown }> {
  const result = await driveGet(
    ctx,
    token,
    `${DRIVE_API}/files/generateIds?count=${String(count)}&space=drive&type=files`,
  );
  const body = await readJson(result);
  const raw = isRecord(body) && Array.isArray(body.ids) ? (body.ids as unknown[]) : [];
  const ids = raw.filter((id): id is string => typeof id === 'string' && id.length > 0);
  for (const id of ids) {
    ctx.addSecret(id);
  }
  return { result, ids, body };
}

async function takeId(ctx: Sp1Context, token: string): Promise<string | null> {
  if (ctx.memory.generatedIds.length === 0) {
    const { ids } = await generateIds(ctx, token, 3);
    ctx.memory.generatedIds.push(...ids);
  }
  return ctx.memory.generatedIds.shift() ?? null;
}

function addFileId(ctx: Sp1Context, id: string): void {
  const fileIds = ctx.run().fileIds;
  if (!fileIds.includes(id)) {
    ctx.patch({ fileIds: [...fileIds, id] });
  }
}

// --- Pass 1 ---------------------------------------------------------------------------------------------------

const redirectSignIn: Sp1CheckRunner = async (ctx) => {
  const stored = await ctx.storedAuth();
  const scopes = stored === null ? [] : [...stored.scopes].sort();
  const result = ctx.redirectResult;
  const evidence = {
    ...redirectEvidence(ctx),
    queryKeys: paramNames(ctx.captured.search),
    scopes,
    driveFileGranted: scopes.includes(DRIVE_SCOPE),
    expiresInS: stored === null ? null : Math.round((stored.expiresAt - ctx.env.now()) / 1000),
  };
  if (!result.handled || result.outcome !== 'ok' || stored === null) {
    return { outcome: 'failed', evidence, note: 'Google sent no token back to the page.' };
  }
  if (!scopes.includes(DRIVE_SCOPE)) {
    return {
      outcome: 'failed',
      evidence,
      note: 'The token has no drive.file scope (the Drive box was not ticked).',
    };
  }
  return { outcome: 'passed', evidence };
};

const authUserinfo: Sp1CheckRunner = async (ctx) => {
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(NO_TOKEN);
  }
  const raw = await probe(ctx.env, new Request(GOOGLE_USERINFO_URL, { headers: bearer(token) }));
  const body = await readJson(raw);
  ctx.addSecret(field(body, 'email'));
  ctx.addSecret(field(body, 'sub'));
  const verify = await ctx.auth.verify();
  const state = ctx.auth.state();
  ctx.addSecret(state.account?.email);
  ctx.addSecret(state.account?.sub);
  const evidence = {
    status: raw.status,
    error: raw.error,
    headerNames: raw.headerNames,
    bodyKeys: isRecord(body) ? Object.keys(body).sort() : [],
    emailVerified:
      isRecord(body) && typeof body.email_verified === 'boolean' ? body.email_verified : null,
    verify,
    authStatus: state.status,
    problem: ctx.auth.problem(),
  };
  return verify === 'verified'
    ? { outcome: 'passed', evidence }
    : { outcome: 'failed', evidence, note: `verify() returned ${verify}.` };
};

const driveHeaders: Sp1CheckRunner = async (ctx) => {
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(NO_TOKEN);
  }
  const result = await driveGet(ctx, token, `${DRIVE_API}/changes/startPageToken`);
  const date = header(result, 'date');
  const parsed = date === null ? Number.NaN : Date.parse(date);
  const evidence = {
    status: result.status,
    error: result.error,
    errorName: result.errorName,
    headerNames: result.headerNames,
    dateReadable: date !== null,
    dateParses: !Number.isNaN(parsed),
    dateSkewMs: Number.isNaN(parsed) ? null : Math.round(parsed - ctx.env.now()),
    ms: result.ms,
  };
  if (result.status !== 200) {
    return { outcome: 'failed', evidence, note: 'The Drive call did not succeed.' };
  }
  return date === null
    ? {
        outcome: 'failed',
        evidence,
        note: "Ruling 15: response.headers.get('Date') is null on a Drive API call (not exposed through CORS); B11 needs its fallback.",
      }
    : {
        outcome: 'passed',
        evidence,
        note: "Ruling 15: response.headers.get('Date') is non-null on a Drive API call (readable through CORS).",
      };
};

const driveFolder: Sp1CheckRunner = async (ctx) => {
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(NO_TOKEN);
  }
  if (ctx.run().folderId !== null) {
    // A reload between creating the folder and recording this check: keep the folder we have.
    return { outcome: 'passed', evidence: { reusedFolder: true } };
  }
  const result = await probe(
    ctx.env,
    new Request(`${DRIVE_API}/files?fields=id,mimeType`, {
      method: 'POST',
      headers: bearer(token, { 'Content-Type': 'application/json; charset=UTF-8' }),
      body: JSON.stringify({
        name: SP1_FOLDER_NAME,
        mimeType: FOLDER_MIME,
        appProperties: APP_PROPERTIES,
      }),
    }),
  );
  const body = await readJson(result);
  const id = field(body, 'id');
  if (id !== null) {
    ctx.addSecret(id);
    ctx.patch({ folderId: id });
  }
  const evidence = {
    status: result.status,
    error: result.error,
    errorName: result.errorName,
    idPresent: id !== null,
    mimeTypeMatches: field(body, 'mimeType') === FOLDER_MIME,
    reasons: googleError(body).reasons,
  };
  return result.status === 200 && id !== null
    ? { outcome: 'passed', evidence }
    : { outcome: 'failed', evidence, note: 'Drive did not create the test folder.' };
};

const driveGenerateIds: Sp1CheckRunner = async (ctx) => {
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(NO_TOKEN);
  }
  const { result, ids, body } = await generateIds(ctx, token, 3);
  ctx.memory.generatedIds.push(...ids);
  const evidence = {
    status: result.status,
    error: result.error,
    count: ids.length,
    idLengths: [...new Set(ids.map((id) => id.length))].sort((a, b) => a - b),
    space: field(body, 'space'),
    kind: field(body, 'kind'),
    reasons: googleError(body).reasons,
  };
  return result.status === 200 && ids.length === 3
    ? { outcome: 'passed', evidence }
    : { outcome: 'failed', evidence, note: 'Drive returned no ids.' };
};

const driveDuplicateId: Sp1CheckRunner = async (ctx) => {
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(NO_TOKEN);
  }
  const folderId = ctx.run().folderId;
  if (folderId === null) {
    return skipped('No test folder.');
  }
  const id = await takeId(ctx, token);
  if (id === null) {
    return skipped('No generated id.');
  }
  const bytes = testBytes(DUPLICATE_BYTES, DUPLICATE_SEED);
  const metadata = {
    id,
    name: 'sp1-duplicate.bin',
    parents: [folderId],
    appProperties: APP_PROPERTIES,
  };
  const first = await multipartCreate(ctx, token, metadata, bytes, 'id');
  const firstBody = await readJson(first);
  if (first.status === 200) {
    addFileId(ctx, id);
  }
  const second = await multipartCreate(ctx, token, metadata, bytes, 'id');
  const reasons = googleError(await readJson(second)).reasons;
  const conflict = isB11Conflict(second.status, reasons);
  const evidence = {
    firstStatus: first.status,
    firstKeptId: field(firstBody, 'id') === id,
    firstReasons: googleError(firstBody).reasons,
    secondStatus: second.status,
    secondError: second.error,
    secondReasons: reasons,
    b11Conflict: conflict,
  };
  if (first.status !== 200) {
    return { outcome: 'failed', evidence, note: 'The first create with a generated id failed.' };
  }
  return conflict
    ? {
        outcome: 'passed',
        evidence,
        note: 'The second create is a conflict, as B11 expects.',
      }
    : {
        outcome: 'failed',
        evidence,
        note: 'The second create with the same id was not a conflict B11 recognises.',
      };
};

const driveChecksum: Sp1CheckRunner = async (ctx) => {
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(NO_TOKEN);
  }
  const folderId = ctx.run().folderId;
  if (folderId === null) {
    return skipped('No test folder.');
  }
  const bytes = testBytes(PROBE_BYTES, PROBE_SEED);
  const expected = await sha256Hex(bytes, ctx.env.subtle);
  const create = await multipartCreate(
    ctx,
    token,
    { name: 'sp1-probe.bin', parents: [folderId], appProperties: APP_PROPERTIES },
    bytes,
    'id,size,sha256Checksum',
  );
  const created = await readJson(create);
  const id = field(created, 'id');
  if (id === null) {
    return {
      outcome: 'failed',
      evidence: { createStatus: create.status, reasons: googleError(created).reasons },
      note: 'The probe file was not created.',
    };
  }
  ctx.addSecret(id);
  ctx.patch({ probeFileId: id });
  let meta: unknown = null;
  let getStatus: number | null = null;
  let attempts = 0;
  for (let attempt = 1; attempt <= CHECKSUM_ATTEMPTS; attempt += 1) {
    attempts = attempt;
    const get = await driveGet(ctx, token, fileUrl(id, 'fields=size,sha256Checksum,md5Checksum'));
    getStatus = get.status;
    meta = await readJson(get);
    if (field(meta, 'sha256Checksum') !== null || attempt === CHECKSUM_ATTEMPTS) {
      break;
    }
    await ctx.env.sleep(CHECKSUM_RETRY_MS);
  }
  const sha = field(meta, 'sha256Checksum');
  const size = Number(field(meta, 'size') ?? Number.NaN);
  const evidence = {
    createStatus: create.status,
    createHasSha256: field(created, 'sha256Checksum') !== null,
    getStatus,
    getAttempts: attempts,
    sha256Present: sha !== null,
    sha256Matches: sha?.toLowerCase() === expected,
    sizeMatches: size === PROBE_BYTES,
    md5Present: field(meta, 'md5Checksum') !== null,
  };
  return evidence.sha256Matches && evidence.sizeMatches
    ? { outcome: 'passed', evidence }
    : {
        outcome: 'failed',
        evidence,
        note: "Drive's sha256Checksum or size does not match the uploaded bytes.",
      };
};

interface ChunkAnswer {
  readonly status: number | null;
  readonly retryStatus: number | null;
  readonly range: string | null;
  readonly result: ProbeResult;
}

function putChunk(
  ctx: Sp1Context,
  location: string,
  token: string | null,
  contentRange: string,
  body: Uint8Array<ArrayBuffer> | null,
): Promise<ProbeResult> {
  const headers: Record<string, string> = { 'Content-Range': contentRange };
  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }
  return probe(
    ctx.env,
    new Request(location, { method: 'PUT', headers, ...(body === null ? {} : { body }) }),
  );
}

/** One chunk without `Authorization`; a 401 or 403 is retried with it, to see whether the session needs it. */
async function putWithoutAuth(
  ctx: Sp1Context,
  location: string,
  token: string,
  contentRange: string,
  body: Uint8Array<ArrayBuffer> | null,
): Promise<ChunkAnswer> {
  const first = await putChunk(ctx, location, null, contentRange, body);
  if (first.status !== 401 && first.status !== 403) {
    return {
      status: first.status,
      retryStatus: null,
      range: header(first, 'range'),
      result: first,
    };
  }
  const retry = await putChunk(ctx, location, token, contentRange, body);
  return {
    status: first.status,
    retryStatus: retry.status,
    range: header(retry, 'range'),
    result: retry,
  };
}

const driveResumable: Sp1CheckRunner = async (ctx) => {
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(NO_TOKEN);
  }
  const folderId = ctx.run().folderId;
  if (folderId === null) {
    return skipped('No test folder.');
  }
  const bytes = testBytes(RESUMABLE_BYTES, RESUMABLE_SEED);
  const total = bytes.length;
  const expected = await sha256Hex(bytes, ctx.env.subtle);
  const id = await takeId(ctx, token);
  const init = await probe(
    ctx.env,
    new Request(`${DRIVE_UPLOAD}?uploadType=resumable&fields=id,size,sha256Checksum`, {
      method: 'POST',
      headers: bearer(token, {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': FILE_MIME,
        'X-Upload-Content-Length': String(total),
      }),
      body: JSON.stringify({
        ...(id === null ? {} : { id }),
        name: 'sp1-resumable.bin',
        parents: [folderId],
        appProperties: APP_PROPERTIES,
      }),
    }),
  );
  const location = header(init, 'location');
  ctx.addSecret(location);
  const evidence: Record<string, unknown> = {
    sessionStatus: init.status,
    sessionError: init.error,
    sessionHeaderNames: init.headerNames,
    locationReadable: location !== null,
    locationHost: hostOf(location),
    locationMatchesB11Prefix: location?.startsWith(B11_SESSION_PREFIX) === true,
    hasUploadId: location !== null && /[?&]upload_id=/.test(location),
    usedGeneratedId: id !== null,
  };
  if (init.status !== 200 || location === null) {
    return {
      outcome: 'failed',
      evidence,
      note:
        init.status === 200
          ? 'The session URI (Location) is not readable from the browser (CORS).'
          : 'Drive did not open a resumable session.',
    };
  }
  if (id !== null) {
    addFileId(ctx, id);
  }
  const first = await putChunk(
    ctx,
    location,
    token,
    `bytes 0-${String(CHUNK_BYTES - 1)}/${String(total)}`,
    bytes.slice(0, CHUNK_BYTES),
  );
  evidence.chunk1Status = first.status;
  evidence.chunk1RangeReadable = header(first, 'range') !== null;
  evidence.chunk1Range = header(first, 'range');
  const second = await putWithoutAuth(
    ctx,
    location,
    token,
    `bytes ${String(CHUNK_BYTES)}-${String(2 * CHUNK_BYTES - 1)}/${String(total)}`,
    bytes.slice(CHUNK_BYTES, 2 * CHUNK_BYTES),
  );
  evidence.chunk2Status = second.status;
  evidence.chunk2RetryWithAuthStatus = second.retryStatus;
  evidence.chunk2Range = second.range;
  const query = await putWithoutAuth(ctx, location, token, `bytes */${String(total)}`, null);
  evidence.queryStatus = query.status;
  evidence.queryRetryWithAuthStatus = query.retryStatus;
  evidence.queryRange = query.range;
  const last = await putWithoutAuth(
    ctx,
    location,
    token,
    `bytes ${String(2 * CHUNK_BYTES)}-${String(total - 1)}/${String(total)}`,
    bytes.slice(2 * CHUNK_BYTES),
  );
  const done = await readJson(last.result);
  const finalId = field(done, 'id');
  if (finalId !== null) {
    ctx.addSecret(finalId);
    addFileId(ctx, finalId);
  }
  const sha = field(done, 'sha256Checksum');
  evidence.finalStatus = last.status;
  evidence.finalRetryWithAuthStatus = last.retryStatus;
  evidence.finalKeptGeneratedId = id !== null && finalId === id;
  evidence.finalSizeMatches = Number(field(done, 'size') ?? Number.NaN) === total;
  evidence.finalSha256Matches = sha === null ? null : sha.toLowerCase() === expected;
  const completedWithoutAuth =
    first.status === 308 &&
    second.status === 308 &&
    query.status === 308 &&
    (last.status === 200 || last.status === 201);
  if (
    completedWithoutAuth &&
    evidence.finalSizeMatches === true &&
    evidence.finalSha256Matches !== false
  ) {
    return {
      outcome: 'passed',
      evidence,
      note: 'Chunks after the first went through without Authorization; the session URI alone carries the upload.',
    };
  }
  const neededAuth = [second, query, last].some((step) => step.retryStatus !== null);
  return {
    outcome: 'failed',
    evidence,
    note: neededAuth
      ? 'The session URI alone was not enough: a chunk without Authorization was rejected.'
      : 'The resumable upload did not complete as expected (see the statuses).',
  };
};

const driveMedia: Sp1CheckRunner = async (ctx) => {
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(NO_TOKEN);
  }
  const id = ctx.run().probeFileId;
  if (id === null) {
    return skipped('No probe file.');
  }
  const url = fileUrl(id, 'alt=media');
  const expected = testBytes(PROBE_BYTES, PROBE_SEED);
  const mark = ctx.cspCount();
  const manual = await probe(
    ctx.env,
    new Request(url, { headers: bearer(token), redirect: 'manual' }),
  );
  const follow = await probe(ctx.env, new Request(url, { headers: bearer(token) }));
  const bytes = await readBytes(follow);
  const ranged = await driveGet(ctx, token, url, { Range: 'bytes=0-99' });
  const rangeBytes = await readBytes(ranged);
  await ctx.env.sleep(CSP_SETTLE_MS);
  const violations = ctx.cspSince(mark);
  const evidence = {
    manualStatus: manual.status,
    manualType: manual.type,
    redirectsElsewhere: manual.type === 'opaqueredirect',
    followStatus: follow.status,
    followError: follow.error,
    followErrorName: follow.errorName,
    followRedirected: follow.redirected,
    followFinalHost: follow.finalHost,
    bytesMatch: sameBytes(bytes, expected),
    rangeStatus: ranged.status,
    rangeLength: rangeBytes?.length ?? null,
    rangeBytesMatch: sameBytes(rangeBytes, expected.slice(0, 100)),
    contentRangeReadable: header(ranged, 'content-range') !== null,
    cspViolations: violations.length,
    cspBlocked: violations.map((violation) => violation.blocked ?? null),
  };
  if (follow.status === 200 && evidence.bytesMatch && violations.length === 0) {
    return {
      outcome: 'passed',
      evidence,
      note: follow.redirected
        ? `The download was redirected to ${follow.finalHost ?? 'an unknown host'} and allowed by the CSP.`
        : 'The download stays on www.googleapis.com (no redirect).',
    };
  }
  return {
    outcome: 'failed',
    evidence,
    note:
      violations.length > 0
        ? 'The CSP blocked the media download (Drive redirected it to another host).'
        : 'The media download did not return the uploaded bytes.',
  };
};

const driveTidy: Sp1CheckRunner = async (ctx) => {
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(NO_TOKEN);
  }
  const ids = ctx.run().fileIds;
  if (ids.length === 0) {
    return skipped('No pass 1 files to delete.');
  }
  const statuses: (number | null)[] = [];
  const remaining: string[] = [];
  for (const id of ids) {
    const result = await driveDelete(ctx, token, id);
    statuses.push(result.status);
    if (!isGone(result.status)) {
      remaining.push(id);
    }
  }
  ctx.patch({ fileIds: remaining });
  const evidence = {
    statuses,
    deleted: ids.length - remaining.length,
    remaining: remaining.length,
  };
  return remaining.length === 0
    ? { outcome: 'passed', evidence }
    : {
        outcome: 'failed',
        evidence,
        note: 'Some files were not deleted; cleanup deletes them with the folder.',
      };
};

const authPromptNone: Sp1CheckRunner = async (ctx) => {
  const result = ctx.redirectResult;
  if (!result.handled) {
    return {
      outcome: 'failed',
      evidence: { ...redirectEvidence(ctx), response: 'none' },
      note: 'No answer from Google reached the page.',
    };
  }
  const verify = result.outcome === 'ok' ? await ctx.auth.verify() : null;
  const stored = await ctx.storedAuth();
  const before = ctx.run().oldExpiresAt;
  const evidence = {
    ...redirectEvidence(ctx),
    verify,
    expiresAdvanced: stored !== null && before !== null ? stored.expiresAt > before : null,
  };
  return result.outcome === 'ok' && result.mode === 'silent' && verify === 'verified'
    ? { outcome: 'passed', evidence }
    : { outcome: 'failed', evidence, note: `prompt=none came back with ${result.outcome}.` };
};

// --- Pass 2 ---------------------------------------------------------------------------------------------------

const pkceSignIn: Sp1CheckRunner = (ctx) => {
  const params = new URLSearchParams(ctx.captured.search.replace(/^\?/, ''));
  const code = text(params.get('code'));
  const state = text(params.get('state'));
  const error = text(params.get('error'));
  const pending = ctx.run().pkce;
  ctx.addSecret(code);
  ctx.addSecret(state);
  ctx.addSecret(pending?.state);
  ctx.addSecret(pending?.verifier);
  const age = pending === null ? null : ctx.env.now() - pending.createdAt;
  const fresh = age !== null && age >= 0 && age < PENDING_STATE_MAX_AGE_MS;
  const stateMatches = pending !== null && state === pending.state;
  if (code !== null && pending !== null && stateMatches && fresh) {
    ctx.memory.pkceCode = code;
    ctx.memory.pkceVerifier = pending.verifier;
  }
  ctx.patch({ pkce: null });
  const scopes = (params.get('scope') ?? '')
    .split(/\s+/)
    .filter((scope) => scope.length > 0)
    .sort();
  const evidence = {
    queryKeys: paramNames(ctx.captured.search),
    codePresent: code !== null,
    stateMatches,
    fresh,
    error: error === null ? null : safeCode(error),
    scopes,
    driveFileGranted: scopes.includes(DRIVE_SCOPE),
    roundTripMs: roundTripMs(ctx),
    urlScrubbed: urlScrubbed(ctx.currentUrl()),
  };
  return code !== null && stateMatches && fresh
    ? { outcome: 'passed', evidence }
    : {
        outcome: 'failed',
        evidence,
        note: 'No usable code: missing, or its state did not match a fresh pending sign-in.',
      };
};

const pkceExchange: Sp1CheckRunner = async (ctx) => {
  const { pkceCode: code, pkceVerifier: verifier } = ctx.memory;
  if (code === null || verifier === null) {
    return skipped('No code from pass 2.');
  }
  const result = await tokenRequest(ctx, {
    grant_type: 'authorization_code',
    code,
    client_id: ctx.clientId,
    redirect_uri: ctx.redirectUri,
    code_verifier: verifier,
  });
  const summary = summarizeTokenBody(await readJson(result));
  keepGrant(ctx, summary.grant, true);
  const evidence = tokenEvidence(result, summary.evidence);
  return summary.grant === null
    ? { outcome: 'failed', evidence, note: tokenFailureNote(result, summary.evidence) }
    : {
        outcome: 'passed',
        evidence,
        note: 'Google exchanged the code from the browser without a client secret.',
      };
};

const pkceRefresh: Sp1CheckRunner = async (ctx) => {
  const grant = ctx.memory.pkceGrant;
  if (grant === null) {
    return skipped('No grant from the code exchange.');
  }
  if (grant.refreshToken === null) {
    return {
      outcome: 'failed',
      evidence: { refreshTokenPresent: false },
      note: 'The code exchange returned no refresh token.',
    };
  }
  const result = await tokenRequest(ctx, {
    grant_type: 'refresh_token',
    refresh_token: grant.refreshToken,
    client_id: ctx.clientId,
  });
  const summary = summarizeTokenBody(await readJson(result));
  keepGrant(ctx, summary.grant, false);
  const evidence = tokenEvidence(result, summary.evidence);
  return summary.grant === null
    ? { outcome: 'failed', evidence, note: tokenFailureNote(result, summary.evidence) }
    : { outcome: 'passed', evidence };
};

const pkceDrive: Sp1CheckRunner = async (ctx) => {
  const token = ctx.memory.pkceAccessTokens.at(-1) ?? null;
  if (token === null) {
    return skipped('No token from the code exchange.');
  }
  const result = await driveGet(ctx, token, `${DRIVE_API}/changes/startPageToken`);
  const probeId = ctx.run().probeFileId;
  const probeMeta =
    probeId === null ? null : await driveGet(ctx, token, fileUrl(probeId, 'fields=id'));
  const evidence = {
    status: result.status,
    error: result.error,
    probeStatus: probeMeta === null ? null : probeMeta.status,
  };
  return result.status === 200
    ? { outcome: 'passed', evidence }
    : { outcome: 'failed', evidence, note: 'The exchanged token could not call Drive.' };
};

const pkceDpop: Sp1CheckRunner = async (ctx) => {
  const { memory } = ctx;
  let grantType: 'authorization_code' | 'refresh_token';
  let form: Record<string, string>;
  const refreshToken = memory.pkceGrant?.refreshToken ?? null;
  if (memory.pkceGrant === null && memory.pkceCode !== null && memory.pkceVerifier !== null) {
    grantType = 'authorization_code';
    form = {
      grant_type: grantType,
      code: memory.pkceCode,
      client_id: ctx.clientId,
      redirect_uri: ctx.redirectUri,
      code_verifier: memory.pkceVerifier,
    };
  } else if (refreshToken !== null) {
    grantType = 'refresh_token';
    form = { grant_type: grantType, refresh_token: refreshToken, client_id: ctx.clientId };
  } else {
    return skipped('No code or refresh token to try DPoP with.');
  }
  let proof: string;
  let keyExtractable: boolean;
  try {
    const key = await createDpopKey(ctx.env.subtle);
    keyExtractable = key.privateKey.extractable;
    proof = await createDpopProof(
      key,
      {
        htm: 'POST',
        htu: GOOGLE_TOKEN_URL,
        jti: base64UrlEncode(ctx.env.randomBytes(16)),
        iat: Math.floor(ctx.env.now() / 1000),
      },
      ctx.env.subtle,
    );
  } catch (error: unknown) {
    return {
      outcome: 'failed',
      evidence: { grantType, keyError: errorName(error) },
      note: 'WebCrypto could not make a non-extractable ES256 key or a DPoP proof.',
    };
  }
  ctx.addSecret(proof);
  const result = await tokenRequest(ctx, form, { DPoP: proof });
  const summary = summarizeTokenBody(await readJson(result));
  keepGrant(ctx, summary.grant, false);
  const tokenType = summary.grant?.tokenType ?? null;
  const evidence = {
    grantType,
    codeSentBefore: grantType === 'authorization_code',
    keyExtractable,
    dpopNonceReadable: header(result, 'dpop-nonce') !== null,
    ...tokenEvidence(result, summary.evidence),
  };
  if (tokenType?.toLowerCase() === 'dpop') {
    return { outcome: 'passed', evidence, note: 'Google issued a DPoP-bound token.' };
  }
  if (result.status === null) {
    return {
      outcome: 'failed',
      evidence,
      note: 'The browser could not send a token request with a DPoP header, or read its answer (CORS).',
    };
  }
  return {
    outcome: 'info',
    evidence,
    note:
      summary.grant === null
        ? `No token: ${tokenFailureNote(result, summary.evidence)}`
        : `Google ignored the DPoP proof (token type ${tokenType ?? 'none'}).`,
  };
};

const revokeCors: Sp1CheckRunner = async (ctx) => {
  const stored = await ctx.storedAuth();
  const pkceRefreshToken = ctx.memory.pkceGrant?.refreshToken ?? null;
  const pkceAccess = ctx.memory.pkceAccessTokens.at(-1) ?? null;
  let tokenKind: string;
  let token: string;
  // The app revokes its stored access token on sign-out, so that token goes first while it is unexpired.
  if (stored !== null && stored.expiresAt > ctx.env.now()) {
    tokenKind = 'tokenFlowAccess';
    token = stored.accessToken;
  } else if (pkceRefreshToken !== null) {
    tokenKind = 'pkceRefresh';
    token = pkceRefreshToken;
  } else if (pkceAccess !== null) {
    tokenKind = 'pkceAccess';
    token = pkceAccess;
  } else {
    return skipped('No token to revoke.');
  }
  const form = new URLSearchParams({ token }).toString();
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const result = await probe(
    ctx.env,
    new Request(GOOGLE_REVOKE_URL, { method: 'POST', headers, body: form }),
  );
  const noCors =
    result.status === null
      ? await probe(
          ctx.env,
          new Request(GOOGLE_REVOKE_URL, { method: 'POST', mode: 'no-cors', headers, body: form }),
        )
      : null;
  const evidence = {
    tokenKind,
    status: result.status,
    error: result.error,
    errorName: result.errorName,
    corsReadable: result.status !== null,
    headerNames: result.headerNames,
    reasons: googleError(await readJson(result)).reasons,
    noCorsSent: noCors === null ? null : noCors.error === null,
    noCorsType: noCors === null ? null : noCors.type,
  };
  if (result.status === 200) {
    return {
      outcome: 'passed',
      evidence,
      note: 'The revoke endpoint answered 200, readable from the browser.',
    };
  }
  return {
    outcome: 'failed',
    evidence,
    note:
      result.status === null
        ? 'The browser cannot read the revoke answer (CORS); it was sent again without reading the answer.'
        : `The revoke endpoint answered ${String(result.status)}.`,
  };
};

const revokeAccessAfter: Sp1CheckRunner = async (ctx) => {
  const stored = await ctx.storedAuth();
  const tokens: { readonly kind: string; readonly token: string }[] = [];
  const storedExpired = stored === null ? null : stored.expiresAt <= ctx.env.now();
  if (stored !== null) {
    tokens.push({ kind: 'tokenFlowAccess', token: stored.accessToken });
  }
  ctx.memory.pkceAccessTokens.forEach((token, index) => {
    tokens.push({ kind: `pkceAccess${String(index + 1)}`, token });
  });
  const refreshToken = ctx.memory.pkceGrant?.refreshToken ?? null;
  if (tokens.length === 0 && refreshToken === null) {
    return skipped('No token from before the revoke.');
  }
  const checked: Record<string, unknown>[] = [];
  let allRejected = true;
  for (const { kind, token } of tokens) {
    const statuses: (number | null)[] = [];
    let wwwAuthenticateReadable = false;
    for (let attempt = 1; attempt <= REVOKE_ATTEMPTS; attempt += 1) {
      const result = await driveGet(ctx, token, `${DRIVE_API}/changes/startPageToken`);
      statuses.push(result.status);
      wwwAuthenticateReadable ||= header(result, 'www-authenticate') !== null;
      if (isRejected(result.status) || attempt === REVOKE_ATTEMPTS) {
        break;
      }
      await ctx.env.sleep(REVOKE_RETRY_MS);
    }
    const rejected = isRejected(statuses.at(-1) ?? null);
    allRejected &&= rejected;
    checked.push({ kind, statuses, rejected, wwwAuthenticateReadable });
  }
  let refresh: Record<string, unknown> | null = null;
  if (refreshToken !== null) {
    const result = await tokenRequest(ctx, {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: ctx.clientId,
    });
    const summary = summarizeTokenBody(await readJson(result));
    ctx.addSecret(summary.grant?.accessToken);
    const rejected = summary.grant === null && result.status !== null && result.status >= 400;
    allRejected &&= rejected;
    refresh = { status: result.status, error: summary.evidence.error ?? null, rejected };
  }
  const evidence = { tokens: checked, refresh, tokenFlowAccessExpiredBefore: storedExpired };
  return allRejected
    ? { outcome: 'passed', evidence, note: 'Every token from before the revoke is rejected.' }
    : { outcome: 'failed', evidence, note: 'A token from before the revoke still works.' };
};

const revokePromptNone: Sp1CheckRunner = (ctx) => {
  const result = ctx.redirectResult;
  const evidence = redirectEvidence(ctx);
  if (!result.handled) {
    return { outcome: 'failed', evidence, note: 'No answer from Google reached the page.' };
  }
  if (RECONNECT_OUTCOMES.includes(result.outcome)) {
    return {
      outcome: 'passed',
      evidence,
      note: `prompt=none failed with ${result.outcome}, as expected after the revoke.`,
    };
  }
  return {
    outcome: 'failed',
    evidence,
    note:
      result.outcome === 'ok'
        ? 'Google issued a token without asking: the revoke did not remove the grant.'
        : `prompt=none came back with ${result.outcome}.`,
  };
};

// --- Pass 3 ---------------------------------------------------------------------------------------------------

const reconsentSignIn: Sp1CheckRunner = async (ctx) => {
  const result = ctx.redirectResult;
  const stored = await ctx.storedAuth();
  const scopes = stored === null ? [] : [...stored.scopes].sort();
  const ok = result.handled && result.outcome === 'ok';
  const verify = ok ? await ctx.auth.verify() : null;
  const token = ok ? await liveToken(ctx) : null;
  const drive =
    token === null ? null : await driveGet(ctx, token, `${DRIVE_API}/changes/startPageToken`);
  const evidence = {
    ...redirectEvidence(ctx),
    verify,
    scopes,
    driveFileGranted: scopes.includes(DRIVE_SCOPE),
    driveStatus: drive === null ? null : drive.status,
  };
  return ok && verify === 'verified' && drive?.status === 200
    ? { outcome: 'passed', evidence }
    : {
        outcome: 'failed',
        evidence,
        note: 'Signing in again did not give a verified token that can call Drive.',
      };
};

const reconsentOldFiles: Sp1CheckRunner = async (ctx) => {
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(NO_TOKEN);
  }
  const { folderId, probeFileId } = ctx.run();
  if (folderId === null || probeFileId === null) {
    return skipped('No test files left from pass 1.');
  }
  const folder = await driveGet(ctx, token, fileUrl(folderId, 'fields=id,trashed'));
  const meta = await driveGet(ctx, token, fileUrl(probeFileId, 'fields=id,size'));
  const media = await driveGet(ctx, token, fileUrl(probeFileId, 'alt=media'));
  const bytesMatch = sameBytes(await readBytes(media), testBytes(PROBE_BYTES, PROBE_SEED));
  const evidence = {
    folderStatus: folder.status,
    folderReasons: googleError(await readJson(folder)).reasons,
    probeStatus: meta.status,
    mediaStatus: media.status,
    bytesMatch,
  };
  if (folder.status === 200 && meta.status === 200 && media.status === 200 && bytesMatch) {
    return {
      outcome: 'passed',
      evidence,
      note: 'Files created before the revoke stay readable after re-consent (drive.file).',
    };
  }
  return {
    outcome: 'failed',
    evidence,
    note:
      folder.status === 404 && meta.status === 404
        ? 'Files created before the revoke are invisible after re-consent: B11 would start a new Drive library (local notes stay).'
        : 'The files from before the revoke did not read back as expected (see the statuses).',
  };
};

const cleanup: Sp1CheckRunner = async (ctx) => {
  const { folderId, probeFileId, fileIds } = ctx.run();
  if (folderId === null && probeFileId === null && fileIds.length === 0) {
    return skipped('Nothing to delete.');
  }
  const token = await liveToken(ctx);
  if (token === null) {
    return skipped(`No usable token: delete the Drive folder "${SP1_FOLDER_NAME}" by hand.`);
  }
  const leftovers = [...(probeFileId === null ? [] : [probeFileId]), ...fileIds];
  const leftoverStatuses: (number | null)[] = [];
  for (const id of leftovers) {
    leftoverStatuses.push((await driveDelete(ctx, token, id)).status);
  }
  let folderDeleteStatus: number | null = null;
  let folderGetStatus: number | null = null;
  if (folderId !== null) {
    folderDeleteStatus = (await driveDelete(ctx, token, folderId)).status;
    folderGetStatus = (await driveGet(ctx, token, fileUrl(folderId, 'fields=id'))).status;
  }
  // A 404 on the delete may only mean this sign-in cannot see the folder, so the folder counts as gone only
  // after a delete that succeeded and a read that no longer finds it.
  const folderDeleted =
    folderDeleteStatus !== null && folderDeleteStatus >= 200 && folderDeleteStatus < 300;
  const folderGone = folderId === null || (folderDeleted && folderGetStatus === 404);
  const gone = folderGone && (folderId !== null || leftoverStatuses.every(isGone));
  if (gone) {
    ctx.patch({ folderId: null, probeFileId: null, fileIds: [] });
  }
  const evidence = { leftoverStatuses, folderDeleteStatus, folderGetStatus, folderGone };
  if (gone) {
    return { outcome: 'passed', evidence, note: 'The test folder and its files are deleted.' };
  }
  return {
    outcome: 'failed',
    evidence,
    note:
      folderDeleteStatus === 404
        ? `This sign-in cannot see the test folder: delete the Drive folder "${SP1_FOLDER_NAME}" by hand.`
        : `Delete the Drive folder "${SP1_FOLDER_NAME}" by hand.`,
  };
};

const finalSignOut: Sp1CheckRunner = async (ctx) => {
  const mark = ctx.diagnosticsCount();
  const statusBefore = ctx.auth.state().status;
  if (statusBefore === 'signedOut' && (await ctx.storedAuth()) === null) {
    return skipped('Not signed in.');
  }
  await ctx.auth.signOut();
  const stored = await ctx.storedAuth();
  const revoke = ctx.diagnosticsSince(mark).find((id) => id.startsWith('auth.revoke')) ?? null;
  const evidence = {
    statusBefore,
    statusAfter: ctx.auth.state().status,
    metaAuthCleared: stored === null,
    revoke,
  };
  return stored === null
    ? { outcome: 'passed', evidence }
    : { outcome: 'failed', evidence, note: 'The token is still stored after sign-out.' };
};

export const SP1_CHECK_RUNNERS: Readonly<Record<Sp1CheckId, Sp1CheckRunner>> = {
  'redirect.signIn': redirectSignIn,
  'auth.userinfo': authUserinfo,
  'drive.headers': driveHeaders,
  'drive.folder': driveFolder,
  'drive.generateIds': driveGenerateIds,
  'drive.duplicateId': driveDuplicateId,
  'drive.checksum': driveChecksum,
  'drive.resumable': driveResumable,
  'drive.media': driveMedia,
  'drive.tidy': driveTidy,
  'auth.promptNone': authPromptNone,
  'pkce.signIn': pkceSignIn,
  'pkce.exchange': pkceExchange,
  'pkce.refresh': pkceRefresh,
  'pkce.drive': pkceDrive,
  'pkce.dpop': pkceDpop,
  'revoke.cors': revokeCors,
  'revoke.accessAfter': revokeAccessAfter,
  'revoke.promptNone': revokePromptNone,
  'reconsent.signIn': reconsentSignIn,
  'reconsent.oldFiles': reconsentOldFiles,
  cleanup,
  'final.signOut': finalSignOut,
};
