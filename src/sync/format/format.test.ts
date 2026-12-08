import fc from 'fast-check';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '@/lib/sha256';
import { fcRuns } from '@/test/sync/arbitraries';
import { VERSION_MANIFEST_MAX_BYTES } from '../config';
import {
  DIR_NAMES,
  buildAppProperties,
  formatVersionOf,
  parseAppProperties,
} from './appProperties';
import {
  chooseCodec,
  type ContainerHeader,
  decodeContainer,
  encodeContainer,
  parseContainerHeader,
  verifyAndDecode,
} from './container';
import { decodeDeviceFile, encodeDeviceFile } from './deviceFile';
import { gunzipBounded, gzip } from './gzip';
import { blobName, deviceFileName, exportName, extensionForMime, logName, snapName } from './names';
import { README_TEXT } from './readme';

function sampleUpdate(text = 'hello'): Uint8Array {
  const doc = new Y.Doc();
  doc.getText('t').insert(0, text);
  return Y.encodeStateAsUpdateV2(doc);
}

const HEADER: ContainerHeader = {
  doc: 'nb:abc',
  nb: 'abc',
  dev: 'dev-1',
  schema: 1,
  at: { ms: 1_700_000_000_000, counter: 2 },
  app: '0.1.0',
};

function fixedHeader(bytes: Uint8Array, patch: (view: Uint8Array) => void): Uint8Array {
  const copy = bytes.slice();
  patch(copy);
  return copy;
}

