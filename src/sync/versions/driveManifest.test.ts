import { describe, expect, it } from 'vitest';
import { sha256Hex } from '@/lib/sha256';
import { CURRENT_SCHEMA, notebookDocId } from '@/model';
import type { DriveFile } from '../drive/client';
import { type CompactionInput, planCompaction } from '../engine/compactor';
import type { CoversEntry } from '../engine/context';
import { type ContainerHeader, encodeContainer } from '../format/container';
import { verName } from '../format/names';
import {
  DRIVE_VERSION_MAX_TITLE,
  type DriveVersionManifest,
  encodeDriveManifest,
  parseDriveManifest,
} from './driveManifest';
import { decodeManifestFile } from './driveVersions';

/**
 * B11v V8: the Drive version manifest format (strict UTF-8 JSON in a kind 3 container), its verification, the
 * `.nenver` file name, and the two compactor hooks (a version snapshot bypasses the thresholds; pinned snapshots are
 * never retired).
 */

const NB = 'nb-1';
const DEV = 'dev-a';
const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);
const SHA_C = 'c'.repeat(64);

function manifest(overrides: Partial<DriveVersionManifest> = {}): DriveVersionManifest {
  return {
    versionId: 'ver-1',
    notebookId: NB,
    title: 'Mechanics',
    createdAt: Date.UTC(2026, 11, 8, 9, 30),
    deviceId: DEV,
    deviceName: 'iPad Air',
    snapshots: {
      'pg:p2': { fileId: 'snap-p2', sha256: SHA_B },
      [notebookDocId(NB)]: { fileId: 'snap-nb', sha256: SHA_A },
      'pg:p1': { fileId: 'snap-p1', sha256: SHA_C },
    },
    blobs: [SHA_C, SHA_A, SHA_C],
    ...overrides,
  };
}

function json(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

function rawManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    versionId: 'ver-1',
    notebookId: NB,
    title: 'Mechanics',
    createdAt: 1,
    deviceId: DEV,
    deviceName: 'iPad',
    snapshots: { [notebookDocId(NB)]: { fileId: 'snap-nb', sha256: SHA_A } },
    blobs: [],
    ...overrides,
  };
}

const expected = { notebookId: NB, deviceId: DEV };

describe('Drive version manifest format (V8)', () => {
  it('encodes fields in a fixed order with sorted snapshot keys and sorted, unique blobs, and parses back', () => {
    const bytes = encodeDriveManifest(manifest());
    const text = new TextDecoder().decode(bytes);
    expect(Object.keys(JSON.parse(text) as object)).toEqual([
      'versionId',
      'notebookId',
      'title',
      'createdAt',
      'deviceId',
      'deviceName',
      'snapshots',
      'blobs',
    ]);
    expect(text.indexOf('"nb:nb-1"')).toBeLessThan(text.indexOf('"pg:p1"'));
    expect(text.indexOf('"pg:p1"')).toBeLessThan(text.indexOf('"pg:p2"'));
    const parsed = parseDriveManifest(bytes, expected);
    expect(parsed).toEqual({ ...manifest(), blobs: [SHA_A, SHA_C] });
    // Byte-stable: encoding the parsed manifest again gives the same bytes.
    expect(parsed === null ? null : [...encodeDriveManifest(parsed)]).toEqual([...bytes]);
  });

  it('accepts an empty title and device name, and a notebook-only snapshot map', () => {
    expect(
      parseDriveManifest(json(rawManifest({ title: '', deviceName: '' })), expected),
    ).not.toBeNull();
  });

  it.each([
    ['not UTF-8', new Uint8Array([0x7b, 0xff, 0x7d])],
    ['not JSON', new TextEncoder().encode('{"versionId":')],
    ['an array', json([rawManifest()])],
    ['another notebook', json(rawManifest({ notebookId: 'nb-2' }))],
    ['another device', json(rawManifest({ deviceId: 'dev-b' }))],
    ['an empty version id', json(rawManifest({ versionId: '' }))],
    ['a title over the cap', json(rawManifest({ title: 'x'.repeat(DRIVE_VERSION_MAX_TITLE + 1) }))],
    ['a negative date', json(rawManifest({ createdAt: -1 }))],
    ['a string date', json(rawManifest({ createdAt: '1' }))],
    [
      'no notebook snapshot',
      json(rawManifest({ snapshots: { 'pg:p1': { fileId: 'f', sha256: SHA_A } } })),
    ],
    [
      "another notebook's snapshot",
      json(rawManifest({ snapshots: { 'nb:nb-2': { fileId: 'f', sha256: SHA_A } } })),
    ],
    [
      'a library snapshot',
      json(
        rawManifest({
          snapshots: {
            [notebookDocId(NB)]: { fileId: 'f', sha256: SHA_A },
            lib: { fileId: 'g', sha256: SHA_B },
          },
        }),
      ),
    ],
    [
      'an uppercase snapshot hash',
      json(
        rawManifest({
          snapshots: { [notebookDocId(NB)]: { fileId: 'f', sha256: 'A'.repeat(64) } },
        }),
      ),
    ],
    [
      'an empty snapshot file id',
      json(rawManifest({ snapshots: { [notebookDocId(NB)]: { fileId: '', sha256: SHA_A } } })),
    ],
    ['a duplicate blob', json(rawManifest({ blobs: [SHA_A, SHA_A] }))],
    ['a short blob hash', json(rawManifest({ blobs: ['abc'] }))],
    ['blobs that are not a list', json(rawManifest({ blobs: SHA_A }))],
  ])('rejects %s', (_label, payload) => {
    expect(parseDriveManifest(payload, expected)).toBeNull();
  });

  it('names manifest files <nb>.<deviceId>.<n>.nenver', () => {
    expect(verName('nb-1', 'dev-a', 7)).toBe('nb-1.dev-a.7.nenver');
  });
});

