/**
 * Shared recognition types (B10 items 8 to 12). Type-only: `boot.ts`, the client, the worker and the UI import it, so
 * it must never import runtime code.
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { SegmentedLine, StrokeBytes } from './protocol';

export type { SegmentedLine, StrokeBytes } from './protocol';

export type ManifestRole =
  | 'ort-wasm'
  | 'ort-glue'
  | 'encoder'
  | 'decoder'
  | 'config'
  | 'generation'
  | 'preprocessor'
  | 'tokenizer';

export interface ManifestPart {
  /** Relative to `import.meta.env.BASE_URL` (our origin only). */
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface ManifestFile {
  readonly name: string;
  readonly role: ManifestRole;
  readonly bytes: number;
  readonly sha256: string;
  readonly parts: readonly ManifestPart[];
}

/** The generated `manifest.ts` (`scripts/fetch-models.ts --update`). */
export interface ModelManifest {
  readonly id: string;
  readonly revision: string;
  readonly license: string;
  readonly ortVersion: string;
  /** Model plus ORT, the R7 `{size}`. */
  readonly bytes: number;
  readonly files: readonly ManifestFile[];
}

/** The device key `recognition.model` (B10 item 9). */
export interface InstalledModel {
  readonly id: string;
  readonly revision: string;
  readonly bytes: number;
  readonly installedAt: number;
}

export type RecognitionErrorReason = 'failed' | 'offline';

/**
 * `off` (nothing installed; `missing` when the device key names a model whose cache entries are gone), `downloading`
 * (bytes), `ready`, or `error` after a failed download (`offline` when the device had no connection).
 */
export type RecognitionState =
  | { readonly kind: 'off'; readonly missing: boolean }
  | { readonly kind: 'downloading'; readonly done: number; readonly total: number }
  | { readonly kind: 'ready'; readonly model: InstalledModel }
  | { readonly kind: 'error'; readonly reason: RecognitionErrorReason };

/** Background recognition progress for the Settings card (`settings.hwrRecognizing`). */
export interface RecognitionProgress {
  /** Pages recognised in this pass, and pages queued in total; `total` is 0 when nothing is queued. */
  readonly done: number;
  readonly total: number;
}

/** One handwritten line: codec-encoded strokes, in page order, ready for the worker. */
export interface LineInput {
  /** `encodeStroke` records (B1a codec); the worker decodes them. */
  readonly strokes: readonly Uint8Array[];
}

export type RecognitionPriority = 'idle' | 'foreground';

/** The device key the client reads and writes (`services.device`, structural so tests pass fakes). */
export interface ModelKeyStore {
  get(key: 'recognition.model'): InstalledModel | null;
  set(key: 'recognition.model', value: InstalledModel | null): Promise<void>;
  subscribe(key: 'recognition.model', cb: () => void): Unsubscribe;
}

/** `services.idle` as the client uses it: `'b10.download'` and `'b10.convert'` hold the app's idle gate while busy. */
export interface IdleBlockerHost {
  registerBlocker(blocker: {
    readonly id: string;
    isBusy(): boolean;
    subscribe(listener: () => void): Unsubscribe;
  }): Unsubscribe;
}

export interface RecognitionClient {
  /** The same object until the state changes (a `useSyncExternalStore` snapshot). */
  readonly state: () => RecognitionState;
  readonly subscribe: (listener: () => void) => Unsubscribe;
  /** The manifest's download total in bytes (R7 `{size}`). */
  readonly downloadBytes: number;
  /** Downloads, verifies and caches every file; resolves when ready, or when cancelled or failed (see `state`). */
  download(): Promise<void>;
  cancel(): void;
  /** Deletes the cached files, the device key, every `derived` `hwr` line and the index's handwriting text. */
  remove(): Promise<void>;
  /** Recognises one line (foreground by default); resolves `null` when the model is not ready or the line fails. */
  recognizeLine(line: LineInput, priority?: RecognitionPriority): Promise<string | null>;
  /** Groups a selection's writing strokes into lines in the worker; resolves `null` when that failed. */
  segment(strokes: readonly StrokeBytes[]): Promise<readonly SegmentedLine[] | null>;
  /** Background progress (`settings.hwrRecognizing`); the same object until it changes. */
  readonly progress: () => RecognitionProgress;
  /** Holds the `'b10.convert'` idle blocker until `work` settles, and returns `work`. */
  trackConvert<T>(work: Promise<T>): Promise<T>;
  dispose(): void;
}

/** A recognised line as stored in the `derived` store under `['hwr', pageId, lineHash]` (B10 item 10). */
export interface HwrLine {
  readonly v: 1;
  /** `<id>@<revision>`. */
  readonly model: string;
  readonly text: string;
  /** Page points. */
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
  readonly strokeIds: readonly string[];
}
