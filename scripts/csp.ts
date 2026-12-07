/**
 * Exact Content-Security-Policy from ADR-0002 §10.
 * Shared between Vite HTML meta injection (production & e2e builds) and static host header generation (B14).
 * Any change to this policy requires an ADR amendment.
 */
export const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' blob: data: https://www.googleapis.com https://oauth2.googleapis.com",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "manifest-src 'self'",
] as const;

export const CSP_POLICY: string = CSP_DIRECTIVES.join('; ');
