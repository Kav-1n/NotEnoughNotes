/**
 * ADR-0002 §4 hash routes: parsing, formatting, percent-encoding, and canonical validation.
 */

export const SETTINGS_SECTIONS = [
  'general',
  'pencil',
  'gestures',
  'toolbar',
  'sync',
  'recognition',
  'help',
  'about',
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

const SETTINGS_SECTION_SET: ReadonlySet<string> = new Set(SETTINGS_SECTIONS);

export type Route =
  | { readonly kind: 'library'; readonly folderId?: string; readonly query?: string }
  | { readonly kind: 'tag'; readonly tagId: string }
  // region B9b
  | { readonly kind: 'view'; readonly viewId: string }
  // endregion B9b
  | { readonly kind: 'starred' }
  | { readonly kind: 'recent' }
  | { readonly kind: 'trash' }
  | { readonly kind: 'editor'; readonly notebookId: string; readonly pageId?: string }
  | { readonly kind: 'settings'; readonly section: SettingsSection }
  | {
      readonly kind: 'gallery';
      readonly fixture: string;
      readonly params?: Readonly<Record<string, string>>;
    };

export type ScreenKind = 'library' | 'editor' | 'settings' | 'gallery';

export function screenKindForRoute(route: Route): ScreenKind {
  switch (route.kind) {
    case 'library':
    case 'tag':
    case 'view': // region B9b / endregion B9b
    case 'starred':
    case 'recent':
    case 'trash':
      return 'library';
    case 'editor':
      return 'editor';
    case 'settings':
      return 'settings';
    case 'gallery':
      return 'gallery';
  }
}

export function isLibraryFamilyRoute(route: Route): boolean {
  return screenKindForRoute(route) === 'library';
}

export interface ParseHashOptions {
  readonly allowGallery?: boolean;
}

export interface ParsedHashResult {
  readonly route: Route;
  /** True when the input hash was garbage, had unknown params, or normalized an invalid section. */
  readonly normalized: boolean;
}

function safeDecode(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function parseQueryString(rawQuery: string): {
  readonly params: Map<string, string>;
  readonly malformed: boolean;
} {
  const params = new Map<string, string>();
  if (!rawQuery) {
    return { params, malformed: false };
  }
  let malformed = false;
  for (const part of rawQuery.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    const rawKey = eqIdx === -1 ? part : part.slice(0, eqIdx);
    const rawVal = eqIdx === -1 ? '' : part.slice(eqIdx + 1);
    const key = safeDecode(rawKey);
    const val = safeDecode(rawVal);
    if (key === null || val === null) {
      malformed = true;
      continue;
    }
    params.set(key, val);
  }
  return { params, malformed };
}

export function parseHashDetailed(
  rawHash: string,
  options: ParseHashOptions = {},
): ParsedHashResult {
  const allowGallery = options.allowGallery === true;
  const trimmed = rawHash.trim();

  if (trimmed === '' || trimmed === '#' || trimmed === '#/') {
    return {
      route: { kind: 'library' },
      normalized: trimmed !== '#/',
    };
  }

  const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (!withoutHash.startsWith('/')) {
    return { route: { kind: 'library' }, normalized: true };
  }

  const qIdx = withoutHash.indexOf('?');
  const pathPart = qIdx === -1 ? withoutHash : withoutHash.slice(0, qIdx);
  const queryPart = qIdx === -1 ? '' : withoutHash.slice(qIdx + 1);
  const { params, malformed } = parseQueryString(queryPart);

  const segments = pathPart.split('/').filter((s) => s.length > 0);

  // Root library: `#/` with optional `folder` and `q`
  if (segments.length === 0) {
    const folderId = params.get('folder');
    const query = params.get('q');
    const allowedCount = (folderId !== undefined ? 1 : 0) + (query !== undefined ? 1 : 0);
    const hadExtraParams = params.size > allowedCount || malformed;
    const route: Route = {
      kind: 'library',
      ...(folderId !== undefined && folderId.length > 0 ? { folderId } : {}),
      ...(query !== undefined && query.length > 0 ? { query } : {}),
    };
    const canonical = formatRoute(route);
    return {
      route,
      normalized: hadExtraParams || trimmed !== canonical,
    };
  }

  const first = segments[0];

  if (first === 'starred' && segments.length === 1) {
    const route: Route = { kind: 'starred' };
    return { route, normalized: params.size > 0 || trimmed !== formatRoute(route) };
  }

  if (first === 'recent' && segments.length === 1) {
    const route: Route = { kind: 'recent' };
    return { route, normalized: params.size > 0 || trimmed !== formatRoute(route) };
  }

  if (first === 'trash' && segments.length === 1) {
    const route: Route = { kind: 'trash' };
    return { route, normalized: params.size > 0 || trimmed !== formatRoute(route) };
  }

  if (first === 'tag' && segments.length === 2 && segments[1]) {
    const tagId = safeDecode(segments[1]);
    if (tagId === null || tagId.length === 0) {
      return { route: { kind: 'library' }, normalized: true };
    }
    const route: Route = { kind: 'tag', tagId };
    return { route, normalized: params.size > 0 || trimmed !== formatRoute(route) };
  }

  // region B9b
  if (first === 'view' && segments.length === 2 && segments[1]) {
    const viewId = safeDecode(segments[1]);
    if (viewId === null || viewId.length === 0) {
      return { route: { kind: 'library' }, normalized: true };
    }
    const route: Route = { kind: 'view', viewId };
    return { route, normalized: params.size > 0 || trimmed !== formatRoute(route) };
  }
  // endregion B9b

  if (first === 'n' && segments.length === 2 && segments[1]) {
    const notebookId = safeDecode(segments[1]);
    if (notebookId === null || notebookId.length === 0) {
      return { route: { kind: 'library' }, normalized: true };
    }
    const pageId = params.get('page');
    const route: Route = {
      kind: 'editor',
      notebookId,
      ...(pageId !== undefined && pageId.length > 0 ? { pageId } : {}),
    };
    const allowedCount = pageId !== undefined ? 1 : 0;
    return {
      route,
      normalized: params.size > allowedCount || malformed || trimmed !== formatRoute(route),
    };
  }

  if (first === 'settings' && segments.length <= 2) {
    const rawSec = segments[1] ? safeDecode(segments[1]) : null;
    const isValid = rawSec !== null && SETTINGS_SECTION_SET.has(rawSec);
    const section: SettingsSection = isValid ? (rawSec as SettingsSection) : 'general';
    const route: Route = { kind: 'settings', section };
    return {
      route,
      normalized: !isValid || params.size > 0 || trimmed !== formatRoute(route),
    };
  }

  if (allowGallery && first === '__gallery' && segments.length >= 2) {
    const decodedRest: string[] = [];
    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg) continue;
      const dec = safeDecode(seg);
      if (dec === null) {
        return { route: { kind: 'library' }, normalized: true };
      }
      decodedRest.push(dec);
    }
    const fixture = decodedRest.join('/');
    if (!fixture) {
      return { route: { kind: 'library' }, normalized: true };
    }
    const paramObj: Record<string, string> = {};
    for (const [k, v] of params.entries()) {
      paramObj[k] = v;
    }
    const route: Route = {
      kind: 'gallery',
      fixture,
      ...(params.size > 0 ? { params: paramObj } : {}),
    };
    return { route, normalized: malformed };
  }

  // Garbage / unknown route -> `#/`
  return { route: { kind: 'library' }, normalized: true };
}

