/**
 * Drive file names (ADR-0004 §3). Names are for humans only: every lookup uses `appProperties`,
 * so duplicate names are harmless. `:` (in doc ids such as `nb:…`) becomes `_`.
 */

function safe(part: string): string {
  return part.replace(/[:/\\]/g, '_');
}

/** `<doc>.<deviceId>.<n>.nenlog` */
export function logName(doc: string, deviceId: string, n: number): string {
  return `${safe(doc)}.${safe(deviceId)}.${String(n)}.nenlog`;
}

/** `<doc>.<deviceId>.<n>.nensnap` */
export function snapName(doc: string, deviceId: string, n: number): string {
  return `${safe(doc)}.${safe(deviceId)}.${String(n)}.nensnap`;
}

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/svg+xml': '.svg',
  'application/pdf': '.pdf',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/mpeg': '.mp3',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
};

/** Extension for a mime type, or `''` when unknown. */
export function extensionForMime(mime: string): string {
  const base = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  return EXTENSIONS[base] ?? '';
}

// B11v: version manifests (V8).
/** `<notebookId>.<deviceId>.<n>.nenver` in `sync/v1/versions/`. */
export function verName(notebookId: string, deviceId: string, n: number): string {
  return `${safe(notebookId)}.${safe(deviceId)}.${String(n)}.nenver`;
}
// End B11v.

/** `<sha256>[.ext]` */
export function blobName(sha256: string, mime: string): string {
  return `${sha256}${extensionForMime(mime)}`;
}

/** `<deviceId>.json` in `sync/v1/devices/`. */
export function deviceFileName(deviceId: string): string {
  return `${safe(deviceId)}.json`;
}

/**
 * `Exports/<title>.pdf`. The title is the user's notebook title; it only ever reaches Drive as
 * this file name and never appears in logs, errors or diagnostics.
 */
export function exportName(title: string): string {
  const cleaned = Array.from(title, (ch) => (ch === '/' || ch === '\\' || ch < ' ' ? ' ' : ch))
    .join('')
    .trim();
  return `${cleaned.length > 0 ? cleaned.slice(0, 200) : 'Notebook'}.pdf`;
}
