import { openLocalStore, type AuthMetaRecord, type LocalStore } from '@/storage';
import { DRIVE_SCOPE, type OnlineSource, type VisibilitySource } from '@/sync';
import {
  AUTH_META_KEY,
  buildAuthorizeUrl,
  completeAuthRedirect,
  createAuthState,
  createWebTokenAuth,
  readAuthMetaRecord,
  storePendingRedirect,
  type AuthRedirectResult,
  type WebTokenAuth,
} from '@/sync/auth';
import {
  createMemory,
  FINISH_CHECKS,
  safeCode,
  SEGMENT_A,
  SEGMENT_C,
  SEGMENT_E,
  SP1_CHECK_RUNNERS,
  type Sp1Captured,
  type Sp1CheckOutput,
  type Sp1Context,
  type Sp1Env,
} from './checks';
import { createPkcePair } from './pkce';
import {
  buildReport,
  redactEvidence,
  redactText,
  serializeReport,
  type Sp1CheckId,
  type Sp1CheckResult,
  type Sp1Evidence,
  type Sp1Results,
} from './report';
import {
  clearRunState,
  loadRunState,
  newRunState,
  saveRunState,
  SP1_ACTIVE_KEY,
  type Sp1RunState,
  type Sp1StateStorage,
  type Sp1Step,
} from './state';

/**
 * The SP1a run (B11w Deliverable 9, SP1a amendment 2026-12-08): three interactive Google passes, each followed by
 * its checks, with the silent `prompt=none` trips in between. The run survives every Google round trip in
 * `sessionStorage`; each page load resumes at the stored step. The check page uses its own database
 * (`nen-sp1-check`), never the app's, and deletes it when the run ends.
 */

export const SP1_DB_NAME = 'nen-sp1-check';
/** How long the page shows "going to Google" before an automatic (silent) trip. */
export const NOTICE_DELAY_MS = 3000;
const MAX_DIAGNOSTICS = 100;
const MAX_CSP = 50;

export const SP1_NOTICES = {
  silent:
    'Checking silent renewal: the page goes to Google and comes back by itself in a few seconds. Do not click anything.',
  revoked:
    'Checking that silent sign-in fails after the revoke: the page goes to Google and comes back by itself. Do not click anything.',
  pass1Retry:
    'Sign-in did not finish (no token came back). Click "Start sign-in (pass 1 of 3)" again.',
  pass1NoDrive:
    'Google did not grant Drive access: the Drive box on the consent screen was not ticked. Click "Start sign-in (pass 1 of 3)" again and tick it.',
  pass2Retry: 'The code + PKCE sign-in did not finish. Click "Start pass 2 of 3" again.',
  pass3Retry: 'Signing in again did not finish. Click "Start pass 3 of 3" again.',
  pass3NoDrive:
    'Google did not grant Drive access: the Drive box was not ticked. Click "Start pass 3 of 3" again and tick it.',
  startFailed: 'The page could not start the sign-in. Click the button again.',
} as const;

export type Sp1Phase =
  | 'loading'
  | 'noClientId'
  | 'ready'
  | 'running'
  | 'navigating'
  | 'waitPass2'
  | 'waitPass3'
  | 'done'
  | 'error';

export type Sp1CopyState = 'idle' | 'copied' | 'failed';

export interface Sp1View {
  readonly phase: Sp1Phase;
  readonly step: Sp1Step;
  /** The check that is running now. */
  readonly current: Sp1CheckId | null;
  readonly results: Sp1Results;
  readonly notice: string | null;
  readonly message: string | null;
  readonly reportJson: string | null;
  readonly copyState: Sp1CopyState;
  readonly finishing: boolean;
  readonly commit: string;
}

export interface Sp1Location {
  href(): string;
  pathname(): string;
  assign(url: string): void;
  reload(): void;
}

export interface Sp1Clipboard {
  writeText(text: string): Promise<void>;
}

