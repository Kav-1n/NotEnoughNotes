import { describe, expect, it } from 'vitest';
import { CONTACT_COOLDOWN_MS } from '@/lib/scheduler';
import { pageDocId } from '@/model';
import type { FakeFileView } from '@/sync/testing/fakeDrive';
import type { Simulator } from '@/sync/testing/simulator';
import { createFakeClock, type FakeClock, installUnhandledRejectionGuard } from '@/test/data';
import {
  addPage,
  addStroke,
  createNotebook,
  createSimHarness,
  yieldTurn,
} from '@/test/sync/devices';
import { createTabHarness, type TabHarness } from '@/test/sync/tabs';
import { DEVICE_FILE_INTERVAL_MS, POLL_IDLE_MS, PUSH_MAX_DELAY_MS } from '../config';

/**
 * B11-fix ruling 17 (ARCHITECTURE §9 E4, ADR-0002 §3): during Pencil contact only input, wet ink,
 * visible tiles and op writes run. The engine starts no cycle, push, poll, device-file write, purge
 * sweep or remote blob GC while `scheduler.inContact` is true; what comes during contact runs once
 * after `scheduler.quiet()`. Inside a cycle every Drive request waits for `quiet()`, and the work
 * after a request already in flight waits too. `pushOnHide()` never waits (E2). Real engines run
 * over FakeDrive in the multi-device simulator; a `beforeFetch` hook records when each request
 * starts.
 *
 * Deterministic under load: every wait that real async work (WebCrypto, CompressionStream on the
 * thread pool) must finish runs with the fake clock frozen, so fake time cannot race past a
 * timeout, a poll or the cooldown while the machine is slow. Fake time moves only where a test
 * moves it, by an exact amount.
 */

installUnhandledRejectionGuard();

const SECOND = 1_000;
const TEST_TIMEOUT = 180_000;
/** Past every push delay, poll interval and the device-file interval. */
const PAST_EVERY_INTERVAL_MS = PUSH_MAX_DELAY_MS + 2 * POLL_IDLE_MS + DEVICE_FILE_INTERVAL_MS;
const UPLOAD_PATH = '/upload/drive/v3/files';
/**
 * Turns of a frozen-clock window in which an engine that ignored the contact would act: the work
 * it would do next (a request, a step) needs microtasks and fake IndexedDB turns, not the clock.
 */
const WINDOW_TURNS = 2_000;
/** A frozen-clock wait gives up after as many turns as a drain (20,000 rounds of 40). */
const MAX_WAIT_TURNS = 800_000;

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

interface Traffic {
  readonly index: number;
  readonly method: string;
  readonly url: URL;
  /** Fake time when the request started. */
  readonly at: number;
}

function record(log: Traffic[], clock: FakeClock, request: Request, index: number): void {
  log.push({
    index,
    method: request.method.toUpperCase(),
    url: new URL(request.url),
    at: clock.now(),
  });
}

/** A `beforeFetch` hook that records every Drive request with the device that sent it. */
function recorder(
  log: Traffic[],
  clock: FakeClock,
): (request: Request, index: number) => Promise<void> {
  return (request, index) => {
    record(log, clock, request, index);
    return Promise.resolve();
  };
}

function requestsBy(log: readonly Traffic[], index: number): string[] {
  return log
    .filter((entry) => entry.index === index)
    .map((entry) => `${entry.method} ${entry.url.pathname}`);
}

/** Pulls (`changes.list`) of device `index`: every cycle pulls exactly once. */
function pullsBy(log: readonly Traffic[], index: number): number {
  return log.filter(
    (entry) =>
      entry.index === index && entry.method === 'GET' && entry.url.pathname === '/drive/v3/changes',
  ).length;
}

/** Log files of `docId` on Drive. */
function logsOf(sim: Simulator, docId: string): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter((file) => file.appProperties.k === 'log' && file.appProperties.doc === docId);
}

/** Resolves after `count` turns. */
async function turns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn++) {
    await yieldTurn();
  }
}

/** Resolves once `predicate` holds, checking once per turn. */
async function until(predicate: () => boolean, label: string): Promise<void> {
  for (let turn = 0; turn < MAX_WAIT_TURNS; turn++) {
    if (predicate()) {
      return;
    }
    await yieldTurn();
  }
  throw new Error(`contact test: ${label} never happened`);
}

/** Drains `promise` (pumping frames and due timers) with the fake clock frozen. */
function frozen<T>(tabs: TabHarness, promise: Promise<T>, label: string): Promise<T> {
  return tabs.drain(promise, { label, moveClock: false });
}

