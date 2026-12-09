import { parseDocId } from '@/model';

/**
 * The JSON payload of a Drive version manifest (B11v V8; ADR-0004 §11, kind 3 container): one notebook's state at a
 * moment, named by the confirmed `.nensnap` of every doc that had Drive files then, plus every blob those docs
 * reference. `encodeDriveManifest` writes the fields in a fixed order; `parseDriveManifest` validates everything it
 * reads, ignores unknown fields (newer builds may add some) and returns `null` for anything malformed, so a corrupt
 * manifest is inert: it is never restored and pins nothing.
 */

export const DRIVE_VERSION_MAX_ID = 128;
export const DRIVE_VERSION_MAX_TITLE = 4096;
export const DRIVE_VERSION_MAX_DEVICE_NAME = 256;
export const DRIVE_VERSION_MAX_FILE_ID = 256;

const SHA256_RE = /^[0-9a-f]{64}$/;

export interface DriveVersionSnapshotRef {
  readonly fileId: string;
  /** SHA-256 of the stored `.nensnap` bytes (its `sha` appProperty). */
  readonly sha256: string;
}

export interface DriveVersionManifest {
  readonly versionId: string;
  readonly notebookId: string;
  readonly title: string;
  /** Device clock (ms) when the manifest was built; rows show it. Retention uses Drive's `createdTime`. */
  readonly createdAt: number;
  readonly deviceId: string;
  readonly deviceName: string;
  /** `nb:<notebookId>` always; `pg:<id>` for every kept page that had Drive files. */
  readonly snapshots: Readonly<Record<string, DriveVersionSnapshotRef>>;
  /** Sorted, unique lowercase SHA-256 hex values. */
  readonly blobs: readonly string[];
}

export interface DriveManifestExpectations {
  /** The `nb` appProperty (and container header) the manifest must name. */
  readonly notebookId: string;
  /** The `dev` appProperty the manifest must name. */
  readonly deviceId: string;
}

function isBoundedString(value: unknown, max: number, allowEmpty: boolean): value is string {
  return typeof value === 'string' && value.length <= max && (allowEmpty || value.length > 0);
}

/** UTF-8 JSON bytes of `manifest`, fields in a fixed order (snapshot keys and blobs sorted). */
export function encodeDriveManifest(manifest: DriveVersionManifest): Uint8Array {
  const snapshots: Record<string, DriveVersionSnapshotRef> = {};
  for (const docId of Object.keys(manifest.snapshots).sort()) {
    const ref = manifest.snapshots[docId];
    if (ref !== undefined) {
      snapshots[docId] = { fileId: ref.fileId, sha256: ref.sha256 };
    }
  }
  const ordered = {
    versionId: manifest.versionId,
    notebookId: manifest.notebookId,
    title: manifest.title,
    createdAt: manifest.createdAt,
    deviceId: manifest.deviceId,
    deviceName: manifest.deviceName,
    snapshots,
    blobs: [...new Set(manifest.blobs)].sort(),
  };
  return new TextEncoder().encode(JSON.stringify(ordered));
}

function parseSnapshots(
  raw: unknown,
  notebookId: string,
): Record<string, DriveVersionSnapshotRef> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const out: Record<string, DriveVersionSnapshotRef> = {};
  let hasNotebook = false;
  for (const [docId, value] of Object.entries(raw as Record<string, unknown>)) {
    const parsed = parseDocId(docId);
    if (parsed === null || (parsed.kind !== 'nb' && parsed.kind !== 'pg')) {
      return null;
    }
    if (parsed.kind === 'nb') {
      if (parsed.id !== notebookId) {
        return null;
      }
      hasNotebook = true;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return null;
    }
    const ref = value as Record<string, unknown>;
    if (
      !isBoundedString(ref.fileId, DRIVE_VERSION_MAX_FILE_ID, false) ||
      typeof ref.sha256 !== 'string' ||
      !SHA256_RE.test(ref.sha256)
    ) {
      return null;
    }
    out[docId] = { fileId: ref.fileId, sha256: ref.sha256 };
  }
  return hasNotebook ? out : null;
}

function parseBlobs(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== 'string' || !SHA256_RE.test(value) || seen.has(value)) {
      return null;
    }
    seen.add(value);
  }
  return [...seen].sort();
}

/**
 * The manifest in `payload` (strict UTF-8 JSON), or `null` when anything is malformed or it names another notebook or
 * device than its appProperties.
 */
export function parseDriveManifest(
  payload: Uint8Array,
  expected: DriveManifestExpectations,
): DriveVersionManifest | null {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload));
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  if (
    !isBoundedString(r.versionId, DRIVE_VERSION_MAX_ID, false) ||
    r.notebookId !== expected.notebookId ||
    !isBoundedString(r.title, DRIVE_VERSION_MAX_TITLE, true) ||
    typeof r.createdAt !== 'number' ||
    !Number.isFinite(r.createdAt) ||
    r.createdAt < 0 ||
    r.deviceId !== expected.deviceId ||
    !isBoundedString(r.deviceName, DRIVE_VERSION_MAX_DEVICE_NAME, true)
  ) {
    return null;
  }
  const snapshots = parseSnapshots(r.snapshots, expected.notebookId);
  const blobs = parseBlobs(r.blobs);
  if (snapshots === null || blobs === null) {
    return null;
  }
  return {
    versionId: r.versionId,
    notebookId: expected.notebookId,
    title: r.title,
    createdAt: r.createdAt,
    deviceId: expected.deviceId,
    deviceName: r.deviceName,
    snapshots,
    blobs,
  };
}
