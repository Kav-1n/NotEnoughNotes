/**
 * The recognition worker's request handler (B10 items 9 and 10). It runs in `src/workers/recognition.ts`:
 * - `download` fetches, verifies and caches the model files (`models.ts`), posting `progress` events;
 * - `segment` decodes a page's strokes and groups the writing strokes into lines (`segment.ts`) with their keys;
 * - `recognize` loads the model once from the verified cache (ORT's extern-wasm build, `./ort`, loaded on demand),
 *   draws the line (`raster.ts`), and runs the encoder and greedy decoding (`decode.ts`);
 * - `pause` and `resume` hold decoding between steps while a stroke is in contact (E4).
 * Errors cross the boundary as strings: `download:<failed|offline|cancelled>`, `model:missing`, or a message.
 */
import { decodeStroke, strokeBounds, type Rect, type StrokeData } from '@/ink';
import {
  decoderSpecOf,
  greedyDecode,
  type DecoderSpec,
  type SessionLike,
  type TensorFactory,
  type TensorLike,
} from './decode';
import { MODEL_MANIFEST } from './manifest';
import {
  downloadModel,
  ModelDownloadError,
  ModelMissingError,
  readModelFiles,
  resolvePartUrl,
  type CacheStorageLike,
  type DownloadFailure,
  type FetchLike,
} from './models';
import {
  DEFAULT_PREPROCESS,
  drawLine,
  lineOutlines,
  preprocessSpecOf,
  toPixelTensor,
  type PreprocessSpec,
  type RasterContext,
} from './raster';
import { isWritingStroke, lineHash, segmentLines } from './segment';
import { parseTokenizer, type Detokenizer } from './tokenizer';
import type { ManifestRole, ModelManifest } from './types';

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

/** The model as ORT sessions plus a tensor factory (`./ort` in the worker; fakes in tests). */
export interface ModelSessions<T extends TensorLike = TensorLike> {
  readonly encoder: SessionLike<T>;
  readonly decoder: SessionLike<T>;
  readonly tensors: TensorFactory<T>;
}

export interface SessionInput {
  readonly wasm: Uint8Array;
  readonly encoder: Uint8Array;
  readonly decoder: Uint8Array;
  /** `<BASE_URL>ort/<version>/` (R5): where ORT loads its `.mjs` glue (served from `nen-models` once cached). */
  readonly wasmPaths: string;
}

export type CreateSessions = (input: SessionInput) => Promise<ModelSessions>;

export interface RecognitionHandlerDeps {
  readonly caches: CacheStorageLike;
  readonly fetch: FetchLike;
  readonly online: () => boolean;
  /** Posts an id-less event to the main thread. */
  readonly emit: (event: RecognitionProgressEvent) => void;
  /** A 2D context of `width`×`height` pixels that can read its pixels back (`OffscreenCanvas` in the worker). */
  readonly createContext: (width: number, height: number) => RasterContext & PixelSource;
  readonly createSessions?: CreateSessions;
  readonly manifest?: ModelManifest;
}

export interface PixelSource {
  getImageData(x: number, y: number, w: number, h: number): { readonly data: ArrayLike<number> };
}

export interface RecognitionHandler {
  handle<T extends RecognitionRequestType>(
    type: T,
    payload: RecognitionRequestMap[T],
  ): Promise<RecognitionResultMap[T]>;
}

interface LoadedModel {
  readonly sessions: ModelSessions;
  readonly spec: DecoderSpec;
  readonly preprocess: PreprocessSpec;
  readonly tokenizer: Detokenizer;
}

const MODEL_ROLES: readonly ManifestRole[] = [
  'ort-wasm',
  'encoder',
  'decoder',
  'config',
  'generation',
  'preprocessor',
  'tokenizer',
];

const loadOrt: CreateSessions = async (input) => (await import('./ort')).createOrtSessions(input);

function errorMessage(error: unknown): string {
  if (error instanceof ModelDownloadError) return downloadErrorOf(error.reason);
  if (error instanceof ModelMissingError) return MODEL_MISSING_ERROR;
  return error instanceof Error ? error.message : String(error);
}

function parseJson(bytes: Uint8Array | undefined): unknown {
  if (bytes === undefined) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  }
}

function decodedStrokes(records: readonly Uint8Array[]): StrokeData[] {
  const strokes: StrokeData[] = [];
  for (const bytes of records) {
    const decoded = decodeStroke(bytes);
    if (decoded.ok && isWritingStroke(decoded.stroke)) strokes.push(decoded.stroke);
  }
  return strokes;
}

