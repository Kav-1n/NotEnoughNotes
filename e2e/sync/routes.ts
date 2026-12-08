import type { BrowserContext, Page, Route } from '@playwright/test';

/**
 * A fake Google for the sync E2E specs (B11w; B11v and Q3 reuse it): the authorize page, the revoke endpoint and
 * B11's in-memory FakeDrive (`src/sync/testing/fakeDrive.ts`) behind `page.route` / `context.route`. Nothing reaches
 * Google: a request to any other host is aborted and recorded in `world.escaped`.
 *
 * Usage:
 *
 * ```ts
 * import { ACCOUNT_A, ACCOUNT_B, createSyncWorld } from './sync/routes.ts';
 *
 * test.use({ serviceWorkers: 'block' }); // page.route does not see service-worker fetches
 *
 * test('…', async ({ page, context, baseURL }) => {
 *   const world = await createSyncWorld({ origin: new URL(baseURL!).origin });
 *   await world.connect(context); // before the first goto; a second context: world.connect(other)
 *   world.nextAccount = ACCOUNT_B; // the account the user picks in Google's chooser (default ACCOUNT_A)
 *   world.silent = 'login_required'; // how prompt=none answers (default 'ok')
 *   world.grantDrive = false; // the user unticks the Drive box: the token lacks drive.file
 *   world.drive.injectFault({ route: 'getMedia', fault: 'alter', times: Infinity });
 *   world.drive.setQuota(ACCOUNT_A.sub, 0); // Drive full
 *   world.drive.adminTrash(ACCOUNT_A.sub, world.rootFolder(ACCOUNT_A)!.id, true); // folder trashed
 *   expect(world.authorizeLog.map((url) => url.searchParams.get('prompt'))).toEqual(['select_account']);
 *   expect(world.escaped).toEqual([]);
 * });
 * ```
 *
 * The authorize answer sends the browser to `redirect_uri#…` (the implicit token flow of ADR-0004 §13.1): in
 * Chromium as a 302; in WebKit, which cannot fulfil a request with a redirect status, as a page whose script calls
 * `location.replace`, so its history entry is replaced as a redirect's would be. Interactive requests grant
 * `nextAccount`; `prompt=none` grants the `login_hint` account when it is known and `silent` is `'ok'`, else answers
 * `error=<silent>` (an unknown hint answers `login_required`). Tokens live 3599 s on the fake's clock
 * (`Date.now()`); expire them early with `drive.expireTokens()` or the app's `__nen.sync.expireToken()`.
 * Drive responses carry the CORS headers a browser needs (`Date`, `Location` and `Retry-After` exposed), and
 * preflights are answered here because only Chromium answers them itself while requests are intercepted.
 */

/** The client id `src/app/sync/env.ts` uses in `--mode e2e` builds. */
export const E2E_CLIENT_ID = 'nen-e2e.__nen.apps.googleusercontent.com';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
/** What Google adds for `openid email`. */
const IDENTITY_SCOPES = ['openid', 'https://www.googleapis.com/auth/userinfo.email'] as const;
const TOKEN_SECONDS = 3599;

const ACCOUNTS_ORIGIN = 'https://accounts.google.com';
const AUTHORIZE_PATH = '/o/oauth2/v2/auth';
const ACCOUNTS = /^https:\/\/accounts\.google\.com\//;
const GOOGLE_API = /^https:\/\/(?:www|oauth2)\.googleapis\.com\//;
const OAUTH2_ORIGIN = 'https://oauth2.googleapis.com';
const FORWARDED_HEADERS = [
  'authorization',
  'content-type',
  'content-range',
  'range',
  'x-upload-content-type',
  'x-upload-content-length',
] as const;
const EXPOSED_HEADERS = [
  'Date',
  'Location',
  'Range',
  'Content-Range',
  'Content-Length',
  'Retry-After',
  'WWW-Authenticate',
].join(', ');
/** Not a literal import: the module needs the DOM lib, which the e2e typecheck (`tsconfig.node.json`) lacks. */
const FAKE_DRIVE_MODULE = '../../src/sync/testing/fakeDrive.ts';

export interface SyncAccount {
  readonly sub: string;
  readonly email: string;
}

