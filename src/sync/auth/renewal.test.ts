import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeClock, type FakeClock } from '@/test/data/fakeClock';
import { createTestIdleGate, type TestIdleGateHandle } from '@/test/idle';
import {
  createClockTimers,
  createFakeOnline,
  createFakeVisibility,
  type FakeOnline,
  type FakeVisibility,
} from '../testing/fakes';
import {
  HIDDEN_FOR_MS,
  IDLE_FOR_MS,
  RENEW_BEFORE_EXPIRY_MS,
  RENEWAL_RETRY_MS,
  RENEWAL_TIMER_MAX_MS,
  RENEWAL_TIMER_MIN_MS,
  SILENT_RENEWAL_BUDGET_MS,
  STALE_PULL_MS,
  createActivityTracker,
  createRenewalScheduler,
  isSafeMoment,
  nextSafeMomentAt,
  safeMomentInput,
  silentBudgetAllows,
  type ActivityTracker,
  type RenewalAuth,
  type RenewalInputs,
  type RenewalScheduler,
  type RenewalWork,
  type SafeMomentInput,
} from './renewal';
import type { AuthState } from './types';

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const HOUR = 60 * MIN;

/** Every condition holds: idle for 2 min, token expiring in 1 min, one change waiting, no attempt yet. */
function safe(overrides: Partial<SafeMomentInput> = {}): SafeMomentInput {
  return {
    now: NOW,
    online: true,
    expiresAt: NOW + 60_000,
    pendingChanges: 1,
    pendingFiles: 0,
    lastSyncAt: NOW - 60_000,
    idle: true,
    idleSince: NOW - 2 * IDLE_FOR_MS,
    visibleSince: NOW - 10 * 60_000,
    hiddenForMs: 0,
    inputSinceVisible: true,
    lastSilentAt: null,
    ...overrides,
  };
}

function visibilitySource(initial: boolean) {
  let visible = initial;
  const listeners = new Set<() => void>();
  return {
    visible: () => visible,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(value: boolean) {
      visible = value;
      for (const listener of [...listeners]) listener();
    },
  };
}