describe('NEN1 container', () => {
  it('round-trips logs and snapshots with both codecs', async () => {
    const payload = sampleUpdate('x'.repeat(5000));
    for (const codec of ['none', 'gzip'] as const) {
      const bytes = await encodeContainer(HEADER, payload, { kind: 'log', codec });
      const decoded = await decodeContainer(bytes);
      expect(decoded.status).toBe('ok');
      if (decoded.status === 'ok') {
        expect(decoded.kind).toBe('log');
        expect(decoded.header).toEqual(HEADER);
        expect(decoded.payload).toEqual(payload);
      }
    }
    const snapHeader = { ...HEADER, covers: ['f1', 'f2'], supersedes: ['s0'], forceApply: true };
    const snap = await encodeContainer(snapHeader, payload, { kind: 'snap', codec: 'gzip' });
    const decodedSnap = await decodeContainer(snap);
    expect(decodedSnap).toMatchObject({ status: 'ok', kind: 'snap', header: snapHeader });
    expect(chooseCodec(new Uint8Array(10))).toBe('none');
    expect(chooseCodec(new Uint8Array(2048))).toBe('gzip');
  });

  it('rejects invalid headers when encoding and snapshot-only fields on logs', async () => {
    await expect(
      encodeContainer({ ...HEADER, schema: 0 }, sampleUpdate(), { kind: 'log', codec: 'none' }),
    ).rejects.toThrow(TypeError);
    expect(parseContainerHeader({ ...HEADER, covers: ['a'] }, 'log')).toBeNull();
    expect(parseContainerHeader({ ...HEADER, forceApply: 'yes' }, 'snap')).toBeNull();
    expect(parseContainerHeader({ ...HEADER, at: { ms: -1 } }, 'log')).toBeNull();
    expect(parseContainerHeader({ ...HEADER, nb: '' }, 'log')).toBeNull();
    expect(parseContainerHeader({ ...HEADER, app: 'x'.repeat(65) }, 'log')).toBeNull();
    expect(parseContainerHeader({ ...HEADER, supersedes: [1] }, 'snap')).toBeNull();
    expect(parseContainerHeader([], 'log')).toBeNull();
    expect(parseContainerHeader({ ...HEADER, dev: 3 }, 'log')).toBeNull();
    await expect(
      encodeContainer(
        { ...HEADER, app: '', covers: Array.from({ length: 4000 }, () => 'y'.repeat(300)) },
        sampleUpdate(),
        {
          kind: 'snap',
          codec: 'none',
        },
      ),
    ).rejects.toThrow(RangeError);
  });

  it('classifies unsupported and corrupt files without throwing', async () => {
    const good = await encodeContainer(HEADER, sampleUpdate(), { kind: 'log', codec: 'none' });
    const cases: [Uint8Array, string, string][] = [
      [good.subarray(0, 5), 'corrupt', 'truncated'],
      [fixedHeader(good, (b) => (b[0] = 0x41)), 'corrupt', 'magic'],
      [fixedHeader(good, (b) => (b[4] = 0)), 'corrupt', 'version'],
      [fixedHeader(good, (b) => (b[4] = 2)), 'unsupported', 'version'],
      [fixedHeader(good, (b) => (b[5] = 9)), 'unsupported', 'kind'],
      [fixedHeader(good, (b) => (b[6] = 7)), 'unsupported', 'codec'],
      [fixedHeader(good, (b) => (b[7] = 1)), 'unsupported', 'flags'],
      [fixedHeader(good, (b) => (b[7] = 4)), 'unsupported', 'flags'],
      [fixedHeader(good, (b) => (b[8] = 0xff)), 'corrupt', 'headerLength'],
      [fixedHeader(good, (b) => (b[12] = 0xff)), 'corrupt', 'header'],
      [
        fixedHeader(good, (b) => (b[good.length - 1] = (b[good.length - 1] ?? 0) ^ 0xff)),
        'corrupt',
        'payload',
      ],
      [fixedHeader(good, (b) => (b[6] = 1)), 'corrupt', 'gzip'],
    ];
    for (const [bytes, status, reason] of cases) {
      expect(await decodeContainer(bytes)).toEqual({ status, reason });
    }
    // A header that parses as JSON but fails validation.
    const badJson = new TextEncoder().encode(JSON.stringify({ doc: 'x' }));
    const forged = new Uint8Array(12 + badJson.length);
    forged.set(good.subarray(0, 8));
    new DataView(forged.buffer).setUint32(8, badJson.length, true);
    forged.set(badJson, 12);
    expect(await decodeContainer(forged)).toEqual({ status: 'corrupt', reason: 'header' });
  });

  it('never throws and never trusts the stored header length (fast-check)', async () => {
    const good = await encodeContainer(HEADER, sampleUpdate(), { kind: 'log', codec: 'gzip' });
    await fc.assert(
      fc.asyncProperty(
        fc.uint8Array({ maxLength: 300 }),
        fc.nat({ max: good.length }),
        fc.uint8Array({ minLength: 1, maxLength: 8 }),
        async (random, cut, flips) => {
          const mutated = good.slice(0, Math.max(cut, 0));
          flips.forEach((value, i) => {
            const index = (value * 31 + i * 7) % Math.max(mutated.length, 1);
            if (mutated.length > 0) {
              mutated[index] = (mutated[index] ?? 0) ^ (value | 1);
            }
          });
          for (const bytes of [random, mutated]) {
            const result = await decodeContainer(bytes);
            expect(['ok', 'unsupported', 'corrupt']).toContain(result.status);
            if (result.status === 'ok') {
              expect(result.payload.byteLength).toBeLessThanOrEqual(64 * 1024 * 1024);
            }
          }
        },
      ),
      { numRuns: fcRuns(150), seed: 1107 },
    );
  }, 30_000);

  it('round-trips arbitrary headers and payloads (fast-check)', async () => {
    const id = fc.string({ minLength: 1, maxLength: 40 });
    await fc.assert(
      fc.asyncProperty(
        id,
        id,
        fc.integer({ min: 1, max: 9 }),
        fc.array(id, { maxLength: 5 }),
        fc.string({ maxLength: 300 }),
        fc.boolean(),
        async (doc, dev, schema, covers, text, compress) => {
          const header: ContainerHeader = { ...HEADER, doc, dev, schema, covers };
          const payload = sampleUpdate(text);
          const bytes = await encodeContainer(header, payload, {
            kind: 'snap',
            codec: compress ? 'gzip' : 'none',
          });
          const decoded = await decodeContainer(bytes);
          expect(decoded).toEqual({ status: 'ok', kind: 'snap', header, payload });
        },
      ),
      { numRuns: fcRuns(60), seed: 1108 },
    );
  }, 30_000);

  it('aborts a gzip bomb as corrupt at the inflation cap', async () => {
    // 65 MiB of zeros compress to ~64 KiB; the real 64 MiB cap rejects it.
    const zeros = new Uint8Array(1024 * 1024);
    const stream = new ReadableStream<BufferSource>({
      start(controller) {
        for (let i = 0; i < 65; i++) {
          controller.enqueue(zeros);
        }
        controller.close();
      },
    }).pipeThrough(new CompressionStream('gzip'));
    const bomb = new Uint8Array(await new Response(stream).arrayBuffer());
    expect(bomb.byteLength).toBeLessThan(1024 * 1024);
    const headerBytes = new TextEncoder().encode(JSON.stringify(HEADER));
    const file = new Uint8Array(12 + headerBytes.length + bomb.length);
    file.set([0x4e, 0x45, 0x4e, 0x31, 1, 1, 1, 0]);
    new DataView(file.buffer).setUint32(8, headerBytes.length, true);
    file.set(headerBytes, 12);
    file.set(bomb, 12 + headerBytes.length);
    expect(await decodeContainer(file)).toEqual({ status: 'corrupt', reason: 'gzip' });
    // A smaller cap stops reading early too.
    expect(await gunzipBounded(await gzip(new Uint8Array(4096)), 1000)).toBeNull();
    expect(await gunzipBounded(new Uint8Array([1, 2, 3]), 1000)).toBeNull();
  }, 30_000);

  it('verifies both hashes and the header doc/dev before decoding', async () => {
    const bytes = await encodeContainer(HEADER, sampleUpdate(), { kind: 'log', codec: 'none' });
    const sha = await sha256Hex(bytes);
    const ok = { sha, sha256Checksum: sha, doc: 'nb:abc', dev: 'dev-1' };
    expect((await verifyAndDecode(bytes, ok)).status).toBe('ok');
    expect((await verifyAndDecode(bytes, { ...ok, sha256Checksum: undefined })).status).toBe('ok');
    expect(await verifyAndDecode(bytes, { ...ok, sha: undefined })).toEqual({
      status: 'corrupt',
      reason: 'hash',
    });
    expect(await verifyAndDecode(bytes, { ...ok, sha256Checksum: 'f'.repeat(64) })).toEqual({
      status: 'corrupt',
      reason: 'checksum',
    });
    expect(await verifyAndDecode(bytes, { ...ok, doc: 'nb:other' })).toEqual({
      status: 'corrupt',
      reason: 'mismatch',
    });
    const truncated = bytes.subarray(0, 20);
    const tSha = await sha256Hex(truncated);
    expect(
      (await verifyAndDecode(truncated, { ...ok, sha: tSha, sha256Checksum: tSha })).status,
    ).toBe('corrupt');
  });
});

