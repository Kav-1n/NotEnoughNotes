import { describe, expect, it } from 'vitest';
import { MAX_BACKUP_DOC_BYTES, MAX_BACKUP_MANIFEST_BYTES, MAX_DOC_ID_LENGTH } from './limits';
import {
  checkInventory,
  classifyEntries,
  isSafeDocId,
  MANIFEST_NAME,
  parseManifest,
  type ValidatedManifest,
} from './manifest';
import { BackupImportError, type BackupImportErrorCode } from './types';
import type { ZipDirectory, ZipEntry } from './zipReader';

/**
 * B11v Deliverable 3, guards 2 and 3 and the manifest checks (S1): the path whitelist, the per-entry limits, the
 * manifest's shape and its match with the archive's entries, all decided before any document or blob is read.
 */

const encoder = new TextEncoder();
const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);
const SHA_C = 'c'.repeat(64);

function entry(name: string, size: number): ZipEntry {
  return {
    name,
    method: 0,
    flags: 0,
    compressedSize: size,
    size,
    offset: 0,
    limit: 0,
    nameBytes: encoder.encode(name),
  };
}

function directory(entries: readonly ZipEntry[]): ZipDirectory {
  return {
    entries,
    byName: new Map(entries.map((item) => [item.name, item])),
    totalSize: entries.reduce((sum, item) => sum + item.size, 0),
  };
}

function codeOf(run: () => unknown): BackupImportErrorCode | 'none' {
  try {
    run();
  } catch (error) {
    if (error instanceof BackupImportError) return error.code;
    throw error;
  }
  return 'none';
}

function bytesOf(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value));
}

function backupManifest(
  overrides: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    format: 'nenbackup',
    version: 1,
    appVersion: '1.4.0',
    exportedAt: 1_765_000_000_000,
    docs: [
      { docId: 'lib', sha256: SHA_A, bytes: 10 },
      { docId: 'prefs', sha256: SHA_B, bytes: 0 },
      { docId: 'nb:n1', sha256: SHA_C, bytes: 5 },
      { docId: 'pg:p1', sha256: SHA_C, bytes: 5 },
    ],
    blobs: [{ sha256: SHA_A, mime: 'image/png', bytes: 3 }],
    totalBytes: 123,
    omitted: [],
    ...overrides,
  };
}

function nenManifest(overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    format: 'nen',
    version: 1,
    appVersion: '1.4.0',
    exportedAt: 1_765_000_000_000,
    entry: { id: 'n1', title: 'Organic Chemistry', cover: { kind: 'color', color: '#9373D1' } },
    docs: [
      { docId: 'nb:n1', sha256: SHA_A, bytes: 5 },
      { docId: 'pg:p1', sha256: SHA_B, bytes: 7 },
    ],
    blobs: [],
    totalBytes: 40,
    omitted: [],
    ...overrides,
  };
}

function manifestCode(value: unknown): BackupImportErrorCode | 'none' {
  return codeOf(() => parseManifest(bytesOf(value)));
}

describe('isSafeDocId (B11v D3)', () => {
  it('accepts lib, prefs and notebook or page ids of at most MAX_DOC_ID_LENGTH characters', () => {
    for (const id of [
      'lib',
      'prefs',
      'nb:x',
      'pg:abc_DEF-123',
      `nb:${'a'.repeat(MAX_DOC_ID_LENGTH)}`,
    ]) {
      expect(isSafeDocId(id)).toBe(true);
    }
  });

  it('refuses path tricks, unknown kinds, empty and overlong ids', () => {
    for (const id of [
      '',
      '../x',
      'nb:',
      'nb:a/b',
      'nb:a:b',
      'pg:a b',
      'xx:1',
      'lib:',
      'nb:..',
      `pg:${'a'.repeat(MAX_DOC_ID_LENGTH + 1)}`,
    ]) {
      expect(isSafeDocId(id)).toBe(false);
    }
  });
});

