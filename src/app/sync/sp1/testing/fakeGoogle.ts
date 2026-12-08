/**
 * A fake Google for the SP1a check page's tests (B11w Deliverable 9): OAuth authorize, token, revoke, userinfo,
 * Drive v3 metadata and uploads, with one grant per account that a revoke ends. Vitest drives it through the
 * runner's `env.fetch`; the local Playwright run (`e2e/sp1/`) answers `page.route` with it, so no request ever
 * reaches Google. Web-standard APIs only (it type-checks in the app and the Node projects). Test support: nothing
 * in the app imports it.
 */

const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const USERINFO_EMAIL_SCOPE = 'https://www.googleapis.com/auth/userinfo.email';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const TOKEN_SECONDS = 3599;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface FakeGoogleOptions {
  /** The page origin allowed by CORS. */
  readonly origin?: string;
  readonly email?: string;
  readonly sub?: string;
  readonly now?: () => number;
  /** `clientSecretMissing`: the token endpoint answers a secretless exchange the way it does for Web clients. */
  readonly exchange?: 'ok' | 'clientSecretMissing';
  /** `false`: the consent screen's Drive box stays unticked. */
  readonly grantDrive?: boolean;
  /** `false`: responses carry no `Date` header. */
  readonly sendDate?: boolean;
  /** `false`: files from a revoked grant are invisible to the next one. */
  readonly oldFilesAfterReconsent?: boolean;
  /** `false`: a resumable chunk without `Authorization` is rejected with 401. */
  readonly sessionWithoutAuth?: boolean;
}

interface Grant {
  readonly id: number;
  readonly scopes: readonly string[];
  revoked: boolean;
}

interface AccessToken {
  readonly grant: Grant;
  readonly expiresAt: number;
}

interface PendingCode {
  readonly grant: Grant;
  readonly challenge: string | null;
  readonly redirectUri: string;
  used: boolean;
}

interface FakeFile {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly parents: readonly string[];
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly grant: Grant;
}

interface UploadSession {
  readonly metadata: Record<string, unknown>;
  readonly total: number;
  readonly fields: string;
  readonly grant: Grant;
  received: Uint8Array;
}

export interface FakeGoogle {
  /** Answers one API request (`www.googleapis.com`, `oauth2.googleapis.com`), including CORS preflights. */
  handle(request: Request): Promise<Response>;
  /** Google's answer to an authorize navigation: the URL it sends the browser back to. */
  authorize(url: string): string;
  /** Files that exist now (not deleted). */
  liveFileCount(): number;
  /** Every token, code and id it handed out, plus the account (none of it may reach a report). */
  secrets(): readonly string[];
  /** `METHOD host/path` of each API request, in order (no query). */
  readonly calls: readonly string[];
  readonly authorizeRequests: readonly URL[];
}

function randomText(length: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map((byte) => alphabet[byte % alphabet.length] ?? 'A').join('');
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', copy));
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
}

