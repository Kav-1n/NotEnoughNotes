import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { SHA256_STREAM_THRESHOLD, sha256Hex } from '@/lib/sha256';
import { type DocId, libraryOf, notebookDocId, pageDocId } from '@/model';
import type { DocStore, ScratchDoc } from '@/storage';
import {
  collectNotebookBlobHashes,
  collectPageBlobHashes,
  decodeScratchDoc,
  listKeptPageIds,
  ScratchDocError,
} from '@/storage/versions';
import {
  MAX_ARCHIVE_ENTRIES,
  MAX_BACKUP_DOC_BYTES,
  MAX_BACKUP_MANIFEST_BYTES,
  MAX_BACKUP_TOTAL_BYTES,
} from './limits';
import { isSafeDocId, MANIFEST_NAME } from './manifest';
import {
  BackupExportError,
  type BackupIdleBlocker,
  type BackupManifestBlob,
  type BackupManifestDoc,
  type BackupOmittedEntry,
  type BackupRunOptions,
  type NenBackupManifest,
  type WriteNenBackupDeps,
  type WriteNenBackupResult,
} from './types';

/**
 * Library backup export (`.nenbackup`, B11v Deliverable 3, rulings V7, V12–V14). Two passes over the library, one
 * notebook at a time, with yields on the compaction lane:
 *
 * 1. **scan** adds up every entry's size, the manifest's size and the archive's worst-case size and refuses, before
 *    anything is built, a library that would break a limit the importer enforces (`BackupExportError`);
 * 2. **pack** reads the docs and blobs again, streams them through an `fflate` `Zip` (deflate level 6 for `.ybin` and
 *    `manifest.json`, stored for blobs) into `Blob` parts, checks the limits again before every entry, and only then
 *    hands the archive to `bridge.saveFile`.
 *
 * A cancelled or failed export saves nothing. Docs that cannot be read back (undecodable, newer schema, unsafe id,
 * over 64 MiB) and blobs that are missing or fail their SHA-256 are left out and listed in `manifest.omitted`.
 */

type YDoc = ScratchDoc['doc'];

/** Limits the export enforces (the importer's limits); lower values are a test seam. */
export interface BackupExportLimits {
  readonly maxTotalBytes: number;
  readonly maxEntries: number;
  readonly maxManifestBytes: number;
  readonly maxDocBytes: number;
}

export interface WriteNenBackupOptions extends BackupRunOptions {
  readonly limits?: Partial<BackupExportLimits>;
}

export const DEFAULT_BACKUP_EXPORT_LIMITS: BackupExportLimits = {
  maxTotalBytes: MAX_BACKUP_TOTAL_BYTES,
  maxEntries: MAX_ARCHIVE_ENTRIES,
  maxManifestBytes: MAX_BACKUP_MANIFEST_BYTES,
  maxDocBytes: MAX_BACKUP_DOC_BYTES,
};

const LABEL = 'backup.export';
const DEFLATE_PIECE_BYTES = 64 * 1024;
const STORED_PIECE_BYTES = 4 * 1024 * 1024;
const FOLD_BYTES = 16 * 1024 * 1024;
const YIELD_BYTES = 2 * 1024 * 1024;
const YIELD_PAGES = 16;
const LOCAL_HEADER_BYTES = 30;
const DATA_DESCRIPTOR_BYTES = 16;
const CENTRAL_HEADER_BYTES = 46;
const END_RECORD_BYTES = 22;
const MIN_ZIP_TIME = Date.UTC(1980, 0, 2);
const MAX_ZIP_TIME = Date.UTC(2099, 11, 30);
const MAX_MANIFEST_ROUNDS = 8;
const MAX_MIME_LENGTH = 255;
const SHA_PLACEHOLDER = '0'.repeat(64);
const FALLBACK_MIME = 'application/octet-stream';

const encoder = new TextEncoder();

function utf8Length(text: string): number {
  return encoder.encode(text).byteLength;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new DOMException('The backup was cancelled.', 'AbortError');
  }
}

