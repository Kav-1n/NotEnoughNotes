import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import { CURRENT_SCHEMA, type DocId, isPurgeValid, notebookDocId, pageDocId } from '@/model';
import { createFakeDrive, type FakeDrive, type FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { createFakeClock, installUnhandledRejectionGuard } from '@/test/data';
import {
  addImage,
  addPage,
  addStroke,
  allStrokes,
  createNotebook,
  createSimHarness,
  editLibrary,
  purgeNotebook,
  readStrokes,
  restoreNotebook,
  strokeBytes,
  trashNotebook,
} from '@/test/sync/devices';
import {
  blobProblems,
  convergenceProblems,
  driveProblems,
  liveSyncFiles,
  localDocIds,
  reconstructionProblems,
  rewriteProblems,
  sameState,
} from '@/test/sync/oracle';
import type { DriveFile } from '../drive/client';
import { buildAppProperties } from '../format/appProperties';
import {
  type ContainerHeader,
  decodeContainer,
  encodeContainer,
  verifyAndDecode,
} from '../format/container';
import { logName } from '../format/names';
import { type CompactionInput, planCompaction } from './compactor';
import type { CoversEntry } from './context';
import { metaGet, metaPut, readProblem } from './records';
import type { SyncStatus } from './types';

/**
 * The ten sync invariants of ADR-0004 §17 and decision D8, one named test each (B11 Tests). Each
 * test drives real engines over FakeDrive through the multi-device simulator and checks the
 * invariant at the point where it could break: a held request, a lying or failing response, a
 * crash between durable steps, a hostile edit on Drive, or a purge racing an offline device.
 */

installUnhandledRejectionGuard();

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TEST_TIMEOUT = 120_000;

interface Deferred {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

function deferred(): Deferred {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fileIds(sim: Simulator): Set<string> {
  return new Set(sim.drive.files(sim.account.sub).map((file) => file.id));
}

/** Log files of `docId` created since `known` was taken. */
function newLogs(sim: Simulator, known: ReadonlySet<string>, docId: string): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter(
      (file) =>
        !known.has(file.id) && file.appProperties.k === 'log' && file.appProperties.doc === docId,
    );
}

function onlyOne<T>(items: readonly T[], what: string): T {
  const [first] = items;
  if (items.length !== 1 || first === undefined) {
    throw new Error(`expected exactly one ${what}, found ${String(items.length)}`);
  }
  return first;
}

/** The folder the engine keeps logs in (the parent of a live log). */
function logFolder(sim: Simulator): string {
  const log = liveSyncFiles(sim).find((entry) => entry.kind === 'log');
  const parent = log?.file.parents[0];
  if (parent === undefined) {
    throw new Error('no live log on Drive');
  }
  return parent;
}

function fileIdOf(request: Request): string {
  return decodeURIComponent(new URL(request.url).pathname.split('/').at(-1) ?? '');
}

async function statusOf(sim: Simulator, device: SimDevice): Promise<SyncStatus> {
  // Counts refresh at most once per STATUS_REFRESH_MS (1 s) after local commits.
  await sim.advance(2 * SECOND);
  return device.status();
}

function pageToken(sim: Simulator, device: SimDevice): Promise<unknown> {
  const { store } = device.services();
  return sim.drain(
    store.tx(['meta'], 'readonly', (t) => metaGet(t, 'sync.pageToken')),
    'read page token',
  );
}

async function syncRecord(
  sim: Simulator,
  device: SimDevice,
  docId: DocId,
): Promise<{ readonly applied: readonly string[]; readonly problem: unknown }> {
  const { store } = device.services();
  const record = await sim.drain(
    store.tx(['sync'], 'readonly', (t) => t.objectStore('sync').get(docId)),
    'read sync record',
  );
  return { applied: record?.applied ?? [], problem: record?.problem };
}

/** A log for `docId` written by a foreign device id, as another app version would. */
async function plantLog(
  sim: Simulator,
  options: {
    readonly docId: string;
    readonly notebookId: string;
    readonly dev: string;
    readonly schema: number;
    readonly payload: Uint8Array;
    readonly mutate?: (bytes: Uint8Array) => void;
  },
): Promise<{ readonly id: string; readonly bytes: Uint8Array }> {
  const header: ContainerHeader = {
    doc: options.docId,
    nb: options.notebookId,
    dev: options.dev,
    schema: options.schema,
    at: { ms: sim.clock.now(), counter: 0 },
    app: 'planted-by-test',
  };
  const bytes = (
    await encodeContainer(header, options.payload, { kind: 'log', codec: 'none' })
  ).slice();
  options.mutate?.(bytes);
  const sha = await sha256Hex(bytes);
  const id = await sim.drain(
    sim.drive.plant(sim.account.sub, {
      name: logName(options.docId, options.dev, 1),
      parents: [logFolder(sim)],
      appProperties: buildAppProperties({
        k: 'log',
        doc: options.docId,
        nb: options.notebookId,
        dev: options.dev,
        sha,
        sch: options.schema,
      }),
      content: bytes,
    }),
    'plant',
  );
  return { id, bytes };
}

/** A valid V2 update that touches no field the page model reads. */
function foreignPayload(): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap('future').set('field', 1);
  const update = Y.encodeStateAsUpdateV2(doc);
  doc.destroy();
  return update;
}

// --- S6 helpers ------------------------------------------------------------------------------------

function driveFile(id: string, createdMs: number | null, size = 100): DriveFile {
  return {
    id,
    name: `${id}.nenlog`,
    ...(createdMs !== null ? { createdTime: new Date(createdMs).toISOString() } : {}),
    size: String(size),
  };
}

function snapHeader(covers: readonly string[], supersedes: readonly string[] = [], dev = 'me') {
  return { covers, supersedes, dev } satisfies CoversEntry;
}

/**
 * What a DELETE of `target` may break (S6): the doc's other live files must still hold its
 * content, and a retained-eligible snapshot (live, verified, ≥ 24 h old) must list a log in
 * `covers`, or a snapshot in its `supersedes` closure.
 */
async function deletionProblems(sim: Simulator, target: FakeFileView): Promise<string[]> {
  const doc = target.appProperties.doc ?? '';
  const now = sim.clock.now();
  const payloads: Uint8Array[] = [];
  const oldSnaps: { readonly id: string; readonly header: ContainerHeader }[] = [];
  for (const file of sim.drive.files(sim.account.sub)) {
    const k = file.appProperties.k;
    if (file.id === target.id || file.effectiveTrashed || file.appProperties.doc !== doc) {
      continue;
    }
    if (k !== 'log' && k !== 'snap') {
      continue;
    }
    const decoded = await verifyAndDecode(file.content, {
      sha: file.appProperties.sha,
      sha256Checksum: file.sha256Checksum,
      doc,
      dev: file.appProperties.dev ?? '',
    });
    if (decoded.status !== 'ok') {
      continue;
    }
    payloads.push(decoded.payload);
    if (decoded.kind === 'snap' && now - file.createdTime >= DAY) {
      oldSnaps.push({ id: file.id, header: decoded.header });
    }
  }
  const problems: string[] = [];
  const own = await decodeContainer(target.content);
  if (own.status === 'ok') {
    const rest = Y.mergeUpdatesV2(payloads);
    if (!sameState(Y.mergeUpdatesV2([rest, own.payload]), rest)) {
      problems.push(`${target.name}: its content is not in the doc's remaining files`);
    }
  }
  if (target.appProperties.k === 'log') {
    if (!oldSnaps.some((snap) => (snap.header.covers ?? []).includes(target.id))) {
      problems.push(`${target.name}: no live, verified, ≥ 24 h old snapshot covers it`);
    }
  } else {
    const byId = new Map(oldSnaps.map((snap) => [snap.id, snap.header]));
    const supersedes = (start: ContainerHeader): Set<string> => {
      const out = new Set<string>();
      const queue = [...(start.supersedes ?? [])];
      for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
        if (!out.has(id)) {
          out.add(id);
          queue.push(...(byId.get(id)?.supersedes ?? []));
        }
      }
      return out;
    };
    if (!oldSnaps.some((snap) => supersedes(snap.header).has(target.id))) {
      problems.push(`${target.name}: no live, verified, ≥ 24 h old snapshot supersedes it`);
    }
  }
  return problems;
}

