import { describe, expect, it } from 'vitest';
import { sha256Hex } from '@/lib/sha256';
import type { FakeRequestInfo, FakeRoute } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import { createSimHarness } from '@/test/sync/devices';
import {
  MULTIPART_MAX_BYTES,
  REQUEST_MAX_ATTEMPTS,
  RESUMABLE_CHUNK_BYTES,
  UPLOAD_SESSION_MAX_AGE_MS,
} from '../config';
import type { CreateMeta } from '../drive/client';
import { ParentGoneError, RetryableError, StorageFullError } from '../drive/errors';
import type { Ctx, MemorySession } from './context';
import {
  creating,
  getOrNull,
  memorySessions,
  type UploadCallbacks,
  type UploadSpec,
  uploadConfirmed,
} from './upload';

/**
 * The upload steps of ADR-0004 §6.4 called directly on a live engine context over FakeDrive: the
 * "doubt" protocol of `uploadConfirmed` (checksum, `409`, new pool ids, the round limit) and the
 * resumable sessions of files above the multipart limit (chunk retries, offset queries, expiry).
 */

installUnhandledRejectionGuard();

const MIME = 'application/octet-stream';
/** Probe files carry no `nen` app properties, so the device's own engine ignores them. */
const PROBE: Readonly<Record<string, string>> = { probe: 'upload' };
/** Just above the multipart limit: one full chunk and one short one. */
const BIG = MULTIPART_MAX_BYTES + 1_000;

interface Probe {
  readonly sim: Simulator;
  readonly ctx: Ctx;
  /** Diagnostic codes the upload steps reported. */
  readonly diags: string[];
  /** The device's exports folder, where the engine never looks for sync files. */
  readonly parent: string;
  /** Issued Drive ids (FakeDrive, like Drive, accepts only ids from `generateIds`). */
  readonly ids: string[];
}

/**
 * The engine context of a device with a live signal (outside a cycle `ctx.signal` is aborted), a
 * no-op watchdog and recorded diagnostics, so a test can call one upload step directly.
 */
