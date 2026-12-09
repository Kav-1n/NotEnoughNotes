import { type DocId, parseDocId } from '@/model';
import { MAX_BACKUP_DOC_BYTES, MAX_BACKUP_MANIFEST_BYTES, MAX_DOC_ID_LENGTH } from './limits';
import {
  type BackupFormat,
  BackupImportError,
  type BackupManifestBlob,
  type BackupManifestDoc,
} from './types';
import type { ZipDirectory, ZipEntry } from './zipReader';

/**
 * Archive layout and manifest checks shared by the `.nenbackup` and `.nen` importers (B11v Deliverable 3, guards
 * 1–3 and the manifest part of verification). Everything here works on the central directory and `manifest.json`
 * alone, so it runs before any document or blob entry is read.
 */

export const MANIFEST_NAME = 'manifest.json';
const SHA256_RE = /^[0-9a-f]{64}$/;
const SAFE_DOC_ID_RE = /^[A-Za-z0-9:_-]+$/;
const MAX_MIME_LENGTH = 255;

/** True for `lib`, `prefs`, `nb:<id>` and `pg:<id>` with a safe id of at most `MAX_DOC_ID_LENGTH` characters. */
export function isSafeDocId(raw: string): raw is DocId {
  if (!SAFE_DOC_ID_RE.test(raw)) return false;
  const parsed = parseDocId(raw);
  if (parsed === null) return false;
  return parsed.kind === 'lib' || parsed.kind === 'prefs' || parsed.id.length <= MAX_DOC_ID_LENGTH;
}

/** The archive's entries by role. */
export interface ArchiveLayout {
  readonly manifest: ZipEntry;
  readonly docs: ReadonlyMap<DocId, ZipEntry>;
  readonly blobs: ReadonlyMap<string, ZipEntry>;
}

/**
 * Path whitelist and per-entry size limits: only `manifest.json` (at most 4 MiB), `docs/<docId>.ybin` (a valid doc
 * id, at most 64 MiB) and `blobs/<sha256>` (64 lowercase hex digits). Anything else, including `..`, a leading `/`,
 * a backslash, a directory entry or an unknown file, is `badPath`. Names are already unique.
 */
export function classifyEntries(dir: ZipDirectory): ArchiveLayout {
  let manifest: ZipEntry | null = null;
  const docs = new Map<DocId, ZipEntry>();
  const blobs = new Map<string, ZipEntry>();
  for (const entry of dir.entries) {
    const { name } = entry;
    if (name === MANIFEST_NAME) {
      if (entry.size > MAX_BACKUP_MANIFEST_BYTES) {
        throw new BackupImportError(
          'entryTooLarge',
          `manifest.json is ${String(entry.size)} bytes.`,
        );
      }
      manifest = entry;
    } else if (name.startsWith('docs/') && name.endsWith('.ybin')) {
      const docId = name.slice('docs/'.length, -'.ybin'.length);
      if (!isSafeDocId(docId)) {
        throw new BackupImportError('badPath', `Unexpected document entry "${name}".`);
      }
      if (entry.size > MAX_BACKUP_DOC_BYTES) {
        throw new BackupImportError('entryTooLarge', `"${name}" is ${String(entry.size)} bytes.`);
      }
      docs.set(docId, entry);
    } else if (name.startsWith('blobs/') && SHA256_RE.test(name.slice('blobs/'.length))) {
      blobs.set(name.slice('blobs/'.length), entry);
    } else {
      throw new BackupImportError('badPath', `Unexpected entry "${name}".`);
    }
  }
  if (manifest === null)
    throw new BackupImportError('manifest', 'The archive has no manifest.json.');
  return { manifest, docs, blobs };
}

/** A manifest that passed every shape check. */
export interface ValidatedManifest {
  readonly format: BackupFormat;
  readonly appVersion: string;
  readonly exportedAt: number;
  readonly totalBytes: number;
  readonly docs: readonly BackupManifestDoc[];
  readonly blobs: readonly BackupManifestBlob[];
  /** `.nen` only: the exported notebook's title and cover. */
  readonly notebook: { readonly title: string; readonly cover: unknown } | null;
}

