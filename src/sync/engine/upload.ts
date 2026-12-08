import {
  MULTIPART_MAX_BYTES,
  REQUEST_MAX_ATTEMPTS,
  RESUMABLE_CHUNK_BYTES,
  UPLOAD_SESSION_MAX_AGE_MS,
} from '../config';
import { backoffDelayMs, sleep } from '../drive/backoff';
import type { CreateMeta, DriveFile } from '../drive/client';
import { ConflictError, NotFoundError, ParentGoneError, RetryableError } from '../drive/errors';
import type { Ctx, MemorySession } from './context';

/**
 * Upload of an immutable file under a pre-generated id with the "doubt" protocol (ADR-0004 §6.4):
 * after a timeout, network error, crash (an existing pending record) or `409`, `get(id)` decides:
 * the same `sha256Checksum` means it was uploaded; `404` resends the same bytes under the same id
 * (after a `409` it takes a new pool id instead: the id belonged to a file deleted since, and Drive
 * never accepts an id twice, B11-fix ruling 14); different content takes a new pool id that the
 * caller persists *before* the resend. A checksum mismatch right after a create deletes the bad
 * file (best effort) and retries under a new id.
 */

export interface UploadSpec {
  readonly name: string;
  readonly parents: readonly string[];
  readonly mimeType: string;
  readonly appProperties?: Readonly<Record<string, string>> | undefined;
  readonly bytes: Uint8Array;
  /** Hex SHA-256 of `bytes`; Drive's `sha256Checksum` must equal it. */
  readonly sha: string;
}

export interface UploadCallbacks {
  /** Persists a fresh pool id in place of `oldId` and returns it (before any resend). */
  replaceId(oldId: string): Promise<string>;
  loadSession(fileId: string): Promise<MemorySession | null>;
  saveSession(fileId: string, session: MemorySession | null): Promise<void>;
}

const MAX_UPLOAD_ROUNDS = 6;

export function memorySessions(ctx: Ctx): Pick<UploadCallbacks, 'loadSession' | 'saveSession'> {
  return {
    loadSession: (fileId) => Promise.resolve(ctx.sessions.get(fileId) ?? null),
    saveSession: (fileId, session) => {
      if (session === null) {
        ctx.sessions.delete(fileId);
      } else {
        ctx.sessions.set(fileId, session);
      }
      return Promise.resolve();
    },
  };
}

export async function getOrNull(ctx: Ctx, fileId: string): Promise<DriveFile | null> {
  try {
    return (await ctx.drive.get(fileId, { signal: ctx.signal })).value;
  } catch (error) {
    if (error instanceof NotFoundError) {
      return null;
    }
    throw error;
  }
}

/**
 * Runs a create. Its `404` means a parent folder is gone (deleted in Drive): the next cycle must
 * rediscover the folder tree instead of retrying into a folder that no longer exists.
 */
export async function creating<T>(ctx: Ctx, create: () => Promise<T>): Promise<T> {
  try {
    return await create();
  } catch (error) {
    if (error instanceof NotFoundError && !(error instanceof ParentGoneError)) {
      ctx.needsDiscovery = true;
      throw new ParentGoneError(error.status, error.reason);
    }
    throw error;
  }
}

function createMeta(fileId: string, spec: UploadSpec): CreateMeta {
  return {
    id: fileId,
    name: spec.name,
    parents: spec.parents,
    mimeType: spec.mimeType,
    ...(spec.appProperties !== undefined ? { appProperties: spec.appProperties } : {}),
  };
}

