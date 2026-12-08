import { describe, expect, it, vi } from 'vitest';
import { BlobUnavailableError, type SyncHandle } from '@/sync';
import { createLateRequestBlob } from './lateRequestBlob';

describe('createLateRequestBlob', () => {
  it('rejects with BlobUnavailableError("signedOut") while no engine exists', async () => {
    const requestBlob = createLateRequestBlob(() => undefined);
    const error: unknown = await requestBlob('a'.repeat(64), 'visible').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BlobUnavailableError);
    expect((error as BlobUnavailableError).reason).toBe('signedOut');
    await expect(createLateRequestBlob(() => null)('b'.repeat(64), 'background')).rejects.toThrow(
      BlobUnavailableError,
    );
  });

  it('asks the engine that exists when the request is made, not when the function was created', async () => {
    const services: { sync?: Pick<SyncHandle, 'engine'> } = {};
    const requestBlob = createLateRequestBlob(() => services.sync);
    const blob = new Blob(['png']);
    const engineRequest = vi.fn(() => Promise.resolve(blob));
    services.sync = { engine: { requestBlob: engineRequest } as unknown as SyncHandle['engine'] };
    await expect(requestBlob('c'.repeat(64), 'visible')).resolves.toBe(blob);
    expect(engineRequest).toHaveBeenCalledWith('c'.repeat(64), 'visible');
  });
});