function manifestError(detail: string): BackupImportError {
  return new BackupImportError('manifest', detail);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function readDocs(raw: unknown): BackupManifestDoc[] {
  if (!Array.isArray(raw)) throw manifestError('"docs" is not a list.');
  const seen = new Set<string>();
  return raw.map((item: unknown, index): BackupManifestDoc => {
    if (
      !isRecord(item) ||
      typeof item.docId !== 'string' ||
      !isSafeDocId(item.docId) ||
      typeof item.sha256 !== 'string' ||
      !SHA256_RE.test(item.sha256) ||
      !isSize(item.bytes)
    ) {
      throw manifestError(`Document ${String(index)} is malformed.`);
    }
    if (seen.has(item.docId)) throw manifestError(`Document "${item.docId}" is listed twice.`);
    seen.add(item.docId);
    return { docId: item.docId, sha256: item.sha256, bytes: item.bytes };
  });
}

function readBlobs(raw: unknown): BackupManifestBlob[] {
  if (!Array.isArray(raw)) throw manifestError('"blobs" is not a list.');
  const seen = new Set<string>();
  return raw.map((item: unknown, index): BackupManifestBlob => {
    if (
      !isRecord(item) ||
      typeof item.sha256 !== 'string' ||
      !SHA256_RE.test(item.sha256) ||
      typeof item.mime !== 'string' ||
      item.mime.length > MAX_MIME_LENGTH ||
      !isSize(item.bytes)
    ) {
      throw manifestError(`Blob ${String(index)} is malformed.`);
    }
    if (seen.has(item.sha256)) throw manifestError(`Blob "${item.sha256}" is listed twice.`);
    seen.add(item.sha256);
    return { sha256: item.sha256, mime: item.mime, bytes: item.bytes };
  });
}

function countKinds(
  docs: readonly BackupManifestDoc[],
): Record<'lib' | 'prefs' | 'nb' | 'pg', number> {
  const counts = { lib: 0, prefs: 0, nb: 0, pg: 0 };
  for (const doc of docs) {
    const parsed = parseDocId(doc.docId);
    if (parsed !== null) counts[parsed.kind] += 1;
  }
  return counts;
}

/**
 * Parses `manifest.json` (UTF-8 JSON) and checks its shape: format `nenbackup` or `nen`, version 1, safe sizes,
 * SHA-256 hex digests, unique ids, and the document kinds each format allows (a backup has exactly one `lib`, at
 * most one `prefs` and any `nb:`/`pg:` docs; a `.nen` has exactly one `nb:` doc, its pages and its library entry).
 */
export function parseManifest(bytes: Uint8Array): ValidatedManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw manifestError('manifest.json is not UTF-8 JSON.');
  }
  if (!isRecord(raw)) throw manifestError('manifest.json is not an object.');
  const { format } = raw;
  if (format !== 'nenbackup' && format !== 'nen') throw manifestError('Unknown archive format.');
  if (raw.version !== 1) throw manifestError('Unsupported archive version.');
  if (typeof raw.appVersion !== 'string') throw manifestError('"appVersion" is missing.');
  if (typeof raw.exportedAt !== 'number' || !Number.isFinite(raw.exportedAt)) {
    throw manifestError('"exportedAt" is missing.');
  }
  if (!isSize(raw.totalBytes)) throw manifestError('"totalBytes" is missing.');
  if (raw.omitted !== undefined && !Array.isArray(raw.omitted)) {
    throw manifestError('"omitted" is not a list.');
  }
  const docs = readDocs(raw.docs);
  const blobs = readBlobs(raw.blobs);
  const kinds = countKinds(docs);
  let notebook: ValidatedManifest['notebook'] = null;
  if (format === 'nenbackup') {
    if (kinds.lib !== 1 || kinds.prefs > 1) {
      throw manifestError('A library backup needs exactly one library document.');
    }
  } else {
    if (kinds.lib !== 0 || kinds.prefs !== 0 || kinds.nb !== 1) {
      throw manifestError('A notebook export needs exactly one notebook document.');
    }
    const { entry } = raw;
    if (!isRecord(entry) || typeof entry.title !== 'string') {
      throw manifestError('The notebook entry is missing.');
    }
    notebook = { title: entry.title, cover: entry.cover };
  }
  return {
    format,
    appVersion: raw.appVersion,
    exportedAt: raw.exportedAt,
    totalBytes: raw.totalBytes,
    docs,
    blobs,
    notebook,
  };
}

/**
 * The manifest must describe the archive exactly: one entry per listed doc and blob plus `manifest.json`, each with
 * the listed size, and `totalBytes` equal to the sum of every entry's size (V12: a count that differs from the
 * inventory is refused before any document or blob is read).
 */
export function checkInventory(
  dir: ZipDirectory,
  layout: ArchiveLayout,
  manifest: ValidatedManifest,
): void {
  const expected = 1 + manifest.docs.length + manifest.blobs.length;
  if (dir.entries.length !== expected) {
    throw manifestError(
      `The archive has ${String(dir.entries.length)} entries; the manifest lists ${String(expected)}.`,
    );
  }
  for (const doc of manifest.docs) {
    const entry = layout.docs.get(doc.docId);
    if (entry?.size !== doc.bytes) {
      throw manifestError(`Document "${doc.docId}" is missing or has another size.`);
    }
  }
  for (const blob of manifest.blobs) {
    const entry = layout.blobs.get(blob.sha256);
    if (entry?.size !== blob.bytes) {
      throw manifestError(`Blob "${blob.sha256}" is missing or has another size.`);
    }
  }
  if (manifest.totalBytes !== dir.totalSize) {
    throw manifestError('"totalBytes" differs from the archive.');
  }
}