export function parseHash(rawHash: string, options: ParseHashOptions = {}): Route {
  return parseHashDetailed(rawHash, options).route;
}

export function formatRoute(route: Route): string {
  switch (route.kind) {
    case 'library': {
      const parts: string[] = [];
      if (route.folderId !== undefined && route.folderId.length > 0) {
        parts.push(`folder=${encodeURIComponent(route.folderId)}`);
      }
      if (route.query !== undefined && route.query.length > 0) {
        parts.push(`q=${encodeURIComponent(route.query)}`);
      }
      return parts.length > 0 ? `#/?${parts.join('&')}` : '#/';
    }
    case 'tag':
      return `#/tag/${encodeURIComponent(route.tagId)}`;
    // region B9b
    case 'view':
      return `#/view/${encodeURIComponent(route.viewId)}`;
    // endregion B9b
    case 'starred':
      return '#/starred';
    case 'recent':
      return '#/recent';
    case 'trash':
      return '#/trash';
    case 'editor': {
      const base = `#/n/${encodeURIComponent(route.notebookId)}`;
      if (route.pageId !== undefined && route.pageId.length > 0) {
        return `${base}?page=${encodeURIComponent(route.pageId)}`;
      }
      return base;
    }
    case 'settings':
      return `#/settings/${encodeURIComponent(route.section)}`;
    case 'gallery': {
      const encodedPath = route.fixture
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      const entries = route.params ? Object.entries(route.params) : [];
      if (entries.length === 0) {
        return `#/__gallery/${encodedPath}`;
      }
      const query = entries
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&');
      return `#/__gallery/${encodedPath}?${query}`;
    }
  }
}

export function routesEqual(a: Route, b: Route): boolean {
  return formatRoute(a) === formatRoute(b);
}
