/**
 * B7 editor-side PDF documents by blob hash (items 4 and 6) on pdf.js's legacy build in Node: the statuses behind
 * the overlay's missing-blob labels, with `BlobUnavailableError` read structurally (R8); retry rules (a missing blob
 * after `STATUS_RETRY_MS`, unreadable bytes never); unlock through the password prompter; and one lease per caller,
 * even for calls that join a running open.
 */
import * as pdfjsNode from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getNodeFs, getNodePath } from '@/test/nodeFs';
import { DOC_IDLE_GRACE_MS, STATUS_RETRY_MS } from './constants';
import { createPdfDocs, type PdfDocStatus, type RequestBlob } from './docs';
import { isPdfError } from './errors';
import {
  rememberPassword,
  resetPasswordsForTests,
  sessionPassword,
  setPasswordPrompter,
  type PasswordRequest,
} from './passwords';
import { closeAllDocsForTests, configurePdfjs, isDocOpen, setPdfjsForTests } from './pdfjs';

const LOCKED_PASSWORD = 'nen-pass-1234';
const fs = getNodeFs() as unknown as { readFileSync(path: string): Uint8Array };
const path = getNodePath();

const LINKS = 'a'.repeat(64);
const LOCKED = 'b'.repeat(64);
const CORRUPT = 'c'.repeat(64);
const MISSING = 'd'.repeat(64);

function fixtureBlob(name: string): Blob {
  const bytes = new Uint8Array(fs.readFileSync(path.resolve('e2e/fixtures/pdf', name)));
  return new Blob([bytes], { type: 'application/pdf' });
}

interface Harness {
  readonly docs: ReturnType<typeof createPdfDocs>;
  /** Every status change, in order, as `hash-prefix:kind`. */
  readonly seen: string[];
  readonly advance: (ms: number) => void;
}

function harness(
  options: {
    readonly requestBlob?: RequestBlob;
    readonly get?: (hash: string) => Promise<Blob | null>;
  } = {},
): Harness {
  let clock = 1_000;
  const blobs = new Map<string, Blob>([
    [LINKS, fixtureBlob('links.pdf')],
    [LOCKED, fixtureBlob('locked.pdf')],
    [CORRUPT, fixtureBlob('corrupt.pdf')],
  ]);
  const docs = createPdfDocs({
    blobStore: { get: options.get ?? ((hash) => Promise.resolve(blobs.get(hash) ?? null)) },
    requestBlob: options.requestBlob,
    now: () => clock,
  });
  const seen: string[] = [];
  docs.subscribe((hash) => {
    seen.push(`${hash.slice(0, 1)}:${docs.status(hash).kind}`);
  });
  return {
    docs,
    seen,
    advance(ms) {
      clock += ms;
    },
  };
}

async function failureOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return isPdfError(error) ? error.code : `not a PdfError: ${String(error)}`;
  }
  return 'resolved';
}

beforeAll(() => {
  setPdfjsForTests(pdfjsNode);
  configurePdfjs({ assetBase: `${path.resolve('node_modules/pdfjs-dist')}/` });
});

afterEach(() => {
  vi.useRealTimers();
  closeAllDocsForTests();
  resetPasswordsForTests();
});

