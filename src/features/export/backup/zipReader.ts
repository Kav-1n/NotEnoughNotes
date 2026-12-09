import { Inflate } from 'fflate';
import {
  MAX_ARCHIVE_COMMENT_BYTES,
  MAX_ARCHIVE_ENTRIES,
  MAX_BACKUP_TOTAL_BYTES,
  MAX_CENTRAL_DIRECTORY_BYTES,
  MAX_ENTRY_COMMENT_BYTES,
  MAX_ENTRY_EXTRA_BYTES,
  MAX_ENTRY_NAME_BYTES,
} from './limits';
import { BackupImportError } from './types';

/**
 * A bounded ZIP reader for backup and `.nen` imports (B11v Deliverable 3, V7, V12). It reads the end of central
 * directory record and the central directory, checks every declared count, size and offset against the limits
 * before anything else is read, and then reads one entry at a time from the `Blob`, so the archive is never held
 * in memory. It refuses what this app never writes: zip64, multi-disk archives, encryption, methods other than
 * stored and deflate, symbolic links and other non-regular Unix entries, overlapping entries and data outside the
 * central directory's map.
 */

const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_BYTES = 22;
const CENTRAL_HEADER_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
const DATA_DESCRIPTOR_MIN_BYTES = 12;
/** Bits 1 and 2 (deflate options), 3 (data descriptor) and 11 (UTF-8 names). Bit 0 (encryption) is refused. */
const ALLOWED_FLAGS = 0x0002 | 0x0004 | 0x0008 | 0x0800;
const FLAG_DATA_DESCRIPTOR = 0x0008;
/** "Version made by" hosts whose external attributes hold a Unix mode in the high 16 bits (3 Unix, 19 OS X). */
const UNIX_HOSTS: ReadonlySet<number> = new Set([3, 19]);
const UNIX_FILE_TYPE_MASK = 0o170000;
const UNIX_REGULAR_FILE = 0o100000;
const READ_CHUNK_BYTES = 1024 * 1024;
const INFLATE_PIECE_BYTES = 16 * 1024;
const U32_MAX = 0xffffffff;

export interface ZipEntry {
  readonly name: string;
  readonly method: 0 | 8;
  readonly flags: number;
  readonly compressedSize: number;
  /** Uncompressed size declared by the central directory. */
  readonly size: number;
  /** Offset of the local header. */
  readonly offset: number;
  /** The entry's local header, data and data descriptor must end at or before this offset. */
  readonly limit: number;
  readonly nameBytes: Uint8Array;
}

export interface ZipDirectory {
  /** Entries in central-directory order. */
  readonly entries: readonly ZipEntry[];
  readonly byName: ReadonlyMap<string, ZipEntry>;
  /** Sum of the declared uncompressed sizes. */
  readonly totalSize: number;
}

export interface ZipDirectoryLimits {
  readonly maxEntries: number;
  readonly maxTotalBytes: number;
}

export const DEFAULT_ZIP_LIMITS: ZipDirectoryLimits = {
  maxEntries: MAX_ARCHIVE_ENTRIES,
  maxTotalBytes: MAX_BACKUP_TOTAL_BYTES,
};

/** A stored entry is returned as a slice of the archive; a deflated one as its inflated bytes. */
export type ZipEntryData =
  | { readonly kind: 'stored'; readonly blob: Blob }
  | { readonly kind: 'bytes'; readonly bytes: Uint8Array };

function corrupt(detail: string): BackupImportError {
  return new BackupImportError('corrupt', detail);
}

