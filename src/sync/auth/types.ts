/**
 * Sign-in contract (ADR-0004 §13, §15). Types only: B11w builds `WebTokenAuth`, `WebCodeAuth`,
 * `NativeAuth` and `completeAuthRedirect()` against these. The access token itself lives in
 * B2's `meta.auth` record and never leaves the provider except through `getAccessToken()`.
 */

/** The Google account a provider is signed in with (`sub` is the stable id). */
export interface AuthAccount {
  readonly sub: string;
  readonly email: string;
}

/**
 * - `signedOut`: no account; sync is `off`.
 * - `unverified`: a token exists but userinfo and `binding.sub` were not checked yet (§13, A4 F14).
 * - `verified`: userinfo checked; the engine may start.
 * - `reconnect`: a token is needed and cannot be renewed silently right now.
 */
export interface AuthState {
  readonly status: 'signedOut' | 'unverified' | 'verified' | 'reconnect';
  readonly account: AuthAccount | null;
}

export interface AuthProvider {
  readonly kind: 'web-token' | 'web-code' | 'native';
  state(): AuthState;
  subscribe(listener: () => void): () => void;
  /** Never navigates or shows UI; `null` when no usable token exists. */
  getAccessToken(): Promise<string | null>;
  /** Called once after an auth failure; may navigate (redirect flow) at a safe moment. */
  renewSilently(): Promise<'renewed' | 'navigating' | 'unavailable'>;
  /** User gesture; may navigate. */
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}