/** Worst-case deflate output for `size` input bytes (stored blocks add 5 bytes per 64 KiB). */
function deflateBound(size: number): number {
  return size + (size >>> 10) + 64;
}

/** Local header, data descriptor and central-directory record of one entry with an ASCII name. */
function entryOverhead(name: string): number {
  return LOCAL_HEADER_BYTES + DATA_DESCRIPTOR_BYTES + CENTRAL_HEADER_BYTES + 2 * utf8Length(name);
}

function docEntryName(docId: DocId): string {
  return `docs/${docId}.ybin`;
}

function blobEntryName(sha256: string): string {
  return `blobs/${sha256}`;
}

function mimeOf(blob: Blob): string {
  return blob.type !== '' && blob.type.length <= MAX_MIME_LENGTH ? blob.type : FALLBACK_MIME;
}

function manifestDocBytes(docId: DocId, bytes: number): number {
  return utf8Length(JSON.stringify({ docId, sha256: SHA_PLACEHOLDER, bytes })) + 1;
}

function manifestBlobBytes(sha256: string, mime: string, bytes: number): number {
  return utf8Length(JSON.stringify({ sha256, mime, bytes })) + 1;
}

function manifestOmittedBytes(entry: BackupOmittedEntry): number {
  return utf8Length(JSON.stringify(entry)) + 1;
}

/** `NotEnoughNotes-Backup-<yyyy-mm-dd>.nenbackup`, in the device's local date. */
export function backupFileName(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `NotEnoughNotes-Backup-${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}.nenbackup`;
}

function buildManifest(
  appVersion: string,
  exportedAt: number,
  docs: readonly BackupManifestDoc[],
  blobs: readonly BackupManifestBlob[],
  totalBytes: number,
  omitted: readonly BackupOmittedEntry[],
): NenBackupManifest {
  return {
    format: 'nenbackup',
    version: 1,
    appVersion,
    exportedAt,
    docs,
    blobs,
    totalBytes,
    omitted,
  };
}

/**
 * Counts entries, uncompressed bytes and the manifest's size, and throws `BackupExportError` as soon as one more
 * entry would break a limit. `archive` is the archive's size so far, this entry included (worst case for deflated
 * entries); the manifest entry and the end record are added on top.
 */
class Budget {
  entries = 0;
  payload = 0;
  manifest: number;

  constructor(
    private readonly limits: BackupExportLimits,
    baseManifest: number,
  ) {
    this.manifest = baseManifest;
  }

  admit(payload: number, manifest: number, archive: number): void {
    const entries = this.entries + 2;
    const manifestBytes = this.manifest + manifest;
    if (entries > this.limits.maxEntries || manifestBytes > this.limits.maxManifestBytes) {
      throw new BackupExportError(
        'tooManyEntries',
        this.payload + payload + manifestBytes,
        entries,
      );
    }
    const total = this.payload + payload + manifestBytes;
    const archiveTotal =
      archive + entryOverhead(MANIFEST_NAME) + deflateBound(manifestBytes) + END_RECORD_BYTES;
    if (total > this.limits.maxTotalBytes || archiveTotal > this.limits.maxTotalBytes) {
      throw new BackupExportError('tooLarge', Math.max(total, archiveTotal), entries);
    }
    this.entries += 1;
    this.payload += payload;
    this.manifest = manifestBytes;
  }

  omit(manifest: number): void {
    this.manifest += manifest;
    if (this.manifest > this.limits.maxManifestBytes) {
      throw new BackupExportError('tooManyEntries', this.payload + this.manifest, this.entries + 1);
    }
  }
}

/** What each pass does with the library's docs and blobs. */
interface ExportVisitor {
  doc(docId: DocId, state: Uint8Array): Promise<void>;
  /** A blob the docs reference; called once per notebook that references it. */
  blob(sha256: string): Promise<void>;
  omit(entry: BackupOmittedEntry): void;
  pause(): Promise<void>;
}

type ReadDoc =
  | { readonly kind: 'doc'; readonly state: Uint8Array; readonly doc: YDoc }
  | { readonly kind: 'empty'; readonly state: Uint8Array }
  | { readonly kind: 'omit' };

