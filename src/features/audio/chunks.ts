import { AUDIO_ORIGIN, type NotebookAccessor, type RecordingSegment } from '@/model';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import { CHUNK_TIMESLICE_MS } from './constants';

export type RecChunkKey = [string, number, number];

export interface RecChunkRow {
  readonly notebookId: string;
  readonly mime: string;
  readonly startMs: number;
  readonly durationMs: number;
  readonly createdAtMs: number;
  readonly data: Blob | Uint8Array;
  readonly peaks?: Uint8Array | undefined;
}

export interface NormalizedRecChunk {
  readonly key: RecChunkKey;
  readonly notebookId: string;
  readonly mime: string;
  readonly startMs: number;
  readonly durationMs: number;
  readonly createdAtMs: number;
  readonly data: Blob | Uint8Array;
  readonly peaks?: Uint8Array | undefined;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDataCloneFailure(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'DataCloneError') {
    return true;
  }
  if (err instanceof Error && /DataClone|Blob|structured clone/i.test(err.message)) {
    return true;
  }
  return false;
}

const QUOTA_BAILOUT_NAME = 'NenAudioQuotaBailoutError';
const RETRY_BAILOUT_NAME = 'NenAudioRetryBailoutError';

function isErrorNamed(err: unknown, target: string): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { readonly name?: unknown }).name === target
  );
}

async function putRecChunkBounded(
  store: LocalStore,
  key: RecChunkKey,
  row: RecChunkRow,
): Promise<void> {
  let quotaSeen = false;
  let attempts = 0;
  try {
    await store.tx(
      ['recChunks'],
      'readwrite',
      async (tx) => {
        attempts += 1;
        if (quotaSeen && attempts > 1) {
          const bail = new Error('Storage quota exceeded');
          bail.name = QUOTA_BAILOUT_NAME;
          throw bail;
        }
        if (attempts > 2) {
          const bail = new Error('Audio chunk write stalled');
          bail.name = RETRY_BAILOUT_NAME;
          throw bail;
        }
        try {
          await tx.objectStore('recChunks').put(row, key);
        } catch (err) {
          if (
            isErrorNamed(err, 'QuotaExceededError') ||
            isErrorNamed(tx.error, 'QuotaExceededError')
          ) {
            quotaSeen = true;
          }
          throw err;
        }
      },
      { durability: 'strict' },
    );
  } catch (err) {
    if (isErrorNamed(err, QUOTA_BAILOUT_NAME)) {
      const quotaErr = new Error('Storage quota exceeded', { cause: err });
      quotaErr.name = 'QuotaExceededError';
      throw quotaErr;
    }
    if (isErrorNamed(err, RETRY_BAILOUT_NAME)) {
      throw new Error('Audio chunk write failed', { cause: err });
    }
    throw err;
  }
}

/**
 * Appends a single `1 s` chunk row to `recChunks` (`[recordingId, segmentIndex, chunkIndex]`, strict durability).
 * Automatically falls back to `Uint8Array` if the IndexedDB engine rejects `Blob` structured cloning (WinCairo WebKit),
 * and bounds `LocalStore`'s unbounded `QuotaExceededError` loop after disposable-store eviction so `recorder.ts`
 * can surface the non-blocking M1 warning and seal the stored prefix cleanly on Stop.
 */
export async function writeRecChunk(
  store: LocalStore,
  key: RecChunkKey,
  row: RecChunkRow,
  forceUint8Fallback = false,
): Promise<void> {
  if (!forceUint8Fallback && row.data instanceof Blob) {
    try {
      await putRecChunkBounded(store, key, row);
      return;
    } catch (err) {
      if (!isDataCloneFailure(err)) {
        throw err;
      }
    }
  }

  const bytes =
    row.data instanceof Uint8Array ? row.data : new Uint8Array(await row.data.arrayBuffer());
  const fallbackRow: RecChunkRow = {
    ...row,
    data: bytes,
  };
  await putRecChunkBounded(store, key, fallbackRow);
}