describe('PDF documents', () => {
  it('open a stored document, report loading then ready, and keep ready while shown', async () => {
    const { docs, seen } = harness();
    expect(docs.status(LINKS)).toEqual({ kind: 'idle' });
    expect(docs.canRetry(LINKS)).toBe(true);

    const lease = await docs.acquire(LINKS);
    expect(lease.doc.numPages).toBe(3);
    expect(seen).toEqual(['a:loading', 'a:ready']);
    expect(docs.canRetry(LINKS)).toBe(true);

    // Every render acquires again: a document already shown does not flicker through `loading`.
    const again = await docs.acquire(LINKS);
    expect(again.doc).toBe(lease.doc);
    expect(seen).toEqual(['a:loading', 'a:ready']);
    lease.release();
    again.release();
    expect(isDocOpen(LINKS)).toBe(true);
  });

  it('give every caller that joins a running open its own lease', async () => {
    const { docs } = harness();
    const [first, joined] = await Promise.all([docs.acquire(LINKS), docs.acquire(LINKS)]);
    expect(joined).not.toBe(first);
    expect(joined.doc).toBe(first.doc);

    vi.useFakeTimers();
    first.release();
    first.release();
    vi.advanceTimersByTime(DOC_IDLE_GRACE_MS * 2);
    // The joined caller still holds the document.
    expect(isDocOpen(LINKS)).toBe(true);
    joined.release();
    vi.advanceTimersByTime(DOC_IDLE_GRACE_MS - 1);
    expect(isDocOpen(LINKS)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isDocOpen(LINKS)).toBe(false);
  });

  it('mark a blob missing on this device unavailable and retry it after STATUS_RETRY_MS', async () => {
    const { docs, advance } = harness();
    expect(await failureOf(docs.acquire(MISSING))).toBe('missing');
    expect(docs.status(MISSING)).toEqual({ kind: 'unavailable', at: 1_000 });
    expect(docs.canRetry(MISSING)).toBe(false);
    advance(STATUS_RETRY_MS - 1);
    expect(docs.canRetry(MISSING)).toBe(false);
    advance(1);
    expect(docs.canRetry(MISSING)).toBe(true);
  });

  it('read the sync engine’s reason structurally for each missing-blob label (R8)', async () => {
    const cases: readonly [Readonly<Record<string, unknown>>, PdfDocStatus][] = [
      [
        { name: 'BlobUnavailableError', reason: 'notUploadedYet', device: 'Kavin’s iPad' },
        { kind: 'notUploaded', device: 'Kavin’s iPad', at: 1_000 },
      ],
      [
        { reason: 'notUploadedYet', device: '' },
        { kind: 'notUploaded', device: null, at: 1_000 },
      ],
      [
        { reason: 'notUploadedYet', device: 7 },
        { kind: 'notUploaded', device: null, at: 1_000 },
      ],
      [{ reason: 'offline' }, { kind: 'unavailable', at: 1_000 }],
      [{ reason: 'notUploadedYet' }, { kind: 'notUploaded', device: null, at: 1_000 }],
      [{ reason: 'signedOut' }, { kind: 'unavailable', at: 1_000 }],
      [{}, { kind: 'unavailable', at: 1_000 }],
    ];
    for (const [fields, expected] of cases) {
      // `BlobUnavailableError` is an `Error` whose `reason` and `device` B7 reads without importing `src/sync`.
      const requestBlob = vi.fn<RequestBlob>(() =>
        Promise.reject(Object.assign(new Error('blob unavailable'), fields)),
      );
      const { docs, seen, advance } = harness({ requestBlob });
      expect(await failureOf(docs.acquire(MISSING))).toBe('missing');
      expect(requestBlob).toHaveBeenCalledWith(MISSING, 'visible');
      expect(docs.status(MISSING)).toEqual(expected);
      expect(seen).toEqual(['d:loading', 'd:downloading', `d:${expected.kind}`]);
      expect(docs.canRetry(MISSING)).toBe(false);
      advance(STATUS_RETRY_MS);
      expect(docs.canRetry(MISSING)).toBe(true);
      docs.destroy();
    }
  });

  it('download a blob that is not stored locally, then open it', async () => {
    const requestBlob = vi.fn<RequestBlob>(() => Promise.resolve(fixtureBlob('links.pdf')));
    const { docs, seen } = harness({ requestBlob });
    const lease = await docs.acquire(MISSING);
    expect(lease.doc.numPages).toBe(3);
    expect(seen).toEqual(['d:loading', 'd:downloading', 'd:ready']);
    expect(docs.canRetry(MISSING)).toBe(true);
    lease.release();
  });

  it('treat a store that throws, or bytes that cannot be read, as unavailable', async () => {
    const throwing = harness({ get: () => Promise.reject(new Error('closed')) });
    expect(await failureOf(throwing.docs.acquire(LINKS))).toBe('missing');
    expect(throwing.docs.status(LINKS).kind).toBe('unavailable');

    const unreadable = { arrayBuffer: () => Promise.reject(new Error('gone')) } as unknown as Blob;
    const broken = harness({ get: () => Promise.resolve(unreadable) });
    expect(await failureOf(broken.docs.acquire(LINKS))).toBe('missing');
    expect(broken.docs.status(LINKS)).toEqual({ kind: 'unavailable', at: 1_000 });
  });

  it('keep unreadable bytes invalid for good (blobs are content-addressed)', async () => {
    const { docs, advance } = harness();
    expect(await failureOf(docs.acquire(CORRUPT))).toBe('invalid');
    expect(docs.status(CORRUPT)).toEqual({ kind: 'invalid', at: 1_000 });
    advance(STATUS_RETRY_MS * 10);
    expect(docs.canRetry(CORRUPT)).toBe(false);
    expect(await docs.unlock(CORRUPT, 'corrupt.pdf')).toBe(false);
  });

  it('lock an encrypted document until its password is remembered this session', async () => {
    const { docs, seen } = harness();
    expect(await failureOf(docs.acquire(LOCKED))).toBe('locked');
    expect(docs.status(LOCKED)).toEqual({ kind: 'locked' });
    expect(docs.canRetry(LOCKED)).toBe(false);

    rememberPassword(LINKS, 'unrelated');
    expect(docs.status(LOCKED).kind).toBe('locked');
    rememberPassword(LOCKED, LOCKED_PASSWORD);
    expect(docs.status(LOCKED)).toEqual({ kind: 'idle' });
    const lease = await docs.acquire(LOCKED);
    expect(lease.doc.numPages).toBe(1);
    expect(seen).toEqual(['b:loading', 'b:locked', 'b:idle', 'b:loading', 'b:ready']);
    lease.release();
  });

  it('unlock through the prompter, asking again after a wrong password', async () => {
    const requests: PasswordRequest[] = [];
    setPasswordPrompter((request) => {
      requests.push(request);
      return Promise.resolve(request.wrong ? LOCKED_PASSWORD : 'not it');
    });
    const { docs } = harness();
    expect(await failureOf(docs.acquire(LOCKED))).toBe('locked');
    expect(await docs.unlock(LOCKED, 'locked.pdf')).toBe(true);
    expect(requests).toEqual([
      { filename: 'locked.pdf', wrong: false },
      { filename: 'locked.pdf', wrong: true },
    ]);
    expect(sessionPassword(LOCKED)).toBe(LOCKED_PASSWORD);
    expect(docs.status(LOCKED).kind).toBe('ready');
    // The unlocked document is open for the pages that wait on it.
    const lease = await docs.acquire(LOCKED);
    expect(lease.doc.numPages).toBe(1);
    lease.release();
  });

  it('stay locked when the password dialog is cancelled', async () => {
    setPasswordPrompter(() => Promise.resolve(null));
    const { docs } = harness();
    expect(await docs.unlock(LOCKED, null)).toBe(false);
    expect(docs.status(LOCKED)).toEqual({ kind: 'locked' });
    expect(sessionPassword(LOCKED)).toBeNull();
  });

  it('stop notifying a listener that unsubscribed', async () => {
    const { docs } = harness();
    const heard: string[] = [];
    const stop = docs.subscribe((hash) => heard.push(hash));
    stop();
    (await docs.acquire(LINKS)).release();
    expect(heard).toEqual([]);
  });

  it('cancel opens that finish after destroy and stop listening', async () => {
    const { docs, seen } = harness();
    const pending = docs.acquire(LINKS);
    const joined = docs.acquire(LINKS);
    docs.destroy();
    expect(await failureOf(pending)).toBe('cancelled');
    expect(await failureOf(joined)).toBe('cancelled');
    expect(seen).toEqual([]);

    expect(await failureOf(docs.acquire(LOCKED))).toBe('cancelled');
    rememberPassword(LOCKED, LOCKED_PASSWORD);
    expect(seen).toEqual([]);
  });
});