export function createRecognitionHandler(deps: RecognitionHandlerDeps): RecognitionHandler {
  const manifest = deps.manifest ?? MODEL_MANIFEST;
  const createSessions = deps.createSessions ?? loadOrt;
  let download: AbortController | null = null;
  let model: Promise<LoadedModel> | null = null;
  let paused: { readonly promise: Promise<void>; readonly resolve: () => void } | null = null;

  const between = (): Promise<void> => paused?.promise ?? Promise.resolve();

  async function loadModel(baseUrl: string): Promise<LoadedModel> {
    const files = await readModelFiles({ caches: deps.caches, baseUrl, manifest }, MODEL_ROLES);
    const spec = decoderSpecOf(parseJson(files.get('config')), parseJson(files.get('generation')));
    const tokenizer = parseTokenizer(parseJson(files.get('tokenizer')));
    const wasm = files.get('ort-wasm');
    const encoder = files.get('encoder');
    const decoder = files.get('decoder');
    if (spec === null || tokenizer === null) {
      throw new Error('recognition: the model configuration is not usable');
    }
    if (wasm === undefined || encoder === undefined || decoder === undefined) {
      throw new ModelMissingError('recognition: a model file is missing');
    }
    const preprocess = preprocessSpecOf(parseJson(files.get('preprocessor'))) ?? DEFAULT_PREPROCESS;
    const wasmPaths = resolvePartUrl(baseUrl, `ort/${manifest.ortVersion}/`);
    const sessions = await createSessions({ wasm, encoder, decoder, wasmPaths });
    return { sessions, spec, preprocess, tokenizer };
  }

  function ensureModel(baseUrl: string): Promise<LoadedModel> {
    if (model === null) {
      const loading = loadModel(baseUrl);
      model = loading;
      // A failed load (missing files, an ORT error) is retried by the next request.
      loading.catch(() => {
        if (model === loading) model = null;
      });
    }
    return model;
  }

  async function recognize(baseUrl: string, records: readonly Uint8Array[]): Promise<string> {
    const strokes = decodedStrokes(records);
    if (strokes.length === 0) return '';
    const loaded = await ensureModel(baseUrl);
    const { width, height } = loaded.preprocess;
    const ctx = deps.createContext(width, height);
    if (drawLine(ctx, lineOutlines(strokes), width, height) === null) return '';
    const pixels = toPixelTensor(ctx.getImageData(0, 0, width, height).data, loaded.preprocess);
    const { encoder, decoder, tensors } = loaded.sessions;
    const ids = await greedyDecode(
      encoder,
      decoder,
      tensors,
      tensors.float32(pixels, [1, 3, height, width]),
      loaded.spec,
      { between },
    );
    return loaded.tokenizer.decode(ids).trim();
  }

  async function segment(records: readonly StrokeBytes[]): Promise<SegmentedLine[]> {
    const strokes: { id: string; bounds: Rect }[] = [];
    for (const { id, bytes } of records) {
      const decoded = decodeStroke(bytes);
      if (decoded.ok && isWritingStroke(decoded.stroke)) {
        strokes.push({ id, bounds: strokeBounds(decoded.stroke) });
      }
    }
    return Promise.all(
      segmentLines(strokes).map(async (line) => ({
        strokeIds: line.strokeIds,
        bounds: line.bounds,
        hash: await lineHash(line.strokeIds),
      })),
    );
  }

  async function runDownload(baseUrl: string): Promise<null> {
    download?.abort();
    const controller = new AbortController();
    download = controller;
    // A newer model replaces any loaded one.
    model = null;
    try {
      await downloadModel({
        caches: deps.caches,
        baseUrl,
        manifest,
        fetch: deps.fetch,
        signal: controller.signal,
        online: deps.online,
        onProgress: (done, total) => {
          deps.emit({ type: 'progress', done, total });
        },
      });
      return null;
    } finally {
      if (download === controller) download = null;
    }
  }

  async function dispatch(type: RecognitionRequestType, payload: unknown): Promise<unknown> {
    switch (type) {
      case 'download':
        return runDownload((payload as RecognitionRequestMap['download']).baseUrl);
      case 'cancel':
        download?.abort();
        return null;
      case 'segment':
        return segment((payload as RecognitionRequestMap['segment']).strokes);
      case 'recognize': {
        const request = payload as RecognitionRequestMap['recognize'];
        return recognize(request.baseUrl, request.strokes);
      }
      case 'pause':
        if (paused === null) {
          let resolve = (): void => undefined;
          const promise = new Promise<void>((r) => {
            resolve = r;
          });
          paused = { promise, resolve };
        }
        return null;
      case 'resume':
        paused?.resolve();
        paused = null;
        return null;
    }
  }

  return {
    async handle<T extends RecognitionRequestType>(
      type: T,
      payload: RecognitionRequestMap[T],
    ): Promise<RecognitionResultMap[T]> {
      try {
        return (await dispatch(type, payload)) as RecognitionResultMap[T];
      } catch (error: unknown) {
        throw new Error(errorMessage(error), { cause: error });
      }
    },
  };
}
