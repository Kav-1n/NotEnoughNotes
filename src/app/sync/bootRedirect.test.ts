import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { LocalStore } from '@/storage';
import { completeAuthRedirect } from '@/sync/auth/redirect';
import type * as RedirectModule from '@/sync/auth/redirect';
import { completeBootAuthRedirect, takeBootRedirectResult } from './bootRedirect';
import bootRedirectSource from './bootRedirect?raw';

vi.mock('@/sync/auth/redirect', async (importOriginal) => ({
  ...(await importOriginal<typeof RedirectModule>()),
  completeAuthRedirect: vi.fn(),
}));

const TOKEN = 'ya29.boot-secret';
const TOKEN_HASH = `#access_token=${TOKEN}&token_type=Bearer&expires_in=3599&state=s1`;
const complete = vi.mocked(completeAuthRedirect);
const tx = vi.fn();
const store = { tx } as unknown as LocalStore;

function fakeHistory(): { state: unknown; replaceState: Mock<History['replaceState']> } {
  return { state: { route: 'kept' }, replaceState: vi.fn<History['replaceState']>() };
}

beforeEach(() => {
  takeBootRedirectResult();
  complete.mockReset();
  tx.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('completeBootAuthRedirect', () => {
  it('hands a handled redirect to step 6 exactly once', async () => {
    const handled = { handled: true, outcome: 'ok', mode: 'interactive' } as const;
    complete.mockResolvedValueOnce(handled);
    const history = fakeHistory();
    await expect(
      completeBootAuthRedirect(store, { location: { hash: TOKEN_HASH }, history }),
    ).resolves.toBe(handled);
    expect(complete).toHaveBeenCalledWith(store, { location: { hash: TOKEN_HASH }, history });
    expect(takeBootRedirectResult()).toBe(handled);
    expect(takeBootRedirectResult()).toBeUndefined();
  });

  it.each(['', '#/', '#/notebook/n1?page=p1', '#/search?q=error=1'])(
    'takes the fast path for %j: no redirect chunk, no IndexedDB, no URL change (B11w-fix ruling 1)',
    async (hash) => {
      const history = fakeHistory();
      await expect(
        completeBootAuthRedirect(store, { location: { hash }, history }),
      ).resolves.toEqual({ handled: false });
      expect(complete).not.toHaveBeenCalled();
      expect(tx).not.toHaveBeenCalled();
      expect(history.replaceState).not.toHaveBeenCalled();
      expect(takeBootRedirectResult()).toBeUndefined();
    },
  );

  it('scrubs the token from the URL before its first await, then completes with the original fragment', async () => {
    complete.mockResolvedValueOnce({ handled: true, outcome: 'ok', mode: 'interactive' });
    const history = fakeHistory();
    const done = completeBootAuthRedirect(store, { location: { hash: TOKEN_HASH }, history });
    // Synchronously, before the redirect chunk loads.
    expect(history.replaceState).toHaveBeenCalledTimes(1);
    expect(history.replaceState).toHaveBeenCalledWith({ route: 'kept' }, '', '#/');
    expect(complete).not.toHaveBeenCalled();
    await done;
    expect(complete).toHaveBeenCalledWith(store, { location: { hash: TOKEN_HASH }, history });
  });

  it('scrubs an error answer too, and never writes the token to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    complete.mockResolvedValueOnce({
      handled: true,
      outcome: 'access_denied',
      mode: 'interactive',
    });
    const denied = fakeHistory();
    await completeBootAuthRedirect(store, {
      location: { hash: '#error=access_denied&state=s1' },
      history: denied,
    });
    expect(denied.replaceState).toHaveBeenCalledWith({ route: 'kept' }, '', '#/');
    complete.mockRejectedValueOnce(new Error(`failed for ${TOKEN}`));
    await completeBootAuthRedirect(store, {
      location: { hash: TOKEN_HASH },
      history: fakeHistory(),
    });
    expect(JSON.stringify(spies.map((spy) => spy.mock.calls))).not.toContain(TOKEN);
  });

  it('never fails boot, even if the redirect code throws against its contract', async () => {
    complete.mockRejectedValueOnce(new Error('IndexedDB went away'));
    const history = fakeHistory();
    await expect(
      completeBootAuthRedirect(store, { location: { hash: TOKEN_HASH }, history }),
    ).resolves.toEqual({ handled: false });
    expect(history.replaceState).toHaveBeenCalledWith({ route: 'kept' }, '', '#/');
    expect(takeBootRedirectResult()).toBeUndefined();
  });

  it('never fails boot when replaceState throws', async () => {
    complete.mockResolvedValueOnce({ handled: false });
    const history = fakeHistory();
    history.replaceState.mockImplementation(() => {
      throw new DOMException('sandboxed', 'SecurityError');
    });
    await expect(
      completeBootAuthRedirect(store, { location: { hash: TOKEN_HASH }, history }),
    ).resolves.toEqual({ handled: false });
  });

  it('a later boot replaces an earlier result nobody took', async () => {
    const options = { location: { hash: TOKEN_HASH }, history: fakeHistory() };
    complete.mockResolvedValueOnce({ handled: true, outcome: 'ok', mode: 'interactive' });
    await completeBootAuthRedirect(store, options);
    complete.mockResolvedValueOnce({ handled: false });
    await completeBootAuthRedirect(store, options);
    expect(takeBootRedirectResult()).toBeUndefined();
  });

  it('loads the redirect code only with import(): no static value import (B11w-fix ruling 1)', () => {
    const staticImports: readonly string[] =
      bootRedirectSource.match(/^import\s+(?!type\b)[^;]*?from\s+'[^']+';/gms) ?? [];
    expect(staticImports.filter((line) => line.includes('@/sync'))).toEqual([]);
    expect(bootRedirectSource).toContain("await import('@/sync/auth/redirect')");
  });
});