describe('sync engine: no Drive work during Pencil contact (B11-fix ruling 17)', () => {
  it(
    'starts no Drive request while a contact is held, then pushes once when it ends',
    async () => {
      const log: Traffic[] = [];
      const clock = createFakeClock();
      const harness = await createSimHarness({
        devices: 1,
        seed: 2171,
        prefix: 'b11-contact-a',
        clock,
        beforeFetch: recorder(log, clock),
      });
      const { sim } = harness;
      const tabs = createTabHarness(harness, 2171);
      try {
        const a = sim.device(0);
        const { pageId } = await createNotebook(a);
        await sim.converge();
        const docId = pageDocId(pageId);
        const logsBefore = logsOf(sim, docId).length;

        const release = a.services().scheduler.beginContact();
        await addStroke(a, pageId, 'during-contact');
        // E4: the stroke counts as waiting at once, while the counts read waits for quiet().
        expect(a.status().pendingChanges).toBeGreaterThan(0);
        let synced = false;
        const syncNow = a
          .engine()
          .handle.engine.syncNow()
          .then(() => {
            synced = true;
          });
        const mark = log.length;
        await sim.advance(PAST_EVERY_INTERVAL_MS);

        // No upload, list, changes or device-file call; `syncNow` waits for the contact to end.
        expect(requestsBy(log.slice(mark), 0)).toEqual([]);
        expect(synced).toBe(false);
        expect(logsOf(sim, docId)).toHaveLength(logsBefore);
        // The status never reads 0 pending, or synced, while the stroke is only on this device.
        expect(a.status().pendingChanges).toBeGreaterThan(0);
        expect(a.status().state).toBe('syncing');

        // The pen lifts; inside the cooldown nothing starts yet.
        release();
        await frozen(tabs, turns(WINDOW_TURNS), 'cooldown');
        expect(requestsBy(log.slice(mark), 0)).toEqual([]);
        expect(synced).toBe(false);
        expect(a.status().pendingChanges).toBeGreaterThan(0);

        // quiet() resolves: the push timer, every poll and `syncNow` became one cycle (one pull),
        // which pushed once. The clock stays frozen, so no poll interval passes during it.
        clock.advance(CONTACT_COOLDOWN_MS);
        await frozen(tabs, syncNow, 'syncNow');
        const traffic = requestsBy(log.slice(mark), 0).join(', ');
        expect(pullsBy(log.slice(mark), 0), traffic).toBe(1);
        expect(logsOf(sim, docId), traffic).toHaveLength(logsBefore + 1);
        expect(synced).toBe(true);
        await sim.settle();
        expect(a.status()).toMatchObject({ pendingChanges: 0, problem: null });
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'pauses a cycle at its next request when a contact begins mid-cycle, until quiet()',
    async () => {
      const log: Traffic[] = [];
      const clock = createFakeClock();
      const holder: { sim: Simulator | null } = { sim: null };
      const probe = {
        armed: false,
        release: (): void => undefined,
        /** Requests, steps and FakeDrive's handled requests when the contact began. */
        requests: 0,
        steps: 0,
        handled: 0,
        began: deferred<undefined>(),
      };
      const harness = await createSimHarness({
        devices: 1,
        seed: 2173,
        prefix: 'b11-contact-c',
        clock,
        beforeFetch: (request, index) => {
          record(log, clock, request, index);
          const current = holder.sim;
          if (
            probe.armed &&
            current !== null &&
            index === 0 &&
            request.method.toUpperCase() === 'POST' &&
            new URL(request.url).pathname === UPLOAD_PATH
          ) {
            // The pen touches down while the cycle's first upload is in flight.
            probe.armed = false;
            probe.release = current.device(0).services().scheduler.beginContact();
            probe.requests = log.length;
            probe.steps = current.device(0).steps.length;
            probe.handled = current.drive.requests.length;
            probe.began.resolve(undefined);
          }
          return Promise.resolve();
        },
      });
      const { sim } = harness;
      holder.sim = sim;
      const tabs = createTabHarness(harness, 2173);
      try {
        const a = sim.device(0);
        const { notebookId, pageId } = await createNotebook(a);
        const secondId = await addPage(a, notebookId);
        await sim.converge();
        const first = pageDocId(pageId);
        const second = pageDocId(secondId);
        const firstBefore = logsOf(sim, first).length;
        const secondBefore = logsOf(sim, second).length;
        // Armed first: whichever cycle uploads these strokes is probed.
        probe.armed = true;
        await addStroke(a, pageId, 'first-page');
        await addStroke(a, secondId, 'second-page');

        let synced = false;
        const syncNow = a
          .engine()
          .handle.engine.syncNow()
          .then(() => {
            synced = true;
          });
        await frozen(tabs, probe.began.promise, 'contact began');
        // FakeDrive logs a request once it has run it: the upload in flight commits.
        await frozen(
          tabs,
          until(() => sim.drive.requests.length > probe.handled, 'the upload commit'),
          'upload commit',
        );
        // Push timers fire with the contact held; a cycle that ignored it would act now.
        clock.advance(5 * SECOND);
        await frozen(tabs, turns(WINDOW_TURNS), 'contact held');

        // Nothing after the upload ran: no request started and its confirm (`push:uploaded`) waits.
        expect(requestsBy(log.slice(probe.requests), 0)).toEqual([]);
        expect(a.steps.slice(probe.steps)).toEqual([]);
        expect(synced).toBe(false);
        expect(logsOf(sim, first).length + logsOf(sim, second).length).toBe(
          firstBefore + secondBefore + 1,
        );

        // The pen lifts; inside the cooldown the cycle stays paused.
        const releasedAt = clock.now();
        probe.release();
        await frozen(tabs, turns(WINDOW_TURNS), 'cooldown');
        expect(requestsBy(log.slice(probe.requests), 0)).toEqual([]);
        expect(a.steps.slice(probe.steps)).toEqual([]);

        // quiet() resolves: the cycle resumes and pushes both pages.
        clock.advance(CONTACT_COOLDOWN_MS);
        await frozen(tabs, syncNow, 'syncNow');
        const resumed = log[probe.requests];
        expect(resumed?.at).toBeGreaterThanOrEqual(releasedAt + CONTACT_COOLDOWN_MS);
        expect(a.steps.slice(probe.steps)).toContain('push:uploaded');
        expect(synced).toBe(true);
        expect(logsOf(sim, first)).toHaveLength(firstBefore + 1);
        expect(logsOf(sim, second)).toHaveLength(secondBefore + 1);
        await sim.settle();
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'starts no cycle that was queued in the turn a contact began',
    async () => {
      const log: Traffic[] = [];
      const clock = createFakeClock();
      const harness = await createSimHarness({
        devices: 1,
        seed: 2175,
        prefix: 'b11-contact-e',
        clock,
        beforeFetch: recorder(log, clock),
      });
      const { sim } = harness;
      const tabs = createTabHarness(harness, 2175);
      try {
        const a = sim.device(0);
        const { pageId } = await createNotebook(a);
        await sim.converge();
        const docId = pageDocId(pageId);
        const logsBefore = logsOf(sim, docId).length;
        await addStroke(a, pageId, 'queued');
        const mark = log.length;
        const steps = a.steps.length;

        // Showing the tab again queues a cycle at once; the pen touches down in the same turn.
        a.visibility.setVisible(false);
        a.visibility.setVisible(true);
        const release = a.services().scheduler.beginContact();
        // The push timer fires with the contact held.
        clock.advance(5 * SECOND);
        await frozen(tabs, turns(WINDOW_TURNS), 'contact held');

        // The cycle never started: no request, and not even the local `push:pending` step.
        expect(requestsBy(log.slice(mark), 0)).toEqual([]);
        expect(a.steps.slice(steps)).toEqual([]);

        // The pen lifts: `idle()` counts the cycle the contact held back, so it settles only
        // after that cycle, once quiet() resolves.
        release();
        let idle = false;
        const settled = a
          .engine()
          .idle()
          .then(() => {
            idle = true;
          });
        await frozen(tabs, turns(WINDOW_TURNS), 'cooldown');
        expect(idle).toBe(false);
        expect(requestsBy(log.slice(mark), 0)).toEqual([]);
        // The held-back cycle itself waits out the cooldown: not even its local work has started.
        expect(a.steps.slice(steps)).toEqual([]);

        clock.advance(CONTACT_COOLDOWN_MS);
        await frozen(tabs, settled, 'idle');
        expect(a.steps.slice(steps)).toContain('push:confirmed');
        expect(logsOf(sim, docId)).toHaveLength(logsBefore + 1);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'pushes on hide at once, after the contact hiding ended and even with one still held',
    async () => {
      const clock = createFakeClock();
      const harness = await createSimHarness({
        devices: 1,
        seed: 2174,
        prefix: 'b11-contact-d',
        clock,
      });
      const { sim } = harness;
      const tabs = createTabHarness(harness, 2174);
      try {
        const a = sim.device(0);
        const handle = a.engine().handle;
        const { pageId } = await createNotebook(a);
        await sim.converge();
        const docId = pageDocId(pageId);
        const logsBefore = logsOf(sim, docId).length;

        // E2: hiding ends every contact first; the hide push starts inside the contact cooldown.
        // The clock stays frozen: a push that waited for quiet() would never settle.
        const contact = a.services().scheduler.beginContact();
        await addStroke(a, pageId, 'last-stroke');
        contact();
        a.visibility.setVisible(false);
        expect(await frozen(tabs, handle.pushOnHide(), 'pushOnHide')).toBe('pushed');
        expect(logsOf(sim, docId)).toHaveLength(logsBefore + 1);

        // The hide push never waits for quiet(), even with a contact still held.
        a.visibility.setVisible(true);
        await sim.settle();
        const held = a.services().scheduler.beginContact();
        await addStroke(a, pageId, 'held-stroke');
        a.visibility.setVisible(false);
        expect(await frozen(tabs, handle.pushOnHide(), 'pushOnHide held')).toBe('pushed');
        expect(logsOf(sim, docId)).toHaveLength(logsBefore + 2);
        held();
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});
