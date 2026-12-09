import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import {
  type DocId,
  type HlcTimestamp,
  isHlc,
  isPurgeValid,
  LOAD_ORIGIN,
  type MigrationResult,
  type ModelContext,
  notebookOf,
  parseDocId,
  runMigrations,
} from '@/model';
import { isUnsupportedIdbBlobError } from './localStore';
import type { LocalStore } from './types';

/**
 * Local version rows in the IndexedDB `versions` store (B11v V3; ADR-0003 §§5, 10).
 *
 * A row is `{ notebookId, versionId, createdAt, deviceId, deviceName, title, docIndex, docs, blobs, editedAt }`
 * under the out-of-line key `[notebookId, versionId]`. `docs` is one `Blob` holding the V2 state of the notebook's
 * `nb:` doc and every non-purged `pg:` doc back to back; `docIndex` locates each doc in it with its SHA-256.
 * IndexedDB keeps the `Blob` out of line, so listing rows never loads their bytes (the `Uint8Array` fallback for
 * hosts that cannot store a `Blob`, Windows WinCairo WebKit only, does). `editedAt` is the V4 change marker: the
 * newest local edit (`DocStore.lastLocalAt`) across the notebook's docs when the version was taken.
 *
 * Rows are immutable: written once, deleted only by retention or a purge. Blob GC (V2) relies on it.
 */

export const LOCAL_VERSION_MAX_TEXT = 4096;
export const LOCAL_VERSION_MAX_ID = 128;
export const LOCAL_VERSION_MAX_DOCS = 100_000;
export const LOCAL_VERSION_MAX_BLOBS = 1_000_000;

const SHA256_RE = /^[0-9a-f]{64}$/;

export type LocalVersionDocId = `nb:${string}` | `pg:${string}`;

export interface LocalVersionDoc {
  readonly docId: LocalVersionDocId;
  readonly offset: number;
  readonly length: number;
  readonly sha256: string;
}

export interface LocalVersion {
  readonly notebookId: string;
  readonly versionId: string;
  readonly createdAt: number;
  readonly deviceId: string;
  readonly deviceName: string;
  readonly title: string;
  readonly docIndex: readonly LocalVersionDoc[];
  readonly docs: Blob | Uint8Array;
  readonly blobs: readonly string[];
  /** The newest local edit the version holds (V4 change marker); `null` when there was none. */
  readonly editedAt: HlcTimestamp | null;
}

/** A row without its bytes, for lists. */
export interface LocalVersionSummary {
  readonly notebookId: string;
  readonly versionId: string;
  readonly createdAt: number;
  readonly deviceId: string;
  readonly deviceName: string;
  readonly title: string;
  readonly bytes: number;
  readonly docCount: number;
  readonly blobs: readonly string[];
  readonly editedAt: HlcTimestamp | null;
}

export type LocalVersionKey = readonly [notebookId: string, versionId: string];

export class InvalidLocalVersionError extends Error {
  constructor(message = 'Invalid local version row') {
    super(message);
    this.name = 'InvalidLocalVersionError';
  }
}

/** A stored version whose bytes no longer match its `docIndex` digests (restore aborts with zero writes). */
export class LocalVersionCorruptError extends Error {
  readonly docId: string | null;

  constructor(docId: string | null, message = 'Local version bytes do not match their digest') {
    super(message);
    this.name = 'LocalVersionCorruptError';
    this.docId = docId;
  }
}

/** Ids as the version store keys them: what `parseDocId` accepts after `nb:`, bounded. */
export function isLocalVersionId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= LOCAL_VERSION_MAX_ID &&
    parseDocId(`nb:${value}`) !== null
  );
}