export const ACCOUNT_A: SyncAccount = { sub: 'e2e-sub-avery', email: 'avery@example.com' };
export const ACCOUNT_B: SyncAccount = { sub: 'e2e-sub-blake', email: 'blake@example.com' };

/** How the fake answers `prompt=none`. */
export type SilentAnswer = 'ok' | 'login_required' | 'interaction_required' | 'consent_required';

/** FakeDrive's faults, minus the two that hang forever (`timeoutBefore`, `timeoutAfter`). */
export type FakeDriveFault =
  | 'error500'
  | 'error503'
  | 'rate429'
  | 'rateLimit403'
  | 'storageFull'
  | 'networkBefore'
  | 'networkAfter'
  | 'truncate'
  | 'alter'
  | 'expireSession'
  | 'unauthorized'
  | 'invalidPageToken'
  | 'conflict409';

export type FakeDriveRoute =
  | 'createMultipart'
  | 'createResumable'
  | 'uploadChunk'
  | 'create'
  | 'get'
  | 'getMedia'
  | 'list'
  | 'update'
  | 'updateMedia'
  | 'delete'
  | 'generateIds'
  | 'startPageToken'
  | 'changes'
  | 'userinfo';

/** The parts of FakeDrive's `FakeFileView` the specs read. */
export interface FakeDriveFile {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly parents: readonly string[];
  readonly trashed: boolean;
  readonly effectiveTrashed: boolean;
  readonly appProperties: Readonly<Record<string, string>>;
  readonly content: Uint8Array;
  readonly version: number;
  readonly contentWrites: number;
}

export interface FakeDriveRequest {
  readonly route: FakeDriveRoute | 'unknown';
  readonly method: string;
  readonly fileId: string | null;
  readonly status: number | 'hang' | 'network';
  readonly fault: string | null;
}

export interface FakeDriveFaultRule {
  readonly route?: FakeDriveRoute | readonly FakeDriveRoute[];
  readonly fileId?: string;
  readonly fault: FakeDriveFault;
  /** Default 1; `Infinity` for a lasting fault. */
  readonly times?: number;
}

/** A structural view of B11's FakeDrive (see the module for the full surface). */
export interface FakeDriveApi {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly addAccount: (sub: string, email: string) => void;
  readonly issueToken: (sub: string, options?: { readonly insufficientScope?: boolean }) => string;
  readonly revokeToken: (token: string) => void;
  readonly expireTokens: () => void;
  readonly files: (sub: string, options?: { readonly includeDeleted?: boolean }) => FakeDriveFile[];
  readonly file: (sub: string, id: string) => FakeDriveFile | null;
  readonly injectFault: (rule: FakeDriveFaultRule) => void;
  readonly clearFaults: () => void;
  readonly setQuota: (sub: string, bytes: number | null) => void;
  readonly adminTrash: (sub: string, id: string, trashed: boolean) => void;
  readonly adminDelete: (sub: string, id: string) => void;
  readonly adminReplaceContent: (sub: string, id: string, content: Uint8Array) => Promise<void>;
  readonly requests: readonly FakeDriveRequest[];
  readonly clearRequests: () => void;
}

export interface IssuedToken {
  readonly token: string;
  readonly sub: string;
  readonly silent: boolean;
}

export interface SyncWorld {
  /** The app's origin (`redirect_uri` must sit on it). */
  readonly origin: string;
  readonly drive: FakeDriveApi;
  /** The account an interactive sign-in grants (the one the user picks in Google's chooser). */
  nextAccount: SyncAccount;
  silent: SilentAnswer;
  /** `false`: the user left the Drive box unticked, so the token lacks `drive.file`. */
  grantDrive: boolean;
  /** Set to `access_denied` to model the user cancelling Google's page. */
  interactiveError: string | null;
  /** Every authorize URL the app navigated to, oldest first. */
  readonly authorizeLog: URL[];
  readonly tokens: IssuedToken[];
  /** Tokens the app revoked, in order. */
  readonly revoked: string[];
  /** Hosts of aborted requests to anything but the app and Google. */
  readonly escaped: string[];
  addAccount(account: SyncAccount): void;
  /** Routes Google for a page or a whole context (call before the first navigation). */
  connect(target: Page | BrowserContext): Promise<void>;
  /** The account's Drive files that are not trashed. */
  liveFiles(account: SyncAccount): FakeDriveFile[];
  /** The account's untrashed NotEnoughNotes root folder (else the newest trashed one, else `null`). */
  rootFolder(account: SyncAccount): FakeDriveFile | null;
  /**
   * The account's untrashed log and snapshot files of one doc id (`pg:<pageId>`, `nb:<notebookId>`, `lib`). Edits
   * arrive as logs; a re-seed (adopting an account, *Use a new folder*) writes snapshots.
   */
  docFiles(account: SyncAccount, docId: string): FakeDriveFile[];
}