describe('isSafeMoment (ADR-0004 §13.1, one case per condition)', () => {
  it('is safe when every condition holds', () => {
    expect(isSafeMoment(safe())).toBe(true);
  });

  it('needs the network', () => {
    expect(isSafeMoment(safe({ online: false }))).toBe(false);
  });

  it('needs the app visible: a redirect from a hidden app may never finish', () => {
    expect(isSafeMoment(safe({ visibleSince: null }))).toBe(false);
    expect(
      isSafeMoment(
        safe({ visibleSince: null, hiddenForMs: HIDDEN_FOR_MS, inputSinceVisible: false }),
      ),
    ).toBe(false);
  });

  it('needs a token that expired or expires within 5 min', () => {
    expect(isSafeMoment(safe({ expiresAt: NOW + RENEW_BEFORE_EXPIRY_MS }))).toBe(true);
    expect(isSafeMoment(safe({ expiresAt: NOW + RENEW_BEFORE_EXPIRY_MS + 1 }))).toBe(false);
    expect(isSafeMoment(safe({ expiresAt: NOW - 1 }))).toBe(true);
    expect(isSafeMoment(safe({ expiresAt: null }))).toBe(true);
  });

  it('needs work waiting: pending changes or files, or a pull older than 10 min', () => {
    const nothing = { pendingChanges: 0, pendingFiles: 0, lastSyncAt: NOW - 60_000 };
    expect(isSafeMoment(safe(nothing))).toBe(false);
    expect(isSafeMoment(safe({ ...nothing, pendingFiles: 2 }))).toBe(true);
    expect(isSafeMoment(safe({ ...nothing, lastSyncAt: NOW - STALE_PULL_MS }))).toBe(false);
    expect(isSafeMoment(safe({ ...nothing, lastSyncAt: NOW - STALE_PULL_MS - 1 }))).toBe(true);
    expect(isSafeMoment(safe({ ...nothing, lastSyncAt: null }))).toBe(true);
  });

  it('needs the idle gate open right now', () => {
    expect(isSafeMoment(safe({ idle: false, idleSince: null }))).toBe(false);
    expect(
      isSafeMoment(
        safe({
          idle: false,
          idleSince: null,
          hiddenForMs: HIDDEN_FOR_MS,
          inputSinceVisible: false,
        }),
      ),
    ).toBe(false);
  });

  it('needs 60 s idle, or just visible after 60 s hidden with no input since', () => {
    expect(isSafeMoment(safe({ idleSince: NOW - IDLE_FOR_MS }))).toBe(true);
    expect(isSafeMoment(safe({ idleSince: NOW - IDLE_FOR_MS + 1 }))).toBe(false);
    const justVisible = { idleSince: NOW - 1_000, visibleSince: NOW - 1_000 };
    expect(
      isSafeMoment(safe({ ...justVisible, hiddenForMs: HIDDEN_FOR_MS, inputSinceVisible: false })),
    ).toBe(true);
    expect(
      isSafeMoment(
        safe({ ...justVisible, hiddenForMs: HIDDEN_FOR_MS - 1, inputSinceVisible: false }),
      ),
    ).toBe(false);
    expect(
      isSafeMoment(safe({ ...justVisible, hiddenForMs: HIDDEN_FOR_MS, inputSinceVisible: true })),
    ).toBe(false);
  });

  it('allows one attempt per 30 min', () => {
    expect(isSafeMoment(safe({ lastSilentAt: NOW - SILENT_RENEWAL_BUDGET_MS + 1 }))).toBe(false);
    expect(isSafeMoment(safe({ lastSilentAt: NOW - SILENT_RENEWAL_BUDGET_MS }))).toBe(true);
  });

  it('is false whenever any single condition fails (property)', () => {
    const breakers: ((input: SafeMomentInput) => SafeMomentInput)[] = [
      (i) => ({ ...i, online: false }),
      (i) => ({ ...i, visibleSince: null }),
      (i) => ({ ...i, expiresAt: i.now + RENEW_BEFORE_EXPIRY_MS + 1 }),
      (i) => ({ ...i, pendingChanges: 0, pendingFiles: 0, lastSyncAt: i.now }),
      (i) => ({ ...i, idle: false, idleSince: null }),
      (i) => ({ ...i, idleSince: i.now, inputSinceVisible: true }),
      (i) => ({ ...i, lastSilentAt: i.now }),
    ];
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4_000_000_000_000 }),
        fc.integer({ min: 0, max: breakers.length - 1 }),
        (now, which) => {
          const base = safe({
            now,
            expiresAt: now,
            lastSyncAt: null,
            idleSince: now - IDLE_FOR_MS,
            lastSilentAt: null,
          });
          expect(isSafeMoment(base)).toBe(true);
          const breaker = breakers[which];
          expect(breaker).toBeDefined();
          expect(isSafeMoment(breaker?.(base) ?? base)).toBe(false);
        },
      ),
    );
  });
});

describe('silentBudgetAllows', () => {
  it('counts the distance both ways so a clock jump back never blocks renewal for long', () => {
    expect(silentBudgetAllows(NOW, null)).toBe(true);
    expect(silentBudgetAllows(NOW, NOW - SILENT_RENEWAL_BUDGET_MS)).toBe(true);
    expect(silentBudgetAllows(NOW, NOW - 1)).toBe(false);
    expect(silentBudgetAllows(NOW, NOW + 1)).toBe(false);
    expect(silentBudgetAllows(NOW, NOW + SILENT_RENEWAL_BUDGET_MS)).toBe(true);
  });
});

