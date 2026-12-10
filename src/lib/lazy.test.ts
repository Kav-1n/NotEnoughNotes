import { describe, expect, it, vi } from 'vitest';
import { createLazyModule } from './lazy';

describe('createLazyModule', () => {
  it('returns null from peek until loaded, shares in-flight promise, and caches the result', async () => {
    let resolveMod!: (value: { readonly ok: number }) => void;
    const importer = vi.fn(
      () =>
        new Promise<{ readonly ok: number }>((resolve) => {
          resolveMod = resolve;
        }),
    );
    const mod = createLazyModule(importer);

    expect(mod.peek()).toBeNull();
    const p1 = mod.load();
    const p2 = mod.load();
    expect(importer).toHaveBeenCalledTimes(1);
    expect(mod.peek()).toBeNull();

    resolveMod({ ok: 42 });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual({ ok: 42 });
    expect(r2).toBe(r1);
    expect(mod.peek()).toBe(r1);

    const r3 = await mod.load();
    expect(r3).toBe(r1);
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it('resolves null on rejection and retries on the next call', async () => {
    const importer = vi
      .fn<() => Promise<{ readonly v: string }>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ v: 'recovered' });

    const mod = createLazyModule(importer);
    expect(await mod.load()).toBeNull();
    expect(mod.peek()).toBeNull();

    expect(await mod.load()).toEqual({ v: 'recovered' });
    expect(mod.peek()).toEqual({ v: 'recovered' });
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it('treats undefined (prevented preload error) or failed validation as a retryable failure', async () => {
    const importer = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ valid: false })
      .mockResolvedValueOnce({ valid: true });

    const mod = createLazyModule(
      importer as () => Promise<{ readonly valid: boolean }>,
      (v) => typeof v === 'object' && v !== null && (v as { valid?: unknown }).valid === true,
    );

    expect(await mod.load()).toBeNull();
    expect(mod.peek()).toBeNull();
    expect(await mod.load()).toBeNull();
    expect(mod.peek()).toBeNull();
    expect(await mod.load()).toEqual({ valid: true });
    expect(mod.peek()).toEqual({ valid: true });
    expect(importer).toHaveBeenCalledTimes(3);
  });
});
