import { deflateSync, Zip, ZipDeflate, ZipPassThrough, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { MAX_ENTRY_NAME_BYTES } from './limits';
import { BackupImportError, type BackupImportErrorCode } from './types';
import {
  readZipDirectory,
  readZipEntry,
  readZipEntryBytes,
  type ZipDirectoryLimits,
} from './zipReader';

/**
 * B11v Deliverable 3 and V12, hostile input (S1): the bounded ZIP reader refuses every archive shape this app never
 * writes before it reads an entry, and reads entries one at a time with their sizes checked.
 */

const encoder = new TextEncoder();

interface FixtureEntry {
  readonly name: string | Uint8Array;
  readonly data: Uint8Array;
  readonly method?: 0 | 8;
  readonly flags?: number;
  /** Writes a 16-byte data descriptor after the data. */
  readonly descriptor?: boolean;
  readonly localExtra?: number;
  readonly cd?: Partial<Record<CentralField, number>>;
  /** Overrides local-header fields; `extraLength` is declared without writing the bytes. */
  readonly local?: Partial<Record<'signature' | 'method' | 'nameLength' | 'extraLength', number>>;
  /** Replaces the local copy of the name. */
  readonly localName?: Uint8Array;
}

type CentralField =
  | 'flags'
  | 'method'
  | 'compressedSize'
  | 'size'
  | 'nameLength'
  | 'extraLength'
  | 'commentLength'
  | 'diskStart'
  | 'offset';

interface FixtureOptions {
  readonly count?: number;
  readonly disk?: number;
  readonly cdSize?: number;
  readonly cdOffset?: number;
  readonly comment?: Uint8Array;
  readonly commentLength?: number;
  readonly zip64Locator?: boolean;
  /** Extra central-directory bytes after the last record. */
  readonly cdTrailer?: Uint8Array;
  /** Bytes after the end record. */
  readonly trailer?: Uint8Array;
}

function nameBytesOf(name: string | Uint8Array): Uint8Array {
  return typeof name === 'string' ? encoder.encode(name) : name;
}

class Writer {
  private readonly bytes: number[] = [];

  get length(): number {
    return this.bytes.length;
  }

  u16(value: number): this {
    this.bytes.push(value & 0xff, (value >>> 8) & 0xff);
    return this;
  }

  u32(value: number): this {
    this.bytes.push(
      value & 0xff,
      (value >>> 8) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 24) & 0xff,
    );
    return this;
  }

  raw(data: Uint8Array): this {
    for (const byte of data) this.bytes.push(byte);
    return this;
  }

  done(): Uint8Array<ArrayBuffer> {
    return new Uint8Array(this.bytes);
  }
}

/** A hand-built archive with a knob for every field the reader checks. */
function buildZip(entries: readonly FixtureEntry[], options: FixtureOptions = {}): Blob {
  const out = new Writer();
  const central = new Writer();
  for (const entry of entries) {
    const name = nameBytesOf(entry.name);
    const method = entry.method ?? 0;
    const payload = method === 8 ? deflateSync(entry.data) : entry.data;
    const flags = (entry.flags ?? 0) | (entry.descriptor === true ? 0x0008 : 0);
    const offset = out.length;
    const localName = entry.localName ?? name;
    const localExtra = entry.localExtra ?? 0;
    out
      .u32(entry.local?.signature ?? 0x04034b50)
      .u16(20)
      .u16(flags)
      .u16(entry.local?.method ?? method)
      .u16(0)
      .u16(0x5821)
      .u32(0)
      .u32(entry.descriptor === true ? 0 : payload.byteLength)
      .u32(entry.descriptor === true ? 0 : entry.data.byteLength)
      .u16(entry.local?.nameLength ?? localName.byteLength)
      .u16(entry.local?.extraLength ?? localExtra)
      .raw(localName)
      .raw(new Uint8Array(localExtra))
      .raw(payload);
    if (entry.descriptor === true) {
      out.u32(0x08074b50).u32(0).u32(payload.byteLength).u32(entry.data.byteLength);
    }
    const cd = entry.cd ?? {};
    const extraLength = cd.extraLength ?? 0;
    const commentLength = cd.commentLength ?? 0;
    central
      .u32(0x02014b50)
      .u16(20)
      .u16(20)
      .u16(cd.flags ?? flags)
      .u16(cd.method ?? method)
      .u16(0)
      .u16(0x5821)
      .u32(0)
      .u32(cd.compressedSize ?? payload.byteLength)
      .u32(cd.size ?? entry.data.byteLength)
      .u16(cd.nameLength ?? name.byteLength)
      .u16(extraLength)
      .u16(commentLength)
      .u16(cd.diskStart ?? 0)
      .u16(0)
      .u32(0)
      .u32(cd.offset ?? offset)
      .raw(name)
      .raw(new Uint8Array(extraLength + commentLength));
  }
  if (options.cdTrailer !== undefined) central.raw(options.cdTrailer);
  const cdOffset = out.length;
  const cdBytes = central.done();
  out.raw(cdBytes);
  if (options.zip64Locator === true) {
    out.u32(0x07064b50).u32(0).u32(0).u32(0).u32(1);
  }
  const comment = options.comment ?? new Uint8Array(0);
  const count = options.count ?? entries.length;
  out
    .u32(0x06054b50)
    .u16(options.disk ?? 0)
    .u16(0)
    .u16(count)
    .u16(count)
    .u32(options.cdSize ?? cdBytes.byteLength)
    .u32(options.cdOffset ?? cdOffset)
    .u16(options.commentLength ?? comment.byteLength)
    .raw(comment);
  if (options.trailer !== undefined) out.raw(options.trailer);
  return new Blob([out.done()]);
}