describe('createActivityTracker', () => {
  it('treats a cold start as just visible after a long time hidden, until the first input', () => {
    let now = NOW;
    const idle = createTestIdleGate(true);
    const visibility = visibilitySource(true);
    const tracker = createActivityTracker({ clock: { now: () => now }, idle, visibility });
    expect(tracker.snapshot()).toEqual({
      idle: true,
      idleSince: NOW,
      visibleSince: NOW,
      hiddenForMs: Number.POSITIVE_INFINITY,
      inputSinceVisible: false,
    });
    now += 1_000;
    idle.setIdle(false);
    expect(tracker.snapshot()).toMatchObject({
      idle: false,
      idleSince: null,
      inputSinceVisible: true,
    });
    now += 1_000;
    idle.setIdle(true);
    expect(tracker.snapshot()).toMatchObject({ idle: true, idleSince: NOW + 2_000 });
    tracker.dispose();
  });

  it('measures how long the app was hidden and resets input on return', () => {
    let now = NOW;
    const idle = createTestIdleGate(false);
    const visibility = visibilitySource(true);
    const tracker = createActivityTracker({ clock: { now: () => now }, idle, visibility });
    const seen: number[] = [];
    const off = tracker.subscribe(() => seen.push(now));
    idle.setIdle(true);
    idle.setIdle(false);
    expect(tracker.snapshot().inputSinceVisible).toBe(true);
    now += 1_000;
    visibility.set(false);
    expect(tracker.snapshot()).toMatchObject({ visibleSince: null });
    now += 90_000;
    visibility.set(true);
    expect(tracker.snapshot()).toMatchObject({
      visibleSince: NOW + 91_000,
      hiddenForMs: 90_000,
      inputSinceVisible: false,
    });
    visibility.set(true);
    expect(seen).toHaveLength(4);
    off();
    tracker.dispose();
    idle.setIdle(true);
    expect(seen).toHaveLength(4);
  });

  it('starts hidden when the app boots in the background', () => {
    let now = NOW;
    const visibility = visibilitySource(false);
    const tracker = createActivityTracker({
      clock: { now: () => now },
      idle: createTestIdleGate(true),
      visibility,
    });
    expect(tracker.snapshot()).toMatchObject({ visibleSince: null });
    now += 30_000;
    visibility.set(true);
    expect(tracker.snapshot()).toMatchObject({ visibleSince: NOW + 30_000, hiddenForMs: 30_000 });
    tracker.dispose();
  });
});

describe('safeMomentInput', () => {
  it('reads the live sources into one input', () => {
    const input = safeMomentInput({
      now: NOW,
      online: { online: () => false, subscribe: () => () => undefined },
      activity: {
        idle: true,
        idleSince: NOW - 1,
        visibleSince: NOW - 2,
        hiddenForMs: 3,
        inputSinceVisible: false,
      },
      work: { pendingChanges: 4, pendingFiles: 5, lastSyncAt: 6 },
      expiresAt: 7,
      lastSilentAt: 8,
    });
    expect(input).toEqual({
      now: NOW,
      online: false,
      idle: true,
      idleSince: NOW - 1,
      visibleSince: NOW - 2,
      hiddenForMs: 3,
      inputSinceVisible: false,
      pendingChanges: 4,
      pendingFiles: 5,
      lastSyncAt: 6,
      expiresAt: 7,
      lastSilentAt: 8,
    });
  });
});

