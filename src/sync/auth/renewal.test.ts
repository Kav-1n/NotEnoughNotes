import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createTestIdleGate } from '@/test/idle';
import {
  HIDDEN_FOR_MS,
  IDLE_FOR_MS,
  RENEW_BEFORE_EXPIRY_MS,
  SILENT_RENEWAL_BUDGET_MS,
  STALE_PULL_MS,
  createActivityTracker,
  isSafeMoment,
  safeMomentInput,
  silentBudgetAllows,
  type SafeMomentInput,
} from './renewal';

const NOW = 1_800_000_000_000;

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