function isBoundedText(value: unknown, min: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= LOCAL_VERSION_MAX_TEXT;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function byteSize(docs: unknown): number | null {
  if (docs instanceof Blob) {
    return docs.size;
  }
  if (docs instanceof Uint8Array) {
    return docs.byteLength;
  }
  return null;
}

function readDocIndex(raw: unknown, notebookId: string, total: number): LocalVersionDoc[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > LOCAL_VERSION_MAX_DOCS) {
    return null;
  }
  const out: LocalVersionDoc[] = [];
  const seen = new Set<string>();
  let expectedOffset = 0;
  let notebookDocs = 0;
  for (const entry of raw as readonly unknown[]) {
    if (typeof entry !== 'object' || entry === null) {
      return null;
    }
    const { docId, offset, length, sha256 } = entry as Record<string, unknown>;
    if (typeof docId !== 'string' || docId.length > LOCAL_VERSION_MAX_ID + 3 || seen.has(docId)) {
      return null;
    }
    const parsed = parseDocId(docId);
    if (parsed === null || (parsed.kind !== 'nb' && parsed.kind !== 'pg')) {
      return null;
    }
    if (parsed.kind === 'nb') {
      if (parsed.id !== notebookId) {
        return null;
      }
      notebookDocs += 1;
    }
    if (
      !isNonNegativeInteger(offset) ||
      !isNonNegativeInteger(length) ||
      offset !== expectedOffset
    ) {
      return null;
    }
    if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) {
      return null;
    }
    seen.add(docId);
    expectedOffset += length;
    out.push({ docId: parsed.docId, offset, length, sha256 });
  }
  if (notebookDocs !== 1 || expectedOffset !== total) {
    return null;
  }
  return out;
}

function readBlobList(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > LOCAL_VERSION_MAX_BLOBS) {
    return null;
  }
  const out = new Set<string>();
  for (const hash of raw as readonly unknown[]) {
    if (typeof hash !== 'string' || !SHA256_RE.test(hash)) {
      return null;
    }
    out.add(hash);
  }
  return [...out];
}

/**
 * Validates a stored row. Never throws: anything malformed (or a value a getter makes throw) reads as `null`.
 * Extra fields are tolerated; an invalid `editedAt` reads as `null` (the row then counts as older than any edit).
 */
export function readLocalVersion(value: unknown): LocalVersion | null {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return null;
    }
    const raw = value as Record<string, unknown>;
    const { notebookId, versionId, createdAt, deviceId, deviceName, title, docs } = raw;
    if (!isLocalVersionId(notebookId) || !isLocalVersionId(versionId)) {
      return null;
    }
    if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt < 0) {
      return null;
    }
    if (!isBoundedText(deviceId, 1) || !isBoundedText(deviceName, 0) || !isBoundedText(title, 0)) {
      return null;
    }
    const total = byteSize(docs);
    if (total === null) {
      return null;
    }
    const docIndex = readDocIndex(raw.docIndex, notebookId, total);
    const blobs = readBlobList(raw.blobs);
    if (docIndex === null || blobs === null) {
      return null;
    }
    return {
      notebookId,
      versionId,
      createdAt,
      deviceId,
      deviceName,
      title,
      docIndex,
      docs: docs as Blob | Uint8Array,
      blobs,
      editedAt: isHlc(raw.editedAt) ? raw.editedAt : null,
    };
  } catch {
    return null;
  }
}

/** `readLocalVersion` plus the check that the row sits under its own `[notebookId, versionId]` key. */
export function readLocalVersionAt(key: unknown, value: unknown): LocalVersion | null {
  if (!isLocalVersionKey(key)) {
    return null;
  }
  const row = readLocalVersion(value);
  if (row?.notebookId !== key[0] || row.versionId !== key[1]) {
    return null;
  }
  return row;
}

export function isLocalVersionKey(key: unknown): key is LocalVersionKey {
  return (
    Array.isArray(key) &&
    key.length === 2 &&
    typeof key[0] === 'string' &&
    typeof key[1] === 'string'
  );
}

export function summarizeLocalVersion(row: LocalVersion): LocalVersionSummary {
  return {
    notebookId: row.notebookId,
    versionId: row.versionId,
    createdAt: row.createdAt,
    deviceId: row.deviceId,
    deviceName: row.deviceName,
    title: row.title,
    bytes: byteSize(row.docs) ?? 0,
    docCount: row.docIndex.length,
    blobs: row.blobs,
    editedAt: row.editedAt,
  };
}