function liveCtx(device: SimDevice, diags: string[]): Ctx {
  const signal = new AbortController().signal;
  return new Proxy(device.engine().ctx, {
    get(target, prop, receiver): unknown {
      if (prop === 'signal') {
        return signal;
      }
      if (prop === 'alive') {
        return () => undefined;
      }
      if (prop === 'diag') {
        return (code: string) => {
          diags.push(code);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

async function probe(seed: number): Promise<Probe> {
  // Small clock steps: hashing 5 MiB in FakeDrive takes real time, which must not turn into
  // minutes of fake time (a request timeout) while the simulator waits for it.
  const { sim } = await createSimHarness({ devices: 1, seed, stepMs: 25 });
  await sim.settle();
  const diags: string[] = [];
  const ctx = liveCtx(sim.device(0), diags);
  const parent = ctx.folders.ids?.exports;
  if (parent === undefined) {
    throw new Error('the device has no folder tree');
  }
  const { value: ids } = await sim.drain(ctx.drive.generateIds(20, { signal: ctx.signal }), 'ids');
  return { sim, ctx, diags, parent, ids };
}

function take(ids: string[]): string {
  const id = ids.shift();
  if (id === undefined) {
    throw new Error('no issued id left');
  }
  return id;
}

function bytesOf(length: number, seed: number): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bytes[i] = (i * 31 + seed * 7 + (i >> 9)) & 0xff;
  }
  return bytes;
}

async function specOf(parent: string, bytes: Uint8Array): Promise<UploadSpec> {
  return {
    name: 'probe.bin',
    parents: [parent],
    mimeType: MIME,
    appProperties: PROBE,
    bytes,
    sha: await sha256Hex(bytes),
  };
}

interface Recorded extends UploadCallbacks {
  /** Ids handed to `replaceId`, in order. */
  readonly replaced: string[];
  /** Every value passed to `saveSession`, in order. */
  readonly saved: (MemorySession | null)[];
}

/** Upload callbacks over the context's in-memory sessions; fresh ids come from `fresh`. */
function callbacks(ctx: Ctx, fresh: string[]): Recorded {
  const sessions = memorySessions(ctx);
  const replaced: string[] = [];
  const saved: (MemorySession | null)[] = [];
  return {
    replaced,
    saved,
    replaceId(oldId) {
      replaced.push(oldId);
      return Promise.resolve(take(fresh));
    },
    loadSession: (fileId) => sessions.loadSession(fileId),
    saveSession(fileId, session) {
      saved.push(session);
      return sessions.saveSession(fileId, session);
    },
  };
}

function offsets(recorded: Recorded): (number | null)[] {
  return recorded.saved.map((session) => session?.offset ?? null);
}

function isProbe(info: FakeRequestInfo): boolean {
  return info.appProperties?.probe === 'upload';
}

/** Statuses of the session requests: chunks and offset queries share one route in FakeDrive. */
function sessionTraffic(sim: Simulator): (number | string)[] {
  return sim.drive.requests
    .filter((entry) => entry.route === 'uploadChunk')
    .map((entry) => entry.status);
}

function countRequests(sim: Simulator, route: FakeRoute, fileId?: string): number {
  return sim.drive.requests.filter(
    (entry) => entry.route === route && (fileId === undefined || entry.fileId === fileId),
  ).length;
}

function probeFiles(sim: Simulator): string[] {
  return sim.drive
    .files(sim.account.sub)
    .filter((file) => file.appProperties.probe === 'upload')
    .map((file) => file.id);
}

/** Settles `promise` under the simulator; resolves with its rejection reason (`null` if it resolved). */
function rejection(sim: Simulator, promise: Promise<unknown>): Promise<unknown> {
  return sim.drain(
    promise.then(
      () => null,
      (error: unknown) => error,
    ),
    'rejection',
  );
}

describe('upload: resumable sessions above the multipart limit (ADR-0004 §6.4)', () => {
  it('sends the file in chunks, records each offset and forgets the session once done', async () => {
    const { sim, ctx, parent, ids } = await probe(1);
    try {
      const id = take(ids);
      const spec = await specOf(parent, bytesOf(BIG, 1));
      const recorded = callbacks(ctx, ids);
      sim.drive.clearRequests();
      const result = await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'upload');
      expect(result.fileId).toBe(id);
      expect(result.file.sha256Checksum).toBe(spec.sha);
      expect(sim.drive.file(sim.account.sub, id)?.content.byteLength).toBe(BIG);
      expect(sessionTraffic(sim)).toEqual([308, 200]);
      expect(offsets(recorded)).toEqual([0, RESUMABLE_CHUNK_BYTES, null]);
      expect(ctx.sessions.has(id)).toBe(false);
      expect(recorded.replaced).toEqual([]);
    } finally {
      await sim.dispose();
    }
  });

  it('backs off after a failed chunk, asks the session for its offset and carries on', async () => {
    const { sim, ctx, parent, ids } = await probe(2);
    try {
      const id = take(ids);
      const spec = await specOf(parent, bytesOf(BIG, 2));
      const recorded = callbacks(ctx, ids);
      sim.drive.injectFault({ route: 'uploadChunk', match: isProbe, fault: 'error503' });
      sim.drive.clearRequests();
      const result = await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'upload');
      expect(result.file.sha256Checksum).toBe(spec.sha);
      // The failed first chunk, the offset query (nothing received yet), then both chunks.
      expect(sessionTraffic(sim)).toEqual([503, 308, 308, 200]);
      expect(offsets(recorded)).toEqual([0, 0, RESUMABLE_CHUNK_BYTES, null]);
    } finally {
      await sim.dispose();
    }
  });

  it('after a lost response to the last chunk, takes the finished file from the session', async () => {
    const { sim, ctx, parent, ids } = await probe(3);
    try {
      const id = take(ids);
      const spec = await specOf(parent, bytesOf(BIG, 3));
      const recorded = callbacks(ctx, ids);
      let chunks = 0;
      sim.drive.injectFault({
        route: 'uploadChunk',
        // Drive stores the last chunk and creates the file, but the response never arrives.
        match: (info) => isProbe(info) && ++chunks === 2,
        fault: 'networkAfter',
      });
      sim.drive.clearRequests();
      const result = await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'upload');
      expect(result).toMatchObject({ fileId: id });
      expect(result.file.sha256Checksum).toBe(spec.sha);
      expect(sessionTraffic(sim)).toEqual([308, 'network', 200]);
      expect(recorded.saved.at(-1)).toBeNull();
      expect(probeFiles(sim)).toEqual([id]);
    } finally {
      await sim.dispose();
    }
  });

  it('gives up after REQUEST_MAX_ATTEMPTS failed chunks, keeps the session and resumes it later', async () => {
    const { sim, ctx, parent, ids } = await probe(4);
    try {
      const id = take(ids);
      const spec = await specOf(parent, bytesOf(BIG, 4));
      const recorded = callbacks(ctx, ids);
      let requests = 0;
      sim.drive.injectFault({
        route: 'uploadChunk',
        // Odd session requests send the chunk; the even ones are the offset queries in between.
        match: (info) => isProbe(info) && ++requests % 2 === 1,
        fault: 'error500',
        times: Number.POSITIVE_INFINITY,
      });
      sim.drive.clearRequests();
      const error = await rejection(sim, uploadConfirmed(ctx, id, spec, recorded, false));
      expect(error).toBeInstanceOf(RetryableError);
      expect(sessionTraffic(sim).filter((status) => status === 500)).toHaveLength(
        REQUEST_MAX_ATTEMPTS,
      );
      const kept = ctx.sessions.get(id);
      expect(kept?.offset).toBe(0);

      // The next attempt (in doubt: a pending upload exists) resumes the same session.
      sim.drive.clearFaults();
      sim.drive.clearRequests();
      const result = await sim.drain(uploadConfirmed(ctx, id, spec, recorded, true), 'resume');
      expect(result).toMatchObject({ fileId: id });
      expect(result.file.sha256Checksum).toBe(spec.sha);
      expect(countRequests(sim, 'createResumable')).toBe(0);
      expect(countRequests(sim, 'get', id)).toBe(1);
      // The offset query of the saved session, then both chunks.
      expect(sessionTraffic(sim)).toEqual([308, 308, 200]);
      expect(ctx.sessions.has(id)).toBe(false);
    } finally {
      await sim.dispose();
    }
  });

  it('a saved session that already finished returns its file without sending bytes again', async () => {
    const { sim, ctx, parent, ids } = await probe(5);
    try {
      const id = take(ids);
      const spec = await specOf(parent, bytesOf(BIG, 5));
      const recorded = callbacks(ctx, ids);
      const options = { signal: ctx.signal };
      const meta: CreateMeta = {
        id,
        name: spec.name,
        parents: spec.parents,
        mimeType: MIME,
        appProperties: PROBE,
      };
      const { value: uri } = await sim.drain(
        ctx.drive.createResumable(meta, BIG, options),
        'session',
      );
      const head = spec.bytes.subarray(0, RESUMABLE_CHUNK_BYTES);
      const tail = spec.bytes.subarray(RESUMABLE_CHUNK_BYTES);
      await sim.drain(ctx.drive.uploadChunk(uri, head, 0, BIG, options), 'head');
      await sim.drain(
        ctx.drive.uploadChunk(uri, tail, RESUMABLE_CHUNK_BYTES, BIG, options),
        'tail',
      );
      // The app stopped before it recorded the end of the upload.
      ctx.sessions.set(id, { uri, offset: RESUMABLE_CHUNK_BYTES, startedAt: sim.clock.now() });
      sim.drive.clearRequests();
      const result = await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'upload');
      expect(result).toMatchObject({ fileId: id });
      expect(result.file.sha256Checksum).toBe(spec.sha);
      expect(sessionTraffic(sim)).toEqual([200]);
      expect(recorded.saved).toEqual([null]);
      expect(ctx.sessions.has(id)).toBe(false);
    } finally {
      await sim.dispose();
    }
  });

  it('drops a saved session older than a week and starts a new one', async () => {
    const { sim, ctx, parent, ids } = await probe(6);
    try {
      const id = take(ids);
      const spec = await specOf(parent, bytesOf(BIG, 6));
      const recorded = callbacks(ctx, ids);
      const stale: MemorySession = {
        uri: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=0',
        offset: RESUMABLE_CHUNK_BYTES,
        startedAt: sim.clock.now() - UPLOAD_SESSION_MAX_AGE_MS,
      };
      ctx.sessions.set(id, stale);
      sim.drive.clearRequests();
      const result = await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'upload');
      expect(result.file.sha256Checksum).toBe(spec.sha);
      expect(countRequests(sim, 'createResumable')).toBe(1);
      // No query of the stale session: the new one gets both chunks.
      expect(sessionTraffic(sim)).toEqual([308, 200]);
      expect(recorded.saved[0]?.uri).not.toBe(stale.uri);
      expect(offsets(recorded)).toEqual([0, RESUMABLE_CHUNK_BYTES, null]);
    } finally {
      await sim.dispose();
    }
  });

  it('forgets a session that expired (404), finds no file and uploads again under the same id', async () => {
    const { sim, ctx, parent, ids } = await probe(7);
    try {
      const id = take(ids);
      const spec = await specOf(parent, bytesOf(BIG, 7));
      const recorded = callbacks(ctx, ids);
      sim.drive.injectFault({ route: 'uploadChunk', match: isProbe, fault: 'expireSession' });
      sim.drive.clearRequests();
      const result = await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'upload');
      expect(result.fileId).toBe(id);
      expect(result.file.sha256Checksum).toBe(spec.sha);
      expect(recorded.replaced).toEqual([]);
      expect(countRequests(sim, 'createResumable')).toBe(2);
      expect(countRequests(sim, 'get', id)).toBe(1);
      expect(offsets(recorded)).toEqual([0, null, 0, RESUMABLE_CHUNK_BYTES, null]);
    } finally {
      await sim.dispose();
    }
  });
});