async function readBytes(file: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

function u16(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
}

function u32(bytes: Uint8Array, at: number): number {
  return (
    ((bytes[at] ?? 0) |
      ((bytes[at + 1] ?? 0) << 8) |
      ((bytes[at + 2] ?? 0) << 16) |
      ((bytes[at + 3] ?? 0) << 24)) >>>
    0
  );
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

interface EndRecord {
  readonly position: number;
  readonly count: number;
  readonly cdSize: number;
  readonly cdOffset: number;
}

async function readEndRecord(file: Blob, limits: ZipDirectoryLimits): Promise<EndRecord> {
  const size = file.size;
  if (size < EOCD_BYTES) throw corrupt('The file is too short to be a ZIP archive.');
  if (size > limits.maxTotalBytes) {
    throw new BackupImportError('tooLarge', `The archive is ${String(size)} bytes.`);
  }
  const tailLength = Math.min(size, EOCD_BYTES + MAX_ARCHIVE_COMMENT_BYTES);
  const tailStart = size - tailLength;
  const tail = await readBytes(file, tailStart, size);
  for (let at = tailLength - EOCD_BYTES; at >= 0; at--) {
    if (u32(tail, at) !== EOCD_SIGNATURE) continue;
    // The record (and its comment) must end exactly at the end of the file.
    if (at + EOCD_BYTES + u16(tail, at + 20) !== tailLength) continue;
    const disk = u16(tail, at + 4);
    const cdDisk = u16(tail, at + 6);
    const onDisk = u16(tail, at + 8);
    const count = u16(tail, at + 10);
    const cdSize = u32(tail, at + 12);
    const cdOffset = u32(tail, at + 16);
    const position = tailStart + at;
    if (disk !== 0 || cdDisk !== 0 || onDisk !== count) {
      throw corrupt('Multi-disk archives are not supported.');
    }
    if (cdSize === U32_MAX || cdOffset === U32_MAX)
      throw corrupt('zip64 archives are not supported.');
    if (position >= 20) {
      const locator = await readBytes(file, position - 20, position - 16);
      if (u32(locator, 0) === ZIP64_LOCATOR_SIGNATURE) {
        throw corrupt('zip64 archives are not supported.');
      }
    }
    return { position, count, cdSize, cdOffset };
  }
  throw corrupt('No end of central directory record.');
}

/**
 * Reads and checks the central directory. Throws a {@link BackupImportError} (`tooLarge`, `tooManyEntries`,
 * `badPath` or `corrupt`) before any entry is read.
 */
export async function readZipDirectory(
  file: Blob,
  limits: ZipDirectoryLimits = DEFAULT_ZIP_LIMITS,
): Promise<ZipDirectory> {
  const end = await readEndRecord(file, limits);
  if (end.count > limits.maxEntries) {
    throw new BackupImportError(
      'tooManyEntries',
      `The archive declares ${String(end.count)} entries.`,
    );
  }
  if (end.cdOffset + end.cdSize !== end.position) {
    throw corrupt('The central directory does not end at the end record.');
  }
  if (end.cdSize < end.count * CENTRAL_HEADER_BYTES) {
    throw corrupt('The central directory is shorter than its entries.');
  }
  if (end.cdSize > MAX_CENTRAL_DIRECTORY_BYTES) {
    throw corrupt(`The central directory is ${String(end.cdSize)} bytes.`);
  }
  const cd = await readBytes(file, end.cdOffset, end.position);
  if (cd.byteLength !== end.cdSize) throw corrupt('The central directory is truncated.');

  const entries: ZipEntry[] = [];
  const byName = new Map<string, ZipEntry>();
  let totalSize = 0;
  let at = 0;
  for (let index = 0; index < end.count; index++) {
    if (at + CENTRAL_HEADER_BYTES > cd.byteLength || u32(cd, at) !== CENTRAL_SIGNATURE) {
      throw corrupt(`Central directory entry ${String(index)} is malformed.`);
    }
    const flags = u16(cd, at + 8);
    const method = u16(cd, at + 10);
    const compressedSize = u32(cd, at + 20);
    const size = u32(cd, at + 24);
    const nameLength = u16(cd, at + 28);
    const extraLength = u16(cd, at + 30);
    const commentLength = u16(cd, at + 32);
    const diskStart = u16(cd, at + 34);
    const offset = u32(cd, at + 42);
    if ((flags & ~ALLOWED_FLAGS) !== 0) {
      throw corrupt(`Entry ${String(index)} uses unsupported flags (encrypted or patched).`);
    }
    if (method !== 0 && method !== 8) {
      throw corrupt(`Entry ${String(index)} uses compression method ${String(method)}.`);
    }
    if (diskStart !== 0) throw corrupt('Multi-disk archives are not supported.');
    if (compressedSize === U32_MAX || size === U32_MAX || offset === U32_MAX) {
      throw corrupt('zip64 archives are not supported.');
    }
    if (method === 0 && compressedSize !== size) {
      throw corrupt(`Stored entry ${String(index)} has different sizes.`);
    }
    // S1-F4: this app writes only regular files (host 0, no mode). A Unix mode that is not a regular file (a
    // symbolic link, directory, device or FIFO) is refused, so a re-zipped archive cannot carry a link.
    const fileType = (u32(cd, at + 38) >>> 16) & UNIX_FILE_TYPE_MASK;
    if (UNIX_HOSTS.has(u16(cd, at + 4) >>> 8) && fileType !== 0 && fileType !== UNIX_REGULAR_FILE) {
      throw new BackupImportError(
        'badPath',
        `Entry ${String(index)} is a link, a directory or a special file.`,
      );
    }
    if (nameLength === 0 || nameLength > MAX_ENTRY_NAME_BYTES) {
      throw new BackupImportError(
        'badPath',
        `Entry ${String(index)} has a name of ${String(nameLength)} bytes.`,
      );
    }
    if (extraLength > MAX_ENTRY_EXTRA_BYTES || commentLength > MAX_ENTRY_COMMENT_BYTES) {
      throw corrupt(`Entry ${String(index)} has an oversized extra field or comment.`);
    }
    const next = at + CENTRAL_HEADER_BYTES + nameLength + extraLength + commentLength;
    if (next > cd.byteLength)
      throw corrupt(`Central directory entry ${String(index)} is truncated.`);
    const storedOrDeflate: 0 | 8 = method === 0 ? 0 : 8;
    const nameBytes = cd.slice(at + CENTRAL_HEADER_BYTES, at + CENTRAL_HEADER_BYTES + nameLength);
    let name: string;
    try {
      name = utf8.decode(nameBytes);
    } catch {
      throw new BackupImportError(
        'badPath',
        `Entry ${String(index)} has a name that is not UTF-8.`,
      );
    }
    if (byName.has(name)) throw new BackupImportError('badPath', `Duplicate entry "${name}".`);
    totalSize += size;
    if (totalSize > limits.maxTotalBytes) {
      throw new BackupImportError(
        'tooLarge',
        `The entries add up to more than ${String(limits.maxTotalBytes)} bytes.`,
      );
    }
    const entry: ZipEntry = {
      name,
      method: storedOrDeflate,
      flags,
      compressedSize,
      size,
      offset,
      limit: 0,
      nameBytes,
    };
    entries.push(entry);
    byName.set(name, entry);
    at = next;
  }
  if (at !== cd.byteLength) {
    // fflate writes the 16-bit count truncated, so an archive of more than 65,535 entries declares fewer than it has.
    if (at + 4 <= cd.byteLength && u32(cd, at) === CENTRAL_SIGNATURE) {
      throw new BackupImportError(
        'tooManyEntries',
        'The central directory holds more entries than the archive declares.',
      );
    }
    throw corrupt('The central directory has trailing bytes.');
  }

  // Map the file: entries may not overlap each other or the central directory.
  const sorted = [...entries].sort((a, b) => a.offset - b.offset);
  const mapped = new Map<ZipEntry, number>();
  sorted.forEach((entry, i) => {
    const limit = sorted[i + 1]?.offset ?? end.cdOffset;
    if (
      entry.offset + LOCAL_HEADER_BYTES + entry.nameBytes.byteLength + entry.compressedSize >
      limit
    ) {
      throw corrupt(`Entry "${entry.name}" overlaps the next entry or the central directory.`);
    }
    mapped.set(entry, limit);
  });
  const withLimits = entries.map((entry) => ({ ...entry, limit: mapped.get(entry) ?? 0 }));
  return {
    entries: withLimits,
    byName: new Map(withLimits.map((entry) => [entry.name, entry])),
    totalSize,
  };
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new DOMException('The import was cancelled.', 'AbortError');
  }
}

/**
 * Reads one entry after checking its local header against the central directory. A stored entry comes back as a
 * slice of `file` (no copy); a deflated one is inflated into exactly `entry.size` bytes, and any other length
 * throws `corrupt`. CRC-32 is not checked: callers verify SHA-256 instead.
 */
export async function readZipEntry(
  file: Blob,
  entry: ZipEntry,
  signal?: AbortSignal,
): Promise<ZipEntryData> {
  throwIfAborted(signal);
  const nameLength = entry.nameBytes.byteLength;
  const header = await readBytes(
    file,
    entry.offset,
    entry.offset + LOCAL_HEADER_BYTES + nameLength,
  );
  if (header.byteLength !== LOCAL_HEADER_BYTES + nameLength || u32(header, 0) !== LOCAL_SIGNATURE) {
    throw corrupt(`Entry "${entry.name}" has no local header.`);
  }
  if (u16(header, 8) !== entry.method || u16(header, 26) !== nameLength) {
    throw corrupt(`Entry "${entry.name}" differs from its central directory record.`);
  }
  for (let i = 0; i < nameLength; i++) {
    if (header[LOCAL_HEADER_BYTES + i] !== entry.nameBytes[i]) {
      throw corrupt(`Entry "${entry.name}" differs from its central directory record.`);
    }
  }
  const dataStart = entry.offset + LOCAL_HEADER_BYTES + nameLength + u16(header, 28);
  const dataEnd = dataStart + entry.compressedSize;
  const descriptor = (entry.flags & FLAG_DATA_DESCRIPTOR) !== 0 ? DATA_DESCRIPTOR_MIN_BYTES : 0;
  if (dataEnd + descriptor > entry.limit) {
    throw corrupt(`Entry "${entry.name}" runs past its end.`);
  }
  if (entry.method === 0) return { kind: 'stored', blob: file.slice(dataStart, dataEnd) };

  const out = new Uint8Array(entry.size);
  let written = 0;
  // Thrown from the callback as soon as the output would pass the declared size (a deflate bomb stops there).
  const overflow = new Error('overflow');
  const inflate = new Inflate((chunk) => {
    if (written + chunk.byteLength > out.byteLength) throw overflow;
    out.set(chunk, written);
    written += chunk.byteLength;
  });
  try {
    for (let start = dataStart; start < dataEnd; start += READ_CHUNK_BYTES) {
      throwIfAborted(signal);
      const stop = Math.min(start + READ_CHUNK_BYTES, dataEnd);
      const chunk = await readBytes(file, start, stop);
      if (chunk.byteLength !== stop - start) throw corrupt(`Entry "${entry.name}" is truncated.`);
      for (let piece = 0; piece < chunk.byteLength; piece += INFLATE_PIECE_BYTES) {
        const last = stop === dataEnd && piece + INFLATE_PIECE_BYTES >= chunk.byteLength;
        inflate.push(chunk.subarray(piece, piece + INFLATE_PIECE_BYTES), last);
      }
    }
    if (entry.compressedSize === 0) inflate.push(new Uint8Array(0), true);
  } catch (error) {
    if (error === overflow) {
      throw corrupt(`Entry "${entry.name}" inflates to more than its declared size.`);
    }
    if (error instanceof BackupImportError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    if (signal?.aborted === true) throw error;
    throw corrupt(`Entry "${entry.name}" has damaged compressed data.`);
  }
  if (written !== entry.size) {
    throw corrupt(`Entry "${entry.name}" inflates to less than its declared size.`);
  }
  return { kind: 'bytes', bytes: out };
}

/** The entry's bytes, copied out of the archive when it is stored. */
export async function readZipEntryBytes(
  file: Blob,
  entry: ZipEntry,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const data = await readZipEntry(file, entry, signal);
  if (data.kind === 'bytes') return data.bytes;
  const bytes = new Uint8Array(await data.blob.arrayBuffer());
  if (bytes.byteLength !== entry.size) throw corrupt(`Entry "${entry.name}" is truncated.`);
  return bytes;
}