/** Newest first: `createdAt` descending, then `versionId` descending (a stable total order). */
export function compareVersionsNewestFirst(
  a: { readonly createdAt: number; readonly versionId: string },
  b: { readonly createdAt: number; readonly versionId: string },
): number {
  if (a.createdAt !== b.createdAt) {
    return b.createdAt - a.createdAt;
  }
  return a.versionId < b.versionId ? 1 : a.versionId > b.versionId ? -1 : 0;
}

function notebookRange(notebookId: string): IDBKeyRange {
  return IDBKeyRange.bound([notebookId], [notebookId, []]);
}

/** Stores that could not hold a `Blob` once keep writing bytes (WinCairo WebKit; mirrors `BlobStore`). */
const preferBytes = new WeakMap<LocalStore, true>();

async function asBytes(docs: Blob | Uint8Array): Promise<Uint8Array> {
  return docs instanceof Uint8Array ? docs : new Uint8Array(await docs.arrayBuffer());
}

/**
 * Writes one row (`durability: 'strict'`). Throws `InvalidLocalVersionError` for a row the validator rejects, so a
 * stored row is always readable. A host that rejects `Blob` values gets the bytes instead.
 */
export async function putLocalVersion(store: LocalStore, row: LocalVersion): Promise<void> {
  const valid = readLocalVersion(row);
  if (valid === null) {
    throw new InvalidLocalVersionError();
  }
  const write = async (docs: Blob | Uint8Array): Promise<void> => {
    const value: LocalVersion = { ...valid, docs };
    await store.tx(
      ['versions'],
      'readwrite',
      async (tx) => {
        await tx.objectStore('versions').put(value, [valid.notebookId, valid.versionId]);
      },
      { durability: 'strict' },
    );
  };
  if (preferBytes.has(store) && valid.docs instanceof Blob) {
    await write(await asBytes(valid.docs));
    return;
  }
  try {
    await write(valid.docs);
  } catch (err: unknown) {
    if (!isUnsupportedIdbBlobError(err) || !(valid.docs instanceof Blob)) {
      throw err;
    }
    preferBytes.set(store, true);
    await write(await asBytes(valid.docs));
  }
}

export async function getLocalVersion(
  store: LocalStore,
  notebookId: string,
  versionId: string,
): Promise<LocalVersion | null> {
  const key: [string, string] = [notebookId, versionId];
  const value = await store.tx(['versions'], 'readonly', async (tx) =>
    tx.objectStore('versions').get(key),
  );
  return value === undefined ? null : readLocalVersionAt(key, value);
}

/** One notebook's valid rows without their bytes, newest first. Malformed rows are skipped. */
export async function listLocalVersions(
  store: LocalStore,
  notebookId: string,
): Promise<LocalVersionSummary[]> {
  const out = await store.tx(['versions'], 'readonly', async (tx) => {
    const rows: LocalVersionSummary[] = [];
    let cursor = await tx.objectStore('versions').openCursor(notebookRange(notebookId));
    while (cursor !== null) {
      const row = readLocalVersionAt(cursor.key, cursor.value);
      if (row !== null) {
        rows.push(summarizeLocalVersion(row));
      }
      cursor = await cursor.continue();
    }
    return rows;
  });
  return out.sort(compareVersionsNewestFirst);
}

/** Every stored key (valid or not) of one notebook, or of all notebooks when `notebookId` is omitted. */
export async function listLocalVersionKeys(
  store: LocalStore,
  notebookId?: string,
): Promise<LocalVersionKey[]> {
  return store.tx(['versions'], 'readonly', async (tx) => {
    const keys: LocalVersionKey[] = [];
    const range = notebookId === undefined ? null : notebookRange(notebookId);
    let cursor = await tx.objectStore('versions').openKeyCursor(range);
    while (cursor !== null) {
      keys.push(cursor.key);
      cursor = await cursor.continue();
    }
    return keys;
  });
}

