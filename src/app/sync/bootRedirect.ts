import type { LocalStore } from '@/storage';
// The one deep import from `src/app/sync`: `src/main.tsx` imports this file statically, and the `@/sync/auth` barrel
// would pull the sign-in provider and the Drive client into the entry chunk. `redirect.ts` has only type imports.
import {
  completeAuthRedirect,
  type AuthRedirectResult,
  type CompleteAuthRedirectOptions,
} from '@/sync/auth/redirect';

/**
 * Boot step 2 (ARCH §5; B11w Deliverable 1): `src/main.tsx` awaits this between opening the LocalStore and loading
 * the device, so an OAuth fragment leaves the URL before the router starts. The result waits here for step 6, which
 * hands it to the sign-in provider once (`takeBootRedirectResult`). It never throws: a failure leaves the app local.
 */

let pending: AuthRedirectResult | undefined;

export async function completeBootAuthRedirect(
  store: LocalStore,
  options?: CompleteAuthRedirectOptions,
): Promise<AuthRedirectResult> {
  let result: AuthRedirectResult;
  try {
    result = await completeAuthRedirect(store, options);
  } catch {
    // `completeAuthRedirect` never throws by contract; boot must not fail even if it did.
    result = { handled: false };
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
