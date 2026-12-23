import type { EngineExtensionRegistry, ItemKindRegistry } from '@/engine';
import type { Clock } from '@/lib/clock';
import type { Scheduler } from '@/lib/scheduler';
import type { ModelContext, NormRect } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import type { CropHandle, FrameLike } from './crop';
import type { ImageCodec } from './codec';

/** What `install` needs (composition: `installEditor` region B6, ARCH §6.7 as amended 2026-12-08). */
export interface ImagesDeps {
  readonly items: ItemKindRegistry;
  readonly extensions: EngineExtensionRegistry;
  // `store`, `docStore` and `model` are part of the composition seam of B6.md Deliverable 1; the current
  // `prepareClone` reads asset bytes through the runtime lookups instead, so they are not used yet.
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly model: ModelContext;
  readonly scheduler: Scheduler;
  readonly clock: Clock;
  readonly bridge: PlatformBridge;
  /**
   * Asks sync to download a blob that is not on this device (B11w wires `createLateRequestBlob`; `undefined` until it
   * merges). Called once per hash and again when the device comes online.
   */
  readonly requestBlob?: ((sha256: string) => void | Promise<void>) | undefined;
  /** Shows the `state.importError` toast (features cannot import `app`). */
  readonly onImportError?: ((filename: string) => void) | undefined;
  /** Shows the `state.importNotSaved` toast: storage failed (the file is not at fault). */
  readonly onImportNotSaved?: ((filename: string) => void) | undefined;
  /** Shows the `state.importNotLoaded` toast: the import code itself did not load (the file is not at fault). */
  readonly onImportNotLoaded?: ((filename: string) => void) | undefined;
  /** Test seam: replaces the browser codec. */
  readonly codec?: ImageCodec | undefined;
}

/** The open crop mode (spec Deliverable 6). */
export interface CropSessionState {
  readonly pageId: string;
  readonly itemId: string;
  readonly blob: string;
  /** Frame the whole image occupies; fixed for the session. */
  readonly fullFrame: FrameLike;
  /** The crop being edited; `{0,0,1,1}` when the item had none. */
  readonly draft: NormRect;
  /** The crop at entry (`null` when uncropped). */
  readonly initial: NormRect | null;
  readonly minFraction: { readonly w: number; readonly h: number };
  /** A handle is being dragged (rule-of-thirds guides). */
  readonly dragging: boolean;
  readonly handle: CropHandle | null;
}

export interface ImagesSnapshot {
  readonly cropping: CropSessionState | null;
  /** Bumps whenever a bitmap the overlay may show became available. */
  readonly revision: number;
}
