import { describe, expect, it, vi } from 'vitest';
import { createTestServices } from '@/test/services';
import { installTemplatesEditor } from './index';
import {
  clearThumbnailRuntime,
  ensureThumbnailService,
  getActiveThumbnailService,
  setThumbnailServiceFactory,
  subscribeThumbnailServiceReady,
} from './runtime';
import type { ThumbnailService } from './thumbnails';

describe('[T14l] lazy template thumbnails', () => {
  it('installTemplatesEditor keeps thumbnails unloaded until ensureThumbnailService() is called', async () => {
    const handle = await createTestServices();
    try {
      const { services } = handle;
      const existing = getActiveThumbnailService();
      if (existing) clearThumbnailRuntime({ service: existing });
      setThumbnailServiceFactory(null);

      const ready = vi.fn();
      const unsubReady = subscribeThumbnailServiceReady(ready);

      const unsub = installTemplatesEditor({
        backgrounds: services.backgrounds,
        extensions: services.extensions,
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        device: services.device,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: services.bridge,
        createWorker: () => ({ terminate: () => undefined }) as unknown as Worker,
      });

      // Before load: service is still null and no worker is created eagerly.
      expect(getActiveThumbnailService()).toBeNull();
      expect(ready).not.toHaveBeenCalled();

      // After load: ensureThumbnailService loads ./thumbnails and notifies subscribers.
      const svc = await ensureThumbnailService();
      expect(svc).not.toBeNull();
      expect(getActiveThumbnailService()).toBe(svc);
      expect(ready).toHaveBeenCalledTimes(1);

      unsub();
      unsubReady();
      expect(getActiveThumbnailService()).toBeNull();
    } finally {
      await handle.dispose();
    }
  });

  it('failed thumbnail factory load resolves null and retries on the next attempt', async () => {
    const existing = getActiveThumbnailService();
    if (existing) clearThumbnailRuntime({ service: existing });
    const fakeService = {
      destroy: vi.fn(),
    } as unknown as ThumbnailService;

    const factory = vi
      .fn<() => Promise<ThumbnailService>>()
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValueOnce(fakeService);
    setThumbnailServiceFactory(factory);

    try {
      expect(await ensureThumbnailService()).toBeNull();
      expect(getActiveThumbnailService()).toBeNull();

      const recovered = await ensureThumbnailService();
      expect(recovered).toBe(fakeService);
      expect(getActiveThumbnailService()).toBe(fakeService);
      expect(factory).toHaveBeenCalledTimes(2);
    } finally {
      clearThumbnailRuntime({ factory });
    }
  });
});