/** A doc's current state, decoded; `omit` when it is too big or would not decode on import. */
async function readDoc(docStore: DocStore, docId: DocId, maxDocBytes: number): Promise<ReadDoc> {
  const state = await docStore.exportState(docId);
  if (state.byteLength > maxDocBytes) return { kind: 'omit' };
  let scratch: ScratchDoc;
  try {
    scratch = decodeScratchDoc(docId, state);
  } catch (error) {
    if (error instanceof ScratchDocError) return { kind: 'omit' };
    throw error;
  }
  if (scratch.empty) {
    scratch.doc.destroy();
    return { kind: 'empty', state };
  }
  return { kind: 'doc', state, doc: scratch.doc };
}

/** Visits one notebook: its `nb:` doc, every kept page that has content, then the blobs they reference. */
async function walkNotebook(
  deps: WriteNenBackupDeps,
  limits: BackupExportLimits,
  visitor: ExportVisitor,
  notebookId: string,
): Promise<boolean> {
  const nbDocId = notebookDocId(notebookId);
  if (!isSafeDocId(nbDocId)) {
    visitor.omit({ kind: 'doc', docId: nbDocId, reason: 'error' });
    return false;
  }
  const nb = await readDoc(deps.docStore, nbDocId, limits.maxDocBytes);
  if (nb.kind !== 'doc') {
    visitor.omit({
      kind: 'doc',
      docId: nbDocId,
      reason: nb.kind === 'empty' ? 'missing' : 'error',
    });
    return false;
  }
  let pageIds: string[];
  const blobs = new Set<string>();
  try {
    pageIds = listKeptPageIds(nb.doc, deps.model);
    for (const sha of collectNotebookBlobHashes(nb.doc, [], deps.model)) blobs.add(sha);
  } finally {
    nb.doc.destroy();
  }
  await visitor.doc(nbDocId, nb.state);

  let sincePause = 0;
  for (const pageId of pageIds) {
    const pgDocId = pageDocId(pageId);
    if (!isSafeDocId(pgDocId)) {
      visitor.omit({ kind: 'doc', docId: pgDocId, reason: 'error' });
      continue;
    }
    const page = await readDoc(deps.docStore, pgDocId, limits.maxDocBytes);
    if (page.kind === 'omit') {
      visitor.omit({ kind: 'doc', docId: pgDocId, reason: 'error' });
      continue;
    }
    if (page.kind === 'doc') {
      try {
        for (const sha of collectPageBlobHashes(page.doc)) blobs.add(sha);
      } finally {
        page.doc.destroy();
      }
      await visitor.doc(pgDocId, page.state);
    }
    sincePause += 1;
    if (sincePause >= YIELD_PAGES) {
      sincePause = 0;
      await visitor.pause();
    }
  }
  for (const sha of [...blobs].sort()) {
    await visitor.blob(sha);
  }
  return true;
}

/**
 * Visits the whole library: `lib`, `prefs` (left out when it would not decode on import), then every notebook that
 * is not purged (trashed ones included; their trash state lives in `lib`). Returns the notebooks visited.
 */
async function walkLibrary(
  deps: WriteNenBackupDeps,
  limits: BackupExportLimits,
  visitor: ExportVisitor,
  onNotebook: (done: number, total: number) => void,
): Promise<number> {
  const libState = await deps.docStore.exportState('lib');
  if (libState.byteLength > limits.maxDocBytes) {
    throw new BackupExportError('tooLarge', libState.byteLength, 1);
  }
  const lib = decodeScratchDoc('lib', libState);
  try {
    await visitor.doc('lib', libState);
    const prefs = await readDoc(deps.docStore, 'prefs', limits.maxDocBytes);
    if (prefs.kind === 'omit') {
      visitor.omit({ kind: 'doc', docId: 'prefs', reason: 'error' });
    } else {
      if (prefs.kind === 'doc') prefs.doc.destroy();
      // An empty `prefs` is exported too: the importer decodes it and never writes it.
      await visitor.doc('prefs', prefs.state);
    }
    const entries = libraryOf(lib.doc, deps.model).notebooks.list({ includeTrashed: true });
    let done = 0;
    let written = 0;
    onNotebook(done, entries.length);
    for (const entry of entries) {
      await visitor.pause();
      if (await walkNotebook(deps, limits, visitor, entry.id)) written += 1;
      done += 1;
      onNotebook(done, entries.length);
    }
    return written;
  } finally {
    lib.doc.destroy();
  }
}