export interface SyncWorldOptions {
  readonly origin: string;
  /** Accounts known to the fake's Google (default `[ACCOUNT_A, ACCOUNT_B]`). */
  readonly accounts?: readonly SyncAccount[];
}

interface FakeDriveModule {
  readonly createFakeDrive?: unknown;
}

const FAKE_DRIVE_METHODS = [
  'fetch',
  'addAccount',
  'issueToken',
  'revokeToken',
  'files',
  'injectFault',
  'setQuota',
  'adminTrash',
] as const;

async function loadFakeDrive(): Promise<FakeDriveApi> {
  const mod = (await import(FAKE_DRIVE_MODULE)) as FakeDriveModule;
  if (typeof mod.createFakeDrive !== 'function') {
    throw new Error('src/sync/testing/fakeDrive.ts no longer exports createFakeDrive.');
  }
  const create = mod.createFakeDrive as (options: {
    readonly clock: { readonly now: () => number };
  }) => unknown;
  const drive = create({ clock: { now: () => Date.now() } }) as Record<string, unknown>;
  const missing = FAKE_DRIVE_METHODS.filter((name) => typeof drive[name] !== 'function');
  if (missing.length > 0) {
    throw new Error(`FakeDrive lacks ${missing.join(', ')}.`);
  }
  return drive as unknown as FakeDriveApi;
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    'access-control-allow-origin': origin,
    'access-control-expose-headers': EXPOSED_HEADERS,
    vary: 'Origin',
  };
}

function isWebUrl(url: URL): boolean {
  return url.protocol === 'http:' || url.protocol === 'https:';
}

/** Only Chromium fulfils a request with a redirect status; WebKit throws "Cannot fulfill with redirect status". */
function fulfilsRedirects(target: Page | BrowserContext): boolean {
  const context = 'context' in target ? target.context() : target;
  return context.browser()?.browserType().name() === 'chromium';
}

/** A page that replaces itself with `location`, for browsers that cannot fulfil a 302. */
function redirectPage(location: string): string {
  // JSON keeps the URL a string literal; escaping `<` keeps it from closing the script element.
  const literal = JSON.stringify(location).replace(/</g, '\\u003c');
  return `<!doctype html><meta charset="utf-8"><title>Fake Google</title><script>location.replace(${literal});</script>`;
}