/** The ids of every notebook that has at least one stored row (valid or not). */
export async function listLocalVersionNotebooks(store: LocalStore): Promise<string[]> {
  const keys = await listLocalVersionKeys(store);
  return [...new Set(keys.map((key) => key[0]))];
}

/**
 * In-process read guard (B11v fix round 1): a restore holds a read on its notebook from `getLocalVersion` until
 * `readVerifiedLocalVersionDocs` has every byte, and a delete of that notebook's rows waits for those reads, so a row
 * never vanishes mid-read (an IndexedDB `Blob` can fail to read once its row is gone). A waiting delete holds back new
 * reads, so a stream of restores cannot starve a purge. Reads never wait while they hold the guard: no deadlock.
 */
interface VersionGuard {
  readers: number;
  deletes: number;
  readonly waiters: (() => void)[];
}

const versionGuards = new WeakMap<LocalStore, Map<string, VersionGuard>>();

function guardOf(store: LocalStore, notebookId: string): VersionGuard {
  let guards = versionGuards.get(store);
  if (guards === undefined) {
    guards = new Map();
    versionGuards.set(store, guards);
  }
  let guard = guards.get(notebookId);
  if (guard === undefined) {
    guard = { readers: 0, deletes: 0, waiters: [] };
    guards.set(notebookId, guard);
  }
  return guard;
}

function waitForGuard(guard: VersionGuard): Promise<void> {
  return new Promise((resolve) => {
    guard.waiters.push(resolve);
  });
}

function releaseGuard(store: LocalStore, notebookId: string, guard: VersionGuard): void {
  for (const wake of guard.waiters.splice(0)) {
    wake();
  }
  const guards = versionGuards.get(store);
  if (guard.readers === 0 && guard.deletes === 0 && guards?.get(notebookId) === guard) {
    guards.delete(notebookId);
  }
}

/** Runs `read` while no delete of the notebook's rows runs; deletes that start meanwhile wait for it. */
export async function withLocalVersionRead<T>(
  store: LocalStore,
  notebookId: string,
  read: () => Promise<T>,
): Promise<T> {
  let guard = guardOf(store, notebookId);
  while (guard.deletes > 0) {
    await waitForGuard(guard);
    guard = guardOf(store, notebookId);
  }
  guard.readers += 1;
  try {
    return await read();
  } finally {
    guard.readers -= 1;
    releaseGuard(store, notebookId, guard);
  }
}

async function withLocalVersionDelete(
  store: LocalStore,
  notebookIds: readonly string[],
  run: () => Promise<void>,
): Promise<void> {
  const held = [...new Set(notebookIds)].map((notebookId) => {
    const guard = guardOf(store, notebookId);
    guard.deletes += 1;
    return { notebookId, guard };
  });
  try {
    for (const { guard } of held) {
      while (guard.readers > 0) {
        await waitForGuard(guard);
      }
    }
    await run();
  } finally {
    for (const { notebookId, guard } of held) {
      guard.deletes -= 1;
      releaseGuard(store, notebookId, guard);
    }
  }
}

/**
 * Deletes the given rows (`durability: 'strict'`); a missing key is a no-op. Waits for in-flight reads of their
 * notebooks (`withLocalVersionRead`).
 */
export async function deleteLocalVersions(
  store: LocalStore,
  keys: readonly LocalVersionKey[],
): Promise<void> {
  if (keys.length === 0) {
    return;
  }
  await withLocalVersionDelete(
    store,
    keys.map(([notebookId]) => notebookId),
    () =>
      store.tx(
        ['versions'],
        'readwrite',
        async (tx) => {
          const versions = tx.objectStore('versions');
          for (const [notebookId, versionId] of keys) {
            await versions.delete([notebookId, versionId]);
          }
        },
        { durability: 'strict' },
      ),
  );
}

/**
 * Deletes every row of one notebook, malformed ones included (a validly purged notebook, V4). Waits for in-flight
 * reads of the notebook (`withLocalVersionRead`).
 */