describe('sync invariants (ADR-0004 §17, D8)', () => {
  it(
    'S1 Saving never waits for sync or sign-in.',
    async () => {
      let gate: Deferred | null = null;
      let held = 0;
      const reached = deferred();
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 101,
        prefix: 'inv-s1',
        beforeFetch: async (request) => {
          const current = gate;
          if (current !== null && request.method === 'POST' && request.url.includes('/upload/')) {
            held++;
            reached.resolve();
            await current.promise;
            held--;
          }
        },
      });
      try {
        await sim.settle();
        const a = sim.device(0);
        a.auth.setStatus('signedOut');
        await sim.settle();
        expect(a.status().state).toBe('off');

        // Signed out: saves complete, survive a restart, and reach no server.
        const before = sim.drive.requests.length;
        const { notebookId, pageId } = await createNotebook(a, 'Offline first');
        await addStroke(a, pageId, 's1');
        await sim.advance(5 * MINUTE);
        expect(sim.drive.requests.length).toBe(before);
        expect(
          sim.drive.files(sim.account.sub).some((file) => file.appProperties.nb === notebookId),
        ).toBe(false);
        await a.restart();
        expect((await readStrokes(a, pageId)).get('s1')).toEqual(strokeBytes('s1'));

        // Signed in, with the push's upload held on the wire: a save still completes at once.
        const release = deferred();
        gate = release;
        a.auth.setStatus('verified');
        await sim.drain(reached.promise, 'upload reached');
        await addStroke(a, pageId, 's2');
        expect(held).toBeGreaterThan(0);
        expect((await readStrokes(a, pageId)).get('s2')).toEqual(strokeBytes('s2'));

        gate = null;
        release.resolve();
        await sim.converge();
        expect(a.status().pendingChanges).toBe(0);
        expect(await reconstructionProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    "S2 No Drive file is ever rewritten except a device's own device file and PDF exports.",
    async () => {
      const mediaUpdates: { readonly index: number; readonly id: string }[] = [];
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 202,
        prefix: 'inv-s2',
        beforeFetch: (request, index) => {
          if (request.method === 'PATCH' && request.url.includes('uploadType=media')) {
            mediaUpdates.push({ index, id: fileIdOf(request) });
          }
          return Promise.resolve();
        },
      });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const { notebookId, pageId } = await createNotebook(a, 'Rewrites');
        for (let i = 0; i < 33; i++) {
          await addStroke(a, pageId, `s${String(i)}`);
          await sim.sync(0);
        }
        // A snapshot, then (≥ 24 h later) compaction deletes the logs it covers.
        await sim.advance(2 * HOUR);
        await sim.advance(26 * HOUR);
        const pdf = (fill: number): Blob =>
          new Blob([new Uint8Array(64).fill(fill)], { type: 'application/pdf' });
        await sim.drain(a.engine().handle.writeExport(notebookId, 'Rewrites', pdf(1)), 'export');
        await sim.drain(a.engine().handle.writeExport(notebookId, 'Rewrites', pdf(2)), 'export');
        // A purge trashes files; it never rewrites them.
        const doomed = await createNotebook(b, 'Doomed');
        await addStroke(b, doomed.pageId, 'doomed');
        await sim.converge();
        await trashNotebook(b, doomed.notebookId);
        await purgeNotebook(sim, b, doomed.notebookId);
        await sim.advance(2 * HOUR);
        await sim.converge();

        expect(rewriteProblems(sim)).toEqual([]);
        const kinds = new Set(sim.drive.rewrites(sim.account.sub).map((f) => f.appProperties.k));
        expect(kinds).toEqual(new Set(['dev', 'export']));
        expect(mediaUpdates.length).toBeGreaterThan(0);
        for (const { index, id } of mediaUpdates) {
          const file = sim.drive.file(sim.account.sub, id);
          const k = file?.appProperties.k;
          if (k === 'dev') {
            expect(file?.appProperties.dev).toBe(sim.device(index).services().deviceId);
          } else {
            expect(k).toBe('export');
          }
        }
        const everything = sim.drive.files(sim.account.sub, { includeDeleted: true });
        expect(everything.length).toBeGreaterThan(sim.drive.files(sim.account.sub).length);
        expect(sim.drive.files(sim.account.sub).some((f) => f.effectiveTrashed)).toBe(true);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'S3 A local change counts as backed up only after Drive confirmed a file containing it with a matching hash.',
    async () => {
      const clock = createFakeClock();
      const real = createFakeDrive({ clock, seed: 303 });
      real.addAccount('sim-account', 'sim@example.com');
      let lie = false;
      const lied: string[] = [];
      const drive: FakeDrive = {
        ...real,
        fetch: async (request) => {
          const lying =
            lie && request.method === 'POST' && request.url.includes('uploadType=multipart');
          const response = await real.fetch(request);
          if (!lying || !response.ok) {
            return response;
          }
          const body = (await response.json()) as {
            readonly id?: string;
            readonly appProperties?: Readonly<Record<string, string>>;
          };
          const headers = new Headers(response.headers);
          headers.delete('content-length');
          const isLog = body.appProperties?.k === 'log';
          if (isLog && body.id !== undefined) {
            lied.push(body.id);
          }
          // The server answers with a checksum that does not match what the device sent.
          const answer = isLog ? { ...body, sha256Checksum: '0'.repeat(64) } : body;
          return new Response(JSON.stringify(answer), { status: response.status, headers });
        },
      };
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 303,
        clock,
        drive,
        prefix: 'inv-s3',
      });
      try {
        await sim.settle();
        const a = sim.device(0);
        const { pageId } = await createNotebook(a, 'Hashes');
        await sim.converge();

        lie = true;
        await addStroke(a, pageId, 'unconfirmed');
        await sim.sync(0);
        expect((await statusOf(sim, a)).pendingChanges).toBeGreaterThan(0);
        expect(a.diagnostics.some((d) => d.code === 'sync.checksumMismatch')).toBe(true);
        expect(lied.length).toBeGreaterThan(0);
        // The unconfirmed uploads were removed, never counted.
        for (const id of lied) {
          expect(sim.drive.file(sim.account.sub, id)).toBeNull();
        }

        lie = false;
        await sim.converge();
        expect(a.status().pendingChanges).toBe(0);
        expect(await reconstructionProblems(sim)).toEqual([]);

        // A create that committed but whose response was lost is confirmed by reading it back.
        sim.drive.injectFault({
          route: 'createMultipart',
          fault: 'timeoutAfter',
          match: (info) => info.appProperties?.k === 'log',
        });
        const mark = sim.drive.requests.length;
        await addStroke(a, pageId, 'doubted');
        await sim.sync(0);
        const recent = sim.drive.requests.slice(mark);
        const doubted = onlyOne(
          recent.filter((r) => r.route === 'createMultipart' && r.fault === 'timeoutAfter'),
          'timed-out create',
        );
        expect(recent.some((r) => r.route === 'get' && r.fileId === doubted.fileId)).toBe(true);
        await sim.converge();
        expect(a.status().pendingChanges).toBe(0);
        const shas = liveSyncFiles(sim).map((entry) => entry.file.sha256Checksum);
        expect(new Set(shas).size).toBe(shas.length);
        expect(await reconstructionProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'S4 A remote file counts as applied only after its ops write committed; the page token advances only after that.',
    async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 404, prefix: 'inv-s4' });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const { pageId } = await createNotebook(a, 'Tokens');
        await sim.converge();
        const tokenBefore = await pageToken(sim, b);
        expect(tokenBefore).toBeDefined();

        b.online.setOnline(false);
        const known = fileIds(sim);
        await addStroke(a, pageId, 'remote');
        await sim.sync(0);
        const log = onlyOne(newLogs(sim, known, pageDocId(pageId)), 'new log');

        // Crash after the download, before the ops write: nothing counts as applied.
        b.crashAt('pull:downloaded');
        b.online.setOnline(true);
        await sim.sync(1);
        await sim.settle();
        b.disarm();
        expect(b.crashes).toEqual(['pull:downloaded']);
        b.online.setOnline(false);
        await b.restart();
        await sim.settle();
        expect(await pageToken(sim, b)).toEqual(tokenBefore);
        expect((await syncRecord(sim, b, pageDocId(pageId))).applied).not.toContain(log.id);
        expect((await readStrokes(b, pageId)).has('remote')).toBe(false);

        // Crash right after the ops write: applied and content together, the token not yet.
        b.crashAt('pull:applied');
        b.online.setOnline(true);
        await sim.sync(1);
        await sim.settle();
        b.disarm();
        expect(b.crashes).toEqual(['pull:downloaded', 'pull:applied']);
        b.online.setOnline(false);
        await b.restart();
        await sim.settle();
        expect((await syncRecord(sim, b, pageDocId(pageId))).applied).toContain(log.id);
        expect((await readStrokes(b, pageId)).get('remote')).toEqual(strokeBytes('remote'));
        expect(await pageToken(sim, b)).toEqual(tokenBefore);

        await sim.converge();
        expect(await pageToken(sim, b)).not.toEqual(tokenBefore);
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'S5 Every file is verified (hash, container, scratch decode) before it is applied; bad files never reach a doc.',
    async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 505, prefix: 'inv-s5' });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const { notebookId, pageId } = await createNotebook(a, 'Verified');
        const pg = pageDocId(pageId);
        await sim.converge();

        // 1. Bytes altered in transit (every download of the file): quarantined, doc untouched.
        b.online.setOnline(false);
        let known = fileIds(sim);
        await addStroke(a, pageId, 'altered');
        await sim.sync(0);
        const altered = onlyOne(newLogs(sim, known, pg), 'new log');
        const before = await b.state(pg);
        sim.drive.injectFault({
          route: 'getMedia',
          fileId: altered.id,
          fault: 'alter',
          times: 1e9,
        });
        b.online.setOnline(true);
        await sim.sync(1);
        expect(b.diagnostics.some((d) => d.code === 'sync.quarantined')).toBe(true);
        expect((await statusOf(sim, b)).problems).toContainEqual({
          notebookId,
          code: 'quarantined',
        });
        expect(sameState(await b.state(pg), before)).toBe(true);
        // Once the bytes arrive intact, Repair applies the file.
        sim.drive.clearFaults();
        await sim.drain(b.engine().handle.resolve('repair'), 'repair');
        expect((await readStrokes(b, pageId)).get('altered')).toEqual(strokeBytes('altered'));
        expect((await statusOf(sim, b)).problems).toEqual([]);

        // 2. Corrupted at rest on Drive: it never applies, not even on Repair.
        b.online.setOnline(false);
        known = fileIds(sim);
        await addStroke(a, pageId, 'rotten');
        await sim.sync(0);
        const rotten = onlyOne(newLogs(sim, known, pg), 'new log');
        const damaged = rotten.content.slice();
        damaged[damaged.length - 1] = (damaged[damaged.length - 1] ?? 0) ^ 0xff;
        await sim.drain(
          sim.drive.adminReplaceContent(sim.account.sub, rotten.id, damaged),
          'corrupt at rest',
        );
        b.online.setOnline(true);
        await sim.sync(1);
        await sim.drain(b.engine().handle.resolve('repair'), 'repair');
        expect((await readStrokes(b, pageId)).has('rotten')).toBe(false);
        const quarantined = readProblem((await syncRecord(sim, b, pg)).problem).quarantined;
        expect(quarantined.map((q) => q.fileId)).toContain(rotten.id);

        // 3. A well-formed container whose payload fails the scratch decode.
        const garbage = new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
        const planted = await plantLog(sim, {
          docId: pg,
          notebookId,
          dev: 'dev-planted',
          schema: CURRENT_SCHEMA.pg,
          payload: garbage,
        });
        expect(await decodeContainer(planted.bytes)).toEqual({
          status: 'corrupt',
          reason: 'payload',
        });
        const beforeGarbage = await b.state(pg);
        await sim.sync(1);
        await sim.sync(0);
        expect(sameState(await b.state(pg), beforeGarbage)).toBe(true);
        for (const device of [a, b]) {
          const entries = readProblem((await syncRecord(sim, device, pg)).problem).quarantined;
          expect(entries.map((q) => q.fileId)).toContain(planted.id);
        }
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'S6 A log is deleted only when a retained, confirmed, ≥ 24 h old snapshot lists it in covers; a snapshot only when a retained one supersedes it.',
    async () => {
      // The pure plan: the 24 h age comes from the response `date`, never the local clock.
      const date = 100 * DAY;
      const logs = ['l1', 'l2', 'l3'].map((id) => driveFile(id, date - 2 * DAY));
      const plan = (input: Partial<CompactionInput>) =>
        planCompaction({
          logs,
          snaps: [],
          headers: new Map(),
          applied: new Set(),
          busy: false,
          date,
          deviceId: 'me',
          ...input,
        });
      const snapAt = (id: string, age: number) => driveFile(id, date - age);
      const covering = new Map([['s1', snapHeader(['l1', 'l2', 'gone'])]]);
      const applied = new Set(['s1', 'l1', 'l2', 'l3']);
      expect(plan({ snaps: [snapAt('s1', 23 * HOUR)], headers: covering, applied })).toMatchObject({
        deleteLogs: [],
        retireSnaps: [],
      });
      expect(plan({ snaps: [snapAt('s1', 25 * HOUR)], headers: covering, applied })).toMatchObject({
        deleteLogs: ['l1', 'l2'],
      });
      // Another device's snapshot: only once it is 7 days old.
      const foreign = new Map([['s1', snapHeader(['l1'], [], 'other')]]);
      expect(
        plan({ snaps: [snapAt('s1', 25 * HOUR)], headers: foreign, applied }).deleteLogs,
      ).toEqual([]);
      expect(
        plan({ snaps: [snapAt('s1', 8 * DAY)], headers: foreign, applied }).deleteLogs,
      ).toEqual(['l1']);
      // An unverified (unknown) header deletes nothing.
      expect(plan({ snaps: [snapAt('s1', 8 * DAY)], applied }).deleteLogs).toEqual([]);
      // A chain: the retained snapshot retires the one it supersedes; only its own covers go.
      const chain = new Map([
        ['s1', snapHeader(['l1', 'l2'])],
        ['s2', snapHeader(['l3'], ['s1'])],
      ]);
      expect(
        plan({ snaps: [snapAt('s1', 10 * DAY), snapAt('s2', 2 * DAY)], headers: chain, applied }),
      ).toMatchObject({ deleteLogs: ['l3'], retireSnaps: ['s1'] });

      // The four conditions for a new snapshot; each one alone blocks it.
      const many = Array.from({ length: 32 }, (_, i) =>
        driveFile(`m${String(i).padStart(2, '0')}`, date - HOUR),
      );
      const all = new Set(many.map((f) => f.id));
      const ok = plan({ logs: many, applied: all });
      expect(ok.snapshot).toEqual({ covers: [...all].sort(), supersedes: [] });
      expect(plan({ logs: many.slice(1), applied: all }).snapshot).toBeNull();
      const noisy = [...many.slice(1), driveFile('fresh', date - 9 * MINUTE)];
      expect(plan({ logs: noisy, applied: all }).snapshot).toBeNull();
      expect(
        plan({ logs: [...many.slice(1), driveFile('undated', null)], applied: all }).snapshot,
      ).toBeNull();
      expect(plan({ logs: many, applied: all, busy: true }).snapshot).toBeNull();
      expect(
        plan({ logs: many, applied: all, snaps: [snapAt('s9', HOUR)], headers: new Map() })
          .snapshot,
      ).toBeNull();

      // End to end: every DELETE the engine sends is checked against Drive at that moment.
      const deleted: string[] = [];
      const problems: string[] = [];
      let simRef: Simulator | null = null;
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 606,
        prefix: 'inv-s6',
        beforeFetch: async (request) => {
          const current = simRef;
          if (request.method !== 'DELETE' || current === null) {
            return;
          }
          const target = current.drive.file(current.account.sub, fileIdOf(request));
          if (target === null) {
            return;
          }
          const k = target.appProperties.k ?? 'unknown';
          deleted.push(k);
          if (k !== 'log' && k !== 'snap') {
            problems.push(`deleted a ${k} file`);
            return;
          }
          problems.push(...(await deletionProblems(current, target)));
        },
      });
      simRef = sim;
      try {
        await sim.settle();
        const a = sim.device(0);
        const { pageId } = await createNotebook(a, 'Compaction');
        for (let round = 0; round < 2; round++) {
          for (let i = 0; i < 33; i++) {
            await addStroke(a, pageId, `r${String(round)}s${String(i)}`);
            await sim.sync(0);
          }
          await sim.advance(2 * HOUR);
          await sim.advance(26 * HOUR);
        }
        await sim.converge();
        expect(problems).toEqual([]);
        expect(deleted.filter((k) => k === 'log').length).toBeGreaterThanOrEqual(60);
        expect(deleted).toContain('snap');
        expect(await reconstructionProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'S7 Remote changes never delete local data; purges follow §10 and never erase changes made after the deletion.',
    async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 707, prefix: 'inv-s7' });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const { notebookId, pageId } = await createNotebook(a, 'Kept');
        await addStroke(a, pageId, 'k1');
        await sim.converge();
        const expectKept = async (): Promise<void> => {
          for (const device of [a, b]) {
            expect((await readStrokes(device, pageId)).get('k1')).toEqual(strokeBytes('k1'));
          }
        };

        // 1. Every Drive file of the page deleted by someone else: local data stays.
        for (const entry of liveSyncFiles(sim)) {
          if (entry.doc === pageDocId(pageId)) {
            sim.drive.adminDelete(sim.account.sub, entry.file.id);
          }
        }
        await sim.converge();
        await sim.advance(25 * HOUR);
        await expectKept();

        // 2. The sync folder trashed in Drive: a problem to resolve, never a local deletion. (Two
        //    devices that set up at once may each have made a root; all write to the oldest, and
        //    with only one trashed they would move to the other, so the user trashes them all.)
        const rootId = a.engine().ctx.folders.rootId;
        expect(rootId).not.toBeNull();
        const roots = sim.drive.files(sim.account.sub).filter((f) => f.appProperties.k === 'root');
        expect(roots.map((f) => f.id)).toContain(rootId);
        for (const root of roots) {
          sim.drive.adminTrash(sim.account.sub, root.id, true);
        }
        await addStroke(a, pageId, 'k2');
        // The change feed reports the root; the next cycle's discovery names the problem.
        for (let round = 0; round < 2; round++) {
          await sim.sync(0);
          await sim.sync(1);
        }
        const trashedStatus = await statusOf(sim, a);
        expect(trashedStatus.problem?.code).toBe('sync.folderTrashed');
        expect(trashedStatus.problem?.actions).toEqual(['restoreFolder', 'useNewFolder']);
        expect(trashedStatus.state).toBe('error');
        await expectKept();
        await sim.drain(a.engine().handle.resolve('restoreFolder'), 'restore folder');
        await sim.converge();
        expect(a.status().problem).toBeNull();
        expect(b.status().problem).toBeNull();
        expect((await readStrokes(b, pageId)).get('k2')).toEqual(strokeBytes('k2'));

        // 3. Trashed on another device while this one was working in it: kept, and told.
        await addPage(b, notebookId);
        await trashNotebook(a, notebookId);
        await sim.converge();
        await expectKept();
        expect(b.events).toContainEqual({ type: 'trashedElsewhere', notebookId });

        // 4. Purged while an offline device kept writing after the deletion: the later work
        //    survives (in a recovered copy) on every device.
        b.online.setOnline(false);
        await addStroke(b, pageId, 'late');
        await purgeNotebook(sim, a, notebookId);
        await sim.sync(0);
        b.online.setOnline(true);
        await sim.converge();
        for (const device of [a, b]) {
          expect((await allStrokes(device)).get('late')).toEqual([strokeBytes('late')]);
        }
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'S8 A doc with a newer schema is never uploaded to, and an unsupported file is never applied or deleted.',
    async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 808, prefix: 'inv-s8' });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const { notebookId, pageId } = await createNotebook(a, 'Schemas');
        const second = await addPage(a, notebookId);
        await sim.converge();
        const pg = pageDocId(pageId);
        const other = pageDocId(second);

        // 1. A log from a newer app (page schema + 1): applied, then the doc is read-only.
        await plantLog(sim, {
          docId: pg,
          notebookId,
          dev: 'dev-future',
          schema: CURRENT_SCHEMA.pg + 1,
          payload: foreignPayload(),
        });
        await sim.sync(1);
        expect((await statusOf(sim, b)).problems).toContainEqual({ notebookId, code: 'readOnly' });
        const known = fileIds(sim);
        await addStroke(b, pageId, 'never-uploaded');
        await sim.sync(1);
        await sim.advance(2 * HOUR);
        const uploaded = sim.drive
          .files(sim.account.sub, { includeDeleted: true })
          .filter((f) => !known.has(f.id) && f.appProperties.doc === pg);
        expect(uploaded).toEqual([]);
        expect((await readStrokes(b, pageId)).has('never-uploaded')).toBe(true);

        // 2. A container format this build does not know: never applied, never deleted.
        const unsupported = await plantLog(sim, {
          docId: other,
          notebookId,
          dev: 'dev-next',
          schema: CURRENT_SCHEMA.pg,
          payload: foreignPayload(),
          mutate: (bytes) => {
            bytes[4] = 2;
          },
        });
        expect((await decodeContainer(unsupported.bytes)).status).toBe('unsupported');
        const otherBefore = await a.state(other);
        await sim.sync(0);
        await sim.sync(1);
        for (const device of [a, b]) {
          expect(sameState(await device.state(other), otherBefore)).toBe(true);
          expect(device.diagnostics.some((d) => d.code === 'sync.unsupported')).toBe(true);
          expect((await statusOf(sim, device)).problems).toContainEqual({
            notebookId,
            code: 'notebookUpdateRequired',
          });
        }
        await sim.advance(8 * DAY);
        const kept = sim.drive.file(sim.account.sub, unsupported.id);
        expect(kept?.trashed).toBe(false);
        expect(kept?.effectiveTrashed).toBe(false);
        for (const device of [a, b]) {
          expect(sameState(await device.state(other), otherBefore)).toBe(true);
        }
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'S9 A blob referenced by a live asset-registry entry on any device is eventually present and untrashed on Drive.',
    async () => {
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 909,
        prefix: 'inv-s9',
        autoStart: false,
      });
      // Two devices that both hold the bytes may both re-upload a lost blob (each lists first,
      // so only a race duplicates it): duplicates are harmless, a missing blob is not.
      const blobFiles = (sha: string): FakeFileView[] =>
        sim.drive
          .files(sim.account.sub)
          .filter((f) => f.appProperties.k === 'blob' && f.appProperties.sha === sha);
      try {
        // One sync folder: b joins once a has set it up. Two roots of a setup race each keep
        // their own copy of a blob (B11-fix ruling 4), and this test counts copies.
        sim.device(1).online.setOnline(false);
        sim.start();
        await sim.sync(0);
        sim.device(1).online.setOnline(true);
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const { notebookId, pageId } = await createNotebook(a, 'Pictures');
        const bytes = new Uint8Array(1_500).map((_, i) => (i * 13 + 5) & 0xff);
        const sha = await addImage(sim, a, notebookId, pageId, bytes);
        await sim.converge();
        expect(blobProblems(sim, [sha])).toEqual([]);
        expect(await sim.drain(b.services().blobStore.has(sha), 'has blob')).toBe(true);
        expect(blobFiles(sha)).toHaveLength(1);

        // Trashed by someone else: the daily reconciliation untrashes it.
        for (const file of blobFiles(sha)) {
          sim.drive.adminTrash(sim.account.sub, file.id, true);
        }
        await sim.advance(DAY + HOUR);
        await sim.converge();
        expect(blobProblems(sim, [sha])).toEqual([]);

        // Deleted for good: a device that holds the bytes uploads them again.
        for (const file of blobFiles(sha)) {
          sim.drive.adminDelete(sim.account.sub, file.id);
        }
        await sim.advance(DAY + HOUR);
        await sim.converge();
        expect(blobProblems(sim, [sha])).toEqual([]);
        const healed = blobFiles(sha);
        expect(healed.length).toBeGreaterThan(0);
        for (const file of healed) {
          expect(file.sha256Checksum).toBe(sha);
        }
        // Healing is not a loop: another day uploads nothing new.
        await sim.advance(DAY + HOUR);
        await sim.converge();
        expect(blobFiles(sha).map((f) => f.id)).toEqual(healed.map((f) => f.id));
        expect(blobProblems(sim, [sha])).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'S10 Repeating any sync step (after a crash, timeout or duplicate) never changes the converged result.',
    async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 1010, prefix: 'inv-s10' });
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);
        const { notebookId, pageId } = await createNotebook(a, 'Repeat');
        await sim.converge();
        const firstToken = await pageToken(sim, b);

        // Lost responses after a commit, and failures before one, on every route.
        sim.drive.setRandomFaults({
          rate: 0.35,
          kinds: ['timeoutAfter', 'networkAfter', 'timeoutBefore', 'error503', 'rate429'],
          seed: 1010,
        });
        for (let i = 0; i < 6; i++) {
          await addStroke(a, pageId, `a${String(i)}`);
          await addStroke(b, pageId, `b${String(i)}`);
          if (i % 2 === 0) {
            await addPage(b, notebookId);
          }
          await sim.sync(0);
          await sim.sync(1);
        }
        const repeated = sim.drive.requests.filter(
          (r) => r.fault === 'timeoutAfter' || r.fault === 'networkAfter',
        );
        expect(repeated.length).toBeGreaterThan(0);
        await sim.converge();
        expect(await convergenceProblems(sim)).toEqual([]);
        expect(await driveProblems(sim)).toEqual([]);
        expect(await reconstructionProblems(sim)).toEqual([]);
        expect(rewriteProblems(sim)).toEqual([]);
        const shas = liveSyncFiles(sim).map((entry) => entry.file.sha256Checksum);
        expect(new Set(shas).size).toBe(shas.length);

        // Every change delivered and applied a second time, with a crash in the middle.
        const states = new Map<DocId, Uint8Array>();
        for (const docId of await localDocIds(sim, b)) {
          states.set(docId, await b.state(docId));
        }
        const filesBefore = liveSyncFiles(sim)
          .map((entry) => entry.file.id)
          .sort();
        b.online.setOnline(false);
        await sim.drain(
          b.services().store.tx(['sync', 'meta'], 'readwrite', async (t) => {
            for (const record of await t.objectStore('sync').getAll()) {
              await t.objectStore('sync').put({ ...record, applied: [] });
            }
            await metaPut(t, 'sync.pageToken', firstToken);
          }),
          'rewind',
        );
        await b.restart();
        b.crashAt('pull:applied', 2);
        b.online.setOnline(true);
        await sim.sync(1);
        await sim.settle();
        expect(b.crashes).toContain('pull:applied');
        await sim.converge();
        for (const [docId, state] of states) {
          expect(sameState(await b.state(docId), state), docId).toBe(true);
        }
        expect(
          liveSyncFiles(sim)
            .map((entry) => entry.file.id)
            .sort(),
        ).toEqual(filesBefore);
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'D8 Purge is the only deletion of notebook content, only on a valid marker, after saving later or unuploaded changes.',
    async () => {
      const { sim } = await createSimHarness({ devices: 2, seed: 888, prefix: 'inv-d8' });
      const entryOf = (device: SimDevice, notebookId: string) =>
        editLibrary(device, (library) =>
          library.notebooks
            .list({ includeTrashed: true, includePurged: true })
            .find((entry) => entry.id === notebookId),
        );
      try {
        await sim.settle();
        const a = sim.device(0);
        const b = sim.device(1);

        // 1. Trash is not deletion: a month in Trash deletes nothing, locally or on Drive.
        const trashed = await createNotebook(a, 'Trash only');
        await addStroke(a, trashed.pageId, 't1');
        await sim.converge();
        await trashNotebook(a, trashed.notebookId);
        await sim.converge();
        await sim.advance(31 * DAY);
        await sim.converge();
        for (const device of [a, b]) {
          expect((await readStrokes(device, trashed.pageId)).get('t1')).toEqual(strokeBytes('t1'));
        }
        expect(
          liveSyncFiles(sim).some((entry) => entry.file.appProperties.nb === trashed.notebookId),
        ).toBe(true);

        // 2. A void marker (restored while being purged) deletes nothing.
        const raced = await createNotebook(a, 'Raced');
        await addStroke(a, raced.pageId, 'v1');
        await sim.converge();
        await trashNotebook(a, raced.notebookId);
        await sim.converge();
        b.online.setOnline(false);
        await restoreNotebook(b, raced.notebookId);
        await addStroke(b, raced.pageId, 'v2');
        await purgeNotebook(sim, a, raced.notebookId);
        await sim.sync(0);
        b.online.setOnline(true);
        await sim.converge();
        for (const device of [a, b]) {
          const strokes = await allStrokes(device);
          expect(strokes.get('v1')).toEqual([strokeBytes('v1')]);
          expect(strokes.get('v2')).toEqual([strokeBytes('v2')]);
          const entry = await entryOf(device, raced.notebookId);
          expect(entry !== undefined && isPurgeValid(entry)).toBe(false);
        }

        // 3. Valid purges. Work another device did after the deletion (3a) or still had not
        //    uploaded when the marker arrived (3b, 3c) is saved first, as a recovered copy that
        //    every device then holds; only then does the purged notebook's content go, everywhere.
        const recoveredStrokes = async (device: SimDevice, from: string) => {
          const copies = await editLibrary(device, (library) =>
            library.notebooks
              .list({ includeTrashed: true })
              .filter((entry) => entry.recoveredFrom === from),
          );
          // The simulator's engine titles (SyncEngineDeps.titles) are "Recovered <title>".
          expect(copies.map((entry) => entry.title)).toEqual(['Recovered Purged']);
          return allStrokes(device);
        };
        const expectPurgedEverywhere = async (notebookId: string, pageId: string) => {
          for (const device of [a, b]) {
            const entry = await entryOf(device, notebookId);
            expect(entry !== undefined && isPurgeValid(entry)).toBe(true);
            const local = await localDocIds(sim, device);
            expect(local).not.toContain(notebookDocId(notebookId));
            expect(local).not.toContain(pageDocId(pageId));
          }
          expect(
            liveSyncFiles(sim).some((entry) => entry.file.appProperties.nb === notebookId),
          ).toBe(false);
        };

        // 3a. Changed after the deletion, by a device that had not heard of it.
        const later = await createNotebook(a, 'Purged');
        await addStroke(a, later.pageId, 'p1');
        await sim.converge();
        b.online.setOnline(false);
        await trashNotebook(a, later.notebookId);
        await purgeNotebook(sim, a, later.notebookId);
        await sim.sync(0);
        await sim.advance(MINUTE);
        await addStroke(b, later.pageId, 'later');
        b.online.setOnline(true);
        await sim.converge();
        for (const device of [a, b]) {
          const strokes = await recoveredStrokes(device, later.notebookId);
          expect(strokes.get('later')).toEqual([strokeBytes('later')]);
          expect(strokes.get('p1')).toEqual([strokeBytes('p1')]);
        }
        await expectPurgedEverywhere(later.notebookId, later.pageId);

        // 3b. Not uploaded yet when the marker arrived (here Drive refuses this device's uploads
        //     as full, which stops its pushes but not its pulls; the marker arrives by a pull).
        const unuploaded = await createNotebook(a, 'Purged');
        await addStroke(a, unuploaded.pageId, 'p2');
        await sim.converge();
        const fromB = b.services().deviceId;
        sim.drive.injectFault({
          route: 'createMultipart',
          fault: 'storageFull',
          times: Infinity,
          match: (info) => info.appProperties?.dev === fromB,
        });
        await addStroke(b, unuploaded.pageId, 'unuploaded');
        await sim.sync(1);
        expect((await statusOf(sim, b)).problem?.code).toBe('sync.driveFull');
        await trashNotebook(a, unuploaded.notebookId);
        await purgeNotebook(sim, a, unuploaded.notebookId);
        await sim.sync(0);
        await sim.sync(1);
        expect((await statusOf(sim, b)).problem?.code).toBe('sync.driveFull');
        sim.drive.clearFaults();
        await sim.drain(b.engine().handle.resolve('retryNow'), 'retry now');
        await sim.converge();
        for (const device of [a, b]) {
          const strokes = await recoveredStrokes(device, unuploaded.notebookId);
          expect(strokes.get('unuploaded')).toEqual([strokeBytes('unuploaded')]);
          expect(strokes.get('p2')).toEqual([strokeBytes('p2')]);
        }
        await expectPurgedEverywhere(unuploaded.notebookId, unuploaded.pageId);

        // 3c. Older work an offline device did before the deletion. Back online, its first cycle
        //     pulls (and sweeps purges) before it pushes (B11-fix ruling 3), so the work is still
        //     unuploaded when the marker arrives and is saved as in 3b; none of it reaches the
        //     purged notebook's files.
        const older = await createNotebook(a, 'Purged');
        await addStroke(a, older.pageId, 'p3');
        await sim.converge();
        b.online.setOnline(false);
        await addStroke(b, older.pageId, 'older');
        await sim.advance(MINUTE);
        await trashNotebook(a, older.notebookId);
        await purgeNotebook(sim, a, older.notebookId);
        await sim.sync(0);
        const known = fileIds(sim);
        b.online.setOnline(true);
        await sim.converge();
        const lateLogs = sim.drive
          .files(sim.account.sub)
          .filter(
            (file) =>
              !known.has(file.id) &&
              file.appProperties.k === 'log' &&
              file.appProperties.doc === pageDocId(older.pageId),
          );
        expect(lateLogs).toEqual([]);
        for (const device of [a, b]) {
          const strokes = await recoveredStrokes(device, older.notebookId);
          expect(strokes.get('older')).toEqual([strokeBytes('older')]);
          expect(strokes.get('p3')).toEqual([strokeBytes('p3')]);
        }
        await expectPurgedEverywhere(older.notebookId, older.pageId);
        expect(await convergenceProblems(sim)).toEqual([]);
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});
