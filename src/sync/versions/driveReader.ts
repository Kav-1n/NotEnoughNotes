import { sha256Hex } from '@/lib/sha256';
import { notebookDocId } from '@/model';
import { createDriveClient, type DriveClient, type DriveClientDeps } from '../drive/client';
import { NotFoundError } from '../drive/errors';
import { Q } from '../drive/query';
import { decodeContainer } from '../format/container';
import type { DriveVersionManifest } from './driveManifest';
import {
  decodeManifestFile,
  type ManifestRead,
  type VersionFile,
  versionFilesOf,
} from './driveVersions';
import { VersionRestoreError } from './restore';

/**
 * The app side of Drive versions (B11v deliverable 2): lists one notebook's manifests on demand and downloads the
 * snapshots a manifest names for "Restore as copy". It only reads, and verifies like the engine does: a manifest
 * against its `sha` appProperty and Drive's checksum (a corrupt or newer one is left out of the list), a snapshot
 * against the SHA-256 the manifest names and its container header (`snap`, the doc it is listed under).
 */

/** Manifests are downloaded this many at a time. */
const LIST_CONCURRENCY = 4;

export interface DriveVersionEntry {
  readonly fileId: string;
  readonly manifest: DriveVersionManifest;
}

export interface DriveVersionsReader {
  /** The notebook's readable manifests, newest first. */
  list(notebookId: string, signal?: AbortSignal): Promise<DriveVersionEntry[]>;
  /**
   * The verified doc states (`nb:<id>` and `pg:<id>`, Yjs V2) a manifest names. Any listed snapshot that is gone
   * (404) is `missing` and a bad one `corrupt`, so the restore writes nothing. A page the manifest does not list was
   * never written; the copy shows it blank.
   */
  loadStates(
    manifest: DriveVersionManifest,
    signal?: AbortSignal,
  ): Promise<Map<string, Uint8Array>>;
}

type ReaderDrive = Pick<DriveClient, 'list' | 'getMedia'>;

/** Runs `fn` over `items`, at most `limit` at a time, keeping the input order in the result. */
async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let index = next++; index < items.length; index = next++) {
      const item = items[index];
      if (item !== undefined) {
        out[index] = await fn(item);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A reader over its own Drive client (the app passes the engine's fetch, token source, clock and timers). */
export function createDriveVersionsReader(deps: DriveClientDeps): DriveVersionsReader {
  return createDriveVersionsReaderFor(createDriveClient(deps));
}

/** A reader over an existing Drive client (tests). */
export function createDriveVersionsReaderFor(drive: ReaderDrive): DriveVersionsReader {
  /** Manifests are immutable: a read stays valid while the file keeps its id and `sha`. */
  const cache = new Map<string, { readonly sha: string; readonly read: ManifestRead | null }>();

  async function readOne(
    file: VersionFile,
    signal: AbortSignal | undefined,
  ): Promise<ManifestRead | null> {
    const known = cache.get(file.file.id);
    if (known?.sha === file.sha) {
      return known.read;
    }
    let read: ManifestRead | null;
    try {
      const bytes = (await drive.getMedia(file.file.id, { signal })).value;
      read = await decodeManifestFile(bytes, { ...file, sha256Checksum: file.file.sha256Checksum });
    } catch (error) {
      if (!(error instanceof NotFoundError)) {
        throw error;
      }
      read = null;
    }
    cache.set(file.file.id, { sha: file.sha, read });
    return read;
  }

  return {
    async list(notebookId, signal) {
      const { value } = await drive.list(
        Q.and(Q.appProp('k', 'ver'), Q.appProp('nb', notebookId), Q.trashed(false)),
        { signal },
      );
      const files = versionFilesOf(value.filter((file) => file.trashed !== true)).filter(
        (file) => file.notebookId === notebookId,
      );
      const reads = await mapLimited(files, LIST_CONCURRENCY, (file) => readOne(file, signal));
      const out: DriveVersionEntry[] = [];
      files.forEach((file, index) => {
        const read = reads[index];
        if (read?.status === 'ok') {
          out.push({ fileId: file.file.id, manifest: read.manifest });
        }
      });
      return out.sort(
        (a, b) => b.manifest.createdAt - a.manifest.createdAt || compareIds(b.fileId, a.fileId),
      );
    },

    async loadStates(manifest, signal) {
      const nbId = notebookDocId(manifest.notebookId);
      const states = new Map<string, Uint8Array>();
      for (const docId of Object.keys(manifest.snapshots).sort()) {
        const ref = manifest.snapshots[docId];
        if (ref === undefined) {
          continue;
        }
        signal?.throwIfAborted();
        let bytes: Uint8Array;
        try {
          bytes = (await drive.getMedia(ref.fileId, { signal })).value;
        } catch (error) {
          if (!(error instanceof NotFoundError)) {
            throw error;
          }
          // A listed snapshot is a doc the version holds: losing it would blank that doc in the copy.
          throw new VersionRestoreError('missing', docId);
        }
        if ((await sha256Hex(bytes)) !== ref.sha256) {
          throw new VersionRestoreError('corrupt', docId);
        }
        const decoded = await decodeContainer(bytes);
        if (decoded.status === 'unsupported') {
          throw new VersionRestoreError('newerSchema', docId);
        }
        if (decoded.status !== 'ok' || decoded.kind !== 'snap' || decoded.header.doc !== docId) {
          throw new VersionRestoreError('corrupt', docId);
        }
        states.set(docId, decoded.payload);
      }
      if (!states.has(nbId)) {
        throw new VersionRestoreError('missing', nbId);
      }
      return states;
    },
  };
}
