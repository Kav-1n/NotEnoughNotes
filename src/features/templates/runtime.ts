import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { BlobStore } from '@/storage';
import type { StringKey, StringKeyWithoutParams } from '@/ui/strings';
import type { CustomTemplateDeviceStore } from './custom';
import type { TemplatesExtensionDevice } from './extension';
import type { ThumbnailService } from './thumbnails';

export type TemplatesDeviceLike = CustomTemplateDeviceStore & TemplatesExtensionDevice;

export interface TemplatesToastOptions {
  readonly key: StringKey;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly tone?: 'neutral' | 'success' | 'warning' | 'danger';
  readonly action?: { readonly key: StringKeyWithoutParams; readonly run: () => void };
}

export type TemplatesToastFn = (options: TemplatesToastOptions) => void;

export interface ActiveTemplatesRuntime {
  readonly thumbnails: ThumbnailService | null;
  readonly device: TemplatesDeviceLike | null;
  readonly blobStore: BlobStore | null;
  readonly ids: IdFactory | null;
  readonly clock: Clock | null;
  readonly onToast: TemplatesToastFn | null;
}

let activeThumbnailService: ThumbnailService | null = null;
let pendingThumbnailService: Promise<ThumbnailService | null> | null = null;
let thumbnailServiceFactory: (() => Promise<ThumbnailService>) | null = null;
let runtimeEpoch = 0;

let activeDevice: TemplatesDeviceLike | null = null;
let activeBlobStore: BlobStore | null = null;
let activeIds: IdFactory | null = null;
let activeClock: Clock | null = null;
let activeOnToast: TemplatesToastFn | null = null;

const serviceListeners = new Set<() => void>();

function notifyServiceListeners(): void {
  for (const cb of serviceListeners) cb();
}

export function getActiveThumbnailService(): ThumbnailService | null {
  return activeThumbnailService;
}

export function subscribeThumbnailServiceReady(listener: () => void): Unsubscribe {
  serviceListeners.add(listener);
  return () => {
    serviceListeners.delete(listener);
  };
}

export function getActiveTemplatesRuntime(): ActiveTemplatesRuntime {
  return {
    thumbnails: activeThumbnailService,
    device: activeDevice,
    blobStore: activeBlobStore,
    ids: activeIds,
    clock: activeClock,
    onToast: activeOnToast,
  };
}

export function setActiveTemplatesRuntime(rt: {
  readonly device: TemplatesDeviceLike;
  readonly blobStore: BlobStore;
  readonly ids: IdFactory;
  readonly clock: Clock;
  readonly onToast?: TemplatesToastFn;
}): void {
  activeDevice = rt.device;
  activeBlobStore = rt.blobStore;
  activeIds = rt.ids;
  activeClock = rt.clock;
  if (rt.onToast !== undefined) {
    activeOnToast = rt.onToast;
  }
}

export function setActiveThumbnailService(service: ThumbnailService | null): void {
  activeThumbnailService = service;
  pendingThumbnailService = null;
  notifyServiceListeners();
}

export function setThumbnailServiceFactory(
  factory: (() => Promise<ThumbnailService>) | null,
): void {
  thumbnailServiceFactory = factory;
}

export function ensureThumbnailService(): Promise<ThumbnailService | null> {
  if (activeThumbnailService) {
    return Promise.resolve(activeThumbnailService);
  }
  if (pendingThumbnailService) {
    return pendingThumbnailService;
  }
  const factory = thumbnailServiceFactory;
  if (!factory) {
    return Promise.resolve(null);
  }
  const epoch = runtimeEpoch;
  pendingThumbnailService = factory()
    .then((service) => {
      if (epoch !== runtimeEpoch) {
        service.destroy();
        return null;
      }
      activeThumbnailService = service;
      pendingThumbnailService = null;
      notifyServiceListeners();
      return service;
    })
    .catch(() => {
      if (epoch === runtimeEpoch) {
        pendingThumbnailService = null;
      }
      return null;
    });
  return pendingThumbnailService;
}

export function clearActiveTemplatesRuntime(match: {
  readonly device?: TemplatesDeviceLike;
  readonly blobStore?: BlobStore;
  readonly ids?: IdFactory;
  readonly clock?: Clock;
  readonly factory?: () => Promise<ThumbnailService>;
  readonly service?: ThumbnailService;
}): void {
  runtimeEpoch += 1;
  if (match.factory && thumbnailServiceFactory === match.factory) {
    thumbnailServiceFactory = null;
  }
  if (match.service && activeThumbnailService === match.service) {
    activeThumbnailService.destroy();
    activeThumbnailService = null;
    pendingThumbnailService = null;
    notifyServiceListeners();
  } else if (match.factory && activeThumbnailService) {
    activeThumbnailService.destroy();
    activeThumbnailService = null;
    pendingThumbnailService = null;
    notifyServiceListeners();
  }
  if (match.device && activeDevice === match.device) activeDevice = null;
  if (match.blobStore && activeBlobStore === match.blobStore) activeBlobStore = null;
  if (match.ids && activeIds === match.ids) activeIds = null;
  if (match.clock && activeClock === match.clock) activeClock = null;
  if (match.device) activeOnToast = null;
}
