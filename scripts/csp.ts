/**
 * Exact Content-Security-Policy from ADR-0002 §10.
 * Shared between Vite HTML meta injection (production & e2e builds) and static host header generation (B14).
 * Any change to this policy requires an ADR amendment.
 */
/**
 * Google origins the app may `connect-src` to (ADR-0002 §10). B11w asserts that `DRIVE_ORIGINS` and its
 * auth fetch origins are listed here and amends ADR-0002 §10 if SP1 needs another origin.
 */
export const GOOGLE_CONNECT_ORIGINS = [
  'https://www.googleapis.com',
  'https://oauth2.googleapis.com',
] as const;

export const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  `connect-src 'self' blob: data: ${GOOGLE_CONNECT_ORIGINS.join(' ')}`,
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "manifest-src 'self'",
] as const;

export const CSP_POLICY: string = CSP_DIRECTIVES.join('; ');

/** `frame-ancestors` is ignored in `<meta>` CSP, so it only exists in the HTTP header form. */
export const HTTP_CSP_DIRECTIVES = [...CSP_DIRECTIVES, "frame-ancestors 'none'"] as const;

export const HTTP_CSP_POLICY: string = HTTP_CSP_DIRECTIVES.join('; ');

/**
 * Security headers every static host must send on all paths (`dist/_headers`, ARCH §13).
 * S1 (R2): `Cross-Origin-Opener-Policy: same-origin`, because sign-in is a full-page redirect (ADR-0004 §13.1) and no
 * code opens a popup that must keep its opener (links open with `noopener,noreferrer`).
 */
export const HTTP_SECURITY_HEADERS = [
  `Content-Security-Policy: ${HTTP_CSP_POLICY}`,
  'Referrer-Policy: no-referrer',
  'X-Content-Type-Options: nosniff',
  'Permissions-Policy: microphone=(self), camera=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy: same-origin', // S1 (R2)
] as const;

/**
 * Renders the Netlify / Cloudflare Pages `_headers` file. The service worker, shell and manifest must
 * always revalidate; hashed assets are immutable. The shell is listed as both `/` and `/index.html`:
 * Cloudflare Pages 308-redirects `/index.html` to `/` and serves the shell at `/`, so a rule on
 * `/index.html` alone only reaches the redirect (H2, 2026-12-09). The `/*` block sets no Cache-Control,
 * so no path receives two values joined by a comma.
 */
export function formatHeadersFile(): string {
  const lines: string[] = ['/*'];
  for (const header of HTTP_SECURITY_HEADERS) lines.push(`  ${header}`);
  for (const revalidated of ['/', '/index.html', '/sw.js', '/manifest.webmanifest']) {
    lines.push('', revalidated, '  Cache-Control: no-cache');
  }
  lines.push('', '/assets/*', '  Cache-Control: public, max-age=31536000, immutable', '');
  return lines.join('\n');
}
