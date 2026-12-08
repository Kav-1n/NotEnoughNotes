/**
 * Editor-side PDF documents by blob hash (B7 items 4 and 6, ARCH §8). Loads the bytes (the local blob, else
 * `requestBlob(hash, 'visible')`), opens them with the session password and keeps a status per hash that the
 * `b7.pdf` overlay shows: `blob.downloading`, `blob.availableOnline`, `blob.notUploadedYet` or the unlock placeholder.
 */
import type { BlobStore } from '@/storage';
import { STATUS_RETRY_MS } from './constants';
import { PdfError, isPdfError, toPdfError } from './errors';
import {
  onPasswordRemembered,
  rememberPassword,
  requestPassword,
  sessionPassword,
} from './passwords';
import { acquireDoc, openPdf, type DocLease, type OpenedPdf } from './pdfjs';

/** B11w's `SyncEngine.requestBlob` (read structurally; features never import `src/sync`). */
export type RequestBlob = (
  sha256: string,
  priority: 'visible' | 'soon' | 'background',
) => Promise<Blob>;

export type PdfDocStatus =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'downloading' }
  | { readonly kind: 'ready' }
  /** Encrypted and no password is known this session. */
  | { readonly kind: 'locked' }
  /** Offline, signed out, or no sync engine to ask. */
  | { readonly kind: 'unavailable'; readonly at: number }
  /** Another device has not uploaded it yet. */
  | { readonly kind: 'notUploaded'; readonly device: string | null; readonly at: number }
  /** The stored bytes are not a readable PDF. */
  | { readonly kind: 'invalid'; readonly at: number };

const IDLE: PdfDocStatus = Object.freeze({ kind: 'idle' });

function sameStatus(a: PdfDocStatus, b: PdfDocStatus): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'notUploaded' && b.kind === 'notUploaded')
    return a.device === b.device && a.at === b.at;
  if ('at' in a && 'at' in b) return a.at === b.at;
  return true;
}

export interface PdfDocsDeps {
  readonly blobStore: Pick<BlobStore, 'get'>;
  /** Late: B11w's `createLateRequestBlob(() => services.sync)`; `undefined` while B11w is not merged. */
  readonly requestBlob?: RequestBlob | undefined;
  readonly now?: () => number;
}

export interface PdfDocs {
  /** Opens or reuses the document without asking for a password. Rejects with a `PdfError`; updates `status`. */
  acquire(hash: string): Promise<DocLease>;
  status(hash: string): PdfDocStatus;
  /**
   * True when `acquire` may try again: never while a load runs, while locked or for unreadable bytes (blobs are
   * content-addressed, so they stay unreadable); a missing blob after `STATUS_RETRY_MS`.
   */
  canRetry(hash: string): boolean;
  /** Fires with the hash whose status changed. */
  subscribe(listener: (hash: string) => void): () => void;
  /** Asks for the password (S17 dialog) and opens the document; `false` when cancelled or not openable. */
  unlock(hash: string, filename: string | null): Promise<boolean>;
  destroy(): void;
}

/** Reads `BlobUnavailableError`'s `reason` and `device` structurally (R8). */
function unavailableStatus(error: unknown, at: number): PdfDocStatus {
  if (typeof error === 'object' && error !== null) {
    const record = error as { readonly reason?: unknown; readonly device?: unknown };
    if (record.reason === 'notUploadedYet') {
      return {
        kind: 'notUploaded',
        device:
          typeof record.device === 'string' && record.device.length > 0 ? record.device : null,
        at,
      };
    }
  }
  return { kind: 'unavailable', at };
}

