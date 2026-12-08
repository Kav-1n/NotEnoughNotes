/**
 * B11w's sign-in barrel (Coordinator ruling 16). `src/app/sync` imports `@/sync/auth`, never deeper files, with one
 * exception: `src/app/sync/bootRedirect.ts` is in the entry chunk and imports `@/sync/auth/redirect` directly (its
 * types statically, its code with `import()` only when the URL holds an OAuth answer; B11w-fix ruling 1), so the
 * provider below and the Drive client stay in the lazy step-6 chunk. B11's contract types stay in `./types` and are
 * re-exported here for convenience.
 */
export type { AuthAccount, AuthProvider, AuthState } from './types';
export {
  AUTH_FETCH_ORIGINS,
  GOOGLE_AUTHORIZE_URL,
  GOOGLE_REVOKE_URL,
  GOOGLE_TOKEN_URL,
  GOOGLE_USERINFO_URL,
} from './origins';
export {
  AUTH_ERROR_OUTCOMES,
  AUTH_META_KEY,
  AUTH_REDIRECT_KEY,
  completeAuthRedirect,
  isAppRoute,
  isAuthRedirectRecord,
  loadAuthRedirectRecord,
  parseAuthFragment,
  PENDING_STATE_MAX_AGE_MS,
  readAuthMetaRecord,
  readAuthRedirectRecord,
  RECONNECT_OUTCOMES,
  storePendingRedirect,
} from './redirect';
export type {
  AuthFragment,
  AuthRedirectMode,
  AuthRedirectOutcome,
  AuthRedirectRecord,
  AuthRedirectResult,
  CompleteAuthRedirectOptions,
  PendingAuthRedirect,
} from './redirect';
export {
  createActivityTracker,
  createRenewalScheduler,
  HIDDEN_FOR_MS,
  IDLE_FOR_MS,
  isSafeMoment,
  nextSafeMomentAt,
  RENEW_BEFORE_EXPIRY_MS,
  RENEWAL_RETRY_MS,
  RENEWAL_TIMER_MAX_MS,
  RENEWAL_TIMER_MIN_MS,
  safeMomentInput,
  silentBudgetAllows,
  SILENT_RENEWAL_BUDGET_MS,
  STALE_PULL_MS,
} from './renewal';
export type {
  ActivitySnapshot,
  ActivityTracker,
  IdleSource,
  RenewalAuth,
  RenewalInputs,
  RenewalScheduler,
  RenewalSchedulerDeps,
  RenewalWork,
  SafeMomentInput,
} from './renewal';
export {
  AUTH_SCOPES,
  base64UrlEncode,
  buildAuthorizeUrl,
  createAuthState,
  createWebTokenAuth,
  readUserinfo,
  revokeToken,
} from './webTokenAuth';
export type {
  AuthNavigation,
  AuthorizeUrlOptions,
  AuthProblem,
  VerifyOutcome,
  WebTokenAuth,
  WebTokenAuthDeps,
} from './webTokenAuth';