export async function deleteNotebookVersions(store: LocalStore, notebookId: string): Promise<void> {
  await withLocalVersionDelete(store, [notebookId], () =>
    store.tx(
      ['versions'],
      'readwrite',
      async (tx) => {
        await tx.objectStore('versions').delete(notebookRange(notebookId));
      },
      { durability: 'strict' },
    ),
  );
}

/** The bytes of one `docIndex` entry (not verified; see `readVerifiedLocalVersionDocs`). */
export async function readLocalVersionDoc(
  row: LocalVersion,
  entry: LocalVersionDoc,
): Promise<Uint8Array> {
  if (row.docs instanceof Uint8Array) {
    return row.docs.slice(entry.offset, entry.offset + entry.length);
  }
  return new Uint8Array(
    await row.docs.slice(entry.offset, entry.offset + entry.length).arrayBuffer(),
  );
}

/**
 * Reads every doc of a row and checks each SHA-256 against `docIndex`. Throws `LocalVersionCorruptError` on the
 * first mismatch (or an unreadable `Blob`), before the caller writes anything.
 */
export async function readVerifiedLocalVersionDocs(
  row: LocalVersion,
): Promise<Map<LocalVersionDocId, Uint8Array>> {
  const out = new Map<LocalVersionDocId, Uint8Array>();
  for (const entry of row.docIndex) {
    let bytes: Uint8Array;
    try {
      bytes = await readLocalVersionDoc(row, entry);
    } catch {
      throw new LocalVersionCorruptError(entry.docId, 'Local version bytes are unreadable');
    }
    if (bytes.byteLength !== entry.length || (await sha256Hex(bytes)) !== entry.sha256) {
      throw new LocalVersionCorruptError(entry.docId);
    }
    out.set(entry.docId, bytes);
  }
  return out;
}

/**
 * The pages a copy of the notebook keeps, in the order the `nb:` doc lists them: every page with an entry that is not
 * validly purged, trashed pages included (the same rule as `copyNotebookFromScratch`).
 */
export function listKeptPageIds(nb: Y.Doc, ctx: ModelContext): string[] {
  const pagesMap = nb.getMap<unknown>('pages');
  return notebookOf(nb, ctx)
    .pages.list({ includeTrashed: true })
    .filter((page) => !isPurgeValid(page) && pagesMap.get(page.id) instanceof Y.Map)
    .map((page) => page.id);
}

function templateBlob(template: unknown): string | null {
  const raw =
    template instanceof Y.Map
      ? (template as Y.Map<unknown>).get('blob')
      : typeof template === 'object' && template !== null && 'blob' in template
        ? (template as { readonly blob?: unknown }).blob
        : null;
  return typeof raw === 'string' ? raw : null;
}

/**
 * Every blob a notebook's docs reference, as blob GC counts them (B11v V2, V3; backup export): the asset registry,
 * the PDF and template backgrounds of kept pages, every item `blob` of the given page docs (deleted items included)
 * and the segments of recordings that are not validly purged. Only lowercase SHA-256 hex values, sorted.
 */
export function collectNotebookBlobHashes(
  nb: Y.Doc,
  pages: Iterable<Y.Doc>,
  ctx: ModelContext,
): string[] {
  const out = new Set<string>();
  const add = (value: unknown): void => {
    if (typeof value === 'string' && SHA256_RE.test(value)) {
      out.add(value);
    }
  };
  const acc = notebookOf(nb, ctx);
  for (const asset of acc.assets()) {
    add(asset.sha256);
  }
  for (const page of acc.pages.list({ includeTrashed: true })) {
    if (!isPurgeValid(page)) {
      add(page.pdf?.blob);
      add(templateBlob(page.template));
    }
  }
  for (const recording of acc.recordings.list({ includeTrashed: true })) {
    if (!isPurgeValid(recording)) {
      for (const segment of recording.segments) {
        add(segment.blob);
      }
    }
  }
  for (const page of pages) {
    addPageItemBlobs(page, add);
  }
  return [...out].sort();
}