export function createPdfDocs(deps: PdfDocsDeps): PdfDocs {
  const now = deps.now ?? (() => Date.now());
  const statuses = new Map<string, PdfDocStatus>();
  const listeners = new Set<(hash: string) => void>();
  const inflight = new Map<string, Promise<DocLease>>();
  let destroyed = false;

  const setStatus = (hash: string, status: PdfDocStatus): void => {
    if (sameStatus(statuses.get(hash) ?? IDLE, status)) return;
    statuses.set(hash, status);
    for (const listener of [...listeners]) listener(hash);
  };

  async function readBytes(hash: string): Promise<Uint8Array<ArrayBuffer>> {
    let blob: Blob | null;
    try {
      blob = await deps.blobStore.get(hash);
    } catch {
      blob = null;
    }
    if (blob === null) {
      const request = deps.requestBlob;
      if (request === undefined) {
        setStatus(hash, { kind: 'unavailable', at: now() });
        throw new PdfError('missing');
      }
      setStatus(hash, { kind: 'downloading' });
      try {
        blob = await request(hash, 'visible');
      } catch (error) {
        setStatus(hash, unavailableStatus(error, now()));
        throw new PdfError('missing');
      }
    }
    try {
      return new Uint8Array(await blob.arrayBuffer());
    } catch {
      setStatus(hash, { kind: 'unavailable', at: now() });
      throw new PdfError('missing');
    }
  }

  async function readPdf(
    hash: string,
    prompt: { filename: string | null } | null,
  ): Promise<OpenedPdf> {
    const bytes = await readBytes(hash);
    const opened = await openPdf(bytes, {
      password: sessionPassword(hash),
      ...(prompt === null
        ? {}
        : {
            onPassword: (wrong: boolean) => requestPassword({ filename: prompt.filename, wrong }),
          }),
    });
    if (opened.password !== null) rememberPassword(hash, opened.password);
    return opened;
  }

  /** One more lease on the shared document; reopens it only if it closed meanwhile. */
  function leaseOf(hash: string): Promise<DocLease> {
    return acquireDoc(hash, () => readPdf(hash, null));
  }

  async function open(hash: string, prompt: { filename: string | null } | null): Promise<DocLease> {
    // Status listeners run after `load` registered the promise, so a listener that acquires joins it.
    await Promise.resolve();
    // A document already shown keeps `ready` while it reopens: no status churn on every render.
    const before = statuses.get(hash)?.kind;
    if (before !== 'downloading' && before !== 'ready') setStatus(hash, { kind: 'loading' });
    try {
      const lease = await acquireDoc(hash, () => readPdf(hash, prompt));
      if (destroyed) {
        lease.release();
        throw new PdfError('cancelled');
      }
      setStatus(hash, { kind: 'ready' });
      return lease;
    } catch (error) {
      const failure = toPdfError(error);
      if (isPdfError(failure, 'locked') || isPdfError(failure, 'password-cancelled')) {
        setStatus(hash, { kind: 'locked' });
      } else if (isPdfError(failure, 'invalid')) {
        setStatus(hash, { kind: 'invalid', at: now() });
      } else if (!isPdfError(failure, 'missing') && !destroyed) {
        // `missing` already set its status; anything else is unexpected and reported as unavailable.
        setStatus(hash, { kind: 'unavailable', at: now() });
      }
      throw failure;
    }
  }

  function load(hash: string, prompt: { filename: string | null } | null): Promise<DocLease> {
    if (destroyed) return Promise.reject(new PdfError('cancelled'));
    const running = inflight.get(hash);
    // A joiner takes its own lease once the running open settles, so each caller releases only its own.
    if (running !== undefined && prompt === null) {
      return running.then(
        () => {
          if (destroyed) throw new PdfError('cancelled');
          return leaseOf(hash);
        },
        (error: unknown) => {
          throw toPdfError(error);
        },
      );
    }
    const promise = open(hash, prompt);
    inflight.set(hash, promise);
    const settle = (): void => {
      if (inflight.get(hash) === promise) inflight.delete(hash);
    };
    promise.then(settle, settle);
    return promise;
  }

  const stopPasswords = onPasswordRemembered((hash) => {
    if (statuses.get(hash)?.kind === 'locked') setStatus(hash, IDLE);
  });

  return {
    acquire: (hash) => load(hash, null),
    status: (hash) => statuses.get(hash) ?? IDLE,
    canRetry(hash) {
      const status = statuses.get(hash) ?? IDLE;
      switch (status.kind) {
        case 'idle':
        case 'ready':
          return true;
        case 'loading':
        case 'downloading':
        case 'locked':
        case 'invalid':
          return false;
        case 'unavailable':
        case 'notUploaded':
          return now() - status.at >= STATUS_RETRY_MS;
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async unlock(hash, filename) {
      try {
        const lease = await load(hash, { filename });
        lease.release();
        return true;
      } catch {
        return false;
      }
    },
    destroy() {
      destroyed = true;
      stopPasswords();
      listeners.clear();
    },
  };
}