describe('nextSafeMomentAt', () => {
  it('is now when the rule holds now', () => {
    expect(nextSafeMomentAt(safe())).toBe(NOW);
  });

  it('is null when only an event can help: offline, hidden, busy, idle with no start', () => {
    expect(nextSafeMomentAt(safe({ online: false }))).toBeNull();
    expect(nextSafeMomentAt(safe({ visibleSince: null }))).toBeNull();
    expect(nextSafeMomentAt(safe({ idle: false, idleSince: null }))).toBeNull();
    expect(nextSafeMomentAt(safe({ idleSince: null }))).toBeNull();
  });

  it('waits for the latest time-based condition', () => {
    expect(nextSafeMomentAt(safe({ expiresAt: NOW + HOUR }))).toBe(
      NOW + HOUR - RENEW_BEFORE_EXPIRY_MS,
    );
    expect(nextSafeMomentAt(safe({ idleSince: NOW - 1_000 }))).toBe(NOW - 1_000 + IDLE_FOR_MS);
    expect(nextSafeMomentAt(safe({ pendingChanges: 0, lastSyncAt: NOW - MIN }))).toBe(
      NOW - MIN + STALE_PULL_MS + 1,
    );
    expect(nextSafeMomentAt(safe({ lastSilentAt: NOW - MIN }))).toBe(
      NOW - MIN + SILENT_RENEWAL_BUDGET_MS,
    );
    expect(nextSafeMomentAt(safe({ expiresAt: NOW + HOUR, idleSince: NOW - 1_000 }))).toBe(
      NOW + HOUR - RENEW_BEFORE_EXPIRY_MS,
    );
  });

  it('skips the 30 min around a last attempt that lies ahead after a clock jump back', () => {
    const ahead = NOW + 2 * HOUR;
    expect(nextSafeMomentAt(safe({ lastSilentAt: ahead }))).toBe(NOW);
    expect(
      nextSafeMomentAt(safe({ lastSilentAt: ahead, expiresAt: ahead + RENEW_BEFORE_EXPIRY_MS })),
    ).toBe(ahead + SILENT_RENEWAL_BUDGET_MS);
  });

  it('names the first time the rule holds when no event happens (property)', () => {
    const offset = (min: number, max: number) => fc.integer({ min, max }).map((d) => NOW + d);
    const input: fc.Arbitrary<SafeMomentInput> = fc.record({
      now: fc.constant(NOW),
      online: fc.boolean(),
      expiresAt: fc.option(offset(-2 * HOUR, 3 * HOUR), { nil: null }),
      pendingChanges: fc.nat({ max: 2 }),
      pendingFiles: fc.nat({ max: 2 }),
      lastSyncAt: fc.option(offset(-30 * MIN, 0), { nil: null }),
      idle: fc.boolean(),
      idleSince: fc.option(offset(-3 * MIN, 0), { nil: null }),
      visibleSince: fc.option(offset(-3 * MIN, 0), { nil: null }),
      hiddenForMs: fc.oneof(
        fc.constant(Number.POSITIVE_INFINITY),
        fc.integer({ min: 0, max: 3 * MIN }),
      ),
      inputSinceVisible: fc.boolean(),
      lastSilentAt: fc.option(offset(-90 * MIN, 3 * HOUR), { nil: null }),
    });
    fc.assert(
      fc.property(input, fc.double({ min: 0, max: 1, noNaN: true }), (base, fraction) => {
        const at = nextSafeMomentAt(base);
        if (at === null) {
          for (const later of [0, 1, IDLE_FOR_MS, STALE_PULL_MS + 1, SILENT_RENEWAL_BUDGET_MS]) {
            expect(isSafeMoment({ ...base, now: base.now + later })).toBe(false);
          }
          expect(isSafeMoment({ ...base, now: base.now + 6 * HOUR })).toBe(false);
          return;
        }
        expect(at).toBeGreaterThanOrEqual(base.now);
        expect(isSafeMoment({ ...base, now: at })).toBe(true);
        if (at > base.now) {
          expect(isSafeMoment({ ...base, now: at - 1 })).toBe(false);
          const before = base.now + Math.floor(fraction * (at - base.now));
          expect(isSafeMoment({ ...base, now: Math.min(before, at - 1) })).toBe(false);
        }
      }),
      { numRuns: 500 },
    );
  });
});

type RenewResult = 'renewed' | 'navigating' | 'unavailable';

interface RenewCall {
  resolve(result: RenewResult): void;
  reject(error: Error): void;
}

interface FakeAuthOptions {
  readonly status?: AuthState['status'];
  readonly inputs?: Partial<RenewalInputs>;
  readonly problem?: string | null;
}

interface FakeRenewalAuth extends RenewalAuth {
  /** One entry per `renewSilently()` call, in order. */
  readonly calls: RenewCall[];
  /** Changes the state and notifies subscribers, as the provider does. */
  set(next: FakeAuthOptions): void;
}

function fakeRenewalAuth(initial: FakeAuthOptions = {}): FakeRenewalAuth {
  let status: AuthState['status'] = initial.status ?? 'verified';
  let inputs: RenewalInputs = {
    expiresAt: NOW + HOUR,
    lastSilentAt: null,
    silentFailed: false,
    ...initial.inputs,
  };
  let problem: string | null = initial.problem ?? null;
  const listeners = new Set<() => void>();
  const calls: RenewCall[] = [];
  return {
    calls,
    state: () => ({
      status,
      account: status === 'signedOut' ? null : { sub: 'sub-1', email: 'a@example.com' },
    }),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    problem: () => problem,
    renewal: () => inputs,
    renewSilently: () =>
      new Promise<RenewResult>((resolve, reject) => {
        calls.push({ resolve, reject });
      }),
    set(next) {
      status = next.status ?? status;
      inputs = { ...inputs, ...next.inputs };
      problem = next.problem === undefined ? problem : next.problem;
      for (const listener of [...listeners]) listener();
    },
  };
}