export function normalizeRecChunk(
  key: RecChunkKey,
  raw: unknown,
  fallbackCreatedAtMs: number,
): NormalizedRecChunk | null {
  const [, , chunkIndex] = key;
  if (raw instanceof Blob) {
    return {
      key,
      notebookId: '',
      mime: raw.type || 'audio/webm',
      startMs: 0,
      durationMs: (chunkIndex + 1) * CHUNK_TIMESLICE_MS,
      createdAtMs: fallbackCreatedAtMs,
      data: raw,
    };
  }
  if (raw instanceof Uint8Array) {
    return {
      key,
      notebookId: '',
      mime: 'audio/webm',
      startMs: 0,
      durationMs: (chunkIndex + 1) * CHUNK_TIMESLICE_MS,
      createdAtMs: fallbackCreatedAtMs,
      data: raw,
    };
  }
  if (isPlainRecord(raw)) {
    const data = raw.data;
    if (!(data instanceof Blob) && !(data instanceof Uint8Array)) {
      return null;
    }
    const mime =
      typeof raw.mime === 'string' && raw.mime.length > 0
        ? raw.mime
        : data instanceof Blob && data.type
          ? data.type
          : 'audio/webm';
    const notebookId = typeof raw.notebookId === 'string' ? raw.notebookId : '';
    const startMs =
      typeof raw.startMs === 'number' && Number.isFinite(raw.startMs) && raw.startMs >= 0
        ? raw.startMs
        : 0;
    const durationMs =
      typeof raw.durationMs === 'number' && Number.isFinite(raw.durationMs) && raw.durationMs >= 0
        ? raw.durationMs
        : (chunkIndex + 1) * CHUNK_TIMESLICE_MS;
    const createdAtMs =
      typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs)
        ? raw.createdAtMs
        : fallbackCreatedAtMs;
    const peaks = raw.peaks instanceof Uint8Array ? new Uint8Array(raw.peaks) : undefined;
    return {
      key,
      notebookId,
      mime,
      startMs,
      durationMs,
      createdAtMs,
      data,
      ...(peaks !== undefined ? { peaks } : {}),
    };
  }
  return null;
}

/** Reads all chunk rows for `(recordingId, segmentIndex)` sorted by `chunkIndex`. */
export async function readSegmentChunks(
  store: LocalStore,
  recordingId: string,
  segmentIndex: number,
  fallbackCreatedAtMs = 0,
): Promise<NormalizedRecChunk[]> {
  const range = IDBKeyRange.bound(
    [recordingId, segmentIndex, 0],
    [recordingId, segmentIndex, Number.MAX_SAFE_INTEGER],
  );
  return store.tx(['recChunks'], 'readonly', async (tx) => {
    const os = tx.objectStore('recChunks');
    const out: NormalizedRecChunk[] = [];
    let cursor = await os.openCursor(range);
    while (cursor !== null) {
      const k = cursor.key;
      if (
        Array.isArray(k) &&
        typeof k[0] === 'string' &&
        typeof k[1] === 'number' &&
        typeof k[2] === 'number'
      ) {
        const parsed = normalizeRecChunk([k[0], k[1], k[2]], cursor.value, fallbackCreatedAtMs);
        if (parsed !== null) {
          out.push(parsed);
        }
      }
      cursor = await cursor.continue();
    }
    out.sort((a, b) => a.key[2] - b.key[2]);
    return out;
  });
}

/** Reads every row in `recChunks` (used once per boot during orphan recovery). */
export async function readAllRecChunks(
  store: LocalStore,
  fallbackCreatedAtMs = 0,
): Promise<NormalizedRecChunk[]> {
  return store.tx(['recChunks'], 'readonly', async (tx) => {
    const os = tx.objectStore('recChunks');
    const out: NormalizedRecChunk[] = [];
    let cursor = await os.openCursor();
    while (cursor !== null) {
      const k = cursor.key;
      if (
        Array.isArray(k) &&
        typeof k[0] === 'string' &&
        typeof k[1] === 'number' &&
        typeof k[2] === 'number'
      ) {
        const parsed = normalizeRecChunk([k[0], k[1], k[2]], cursor.value, fallbackCreatedAtMs);
        if (parsed !== null) {
          out.push(parsed);
        }
      }
      cursor = await cursor.continue();
    }
    out.sort((a, b) => {
      if (a.key[0] !== b.key[0]) return a.key[0] < b.key[0] ? -1 : 1;
      if (a.key[1] !== b.key[1]) return a.key[1] - b.key[1];
      return a.key[2] - b.key[2];
    });
    return out;
  });
}