export async function createSyncWorld(options: SyncWorldOptions): Promise<SyncWorld> {
  const drive = await loadFakeDrive();
  const origin = options.origin;
  const known = new Map<string, SyncAccount>();

  const world: SyncWorld = {
    origin,
    drive,
    nextAccount: ACCOUNT_A,
    silent: 'ok',
    grantDrive: true,
    interactiveError: null,
    authorizeLog: [],
    tokens: [],
    revoked: [],
    escaped: [],
    addAccount(account) {
      known.set(account.email, account);
      drive.addAccount(account.sub, account.email);
    },
    async connect(target) {
      const redirects = fulfilsRedirects(target);
      // Routes run newest first; the three predicates do not overlap, so the order is only for reading.
      await target.route(
        (url) =>
          isWebUrl(url) &&
          url.origin !== origin &&
          url.origin !== ACCOUNTS_ORIGIN &&
          !GOOGLE_API.test(url.href),
        async (route) => {
          world.escaped.push(new URL(route.request().url()).host);
          await route.abort();
        },
      );
      await target.route(GOOGLE_API, (route) => answerApi(route));
      await target.route(ACCOUNTS, (route) => answerAuthorize(route, redirects));
    },
    liveFiles(account) {
      return drive.files(account.sub).filter((file) => !file.effectiveTrashed);
    },
    rootFolder(account) {
      const roots = drive.files(account.sub).filter((file) => file.appProperties.k === 'root');
      return roots.find((file) => !file.trashed) ?? roots.at(-1) ?? null;
    },
    docFiles(account, docId) {
      return world
        .liveFiles(account)
        .filter(
          (file) =>
            (file.appProperties.k === 'log' || file.appProperties.k === 'snap') &&
            file.appProperties.doc === docId,
        );
    },
  };

  for (const account of options.accounts ?? [ACCOUNT_A, ACCOUNT_B]) {
    world.addAccount(account);
  }

  function grant(account: SyncAccount, answer: URLSearchParams, silent: boolean): void {
    world.addAccount(account);
    const token = drive.issueToken(account.sub, { insufficientScope: !world.grantDrive });
    world.tokens.push({ token, sub: account.sub, silent });
    const scopes = world.grantDrive ? [...IDENTITY_SCOPES, DRIVE_SCOPE] : [...IDENTITY_SCOPES];
    answer.set('access_token', token);
    answer.set('token_type', 'Bearer');
    answer.set('expires_in', String(TOKEN_SECONDS));
    answer.set('scope', scopes.join(' '));
    answer.set('authuser', '0');
    answer.set('prompt', silent ? 'none' : 'consent');
  }

  async function answerAuthorize(route: Route, redirects: boolean): Promise<void> {
    const url = new URL(route.request().url());
    world.authorizeLog.push(url);
    const params = url.searchParams;
    const redirect = params.get('redirect_uri');
    if (
      url.pathname !== AUTHORIZE_PATH ||
      redirect?.startsWith(`${origin}/`) !== true ||
      params.get('response_type') !== 'token' ||
      params.get('client_id') !== E2E_CLIENT_ID
    ) {
      await route.fulfill({
        status: 400,
        contentType: 'text/plain',
        body: 'Fake Google: unexpected authorize request',
      });
      return;
    }
    const answer = new URLSearchParams();
    const state = params.get('state');
    if (state !== null) {
      answer.set('state', state);
    }
    if (params.get('prompt') === 'none') {
      const hinted = known.get(params.get('login_hint') ?? '');
      if (world.silent !== 'ok') {
        answer.set('error', world.silent);
      } else if (hinted === undefined) {
        answer.set('error', 'login_required');
      } else {
        grant(hinted, answer, true);
      }
    } else if (world.interactiveError !== null) {
      answer.set('error', world.interactiveError);
    } else {
      grant(world.nextAccount, answer, false);
    }
    const location = `${redirect}#${answer.toString()}`;
    if (redirects) {
      await route.fulfill({ status: 302, headers: { location } });
    } else {
      await route.fulfill({ status: 200, contentType: 'text/html', body: redirectPage(location) });
    }
  }

  async function answerApi(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const cors = corsHeaders(origin);
    if (method === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          ...cors,
          'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
          'access-control-allow-headers': FORWARDED_HEADERS.join(', '),
          'access-control-max-age': '600',
        },
      });
      return;
    }
    if (url.origin === OAUTH2_ORIGIN) {
      if (url.pathname === '/revoke' && method === 'POST') {
        const token = new URLSearchParams(request.postData() ?? '').get('token');
        if (token !== null) {
          world.revoked.push(token);
          drive.revokeToken(token);
        }
        await route.fulfill({
          status: 200,
          headers: cors,
          contentType: 'application/json',
          body: '{}',
        });
        return;
      }
      await route.fulfill({
        status: 400,
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'invalid_request' }),
      });
      return;
    }
    const all = await request.allHeaders();
    const headers = new Headers();
    for (const name of FORWARDED_HEADERS) {
      const value = all[name];
      if (value !== undefined) {
        headers.set(name, value);
      }
    }
    const body = method === 'GET' || method === 'HEAD' ? null : request.postDataBuffer();
    let response: Response;
    try {
      response = await drive.fetch(new Request(url.href, { method, headers, body }));
    } catch {
      // FakeDrive's network faults throw, as `fetch` does.
      await route.abort('failed');
      return;
    }
    await route.fulfill({
      status: response.status,
      headers: { ...Object.fromEntries(response.headers.entries()), ...cors },
      body: Buffer.from(await response.arrayBuffer()),
    });
  }

  return world;
}