const ONE: FixtureEntry = { name: 'manifest.json', data: encoder.encode('{"a":1}') };

async function rejection(promise: Promise<unknown>): Promise<BackupImportError> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof BackupImportError)) {
    throw new Error(`Expected a BackupImportError, got ${String(error)}`);
  }
  return error;
}

async function expectRefused(
  file: Blob,
  code: BackupImportErrorCode,
  limits?: ZipDirectoryLimits,
): Promise<BackupImportError> {
  const error = await rejection(readZipDirectory(file, limits));
  expect(error.code).toBe(code);
  return error;
}

async function expectEntryRefused(file: Blob, code: BackupImportErrorCode): Promise<void> {
  const dir = await readZipDirectory(file);
  const entry = dir.entries[0];
  if (entry === undefined) throw new Error('No entry');
  const error = await rejection(readZipEntryBytes(file, entry));
  expect(error.code).toBe(code);
}

function streamedZip(
  entries: readonly { name: string; data: Uint8Array; deflate: boolean }[],
): Blob {
  const parts: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error !== null) throw error;
    parts.push(chunk);
  });
  for (const { name, data, deflate } of entries) {
    const file = deflate ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name);
    zip.add(file);
    file.push(data, true);
  }
  zip.end();
  return new Blob(parts as BlobPart[]);
}