/** Deletes all `recChunks` rows for `(recordingId, segmentIndex)`. */
export async function deleteSegmentChunks(
  store: LocalStore,
  recordingId: string,
  segmentIndex: number,
): Promise<void> {
  const range = IDBKeyRange.bound(
    [recordingId, segmentIndex, 0],
    [recordingId, segmentIndex, Number.MAX_SAFE_INTEGER],
  );
  await store.tx(
    ['recChunks'],
    'readwrite',
    async (tx) => {
      await tx.objectStore('recChunks').delete(range);
    },
    { durability: 'strict' },
  );
}

// -------------------------------------------------------------------------------------------------
// In-house EBML / WebM Duration patcher (zero external dependencies, ADR-0005 §8, B8 §2)
// Chromium's MediaRecorder emits WebM files with an unknown-size Segment and no Info Duration
// element, causing `audio.duration === Infinity` and broken seeking on some players unless patched.
// -------------------------------------------------------------------------------------------------

interface EbmlHeader {
  readonly id: number;
  readonly idLen: number;
  readonly dataSize: number | null; // null = unknown size (all 1s VINT)
  readonly sizeLen: number;
  readonly headerLen: number;
}

function readEbmlId(bytes: Uint8Array, offset: number): { id: number; len: number } | null {
  const first = bytes[offset];
  if (first === undefined || first === 0) return null;
  let len = 1;
  let mask = 0x80;
  while (len <= 4 && (first & mask) === 0) {
    len += 1;
    mask >>= 1;
  }
  if (len > 4 || offset + len > bytes.byteLength) return null;
  let id = 0;
  for (let i = 0; i < len; i++) {
    id = id * 256 + (bytes[offset + i] ?? 0);
  }
  return { id, len };
}

function readEbmlSize(
  bytes: Uint8Array,
  offset: number,
): { size: number | null; len: number } | null {
  const first = bytes[offset];
  if (first === undefined || first === 0) return null;
  let len = 1;
  let mask = 0x80;
  while (len <= 8 && (first & mask) === 0) {
    len += 1;
    mask >>= 1;
  }
  if (len > 8 || offset + len > bytes.byteLength) return null;
  let value = first & (mask - 1);
  let allOnes = value === mask - 1;
  for (let i = 1; i < len; i++) {
    const b = bytes[offset + i] ?? 0;
    if (b !== 0xff) allOnes = false;
    value = value * 256 + b;
  }
  return { size: allOnes ? null : value, len };
}

function readEbmlElement(bytes: Uint8Array, offset: number): EbmlHeader | null {
  const idPart = readEbmlId(bytes, offset);
  if (idPart === null) return null;
  const sizePart = readEbmlSize(bytes, offset + idPart.len);
  if (sizePart === null) return null;
  return {
    id: idPart.id,
    idLen: idPart.len,
    dataSize: sizePart.size,
    sizeLen: sizePart.len,
    headerLen: idPart.len + sizePart.len,
  };
}

function readEbmlUint(bytes: Uint8Array, offset: number, len: number): number {
  let v = 0;
  for (let i = 0; i < len; i++) {
    v = v * 256 + (bytes[offset + i] ?? 0);
  }
  return v;
}

function encode8ByteVintSize(size: number): Uint8Array {
  const out = new Uint8Array(8);
  out[0] = 0x01;
  let rem = Math.max(0, Math.floor(size));
  for (let i = 7; i >= 1; i--) {
    out[i] = rem & 0xff;
    rem = Math.floor(rem / 256);
  }
  return out;
}

