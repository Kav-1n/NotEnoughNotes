import { describe, expect, it } from 'vitest';
import {
  CSP_DIRECTIVES, // S1
  CSP_POLICY,
  formatHeadersFile,
  GOOGLE_CONNECT_ORIGINS,
  HTTP_CSP_DIRECTIVES, // S1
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
    for (const p of ['/', '/index.html', '/sw.js', '/manifest.webmanifest']) {
      expect(file).toContain(`\n${p}\n  Cache-Control: no-cache`);
    }
    expect(file).toContain('/assets/*\n  Cache-Control: public, max-age=31536000, immutable');
  });

  it('H2: revalidates the shell at "/" too, because Cloudflare Pages serves index.html there', () => {
    // Cloudflare Pages 308-redirects `/index.html` to `/`, so a rule on `/index.html` alone only lands on the
    // redirect and `/` keeps Cloudflare's default `public, max-age=0, must-revalidate` (live check, 2026-12-09).
    const blocks = formatHeadersFile()
      .split('\n\n')
      .map((block) =>
        block
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.length > 0),
      );
    expect(blocks.find(([pattern]) => pattern === '/')).toEqual(['/', 'Cache-Control: no-cache']);
    // The `/*` block carries no Cache-Control, so `/` never receives two values joined by a comma.
    const all = blocks.find(([pattern]) => pattern === '/*') ?? [];
    expect(all.length).toBeGreaterThan(1);
    expect(all.some((line) => line.startsWith('Cache-Control:'))).toBe(false);
  });

  // region S1
  /** The directive's sources, keyed by name (`default-src` → `['self']` with quotes kept). */
  function directives(policy: string): Map<string, readonly string[]> {
    const out = new Map<string, readonly string[]>();
    for (const part of policy.split(';')) {
      const [name = '', ...sources] = part.trim().split(/\s+/);
      expect(out.has(name), `${name} appears once`).toBe(false);
      out.set(name, sources);
    }
    return out;
  }

  it('S1: keeps the ADR-0002 §10 hardening directives strict (no wildcard, no eval, no inline script)', () => {
    const meta = directives(CSP_POLICY);
    expect(meta.get('default-src')).toEqual(["'self'"]);
    expect(meta.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(meta.get('worker-src')).toEqual(["'self'", 'blob:']);
    for (const name of ['object-src', 'base-uri', 'form-action', 'frame-src']) {
      expect(meta.get(name), name).toEqual(["'none'"]);
    }
    // connect-src: the app, blob:/data: (ADR-0002 §10) and exactly the two Google API origins.
    expect(meta.get('connect-src')).toEqual([
      "'self'",
      'blob:',
      'data:',
      ...GOOGLE_CONNECT_ORIGINS,
    ]);
    for (const sources of meta.values()) {
      for (const source of sources) {
        expect(source, 'no wildcard source').not.toContain('*');
        expect(source, 'no plain-http source').not.toMatch(/^http:/);
        expect(["'unsafe-eval'", "'strict-dynamic'", "'unsafe-hashes'"]).not.toContain(source);
      }
    }
    // 'unsafe-inline' exists only for styles (ProseMirror and pdf.js set inline styles; PRD §7.4).
    const inline = [...meta].filter(([, sources]) => sources.includes("'unsafe-inline'"));
    expect(inline.map(([name]) => name)).toEqual(['style-src']);
    expect(CSP_POLICY).toBe(CSP_DIRECTIVES.join('; '));
  });

  it('S1: keeps googleusercontent.com out of connect-src unless ADR-0002 §10 is amended', () => {
    for (const text of [CSP_POLICY, HTTP_CSP_POLICY, GOOGLE_CONNECT_ORIGINS.join(' ')]) {
      expect(text).not.toMatch(/googleusercontent/i);
      expect(text).not.toContain('accounts.google.com');
    }
  });

  it('S1: frame-ancestors exists only in the HTTP form, once, as the last directive', () => {
    expect(directives(CSP_POLICY).has('frame-ancestors')).toBe(false);
    const http = directives(HTTP_CSP_POLICY);
    expect(http.get('frame-ancestors')).toEqual(["'none'"]);
    expect(HTTP_CSP_DIRECTIVES.at(-1)).toBe("frame-ancestors 'none'");
    expect(HTTP_CSP_POLICY.match(/frame-ancestors/g)).toHaveLength(1);
  });

  it('S1 (R2): sends the full H1 security header set, COOP same-origin included, on every path', () => {
    expect([...HTTP_SECURITY_HEADERS].sort()).toEqual(
      [
        `Content-Security-Policy: ${HTTP_CSP_POLICY}`,
        'Cross-Origin-Opener-Policy: same-origin',
        'Permissions-Policy: microphone=(self), camera=(), geolocation=(), payment=(), usb=()',
        'Referrer-Policy: no-referrer',
        'X-Content-Type-Options: nosniff',
      ].sort(),
    );
    const file = formatHeadersFile();
    const global = file.slice(0, file.indexOf('\n\n'));
    expect(global.split('\n')).toEqual(['/*', ...HTTP_SECURITY_HEADERS.map((h) => `  ${h}`)]);
    expect(file.endsWith('\n')).toBe(true);
  });
  // endregion S1
});