describe('upload: the doubt protocol (ADR-0004 §6.4, S3)', () => {
  it('in doubt, a file with the same checksum under the id counts as uploaded', async () => {
    const { sim, ctx, parent, ids } = await probe(8);
    try {
      const id = take(ids);
      const spec = await specOf(parent, bytesOf(2_000, 8));
      const recorded = callbacks(ctx, ids);
      await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'first upload');
      sim.drive.clearRequests();
      const result = await sim.drain(uploadConfirmed(ctx, id, spec, recorded, true), 'in doubt');
      expect(result.fileId).toBe(id);
      expect(result.file.sha256Checksum).toBe(spec.sha);
      expect(countRequests(sim, 'get', id)).toBe(1);
      expect(countRequests(sim, 'createMultipart', id)).toBe(0);
    } finally {
      await sim.dispose();
    }
  });

  it('in doubt, different content under the id takes a fresh id before the resend', async () => {
    const { sim, ctx, parent, ids } = await probe(9);
    try {
      const id = take(ids);
      const first = await specOf(parent, bytesOf(2_000, 9));
      const second = await specOf(parent, bytesOf(2_000, 10));
      const recorded = callbacks(ctx, ids);
      await sim.drain(uploadConfirmed(ctx, id, first, recorded, false), 'first upload');
      const result = await sim.drain(uploadConfirmed(ctx, id, second, recorded, true), 'in doubt');
      expect(recorded.replaced).toEqual([id]);
      expect(result.fileId).not.toBe(id);
      expect(sim.drive.file(sim.account.sub, id)?.sha256Checksum).toBe(first.sha);
      expect(sim.drive.file(sim.account.sub, result.fileId)?.sha256Checksum).toBe(second.sha);
    } finally {
      await sim.dispose();
    }
  });

  it('a 409 on create puts the upload in doubt, and the same checksum confirms it', async () => {
    const { sim, ctx, parent, ids } = await probe(10);
    try {
      const id = take(ids);
      const spec = await specOf(parent, bytesOf(2_000, 11));
      const recorded = callbacks(ctx, ids);
      await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'first upload');
      sim.drive.clearRequests();
      // A retry that does not know the first create went through.
      const result = await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'again');
      expect(result.fileId).toBe(id);
      expect(
        sim.drive.requests
          .filter((entry) => entry.fileId === id)
          .map((entry) => [entry.route, entry.status]),
      ).toEqual([
        ['createMultipart', 409],
        ['get', 200],
      ]);
      expect(recorded.replaced).toEqual([]);
      expect(probeFiles(sim)).toEqual([id]);
    } finally {
      await sim.dispose();
    }
  });

  it('a 409 for an id whose file was deleted since takes a fresh id (B11-fix ruling 14)', async () => {
    const { sim, ctx, parent, ids } = await probe(16);
    try {
      // Drive never accepts a deleted file's id again: a resend under it would answer 409 forever.
      for (const [size, route] of [
        [2_000, 'createMultipart'],
        [BIG, 'createResumable'],
      ] as const) {
        const id = take(ids);
        const spec = await specOf(parent, bytesOf(size, 15));
        const recorded = callbacks(ctx, ids);
        await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'first upload');
        sim.drive.adminDelete(sim.account.sub, id);
        sim.drive.clearRequests();
        // A retry that does not know the first create went through, after the file was deleted.
        const result = await sim.drain(uploadConfirmed(ctx, id, spec, recorded, false), 'again');
        expect(recorded.replaced, route).toEqual([id]);
        expect(result.fileId, route).not.toBe(id);
        expect(result.file.sha256Checksum, route).toBe(spec.sha);
        expect(
          sim.drive.requests
            .filter((entry) => entry.fileId === id)
            .map((entry) => [entry.route, entry.status]),
          route,
        ).toEqual([
          [route, 409],
          ['get', 404],
        ]);
        expect(probeFiles(sim), route).toEqual([result.fileId]);
        sim.drive.adminDelete(sim.account.sub, result.fileId);
      }
    } finally {
      await sim.dispose();
    }
  });

  it('deletes a copy with the wrong checksum, takes a new id and gives up after six rounds', async () => {
    const { sim, ctx, diags, parent, ids } = await probe(11);
    try {
      const id = take(ids);
      // Drive's checksum never matches: the bytes changed on the way every time.
      const spec = { ...(await specOf(parent, bytesOf(2_000, 12))), sha: '0'.repeat(64) };
      const recorded = callbacks(ctx, ids);
      // Deleting a bad copy is best effort: the first delete fails and the upload carries on.
      sim.drive.injectFault({ route: 'delete', fileId: id, fault: 'error500' });
      const error = await rejection(sim, uploadConfirmed(ctx, id, spec, recorded, false));
      expect(error).toBeInstanceOf(RetryableError);
      expect(error).toMatchObject({ reason: 'uploadRounds' });
      expect(recorded.replaced).toHaveLength(6);
      expect(recorded.replaced[0]).toBe(id);
      expect(diags.filter((code) => code === 'sync.checksumMismatch')).toHaveLength(6);
      expect(probeFiles(sim)).toEqual([id]);
    } finally {
      await sim.dispose();
    }
  });

  it('a create into a folder that is gone fails with ParentGoneError', async () => {
    const { sim, ctx, ids } = await probe(12);
    try {
      const id = take(ids);
      // An issued id that names no folder: Drive answers the create with 404.
      const spec = await specOf(take(ids), bytesOf(500, 13));
      const recorded = callbacks(ctx, ids);
      const error = await rejection(sim, uploadConfirmed(ctx, id, spec, recorded, false));
      expect(error).toBeInstanceOf(ParentGoneError);
      expect(recorded.replaced).toEqual([]);
      expect(probeFiles(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  });

  it('passes any other failure (a full Drive) to the caller', async () => {
    const { sim, ctx, parent, ids } = await probe(13);
    try {
      const id = take(ids);
      const spec = await specOf(parent, bytesOf(500, 14));
      const recorded = callbacks(ctx, ids);
      sim.drive.injectFault({ route: 'createMultipart', match: isProbe, fault: 'storageFull' });
      const error = await rejection(sim, uploadConfirmed(ctx, id, spec, recorded, false));
      expect(error).toBeInstanceOf(StorageFullError);
      expect(recorded.saved).toEqual([]);
      expect(probeFiles(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  });
});

describe('upload: helpers', () => {
  it('getOrNull reads a missing file as null and passes other failures on', async () => {
    const { sim, ctx, ids } = await probe(14);
    try {
      const id = take(ids);
      expect(await sim.drain(getOrNull(ctx, id), 'missing')).toBeNull();
      sim.drive.injectFault({
        route: 'get',
        fileId: id,
        fault: 'error503',
        times: Number.POSITIVE_INFINITY,
      });
      expect(await rejection(sim, getOrNull(ctx, id))).toBeInstanceOf(RetryableError);
    } finally {
      await sim.dispose();
    }
  });

  it('creating turns only a plain 404 into ParentGoneError', async () => {
    const { sim, ctx } = await probe(15);
    try {
      const gone = new ParentGoneError(404, 'notFound');
      expect(
        await rejection(
          sim,
          creating(ctx, () => Promise.reject(gone)),
        ),
      ).toBe(gone);
      const full = new StorageFullError(403, 'storageQuotaExceeded');
      expect(
        await rejection(
          sim,
          creating(ctx, () => Promise.reject(full)),
        ),
      ).toBe(full);
      expect(
        await sim.drain(
          creating(ctx, () => Promise.resolve('made')),
          'made',
        ),
      ).toBe('made');
    } finally {
      await sim.dispose();
    }
  });
});