export interface Sp1RunnerDeps {
  readonly env: Sp1Env;
  readonly storage: Sp1StateStorage;
  readonly indexedDB: IDBFactory;
  /** `null`: the build has no `VITE_GOOGLE_CLIENT_ID`. */
  readonly clientId: string | null;
  readonly redirectUri: string;
  readonly captured: Sp1Captured;
  readonly commit: string;
  readonly appVersion: string;
  readonly origin: string;
  readonly location: Sp1Location;
  readonly browserInfo: () => Promise<unknown>;
  readonly environmentInfo: () => unknown;
  /** Removes stale service workers of this origin (they could serve an old page after a Google trip). */
  readonly unregisterServiceWorkers: () => Promise<number>;
  /** CSP violations seen during this page load (directive, blocked host, disposition). */
  readonly csp: { all(): readonly Sp1Evidence[] };
  readonly clipboard: Sp1Clipboard | null;
  readonly download: (name: string, text: string) => void;
  readonly online: OnlineSource;
  readonly visibility: VisibilitySource;
  readonly noticeDelayMs?: number | undefined;
}

export interface Sp1Runner {
  getSnapshot(): Sp1View;
  subscribe(listener: () => void): () => void;
  /** Resumes the run at its stored step (once per page load). */
  start(): Promise<void>;
  startPass1(): Promise<void>;
  startPass2(): Promise<void>;
  startPass3(): Promise<void>;
  /** Skips the rest: deletes the test files, signs out, shows the report. */
  finishNow(): Promise<void>;
  copyReport(): Promise<void>;
  downloadReport(): void;
  startOver(): Promise<void>;
  exit(): Promise<void>;
}

type RunPatch = Partial<Omit<Sp1RunState, 'v'>>;
type WaitStep = 'ready' | 'waitPass2' | 'waitPass3';

function errorName(error: unknown): string {
  return error instanceof Error ? safeCode(error.name) : typeof error;
}

function deleteDatabase(factory: IDBFactory, name: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const request = factory.deleteDatabase(name);
      request.onsuccess = () => {
        resolve();
      };
      request.onerror = () => {
        resolve();
      };
      request.onblocked = () => {
        resolve();
      };
    } catch {
      resolve();
    }
  });
}

/** Why a pass's sign-in answer cannot start its checks (a diagnostic id part). */
function signInProblem(result: AuthRedirectResult): string | null {
  if (!result.handled) {
    return 'noAnswer';
  }
  if (result.outcome !== 'ok') {
    return `error.${safeCode(result.outcome)}`;
  }
  return result.mode === 'interactive' ? null : 'notInteractive';
}

