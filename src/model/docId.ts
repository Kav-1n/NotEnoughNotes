/**
 * Canonical Yjs document identifiers (ADR-0003 §1, ARCHITECTURE §6.2).
 */

export type DocKind = 'lib' | 'prefs' | 'nb' | 'pg';

export type DocId = 'lib' | 'prefs' | `nb:${string}` | `pg:${string}`;

export type ParsedDocId =
  | { readonly kind: 'lib'; readonly docId: 'lib' }
  | { readonly kind: 'prefs'; readonly docId: 'prefs' }
  | { readonly kind: 'nb'; readonly docId: `nb:${string}`; readonly id: string }
  | { readonly kind: 'pg'; readonly docId: `pg:${string}`; readonly id: string };

export function notebookDocId(notebookId: string): `nb:${string}` {
  if (notebookId.length === 0) {
    throw new Error('notebookDocId requires a non-empty notebookId.');
  }
  return `nb:${notebookId}`;
}

export function pageDocId(pageId: string): `pg:${string}` {
  if (pageId.length === 0) {
    throw new Error('pageDocId requires a non-empty pageId.');
  }
  return `pg:${pageId}`;
}

/**
 * Parses `raw` into a known `ParsedDocId`, or returns `null` for unknown kinds or malformed IDs (D3).
 */
export function parseDocId(raw: string): ParsedDocId | null {
  if (raw === 'lib') {
    return { kind: 'lib', docId: 'lib' };
  }
  if (raw === 'prefs') {
    return { kind: 'prefs', docId: 'prefs' };
  }
  if (raw.startsWith('nb:')) {
    const id = raw.slice(3);
    if (id.length === 0 || id.includes(':') || id.includes('/')) {
      return null;
    }
    return { kind: 'nb', docId: raw as `nb:${string}`, id };
  }
  if (raw.startsWith('pg:')) {
    const id = raw.slice(3);
    if (id.length === 0 || id.includes(':') || id.includes('/')) {
      return null;
    }
    return { kind: 'pg', docId: raw as `pg:${string}`, id };
  }
  return null;
}

export function isDocId(value: unknown): value is DocId {
  return typeof value === 'string' && parseDocId(value) !== null;
}
