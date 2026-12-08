import { base64UrlEncode } from '@/sync/auth';
import type { Sp1Evidence } from './report';

/**
 * Code + PKCE and DPoP helpers for the SP1a check page (ADR-0004 §13.3: "authorization code + PKCE (+ DPoP with a
 * non-extractable WebCrypto key, if Google supports it)"). Only SP1a uses them; nothing here stores a token.
 */

const encoder = new TextEncoder();

export interface PkcePair {
  readonly verifier: string;
  readonly challenge: string;
}

/** RFC 7636 S256: base64url(SHA-256(ASCII verifier)). */
export async function pkceChallenge(verifier: string, subtle: SubtleCrypto): Promise<string> {
  const digest = await subtle.digest('SHA-256', encoder.encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

/** A 43-character verifier from 32 random bytes, and its S256 challenge. */
export async function createPkcePair(
  randomBytes: (length: number) => Uint8Array,
  subtle: SubtleCrypto,
): Promise<PkcePair> {
  const bytes = randomBytes(32);
  if (bytes.length < 32) {
    throw new Error('sp1: randomBytes returned too few bytes');
  }
  const verifier = base64UrlEncode(bytes.subarray(0, 32));
  return { verifier, challenge: await pkceChallenge(verifier, subtle) };
}

export interface DpopKey {
  readonly privateKey: CryptoKey;
  /** The public key as a JWK (`kty`, `crv`, `x`, `y` only). */
  readonly publicJwk: Readonly<Record<string, string>>;
}

/** An ECDSA P-256 key pair whose private key is not extractable (RFC 9449 with ES256). */
export async function createDpopKey(subtle: SubtleCrypto): Promise<DpopKey> {
  const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
    'verify',
  ]);
  const jwk = await subtle.exportKey('jwk', pair.publicKey);
  const publicJwk: Record<string, string> = {};
  for (const key of ['kty', 'crv', 'x', 'y'] as const) {
    const value = jwk[key];
    if (typeof value === 'string') {
      publicJwk[key] = value;
    }
  }
  return { privateKey: pair.privateKey, publicJwk };
}

export interface DpopClaims {
  readonly htm: string;
  readonly htu: string;
  readonly jti: string;
  /** Seconds since the epoch. */
  readonly iat: number;
  /** base64url(SHA-256(access token)) when the proof goes with an access token. */
  readonly ath?: string | undefined;
  readonly nonce?: string | undefined;
}

function base64UrlJson(value: unknown): string {
  return base64UrlEncode(encoder.encode(JSON.stringify(value)));
}

/** A DPoP proof JWT (`typ: dpop+jwt`, ES256, public JWK in the header; RFC 9449 §4.2). */
export async function createDpopProof(
  key: DpopKey,
  claims: DpopClaims,
  subtle: SubtleCrypto,
): Promise<string> {
  const header = { typ: 'dpop+jwt', alg: 'ES256', jwk: key.publicJwk };
  const payload: Record<string, string | number> = {
    jti: claims.jti,
    htm: claims.htm,
    htu: claims.htu,
    iat: claims.iat,
  };
  if (claims.ath !== undefined) {
    payload.ath = claims.ath;
  }
  if (claims.nonce !== undefined) {
    payload.nonce = claims.nonce;
  }
  const signingInput = `${base64UrlJson(header)}.${base64UrlJson(payload)}`;
  // WebCrypto ECDSA signatures are already r||s (IEEE P1363), the JWS ES256 form.
  const signature = await subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key.privateKey,
    encoder.encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

/** RFC 9449 `ath`: base64url(SHA-256(ASCII access token)). */
export async function accessTokenHash(token: string, subtle: SubtleCrypto): Promise<string> {
  const digest = await subtle.digest('SHA-256', encoder.encode(token));
  return base64UrlEncode(new Uint8Array(digest));
}

/** Tokens from a token endpoint answer; held in memory only, never in a report. */
export interface TokenGrant {
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly idToken: string | null;
  readonly tokenType: string | null;
  readonly expiresIn: number | null;
}

export interface TokenBodySummary {
  readonly evidence: Sp1Evidence;
  readonly grant: TokenGrant | null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Splits a token endpoint answer into report-safe evidence (flags and codes) and the in-memory grant. */
export function summarizeTokenBody(body: unknown): TokenBodySummary {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { evidence: { bodyIsJson: false }, grant: null };
  }
  const record = body as Record<string, unknown>;
  const accessToken = text(record.access_token);
  const refreshToken = text(record.refresh_token);
  const idToken = text(record.id_token);
  const tokenType = text(record.token_type);
  const expiresIn =
    typeof record.expires_in === 'number' && Number.isFinite(record.expires_in)
      ? record.expires_in
      : null;
  const scopes = (text(record.scope) ?? '').split(' ').filter((scope) => scope.length > 0);
  const description = text(record.error_description);
  const evidence: Sp1Evidence = {
    bodyIsJson: true,
    tokenType,
    expiresIn,
    scopes,
    accessTokenPresent: accessToken !== null,
    refreshTokenPresent: refreshToken !== null,
    idTokenPresent: idToken !== null,
    error: text(record.error),
    errorDescription: description === null ? null : description.slice(0, 200),
  };
  return {
    evidence,
    grant:
      accessToken === null ? null : { accessToken, refreshToken, idToken, tokenType, expiresIn },
  };
}
