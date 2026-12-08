import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalStore } from '@/storage';
import { completeAuthRedirect } from '@/sync/auth/redirect';
import type * as RedirectModule from '@/sync/auth/redirect';
import { completeBootAuthRedirect, takeBootRedirectResult } from './bootRedirect';

vi.mock('@/sync/auth/redirect', async (importOriginal) => ({
  ...(await importOriginal<typeof RedirectModule>()),
  completeAuthRedirect: vi.fn(),
}));

const store = {} as LocalStore;
const complete = vi.mocked(completeAuthRedirect);

beforeEach(() => {
  takeBootRedirectResult();
});

describe('completeBootAuthRedirect', () => {
  it('hands a handled redirect to step 6 exactly once', async () => {
    const handled = { handled: true, outcome: 'ok', mode: 'interactive' } as const;
    complete.mockResolvedValueOnce(handled);
    const options = { location: { hash: '#access_token=x&state=y' } };
    await expect(completeBootAuthRedirect(store, options)).resolves.toBe(handled);
    expect(complete).toHaveBeenCalledWith(store, options);
    expect(takeBootRedirectResult()).toBe(handled);
    expect(takeBootRedirectResult()).toBeUndefined();
  });

  it('keeps nothing when the URL held no redirect', async () => {
    complete.mockResolvedValueOnce({ handled: false });
    await expect(completeBootAuthRedirect(store)).resolves.toEqual({ handled: false });
    expect(takeBootRedirectResult()).toBeUndefined();
  });

  it('never fails boot, even if the redirect code throws against its contract', async () => {
    complete.mockRejectedValueOnce(new Error('IndexedDB went away'));
    await expect(completeBootAuthRedirect(store)).resolves.toEqual({ handled: false });
    expect(takeBootRedirectResult()).toBeUndefined();
  });

  it('a later boot replaces an earlier result nobody took', async () => {
    complete.mockResolvedValueOnce({ handled: true, outcome: 'ok', mode: 'interactive' });
    await completeBootAuthRedirect(store);
    complete.mockResolvedValueOnce({ handled: false });
    await completeBootAuthRedirect(store);
    expect(takeBootRedirectResult()).toBeUndefined();
  });
});