function createPause(
  deps: WriteNenBackupDeps,
  signal: AbortSignal | undefined,
): () => Promise<void> {
  return async () => {
    throwIfAborted(signal);
    if (deps.scheduler !== undefined) {
      await deps.scheduler.enqueue(
        {
          lane: 'compaction',
          label: LABEL,
          run(): boolean {
            return false;
          },
        },
        signal,
      );
    } else {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }
    throwIfAborted(signal);
  };
}

/** Pass 1: sizes only. Throws `BackupExportError` before anything is built. */
async function scanLibrary(
  deps: WriteNenBackupDeps,
  limits: BackupExportLimits,
  baseManifest: number,
  pause: () => Promise<void>,
  onProgress: BackupRunOptions['onProgress'],
): Promise<void> {
  const budget = new Budget(limits, baseManifest);
  const seenBlobs = new Set<string>();
  let archive = 0;
  const visitor: ExportVisitor = {
    doc(docId, state): Promise<void> {
      archive += entryOverhead(docEntryName(docId)) + deflateBound(state.byteLength);
      budget.admit(state.byteLength, manifestDocBytes(docId, state.byteLength), archive);
      return Promise.resolve();
    },
    async blob(sha256): Promise<void> {
      if (seenBlobs.has(sha256)) return;
      seenBlobs.add(sha256);
      const blob = await deps.blobStore.get(sha256);
      if (blob === null) {
        budget.omit(manifestOmittedBytes({ kind: 'blob', sha256, reason: 'missing' }));
        return;
      }
      archive += entryOverhead(blobEntryName(sha256)) + blob.size;
      budget.admit(blob.size, manifestBlobBytes(sha256, mimeOf(blob), blob.size), archive);
    },
    omit(entry): void {
      budget.omit(manifestOmittedBytes(entry));
    },
    pause,
  };
  await walkLibrary(deps, limits, visitor, (done, total) => {
    onProgress?.({ phase: 'scan', done, total });
  });
}

/** Streams entries into an `fflate` `Zip` and collects its output in `Blob` parts. */
class ArchiveSink {
  readonly zip: Zip;
  bytes = 0;
  ended = false;
  private parts: Blob[] = [];
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;
  private failure: { readonly error: unknown } | null = null;
  private sinceYield = 0;

  constructor(
    private readonly mtime: number,
    private readonly pause: () => Promise<void>,
  ) {
    this.zip = new Zip((error, chunk, final) => {
      if (error !== null) {
        this.failure ??= { error };
        return;
      }
      this.pending.push(chunk);
      this.pendingBytes += chunk.byteLength;
      this.bytes += chunk.byteLength;
      if (final) this.ended = true;
    });
  }

  private check(): void {
    if (this.failure !== null) throw this.failure.error;
  }

  /** Copies pending chunks into one `Blob`, which also drops views on large source buffers. */
  fold(): void {
    if (this.pending.length === 0) return;
    this.parts.push(new Blob(this.pending as BlobPart[]));
    this.pending = [];
    this.pendingBytes = 0;
  }

  private async progress(bytes: number): Promise<void> {
    if (this.pendingBytes >= FOLD_BYTES) this.fold();
    this.sinceYield += bytes;
    if (this.sinceYield >= YIELD_BYTES) {
      this.sinceYield = 0;
      await this.pause();
    }
  }