export function createSp1Runner(deps: Sp1RunnerDeps): Sp1Runner {
  const { env, storage, location } = deps;
  const noticeDelayMs = deps.noticeDelayMs ?? NOTICE_DELAY_MS;
  const listeners = new Set<() => void>();
  const secrets = new Set<string>();
  const memory = createMemory();
  let run: Sp1RunState = newRunState(env.now());
  let baseCsp: readonly Sp1Evidence[] = [];
  let store: LocalStore | null = null;
  let auth: WebTokenAuth | null = null;
  let ctx: Sp1Context | null = null;
  let redirectResult: AuthRedirectResult = { handled: false };
  let started = false;
  let view: Sp1View = {
    phase: 'loading',
    step: 'ready',
    current: null,
    results: {},
    notice: null,
    message: null,
    reportJson: null,
    copyState: 'idle',
    finishing: false,
    commit: deps.commit,
  };

  const emit = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const setView = (patch: Partial<Sp1View>): void => {
    view = {
      ...view,
      step: run.step,
      results: run.results,
      notice: run.notice,
      finishing: run.finishing,
      ...patch,
    };
    emit();
  };

  const allCsp = (): readonly Sp1Evidence[] => [...baseCsp, ...deps.csp.all()].slice(-MAX_CSP);

  /** Updates and persists the run state (every result is stored as soon as it exists). */
  const update = (patch: RunPatch): void => {
    run = { ...run, ...patch, cspViolations: allCsp() };
    saveRunState(storage, run);
    setView({});
  };

  const addSecret = (value: string | null | undefined): void => {
    if (typeof value === 'string' && value.length >= 6) {
      secrets.add(value);
    }
  };

  const addDiagnostic = (id: string): void => {
    if (run.diagnostics.length < MAX_DIAGNOSTICS) {
      update({ diagnostics: [...run.diagnostics, id.slice(0, 120)] });
    }
  };

  const storedAuth = async (): Promise<AuthMetaRecord | null> => {
    const current = store;
    if (current === null) {
      return null;
    }
    try {
      const raw = await current.tx(['meta'], 'readonly', async (t) =>
        t.objectStore('meta').get(AUTH_META_KEY),
      );
      const record = readAuthMetaRecord(raw);
      addSecret(record?.accessToken);
      return record;
    } catch {
      addDiagnostic('sp1.metaReadFailed');
      return null;
    }
  };

  const seedSecrets = (): void => {
    addSecret(deps.clientId);
    addSecret(run.folderId);
    addSecret(run.probeFileId);
    for (const id of run.fileIds) {
      addSecret(id);
    }
    addSecret(run.pkce?.state);
    addSecret(run.pkce?.verifier);
  };

  const recordOutput = (
    id: Sp1CheckId,
    output: Sp1CheckOutput,
    durationMs: number | null,
  ): void => {
    const result: Sp1CheckResult = {
      outcome: output.outcome,
      evidence: redactEvidence(output.evidence, secrets),
      note: output.note === undefined ? null : redactText(output.note, secrets),
      durationMs,
      at: env.now(),
    };
    update({ results: { ...run.results, [id]: result } });
  };

  /** Runs one check unless a result already exists (a reload resumes after the last stored result). */
  const runCheck = async (context: Sp1Context, id: Sp1CheckId): Promise<void> => {
    if (run.results[id] !== undefined) {
      return;
    }
    setView({ current: id });
    const startedAt = env.monotonic();
    let output: Sp1CheckOutput;
    try {
      output = await SP1_CHECK_RUNNERS[id](context);
    } catch (error: unknown) {
      output = {
        outcome: 'failed',
        evidence: { exception: errorName(error) },
        note: 'The check stopped with an unexpected error.',
      };
    }
    recordOutput(id, output, Math.max(0, Math.round(env.monotonic() - startedAt)));
    setView({ current: null });
  };

  const runSegment = async (
    context: Sp1Context,
    ids: readonly Sp1CheckId[],
  ): Promise<'done' | 'finishing'> => {
    for (const id of ids) {
      if (run.finishing) {
        return 'finishing';
      }
      await runCheck(context, id);
    }
    return run.finishing ? 'finishing' : 'done';
  };

  const closeAndDelete = async (): Promise<void> => {
    auth?.dispose();
    auth = null;
    ctx = null;
    try {
      store?.close();
    } catch {
      // Already closed.
    }
    store = null;
    await deleteDatabase(deps.indexedDB, SP1_DB_NAME);
  };

  const reportJson = async (): Promise<string> => {
    let browser: unknown;
    try {
      browser = await deps.browserInfo();
    } catch (error: unknown) {
      browser = { error: errorName(error) };
    }
    let environment: unknown;
    try {
      environment = deps.environmentInfo();
    } catch (error: unknown) {
      environment = { error: errorName(error) };
    }
    const report = buildReport({
      commit: deps.commit,
      appVersion: deps.appVersion,
      generatedAt: env.now(),
      origin: deps.origin,
      browser,
      environment,
      results: run.results,
      cspViolations: run.cspViolations,
      diagnostics: run.diagnostics,
      secrets,
    });
    return serializeReport(report, secrets);
  };

  /** Ends the run: the report is built, the check page's database (and any token in it) is deleted. */
  const complete = async (): Promise<void> => {
    update({ step: 'done', finishing: false, pkce: null, notice: null, navStartedAt: null });
    const json = await reportJson();
    await closeAndDelete();
    setView({ phase: 'done', current: null, reportJson: json });
  };

  const finish = async (context: Sp1Context): Promise<void> => {
    update({ finishing: true });
    setView({ phase: 'running' });
    for (const id of FINISH_CHECKS) {
      await runCheck(context, id);
    }
    await complete();
  };

  const toWait = (step: WaitStep, notice: string | null = null): void => {
    update({ step, notice, navStartedAt: null });
    setView({ phase: step, current: null });
  };

  /** Shows the notice, waits, and says whether to go on (false: "Finish now" was pressed meanwhile). */
  const announceTrip = async (step: Sp1Step, notice: string): Promise<boolean> => {
    update({ step, navStartedAt: env.now(), notice });
    setView({ phase: 'navigating', current: null });
    await env.sleep(noticeDelayMs);
    return !run.finishing;
  };

  const silentRenewal = async (context: Sp1Context): Promise<void> => {
    update({ oldExpiresAt: context.auth.renewal().expiresAt });
    if (!(await announceTrip('promptNone', SP1_NOTICES.silent))) {
      await finish(context);
      return;
    }
    const outcome = await context.auth.renewSilently();
    if (outcome === 'navigating') {
      return;
    }
    recordOutput(
      'auth.promptNone',
      {
        outcome: 'failed',
        evidence: { renewSilently: outcome, authStatus: context.auth.state().status },
        note: 'renewSilently() did not start the prompt=none redirect.',
      },
      null,
    );
    toWait('waitPass2');
  };

  const revokedPromptNone = async (context: Sp1Context): Promise<void> => {
    if (!(await announceTrip('revokedPromptNone', SP1_NOTICES.revoked))) {
      await finish(context);
      return;
    }
    const current = store;
    const email = context.auth.state().account?.email ?? null;
    if (email === null) {
      addDiagnostic('revokedPromptNone.noLoginHint');
    }
    try {
      if (current === null) {
        throw new Error('sp1: no store');
      }
      const state = createAuthState(env.randomBytes);
      addSecret(state);
      // Straight to Google: the app's 30-minute silent budget (renewSilently) must not block this check.
      await storePendingRedirect(current, {
        state,
        createdAt: env.now(),
        returnRoute: '#/',
        mode: 'silent',
      });
      location.assign(
        buildAuthorizeUrl({
          clientId: context.clientId,
          redirectUri: context.redirectUri,
          state,
          prompt: 'none',
          ...(email === null ? {} : { loginHint: email }),
        }),
      );
    } catch (error: unknown) {
      recordOutput(
        'revoke.promptNone',
        {
          outcome: 'failed',
          evidence: { exception: errorName(error) },
          note: 'The page could not start the prompt=none trip.',
        },
        null,
      );
      toWait('waitPass3');
    }
  };

  const segmentA = async (context: Sp1Context): Promise<void> => {
    setView({ phase: 'running' });
    if ((await runSegment(context, SEGMENT_A)) === 'finishing') {
      await finish(context);
      return;
    }
    await silentRenewal(context);
  };

  const segmentC = async (context: Sp1Context): Promise<void> => {
    setView({ phase: 'running' });
    if ((await runSegment(context, SEGMENT_C)) === 'finishing') {
      await finish(context);
      return;
    }
    await revokedPromptNone(context);
  };

  const segmentE = async (context: Sp1Context): Promise<void> => {
    setView({ phase: 'running' });
    if ((await runSegment(context, SEGMENT_E)) === 'finishing') {
      await finish(context);
      return;
    }
    await complete();
  };

  const afterPass1 = async (context: Sp1Context): Promise<void> => {
    const problem = signInProblem(redirectResult);
    const stored = await storedAuth();
    if (problem !== null || stored === null) {
      addDiagnostic(`pass1.${problem ?? 'noToken'}`);
      toWait('ready', SP1_NOTICES.pass1Retry);
      return;
    }
    if (!stored.scopes.includes(DRIVE_SCOPE)) {
      addDiagnostic('pass1.noDriveScope');
      toWait('ready', SP1_NOTICES.pass1NoDrive);
      return;
    }
    update({ step: 'segA', notice: null });
    await segmentA(context);
  };

  const afterPromptNone = async (context: Sp1Context): Promise<void> => {
    setView({ phase: 'running' });
    await runCheck(context, 'auth.promptNone');
    toWait('waitPass2');
  };

  const afterPass2 = async (context: Sp1Context): Promise<void> => {
    const params = new URLSearchParams(deps.captured.search.replace(/^\?/, ''));
    const code = params.get('code') ?? '';
    if (code.length === 0) {
      const error = params.get('error');
      addDiagnostic(error === null ? 'pass2.noAnswer' : `pass2.error.${safeCode(error)}`);
      update({ pkce: null });
      toWait('waitPass2', SP1_NOTICES.pass2Retry);
      return;
    }
    addSecret(code);
    update({ step: 'segC', notice: null });
    await segmentC(context);
  };

  const afterRevokedPromptNone = async (context: Sp1Context): Promise<void> => {
    setView({ phase: 'running' });
    await runCheck(context, 'revoke.promptNone');
    toWait('waitPass3');
  };

  const afterPass3 = async (context: Sp1Context): Promise<void> => {
    const problem = signInProblem(redirectResult);
    const stored = await storedAuth();
    if (problem !== null || stored === null) {
      addDiagnostic(`pass3.${problem ?? 'noToken'}`);
      toWait('waitPass3', SP1_NOTICES.pass3Retry);
      return;
    }
    if (!stored.scopes.includes(DRIVE_SCOPE)) {
      addDiagnostic('pass3.noDriveScope');
      toWait('waitPass3', SP1_NOTICES.pass3NoDrive);
      return;
    }
    update({ step: 'segE', notice: null });
    await segmentE(context);
  };

  const dispatch = async (context: Sp1Context): Promise<void> => {
    if (run.finishing) {
      await finish(context);
      return;
    }
    switch (run.step) {
      case 'ready':
      case 'waitPass2':
      case 'waitPass3':
        toWait(run.step, run.notice);
        return;
      case 'pass1':
        await afterPass1(context);
        return;
      case 'segA':
        await segmentA(context);
        return;
      case 'promptNone':
        await afterPromptNone(context);
        return;
      case 'pass2':
        await afterPass2(context);
        return;
      case 'segC':
        await segmentC(context);
        return;
      case 'revokedPromptNone':
        await afterRevokedPromptNone(context);
        return;
      case 'pass3':
        await afterPass3(context);
        return;
      case 'segE':
        await segmentE(context);
        return;
      case 'done':
        await complete();
        return;
    }
  };

  const boot = async (): Promise<void> => {
    const clientId = deps.clientId;
    if (clientId === null) {
      setView({ phase: 'noClientId' });
      return;
    }
    const loaded = loadRunState(storage);
    run = loaded ?? newRunState(env.now());
    baseCsp = run.cspViolations;
    seedSecrets();
    if (loaded === null) {
      // A new run starts from an empty check database (a token from an abandoned run must not leak in).
      await deleteDatabase(deps.indexedDB, SP1_DB_NAME);
      saveRunState(storage, run);
    }
    try {
      const removed = await deps.unregisterServiceWorkers();
      if (removed > 0) {
        addDiagnostic(`sw.unregistered.${String(removed)}`);
      }
    } catch {
      addDiagnostic('sw.unregisterFailed');
    }
    if (run.step === 'done') {
      const json = await reportJson();
      setView({ phase: 'done', reportJson: json });
      return;
    }
    const opened = await openLocalStore({
      name: SP1_DB_NAME,
      indexedDB: deps.indexedDB,
      clock: { now: env.now },
    });
    store = opened;
    redirectResult = await completeAuthRedirect(opened, {
      location: { hash: deps.captured.hash },
      history: { state: null, replaceState: () => undefined },
      clock: { now: env.now },
    });
    const created = createWebTokenAuth({
      store: opened,
      fetch: env.fetch,
      clock: { now: env.now },
      timers: { setTimeout: env.setTimeout, clearTimeout: env.clearTimeout },
      randomBytes: env.randomBytes,
      docStore: { flush: () => Promise.resolve() },
      nav: {
        href: () => location.href(),
        hash: () => '#/',
        assign: (url) => {
          location.assign(url);
        },
        replaceState: () => undefined,
      },
      clientId,
      redirectUri: deps.redirectUri,
      online: deps.online,
      visibility: deps.visibility,
      idle: { isIdle: () => true, subscribe: () => () => undefined },
      work: () => ({ pendingChanges: 0, pendingFiles: 0, lastSyncAt: null }),
      beforeLeave: () => Promise.resolve(),
      safeMoment: () => true,
      redirectResult,
      onDiagnostic: addDiagnostic,
    });
    auth = created;
    await created.whenReady();
    addSecret(created.state().account?.email);
    addSecret(created.state().account?.sub);
    await storedAuth();
    const context: Sp1Context = {
      env,
      clientId,
      redirectUri: deps.redirectUri,
      auth: created,
      captured: deps.captured,
      redirectResult,
      memory,
      run: () => run,
      patch: (patch) => {
        update(patch);
      },
      addSecret,
      storedAuth,
      currentUrl: () => location.href(),
      cspCount: () => deps.csp.all().length,
      cspSince: (mark) => deps.csp.all().slice(mark),
      diagnosticsCount: () => run.diagnostics.length,
      diagnosticsSince: (mark) => run.diagnostics.slice(mark),
    };
    ctx = context;
    await dispatch(context);
  };

  /** An unexpected error ends the run with a report when it can (the diagnostics name the error). */
  const guarded = async (work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (error: unknown) {
      addDiagnostic(`runner.error.${errorName(error)}`);
      try {
        await complete();
      } catch {
        setView({
          phase: 'error',
          current: null,
          message: 'The check page stopped with an unexpected error. Click "Start over".',
        });
      }
    }
  };

  const runner: Sp1Runner = {
    getSnapshot: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async start() {
      if (started) {
        return;
      }
      started = true;
      await guarded(boot);
    },
    async startPass1() {
      const context = ctx;
      if (context === null || view.phase !== 'ready') {
        return;
      }
      update({ step: 'pass1', navStartedAt: env.now(), notice: null });
      setView({ phase: 'navigating' });
      try {
        await context.auth.signIn();
      } catch (error: unknown) {
        addDiagnostic(`pass1.startFailed.${errorName(error)}`);
        toWait('ready', SP1_NOTICES.startFailed);
      }
    },
    async startPass2() {
      const context = ctx;
      if (context === null || view.phase !== 'waitPass2') {
        return;
      }
      setView({ phase: 'navigating' });
      try {
        const pair = await createPkcePair(env.randomBytes, env.subtle);
        const state = createAuthState(env.randomBytes);
        addSecret(state);
        addSecret(pair.verifier);
        const now = env.now();
        update({
          step: 'pass2',
          navStartedAt: now,
          notice: null,
          pkce: { state, verifier: pair.verifier, createdAt: now },
        });
        const email = context.auth.state().account?.email ?? null;
        location.assign(
          buildAuthorizeUrl({
            clientId: context.clientId,
            redirectUri: context.redirectUri,
            state,
            responseType: 'code',
            prompt: 'consent',
            ...(email === null ? {} : { loginHint: email }),
            extraParams: {
              code_challenge: pair.challenge,
              code_challenge_method: 'S256',
              access_type: 'offline',
            },
          }),
        );
      } catch (error: unknown) {
        addDiagnostic(`pass2.startFailed.${errorName(error)}`);
        update({ pkce: null });
        toWait('waitPass2', SP1_NOTICES.startFailed);
      }
    },
    async startPass3() {
      const context = ctx;
      if (context === null || view.phase !== 'waitPass3') {
        return;
      }
      update({ step: 'pass3', navStartedAt: env.now(), notice: null });
      setView({ phase: 'navigating' });
      try {
        await context.auth.signIn();
      } catch (error: unknown) {
        addDiagnostic(`pass3.startFailed.${errorName(error)}`);
        toWait('waitPass3', SP1_NOTICES.startFailed);
      }
    },
    async finishNow() {
      const context = ctx;
      if (view.phase === 'running' || view.phase === 'navigating') {
        // The running segment (or the trip notice) sees the flag and finishes instead of going on.
        update({ finishing: true });
        return;
      }
      if (
        context !== null &&
        (view.phase === 'ready' || view.phase === 'waitPass2' || view.phase === 'waitPass3')
      ) {
        await guarded(() => finish(context));
      }
    },
    async copyReport() {
      const json = view.reportJson;
      if (json === null) {
        return;
      }
      if (deps.clipboard === null) {
        setView({ copyState: 'failed' });
        return;
      }
      try {
        await deps.clipboard.writeText(json);
        setView({ copyState: 'copied' });
      } catch {
        setView({ copyState: 'failed' });
      }
    },
    downloadReport() {
      const json = view.reportJson;
      if (json !== null) {
        deps.download(`nen-sp1a-report-${deps.commit}.json`, json);
      }
    },
    async startOver() {
      if (view.phase !== 'done' && view.phase !== 'error' && view.phase !== 'ready') {
        return;
      }
      clearRunState(storage);
      try {
        storage.setItem(SP1_ACTIVE_KEY, '1');
      } catch {
        // Without the flag the reload shows the app; `?sp1=1` opens the check page again.
      }
      await closeAndDelete();
      location.reload();
    },
    async exit() {
      if (
        view.phase !== 'done' &&
        view.phase !== 'error' &&
        view.phase !== 'ready' &&
        view.phase !== 'noClientId'
      ) {
        return;
      }
      clearRunState(storage);
      await closeAndDelete();
      location.assign(location.pathname());
    },
  };
  return runner;
}
