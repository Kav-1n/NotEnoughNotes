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

export interface RecognitionRequestMap {
  /** `baseUrl`: our origin plus `BASE_URL`, absolute. */
  readonly download: { readonly baseUrl: string };
  readonly cancel: null;
  readonly segment: { readonly strokes: readonly StrokeBytes[] };
  readonly recognize: { readonly baseUrl: string; readonly strokes: readonly Uint8Array[] };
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
