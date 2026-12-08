import { describe, expect, it } from 'vitest';
import { createIsolatedIdb } from '@/test/data/idb';
import type { Sp1Report } from './report';
import { createSp1Runner, SP1_NOTICES, type Sp1Runner, type Sp1View } from './runner';
import { SP1_ACTIVE_KEY, SP1_RUN_KEY, type Sp1StateStorage } from './state';
import { createFakeGoogle, type FakeGoogle, type FakeGoogleOptions } from './testing/fakeGoogle';

const ORIGIN = 'http://localhost:5878';
const CLIENT_ID = 'sp1-test-client.apps.googleusercontent.com';
const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';

class MemoryStorage implements Sp1StateStorage {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

interface Page {
  readonly runner: Sp1Runner;
  readonly assigned: string[];
  readonly reloads: number[];
}

interface WorldOptions extends FakeGoogleOptions {
  readonly clientId?: string | null;
}

function createWorld(options: WorldOptions = {}) {
  let wall = Date.parse('2026-12-08T10:30:00Z');
  let mono = 0;
  const fake: FakeGoogle = createFakeGoogle({ origin: ORIGIN, now: () => wall, ...options });
  const storage = new MemoryStorage();
  const { indexedDB } = createIsolatedIdb('sp1-runner');
  const downloads: { readonly name: string; readonly text: string }[] = [];
  const copied: string[] = [];
  const load = async (url: string): Promise<Page> => {
    const parsed = new URL(url);
    const assigned: string[] = [];
    const reloads: number[] = [];
    const runner = createSp1Runner({
      env: {
        fetch: (request) => fake.handle(request),
        monotonic: () => mono,
        now: () => wall,
        setTimeout: (callback, ms) => setTimeout(callback, ms),
        clearTimeout: (handle) => {
          clearTimeout(handle as ReturnType<typeof setTimeout>);
        },
        sleep: (ms) => {
          wall += ms;
          mono += ms;
          return Promise.resolve();
        },
        randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
        subtle: crypto.subtle,
      },
      storage,
      indexedDB,
      clientId: options.clientId === undefined ? CLIENT_ID : options.clientId,
      redirectUri: `${ORIGIN}/`,
      captured: { search: parsed.search, hash: parsed.hash },
      commit: '0123456789ab',
      appVersion: '0.1.0',
      origin: ORIGIN,
      location: {
        href: () => `${ORIGIN}/`,
        pathname: () => '/',
        assign: (target) => {
          assigned.push(target);
        },
        reload: () => {
          reloads.push(wall);
        },
      },
      browserInfo: () => Promise.resolve({ userAgent: 'Vitest' }),
      environmentInfo: () => ({ serviceWorkerControlled: false }),
      unregisterServiceWorkers: () => Promise.resolve(0),
      csp: { all: () => [] },
      clipboard: {
        writeText: (text) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
      download: (name, text) => {
        downloads.push({ name, text });
      },
      online: { online: () => true, subscribe: () => () => undefined },
      visibility: { visible: () => true, subscribe: () => () => undefined },
      noticeDelayMs: 0,
    });
    await runner.start();
    return { runner, assigned, reloads };
  };
  /** Follows the page's last navigation to Google and loads the page Google sends back. */
  const follow = (page: Page): Promise<Page> => load(fake.authorize(lastNav(page).toString()));
  return { fake, storage, load, follow, downloads, copied };
}

function lastNav(page: Page): URL {
  const target = page.assigned.at(-1);
  if (target === undefined) {
    throw new Error('The page did not navigate.');
  }
  return new URL(target);
}

function view(page: Page): Sp1View {
  return page.runner.getSnapshot();
}

function reportOf(page: Page): Sp1Report {
  const json = view(page).reportJson;
  if (json === null) {
    throw new Error('No report.');
  }
  return JSON.parse(json) as Sp1Report;
}

function outcomes(report: Sp1Report): Record<string, string> {
  return Object.fromEntries(report.checks.map((check) => [check.id, check.outcome]));
}

type World = ReturnType<typeof createWorld>;

/** Pass 1 and its silent renewal; ends waiting for pass 2. */
async function throughPass1(world: World): Promise<Page> {
  let page = await world.load(`${ORIGIN}/?sp1=1`);
  await page.runner.startPass1();
  page = await world.follow(page);
  return world.follow(page);
}

/** Pass 2 and the revoked prompt=none; ends waiting for pass 3. */
async function throughPass2(world: World, page: Page): Promise<Page> {
  await page.runner.startPass2();
  return world.follow(await world.follow(page));
}

describe('createSp1Runner', () => {
  it('runs the three passes against a fake Google and reports without a secret', async () => {
    const world = createWorld();
    let page = await world.load(`${ORIGIN}/?sp1=1`);
    expect(view(page).phase).toBe('ready');

    await page.runner.startPass1();
    const pass1 = lastNav(page);
    expect(`${pass1.origin}${pass1.pathname}`).toBe(AUTHORIZE);
    expect(pass1.searchParams.get('response_type')).toBe('token');
    expect(pass1.searchParams.get('prompt')).toBe('select_account');
    expect(pass1.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/`);
    expect(pass1.searchParams.get('scope')?.split(' ')).toContain(
      'https://www.googleapis.com/auth/drive.file',
    );

    page = await world.follow(page);
    expect(view(page).phase).toBe('navigating');
    expect(view(page).notice).toBe(SP1_NOTICES.silent);
    expect(lastNav(page).searchParams.get('prompt')).toBe('none');
    expect(lastNav(page).searchParams.get('login_hint')).toBe('sp1.tester@example.com');

    page = await world.follow(page);
    expect(view(page).phase).toBe('waitPass2');

    await page.runner.startPass2();
    const pass2 = lastNav(page);
    expect(pass2.searchParams.get('response_type')).toBe('code');
    expect(pass2.searchParams.get('code_challenge_method')).toBe('S256');
    expect(pass2.searchParams.get('access_type')).toBe('offline');
    expect(pass2.searchParams.get('prompt')).toBe('consent');

    page = await world.follow(page);
    expect(view(page).phase).toBe('navigating');
    expect(view(page).notice).toBe(SP1_NOTICES.revoked);
    page = await world.follow(page);
    expect(view(page).phase).toBe('waitPass3');

    await page.runner.startPass3();
    page = await world.follow(page);
    expect(view(page).phase).toBe('done');

    const report = reportOf(page);
    expect(outcomes(report)).toEqual({
      'redirect.signIn': 'passed',
      'auth.userinfo': 'passed',
      'drive.headers': 'passed',
      'drive.folder': 'passed',
      'drive.generateIds': 'passed',
      'drive.duplicateId': 'passed',
      'drive.checksum': 'passed',
      'drive.resumable': 'passed',
      'drive.media': 'passed',
      'drive.tidy': 'passed',
      'auth.promptNone': 'passed',
      'pkce.signIn': 'passed',
      'pkce.exchange': 'passed',
      'pkce.refresh': 'passed',
      'pkce.drive': 'passed',
      'pkce.dpop': 'info',
      'revoke.cors': 'passed',
      'revoke.accessAfter': 'passed',
      'revoke.promptNone': 'passed',
      'reconsent.signIn': 'passed',
      'reconsent.oldFiles': 'passed',
      cleanup: 'passed',
      'final.signOut': 'passed',
    });
    expect(report.summary).toEqual({ passed: 22, failed: 0, skipped: 0, info: 1, total: 23 });
    expect(report.commit).toBe('0123456789ab');
    expect(report.origin).toBe(ORIGIN);
    const json = view(page).reportJson ?? '';
    for (const secret of world.fake.secrets()) {
      expect(json).not.toContain(secret);
    }
    expect(json).not.toContain('sp1.tester');
    expect(world.fake.liveFileCount()).toBe(0);
    expect(world.storage.getItem(SP1_RUN_KEY)).toContain('"step":"done"');
    expect(world.storage.getItem(SP1_RUN_KEY)).not.toMatch(/ya29|1\/\/fake|4\/0Afake/);
  });

  it('records the answers Google gives a Web client: no secretless exchange, no Date header', async () => {
    const world = createWorld({ exchange: 'clientSecretMissing', sendDate: false });
    let page = await throughPass1(world);
    page = await throughPass2(world, page);
    await page.runner.startPass3();
    page = await world.follow(page);
    const report = reportOf(page);
    const byId = Object.fromEntries(report.checks.map((check) => [check.id, check]));
    expect(byId['drive.headers']?.outcome).toBe('failed');
    expect(byId['drive.headers']?.note).toContain('Ruling 15');
    expect(byId['drive.headers']?.evidence.dateReadable).toBe(false);
    expect(byId['pkce.exchange']?.outcome).toBe('failed');
    expect(byId['pkce.exchange']?.note).toContain(
      '400 (invalid_request: client_secret is missing.)',
    );
    expect(byId['pkce.refresh']?.outcome).toBe('skipped');
    expect(byId['pkce.drive']?.outcome).toBe('skipped');
    expect(byId['pkce.dpop']?.outcome).toBe('info');
    expect(byId['revoke.cors']?.outcome).toBe('passed');
    expect(byId['revoke.cors']?.evidence.tokenKind).toBe('tokenFlowAccess');
    expect(byId['revoke.accessAfter']?.outcome).toBe('passed');
    expect(byId['revoke.promptNone']?.outcome).toBe('passed');
    expect(byId.cleanup?.outcome).toBe('passed');
    expect(world.fake.liveFileCount()).toBe(0);
  });

  it('reports a resumable session that needs Authorization on every chunk', async () => {
    const world = createWorld({ sessionWithoutAuth: false });
    const page = await throughPass1(world);
    const result = view(page).results['drive.resumable'];
    expect(result?.outcome).toBe('failed');
    expect(result?.note).toContain('session URI alone was not enough');
    expect(result?.evidence.chunk2Status).toBe(401);
    expect(result?.evidence.chunk2RetryWithAuthStatus).toBe(308);
  });

  it('reports files that are invisible after re-consent', async () => {
    const world = createWorld({ oldFilesAfterReconsent: false });
    let page = await throughPass1(world);
    page = await throughPass2(world, page);
    await page.runner.startPass3();
    page = await world.follow(page);
    const byId = Object.fromEntries(reportOf(page).checks.map((check) => [check.id, check]));
    expect(byId['reconsent.oldFiles']?.outcome).toBe('failed');
    expect(byId['reconsent.oldFiles']?.note).toContain('invisible after re-consent');
    expect(byId.cleanup?.outcome).toBe('failed');
    expect(byId.cleanup?.note).toContain('by hand');
  });

  it('goes back to pass 1 when the Drive box was not ticked', async () => {
    const world = createWorld({ grantDrive: false });
    let page = await world.load(`${ORIGIN}/?sp1=1`);
    await page.runner.startPass1();
    page = await world.follow(page);
    expect(view(page).phase).toBe('ready');
    expect(view(page).notice).toBe(SP1_NOTICES.pass1NoDrive);
    expect(view(page).results).toEqual({});
  });

  it('goes back to pass 1 when the sign-in was cancelled', async () => {
    const world = createWorld();
    let page = await world.load(`${ORIGIN}/?sp1=1`);
    await page.runner.startPass1();
    const state = lastNav(page).searchParams.get('state') ?? '';
    page = await world.load(`${ORIGIN}/#error=access_denied&state=${state}`);
    expect(view(page).phase).toBe('ready');
    expect(view(page).notice).toBe(SP1_NOTICES.pass1Retry);
    expect(reportOfRun(world).diagnostics).toContain('pass1.error.access_denied');
    // A page load without any answer (the bot came back by hand) also waits for pass 1 again.
    await page.runner.startPass1();
    page = await world.load(`${ORIGIN}/`);
    expect(view(page).phase).toBe('ready');
    expect(reportOfRun(world).diagnostics).toContain('pass1.noAnswer');
  });

  it('waits for pass 2 again when the code + PKCE sign-in brings no code', async () => {
    const world = createWorld();
    let page = await throughPass1(world);
    await page.runner.startPass2();
    const state = lastNav(page).searchParams.get('state') ?? '';
    page = await world.load(`${ORIGIN}/?error=access_denied&state=${state}`);
    expect(view(page).phase).toBe('waitPass2');
    expect(view(page).notice).toBe(SP1_NOTICES.pass2Retry);
    expect(reportOfRun(world).diagnostics).toContain('pass2.error.access_denied');
    expect(reportOfRun(world).pkce).toBeNull();
  });

  it('finishes early: deletes the test files, signs out and reports the rest as not run', async () => {
    const world = createWorld();
    const page = await throughPass1(world);
    expect(world.fake.liveFileCount()).toBeGreaterThan(0);
    await page.runner.finishNow();
    expect(view(page).phase).toBe('done');
    const report = reportOf(page);
    const byId = Object.fromEntries(report.checks.map((check) => [check.id, check]));
    expect(byId.cleanup?.outcome).toBe('passed');
    expect(byId['final.signOut']?.outcome).toBe('passed');
    expect(byId['pkce.signIn']).toMatchObject({ outcome: 'skipped', note: 'not run' });
    expect(world.fake.liveFileCount()).toBe(0);
  });

  it('copies, downloads and starts over once the report exists', async () => {
    const world = createWorld();
    const page = await throughPass1(world);
    await page.runner.copyReport();
    expect(view(page).copyState).toBe('idle');
    await page.runner.finishNow();
    await page.runner.copyReport();
    expect(view(page).copyState).toBe('copied');
    expect(world.copied).toEqual([view(page).reportJson]);
    page.runner.downloadReport();
    expect(world.downloads).toEqual([
      { name: 'nen-sp1a-report-0123456789ab.json', text: view(page).reportJson },
    ]);
    // A reload of a finished run shows the same report again.
    const again = await world.load(`${ORIGIN}/`);
    expect(view(again).phase).toBe('done');
    expect(reportOf(again).summary).toEqual(reportOf(page).summary);
    await again.runner.startOver();
    expect(again.reloads).toHaveLength(1);
    expect(world.storage.getItem(SP1_RUN_KEY)).toBeNull();
    expect(world.storage.getItem(SP1_ACTIVE_KEY)).toBe('1');
    const fresh = await world.load(`${ORIGIN}/`);
    expect(view(fresh).phase).toBe('ready');
    expect(view(fresh).results).toEqual({});
  });

  it('shows how to add a client id when the build has none, and exits to the app', async () => {
    const world = createWorld({ clientId: null });
    world.storage.setItem(SP1_ACTIVE_KEY, '1');
    const page = await world.load(`${ORIGIN}/?sp1=1`);
    expect(view(page).phase).toBe('noClientId');
    await page.runner.startPass1();
    expect(page.assigned).toEqual([]);
    await page.runner.exit();
    expect(page.assigned).toEqual(['/']);
    expect(world.storage.getItem(SP1_ACTIVE_KEY)).toBeNull();
  });

  it('ignores buttons that do not belong to the current phase', async () => {
    const world = createWorld();
    const page = await world.load(`${ORIGIN}/?sp1=1`);
    await page.runner.startPass2();
    await page.runner.startPass3();
    expect(page.assigned).toEqual([]);
    await page.runner.start();
    expect(view(page).phase).toBe('ready');
  });
});

function reportOfRun(world: World): { diagnostics: string[]; pkce: unknown } {
  const raw = world.storage.getItem(SP1_RUN_KEY);
  if (raw === null) {
    throw new Error('No run state.');
  }
  return JSON.parse(raw) as { diagnostics: string[]; pkce: unknown };
}
