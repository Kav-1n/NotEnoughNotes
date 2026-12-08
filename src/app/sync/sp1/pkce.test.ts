import { describe, expect, it } from 'vitest';
import { base64UrlEncode } from '@/sync/auth';
import {
  accessTokenHash,
  createDpopKey,
  createDpopProof,
  createPkcePair,
  pkceChallenge,
  summarizeTokenBody,
} from './pkce';

const { subtle } = crypto;

function decodePart(part: string | undefined): Record<string, unknown> {
  const base64 = (part ?? '').replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as Record<
    string,
    unknown
  >;
}

function decodeBytes(part: string): Uint8Array<ArrayBuffer> {
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

describe('PKCE', () => {
  it('matches the RFC 7636 appendix B example', async () => {
    await expect(
      pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', subtle),
    ).resolves.toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('makes a 43-character verifier and its challenge from 32 random bytes', async () => {
    const bytes = Uint8Array.from({ length: 32 }, (_, i) => i);
    const pair = await createPkcePair(() => bytes, subtle);
    expect(pair.verifier).toBe(base64UrlEncode(bytes));
    expect(pair.verifier).toMatch(/^[\w-]{43}$/);
    await expect(pkceChallenge(pair.verifier, subtle)).resolves.toBe(pair.challenge);
  });

  it('refuses short random bytes', async () => {
    await expect(createPkcePair(() => new Uint8Array(8), subtle)).rejects.toThrow(/too few bytes/);
  });
});

describe('DPoP', () => {
  it('signs an ES256 proof that the public key in its header verifies', async () => {
    const key = await createDpopKey(subtle);
    expect(Object.keys(key.publicJwk).sort()).toEqual(['crv', 'kty', 'x', 'y']);
    expect(key.privateKey.extractable).toBe(false);
    const ath = await accessTokenHash('ya29.token', subtle);
    const proof = await createDpopProof(
      key,
      {
        htm: 'POST',
        htu: 'https://oauth2.googleapis.com/token',
        jti: 'j-1',
        iat: 1_765_000_000,
        ath,
        nonce: 'n-1',
      },
      subtle,
    );
    const [header, payload, signature] = proof.split('.');
    expect(decodePart(header)).toEqual({ typ: 'dpop+jwt', alg: 'ES256', jwk: key.publicJwk });
    expect(decodePart(payload)).toEqual({
      jti: 'j-1',
      htm: 'POST',
      htu: 'https://oauth2.googleapis.com/token',
      iat: 1_765_000_000,
      ath,
      nonce: 'n-1',
    });
    const publicKey = await subtle.importKey(
      'jwk',
      { ...key.publicJwk, ext: true },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const valid = await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      decodeBytes(signature ?? ''),
      new TextEncoder().encode(`${header ?? ''}.${payload ?? ''}`),
    );
    expect(valid).toBe(true);
  });

  it('leaves out ath and nonce when there are none', async () => {
    const key = await createDpopKey(subtle);
    const proof = await createDpopProof(
      key,
      { htm: 'GET', htu: 'https://x.test/', jti: 'j', iat: 1 },
      subtle,
    );
    expect(Object.keys(decodePart(proof.split('.')[1])).sort()).toEqual([
      'htm',
      'htu',
      'iat',
      'jti',
    ]);
  });
});

describe('summarizeTokenBody', () => {
  it('keeps flags and codes in the evidence and the tokens in the grant only', () => {
    const summary = summarizeTokenBody({
      access_token: 'ya29.a',
      refresh_token: '1//r',
      id_token: 'eyJ.x.y',
      token_type: 'Bearer',
      expires_in: 3599,
      scope: 'openid https://www.googleapis.com/auth/drive.file',
    });
    expect(summary.evidence).toEqual({
      bodyIsJson: true,
      tokenType: 'Bearer',
      expiresIn: 3599,
      scopes: ['openid', 'https://www.googleapis.com/auth/drive.file'],
      accessTokenPresent: true,
      refreshTokenPresent: true,
      idTokenPresent: true,
      error: null,
      errorDescription: null,
    });
    expect(JSON.stringify(summary.evidence)).not.toMatch(/ya29|1\/\/r|eyJ/);
    expect(summary.grant).toEqual({
      accessToken: 'ya29.a',
      refreshToken: '1//r',
      idToken: 'eyJ.x.y',
      tokenType: 'Bearer',
      expiresIn: 3599,
    });
  });

  it('reports an error answer without a grant', () => {
    const summary = summarizeTokenBody({
      error: 'invalid_request',
      error_description: `client_secret is missing.${'x'.repeat(300)}`,
      expires_in: Number.NaN,
    });
    expect(summary.grant).toBeNull();
    expect(summary.evidence).toMatchObject({
      error: 'invalid_request',
      accessTokenPresent: false,
      expiresIn: null,
    });
    const description = summary.evidence.errorDescription;
    expect(typeof description === 'string' ? description : '').toHaveLength(200);
  });

  it('marks a body that is not a JSON object', () => {
    expect(summarizeTokenBody('nope')).toEqual({ evidence: { bodyIsJson: false }, grant: null });
    expect(summarizeTokenBody([1])).toEqual({ evidence: { bodyIsJson: false }, grant: null });
    expect(summarizeTokenBody(null)).toEqual({ evidence: { bodyIsJson: false }, grant: null });
  });
});
