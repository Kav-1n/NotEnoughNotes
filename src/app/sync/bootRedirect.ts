import type { LocalStore } from '@/storage';
// Types only (B11w-fix ruling 1): `src/main.tsx` imports this file statically, so the redirect code (the URL parser,
// the redirect record and the token write) is loaded with `import()`, and only when the URL holds an OAuth answer.
import type { AuthRedirectResult, CompleteAuthRedirectOptions } from '@/sync/auth/redirect';

/**
 * Boot step 2 (ARCH §5; B11w Deliverable 1): `src/main.tsx` awaits this between opening the LocalStore and loading
 * the device, so an OAuth fragment leaves the URL before the router starts. The result waits here for step 6, which
 * hands it to the sign-in provider once (`takeBootRedirectResult`). It never throws: a failure leaves the app local.
 */

let pending: AuthRedirectResult | undefined;

const NOT_HANDLED: AuthRedirectResult = { handled: false };

/**
 * Whether the fragment may hold an OAuth answer: `parseAuthFragment`'s own first checks, so an app route such as
 * `#/search?q=error=1` is neither scrubbed nor parsed.
 */
function mayHoldAuthAnswer(hash: string): boolean {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  return raw.includes('access_token=') || (raw.includes('error=') && !raw.startsWith('/'));
}

async function complete(
  store: LocalStore,
  options: CompleteAuthRedirectOptions | undefined,
): Promise<AuthRedirectResult> {
  const location = options?.location ?? (globalThis as { location?: { hash: string } }).location;
  const hash = location?.hash ?? '';
  if (!mayHoldAuthAnswer(hash)) {
    // The fast path of every ordinary launch: no chunk load and no IndexedDB transaction.
    return NOT_HANDLED;
  }
  const history = options?.history ?? (globalThis as { history?: History }).history;
  // The token leaves the address bar synchronously, before anything is awaited (the chunk load included); from here
  // on it lives only in `hash`, in memory.
  try {
    history?.replaceState(history.state, '', '#/');
  } catch {
    // A failing replaceState (e.g. a sandboxed document) must not break boot.
  }
  const { completeAuthRedirect } = await import('@/sync/auth/redirect');
  return completeAuthRedirect(store, { ...options, location: { hash }, history });
}

export async function completeBootAuthRedirect(
  store: LocalStore,
  options?: CompleteAuthRedirectOptions,
): Promise<AuthRedirectResult> {
  let result: AuthRedirectResult;
  try {
    result = await complete(store, options);
  } catch {
    // The chunk failed to load (offline before the service worker cached it), or `completeAuthRedirect` threw against
    // its contract: boot must not fail either way.
    result = NOT_HANDLED;
  }
  pending = result.handled ? result : undefined;
  return result;
}

/** The redirect handled at boot, once (later calls return `undefined`). */
export function takeBootRedirectResult(): AuthRedirectResult | undefined {
  const result = pending;
  pending = undefined;
  return result;
}
