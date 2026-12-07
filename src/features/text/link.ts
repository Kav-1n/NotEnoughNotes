/** Link safety: only http, https and mailto links are ever stored, rendered or opened. */
const ALLOWED = new Set(['http:', 'https:', 'mailto:']);

export function isSafeLinkHref(href: unknown): href is string {
  if (typeof href !== 'string') return false;
  const trimmed = href.trim();
  if (
    trimmed === '' ||
    Array.from({ length: trimmed.length }, (_, i) => trimmed.charCodeAt(i)).some((c) => c <= 0x1f)
  )
    return false;
  try {
    return ALLOWED.has(new URL(trimmed).protocol);
  } catch {
    return false;
  }
}

/** Opens a safe link in a new browsing context without a referrer or opener. Returns false when refused. */
export function openSafeLink(
  href: string,
  open: typeof window.open = window.open.bind(window),
): boolean {
  if (!isSafeLinkHref(href)) return false;
  open(href.trim(), '_blank', 'noopener,noreferrer');
  return true;
}