describe('classifyEntries (B11v D3, guards 2 and 3)', () => {
  it('sorts a good archive into the manifest, documents and blobs', () => {
    const layout = classifyEntries(
      directory([
        entry(MANIFEST_NAME, 400),
        entry('docs/lib.ybin', 10),
        entry('docs/prefs.ybin', 0),
        entry('docs/nb:n1.ybin', 5),
        entry('docs/pg:p1.ybin', MAX_BACKUP_DOC_BYTES),
        entry(`blobs/${SHA_A}`, 3),
      ]),
    );
    expect(layout.manifest.name).toBe(MANIFEST_NAME);
    expect([...layout.docs.keys()]).toEqual(['lib', 'prefs', 'nb:n1', 'pg:p1']);
    expect([...layout.blobs.keys()]).toEqual([SHA_A]);
  });

  it('refuses a manifest or a document over its own limit', () => {
    expect(
      codeOf(() => classifyEntries(directory([entry(MANIFEST_NAME, MAX_BACKUP_MANIFEST_BYTES)]))),
    ).toBe('none');
    expect(
      codeOf(() =>
        classifyEntries(directory([entry(MANIFEST_NAME, MAX_BACKUP_MANIFEST_BYTES + 1)])),
      ),
    ).toBe('entryTooLarge');
    expect(
      codeOf(() =>
        classifyEntries(
          directory([entry(MANIFEST_NAME, 10), entry('docs/lib.ybin', MAX_BACKUP_DOC_BYTES + 1)]),
        ),
      ),
    ).toBe('entryTooLarge');
  });

  it('refuses every name outside the whitelist', () => {
    for (const name of [
      'evil.txt',
      '../manifest.json',
      '/manifest.json',
      'Manifest.json',
      'manifest.json/',
      'docs/',
      'docs/.ybin',
      'docs\\lib.ybin',
      'docs/../lib.ybin',
      'docs/nb:a/b.ybin',
      'docs/xx:1.ybin',
      'docs/lib.ybin/',
      'blobs/ABC',
      `blobs/${SHA_A.toUpperCase()}`,
      `blobs/${SHA_A}/x`,
      `blobs/../${SHA_A}`,
      'blobs/',
    ]) {
      expect(
        codeOf(() => classifyEntries(directory([entry(MANIFEST_NAME, 10), entry(name, 1)]))),
      ).toBe('badPath');
    }
  });

  it('needs a manifest', () => {
    expect(codeOf(() => classifyEntries(directory([entry('docs/lib.ybin', 1)])))).toBe('manifest');
  });
});

describe('parseManifest (B11v D3)', () => {
  it('reads a library backup manifest', () => {
    const manifest = parseManifest(bytesOf(backupManifest()));
    expect(manifest.format).toBe('nenbackup');
    expect(manifest.appVersion).toBe('1.4.0');
    expect(manifest.exportedAt).toBe(1_765_000_000_000);
    expect(manifest.totalBytes).toBe(123);
    expect(manifest.docs.map((doc) => doc.docId)).toEqual(['lib', 'prefs', 'nb:n1', 'pg:p1']);
    expect(manifest.blobs).toEqual([{ sha256: SHA_A, mime: 'image/png', bytes: 3 }]);
    expect(manifest.notebook).toBeNull();
    // `omitted` is optional, and a backup needs no prefs document.
    const withoutOmitted = backupManifest({ docs: [{ docId: 'lib', sha256: SHA_A, bytes: 10 }] });
    delete withoutOmitted.omitted;
    expect(parseManifest(bytesOf(withoutOmitted)).docs).toHaveLength(1);
  });

  it('reads a .nen manifest with its notebook title and cover', () => {
    const manifest = parseManifest(bytesOf(nenManifest()));
    expect(manifest.format).toBe('nen');
    expect(manifest.notebook).toEqual({
      title: 'Organic Chemistry',
      cover: { kind: 'color', color: '#9373D1' },
    });
  });

  it('refuses bytes that are not a UTF-8 JSON object', () => {
    expect(codeOf(() => parseManifest(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])))).toBe('manifest');
    expect(codeOf(() => parseManifest(encoder.encode('{"format":')))).toBe('manifest');
    expect(manifestCode([backupManifest()])).toBe('manifest');
    expect(manifestCode('nenbackup')).toBe('manifest');
    expect(manifestCode(null)).toBe('manifest');
  });

  it('refuses unknown formats and versions and missing or malformed fields', () => {
    for (const overrides of [
      { format: 'zip' },
      { format: undefined },
      { version: 2 },
      { version: '1' },
      { appVersion: undefined },
      { appVersion: 14 },
      { exportedAt: 'yesterday' },
      { exportedAt: Number.NaN },
      { totalBytes: -1 },
      { totalBytes: 1.5 },
      { totalBytes: '123' },
      { totalBytes: 2 ** 60 },
      { omitted: {} },
      { docs: {} },
      { docs: undefined },
      { blobs: 'none' },
    ]) {
      expect(manifestCode(backupManifest(overrides))).toBe('manifest');
    }
  });

  it('refuses malformed and duplicated document and blob entries', () => {
    const lib = { docId: 'lib', sha256: SHA_A, bytes: 10 };
    for (const docs of [
      [lib, null],
      [lib, []],
      [lib, { docId: 'nb:a/b', sha256: SHA_A, bytes: 1 }],
      [lib, { docId: 7, sha256: SHA_A, bytes: 1 }],
      [lib, { docId: 'nb:n1', sha256: 'xyz', bytes: 1 }],
      [lib, { docId: 'nb:n1', sha256: SHA_A.toUpperCase(), bytes: 1 }],
      [lib, { docId: 'nb:n1', sha256: SHA_A, bytes: -1 }],
      [lib, { docId: 'nb:n1', sha256: SHA_A, bytes: 0.5 }],
      [lib, { docId: 'nb:n1', sha256: SHA_A }],
      [lib, lib],
    ]) {
      expect(manifestCode(backupManifest({ docs }))).toBe('manifest');
    }
    const png = { sha256: SHA_A, mime: 'image/png', bytes: 3 };
    for (const blobs of [
      [png, 'blob'],
      [png, { sha256: 'abc', mime: 'image/png', bytes: 3 }],
      [png, { sha256: SHA_B, mime: 'x'.repeat(256), bytes: 3 }],
      [png, { sha256: SHA_B, bytes: 3 }],
      [png, { sha256: SHA_B, mime: 'image/png', bytes: '3' }],
      [png, png],
    ]) {
      expect(manifestCode(backupManifest({ blobs }))).toBe('manifest');
    }
  });

  it('checks the document kinds each format allows', () => {
    const page = { docId: 'pg:p1', sha256: SHA_C, bytes: 5 };
    expect(manifestCode(backupManifest({ docs: [page] }))).toBe('manifest');
    expect(manifestCode(nenManifest({ docs: [page] }))).toBe('manifest');
    expect(
      manifestCode(
        nenManifest({
          docs: [
            { docId: 'nb:n1', sha256: SHA_A, bytes: 5 },
            { docId: 'nb:n2', sha256: SHA_A, bytes: 5 },
          ],
        }),
      ),
    ).toBe('manifest');
    for (const extra of ['lib', 'prefs']) {
      expect(
        manifestCode(
          nenManifest({
            docs: [
              { docId: 'nb:n1', sha256: SHA_A, bytes: 5 },
              { docId: extra, sha256: SHA_A, bytes: 5 },
            ],
          }),
        ),
      ).toBe('manifest');
    }
    expect(manifestCode(nenManifest({ entry: undefined }))).toBe('manifest');
    expect(manifestCode(nenManifest({ entry: { id: 'n1', title: 7 } }))).toBe('manifest');
  });
});