describe('version manifests, kind 3 (B11-fix ruling 12)', () => {
  const MIB = 1024 * 1024;
  const MANIFEST = {
    versionId: 'ver-1',
    notebookId: 'abc',
    createdAt: 1_700_000_000_000,
    snapshots: { 'nb:abc': { fileId: 'f1', sha256: 'd'.repeat(64) } },
    blobs: ['e'.repeat(64)],
  };
  const json = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
  /** A JSON object of exactly `size` bytes. */
  const manifestOfSize = (size: number): Uint8Array => json({ p: 'x'.repeat(size - 8) });
  /** A kind 3 container around any payload: encoded as a log (no payload check), kind patched. */
  async function forgedVersion(
    payload: Uint8Array,
    codec: 'none' | 'gzip' = 'none',
    header: ContainerHeader = HEADER,
  ): Promise<Uint8Array> {
    const bytes = await encodeContainer(header, payload, { kind: 'log', codec });
    bytes[5] = 3;
    return bytes;
  }

  it('round-trips a manifest with both codecs, never decodes it as Yjs, and reads `versions` (P6)', async () => {
    const payload = json(MANIFEST);
    for (const codec of ['none', 'gzip'] as const) {
      const bytes = await encodeContainer(HEADER, payload, { kind: 'version', codec });
      expect(bytes[5]).toBe(3);
      expect(await decodeContainer(bytes)).toEqual({
        status: 'ok',
        kind: 'version',
        header: HEADER,
        payload,
      });
      const sha = await sha256Hex(bytes);
      expect(
        await verifyAndDecode(bytes, { sha, sha256Checksum: sha, doc: 'nb:abc', dev: 'dev-1' }),
      ).toMatchObject({ status: 'ok', kind: 'version', payload });
    }
    // The same JSON is no Yjs update: as a log it fails the scratch decode a version skips.
    const asLog = await encodeContainer(HEADER, payload, { kind: 'log', codec: 'none' });
    expect(await decodeContainer(asLog)).toEqual({ status: 'corrupt', reason: 'payload' });
    // A manifest of exactly 1 MiB is accepted, stored or compressed.
    const full = manifestOfSize(VERSION_MANIFEST_MAX_BYTES);
    expect(full.byteLength).toBe(MIB);
    for (const codec of ['none', 'gzip'] as const) {
      const bytes = await encodeContainer(HEADER, full, { kind: 'version', codec });
      expect(await decodeContainer(bytes)).toMatchObject({ status: 'ok', kind: 'version' });
    }
    // The `versions` folder (§3) and the `k=ver` file properties.
    expect(DIR_NAMES).toContain('versions');
    const dir = buildAppProperties({ k: 'dir', dir: 'versions' });
    expect(dir).toEqual({ nen: '1', k: 'dir', dir: 'versions' });
    expect(parseAppProperties(dir)).toEqual({ k: 'dir', dir: 'versions' });
    expect(formatVersionOf('versions')).toBeNull();
    const sha = 'f'.repeat(64);
    const ver = buildAppProperties({ k: 'ver', nb: 'abc', dev: 'dev-1', sha, sch: 1 });
    expect(parseAppProperties(ver)).toEqual({ k: 'ver', nb: 'abc', dev: 'dev-1', sha, sch: 1 });
  });

  it('rejects a manifest over 1 MiB, in invalid UTF-8, invalid JSON or not an object', async () => {
    const over = manifestOfSize(VERSION_MANIFEST_MAX_BYTES + 1);
    expect(await decodeContainer(await forgedVersion(over))).toEqual({
      status: 'corrupt',
      reason: 'payload',
    });
    expect(await decodeContainer(await forgedVersion(over, 'gzip'))).toEqual({
      status: 'corrupt',
      reason: 'gzip',
    });
    // A smaller caller cap still applies to versions.
    const small = await encodeContainer(HEADER, json(MANIFEST), { kind: 'version', codec: 'gzip' });
    expect(await decodeContainer(small, { maxPayloadBytes: 10 })).toEqual({
      status: 'corrupt',
      reason: 'gzip',
    });
    const invalid: Uint8Array[] = [
      new Uint8Array([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]), // {"a":"\xff"}
      new Uint8Array([0x7b, 0x22, 0x61, 0x22, 0x3a, 0xed, 0xa0, 0x80, 0x7d]), // lone surrogate
      new TextEncoder().encode('{"a":'),
      new TextEncoder().encode(''),
      json([MANIFEST]),
      json('manifest'),
      json(null),
      json(42),
      sampleUpdate('not a manifest'),
    ];
    for (const payload of invalid) {
      for (const codec of ['none', 'gzip'] as const) {
        expect(await decodeContainer(await forgedVersion(payload, codec))).toEqual({
          status: 'corrupt',
          reason: 'payload',
        });
      }
    }
  });

  it('requires `doc` = `nb:<nb>` in a version header and a manifest payload when encoding', async () => {
    const noNb = { doc: 'nb:abc', dev: 'dev-1', schema: 1, at: HEADER.at, app: '0.1.0' };
    expect(parseContainerHeader(HEADER, 'version')).toEqual(HEADER);
    expect(parseContainerHeader(noNb, 'version')).toBeNull();
    expect(parseContainerHeader(noNb, 'log')).toEqual(noNb);
    expect(parseContainerHeader({ ...HEADER, doc: 'pg:p1' }, 'version')).toBeNull();
    expect(parseContainerHeader({ ...HEADER, doc: 'nb:other' }, 'version')).toBeNull();
    expect(parseContainerHeader({ ...HEADER, covers: ['f1'] }, 'version')).toBeNull();
    const pageHeader = { ...HEADER, doc: 'pg:p1' };
    expect(await decodeContainer(await forgedVersion(json(MANIFEST), 'none', pageHeader))).toEqual({
      status: 'corrupt',
      reason: 'header',
    });
    await expect(
      encodeContainer(pageHeader, json(MANIFEST), { kind: 'version', codec: 'none' }),
    ).rejects.toThrow(TypeError);
    for (const payload of [
      sampleUpdate(),
      json([1]),
      manifestOfSize(VERSION_MANIFEST_MAX_BYTES + 1),
    ]) {
      await expect(
        encodeContainer(HEADER, payload, { kind: 'version', codec: 'gzip' }),
      ).rejects.toThrow(TypeError);
    }
  });
});