interface Harness {
  readonly clock: FakeClock;
  readonly idle: TestIdleGateHandle;
  readonly visibility: FakeVisibility;
  readonly online: FakeOnline;
  readonly tracker: ActivityTracker;
  readonly auth: FakeRenewalAuth;
  readonly scheduler: RenewalScheduler;
  readonly diagnostics: string[];
  setWork(next: Partial<RenewalWork>): void;
}

const disposers: (() => void)[] = [];

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

/**
 * A fresh install on a fake clock at `NOW`: visible and idle from a cold start (so "just visible" holds until the
 * first input), online, one change waiting, a verified token expiring in an hour.
 */
function harness(
  options: {
    readonly idle?: boolean;
    readonly visible?: boolean;
    readonly online?: boolean;
    readonly auth?: FakeAuthOptions;
    readonly work?: Partial<RenewalWork>;
    readonly throwingDiagnostics?: boolean;
  } = {},
): Harness {
  const clock = createFakeClock(NOW, 0);
  const idle = createTestIdleGate(options.idle ?? true);
  const visibility = createFakeVisibility(options.visible ?? true);
  const online = createFakeOnline(options.online ?? true);
  const tracker = createActivityTracker({ clock, idle, visibility });
  const auth = fakeRenewalAuth(options.auth);
  let work: RenewalWork = {
    pendingChanges: 1,
    pendingFiles: 0,
    lastSyncAt: NOW - MIN,
    ...options.work,
  };
  const workListeners = new Set<() => void>();
  const diagnostics: string[] = [];
  const scheduler = createRenewalScheduler({
    clock,
    timers: createClockTimers(clock),
    online,
    activity: tracker,
    auth,
    work: () => work,
    subscribeWork: (listener) => {
      workListeners.add(listener);
      return () => {
        workListeners.delete(listener);
      };
    },
    onDiagnostic: (id) => {
      diagnostics.push(id);
      if (options.throwingDiagnostics === true) {
        throw new Error('diagnostics down');
      }
    },
  });
  disposers.push(() => {
    scheduler.dispose();
    tracker.dispose();
  });
  return {
    clock,
    idle,
    visibility,
    online,
    tracker,
    auth,
    scheduler,
    diagnostics,
    setWork(next) {
      work = { ...work, ...next };
      for (const listener of [...workListeners]) listener();
    },
  };
}