async function uploadResumable(
  ctx: Ctx,
  fileId: string,
  spec: UploadSpec,
  callbacks: UploadCallbacks,
): Promise<DriveFile> {
  const { drive, deps } = ctx;
  const total = spec.bytes.byteLength;
  let session = await callbacks.loadSession(fileId);
  let offset = 0;
  if (session !== null && deps.clock.now() - session.startedAt < UPLOAD_SESSION_MAX_AGE_MS) {
    const { value } = await drive.querySession(session.uri, total, { signal: ctx.signal });
    if (value.done) {
      await callbacks.saveSession(fileId, null);
      return value.file;
    }
    offset = value.nextOffset;
  } else {
    session = null;
  }
  if (session === null) {
    const { value: uri } = await creating(ctx, () =>
      drive.createResumable(createMeta(fileId, spec), total, { signal: ctx.signal }),
    );
    session = { uri, offset: 0, startedAt: deps.clock.now() };
    ctx.alive();
    await callbacks.saveSession(fileId, session);
  }
  let failures = 0;
  for (;;) {
    ctx.alive();
    const end = Math.min(total, offset + RESUMABLE_CHUNK_BYTES);
    try {
      const { value } = await drive.uploadChunk(
        session.uri,
        spec.bytes.subarray(offset, end),
        offset,
        total,
        {
          signal: ctx.signal,
        },
      );
      if (value.done) {
        await callbacks.saveSession(fileId, null);
        return value.file;
      }
      offset = value.nextOffset;
      failures = 0;
    } catch (error) {
      failures++;
      if (!(error instanceof RetryableError) || failures >= REQUEST_MAX_ATTEMPTS) {
        throw error;
      }
      await sleep(deps.timers, backoffDelayMs(failures - 1, deps.random), ctx.signal);
      const { value } = await drive.querySession(session.uri, total, { signal: ctx.signal });
      if (value.done) {
        await callbacks.saveSession(fileId, null);
        return value.file;
      }
      offset = value.nextOffset;
    }
    ctx.alive();
    await callbacks.saveSession(fileId, { ...session, offset });
  }
}

/** Uploads `spec` and resolves only once Drive holds a file with the matching checksum (S3). */
export async function uploadConfirmed(
  ctx: Ctx,
  initialId: string,
  spec: UploadSpec,
  callbacks: UploadCallbacks,
  startInDoubt: boolean,
): Promise<{ readonly fileId: string; readonly file: DriveFile }> {
  let fileId = initialId;
  let doubt = startInDoubt;
  /** The doubt check follows a `409`: Drive has seen the id. */
  let conflicted = false;
  for (let round = 0; round < MAX_UPLOAD_ROUNDS; round++) {
    ctx.alive();
    if (doubt) {
      doubt = false;
      const existing = await getOrNull(ctx, fileId);
      if (existing !== null) {
        if (existing.sha256Checksum === spec.sha) {
          return { fileId, file: existing };
        }
        ctx.alive();
        fileId = await callbacks.replaceId(fileId);
      } else if (conflicted) {
        // A `409` and then no file: the id named a file that was deleted since. Drive never takes
        // an id twice, so a resend under it would answer `409` forever (B11-fix ruling 14).
        ctx.alive();
        fileId = await callbacks.replaceId(fileId);
      }
      conflicted = false;
    }
    try {
      const file =
        spec.bytes.byteLength <= MULTIPART_MAX_BYTES
          ? (
              await creating(ctx, () =>
                ctx.drive.createMultipart(createMeta(fileId, spec), spec.bytes, {
                  signal: ctx.signal,
                }),
              )
            ).value
          : await uploadResumable(ctx, fileId, spec, callbacks);
      if (file.sha256Checksum === spec.sha) {
        return { fileId, file };
      }
      ctx.diag('sync.checksumMismatch', { fileId });
      try {
        await ctx.drive.delete(fileId, { signal: ctx.signal, retry: false });
      } catch {
        // Best effort: receivers reject the bad bytes by hash anyway (S5).
      }
      ctx.alive();
      fileId = await callbacks.replaceId(fileId);
    } catch (error) {
      if (error instanceof ConflictError) {
        doubt = true;
        conflicted = true;
        continue;
      }
      if (error instanceof ParentGoneError) {
        throw error;
      }
      if (error instanceof NotFoundError) {
        // An expired resumable session (404/410): forget it and check whether the file exists.
        await callbacks.saveSession(fileId, null);
        doubt = true;
        continue;
      }
      throw error;
    }
  }
  throw new RetryableError(null, 'uploadRounds');
}