describe('names, appProperties, device file, README', () => {
  it('builds names with `:` replaced and extensions from the mime', () => {
    expect(logName('nb:abc', 'dev1', 7)).toBe('nb_abc.dev1.7.nenlog');
    expect(snapName('pg:p1', 'dev1', 8)).toBe('pg_p1.dev1.8.nensnap');
    expect(blobName('a'.repeat(64), 'image/png')).toBe(`${'a'.repeat(64)}.png`);
    expect(blobName('b'.repeat(64), 'application/x-unknown')).toBe('b'.repeat(64));
    expect(extensionForMime('audio/mp4; codecs=aac')).toBe('.m4a');
    expect(deviceFileName('d:1')).toBe('d_1.json');
    expect(exportName('My/Notes')).toBe('My Notes.pdf');
    expect(exportName('  ')).toBe('Notebook.pdf');
  });

  it('builds and parses appProperties with validation and size limits', () => {
    const sha = 'c'.repeat(64);
    const built = buildAppProperties({ k: 'log', doc: 'nb:x', nb: 'x', dev: 'd', sha, sch: 1 });
    expect(built).toEqual({ nen: '1', k: 'log', doc: 'nb:x', nb: 'x', dev: 'd', sha, sch: '1' });
    expect(parseAppProperties(built)).toEqual({
      k: 'log',
      doc: 'nb:x',
      nb: 'x',
      dev: 'd',
      sha,
      sch: 1,
    });
    expect(() => buildAppProperties({ k: 'log', doc: 'x'.repeat(130) })).toThrow(RangeError);
    expect(() => buildAppProperties({ k: 'dir', dir: 'bad' })).toThrow(RangeError);
    expect(() => buildAppProperties({ k: 'blob', sha: 'xyz' })).toThrow(RangeError);
    expect(parseAppProperties({ nen: '1', k: 'dir', dir: 'v2' })).toEqual({ k: 'dir', dir: 'v2' });
    expect(parseAppProperties({ nen: '1', k: 'dir', dir: 'nope' })).toBeNull();
    expect(parseAppProperties({ nen: '2', k: 'log' })).toBeNull();
    expect(parseAppProperties({ nen: '1', k: 'zzz' })).toBeNull();
    expect(parseAppProperties({ nen: '1', k: 'log', doc: 'nb:x' })).toBeNull();
    expect(parseAppProperties({ nen: '1', k: 'blob' })).toBeNull();
    expect(parseAppProperties({ nen: '1', k: 'blob', sha: 'q' })).toBeNull();
    expect(parseAppProperties({ nen: '1', k: 'root', doc: '' })).toBeNull();
    expect(
      parseAppProperties({ nen: '1', k: 'log', doc: 'a', dev: 'b', sha, sch: '0' }),
    ).toBeNull();
    expect(parseAppProperties(null)).toBeNull();
    expect(parseAppProperties([])).toBeNull();
    expect(formatVersionOf('v1')).toBe(1);
    expect(formatVersionOf('v12')).toBe(12);
    expect(formatVersionOf('log')).toBeNull();
    expect(formatVersionOf(undefined)).toBeNull();
  });

  it('encodes and validates the device file', () => {
    const file = {
      deviceId: 'd1',
      name: 'iPad',
      platform: 'web',
      appVersion: '0.1.0',
      schemas: { lib: 1, nb: 1 },
      container: 1,
      createdAt: 1,
      lastSeen: 2,
    };
    expect(decodeDeviceFile(encodeDeviceFile(file))).toEqual(file);
    expect(decodeDeviceFile(new Uint8Array([0xff]))).toBeNull();
    expect(decodeDeviceFile(new TextEncoder().encode('[]'))).toBeNull();
    expect(
      decodeDeviceFile(new TextEncoder().encode(JSON.stringify({ ...file, deviceId: '' }))),
    ).toBeNull();
    expect(
      decodeDeviceFile(new TextEncoder().encode(JSON.stringify({ ...file, schemas: [] }))),
    ).toBeNull();
    expect(
      decodeDeviceFile(new TextEncoder().encode(JSON.stringify({ ...file, schemas: { a: -1 } }))),
    ).toBeNull();
  });

  it('README says "Made by Kav1n" in exactly five lines', () => {
    expect(README_TEXT).toContain('Made by Kav1n');
    expect(README_TEXT.split('\n')).toHaveLength(5);
  });
});