function addPageItemBlobs(page: Y.Doc, add: (value: unknown) => void): void {
  page.getMap<unknown>('items').forEach((raw) => {
    if (raw instanceof Y.Map) {
      add((raw as Y.Map<unknown>).get('blob'));
    }
  });
}

/**
 * Every item `blob` of one page doc (deleted items included), as blob GC counts them: lowercase SHA-256 hex values,
 * sorted. With `collectNotebookBlobHashes(nb, [], ctx)` it gives a notebook's blobs one page at a time (backup export).
 */
export function collectPageBlobHashes(page: Y.Doc): string[] {
  const out = new Set<string>();
  addPageItemBlobs(page, (value) => {
    if (typeof value === 'string' && SHA256_RE.test(value)) {
      out.add(value);
    }
  });
  return [...out].sort();
}

/** Packs doc states into the row layout: one `Blob` plus its `docIndex` with each SHA-256. */
export async function packLocalVersionDocs(
  states: readonly (readonly [DocId, Uint8Array])[],
): Promise<{ readonly docs: Blob; readonly docIndex: LocalVersionDoc[] }> {
  const docIndex: LocalVersionDoc[] = [];
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (const [docId, bytes] of states) {
    const parsed = parseDocId(docId);
    if (parsed === null || (parsed.kind !== 'nb' && parsed.kind !== 'pg')) {
      throw new InvalidLocalVersionError(`Not a notebook or page doc: ${docId}`);
    }
    docIndex.push({
      docId: parsed.docId,
      offset,
      length: bytes.byteLength,
      sha256: await sha256Hex(bytes),
    });
    parts.push(bytes);
    offset += bytes.byteLength;
  }
  return { docs: new Blob(parts as BlobPart[]), docIndex };
}

export type ScratchDocErrorCode = 'corrupt' | 'newerSchema';

/** Bytes that do not give a usable doc of their kind: restore and import abort with zero writes. */
export class ScratchDocError extends Error {
  readonly code: ScratchDocErrorCode;
  readonly docId: string;

  constructor(code: ScratchDocErrorCode, docId: string, message?: string) {
    super(
      message ??
        (code === 'corrupt'
          ? `Doc ${docId} does not decode`
          : `Doc ${docId} has a schema newer than this app`),
    );
    this.name = 'ScratchDocError';
    this.code = code;
    this.docId = docId;
  }
}

export interface ScratchDoc {
  readonly doc: Y.Doc;
  /** The state held no content at all (a page that was never written). */
  readonly empty: boolean;
}

/**
 * Decodes a V2 state into a detached `Y.Doc` and runs `runMigrations` on it, never touching live storage (B11v
 * restore and `.nenbackup` import; ADR-0003 §10, S5, D3). Throws `ScratchDocError` when the bytes do not decode,
 * leave pending structs or deletes behind (a partial state), or hold a schema newer than this app. The caller owns
 * the returned doc and destroys it.
 */
export function decodeScratchDoc(docId: string, bytes: Uint8Array): ScratchDoc {
  const parsed = parseDocId(docId);
  if (parsed === null) {
    throw new ScratchDocError('corrupt', docId, `Not a doc id: ${docId.slice(0, 64)}`);
  }
  const doc = new Y.Doc({ guid: parsed.docId, gc: true });
  try {
    try {
      Y.applyUpdateV2(doc, bytes, LOAD_ORIGIN);
    } catch {
      throw new ScratchDocError('corrupt', parsed.docId);
    }
    if (doc.store.pendingStructs !== null || doc.store.pendingDs !== null) {
      throw new ScratchDocError('corrupt', parsed.docId);
    }
    let result: MigrationResult;
    try {
      result = runMigrations(doc, parsed.kind);
    } catch {
      throw new ScratchDocError('corrupt', parsed.docId);
    }
    if (result.status === 'newer-schema') {
      throw new ScratchDocError('newerSchema', parsed.docId);
    }
    return { doc, empty: result.status === 'empty' };
  } catch (error) {
    doc.destroy();
    throw error;
  }
}
