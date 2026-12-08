/**
 * Origins the web sign-in code fetches from (B11w Deliverable 2). `accounts.google.com` is navigation only (the
 * authorize redirect) and never a `connect-src` origin. `scripts/csp-sync.test.ts` asserts that each entry is in
 * ADR-0002 §10's `connect-src`.
 */
export const AUTH_FETCH_ORIGINS = [
  'https://www.googleapis.com',
  'https://oauth2.googleapis.com',
] as const;

/** Top-level navigation target of every authorize redirect (ADR-0004 §13.1). */
export const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
/** OpenID userinfo (`sub`, `email`), read with the access token in the `Authorization` header. */
export const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
/** Token revocation; the token goes in a form body, never the query. */
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
/** Token endpoint (code + PKCE exchange; used only by the SP1a check page). */
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