describe('checkInventory (B11v D3, V12)', () => {
  const MANIFEST_BYTES = 200;
  const goodEntries = (): ZipEntry[] => [
    entry(MANIFEST_NAME, MANIFEST_BYTES),
    entry('docs/lib.ybin', 10),
    entry('docs/nb:n1.ybin', 5),
    entry(`blobs/${SHA_A}`, 3),
  ];

  function validated(overrides: Readonly<Record<string, unknown>> = {}): ValidatedManifest {
    return parseManifest(
      bytesOf(
        backupManifest({
          docs: [
            { docId: 'lib', sha256: SHA_A, bytes: 10 },
            { docId: 'nb:n1', sha256: SHA_B, bytes: 5 },
          ],
          blobs: [{ sha256: SHA_A, mime: 'image/png', bytes: 3 }],
          totalBytes: MANIFEST_BYTES + 10 + 5 + 3,
          ...overrides,
        }),
      ),
    );
  }

  function inventoryCode(
    entries: readonly ZipEntry[],
    manifest: ValidatedManifest,
  ): BackupImportErrorCode | 'none' {
    const dir = directory(entries);
    return codeOf(() => {
      checkInventory(dir, classifyEntries(dir), manifest);
    });
  }

  it('accepts an archive that matches its manifest exactly', () => {
    expect(inventoryCode(goodEntries(), validated())).toBe('none');
  });

  it('refuses an entry count, a size or a total that differs from the manifest', () => {
    // One entry more than the manifest lists.
    expect(inventoryCode([...goodEntries(), entry(`blobs/${SHA_B}`, 3)], validated())).toBe(
      'manifest',
    );
    // The same count, but a listed document is missing.
    const swapped = goodEntries().map((item) =>
      item.name === 'docs/nb:n1.ybin' ? entry('docs/nb:n2.ybin', 5) : item,
    );
    expect(inventoryCode(swapped, validated())).toBe('manifest');
    // A document or a blob of another size.
    const resized = goodEntries().map((item) =>
      item.name === 'docs/lib.ybin' ? entry('docs/lib.ybin', 11) : item,
    );
    expect(inventoryCode(resized, validated({ totalBytes: MANIFEST_BYTES + 11 + 5 + 3 }))).toBe(
      'manifest',
    );
    expect(
      inventoryCode(
        goodEntries(),
        validated({ blobs: [{ sha256: SHA_A, mime: 'image/png', bytes: 4 }] }),
      ),
    ).toBe('manifest');
    // A listed blob the archive does not have.
    expect(
      inventoryCode(
        goodEntries(),
        validated({ blobs: [{ sha256: SHA_C, mime: 'image/png', bytes: 3 }] }),
      ),
    ).toBe('manifest');
    // A total that does not add up.
    expect(
      inventoryCode(goodEntries(), validated({ totalBytes: MANIFEST_BYTES + 10 + 5 + 2 })),
    ).toBe('manifest');
  });
});
