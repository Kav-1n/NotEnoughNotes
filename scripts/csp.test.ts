import { describe, expect, it } from 'vitest';
import {
  CSP_POLICY,
  formatHeadersFile,
  GOOGLE_CONNECT_ORIGINS,
  HTTP_CSP_POLICY,
  HTTP_SECURITY_HEADERS,
} from './csp.ts';

describe('scripts/csp.ts (single CSP source)', () => {
  it('keeps the ADR-0002 §10 meta policy byte-identical', () => {
    expect(CSP_POLICY).toBe(
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' blob: data:; font-src 'self' data:; media-src 'self' blob:; worker-src 'self' blob:; " +
        "connect-src 'self' blob: data: https://www.googleapis.com https://oauth2.googleapis.com; " +
        "frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; manifest-src 'self'",
    );
  });

  it('builds connect-src from GOOGLE_CONNECT_ORIGINS', () => {
    expect(GOOGLE_CONNECT_ORIGINS).toEqual([
      'https://www.googleapis.com',
      'https://oauth2.googleapis.com',
    ]);
    for (const origin of GOOGLE_CONNECT_ORIGINS) expect(CSP_POLICY).toContain(origin);
  });

  it('adds frame-ancestors only to the HTTP policy', () => {
    expect(CSP_POLICY).not.toContain('frame-ancestors');
    expect(HTTP_CSP_POLICY).toBe(`${CSP_POLICY}; frame-ancestors 'none'`);
    expect(HTTP_SECURITY_HEADERS).toContain('Referrer-Policy: no-referrer');
  });

  it('renders the _headers file with cache rules', () => {
    const file = formatHeadersFile();
    expect(file.startsWith('/*\n')).toBe(true);
    expect(file).toContain(`Content-Security-Policy: ${HTTP_CSP_POLICY}`);
    expect(file).toContain('X-Content-Type-Options: nosniff');
    expect(file).toContain(
      'Permissions-Policy: microphone=(self), camera=(), geolocation=(), payment=(), usb=()',
    );
    for (const p of ['/index.html', '/sw.js', '/manifest.webmanifest']) {
      expect(file).toContain(`\n${p}\n  Cache-Control: no-cache`);
    }
    expect(file).toContain('/assets/*\n  Cache-Control: public, max-age=31536000, immutable');
  });
});
