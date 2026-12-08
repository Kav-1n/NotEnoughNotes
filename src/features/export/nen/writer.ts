import { type Zippable, zipSync } from 'fflate';
import { sha256Hex } from '@/lib/sha256';
import { parseDocId } from '@/model';
import type { NenManifest, NenManifestBlob, NenManifestDoc, WriteNenInput } from './types';
// B11v: the archive entry limit (V12).
import { MAX_ARCHIVE_ENTRIES } from '../backup/limits';
import { BackupExportError } from '../backup/types';
// End B11v.

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const SAFE_PATH_SEGMENT_RE = /^[A-Za-z0-9:_-]+$/;

function isAlreadyCompressedMime(mime: string): boolean {
  const lower = mime.toLowerCase();
  return (
    lower === 'image/jpeg' ||
    lower === 'image/png' ||
    lower === 'image/webp' ||
    lower === 'application/pdf' ||
    lower.startsWith('audio/')
  );
}

async function toBytes(data: Blob | Uint8Array): Promise<Uint8Array> {
  if (data instanceof Uint8Array) {
    return new Uint8Array(data);
  }
  const buffer = await data.arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Builds a portable single-notebook `.nen` ZIP archive using `fflate` (ADR-0003 §10, B2w §6).
 * Entry paths are strictly limited to the three ADR-0003 §10 forms:
 * - `manifest.json`
 * - `docs/<docId>.ybin`
 * - `blobs/<sha256>`
 */
export async function writeNen(input: WriteNenInput): Promise<Blob> {
  const { entry, docs, blobs, appVersion, exportedAt, omitted = [] } = input;

  if (!Number.isFinite(exportedAt)) {
    throw new RangeError('writeNen requires a finite exportedAt timestamp.');
  }

  // B11v (V12): the importers refuse more than MAX_ARCHIVE_ENTRIES entries (the ZIP count is 16-bit), so refuse such
  // a notebook before any blob is read or `zipSync` builds an archive whose entry count would wrap.
  const uniqueBlobs = new Map(blobs.map((blob) => [blob.sha256, blob.data]));
  const entryCount = docs.length + uniqueBlobs.size + 1;
  if (entryCount > MAX_ARCHIVE_ENTRIES) {
    let declaredBytes = 0;
    for (const doc of docs) declaredBytes += doc.state.byteLength;
    for (const data of uniqueBlobs.values()) {
      declaredBytes += data instanceof Uint8Array ? data.byteLength : data.size;
    }
    throw new BackupExportError('tooManyEntries', declaredBytes, entryCount);
  }
  // End B11v.

  const zipEntries: Zippable = {};
  const manifestDocs: NenManifestDoc[] = [];
  const manifestBlobs: NenManifestBlob[] = [];
  const seenDocIds = new Set<string>();
  const seenBlobHashes = new Set<string>();
  let payloadBytes = 0;

  for (const doc of docs) {
    const parsed = parseDocId(doc.docId);
    if (
      parsed === null ||
      (parsed.kind !== 'nb' && parsed.kind !== 'pg') ||
      !SAFE_PATH_SEGMENT_RE.test(doc.docId)
    ) {
      throw new Error(`Invalid .nen document id "${doc.docId}".`);
    }
    if (seenDocIds.has(doc.docId)) {
      throw new Error(`Duplicate .nen document id "${doc.docId}".`);
    }
    seenDocIds.add(doc.docId);

    const bytes = new Uint8Array(doc.state);
    const digest = await sha256Hex(bytes);
    manifestDocs.push({
      docId: doc.docId,
      sha256: digest,
      bytes: bytes.byteLength,
    });
    zipEntries[`docs/${doc.docId}.ybin`] = [bytes, { level: 6 }];
    payloadBytes += bytes.byteLength;
  }

  for (const blob of blobs) {
    if (!SHA256_HEX_RE.test(blob.sha256)) {
      throw new Error(`Invalid .nen blob SHA-256 "${blob.sha256}".`);
    }
    if (seenBlobHashes.has(blob.sha256)) {
      continue;
    }
    seenBlobHashes.add(blob.sha256);

    const bytes = await toBytes(blob.data);
    const actualSha = await sha256Hex(bytes);
    if (actualSha !== blob.sha256) {
      throw new Error(`Blob SHA-256 mismatch for "${blob.sha256}": computed "${actualSha}".`);
    }
    const mime = blob.mime || 'application/octet-stream';
    manifestBlobs.push({
      sha256: blob.sha256,
      mime,
      bytes: bytes.byteLength,
    });
    zipEntries[`blobs/${blob.sha256}`] = [bytes, { level: isAlreadyCompressedMime(mime) ? 0 : 6 }];
    payloadBytes += bytes.byteLength;
  }

  const encoder = new TextEncoder();
  let totalBytes = payloadBytes;
  let manifestBytes = new Uint8Array(0);

  // Fixed-point loop so `manifest.totalBytes` equals the exact uncompressed sum of all archive entries.
  for (let i = 0; i < 4; i++) {
    const manifest: NenManifest = {
      format: 'nen',
      version: 1,
      appVersion,
      exportedAt,
      entry,
      docs: manifestDocs,
      blobs: manifestBlobs,
      totalBytes,
      omitted: [...omitted],
    };
    manifestBytes = encoder.encode(JSON.stringify(manifest));
    const nextTotal = payloadBytes + manifestBytes.byteLength;
    if (nextTotal === totalBytes) {
      break;
    }
    totalBytes = nextTotal;
  }

  zipEntries['manifest.json'] = [manifestBytes, { level: 6 }];

  const zipped = zipSync(zipEntries);
  return new Blob([zipped], { type: 'application/zip' });
}
