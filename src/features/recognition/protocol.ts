/**
 * The recognition worker protocol (B10 items 9 and 10): request and result shapes, the progress event and the error
 * strings that cross the boundary. Shared by the worker handler (`worker.ts`) and the main-thread runtime, so the
 * runtime chunk never pulls the worker's model code (and its `import('./ort')`) onto the main thread.
 */
import type { Rect } from '@/ink';
import type { DownloadFailure } from './models';

/** A stroke as the page holds it: its id and its codec record (`encodeStroke`, B1a). */
export interface StrokeBytes {
  readonly id: string;
  readonly bytes: Uint8Array;
}

/** A line of a page as `segment` returns it: stroke ids in reading order, page-pt bounds and the `lineHash` key. */
export interface SegmentedLine {
  readonly strokeIds: readonly string[];
  readonly bounds: Rect;
  readonly hash: string;
}

/** Codec records as they cross to the worker: their bytes in one buffer, and where each record ends. */
export interface PackedRecords {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly ends: Uint32Array<ArrayBuffer>;
}

/**
 * Copies records into one new buffer. A page's records are views into its document's memory (the update it loaded
 * from), so posting them as they are would copy all of that memory with every request, and transferring them would
 * detach the document's bytes. The packed copy is the request's own, so `postMessage` moves it (`transferOf`).
 */
export function packRecords(records: readonly Uint8Array[]): PackedRecords {
  let size = 0;
  for (const record of records) size += record.byteLength;
  const bytes = new Uint8Array(size);
  const ends = new Uint32Array(records.length);
  let offset = 0;
  records.forEach((record, index) => {
    bytes.set(record, offset);
    offset += record.byteLength;
    ends[index] = offset;
  });
  return { bytes, ends };
}

/** The records again, as views into the packed buffer (no copy). */
export function unpackRecords({ bytes, ends }: PackedRecords): Uint8Array[] {
  const records: Uint8Array[] = [];
  let start = 0;
  for (const end of ends) {
    const stop = Math.max(start, end);
    records.push(bytes.subarray(start, stop));
    start = stop;
  }
  return records;
}

/** A page's strokes as a `segment` request. */
export function segmentRequest(strokes: readonly StrokeBytes[]): RecognitionRequestMap['segment'] {
  return {
    ids: strokes.map((stroke) => stroke.id),
    records: packRecords(strokes.map((stroke) => stroke.bytes)),
  };
}

/** A line's records as a `recognize` request. */
export function recognizeRequest(
  baseUrl: string,
  records: readonly Uint8Array[],
): RecognitionRequestMap['recognize'] {
  return { baseUrl, records: packRecords(records) };
}

/** The buffers a request hands over: a packed payload's own copies, which `postMessage` moves instead of copying. */
export function transferOf(payload: unknown): ArrayBuffer[] {
  if (typeof payload !== 'object' || payload === null || !('records' in payload)) return [];
  const { records } = payload as { readonly records: PackedRecords };
  return [records.bytes.buffer, records.ends.buffer];
}

export interface RecognitionRequestMap {
  /** `baseUrl`: our origin plus `BASE_URL`, absolute. */
  readonly download: { readonly baseUrl: string };
  readonly cancel: null;
  /** `ids[i]` names the stroke of record `i`. */
  readonly segment: { readonly ids: readonly string[]; readonly records: PackedRecords };
  readonly recognize: { readonly baseUrl: string; readonly records: PackedRecords };
  readonly pause: null;
  readonly resume: null;
}

export interface RecognitionResultMap {
  readonly download: null;
  readonly cancel: null;
  readonly segment: readonly SegmentedLine[];
  readonly recognize: string;
  readonly pause: null;
  readonly resume: null;
}

export type RecognitionRequestType = keyof RecognitionRequestMap;

/** Posted without an `id` while a download runs (bytes of the manifest total). */
export interface RecognitionProgressEvent {
  readonly type: 'progress';
  readonly done: number;
  readonly total: number;
}

/** A cached model file is gone or changed: the model must be downloaded again. */
export const MODEL_MISSING_ERROR = 'model:missing';
const DOWNLOAD_ERROR_PREFIX = 'download:';

export function downloadErrorOf(reason: DownloadFailure): string {
  return `${DOWNLOAD_ERROR_PREFIX}${reason}`;
}

/** The download failure a worker error string names, or `null` for any other error. */
export function downloadFailureOf(message: string): DownloadFailure | null {
  if (!message.startsWith(DOWNLOAD_ERROR_PREFIX)) return null;
  const reason = message.slice(DOWNLOAD_ERROR_PREFIX.length);
  return reason === 'offline' || reason === 'cancelled' ? reason : 'failed';
}
