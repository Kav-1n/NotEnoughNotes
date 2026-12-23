import type { Unsubscribe } from '@/lib/pure/geometry';
import type { ThumbnailService } from './thumbnails';

let activeThumbnailService: ThumbnailService | null = null;
let pendingThumbnailService: Promise<ThumbnailService | null> | null = null;
let thumbnailServiceFactory: (() => Promise<ThumbnailService>) | null = null;
let runtimeEpoch = 0;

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

export function setActiveThumbnailService(service: ThumbnailService | null): void {
  activeThumbnailService = service;
  pendingThumbnailService = null;
  notifyServiceListeners();
}

export function hasThumbnailServiceFactory(): boolean {
  return thumbnailServiceFactory !== null;
}

export function setThumbnailServiceFactory(
  factory: (() => Promise<ThumbnailService>) | null,
): void {
  thumbnailServiceFactory = factory;
}

export function ensureThumbnailService(): Promise<ThumbnailService | null> {
  if (activeThumbnailService) return Promise.resolve(activeThumbnailService);
  if (pendingThumbnailService) return pendingThumbnailService;
  const factory = thumbnailServiceFactory;
  if (!factory) return Promise.resolve(null);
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
      if (epoch === runtimeEpoch) pendingThumbnailService = null;
      return null;
    });
  return pendingThumbnailService;
}

export function clearThumbnailRuntime(match: {
  readonly factory?: () => Promise<ThumbnailService>;
  readonly service?: ThumbnailService;
}): void {
  runtimeEpoch += 1;
  if (match.factory && thumbnailServiceFactory === match.factory) {
    thumbnailServiceFactory = null;
  }
  if (
    (match.service && activeThumbnailService === match.service) ||
    (match.factory && activeThumbnailService)
  ) {
    activeThumbnailService.destroy();
    activeThumbnailService = null;
    pendingThumbnailService = null;
    notifyServiceListeners();
  }
}