  async addDeflated(name: string, bytes: Uint8Array): Promise<void> {
    const entry = new ZipDeflate(name, { level: 6 });
    entry.mtime = this.mtime;
    this.zip.add(entry);
    this.check();
    if (bytes.byteLength === 0) {
      entry.push(new Uint8Array(0), true);
      this.check();
      return;
    }
    for (let at = 0; at < bytes.byteLength; at += DEFLATE_PIECE_BYTES) {
      const end = Math.min(at + DEFLATE_PIECE_BYTES, bytes.byteLength);
      entry.push(bytes.subarray(at, end), end === bytes.byteLength);
      this.check();
      await this.progress(end - at);
    }
  }

  async addStored(name: string, data: Uint8Array | Blob): Promise<void> {
    const entry = new ZipPassThrough(name);
    entry.mtime = this.mtime;
    this.zip.add(entry);
    this.check();
    const size = data instanceof Uint8Array ? data.byteLength : data.size;
    if (size === 0) {
      entry.push(new Uint8Array(0), true);
      this.check();
      return;
    }
    for (let at = 0; at < size; at += STORED_PIECE_BYTES) {
      const end = Math.min(at + STORED_PIECE_BYTES, size);
      const piece =
        data instanceof Uint8Array
          ? data.subarray(at, end)
          : new Uint8Array(await data.slice(at, end).arrayBuffer());
      if (piece.byteLength !== end - at) throw new Error(`${name} changed while it was read.`);
      entry.push(piece, end === size);
      this.check();
      await this.progress(end - at);
    }
    // The chunks are views on the blob's buffer: copy them out so it can be freed.
    this.fold();
  }

  finish(): Blob {
    this.zip.end();
    this.check();
    if (!this.ended) throw new Error('The backup archive did not finish.');
    this.fold();
    return new Blob(this.parts, { type: 'application/zip' });
  }

  terminate(): void {
    this.zip.terminate();
    this.parts = [];
    this.pending = [];
    this.pendingBytes = 0;
  }
}

interface PackResult {
  readonly archive: Blob;
  readonly notebooks: number;
  readonly entries: number;
  readonly totalBytes: number;
  readonly omitted: readonly BackupOmittedEntry[];
}

/** Pass 2: builds the archive, checking the limits before every entry. */
async function packLibrary(
  deps: WriteNenBackupDeps,
  limits: BackupExportLimits,
  baseManifest: number,
  exportedAt: number,
  pause: () => Promise<void>,
  onProgress: BackupRunOptions['onProgress'],
): Promise<PackResult> {
  const budget = new Budget(limits, baseManifest);
  const sink = new ArchiveSink(Math.min(Math.max(exportedAt, MIN_ZIP_TIME), MAX_ZIP_TIME), pause);
  const docs: BackupManifestDoc[] = [];
  const blobs: BackupManifestBlob[] = [];
  const omitted: BackupOmittedEntry[] = [];
  const doneBlobs = new Set<string>();
  const omit = (entry: BackupOmittedEntry): void => {
    budget.omit(manifestOmittedBytes(entry));
    omitted.push(entry);
  };

  const visitor: ExportVisitor = {
    async doc(docId, state): Promise<void> {
      const name = docEntryName(docId);
      budget.admit(
        state.byteLength,
        manifestDocBytes(docId, state.byteLength),
        sink.bytes + entryOverhead(name) + deflateBound(state.byteLength),
      );
      docs.push({ docId, sha256: await sha256Hex(state), bytes: state.byteLength });
      await sink.addDeflated(name, state);
    },
    async blob(sha256): Promise<void> {
      if (doneBlobs.has(sha256)) return;
      doneBlobs.add(sha256);
      const blob = await deps.blobStore.get(sha256);
      if (blob === null) {
        omit({ kind: 'blob', sha256, reason: 'missing' });
        return;
      }
      let data: Uint8Array | Blob = blob;
      if (blob.size <= SHA256_STREAM_THRESHOLD) {
        data = new Uint8Array(await blob.arrayBuffer());
        if (data.byteLength !== blob.size || (await sha256Hex(data)) !== sha256) {
          omit({ kind: 'blob', sha256, reason: 'error' });
          return;
        }
      } else if ((await sha256Hex(blob)) !== sha256) {
        omit({ kind: 'blob', sha256, reason: 'error' });
        return;
      }
      const name = blobEntryName(sha256);
      const mime = mimeOf(blob);
      budget.admit(
        blob.size,
        manifestBlobBytes(sha256, mime, blob.size),
        sink.bytes + entryOverhead(name) + blob.size,
      );
      blobs.push({ sha256, mime, bytes: blob.size });
      await sink.addStored(name, data);
    },
    omit,
    pause,
  };

  try {
    const notebooks = await walkLibrary(deps, limits, visitor, (done, total) => {
      onProgress?.({ phase: 'pack', done, total });
    });

    // `totalBytes` counts `manifest.json` itself, so iterate until its own size stops changing.
    let totalBytes = budget.payload + budget.manifest;
    let manifestBytes: Uint8Array | null = null;
    for (let round = 0; round < MAX_MANIFEST_ROUNDS; round++) {
      const bytes = encoder.encode(
        JSON.stringify(
          buildManifest(deps.appVersion, exportedAt, docs, blobs, totalBytes, omitted),
        ),
      );
      const next = budget.payload + bytes.byteLength;
      if (next === totalBytes) {
        manifestBytes = bytes;
        break;
      }
      totalBytes = next;
    }
    if (manifestBytes === null) throw new Error('The backup manifest size did not settle.');
    const entries = docs.length + blobs.length + 1;
    if (manifestBytes.byteLength > limits.maxManifestBytes || entries > limits.maxEntries) {
      throw new BackupExportError('tooManyEntries', totalBytes, entries);
    }
    if (totalBytes > limits.maxTotalBytes) {
      throw new BackupExportError('tooLarge', totalBytes, entries);
    }
    await sink.addDeflated(MANIFEST_NAME, manifestBytes);
    const archive = sink.finish();
    if (archive.size > limits.maxTotalBytes) {
      throw new BackupExportError('tooLarge', archive.size, entries);
    }
    return { archive, notebooks, entries, totalBytes, omitted };
  } catch (error) {
    sink.terminate();
    throw error;
  }
}

