import { afterEach, describe, expect, it, vi } from 'vitest';

describe('[T14l] lazy image ingest loader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('keeps ingest unloaded until loadImageIngest() is called, then caches it', async () => {
    const insertImageFiles = vi.fn(() => Promise.resolve([]));
    vi.doMock('./ingest', () => ({ insertImageFiles }));

    const { loadImageIngest, peekImageIngest } = await import('./ingestLoader');
    expect(peekImageIngest()).toBeNull();

    const loaded = await loadImageIngest();
    expect(loaded).not.toBeNull();
    expect(loaded?.insertImageFiles).toBe(insertImageFiles);
    expect(peekImageIngest()).toBe(loaded);
  });

  it('recovers from a failed ingest chunk load on the next call', async () => {
    let attempts = 0;
    const insertImageFiles = vi.fn(() => Promise.resolve([]));
    vi.doMock('./ingest', () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
      return { insertImageFiles };
    });

    const { loadImageIngest, peekImageIngest } = await import('./ingestLoader');
    expect(await loadImageIngest()).toBeNull();
    expect(peekImageIngest()).toBeNull();

    const recovered = await loadImageIngest();
    expect(recovered?.insertImageFiles).toBe(insertImageFiles);
    expect(attempts).toBe(2);
  });
});
