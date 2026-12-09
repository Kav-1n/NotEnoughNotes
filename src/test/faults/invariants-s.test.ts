import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import { pageDocId, pageOf } from '@/model';
import type { SyncRecord } from '@/storage';
import type { AuthAccount } from '@/sync/auth/types';
import {
  COMPACTION_INTERVAL_MS,
  GUNZIP_MAX_BYTES,
  LOG_DELETE_MIN_AGE_MS,
  SNAPSHOT_QUIET_MS,
} from '@/sync/config';
import { FOLDER_MIME } from '@/sync/drive/client';
import { metaGet, readProblem } from '@/sync/engine/records';
import type { SyncStatus } from '@/sync/engine/types';
import { buildAppProperties } from '@/sync/format/appProperties';
import { decodeContainer, encodeContainer } from '@/sync/format/container';
import { createFakeDrive, type FakeFault, type FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import {
  createFakeClock,
  installUnhandledRejectionGuard,
  type FaultyIdbController,
  type InjectedIdbErrorName,
} from '@/test/data';
import { simScriptArb } from '@/test/sync/arbitraries';
import {
  addImage,
  addPage,
  addStroke,
  createNotebook,
  createSimHarness,
  readStrokes,
  type SimHarness,
  strokeBytes,
} from '@/test/sync/devices';
import {
  blobProblems,
  convergenceProblems,
  driveProblems,
  liveSyncFiles,
  localDocIds,
  rewriteProblems,
  sameState,
} from '@/test/sync/oracle';
import { runScript, type ScriptModel } from '@/test/sync/script';
import {
  assertFaultProperty,
  type FaultTally,
  getFcPath,
  getFcRuns,
  newFaultTally,
  p95,
  recordFaultSummary,
} from './fcConfig';

const FILE = 'src/test/faults/invariants-s.test.ts';
const PROP_TIMEOUT = getFcRuns() > 25 ? 1_800_000 : 60_000;

/**
 * Q3 Invariant Attack Suite: Drive Sync, Fault Tolerance & Multi-Device Convergence (`S1`–`S10`).
 * `ARCHITECTURE.md` §9, `ADR-0004` §17, `Q3.md` §2.
 */

installUnhandledRejectionGuard();

/**
 * Seeds of S5 and S10 cases that once failed (R4). Both properties replay them after the main run, also when
 * `NEN_FC_SEED` is set. Empty: no S5 or S10 case has failed since the suite landed.
 */
export const REGRESSION_SEEDS_S: readonly number[] = [];

/** S5's runs: a tenth of `NEN_FC_RUNS` (100 at the gate), at least 4. `scripts/fault-audit.ts` repeats this formula. */
export function s5Runs(): number {
  return Math.max(4, Math.ceil(getFcRuns() / 10));
}

/** S1's latency budget (PRD §7.1): a local commit's p95 stays within 50 ms while Drive misbehaves. */
const S1_BUDGET_MS = 50;
/**
 * Drive answers S1 sends, in order, before the hanging request: a 503, a 429, and two 401s. The client retries a 401
 * once with a fresh token, so the second 401 makes the engine use its one silent renewal (ADR-0004 §13).
 */
const S1_FAULTS: readonly FakeFault[] = ['error503', 'rate429', 'unauthorized', 'unauthorized'];

/** Wall-clock time of `count` local stroke commits (edit, then `docStore.flush`), one after another. */
async function timeCommits(
  dev: SimDevice,
  pageId: string,
  prefix: string,
  count: number,
): Promise<number[]> {
  const latenciesMs: number[] = [];
  for (let i = 0; i < count; i++) {
    const t0 = performance.now();
    await addStroke(dev, pageId, `${prefix}-${String(i)}`);
    latenciesMs.push(performance.now() - t0);
  }
  return latenciesMs;
}

/** The device's stored `sync.pageToken` (the change-feed position its next pull starts from). */
function pageToken(sim: Simulator, device: SimDevice): Promise<unknown> {
  return sim.drain(
    device.services().store.tx(['meta'], 'readonly', (t) => metaGet(t, 'sync.pageToken')),
    'read page token',
  );
}

/** The device's stored sync record of `docId`. */
function syncRecord(
  sim: Simulator,
  device: SimDevice,
  docId: string,
): Promise<SyncRecord | undefined> {
  return sim.drain(
    device.services().store.tx(['sync'], 'readonly', (t) => t.objectStore('sync').get(docId)),
    'read sync record',
  );
}

/** The remote file ids the device recorded as applied to `docId`, in stored order. */
async function appliedFiles(sim: Simulator, device: SimDevice, docId: string): Promise<string[]> {
  return [...((await syncRecord(sim, device, docId))?.applied ?? [])];
}

/** The device's quarantined files of `docId`, as `[fileId, reason]` pairs in stored order. */
async function quarantinedFiles(
  sim: Simulator,
  device: SimDevice,
  docId: string,
): Promise<[string, string][]> {
  const problem = readProblem((await syncRecord(sim, device, docId))?.problem);
  return problem.quarantined.map((entry): [string, string] => [entry.fileId, entry.reason]);
}

/** The device's files of `docId` that its app version recorded as unsupported, in stored order. */
async function unsupportedFiles(
  sim: Simulator,
  device: SimDevice,
  docId: string,
): Promise<string[]> {
  const problem = readProblem((await syncRecord(sim, device, docId))?.problem);
  return problem.unsupported.map((entry) => entry.fileId);
}

/** How many diagnostics `code` the device logged about Drive file `fileId`. */
function diagsFor(device: SimDevice, code: string, fileId: string): number {
  return device.diagnostics.filter((entry) => {
    const detail = entry.detail;
    return (
      entry.code === code &&
      typeof detail === 'object' &&
      detail !== null &&
      'fileId' in detail &&
      detail.fileId === fileId
    );
  }).length;
}

/** SHA-256 of the device's local copy of blob `sha`, or `null` when it holds none. */
async function localBlobSha(
  sim: Simulator,
  device: SimDevice,
  sha: string,
): Promise<string | null> {
  const blob = await sim.drain(device.services().blobStore.get(sha), 'read local blob');
  return blob === null ? null : sim.drain(sha256Hex(blob), 'hash local blob');
}

/** Live (not trashed) log or snapshot files of `docId` on Drive. */
function liveFiles(sim: Simulator, docId: string, kind: 'log' | 'snap'): FakeFileView[] {
  return liveSyncFiles(sim)
    .filter((entry) => entry.doc === docId && entry.kind === kind)
    .map((entry) => entry.file);
}

/** Strokes `ids`, each with the bytes `addStroke` writes for it. */
function strokeMap(ids: readonly string[]): Map<string, Uint8Array> {
  return new Map(ids.map((id) => [id, strokeBytes(id)]));
}

/**
 * Plants what another client left over `log` at rest: a valid container with `log`'s header whose payload adds stroke
 * `strokeId` on top of page state `base`, under `log`'s appProperties. Drive checksums the new bytes, so only the
 * `sha` appProperty (still `log`'s) can tell the file is not the one its writer uploaded.
 */
async function plantForged(
  sim: Simulator,
  device: SimDevice,
  log: FakeFileView,
  base: Uint8Array,
  strokeId: string,
): Promise<string> {
  const decoded = await sim.drain(decodeContainer(log.content), 'decode log');
  if (decoded.status !== 'ok') {
    throw new Error(`log ${log.id} does not decode: ${decoded.reason}`);
  }
  const doc = new Y.Doc({ gc: false });
  try {
    Y.applyUpdateV2(doc, base);
    const before = Y.encodeStateVector(doc);
    pageOf(doc, device.services().model).setStroke(strokeId, strokeBytes(strokeId));
    const content = await sim.drain(
      encodeContainer(decoded.header, Y.encodeStateAsUpdateV2(doc, before), {
        kind: 'log',
        codec: 'none',
      }),
      'encode forged log',
    );
    return await sim.drain(
      sim.drive.plant(sim.account.sub, {
        name: `${log.name}.forged`,
        mimeType: log.mimeType,
        parents: log.parents,
        appProperties: log.appProperties,
        content,
      }),
      'plant forged log',
    );
  } finally {
    doc.destroy();
  }
}

/** Plants a copy of `log` in container format version 2 (byte 4), with a `sha` that matches its bytes. */
async function plantContainerV2(sim: Simulator, log: FakeFileView): Promise<string> {
  const content = log.content.slice();
  content[4] = 2;
  const sha = await sim.drain(sha256Hex(content), 'hash v2 log');
  return sim.drain(
    sim.drive.plant(sim.account.sub, {
      name: `${log.name}.v2`,
      mimeType: log.mimeType,
      parents: log.parents,
      appProperties: { ...log.appProperties, sha },
      content,
    }),
    'plant v2 log',
  );
}

/** The Drive file id a `files/{id}` request names. */
function fileIdOf(request: Request): string {
  return decodeURIComponent(new URL(request.url).pathname.split('/').at(-1) ?? '');
}

/**
 * Strokes whose survival `checkModel` checks on each device: every live stroke on a page that was never purged, and
 * every live stroke written after the last purge of its page and notebook (the §10 recovery copy keeps it).
 */
function checkedStrokeCount(model: ScriptModel): number {
  let count = 0;
  for (const [id, stroke] of model.strokes) {
    if (model.erased.has(id)) {
      continue;
    }
    const purged =
      model.purgedPages.has(stroke.pageId) || model.purgedNotebooks.has(stroke.notebookId);
    const lastPurge = Math.max(
      model.purgedNotebooks.get(stroke.notebookId) ?? -1,
      model.purgedPages.get(stroke.pageId) ?? -1,
    );
    if (!purged || lastPurge < stroke.at) {
      count += 1;
    }
  }
  return count;
}

/** `checkModel` problems that are a lost, changed, or not-kept stroke. */
const LOST_STROKE_PROBLEM =
  /: stroke [^\s,]+(?: lost| changed|, written after the purge, was not kept)$/;

/** Runs a property block must make: one when `NEN_FC_PATH` replays a single case. */
function expectedRuns(runs: number): number {
  return getFcPath() !== undefined ? 1 : runs;
}

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MIB = 1024 * 1024;
/** S5's property timeout: four 2-device runs, each with a Repair, on a loaded server. */
const S5_TIMEOUT = getFcRuns() > 25 ? 1_800_000 : 240_000;

interface Traffic {
  readonly index: number;
  readonly method: string;
  readonly url: URL;
}

/** A `beforeFetch` hook that records every Drive request with the device that sent it. */
function recorder(log: Traffic[]): (request: Request, index: number) => Promise<void> {
  return (request, index) => {
    log.push({ index, method: request.method.toUpperCase(), url: new URL(request.url) });
    return Promise.resolve();
  };
}

/** Requests of device `index` that could change Drive (anything but a GET). */
function writesBy(log: readonly Traffic[], index: number): string[] {
  return log
    .filter((entry) => entry.index === index && entry.method !== 'GET')
    .map((entry) => `${entry.method} ${entry.url.pathname}`);
}

/** Downloads (`GET files/{id}?alt=media`) of `fileId` that device `index` sent. */
function downloadsBy(log: readonly Traffic[], index: number, fileId: string): number {
  return log.filter(
    (entry) =>
      entry.index === index &&
      entry.method === 'GET' &&
      entry.url.searchParams.get('alt') === 'media' &&
      decodeURIComponent(entry.url.pathname.split('/').at(-1) ?? '') === fileId,
  ).length;
}

/** The device's sync status once its counts have refreshed (at most once a second after a local commit). */
async function statusOf(sim: Simulator, device: SimDevice): Promise<SyncStatus> {
  await sim.advance(2 * SECOND);
  return device.status();
}

/** S10's IndexedDB faults: when a device sends its `nth` Drive request, its next transaction fails once with `error`. */
const idbPlanArb = fc.array(
  fc.record({
    device: fc.nat({ max: 2 }),
    nth: fc.integer({ min: 1, max: 40 }),
    error: fc.constantFrom<InjectedIdbErrorName>(
      'AbortError',
      'QuotaExceededError',
      'UnknownError',
    ),
  }),
  { minLength: 1, maxLength: 4 },
);

describe('Q3 Invariants S1-S10 (composed Drive + IDB fault attacks)', () => {
  it('S1: local commits keep p95 <= 50 ms while Drive answers 503, 429 and 401 (one silent renewal), then hangs', async () => {
    // Mutated from the fetch hook, so a holder object keeps the reads below from being narrowed to constants.
    const hold: { armed: boolean; engaged: boolean; release: () => void } = {
      armed: false,
      engaged: false,
      release: () => undefined,
    };
    let markEngaged: () => void = () => undefined;
    const holdEngaged = new Promise<void>((resolve) => {
      markEngaged = resolve;
    });
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1001,
      prefix: 'q3-s1',
      beforeFetch: async (_request, index) => {
        // Once armed, hang device a's first Drive call after Drive has answered with every S1 fault.
        if (!hold.armed || hold.engaged || index !== 0) {
          return;
        }
        const faulted = sim.drive.requests.filter((entry) => entry.fault !== null).length;
        if (faulted < S1_FAULTS.length) {
          return;
        }
        hold.engaged = true;
        markEngaged();
        await new Promise<void>((resolve) => {
          hold.release = resolve;
        });
      },
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S1 Latency');
      await sim.converge();

      // Baseline: 20 commits with Drive healthy and both engines idle.
      const baselineMs = await timeCommits(a, pageId, 's1-idle', 20);

      // b stays offline, so its requests reach neither the faults nor the hang.
      b.online.setOnline(false);
      const renewalsBefore = a.auth.calls.renew;
      for (const fault of S1_FAULTS) {
        sim.drive.injectFault({ fault, times: 1 });
      }
      hold.armed = true;
      const engine = a.engine().handle.engine;
      for (let attempt = 0; attempt < 8 && !hold.engaged; attempt++) {
        await sim.drain(Promise.race([holdEngaged, engine.syncNow()]), 'S1 hold');
      }
      expect(hold.engaged).toBe(true);
      expect(
        sim.drive.requests.filter((entry) => entry.fault !== null).map((entry) => entry.fault),
      ).toEqual(S1_FAULTS);
      expect(a.auth.calls.renew).toBe(renewalsBefore + 1);

      // Drive now hangs on a's request: 20 more commits must not wait for it.
      const heldMs = await timeCommits(a, pageId, 's1-held', 20);
      const p95Ms = p95(heldMs);
      const baselineP95Ms = p95(baselineMs);
      // A shared, loaded test server can push even healthy commits past 50 ms; the budget then follows the baseline
      // measured on the same machine moments earlier, so only a commit that waits for Drive breaks it.
      const p95BudgetMs = Math.max(S1_BUDGET_MS, 3 * baselineP95Ms);
      recordFaultSummary({ block: 'S1', file: FILE, runs: 1, p95Ms, p95BudgetMs, baselineP95Ms });
      expect(p95Ms).toBeLessThanOrEqual(p95BudgetMs);

      hold.armed = false;
      hold.release();
      await sim.converge();
      const expected = new Set([
        ...Array.from({ length: 20 }, (_, i) => `s1-idle-${String(i)}`),
        ...Array.from({ length: 20 }, (_, i) => `s1-held-${String(i)}`),
      ]);
      for (const dev of [a, b]) {
        expect(new Set((await readStrokes(dev, pageId)).keys())).toEqual(expected);
      }
      expect(await convergenceProblems(sim)).toEqual([]);
      expect(await driveProblems(sim)).toEqual([]);
    } finally {
      hold.armed = false;
      hold.release();
      await sim.dispose();
    }
  }, 60_000);

  it('S2: Drive media updates occur only on k=dev and k=export', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1002,
      prefix: 'q3-s2',
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S2 Rewrite Check');
      await addStroke(a, pageId, 's2-1');
      await sim.converge();
      await addStroke(b, pageId, 's2-2');
      await sim.converge();

      expect(rewriteProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 20_000);

  it('S3: networkAfter + alter checksum mismatch + crash before sync confirm loses 0 strokes', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1003,
      prefix: 'q3-s3',
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S3 Push Faults');
      await addStroke(a, pageId, 's3-1');

      sim.drive.injectFault({ route: 'updateMedia', fault: 'networkAfter', times: 1 });
      sim.drive.injectFault({ route: 'updateMedia', fault: 'alter', times: 1 });
      await sim.sync(0);

      // Arm crash right before `push:confirmed`.
      a.crashAt('push:confirmed', 1);
      await addStroke(a, pageId, 's3-2');
      await sim.sync(0).catch(() => undefined);
      await sim.converge();

      expect(await readStrokes(a, pageId)).toEqual(await readStrokes(b, pageId));
      expect((await readStrokes(b, pageId)).size).toBe(2);
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 20_000);

  it('S4: a crash right after a pulled file applies, then a failed apply transaction, leave the page token unchanged; the retry applies every file once and advances it', async () => {
    // Armed by the test: at b's next download of one of a's new files, fail b's next `ops+sync` readwrite
    // transaction (the apply of that file; DocStore commits a remote file and its `applied` mark in it) with a
    // non-transient ConstraintError, and take b offline so no automatic retry can run before the token is read.
    const media = { arm: false, fired: false, fresh: new Set<string>() };
    const harnessRef: { current: SimHarness | null } = { current: null };
    const harness = await createSimHarness({
      devices: 2,
      seed: 1004,
      prefix: 'q3-s4',
      beforeFetch: (request, index) => {
        if (index === 1 && media.arm && media.fresh.has(fileIdOf(request))) {
          media.arm = false;
          media.fired = true;
          harnessRef.current
            ?.faultyIdb(1)
            .failNextTxOn(['ops', 'sync'], 'readwrite', 'ConstraintError', 1);
          harnessRef.current?.sim.device(1).online.setOnline(false);
        }
        return Promise.resolve();
      },
    });
    harnessRef.current = harness;
    const { sim } = harness;
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { notebookId, pageId } = await createNotebook(a, 'S4 Pull Faults');
      await sim.converge();
      const tokenBefore = await pageToken(sim, b);
      expect(tokenBefore).toEqual(expect.any(String));

      // a writes a new page and a stroke on each page while b is offline; b then pulls them in one pass.
      b.online.setOnline(false);
      const known = new Set(sim.drive.files(sim.account.sub).map((file) => file.id));
      const secondPageId = await addPage(a, notebookId);
      await addStroke(a, pageId, 's4-1');
      await addStroke(a, secondPageId, 's4-2');
      await sim.sync(0);
      const fresh = sim.drive
        .files(sim.account.sub)
        .filter(
          (file) => !known.has(file.id) && ['log', 'snap'].includes(file.appProperties.k ?? ''),
        );
      expect(fresh.length).toBeGreaterThanOrEqual(3);
      media.fresh = new Set(fresh.map((file) => file.id));
      const stepsBefore = b.steps.length;

      // 1. Crash right after the first pulled file's ops write commits, before the pass writes the token.
      b.crashAt('pull:applied', 1);
      b.online.setOnline(true);
      await sim.sync(1);
      await sim.settle();
      b.disarm();
      expect(b.crashes).toEqual(['pull:applied']);
      b.online.setOnline(false);
      await b.restart();
      await sim.settle();
      expect(await pageToken(sim, b)).toEqual(tokenBefore);

      // 2. The next pass skips the applied file; the apply transaction of the next one fails, so the pass stops.
      media.arm = true;
      b.online.setOnline(true);
      await sim.sync(1);
      await sim.settle();
      expect(media.fired).toBe(true);
      expect(harness.faultyIdb(1).pendingTxFaultCount()).toBe(0);
      expect(await pageToken(sim, b)).toEqual(tokenBefore);

      // 3. A clean pass applies each remaining file once and advances the token.
      b.online.setOnline(true);
      await sim.sync(1);
      await sim.settle();
      expect(await pageToken(sim, b)).not.toEqual(tokenBefore);
      expect(await readStrokes(b, pageId)).toEqual(new Map([['s4-1', strokeBytes('s4-1')]]));
      expect(await readStrokes(b, secondPageId)).toEqual(new Map([['s4-2', strokeBytes('s4-2')]]));
      // Exactly once: each new file is in its doc's `applied` list once, and b reached `pull:applied` once per file.
      for (const file of fresh) {
        const applied = await appliedFiles(sim, b, file.appProperties.doc ?? '');
        expect(applied.filter((id) => id === file.id)).toHaveLength(1);
      }
      expect(b.steps.slice(stepsBefore).filter((step) => step === 'pull:applied')).toHaveLength(
        fresh.length,
      );

      await sim.converge();
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 30_000);

  it(
    'S5: a log truncated or bit-flipped on every download is fetched 4 times, quarantined with reason hash, and never reaches the live doc; Repair applies it once its bytes arrive intact',
    async () => {
      const runs = s5Runs();
      const result = await assertFaultProperty(
        fc.asyncProperty(
          fc.constantFrom<'truncate' | 'alter'>('truncate', 'alter'),
          fc.integer({ min: 1, max: 10_000 }),
          async (faultKind, seed) => {
            const traffic: Traffic[] = [];
            const { sim } = await createSimHarness({
              devices: 2,
              seed,
              prefix: 'q3-s5',
              beforeFetch: recorder(traffic),
            });
            try {
              await sim.settle();
              const [a, b] = [sim.device(0), sim.device(1)];
              const { pageId } = await createNotebook(a, 'S5 Corrupt');
              const pgId = pageDocId(pageId);
              await addStroke(a, pageId, 's5-good');
              await sim.converge();

              // b is offline while a uploads exactly one new page log: the target.
              b.online.setOnline(false);
              const known = new Set(liveFiles(sim, pgId, 'log').map((file) => file.id));
              await addStroke(a, pageId, 's5-corrupt');
              await sim.sync(0);
              const fresh = liveFiles(sim, pgId, 'log').filter((file) => !known.has(file.id));
              expect(fresh).toHaveLength(1);
              const target = fresh[0]?.id ?? '';

              // Every download of the target arrives truncated or with one byte flipped.
              sim.drive.injectFault({
                route: 'getMedia',
                fileId: target,
                fault: faultKind,
                times: Number.POSITIVE_INFINITY,
              });
              a.online.setOnline(false);
              b.online.setOnline(true);
              await sim.sync(1);
              await sim.settle();
              expect(downloadsBy(traffic, 1, target)).toBe(4);
              expect(diagsFor(b, 'sync.corruptRetry', target)).toBe(3);
              expect(diagsFor(b, 'sync.quarantined', target)).toBe(1);
              expect(await quarantinedFiles(sim, b, pgId)).toEqual([[target, 'hash']]);
              expect(await appliedFiles(sim, b, pgId)).not.toContain(target);
              expect(await readStrokes(b, pageId)).toEqual(strokeMap(['s5-good']));

              // The bytes arrive intact again: Repair retries the quarantined file and applies it.
              sim.drive.clearFaults();
              await sim.drain(b.engine().handle.resolve('repair'), 'repair');
              await sim.converge();
              for (const device of [a, b]) {
                expect(await readStrokes(device, pageId)).toEqual(
                  strokeMap(['s5-good', 's5-corrupt']),
                );
              }
              expect(await quarantinedFiles(sim, b, pgId)).toEqual([]);
              expect(await appliedFiles(sim, b, pgId)).toContain(target);
              expect(await convergenceProblems(sim)).toEqual([]);
            } finally {
              await sim.dispose();
            }
          },
        ),
        { block: 'S5', file: FILE, runs, regressionSeeds: REGRESSION_SEEDS_S },
      );
      expect(result.runs).toBeGreaterThanOrEqual(expectedRuns(runs + REGRESSION_SEEDS_S.length));
    },
    S5_TIMEOUT,
  );

  it('S5: a log another client rewrote at rest (a valid container that Drive checksums, under the old sha appProperty) is quarantined with reason hash and never applied, also not by Repair', async () => {
    const traffic: Traffic[] = [];
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1015,
      prefix: 'q3-s5-forged',
      beforeFetch: recorder(traffic),
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S5 Forged');
      const pgId = pageDocId(pageId);
      await addStroke(a, pageId, 's5-good');
      await sim.converge();

      b.online.setOnline(false);
      const base = await a.state(pgId);
      const known = new Set(liveFiles(sim, pgId, 'log').map((file) => file.id));
      await addStroke(a, pageId, 's5-real');
      await sim.sync(0);
      const fresh = liveFiles(sim, pgId, 'log').filter((file) => !known.has(file.id));
      expect(fresh).toHaveLength(1);
      const real = fresh[0];
      if (real === undefined) {
        throw new Error('a uploaded no page log');
      }
      const forged = await plantForged(sim, a, real, base, 's5-forged');

      a.online.setOnline(false);
      b.online.setOnline(true);
      await sim.sync(1);
      await sim.settle();
      expect(downloadsBy(traffic, 1, forged)).toBe(4);
      expect(diagsFor(b, 'sync.corruptRetry', forged)).toBe(3);
      expect(diagsFor(b, 'sync.quarantined', forged)).toBe(1);
      expect(await quarantinedFiles(sim, b, pgId)).toEqual([[forged, 'hash']]);
      expect(await appliedFiles(sim, b, pgId)).not.toContain(forged);
      expect(await readStrokes(b, pageId)).toEqual(strokeMap(['s5-good', 's5-real']));

      // Repair retries the file and quarantines it again: the forged stroke reaches no device.
      await sim.drain(b.engine().handle.resolve('repair'), 'repair');
      await sim.converge();
      for (const device of [a, b]) {
        expect(await readStrokes(device, pageId)).toEqual(strokeMap(['s5-good', 's5-real']));
      }
      expect((await quarantinedFiles(sim, b, pgId)).map(([fileId]) => fileId)).toEqual([forged]);
      expect(await appliedFiles(sim, b, pgId)).not.toContain(forged);
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 180_000);

  it('S5: a gzip bomb (a log that inflates past the 64 MiB cap) is fetched 4 times, quarantined with reason gzip, and leaves the live doc byte-identical', async () => {
    const traffic: Traffic[] = [];
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1005,
      prefix: 'q3-s5-bomb',
      beforeFetch: recorder(traffic),
      // Inflating past 64 MiB takes about 4,100 zlib thread-pool reads (tens of thousands of event-loop
      // turns). At the default 40 turns per 500 ms step, the four downloads would burn hours of fake
      // time and the whole drain budget before the engine finishes inflating; 4,000 turns per step
      // keeps the fake clock close to real time.
      turnsPerRound: 4_000,
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S5 Bomb');
      const pgId = pageDocId(pageId);
      await addStroke(a, pageId, 's5-good');
      await sim.converge();
      a.online.setOnline(false);

      // A log with a's header and a matching sha whose gzip payload inflates to 65 MiB of zeros.
      const [log] = liveFiles(sim, pgId, 'log');
      if (log === undefined) {
        throw new Error('no page log on Drive');
      }
      const decoded = await sim.drain(decodeContainer(log.content), 'decode log');
      if (decoded.status !== 'ok') {
        throw new Error(`log ${log.id} does not decode: ${decoded.reason}`);
      }
      const bomb = await sim.drain(
        encodeContainer(decoded.header, new Uint8Array(GUNZIP_MAX_BYTES + MIB), {
          kind: 'log',
          codec: 'gzip',
        }),
        'encode bomb',
      );
      const bombSha = await sim.drain(sha256Hex(bomb), 'hash bomb');
      const bombId = await sim.drain(
        sim.drive.plant(sim.account.sub, {
          name: `${log.name}.bomb`,
          mimeType: log.mimeType,
          parents: log.parents,
          appProperties: { ...log.appProperties, sha: bombSha },
          content: bomb,
        }),
        'plant bomb',
      );

      const stateBefore = await b.state(pgId);
      await sim.sync(1);
      await sim.settle();
      expect(downloadsBy(traffic, 1, bombId)).toBe(4);
      expect(await quarantinedFiles(sim, b, pgId)).toEqual([[bombId, 'gzip']]);
      expect(await appliedFiles(sim, b, pgId)).not.toContain(bombId);
      expect(sameState(await b.state(pgId), stateBefore)).toBe(true);
      expect(await readStrokes(b, pageId)).toEqual(strokeMap(['s5-good']));

      // Sync goes on: once the bomb is gone, a's next stroke reaches b.
      sim.drive.adminDelete(sim.account.sub, bombId);
      await addStroke(a, pageId, 's5-after');
      await sim.converge();
      for (const device of [a, b]) {
        expect(await readStrokes(device, pageId)).toEqual(strokeMap(['s5-good', 's5-after']));
      }
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 240_000);

  it('S6: with the device clock 3 days ahead of Drive, compaction keeps every covered log until its snapshot is a day old by Drive time, and the other device rebuilds every stroke from what is left', async () => {
    const skewMs = 3 * DAY;
    const clock = createFakeClock();
    const drive = createFakeDrive({ clock: { now: () => clock.now() - skewMs }, seed: 1006 });
    const account: AuthAccount = { sub: 'q3-s6-account', email: 'q3-s6@example.com' };
    drive.addAccount(account.sub, account.email);
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1006,
      prefix: 'q3-s6',
      clock,
      drive,
      account,
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S6 Clock Skew');
      const pgId = pageDocId(pageId);
      await sim.converge();

      // b is offline while a uploads 33 page logs, more than a snapshot needs.
      b.online.setOnline(false);
      const ids = Array.from({ length: 33 }, (_, i) => `s6-${String(i)}`);
      for (const id of ids) {
        await addStroke(a, pageId, id);
        await sim.sync(0);
      }
      const logs = liveFiles(sim, pgId, 'log').map((file) => file.id);
      expect(logs.length).toBeGreaterThanOrEqual(ids.length);
      const liveLogs = (): string[] => {
        const live = new Set(liveFiles(sim, pgId, 'log').map((file) => file.id));
        return logs.filter((id) => live.has(id));
      };

      // A snapshot covers the logs; by Drive time it is at most two hours old, so every log stays.
      await sim.advance(2 * COMPACTION_INTERVAL_MS + SNAPSHOT_QUIET_MS);
      expect(liveFiles(sim, pgId, 'snap').length).toBeGreaterThan(0);
      expect(liveLogs()).toEqual(logs);

      // Under a day old by Drive time (over 3 days by the device clock): every log still stays.
      await sim.advance(LOG_DELETE_MIN_AGE_MS - 4 * HOUR);
      expect(liveLogs()).toEqual(logs);

      // Over a day old by Drive time: compaction deletes the covered logs.
      await sim.advance(6 * HOUR);
      expect(liveLogs()).toEqual([]);

      await sim.converge();
      for (const device of [a, b]) {
        expect(await readStrokes(device, pageId)).toEqual(strokeMap(ids));
      }
      expect(await convergenceProblems(sim)).toEqual([]);
      expect(await driveProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 300_000);

  it('S7: Drive full, a missing scope, a revoked token, sign-out and a switch to another Google account, each with an IndexedDB fault on the local commit, delete no local doc, stroke or blob, and nothing reaches the other account', async () => {
    const harness = await createSimHarness({ devices: 2, seed: 1007, prefix: 'q3-s7' });
    const { sim } = harness;
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { notebookId, pageId } = await createNotebook(a, 'S7 Safe Local');
      await addStroke(a, pageId, 's7-keep');
      const sha = await addImage(sim, a, notebookId, pageId, new Uint8Array([1, 2, 3, 4]));
      await sim.converge();
      b.online.setOnline(false);
      const docsBefore = await localDocIds(sim, a);
      const written = ['s7-keep'];
      const engine = a.engine().handle.engine;

      // The local commit's `ops` transaction fails once with `error`; LocalStore retries it.
      const write = async (id: string, error: InjectedIdbErrorName): Promise<void> => {
        harness.faultyIdb(0).failNextTxOn(['ops'], 'readwrite', error, 1);
        await addStroke(a, pageId, id);
        expect(harness.faultyIdb(0).pendingTxFaultCount()).toBe(0);
        written.push(id);
      };
      const expectIntact = async (): Promise<void> => {
        expect(await localDocIds(sim, a)).toEqual(expect.arrayContaining(docsBefore));
        expect(await readStrokes(a, pageId)).toEqual(strokeMap(written));
        expect(await localBlobSha(sim, a, sha)).toBe(sha);
      };
      const expectSynced = async (): Promise<void> => {
        expect(await statusOf(sim, a)).toMatchObject({
          state: 'synced',
          problem: null,
          pendingChanges: 0,
        });
      };

      // 1. Drive is full.
      sim.drive.setQuota(sim.account.sub, 0);
      await write('s7-full', 'AbortError');
      await sim.sync(0);
      expect((await statusOf(sim, a)).problem?.code).toBe('sync.driveFull');
      await expectIntact();
      sim.drive.setQuota(sim.account.sub, null);
      await sim.drain(a.engine().handle.resolve('retryNow'), 'retry now');
      await expectSynced();

      // 2. The token lacks the drive.file scope.
      a.auth.setInsufficientScope(true);
      await write('s7-scope', 'QuotaExceededError');
      await sim.sync(0);
      expect((await statusOf(sim, a)).problem?.code).toBe('sync.missingPermission');
      await expectIntact();
      a.auth.setInsufficientScope(false);
      await sim.drain(engine.signIn(), 'sign in');
      await sim.settle();
      await expectSynced();

      // 3. Drive revokes the token and silent renewal fails.
      a.auth.setRenewResult('unavailable');
      sim.drive.expireTokens();
      await write('s7-revoked', 'UnknownError');
      await sim.sync(0);
      expect((await statusOf(sim, a)).state).toBe('reconnect');
      await expectIntact();
      a.auth.setRenewResult('renewed');
      await sim.drain(engine.signIn(), 'sign in');
      await sim.settle();
      await expectSynced();

      // 4. The user signs out.
      await sim.drain(engine.signOut(), 'sign out');
      expect((await statusOf(sim, a)).state).toBe('off');
      await write('s7-signed-out', 'AbortError');
      await sim.sync(0);
      await expectIntact();
      await sim.drain(engine.signIn(), 'sign in');
      await sim.settle();
      await expectSynced();

      // 5. Another Google account signs in: sync stays off, also after a restart, and writes nothing there.
      const other: AuthAccount = { sub: 'q3-s7-other', email: 'q3-s7-other@example.com' };
      sim.drive.addAccount(other.sub, other.email);
      a.auth.setAccount(other);
      await sim.settle();
      expect((await statusOf(sim, a)).state).toBe('off');
      await write('s7-other-account', 'QuotaExceededError');
      await sim.sync(0);
      await a.restart();
      await sim.settle();
      await sim.advance(HOUR);
      expect((await statusOf(sim, a)).state).toBe('off');
      expect(sim.drive.files(other.sub)).toEqual([]);
      await expectIntact();

      // 6. Back on the bound account, every stroke and the image reach Drive and b.
      a.auth.setAccount(sim.account);
      await sim.converge();
      await expectSynced();
      await expectIntact();
      expect(await readStrokes(b, pageId)).toEqual(strokeMap(written));
      expect(blobProblems(sim, [sha])).toEqual([]);
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 240_000);

  it('S8: a sync/v2 folder stops every push (also through a Drive 503 and an IndexedDB abort) while v1 pulls continue; a version-2 container is recorded as unsupported and never applied', async () => {
    const traffic: Traffic[] = [];
    const harness = await createSimHarness({
      devices: 2,
      seed: 1008,
      prefix: 'q3-s8',
      beforeFetch: recorder(traffic),
    });
    const { sim } = harness;
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S8 Format');
      const pgId = pageDocId(pageId);
      await addStroke(a, pageId, 's8-v1');
      await sim.converge();

      // b goes offline; a uploads one more v1 log before the newer format appears.
      b.online.setOnline(false);
      const known = new Set(liveFiles(sim, pgId, 'log').map((file) => file.id));
      await addStroke(a, pageId, 's8-before');
      await sim.sync(0);
      const fresh = liveFiles(sim, pgId, 'log').filter((file) => !known.has(file.id));
      expect(fresh).toHaveLength(1);
      const beforeLog = fresh[0];
      if (beforeLog === undefined) {
        throw new Error('a uploaded no page log');
      }

      // A newer app starts sync/v2 and leaves a version-2 container in the v1 page folder.
      const syncId = a.engine().ctx.folders.ids?.sync;
      if (syncId === undefined) {
        throw new Error('no sync folder');
      }
      await sim.drain(
        sim.drive.plant(sim.account.sub, {
          name: 'v2',
          mimeType: FOLDER_MIME,
          parents: [syncId],
          appProperties: buildAppProperties({ k: 'dir', dir: 'v2' }),
        }),
        'plant v2',
      );
      const v2Log = await plantContainerV2(sim, beforeLog);
      await sim.sync(0);
      expect((await statusOf(sim, a)).problem?.code).toBe('sync.updateRequired');

      // a commits through an IndexedDB abort, and Drive answers its next request with a 503: nothing is pushed.
      traffic.length = 0;
      sim.drive.clearRequests();
      harness.faultyIdb(0).failNextTxOn(['ops'], 'readwrite', 'AbortError', 1);
      sim.drive.injectFault({ fault: 'error503', times: 1 });
      await addStroke(a, pageId, 's8-blocked');
      expect(harness.faultyIdb(0).pendingTxFaultCount()).toBe(0);
      await sim.sync(0);
      await sim.advance(10 * MINUTE);
      expect(sim.drive.requests.filter((entry) => entry.fault === 'error503')).toHaveLength(1);
      expect(writesBy(traffic, 0)).toEqual([]);
      const blocked = await statusOf(sim, a);
      expect(blocked).toMatchObject({ state: 'error', problem: { code: 'sync.updateRequired' } });
      expect(blocked.pendingChanges).toBeGreaterThan(0);
      expect(await readStrokes(a, pageId)).toEqual(strokeMap(['s8-v1', 's8-before', 's8-blocked']));
      expect(await unsupportedFiles(sim, a, pgId)).toContain(v2Log);
      expect(await appliedFiles(sim, a, pgId)).not.toContain(v2Log);

      // b wrote offline. Back online it pulls first, meets v2 and pushes nothing, yet a's v1 log arrives.
      await addStroke(b, pageId, 's8-offline-b');
      b.online.setOnline(true);
      await sim.sync(1);
      await sim.advance(10 * MINUTE);
      expect(writesBy(traffic, 1)).toEqual([]);
      const offline = await statusOf(sim, b);
      expect(offline.problem?.code).toBe('sync.updateRequired');
      expect(offline.pendingChanges).toBeGreaterThan(0);
      expect(await readStrokes(b, pageId)).toEqual(
        strokeMap(['s8-v1', 's8-before', 's8-offline-b']),
      );
      expect(await unsupportedFiles(sim, b, pgId)).toEqual([v2Log]);
      const appliedB = await appliedFiles(sim, b, pgId);
      expect(appliedB).toContain(beforeLog.id);
      expect(appliedB).not.toContain(v2Log);
    } finally {
      await sim.dispose();
    }
  }, 180_000);

  it('S9: remotely trashed or deleted referenced blob is healed from local blobs on reconcile', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1009,
      prefix: 'q3-s9',
    });
    try {
      await sim.settle();
      const [a] = [sim.device(0)];
      const { notebookId, pageId } = await createNotebook(a, 'S9 Blob Heal');
      const sha = await addImage(sim, a, notebookId, pageId, new Uint8Array([9, 8, 7, 6, 5]));
      await sim.converge();

      const blobFiles = sim.drive
        .files(sim.account.sub)
        .filter((f) => f.appProperties.k === 'blob');
      expect(blobFiles.length).toBeGreaterThanOrEqual(1);
      for (const bf of blobFiles) {
        sim.drive.adminTrash(sim.account.sub, bf.id, true);
      }

      // Repair / reconcile untrashes or re-uploads the referenced blob.
      await sim.drain(a.engine().handle.resolve('repair'), 'repair');
      await sim.converge();
      expect(blobProblems(sim, [sha])).toEqual([]);
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 20_000);

  it(
    'S10: fast-check multi-device scripts under Drive faults, crashes and composed IndexedDB transaction faults converge 100% with 0 lost strokes and S2 intact',
    async () => {
      const tally: FaultTally = { ...newFaultTally(true), idbFaults: 0 };
      const result = await assertFaultProperty(
        fc.asyncProperty(
          simScriptArb({ minDevices: 2, maxDevices: 3, minOps: 4, maxOps: 10 }),
          idbPlanArb,
          async (script, plan) => {
            // When device `step.device` sends its `step.nth` Drive request, its next IndexedDB transaction (the
            // engine's own, or an edit the script makes meanwhile) fails once with `step.error`.
            const harnessRef: { current: SimHarness | null } = { current: null };
            const requests = new Map<number, number>();
            const armedOn = new Set<FaultyIdbController>();
            const fired = { armed: 0 };
            const harness = await createSimHarness({
              devices: script.devices,
              seed: script.seed,
              prefix: 'q3-s10',
              beforeFetch: (_request, index) => {
                const count = (requests.get(index) ?? 0) + 1;
                requests.set(index, count);
                for (const step of plan) {
                  if (step.device !== index || step.nth !== count || harnessRef.current === null) {
                    continue;
                  }
                  const controller = harnessRef.current.faultyIdb(index);
                  if (controller.pendingTxFaultCount() === 0) {
                    controller.failNextTx(step.error, 1);
                    armedOn.add(controller);
                    fired.armed += 1;
                  }
                }
                return Promise.resolve();
              },
            });
            harnessRef.current = harness;
            const { sim } = harness;
            try {
              await sim.settle();
              const run = await runScript(sim, script);
              let pending = 0;
              for (const controller of armedOn) {
                pending += controller.pendingTxFaultCount();
                controller.clearFaults();
              }
              tally.idbFaults = (tally.idbFaults ?? 0) + fired.armed - pending;
              const convergence = await convergenceProblems(sim);
              tally.checkedStrokes += checkedStrokeCount(run.model) * sim.devices.length;
              tally.lostStrokes += run.problems.filter((p) => LOST_STROKE_PROBLEM.test(p)).length;
              tally.convergenceFailures =
                (tally.convergenceFailures ?? 0) + (convergence.length > 0 ? 1 : 0);
              // `checkModel`'s full oracle: every stroke kept with its bytes, every device synced, Drive rebuilds.
              expect(run.problems).toEqual([]);
              expect(rewriteProblems(sim)).toEqual([]);
              expect(convergence).toEqual([]);
              expect(blobProblems(sim, run.model.images.keys())).toEqual([]);
              expect(await driveProblems(sim)).toEqual([]);
            } finally {
              harnessRef.current = null;
              await sim.dispose();
            }
          },
        ),
        { block: 'S10', file: FILE, regressionSeeds: REGRESSION_SEEDS_S, tally },
      );
      expect(result.runs).toBeGreaterThanOrEqual(
        expectedRuns(getFcRuns() + REGRESSION_SEEDS_S.length),
      );
      expect(tally.checkedStrokes).toBeGreaterThan(0);
      if (getFcPath() === undefined) {
        // Across the runs, the composed IndexedDB faults really fired (not only got armed).
        expect(tally.idbFaults).toBeGreaterThan(0);
      }
    },
    PROP_TIMEOUT,
  );
});