function baseManifestBytes(appVersion: string, exportedAt: number): number {
  // The real `totalBytes` has at most as many digits as the largest safe integer.
  return utf8Length(
    JSON.stringify(buildManifest(appVersion, exportedAt, [], [], Number.MAX_SAFE_INTEGER, [])),
  );
}

/**
 * Exports the whole library to a `.nenbackup` archive and saves it through `bridge.saveFile` (B11v Deliverable 3).
 * Throws `BackupExportError` when the library is over a limit (nothing is built or saved), and the signal's reason
 * (an `AbortError`) when cancelled (nothing is saved).
 */
export async function writeNenBackup(
  deps: WriteNenBackupDeps,
  options: WriteNenBackupOptions = {},
): Promise<WriteNenBackupResult> {
  const { signal, onProgress } = options;
  const limits: BackupExportLimits = { ...DEFAULT_BACKUP_EXPORT_LIMITS, ...options.limits };
  const blocker: BackupIdleBlocker = {
    id: 'backup',
    isBusy: () => true,
    subscribe: () => () => undefined,
  };
  const release = deps.idle?.registerBlocker(blocker);
  try {
    throwIfAborted(signal);
    const exportedAt = (deps.now ?? Date.now)();
    const pause = createPause(deps, signal);
    const baseManifest = baseManifestBytes(deps.appVersion, exportedAt);
    await scanLibrary(deps, limits, baseManifest, pause, onProgress);
    const packed = await packLibrary(deps, limits, baseManifest, exportedAt, pause, onProgress);
    throwIfAborted(signal);
    const filename = backupFileName(exportedAt);
    onProgress?.({ phase: 'save', done: packed.notebooks, total: packed.notebooks });
    await deps.bridge.saveFile(packed.archive, filename);
    return {
      filename,
      bytes: packed.archive.size,
      notebooks: packed.notebooks,
      entries: packed.entries,
      totalBytes: packed.totalBytes,
      omitted: packed.omitted,
    };
  } finally {
    release?.();
  }
}