describe('readZipDirectory and readZipEntry (B11v D3, V12)', () => {
  it('reads streamed archives with data descriptors, stored and deflated, one entry at a time', async () => {
    const text = encoder.encode('hello '.repeat(5_000));
    const binary = new Uint8Array(70_000).map((_, i) => (i * 31) % 251);
    const file = streamedZip([
      { name: 'manifest.json', data: text, deflate: true },
      { name: 'blobs/' + 'a'.repeat(64), data: binary, deflate: false },
      { name: 'docs/lib.ybin', data: new Uint8Array(0), deflate: true },
    ]);
    const dir = await readZipDirectory(file);
    expect(dir.entries.map((entry) => [entry.name, entry.method, entry.size])).toEqual([
      ['manifest.json', 8, text.byteLength],
      ['blobs/' + 'a'.repeat(64), 0, binary.byteLength],
      ['docs/lib.ybin', 8, 0],
    ]);
    expect(dir.totalSize).toBe(text.byteLength + binary.byteLength);
    const [manifest, blob, empty] = dir.entries;
    if (manifest === undefined || blob === undefined || empty === undefined)
      throw new Error('entries');
    expect(await readZipEntryBytes(file, manifest)).toEqual(text);
    const stored = await readZipEntry(file, blob);
    expect(stored.kind).toBe('stored');
    expect(await readZipEntryBytes(file, blob)).toEqual(binary);
    expect(await readZipEntryBytes(file, empty)).toEqual(new Uint8Array(0));
    expect(dir.byName.get('docs/lib.ybin')?.size).toBe(0);
  });

  it('reads zipSync archives (sizes in the local header, no data descriptor) and an archive comment', async () => {
    const zipped = zipSync({
      'manifest.json': [encoder.encode('{"format":"nen"}'), { level: 6 }],
      ['blobs/' + 'b'.repeat(64)]: [new Uint8Array([1, 2, 3]), { level: 0 }],
    });
    const dir = await readZipDirectory(new Blob([zipped]));
    expect(dir.entries.map((entry) => entry.name)).toEqual([
      'manifest.json',
      'blobs/' + 'b'.repeat(64),
    ]);
    const withComment = buildZip([ONE], { comment: encoder.encode('made by a tool') });
    const commented = await readZipDirectory(withComment);
    expect(commented.entries).toHaveLength(1);
  });

  it('refuses files that are too short, too big or have no end record', async () => {
    await expectRefused(new Blob([new Uint8Array(10)]), 'corrupt');
    await expectRefused(new Blob([new Uint8Array(4_000)]), 'corrupt');
    await expectRefused(buildZip([ONE]), 'tooLarge', { maxEntries: 10, maxTotalBytes: 50 });
    // An end record followed by stray bytes is not the end record.
    await expectRefused(buildZip([ONE], { trailer: new Uint8Array([1, 2, 3]) }), 'corrupt');
    // A comment length that runs past the end of the file.
    await expectRefused(buildZip([ONE], { commentLength: 5 }), 'corrupt');
  });

  it('refuses multi-disk and zip64 archives', async () => {
    await expectRefused(buildZip([ONE], { disk: 1 }), 'corrupt');
    await expectRefused(buildZip([ONE], { cdOffset: 0xffffffff }), 'corrupt');
    await expectRefused(buildZip([ONE], { zip64Locator: true }), 'corrupt');
    await expectRefused(
      buildZip([{ ...ONE, cd: { size: 0xffffffff, compressedSize: 0xffffffff } }]),
      'corrupt',
    );
    await expectRefused(buildZip([{ ...ONE, cd: { diskStart: 1 } }]), 'corrupt');
  });

  it('refuses more entries than the limit, declared or hidden behind a wrapped 16-bit count', async () => {
    const entries = [ONE, { name: 'docs/lib.ybin', data: new Uint8Array([1]) }];
    await expectRefused(buildZip(entries), 'tooManyEntries', {
      maxEntries: 1,
      maxTotalBytes: 1 << 20,
    });
    // The end record says 1 but the central directory holds 2 (what a 65,536-entry fflate archive looks like).
    const wrapped = await expectRefused(buildZip(entries, { count: 1 }), 'tooManyEntries');
    expect(wrapped.detail).toMatch(/more entries/);
  });

  it('refuses a central directory that is misplaced, short, oversized or has trailing bytes', async () => {
    await expectRefused(buildZip([ONE], { cdOffset: 1 }), 'corrupt');
    await expectRefused(
      buildZip(
        [ONE, ONE].map((e, i) => ({ ...e, name: `docs/p${String(i)}` })),
        { count: 3 },
      ),
      'corrupt',
    );
    await expectRefused(buildZip([ONE], { cdTrailer: new Uint8Array([9, 9, 9, 9]) }), 'corrupt');
    await expectRefused(buildZip([{ ...ONE, cd: { nameLength: 200 } }]), 'corrupt');
  });

  it('refuses encryption, unknown flags and methods other than stored and deflate', async () => {
    await expectRefused(buildZip([{ ...ONE, flags: 0x0001 }]), 'corrupt');
    await expectRefused(buildZip([{ ...ONE, flags: 0x0040 }]), 'corrupt');
    await expectRefused(buildZip([{ ...ONE, cd: { method: 12 } }]), 'corrupt');
    await expectRefused(buildZip([{ ...ONE, cd: { size: 3 } }]), 'corrupt');
  });

  it('refuses bad names: empty, too long, not UTF-8 or duplicated', async () => {
    await expectRefused(buildZip([{ ...ONE, name: '' }]), 'badPath');
    await expectRefused(
      buildZip([{ ...ONE, name: 'x'.repeat(MAX_ENTRY_NAME_BYTES + 1) }]),
      'badPath',
    );
    await expectRefused(
      buildZip([{ ...ONE, name: new Uint8Array([0x66, 0xff, 0xfe]) }]),
      'badPath',
    );
    const duplicate = await expectRefused(buildZip([ONE, ONE]), 'badPath');
    expect(duplicate.detail).toMatch(/Duplicate/);
    await expectRefused(buildZip([{ ...ONE, cd: { extraLength: 300 } }]), 'corrupt');
    await expectRefused(buildZip([{ ...ONE, cd: { commentLength: 300 } }]), 'corrupt');
  });

  it('refuses declared sizes over the total limit before reading an entry', async () => {
    // A small deflated entry that claims to inflate past the 512 MiB default.
    const bomb = buildZip([
      {
        name: 'docs/lib.ybin',
        data: new Uint8Array(1_000),
        method: 8,
        cd: { size: 600 * 1024 * 1024 },
      },
    ]);
    expect(bomb.size).toBeLessThan(1_000);
    await expectRefused(bomb, 'tooLarge');
    // Each entry fits; together they do not.
    const big = buildZip([
      { name: 'docs/a.ybin', data: new Uint8Array(1_000), method: 8 },
      { name: 'docs/b.ybin', data: new Uint8Array(1_000), method: 8 },
    ]);
    expect(big.size).toBeLessThan(1_500);
    await expectRefused(big, 'tooLarge', { maxEntries: 10, maxTotalBytes: 1_500 });
  });

  it('refuses overlapping entries and entries that run into the central directory', async () => {
    const overlapping = buildZip([
      { name: 'docs/a.ybin', data: new Uint8Array(40) },
      { name: 'docs/b.ybin', data: new Uint8Array(40), cd: { offset: 10 } },
    ]);
    await expectRefused(overlapping, 'corrupt');
    await expectRefused(buildZip([{ ...ONE, cd: { compressedSize: 500, size: 500 } }]), 'corrupt');
  });

  it('checks each local header against its central-directory record', async () => {
    await expectEntryRefused(buildZip([{ ...ONE, local: { signature: 0x12345678 } }]), 'corrupt');
    await expectEntryRefused(buildZip([{ ...ONE, local: { method: 8 } }]), 'corrupt');
    await expectEntryRefused(
      buildZip([{ ...ONE, localName: encoder.encode('manifest.jsoN') }]),
      'corrupt',
    );
    // A real local extra field is skipped; a declared one that is not there pushes the data past the entry's end.
    const withExtra = buildZip([{ ...ONE, localExtra: 40 }]);
    const extraEntry = (await readZipDirectory(withExtra)).entries[0];
    if (extraEntry === undefined) throw new Error('entry');
    expect(await readZipEntryBytes(withExtra, extraEntry)).toEqual(ONE.data);
    await expectEntryRefused(buildZip([{ ...ONE, local: { extraLength: 40 } }]), 'corrupt');
    // The data descriptor flag needs room for the descriptor.
    await expectEntryRefused(
      buildZip([
        { ...ONE, cd: { flags: 0x0008 } },
        { name: 'docs/lib.ybin', data: new Uint8Array([1]) },
      ]),
      'corrupt',
    );
  });

  it('inflates exactly the declared size and refuses damaged deflate data', async () => {
    const data = encoder.encode('abc'.repeat(1_000));
    const ok = buildZip([{ name: 'docs/lib.ybin', data, method: 8 }]);
    const dir = await readZipDirectory(ok);
    const entry = dir.entries[0];
    if (entry === undefined) throw new Error('entry');
    expect(await readZipEntryBytes(ok, entry)).toEqual(data);

    await expectEntryRefused(
      buildZip([{ name: 'docs/lib.ybin', data, method: 8, cd: { size: data.byteLength - 1 } }]),
      'corrupt',
    );
    await expectEntryRefused(
      buildZip([{ name: 'docs/lib.ybin', data, method: 8, cd: { size: data.byteLength + 1 } }]),
      'corrupt',
    );
    const damaged = buildZip([
      {
        name: 'docs/lib.ybin',
        data: new Uint8Array(10),
        method: 0,
        cd: { method: 8 },
        local: { method: 8 },
      },
    ]);
    await expectEntryRefused(damaged, 'corrupt');
    const zeroLength = buildZip([
      {
        name: 'docs/lib.ybin',
        data: new Uint8Array(0),
        method: 0,
        cd: { method: 8, size: 4 },
        local: { method: 8 },
      },
    ]);
    await expectEntryRefused(zeroLength, 'corrupt');
  });

  it('stops with the signal reason when cancelled', async () => {
    const file = buildZip([ONE]);
    const dir = await readZipDirectory(file);
    const entry = dir.entries[0];
    if (entry === undefined) throw new Error('entry');
    const controller = new AbortController();
    controller.abort();
    await expect(readZipEntry(file, entry, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    const reason = new Error('stop');
    await expect(readZipEntry(file, entry, AbortSignal.abort(reason))).rejects.toBe(reason);
  });

  it('refuses entries whose bytes are cut short', async () => {
    // The header is 30 + 13 bytes; 2 of the 7 stored bytes remain.
    const file = buildZip([ONE]);
    const entry = (await readZipDirectory(file)).entries[0];
    if (entry === undefined) throw new Error('entry');
    const short = new Blob([await file.slice(0, 45).arrayBuffer()]);
    const stored = await rejection(readZipEntryBytes(short, entry));
    expect(stored.detail).toMatch(/truncated/);
    const header = await rejection(
      readZipEntryBytes(new Blob([await file.slice(0, 40).arrayBuffer()]), entry),
    );
    expect(header.detail).toMatch(/local header/);

    const deflated = buildZip([
      { name: 'docs/lib.ybin', data: encoder.encode('abc'.repeat(1_000)), method: 8 },
    ]);
    const deflatedEntry = (await readZipDirectory(deflated)).entries[0];
    if (deflatedEntry === undefined) throw new Error('entry');
    const cut = new Blob([await deflated.slice(0, 30 + 13 + 2).arrayBuffer()]);
    const inflated = await rejection(readZipEntryBytes(cut, deflatedEntry));
    expect(inflated.detail).toMatch(/truncated/);
  });
});
