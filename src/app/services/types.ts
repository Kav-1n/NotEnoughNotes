import type { createEditorRegistries } from '@/engine/registries';
import type { AudioService } from '@/features/audio/boot'; // B8
import type { RecognitionClient } from '@/features/recognition/boot'; // B10
import type { SearchClient } from '@/features/search/boot'; // B10
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { FrameSource, Scheduler } from '@/lib/scheduler';
import type { Hlc, LibraryAccessor, ModelContext, OriginRegistry, PrefsAccessor } from '@/model';
import type { PlatformBridge } from '@/platform';
import type {
  BlobStore,
  DeviceInfo,
  DocBroadcast,
  DocStore,
  LocalStore,
  runBlobGc,
  StorageProblem,
} from '@/storage';
import type { Keymap } from '../keyboard/lazyKeymap'; // B12
import type { IdleGate } from '../pwa'; // B14
import type { SyncHandle } from '@/sync'; // B11w
import type { WebTokenAuth } from '@/sync/auth'; // B11w
import type { BlobPins } from './blobPins';
import type { DeviceBroadcast, DeviceSettingsStore, DeviceStorageProblem } from './device';
import type { AppSession } from './session';
import type { StorageActions } from './storageActions';

/** Document type derived from `DocStore` signatures (`src/app` never imports `yjs`, ADR-0002 §2). */
export type ManagedDoc = Awaited<ReturnType<DocStore['open']>>;

/**
 * Storage and device-preference problem union. Includes a catch-all shape so additive B2
 * `StorageProblem` codes (such as `storage.writeFailed`) are recorded without exhaustive switches.
 */
export type AppStorageProblem =
  | StorageProblem
  | DeviceStorageProblem
  | { readonly code: string; readonly [key: string]: unknown };

export interface AppServices {
  readonly store: LocalStore;
  readonly deviceId: string;
  readonly clock: Clock;
  readonly ids: IdFactory;
  readonly hlc: Hlc;
  readonly scheduler: Scheduler;
  readonly origins: OriginRegistry;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly broadcast: DocBroadcast;
  readonly model: ModelContext;
  readonly library: {
    readonly doc: ManagedDoc;
    readonly accessor: LibraryAccessor;
  };
  readonly prefs: {
    readonly doc: ManagedDoc;
    readonly accessor: PrefsAccessor;
  };
  readonly device: DeviceSettingsStore;
  readonly session: AppSession;
  readonly storageActions: StorageActions;
  readonly blobPins: BlobPins;
  exportNotebook(id?: string): Promise<void>;
  dispose(): Promise<void>;

  // --- Per-task owner blocks (fill both AppServices and TestServices; _build-common.md) ---
  // region B1b
  readonly bridge: PlatformBridge;
  readonly actions: ReturnType<typeof createEditorRegistries>['actions'];
  readonly tools: ReturnType<typeof createEditorRegistries>['tools'];
  readonly backgrounds: ReturnType<typeof createEditorRegistries>['backgrounds'];
  readonly items: ReturnType<typeof createEditorRegistries>['items'];
  readonly strokeFilters: ReturnType<typeof createEditorRegistries>['strokeFilters'];
  readonly extensions: ReturnType<typeof createEditorRegistries>['extensions'];
  // endregion B1b
  // region B8
  readonly audio: AudioService;
  // endregion B8
  // region B11w
  // auth, sync
  canCollect?: Parameters<typeof runBlobGc>[0]['canCollect'];
  auth?: WebTokenAuth; // step 6, when a Google client id exists
  sync?: SyncHandle; // step 6, when a Google client id exists
  // endregion B11w
  // region B12
  readonly keymap: Keymap; // the app keymap (compose step 5); inert outside compose()
  // endregion B12
  // region B14
  readonly idle: IdleGate; // the app's one shared idle gate
  // endregion B14
  // region B7
  // endregion B7
  // region B10
  search?: SearchClient; // set by B10's search wire, booted in compose region B10 (B11w `canCollect?` precedent)
  recognition?: RecognitionClient; // set by B10's recognition wire, booted in compose region B10
  // endregion B10
}

export interface ServicesWindowTarget {
  addEventListener(
    type: 'pagehide',
    listener: (ev: Event) => void,
    options?: { capture?: boolean },
  ): void;
  removeEventListener(
    type: 'pagehide',
    listener: (ev: Event) => void,
    options?: { capture?: boolean },
  ): void;
}

export interface CreateAppServicesOptions {
  readonly store: LocalStore;
  readonly device: DeviceInfo;
  readonly bridge: PlatformBridge;
  readonly clock?: Clock;
  readonly ids?: IdFactory;
  readonly frames?: FrameSource;
  readonly broadcast?: DocBroadcast;
  readonly deviceBroadcast?: DeviceBroadcast;
  readonly onProblem?: (problem: AppStorageProblem) => void;
  readonly win?: ServicesWindowTarget;
  readonly appVersion?: string;
}