function fromLatin1(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    out[i] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

/** Splits a `multipart/related` body into its JSON metadata and its media bytes. */
function parseMultipart(
  body: Uint8Array,
  contentType: string,
): { readonly metadata: Record<string, unknown>; readonly media: Uint8Array } | null {
  const boundary = /boundary=([^;]+)/.exec(contentType)?.[1]?.trim();
  if (boundary === undefined) {
    return null;
  }
  const text = latin1(body);
  const parts = text.split(`--${boundary}`).slice(1, -1);
  const content = parts.map((part) => {
    const split = part.indexOf('\r\n\r\n');
    return split < 0 ? '' : part.slice(split + 4).replace(/\r\n$/, '');
  });
  const [json, media] = content;
  if (json === undefined || media === undefined) {
    return null;
  }
  try {
    const metadata: unknown = JSON.parse(decoder.decode(fromLatin1(json)));
    return isRecord(metadata) ? { metadata, media: fromLatin1(media) } : null;
  } catch {
    return null;
  }
}

export function createFakeGoogle(options: FakeGoogleOptions = {}): FakeGoogle {
  const origin = options.origin ?? 'http://localhost:5878';
  const email = options.email ?? 'sp1.tester@example.com';
  const sub = options.sub ?? '109876543210987654321';
  const now = options.now ?? (() => Date.now());
  const grantDrive = options.grantDrive ?? true;
  const sendDate = options.sendDate ?? true;
  const oldFilesAfterReconsent = options.oldFilesAfterReconsent ?? true;
  const sessionWithoutAuth = options.sessionWithoutAuth ?? true;
  const issued: string[] = [email, sub];
  const calls: string[] = [];
  const authorizeRequests: URL[] = [];
  const accessTokens = new Map<string, AccessToken>();
  const refreshTokens = new Map<string, Grant>();
  const codes = new Map<string, PendingCode>();
  const files = new Map<string, FakeFile>();
  const reservedIds = new Set<string>();
  const sessions = new Map<string, UploadSession>();
  let activeGrant: Grant | null = null;
  let grantCount = 0;
  let clientId: string | null = null;

  const remember = (value: string): string => {
    issued.push(value);
    return value;
  };

  const newAccessToken = (grant: Grant): string => {
    const token = remember(`ya29.fake-${randomText(40)}`);
    accessTokens.set(token, { grant, expiresAt: now() + TOKEN_SECONDS * 1000 });
    return token;
  };

  const idToken = (): string =>
    remember(
      `${base64Url(encoder.encode('{"alg":"RS256","typ":"JWT"}'))}.${base64Url(
        encoder.encode(JSON.stringify({ sub, email, aud: clientId })),
      )}.${randomText(43)}`,
    );

  const corsHeaders = (extra: Record<string, string> = {}): Headers => {
    const headers = new Headers(extra);
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set(
      'Access-Control-Expose-Headers',
      'Date, Location, Range, Content-Range, Content-Length, WWW-Authenticate',
    );
    headers.set('Vary', 'Origin');
    if (sendDate) {
      headers.set('Date', new Date(now()).toUTCString());
    }
    return headers;
  };

  const json = (status: number, body: unknown, extra: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: corsHeaders({ 'Content-Type': 'application/json; charset=UTF-8', ...extra }),
    });

  const empty = (status: number, extra: Record<string, string> = {}): Response =>
    new Response(null, { status, headers: corsHeaders(extra) });

  const driveError = (status: number, reason: string, message: string): Response =>
    json(
      status,
      { error: { code: status, message, errors: [{ domain: 'global', reason, message }] } },
      status === 401 ? { 'WWW-Authenticate': 'Bearer realm="https://accounts.google.com/"' } : {},
    );

  const oauthError = (status: number, error: string, description: string): Response =>
    json(status, { error, error_description: description });

  /** The grant behind a `Bearer` token, or the error response to send. */
  const bearerGrant = (request: Request, needDrive: boolean): Grant | Response => {
    const header = request.headers.get('Authorization') ?? '';
    const token = /^Bearer (.+)$/.exec(header)?.[1] ?? '';
    const entry = accessTokens.get(token);
    if (entry === undefined || entry.grant.revoked || entry.expiresAt <= now()) {
      return driveError(401, 'authError', 'Request had invalid authentication credentials.');
    }
    if (needDrive && !entry.grant.scopes.includes(DRIVE_FILE_SCOPE)) {
      return driveError(403, 'insufficientPermissions', 'Insufficient Permission.');
    }
    return entry.grant;
  };

  const visible = (file: FakeFile, grant: Grant): boolean =>
    oldFilesAfterReconsent || file.grant === grant;

  const pick = (file: FakeFile, fields: string): Record<string, unknown> => {
    const all: Record<string, unknown> = {
      kind: 'drive#file',
      id: file.id,
      name: file.name,
      mimeType: file.mimeType,
      parents: file.parents,
      trashed: false,
      size: String(file.bytes.length),
      sha256Checksum: file.sha256,
      md5Checksum: file.sha256.slice(0, 32),
    };
    if (file.mimeType === FOLDER_MIME) {
      delete all.size;
      delete all.sha256Checksum;
      delete all.md5Checksum;
    }
    const wanted = fields.split(',').filter((name) => name.length > 0);
    if (wanted.length === 0) {
      return { kind: all.kind, id: all.id, name: all.name, mimeType: all.mimeType };
    }
    return Object.fromEntries(
      wanted.filter((name) => name in all).map((name) => [name, all[name]]),
    );
  };

  const createFile = async (
    grant: Grant,
    metadata: Record<string, unknown>,
    bytes: Uint8Array,
  ): Promise<FakeFile | Response> => {
    const requested = typeof metadata.id === 'string' ? metadata.id : null;
    if (requested !== null && files.has(requested)) {
      return driveError(409, 'duplicate', 'A file already exists with the provided ID.');
    }
    if (requested !== null && !reservedIds.has(requested)) {
      return driveError(400, 'invalid', 'The provided file ID is not usable.');
    }
    const parents = Array.isArray(metadata.parents)
      ? metadata.parents.filter((id): id is string => typeof id === 'string')
      : [];
    for (const parent of parents) {
      const folder = files.get(parent);
      if (folder === undefined || !visible(folder, grant)) {
        return driveError(404, 'notFound', 'File not found: .');
      }
    }
    const id = requested ?? remember(`1${randomText(32)}`);
    const file: FakeFile = {
      id,
      name: typeof metadata.name === 'string' ? metadata.name : 'Untitled',
      mimeType:
        typeof metadata.mimeType === 'string' ? metadata.mimeType : 'application/octet-stream',
      parents,
      bytes,
      sha256: hex(await sha256(bytes)),
      grant,
    };
    files.set(id, file);
    return file;
  };

  const deleteTree = (id: string): void => {
    files.delete(id);
    for (const file of [...files.values()]) {
      if (file.parents.includes(id)) {
        deleteTree(file.id);
      }
    }
  };

  const handleToken = async (request: Request): Promise<Response> => {
    const form = new URLSearchParams(await request.text());
    if (form.get('client_id') !== clientId) {
      return oauthError(401, 'invalid_client', 'The OAuth client was not found.');
    }
    const grantType = form.get('grant_type');
    if (grantType === 'authorization_code') {
      const pending = codes.get(form.get('code') ?? '');
      if (pending === undefined || pending.used || pending.grant.revoked) {
        return oauthError(400, 'invalid_grant', 'Malformed auth code.');
      }
      if (options.exchange === 'clientSecretMissing') {
        return oauthError(400, 'invalid_request', 'client_secret is missing.');
      }
      if (form.get('redirect_uri') !== pending.redirectUri) {
        return oauthError(400, 'redirect_uri_mismatch', 'Bad Request');
      }
      const verifier = form.get('code_verifier') ?? '';
      if (
        pending.challenge !== null &&
        base64Url(await sha256(encoder.encode(verifier))) !== pending.challenge
      ) {
        return oauthError(400, 'invalid_grant', 'Invalid code verifier.');
      }
      pending.used = true;
      const refresh = remember(`1//fake-${randomText(60)}`);
      refreshTokens.set(refresh, pending.grant);
      return json(200, {
        access_token: newAccessToken(pending.grant),
        expires_in: TOKEN_SECONDS,
        refresh_token: refresh,
        scope: pending.grant.scopes.join(' '),
        token_type: 'Bearer',
        id_token: idToken(),
      });
    }
    if (grantType === 'refresh_token') {
      const grant = refreshTokens.get(form.get('refresh_token') ?? '');
      if (grant === undefined || grant.revoked) {
        return oauthError(400, 'invalid_grant', 'Token has been expired or revoked.');
      }
      return json(200, {
        access_token: newAccessToken(grant),
        expires_in: TOKEN_SECONDS,
        scope: grant.scopes.join(' '),
        token_type: 'Bearer',
        id_token: idToken(),
      });
    }
    return oauthError(400, 'unsupported_grant_type', 'Invalid grant_type.');
  };

  const handleRevoke = async (request: Request): Promise<Response> => {
    const token = new URLSearchParams(await request.text()).get('token') ?? '';
    const grant = accessTokens.get(token)?.grant ?? refreshTokens.get(token);
    if (grant === undefined || grant.revoked) {
      return oauthError(400, 'invalid_token', 'Token expired or revoked');
    }
    grant.revoked = true;
    if (activeGrant === grant) {
      activeGrant = null;
    }
    return json(200, {});
  };

  const handleUpload = async (request: Request, url: URL): Promise<Response> => {
    const uploadType = url.searchParams.get('uploadType');
    const fields = url.searchParams.get('fields') ?? '';
    if (request.method === 'PUT') {
      const session = sessions.get(url.searchParams.get('upload_id') ?? '');
      if (session === undefined) {
        return driveError(404, 'notFound', 'No such upload session.');
      }
      if (request.headers.has('Authorization')) {
        const grant = bearerGrant(request, true);
        if (grant instanceof Response) {
          return grant;
        }
      } else if (!sessionWithoutAuth) {
        return driveError(401, 'authError', 'Login Required.');
      }
      const range = request.headers.get('Content-Range') ?? '';
      const rangeHeader = (): Record<string, string> =>
        session.received.length === 0
          ? {}
          : { Range: `bytes=0-${String(session.received.length - 1)}` };
      if (/^bytes \*\/\d+$/.test(range)) {
        return empty(308, rangeHeader());
      }
      const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
      const chunk = new Uint8Array(await request.arrayBuffer());
      if (match === null || Number(match[1]) !== session.received.length) {
        return driveError(400, 'badContent', 'Invalid Content-Range.');
      }
      const next = new Uint8Array(session.received.length + chunk.length);
      next.set(session.received, 0);
      next.set(chunk, session.received.length);
      session.received = next;
      if (session.received.length < session.total) {
        return empty(308, rangeHeader());
      }
      const created = await createFile(session.grant, session.metadata, session.received);
      return created instanceof Response ? created : json(200, pick(created, session.fields));
    }
    const grant = bearerGrant(request, true);
    if (grant instanceof Response) {
      return grant;
    }
    if (uploadType === 'resumable') {
      const metadata: unknown = await request.json();
      const id = remember(`fake-upload-${randomText(48)}`);
      sessions.set(id, {
        metadata: isRecord(metadata) ? metadata : {},
        total: Number(request.headers.get('X-Upload-Content-Length') ?? '0'),
        fields,
        grant,
        received: new Uint8Array(0),
      });
      const location = `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=${encodeURIComponent(fields)}&upload_id=${id}`;
      return empty(200, { Location: location, 'Content-Length': '0' });
    }
    if (uploadType === 'multipart') {
      const parsed = parseMultipart(
        new Uint8Array(await request.arrayBuffer()),
        request.headers.get('Content-Type') ?? '',
      );
      if (parsed === null) {
        return driveError(400, 'badContent', 'Malformed multipart body.');
      }
      const created = await createFile(grant, parsed.metadata, parsed.media);
      return created instanceof Response ? created : json(200, pick(created, fields));
    }
    return driveError(400, 'invalid', 'Invalid uploadType.');
  };

  const handleDrive = async (request: Request, url: URL): Promise<Response> => {
    const grant = bearerGrant(request, true);
    if (grant instanceof Response) {
      return grant;
    }
    const path = url.pathname.replace(/^\/drive\/v3/, '');
    const fields = url.searchParams.get('fields') ?? '';
    if (path === '/changes/startPageToken' && request.method === 'GET') {
      return json(200, { kind: 'drive#startPageToken', startPageToken: '1042' });
    }
    if (path === '/files/generateIds' && request.method === 'GET') {
      const count = Math.min(Number(url.searchParams.get('count') ?? '10'), 1000);
      const ids = Array.from({ length: count }, () => remember(`1${randomText(32)}`));
      for (const id of ids) {
        reservedIds.add(id);
      }
      return json(200, { kind: 'drive#generatedIds', space: 'drive', ids });
    }
    if (path === '/files' && request.method === 'POST') {
      const metadata: unknown = await request.json();
      const created = await createFile(
        grant,
        isRecord(metadata) ? metadata : {},
        new Uint8Array(0),
      );
      return created instanceof Response ? created : json(200, pick(created, fields));
    }
    const fileMatch = /^\/files\/([^/]+)$/.exec(path);
    const file =
      fileMatch?.[1] === undefined ? undefined : files.get(decodeURIComponent(fileMatch[1]));
    if (fileMatch === null) {
      return driveError(404, 'notFound', 'Not Found');
    }
    if (file === undefined || !visible(file, grant)) {
      return driveError(404, 'notFound', 'File not found: .');
    }
    if (request.method === 'DELETE') {
      deleteTree(file.id);
      return empty(204);
    }
    if (request.method !== 'GET') {
      return driveError(405, 'methodNotAllowed', 'Method not allowed.');
    }
    if (url.searchParams.get('alt') !== 'media') {
      return json(200, pick(file, fields));
    }
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get('Range') ?? '');
    if (range === null) {
      return new Response(new Uint8Array(file.bytes), {
        status: 200,
        headers: corsHeaders({ 'Content-Type': file.mimeType }),
      });
    }
    const start = Number(range[1]);
    const end = Math.min(Number(range[2]), file.bytes.length - 1);
    return new Response(new Uint8Array(file.bytes.slice(start, end + 1)), {
      status: 206,
      headers: corsHeaders({
        'Content-Type': file.mimeType,
        'Content-Range': `bytes ${String(start)}-${String(end)}/${String(file.bytes.length)}`,
      }),
    });
  };

  return {
    calls,
    authorizeRequests,
    async handle(request) {
      const url = new URL(request.url);
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH',
            'Access-Control-Allow-Headers':
              'authorization, content-type, content-range, range, dpop, x-upload-content-type, x-upload-content-length',
            'Access-Control-Max-Age': '600',
          },
        });
      }
      calls.push(`${request.method} ${url.host}${url.pathname}`);
      if (url.host === 'oauth2.googleapis.com' && url.pathname === '/token') {
        return handleToken(request);
      }
      if (url.host === 'oauth2.googleapis.com' && url.pathname === '/revoke') {
        return handleRevoke(request);
      }
      if (url.host !== 'www.googleapis.com') {
        return driveError(404, 'notFound', 'Not Found');
      }
      if (url.pathname === '/oauth2/v3/userinfo') {
        const grant = bearerGrant(request, false);
        return grant instanceof Response
          ? grant
          : json(200, { sub, email, email_verified: true, picture: 'https://example.com/p.png' });
      }
      if (url.pathname.startsWith('/upload/drive/v3/files')) {
        return handleUpload(request, url);
      }
      if (url.pathname.startsWith('/drive/v3/')) {
        return handleDrive(request, url);
      }
      return driveError(404, 'notFound', 'Not Found');
    },
    authorize(raw) {
      const url = new URL(raw);
      authorizeRequests.push(url);
      const params = url.searchParams;
      const redirectUri = params.get('redirect_uri') ?? '';
      const state = params.get('state') ?? '';
      const responseType = params.get('response_type');
      const requestedClient = params.get('client_id') ?? '';
      clientId ??= requestedClient;
      if (requestedClient !== clientId || !redirectUri.startsWith(origin)) {
        throw new Error('fake Google: unexpected client id or redirect URI');
      }
      const answer = new URL(redirectUri);
      const reply = (values: Record<string, string>): string => {
        const body = new URLSearchParams({ state, ...values }).toString();
        if (responseType === 'code') {
          answer.search = body;
        } else {
          answer.hash = body;
        }
        return answer.toString();
      };
      if (params.get('prompt') === 'none') {
        if (activeGrant === null) {
          return reply({ error: 'interaction_required' });
        }
      } else {
        activeGrant ??= {
          id: (grantCount += 1),
          scopes: [
            'openid',
            'email',
            USERINFO_EMAIL_SCOPE,
            ...(grantDrive ? [DRIVE_FILE_SCOPE] : []),
          ],
          revoked: false,
        };
      }
      const grant = activeGrant;
      const scope = grant.scopes.join(' ');
      if (responseType === 'code') {
        const code = remember(`4/0Afake${randomText(60)}`);
        codes.set(code, {
          grant,
          challenge: params.get('code_challenge'),
          redirectUri,
          used: false,
        });
        return reply({ code, scope, authuser: '0', prompt: 'consent' });
      }
      return reply({
        access_token: newAccessToken(grant),
        token_type: 'Bearer',
        expires_in: String(TOKEN_SECONDS),
        scope,
        authuser: '0',
        prompt: params.get('prompt') === 'none' ? 'none' : 'consent',
      });
    },
    liveFileCount: () => files.size,
    secrets: () => [...issued, ...(clientId === null ? [] : [clientId])],
  };
}