/** Lets a settled `renewSilently()` reach the scheduler. */
async function settled(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

describe('createRenewalScheduler (B11w Deliverable 3)', () => {
  it('arms one timer for the token expiry window and renews there', () => {
    const h = harness();
    expect(h.auth.calls).toHaveLength(0);
    expect(h.scheduler.nextCheckAt()).toBe(NOW + HOUR - RENEW_BEFORE_EXPIRY_MS);
    expect(h.clock.pendingTimers()).toBe(1);
    h.clock.advance(HOUR - RENEW_BEFORE_EXPIRY_MS - 1);
    expect(h.auth.calls).toHaveLength(0);
    h.clock.advance(1);
    expect(h.auth.calls).toHaveLength(1);
    expect(h.diagnostics).toEqual(['auth.renewAtSafeMoment']);
    expect(h.scheduler.nextCheckAt()).toBeNull();
  });

  it('never interrupts input: drops the timer while busy and waits for 60 s of idle', () => {
    const h = harness({ auth: { inputs: { expiresAt: NOW + 6 * MIN } } });
    expect(h.scheduler.nextCheckAt()).toBe(NOW + MIN);
    h.idle.setIdle(false);
    expect(h.scheduler.nextCheckAt()).toBeNull();
    expect(h.clock.pendingTimers()).toBe(0);
    h.clock.advance(2 * MIN);
    expect(h.auth.calls).toHaveLength(0);
    h.idle.setIdle(true);
    expect(h.scheduler.nextCheckAt()).toBe(NOW + 2 * MIN + IDLE_FOR_MS);
    h.clock.advance(IDLE_FOR_MS - 1);
    expect(h.auth.calls).toHaveLength(0);
    h.clock.advance(1);
    expect(h.auth.calls).toHaveLength(1);
  });

  it('renews on return after 60 s hidden with no input, never while hidden or offline', () => {
    const h = harness({ visible: false, idle: false, auth: { inputs: { expiresAt: NOW + MIN } } });
    expect(h.scheduler.nextCheckAt()).toBeNull();
    h.clock.advance(90_000);
    h.idle.setIdle(true);
    expect(h.auth.calls).toHaveLength(0);
    h.online.setOnline(false);
    h.visibility.setVisible(true);
    expect(h.auth.calls).toHaveLength(0);
    expect(h.scheduler.nextCheckAt()).toBeNull();
    h.online.setOnline(true);
    expect(h.auth.calls).toHaveLength(1);

    // Back after only 30 s: the 60 s idle rule applies instead.
    const brief = harness({
      visible: false,
      idle: false,
      auth: { inputs: { expiresAt: NOW + MIN } },
    });
    brief.clock.advance(30_000);
    brief.idle.setIdle(true);
    brief.visibility.setVisible(true);
    expect(brief.auth.calls).toHaveLength(0);
    expect(brief.scheduler.nextCheckAt()).toBe(NOW + 30_000 + IDLE_FOR_MS);
  });

  it('keeps one attempt in flight and waits 60 s after one that stayed on the page', async () => {
    const h = harness({ auth: { inputs: { expiresAt: NOW + MIN } } });
    expect(h.auth.calls).toHaveLength(1);
    h.scheduler.evaluate();
    h.online.setOnline(false);
    h.online.setOnline(true);
    h.setWork({ pendingChanges: 2 });
    h.auth.set({ status: 'reconnect' });
    expect(h.auth.calls).toHaveLength(1);
    h.auth.calls[0]?.resolve('unavailable');
    await settled();
    expect(h.scheduler.nextCheckAt()).toBe(NOW + RENEWAL_RETRY_MS);
    h.clock.advance(RENEWAL_RETRY_MS - 1);
    expect(h.auth.calls).toHaveLength(1);
    h.clock.advance(1);
    expect(h.auth.calls).toHaveLength(2);
    h.auth.calls[1]?.resolve('navigating');
    await settled();
    expect(h.scheduler.nextCheckAt()).toBe(NOW + 2 * RENEWAL_RETRY_MS);
  });

  it('records a failed attempt as a diagnostic and retries after 60 s', async () => {
    const h = harness({ auth: { inputs: { expiresAt: NOW + MIN } } });
    h.auth.calls[0]?.reject(new Error('boom'));
    await settled();
    expect(h.diagnostics).toEqual(['auth.renewAtSafeMoment', 'auth.renewFailed']);
    expect(h.scheduler.nextCheckAt()).toBe(NOW + RENEWAL_RETRY_MS);
  });

  it('re-arms for the new token after a renewal', async () => {
    const h = harness({ auth: { inputs: { expiresAt: NOW + MIN } } });
    h.auth.set({ inputs: { expiresAt: NOW + HOUR } });
    expect(h.auth.calls).toHaveLength(1);
    h.auth.calls[0]?.resolve('renewed');
    await settled();
    expect(h.scheduler.nextCheckAt()).toBe(NOW + HOUR - RENEW_BEFORE_EXPIRY_MS);
    expect(h.auth.calls).toHaveLength(1);
  });

  const blocked: readonly { readonly name: string; readonly auth: FakeAuthOptions }[] = [
    { name: 'signed out', auth: { status: 'signedOut' } },
    { name: 'unverified', auth: { status: 'unverified' } },
    { name: 'an S7/S8 problem open', auth: { problem: 'mismatch' } },
    { name: 'no stored token', auth: { inputs: { expiresAt: null } } },
    { name: 'a failed silent attempt', auth: { inputs: { silentFailed: true } } },
  ];

  it.each(blocked)('never renews with $name, and re-checks when auth changes', ({ auth }) => {
    const h = harness({ auth: { ...auth, inputs: { expiresAt: NOW + MIN, ...auth.inputs } } });
    expect(h.auth.calls).toHaveLength(0);
    expect(h.scheduler.nextCheckAt()).toBeNull();
    h.clock.advance(HOUR);
    expect(h.auth.calls).toHaveLength(0);
    h.auth.set({
      status: 'reconnect',
      problem: null,
      inputs: { expiresAt: NOW + HOUR, silentFailed: false },
    });
    expect(h.auth.calls).toHaveLength(1);
  });

  it('waits for work: a pull older than 10 min, or a change waiting', () => {
    const idleWork = { pendingChanges: 0, pendingFiles: 0, lastSyncAt: NOW - MIN };
    const stale = harness({ auth: { inputs: { expiresAt: NOW + MIN } }, work: idleWork });
    expect(stale.auth.calls).toHaveLength(0);
    expect(stale.scheduler.nextCheckAt()).toBe(NOW - MIN + STALE_PULL_MS + 1);
    stale.clock.advance(STALE_PULL_MS - MIN);
    expect(stale.auth.calls).toHaveLength(0);
    stale.clock.advance(1);
    expect(stale.auth.calls).toHaveLength(1);

    const change = harness({ auth: { inputs: { expiresAt: NOW + MIN } }, work: idleWork });
    change.clock.advance(MIN);
    change.setWork({ pendingFiles: 1 });
    expect(change.auth.calls).toHaveLength(1);
  });

  it('keeps its one timer between 1 s and 24 h', () => {
    const far = harness({ auth: { inputs: { expiresAt: NOW + 48 * HOUR } } });
    expect(far.scheduler.nextCheckAt()).toBe(NOW + RENEWAL_TIMER_MAX_MS);
    far.clock.advance(RENEWAL_TIMER_MAX_MS);
    expect(far.auth.calls).toHaveLength(0);
    expect(far.scheduler.nextCheckAt()).toBe(NOW + 48 * HOUR - RENEW_BEFORE_EXPIRY_MS);
    expect(far.clock.pendingTimers()).toBe(1);

    const soon = harness({ auth: { inputs: { expiresAt: NOW + RENEW_BEFORE_EXPIRY_MS + 300 } } });
    expect(soon.scheduler.nextCheckAt()).toBe(NOW + RENEWAL_TIMER_MIN_MS);
    soon.clock.advance(RENEWAL_TIMER_MIN_MS);
    expect(soon.auth.calls).toHaveLength(1);
  });

  it('keeps renewing when the diagnostic sink throws', () => {
    const h = harness({ auth: { inputs: { expiresAt: NOW + MIN } }, throwingDiagnostics: true });
    expect(h.auth.calls).toHaveLength(1);
    expect(h.diagnostics).toEqual(['auth.renewAtSafeMoment']);
  });

  it('drops its timer and listeners on dispose, also with an attempt in flight', async () => {
    const h = harness();
    expect(h.clock.pendingTimers()).toBe(1);
    h.scheduler.dispose();
    expect(h.scheduler.nextCheckAt()).toBeNull();
    expect(h.clock.pendingTimers()).toBe(0);
    h.auth.set({ inputs: { expiresAt: NOW + MIN } });
    h.idle.setIdle(false);
    h.idle.setIdle(true);
    h.setWork({ pendingFiles: 3 });
    h.clock.advance(2 * HOUR);
    h.scheduler.evaluate();
    expect(h.auth.calls).toHaveLength(0);

    const busy = harness({ auth: { inputs: { expiresAt: NOW + MIN } } });
    expect(busy.auth.calls).toHaveLength(1);
    busy.scheduler.dispose();
    busy.auth.calls[0]?.resolve('unavailable');
    await settled();
    expect(busy.scheduler.nextCheckAt()).toBeNull();
    expect(busy.clock.pendingTimers()).toBe(0);
  });
});