describe('decodeManifestFile (V8 verification)', () => {
  async function container(
    payload: Uint8Array,
    options: { readonly kind?: 'version' | 'log'; readonly doc?: string } = {},
  ): Promise<Uint8Array> {
    const header: ContainerHeader = {
      doc: options.doc ?? notebookDocId(NB),
      nb: NB,
      dev: DEV,
      schema: CURRENT_SCHEMA.nb,
      at: { ms: 1, counter: 0 },
      app: 'test',
    };
    return (
      await encodeContainer(header, payload, { kind: options.kind ?? 'version', codec: 'none' })
    ).slice();
  }

  const fileOf = async (bytes: Uint8Array, sch: number | undefined = CURRENT_SCHEMA.nb) => ({
    notebookId: NB,
    deviceId: DEV,
    sha: await sha256Hex(bytes),
    sch,
  });

  it('reads a valid manifest', async () => {
    const bytes = await container(encodeDriveManifest(manifest()));
    const read = await decodeManifestFile(bytes, await fileOf(bytes));
    expect(read.status).toBe('ok');
  });

  it('is corrupt when the bytes do not match the sha, the kind is not version, or the payload is malformed', async () => {
    const good = await container(encodeDriveManifest(manifest()));
    const wrongSha = { ...(await fileOf(good)), sha: SHA_A };
    expect(await decodeManifestFile(good, wrongSha)).toEqual({ status: 'corrupt' });
    const log = await container(encodeDriveManifest(manifest()), { kind: 'log' });
    expect(await decodeManifestFile(log, await fileOf(log))).toEqual({ status: 'corrupt' });
    const odd = await container(json({ future: true }));
    expect(await decodeManifestFile(odd, await fileOf(odd))).toEqual({ status: 'corrupt' });
    const otherDevice = await container(encodeDriveManifest(manifest({ deviceId: 'dev-b' })));
    expect(await decodeManifestFile(otherDevice, await fileOf(otherDevice))).toEqual({
      status: 'corrupt',
    });
  });

  it('is unsupported for a newer container version, or a payload it cannot parse from a newer schema', async () => {
    const newer = await container(encodeDriveManifest(manifest()));
    newer[4] = (newer[4] ?? 0) + 1;
    expect(await decodeManifestFile(newer, await fileOf(newer))).toEqual({
      status: 'unsupported',
    });
    const future = await container(json({ future: true }));
    expect(await decodeManifestFile(future, await fileOf(future, CURRENT_SCHEMA.nb + 1))).toEqual({
      status: 'unsupported',
    });
  });
});

describe('compactor hooks (V8)', () => {
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;
  const date = 100 * DAY;

  function driveFile(id: string, createdMs: number): DriveFile {
    return {
      id,
      name: `${id}.nenlog`,
      createdTime: new Date(createdMs).toISOString(),
      size: '100',
    };
  }

  function header(covers: readonly string[], supersedes: readonly string[] = []): CoversEntry {
    return { covers, supersedes, dev: 'me' };
  }

  const plan = (input: Partial<CompactionInput>) =>
    planCompaction({
      logs: [],
      snaps: [],
      headers: new Map(),
      applied: new Set(),
      busy: false,
      date,
      deviceId: 'me',
      ...input,
    });

  it('a version snapshot needs no log count or size; the quiet time holds unless the request is explicit', () => {
    const quietLog = driveFile('l1', date - HOUR);
    const freshLog = driveFile('l2', date - MINUTE);
    const applied = new Set(['l1', 'l2']);
    expect(plan({ logs: [quietLog], applied }).snapshot).toBeNull();
    expect(plan({ logs: [quietLog], applied, version: { explicit: false } }).snapshot).toEqual({
      covers: ['l1'],
      supersedes: [],
    });
    expect(
      plan({ logs: [quietLog, freshLog], applied, version: { explicit: false } }).snapshot,
    ).toBeNull();
    expect(
      plan({ logs: [quietLog, freshLog], applied, version: { explicit: true } }).snapshot,
    ).toEqual({ covers: ['l1', 'l2'], supersedes: [] });
    // Still never while busy or with an unapplied snapshot.
    expect(
      plan({ logs: [quietLog], applied, busy: true, version: { explicit: true } }).snapshot,
    ).toBeNull();
    expect(
      plan({
        logs: [quietLog],
        snaps: [driveFile('s1', date - DAY)],
        applied,
        version: { explicit: true },
      }).snapshot,
    ).toBeNull();
  });

  it('a pinned snapshot is never retired; pins change no log deletion', () => {
    const snaps = [driveFile('s1', date - 10 * DAY), driveFile('s2', date - 2 * DAY)];
    const logs = [driveFile('l1', date - 11 * DAY), driveFile('l3', date - 3 * DAY)];
    const headers = new Map([
      ['s1', header(['l1'])],
      ['s2', header(['l3'], ['s1'])],
    ]);
    const applied = new Set(['s1', 's2', 'l1', 'l3']);
    const base = { snaps, logs, headers, applied };
    expect(plan(base)).toMatchObject({ retireSnaps: ['s1'], deleteLogs: ['l3'] });
    expect(plan({ ...base, pinned: new Set(['s1']) })).toMatchObject({
      retireSnaps: [],
      deleteLogs: ['l3'],
    });
    expect(plan({ ...base, pinned: new Set(['other']) }).retireSnaps).toEqual(['s1']);
    expect(plan({ ...base, pinned: 'all' })).toMatchObject({ retireSnaps: [], deleteLogs: ['l3'] });
  });
});