function encodeDurationElement(durationUnits: number): Uint8Array {
  // Element ID 0x4489 (Duration), VINT size 0x88 (8 bytes), IEEE-754 float64 big-endian
  const buf = new Uint8Array(11);
  buf[0] = 0x44;
  buf[1] = 0x89;
  buf[2] = 0x88;
  const view = new DataView(buf.buffer);
  view.setFloat64(3, durationUnits, false);
  return buf;
}

/**
 * Total, non-throwing EBML WebM `Duration` (`0x4489`) patcher.
 * Returns original `bytes` unchanged if the buffer is not a valid EBML/WebM container or `durationMs <= 0`.
 */
export function patchWebmDuration(bytes: Uint8Array, durationMs: number): Uint8Array {
  if (
    !Number.isFinite(durationMs) ||
    durationMs <= 0 ||
    bytes.byteLength < 16 ||
    bytes[0] !== 0x1a ||
    bytes[1] !== 0x45 ||
    bytes[2] !== 0xdf ||
    bytes[3] !== 0xa3
  ) {
    return bytes;
  }

  const ebml = readEbmlElement(bytes, 0);
  if (ebml?.dataSize === null || ebml === null) return bytes;
  const segOffset = ebml.headerLen + ebml.dataSize;
  if (segOffset >= bytes.byteLength) return bytes;

  const seg = readEbmlElement(bytes, segOffset);
  if (seg?.id !== 0x18538067) return bytes;

  const segDataStart = segOffset + seg.headerLen;
  const segDataEnd =
    seg.dataSize !== null
      ? Math.min(bytes.byteLength, segDataStart + seg.dataSize)
      : bytes.byteLength;

  // Scan top-level Segment children (up to first Cluster 0x1F43B675) to find Info (0x1549A966).
  let pos = segDataStart;
  while (pos < segDataEnd) {
    const el = readEbmlElement(bytes, pos);
    if (el === null) return bytes;
    if (el.id === 0x1f43b675) {
      // Hit first Cluster without finding Info
      return bytes;
    }
    if (el.dataSize === null) return bytes;
    const childStart = pos + el.headerLen;
    const childEnd = childStart + el.dataSize;
    if (childEnd > segDataEnd) return bytes;

    if (el.id === 0x1549a966) {
      // Found Info! Scan Info children for TimestampScale (0x2AD7B1, default 1_000_000 ns) and Duration (0x4489).
      let timestampScaleNs = 1_000_000;
      let durationPos = -1;
      let durationHeader: EbmlHeader | null = null;
      let iPos = childStart;
      while (iPos < childEnd) {
        const sub = readEbmlElement(bytes, iPos);
        if (sub?.dataSize === null || sub === null) return bytes;
        const subData = iPos + sub.headerLen;
        if (subData + sub.dataSize > childEnd) return bytes;
        if (sub.id === 0x2ad7b1 && sub.dataSize >= 1 && sub.dataSize <= 8) {
          const parsedScale = readEbmlUint(bytes, subData, sub.dataSize);
          if (parsedScale > 0) timestampScaleNs = parsedScale;
        } else if (sub.id === 0x4489 && (sub.dataSize === 4 || sub.dataSize === 8)) {
          durationPos = iPos;
          durationHeader = sub;
        }
        iPos = subData + sub.dataSize;
      }

      const durationUnits = (durationMs * 1_000_000) / timestampScaleNs;

      // Case 1: Duration element already exists in Info -> overwrite float in place!
      if (durationPos >= 0 && durationHeader !== null) {
        const copy = new Uint8Array(bytes);
        const view = new DataView(copy.buffer);
        const valOffset = durationPos + durationHeader.headerLen;
        if (durationHeader.dataSize === 8) {
          view.setFloat64(valOffset, durationUnits, false);
        } else {
          view.setFloat32(valOffset, durationUnits, false);
        }
        return copy;
      }

      // Case 2: Insert 11-byte Duration element at the end of Info and update Info's VINT size (8-byte VINT).
      const durationElem = encodeDurationElement(durationUnits);
      const newInfoDataSize = el.dataSize + durationElem.byteLength;
      const newInfoSizeBytes = encode8ByteVintSize(newInfoDataSize);
      const infoHeaderGrowth = 8 - el.sizeLen;
      const totalAdded = infoHeaderGrowth + durationElem.byteLength;

      // Re-encode Segment header with 8-byte VINT size if finite, or preserve unknown size (0x01FF..FF).
      const segSizeBytes =
        seg.dataSize !== null
          ? encode8ByteVintSize(seg.dataSize + totalAdded)
          : new Uint8Array([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
      const segHeaderGrowth = 8 - seg.sizeLen;

      const out = new Uint8Array(bytes.byteLength + totalAdded + segHeaderGrowth);
      let w = 0;

      // 1. Everything up to Segment size field (EBML header + Segment ID)
      const upToSegSize = segOffset + seg.idLen;
      out.set(bytes.subarray(0, upToSegSize), w);
      w += upToSegSize;

      // 2. Updated Segment 8-byte size
      out.set(segSizeBytes, w);
      w += 8;

      // 3. Bytes between Segment header end and Info size field (including Info ID)
      const upToInfoSize = pos + el.idLen;
      out.set(bytes.subarray(segDataStart, upToInfoSize), w);
      w += upToInfoSize - segDataStart;

      // 4. Updated Info 8-byte size
      out.set(newInfoSizeBytes, w);
      w += 8;

      // 5. Existing Info payload + new Duration element
      out.set(bytes.subarray(childStart, childEnd), w);
      w += el.dataSize;
      out.set(durationElem, w);
      w += durationElem.byteLength;

      // 6. Remainder of Segment (Tracks, Clusters, etc.)
      out.set(bytes.subarray(childEnd), w);
      return out;
    }

    pos = childEnd;
  }

  return bytes;
}

export async function joinChunksToBlob(
  chunks: readonly NormalizedRecChunk[],
  mime: string,
  durationMs: number,
): Promise<Blob> {
  const parts: BlobPart[] = chunks.map((c) =>
    c.data instanceof Uint8Array ? new Uint8Array(c.data) : c.data,
  );
  const rawBlob = new Blob(parts, { type: mime });
  if (mime.toLowerCase().startsWith('audio/webm') && durationMs > 0) {
    const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
    const patched = patchWebmDuration(rawBytes, durationMs);
    if (patched !== rawBytes) {
      return new Blob([new Uint8Array(patched)], { type: mime });
    }
  }
  return rawBlob;
}

export interface SealSegmentOptions {
  readonly store: LocalStore;
  readonly blobStore: BlobStore;
  readonly docStore: DocStore;
  readonly notebook: NotebookAccessor;
  readonly recordingId: string;
  readonly segmentIndex: number;
  readonly startMs: number;
  readonly durationMs: number;
  readonly mime: string;
  readonly peaks?: Uint8Array | undefined;
  readonly chunks?: readonly NormalizedRecChunk[] | undefined;
  readonly afterBlobPut?: (() => void) | undefined;
  /**
   * Overrides which existing segment counts as "this same segment" for M2 idempotence. The default
   * is the same content hash AND the same rounded `startMs`. Boot recovery passes its own matcher
   * when `startMs` was derived rather than stored. `index` is the position in `segments`.
   */
  readonly isSameSegment?:
    ((existing: RecordingSegment, index: number, sha256: string) => boolean) | undefined;
}

export interface SealedSegmentResult {
  readonly sha256: string;
  readonly bytes: number;
  readonly durationMs: number;
  readonly alreadySealed?: boolean;
  /** Position in `segments` of the segment this seal appended or matched. */
  readonly segmentPosition?: number;
}

/**
 * Seals `[recordingId, segmentIndex, 0..N]` into `BlobStore` and `nb:<id>` following strict
 * invariants `D5` (`registerAsset` before `appendSegment`), `D6` (`AUDIO_ORIGIN`), `A12`
 * (`recChunks` rows deleted ONLY after `docStore.flush()` resolves; kept on any failure),
 * and `M2` idempotence (skips `appendSegment` if the same segment (content-addressed
 * `sha256` AND `startMs`; hash alone is not identity, T12a) already exists, while still flushing and deleting leftover `recChunks`).
 */
export async function sealSegmentFromChunks(
  opts: SealSegmentOptions,
): Promise<SealedSegmentResult | null> {
  const chunks =
    opts.chunks ?? (await readSegmentChunks(opts.store, opts.recordingId, opts.segmentIndex));
  if (chunks.length === 0) {
    return null;
  }

  const effectiveMime = opts.mime.length > 0 ? opts.mime : (chunks[0]?.mime ?? 'audio/webm');
  const lastChunk = chunks[chunks.length - 1];
  const effectiveDurationMs = Math.max(
    1,
    Math.round(
      opts.durationMs > 0 ? opts.durationMs : (lastChunk?.durationMs ?? CHUNK_TIMESLICE_MS),
    ),
  );
  const effectivePeaks = opts.peaks ?? lastChunk?.peaks;

  const segmentBlob = await joinChunksToBlob(chunks, effectiveMime, effectiveDurationMs);

  // Step 1 (D5): Commit content-addressed blob to `blobs` first
  const sha256 = await opts.blobStore.put(segmentBlob, effectiveMime);

  opts.afterBlobPut?.();

  const existingRec = opts.notebook.recordings.get(opts.recordingId);
  const sealStartMs = Math.max(0, Math.round(opts.startMs));
  // M2 identity is the segment (hash AND startMs), never the hash alone: two segments of one
  // recording can encode to identical bytes (T12a) and both must be kept.
  const isSame =
    opts.isSameSegment ?? ((s: RecordingSegment) => s.blob === sha256 && s.startMs === sealStartMs);
  const existingIdx = existingRec?.segments.findIndex((s, i) => isSame(s, i, sha256)) ?? -1;
  const existingSeg = existingIdx >= 0 ? (existingRec?.segments[existingIdx] ?? null) : null;

  // Index of a segment this seal appends, read in the same synchronous run as the push (before the
  // flush and delete awaits below) so a remote Yjs op landing during them cannot shift it (T13a n2).
  let appendedIdx = -1;
  if (existingSeg === null) {
    // Step 2 (D5, D6): Register asset in `nb:<id>` BEFORE appending segment reference, with AUDIO_ORIGIN
    opts.notebook.registerAsset(
      {
        sha256,
        kind: 'audio',
        mime: effectiveMime,
        bytes: segmentBlob.size,
      },
      AUDIO_ORIGIN,
    );

    // Step 3 (D5, D6): Append segment reference with AUDIO_ORIGIN
    opts.notebook.recordings.appendSegment(
      opts.recordingId,
      {
        blob: sha256,
        startMs: sealStartMs,
        durationMs: effectiveDurationMs,
        mime: effectiveMime,
        ...(effectivePeaks !== undefined && effectivePeaks.length > 0
          ? { peaks: effectivePeaks }
          : {}),
      },
      AUDIO_ORIGIN,
    );
    appendedIdx = Math.max(
      0,
      (opts.notebook.recordings.get(opts.recordingId)?.segments.length ?? 1) - 1,
    );
  }

  // Step 4 (A12): Await durable op-log commit BEFORE deleting `recChunks` rows
  await opts.docStore.flush();

  // Step 5 (A12, M2): Delete `recChunks` rows only after `flush()` resolved; if cleanup itself
  // fails (e.g. full disk), M2 idempotence prevents duplicate sealing on next recovery.
  try {
    await deleteSegmentChunks(opts.store, opts.recordingId, opts.segmentIndex);
  } catch {
    // Best-effort post-flush cleanup; segment is already durably committed.
  }

  const segmentPosition = existingSeg !== null ? existingIdx : appendedIdx;
  return {
    sha256,
    bytes: segmentBlob.size,
    durationMs: existingSeg?.durationMs ?? effectiveDurationMs,
    alreadySealed: existingSeg !== null,
    segmentPosition,
  };
}
