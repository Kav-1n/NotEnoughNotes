import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeClientId, readGoogleClientId, readRedirectUri, redirectUriFor } from './env';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('normalizeClientId', () => {
  it('keeps a trimmed id and refuses empty or non-string values', () => {
    expect(normalizeClientId(' 123-abc.apps.googleusercontent.com \n')).toBe(
      '123-abc.apps.googleusercontent.com',
    );
    expect(normalizeClientId('')).toBeNull();
    expect(normalizeClientId('   ')).toBeNull();
    expect(normalizeClientId(undefined)).toBeNull();
    expect(normalizeClientId(42)).toBeNull();
  });
});

describe('readGoogleClientId', () => {
  it('reads VITE_GOOGLE_CLIENT_ID and hides sign-in without one', () => {
    vi.stubEnv('MODE', 'production');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', ' id-1.apps.googleusercontent.com ');
    expect(readGoogleClientId()).toBe('id-1.apps.googleusercontent.com');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    expect(readGoogleClientId()).toBeNull();
  });

  it('uses the e2e fake id, or a per-test override, only in e2e builds', () => {
    vi.stubEnv('MODE', 'e2e');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    expect(readGoogleClientId()).toMatch(/\.apps\.googleusercontent\.com$/);
    vi.stubGlobal('__nenE2eClientId', null);
    expect(readGoogleClientId()).toBeNull();
    vi.stubGlobal('__nenE2eClientId', 'other.apps.googleusercontent.com');
    expect(readGoogleClientId()).toBe('other.apps.googleusercontent.com');
  });

  it('ignores VITE_GOOGLE_CLIENT_ID in unit tests unless a test sets its own id', () => {
    vi.stubEnv('MODE', 'test');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'dev-local.apps.googleusercontent.com');
    expect(readGoogleClientId()).toBeNull();
    vi.stubGlobal('__nenTestClientId', ' test.apps.googleusercontent.com ');
    expect(readGoogleClientId()).toBe('test.apps.googleusercontent.com');
  });
});

describe('redirect URI', () => {
  it('is the origin plus the base with one trailing slash', () => {
    expect(redirectUriFor('http://localhost:5878', '/')).toBe('http://localhost:5878/');
    expect(redirectUriFor('https://kav1n.example', '/nen/')).toBe('https://kav1n.example/nen/');
    expect(redirectUriFor('https://kav1n.example', 'nen')).toBe('https://kav1n.example/nen/');
  });

  it('reads the current origin and BASE_URL', () => {
    vi.stubEnv('BASE_URL', '/');
    vi.stubGlobal('location', { origin: 'http://localhost:5878' });
    expect(readRedirectUri()).toBe('http://localhost:5878/');
  });
});
