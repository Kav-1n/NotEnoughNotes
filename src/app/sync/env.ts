/**
 * Sync configuration (B11w Deliverable 8). The Google OAuth client id is public, not a secret (ADR-0004 §2); with no
 * id every sign-in entry stays hidden and the app is local-only. The e2e fake id exists only in the e2e compile-time
 * branch, so it is absent from `dist/` (its `__nen` marker would fail `scripts/check-dist.ts`).
 */

const E2E_CLIENT_ID = 'nen-e2e.__nen.apps.googleusercontent.com';

/** A trimmed, non-empty client id, else `null`. */
export function normalizeClientId(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * `VITE_GOOGLE_CLIENT_ID` (from an uncommitted `.env.local` or the shell). E2E builds use a fake id instead; a test
 * sets `globalThis.__nenE2eClientId` to `null` (no id) or a string before the app boots. Unit tests (`MODE` `test`)
 * see no id unless they set `globalThis.__nenTestClientId`.
 */
export function readGoogleClientId(): string | null {
  if (import.meta.env.MODE === 'e2e') {
    const override = (globalThis as { __nenE2eClientId?: unknown }).__nenE2eClientId;
    if (override === null) {
      return null;
    }
    return normalizeClientId(override) ?? E2E_CLIENT_ID;
  }
  if (import.meta.env.MODE === 'test') {
    // Unit tests never read a developer's `.env.local`: a test opts in with `globalThis.__nenTestClientId`.
    return normalizeClientId((globalThis as { __nenTestClientId?: unknown }).__nenTestClientId);
  }
  const raw: unknown = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  return normalizeClientId(raw);
}

/** The registered redirect URI: the app's origin plus its base (ADR-0004 §13.1), e.g. `http://localhost:5878/`. */
export function redirectUriFor(origin: string, base: string): string {
  const path = base.startsWith('/') ? base : `/${base}`;
  return `${origin}${path.endsWith('/') ? path : `${path}/`}`;
}

export function readRedirectUri(): string {
  return redirectUriFor(globalThis.location.origin, import.meta.env.BASE_URL);
}
