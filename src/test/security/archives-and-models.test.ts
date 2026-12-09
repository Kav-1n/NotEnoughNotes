import 'fake-indexeddb/auto';
/**
 * S1 security review (PRD §10 Security gate; docs/task-specs/S1.md surfaces 5, 9 and 11). Hostile archives against
 * the app's one archive import, `importNenBackup`: the spec's `importNotebook` and `importBackup` are both this
 * function (the format comes from `manifest.format`), so every attack runs against a `.nenbackup` and a `.nen`.
 * The archives come from real exports over real stores and are imported with the default limits: each hostile one is
 * refused before any entry is read past its declared size, with zero IndexedDB writes and the live library unchanged.
 * Then the recognition model: the shipped manifest is `scripts/models.lock.json`, every URL stays on our origin under
 * `BASE_URL`, a one-bit flip anywhere fails SHA-256, leaves nothing in `nen-models` and never reaches
 * onnxruntime-web; and the service worker stores no network answer, so `nen-models` (written only by the verified
 * downloader) is the only Cache Storage the shipped code fills.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
/* eslint-disable nen/import-boundaries -- S1 security tests drive feature internals and the app's own ZIP library, fflate, directly: the bomb test spies on the Inflate instance the reader uses (test-only, never shipped; D1) */
import { deflateSync, Inflate } from 'fflate';
import { importNenBackup } from '@/features/export/backup/importer';
import {
  MAX_ARCHIVE_ENTRIES,
  MAX_BACKUP_DOC_BYTES,
  MAX_BACKUP_MANIFEST_BYTES,
  MAX_BACKUP_TOTAL_BYTES,
} from '@/features/export/backup/limits';
import {
  BackupImportError,
  type BackupImportErrorCode,
  type ImportNenBackupDeps,
} from '@/features/export/backup/types';
import { writeNenBackup } from '@/features/export/backup/writer';
import { readZipDirectory, readZipEntryBytes } from '@/features/export/backup/zipReader';
import { MODELS_CACHE } from '@/features/recognition/constants';
import { MODEL_MANIFEST } from '@/features/recognition/manifest';
import {
  ModelDownloadError,
  ModelMissingError,
  downloadModel,
  partUrls,
  readModelFiles,
  resolvePartUrl,
  type CacheLike,
  type CacheStorageLike,
  type FetchLike,
} from '@/features/recognition/models';
import {
  MODEL_MISSING_ERROR,
  downloadErrorOf,
  recognizeRequest,
} from '@/features/recognition/protocol';
import type { ManifestRole, ModelManifest } from '@/features/recognition/types';
import { createRecognitionHandler, type CreateSessions } from '@/features/recognition/worker';
import { TOOL, encodeStroke } from '@/ink';
import { sha256Hex } from '@/lib/sha256';
import {
  CURRENT_SCHEMA,
  RESERVED_CLIENT_IDS,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
} from '@/model';
import { createFakeBridge, type FakeBridge } from '@/platform/testing';
import { createIsolatedIdb } from '@/test/data';
import { makeStroke } from '@/test/ink/fixtures';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { createTestServices, type TestServices, type TestServicesHandle } from '@/test/services';
/* eslint-enable nen/import-boundaries */

const APP_VERSION = '1.4.0-s1';
/** A local time, so nothing depends on the time zone. */
const EXPORTED_AT = new Date(2026, 11, 9, 8, 0).getTime();
const MiB = 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const fs = getNodeFs();
const nodePath = getNodePath();
const ROOT = getRepoRoot();

function readSource(relative: string): string {
  return fs.readFileSync(nodePath.join(ROOT, relative), 'utf8');
}

/** Shipped TypeScript under `relativeDir` (no tests, benches, fixtures or `testing/` fakes). */
function productionFiles(relativeDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(nodePath.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!['test', 'testing', '__fixtures__'].includes(entry.name)) walk(rel);
      } else if (
        /\.tsx?$/.test(entry.name) &&
        !/\.(?:test|bench|spec)\.tsx?$/.test(entry.name) &&
        !entry.name.endsWith('.d.ts')
      ) {
        out.push(rel);
      }
    }
  };
  walk(relativeDir);
  return out;
}

/** Source without block comments and whole-line `//` comments (for import scans). */
function codeOf(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function required<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}.`);
  return value;
}

function concat(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function flipBit(bytes: Uint8Array, index: number, bit: number): Uint8Array {
  const out = bytes.slice();
  out[index] = (out[index] ?? 0) ^ (1 << bit);
  return out;
}

// --- Stores ---------------------------------------------------------------------------------------------------------

const handles: TestServicesHandle[] = [];

afterEach(async () => {
  while (handles.length > 0) {
    await handles.pop()?.dispose();
  }
});

interface Rig {
  readonly handle: TestServicesHandle;
  readonly services: TestServices;
  readonly bridge: FakeBridge;
}

async function createRig(): Promise<Rig> {
  const bridge = createFakeBridge();
  const handle = await createTestServices({
    indexedDB: createIsolatedIdb().indexedDB,
    appVersion: APP_VERSION,
    bridge,
  });
  handles.push(handle);
  return { handle, services: handle.services, bridge };
}

function importDeps(rig: Rig): ImportNenBackupDeps {
  const { services } = rig;
  return {
    store: services.store,
    docStore: services.docStore,
    blobStore: services.blobStore,
    model: services.model,
    idle: rig.handle.idle,
  };
}

function writesSince(rig: Rig, mark: number): string[] {
  return rig.handle.faultyIdb.transactions
    .slice(mark)
    .filter((tx) => tx.mode === 'readwrite')
    .map((tx) => tx.storeNames.join('+'));
}

interface Seeded {
  readonly notebookId: string;
  readonly pageId: string;
  readonly blob: string;
}

/** One tagged notebook with one page holding a stroke and an image item, and the image as a notebook asset. */
async function seed(services: TestServices): Promise<Seeded> {
  const lib = services.library.accessor;
  const blob = await services.blobStore.put(
    new Blob([encoder.encode('whiteboard photo')], { type: 'image/png' }),
    'image/png',
  );
  const tag = lib.tags.create({ name: 'exam' }, 'local');
  const entry = lib.notebooks.create({ title: 'Mechanics', tags: [tag.id] }, 'local');
  const nbDocId = notebookDocId(entry.id);
  const nbDoc = await services.docStore.open(nbDocId);
  const pageId = ((): string => {
    try {
      const nb = notebookOf(nbDoc, services.model);
      nb.ensureMeta({ notebookId: entry.id }, 'local');
      nb.registerAsset({ sha256: blob, kind: 'image', mime: 'image/png', bytes: 16 }, 'local');
      return nb.pages.create(undefined, 'local').id;
    } finally {
      services.docStore.release(nbDocId);
    }
  })();
  const pgDocId = pageDocId(pageId);
  const pgDoc = await services.docStore.open(pgDocId);
  try {
    const page = pageOf(pgDoc, services.model);
    page.ensureMeta({ pageId, notebookId: entry.id }, 'local');
    page.setStroke('s-1', Uint8Array.of(1, 2, 3), 'local');
    page.createItem(
      {
        id: 'img-1',
        kind: 'image',
        frame: { x: 0, y: 0, w: 10, h: 10, rot: 0 },
        blob,
        px: { w: 10, h: 10 },
        mime: 'image/png',
      },
      'local',
    );
  } finally {
    services.docStore.release(pgDocId);
  }
  await services.docStore.flush();
  return { notebookId: entry.id, pageId, blob };
}

type Format = 'nenbackup' | 'nen';

/** A `.nenbackup` of the whole library and a `.nen` of the seeded notebook, as the app writes them. */
async function exportBoth(rig: Rig, seeded: Seeded): Promise<readonly [Format, Blob][]> {
  const { services } = rig;
  await writeNenBackup({
    docStore: services.docStore,
    blobStore: services.blobStore,
    model: services.model,
    bridge: rig.bridge,
    appVersion: APP_VERSION,
    idle: rig.handle.idle,
    now: () => EXPORTED_AT,
  });
  const backup = required(rig.bridge.savedFiles.at(-1), '.nenbackup').blob;
  await services.exportNotebook(seeded.notebookId);
  const nen = required(rig.bridge.savedFiles.at(-1), '.nen').blob;
  expect(nen).not.toBe(backup);
  return [
    ['nenbackup', backup],
    ['nen', nen],
  ];
}

/** SHA-256 of the library and of the seeded notebook's docs: proof that nothing live changed. */
async function liveHashes(rig: Rig, seeded: Seeded): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const docId of ['lib', notebookDocId(seeded.notebookId), pageDocId(seeded.pageId)]) {
    out[docId] = await sha256Hex(await rig.services.docStore.exportState(docId));
  }
  return out;
}

async function refusal(promise: Promise<unknown>): Promise<BackupImportError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof BackupImportError) return error;
    throw error;
  }
  throw new Error('Expected the import to be refused.');
}

// --- Archives -------------------------------------------------------------------------------------------------------

type Files = Map<string, Uint8Array>;

interface ManifestJson {
  [key: string]: unknown;
  docs: { docId: string; sha256: string; bytes: number }[];
  totalBytes: number;
}

async function unpack(file: Blob): Promise<Files> {
  const dir = await readZipDirectory(file);
  const files: Files = new Map();
  for (const entry of dir.entries) {
    files.set(entry.name, await readZipEntryBytes(file, entry));
  }
  return files;
}

function manifestOf(files: Files): ManifestJson {
  return JSON.parse(decoder.decode(required(files.get('manifest.json')))) as ManifestJson;
}

/**
 * The archive's files after `edit`, with a manifest that still describes them: doc checksums follow the edited bytes
 * (unless `resealDocs` is false) and `totalBytes` matches. `text` rewrites the manifest's JSON text.
 */
async function sealed(
  files: Files,
  edit?: (files: Files, manifest: ManifestJson) => void,
  options: { readonly resealDocs?: boolean; readonly text?: (json: string) => string } = {},
): Promise<Files> {
  const out = new Map(files);
  const manifest = manifestOf(out);
  out.delete('manifest.json');
  edit?.(out, manifest);
  if (options.resealDocs ?? true) {
    for (const doc of manifest.docs) {
      const bytes = out.get(`docs/${doc.docId}.ybin`);
      if (bytes !== undefined) {
        doc.sha256 = await sha256Hex(bytes);
        doc.bytes = bytes.byteLength;
      }
    }
  }
  const text = options.text ?? ((json: string): string => json);
  let payload = 0;
  for (const bytes of out.values()) payload += bytes.byteLength;
  let total = payload;
  let json = '';
  for (let round = 0; round < 8; round++) {
    manifest.totalBytes = total;
    json = text(JSON.stringify(manifest));
    const next = payload + encoder.encode(json).byteLength;
    if (next === total) break;
    total = next;
  }
  return new Map([['manifest.json', encoder.encode(json)], ...out]);
}

function renameDoc(files: Files, manifest: ManifestJson, from: string, to: string): void {
  const bytes = required(files.get(`docs/${from}.ybin`), from);
  files.delete(`docs/${from}.ybin`);
  files.set(`docs/${to}.ybin`, bytes);
  required(manifest.docs.find((doc) => doc.docId === from)).docId = to;
}

interface ZipSpec {
  readonly name: string | Uint8Array;
  readonly data: Uint8Array;
  /** Deflate the data (method 8); stored otherwise. */
  readonly deflate?: boolean;
  /** A deflate stream written instead of `deflateSync(data)` (method 8): a size lie or damaged data. */
  readonly stream?: Uint8Array;
  /** The uncompressed size both headers declare (default `data.byteLength`). */
  readonly declaredSize?: number;
  /** Central-directory "version made by" (default 20: host 0, as fflate writes). */
  readonly madeBy?: number;
  /** Central-directory external attributes (default 0, as fflate writes). */
  readonly externalAttrs?: number;
}

/** A ZIP written field by field, with the knobs the reader checks (CRC-32 is 0: the reader never checks it). */
function buildZip(entries: readonly ZipSpec[], options: { readonly count?: number } = {}): Blob {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = typeof entry.name === 'string' ? encoder.encode(entry.name) : entry.name;
    const method = entry.deflate === true || entry.stream !== undefined ? 8 : 0;
    const payload = entry.stream ?? (method === 8 ? deflateSync(entry.data) : entry.data);
    const size = entry.declaredSize ?? entry.data.byteLength;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, method, true);
    local.setUint16(12, 0x5821, true);
    local.setUint32(18, payload.byteLength, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.byteLength, true);
    parts.push(new Uint8Array(local.buffer), name, payload);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, entry.madeBy ?? 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, method, true);
    cd.setUint16(14, 0x5821, true);
    cd.setUint32(20, payload.byteLength, true);
    cd.setUint32(24, size, true);
    cd.setUint16(28, name.byteLength, true);
    cd.setUint32(38, entry.externalAttrs ?? 0, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.byteLength + payload.byteLength;
  }
  const cdSize = central.reduce((sum, part) => sum + part.byteLength, 0);
  const count = (options.count ?? entries.length) & 0xffff;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, count, true);
  end.setUint16(10, count, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[]);
}

function specsOf(files: Files, each: Omit<ZipSpec, 'name' | 'data'> = {}): ZipSpec[] {
  return Array.from(files, ([name, data]) => ({ ...each, name, data }));
}

function zipOf(files: Files, each: Omit<ZipSpec, 'name' | 'data'> = {}): Blob {
  return buildZip(specsOf(files, each));
}

/** `files` with one entry's knobs changed. */
function zipWith(files: Files, target: string, knobs: Omit<ZipSpec, 'name' | 'data'>): Blob {
  required(files.get(target), target);
  return buildZip(
    Array.from(files, ([name, data]) =>
      name === target ? { ...knobs, name, data } : { name, data },
    ),
  );
}

/** `count` empty stored entries with 5-byte names, written straight into one buffer. */
function manyEntryZip(count: number): Blob {
  const local = 30 + 5;
  const central = 46 + 5;
  const bytes = new Uint8Array(count * (local + central) + 22);
  const view = new DataView(bytes.buffer);
  const cdStart = count * local;
  for (let i = 0; i < count; i++) {
    const name = encoder.encode(`e${i.toString(36).padStart(4, '0')}`);
    const at = i * local;
    view.setUint32(at, 0x04034b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 26, name.byteLength, true);
    bytes.set(name, at + 30);
    const cd = cdStart + i * central;
    view.setUint32(cd, 0x02014b50, true);
    view.setUint16(cd + 4, 20, true);
    view.setUint16(cd + 6, 20, true);
    view.setUint16(cd + 28, name.byteLength, true);
    view.setUint32(cd + 42, at, true);
    bytes.set(name, cd + 46);
  }
  const end = cdStart + count * central;
  view.setUint32(end, 0x06054b50, true);
  view.setUint16(end + 8, count & 0xffff, true);
  view.setUint16(end + 10, count & 0xffff, true);
  view.setUint32(end + 12, count * central, true);
  view.setUint32(end + 16, cdStart, true);
  return new Blob([bytes]);
}

/** Unix modes in the high 16 bits of the external attributes. */
const MODE = {
  regular: 0x81a40000,
  symlink: 0xa1ff0000,
  directory: 0x41ed0000,
  charDevice: 0x21b60000,
  fifo: 0x11b60000,
} as const;
const HOST_UNIX = 0x0314;
const HOST_MACOS = 0x1314;

const HOSTILE_NAMES = [
  '../evil',
  '../../../../etc/passwd',
  '/etc/passwd',
  'docs\\..\\evil',
  'docs/../lib.ybin',
  'C:\\evil.ybin',
  './manifest.json',
  'docs//lib.ybin',
  'docs/./lib.ybin',
  'MANIFEST.JSON',
  'manifest.json/',
  'docs/',
  'docs/lib.ybin\u0000.png',
  'docs/nb:..%2f..%2fx.ybin',
  'docs/nb:x/../../y.ybin',
  `docs/nb:${'a'.repeat(129)}.ybin`,
  'blobs/../../x',
  `blobs/${'A'.repeat(64)}`,
  `blobs/${'0'.repeat(63)}`,
  'docs/lib.ybin ',
  '\u202edocs/lib.ybin',
];

const POISON = '{"polluted":"yes"}';
const PROTOTYPES: readonly [string, object][] = [
  ['Object', Object.prototype],
  ['Array', Array.prototype],
  ['Function', Function.prototype],
];
const PROTOTYPE_KEYS = PROTOTYPES.map(([, proto]) => Object.getOwnPropertyNames(proto).sort());

function expectNoPollution(label: string): void {
  PROTOTYPES.forEach(([name, proto], index) => {
    expect(Object.getOwnPropertyNames(proto).sort(), `${label}: ${name}.prototype`).toEqual(
      PROTOTYPE_KEYS[index],
    );
  });
  expect(({} as Record<string, unknown>).polluted, label).toBeUndefined();
}

/** A doc state with `__proto__`, `constructor` and a `__proto__`-keyed value written into each named map. */
function poisoned(bytes: Uint8Array, maps: readonly string[]): Uint8Array {
  const doc = new Y.Doc();
  try {
    Y.applyUpdateV2(doc, bytes);
    doc.transact(() => {
      for (const name of maps) {
        const map = doc.getMap<unknown>(name);
        map.set('__proto__', JSON.parse(POISON) as unknown);
        map.set('constructor', { prototype: JSON.parse(POISON) as unknown });
        map.set('s1-any', JSON.parse(`{"__proto__":${POISON}}`) as unknown);
      }
    });
    return Y.encodeStateAsUpdateV2(doc);
  } finally {
    doc.destroy();
  }
}

/** A doc state with an edit authored under `clientId`. */
function authoredBy(bytes: Uint8Array, clientId: number, edit: (doc: Y.Doc) => void): Uint8Array {
  const doc = new Y.Doc();
  try {
    doc.clientID = clientId;
    Y.applyUpdateV2(doc, bytes);
    edit(doc);
    return Y.encodeStateAsUpdateV2(doc);
  } finally {
    doc.destroy();
  }
}

function clientsOf(state: Uint8Array): number[] {
  return [...Y.decodeStateVector(Y.encodeStateVectorFromUpdateV2(state)).keys()];
}

describe('surface 5: hostile archives against importNenBackup (.nenbackup and .nen)', () => {
  it('imports a field-by-field rebuild of each export, also with Unix or macOS regular-file modes (control for the matrix and S1-F4)', async () => {
    const rig = await createRig();
    const seeded = await seed(rig.services);
    for (const [format, file] of await exportBoth(rig, seeded)) {
      const files = await unpack(file);
      expect([...files.keys()], format).toContain(`blobs/${seeded.blob}`);
      const variants: [string, Omit<ZipSpec, 'name' | 'data'>][] = [
        ['as written', {}],
        ['deflated', { deflate: true }],
        ['Unix regular files', { madeBy: HOST_UNIX, externalAttrs: MODE.regular }],
        ['macOS regular files', { madeBy: HOST_MACOS, externalAttrs: MODE.regular }],
        // Only Unix hosts carry a mode; on host 0 the same bits mean nothing.
        ['host 0 with link-like bits', { madeBy: 20, externalAttrs: MODE.symlink }],
      ];
      for (const [label, each] of variants) {
        const result = await importNenBackup(importDeps(rig), zipOf(files, each));
        expect(result.format, `${format} ${label}`).toBe(format);
        expect(result.imported, `${format} ${label}`).toBe(1);
      }
    }
  });

  it('refuses every hostile archive with its code, zero writes and the live library unchanged', async () => {
    const rig = await createRig();
    const seeded = await seed(rig.services);
    const exports = await exportBoth(rig, seeded);
    const nbEntry = `docs/${notebookDocId(seeded.notebookId)}.ybin`;
    const pgEntry = `docs/${pageDocId(seeded.pageId)}.ybin`;
    const blobEntry = `blobs/${seeded.blob}`;
    const cases: [string, Blob, BackupImportErrorCode][] = [];

    for (const [format, file] of exports) {
      const files = await unpack(file);
      const manifestBytes = required(files.get('manifest.json'));
      const nbBytes = required(files.get(nbEntry));
      const add = (label: string, blob: Blob, code: BackupImportErrorCode): void => {
        cases.push([`${format}: ${label}`, blob, code]);
      };
      const plus = (...extra: ZipSpec[]): Blob => buildZip([...specsOf(files), ...extra]);
      const x = encoder.encode('x');

      // (a) Sizes: declared totals and entries over their limits, and central-directory sizes that lie.
      add(
        'an entry declaring 600 MiB (over the 512 MiB total)',
        zipWith(files, blobEntry, { deflate: true, declaredSize: 600 * MiB }),
        'tooLarge',
      );
      add(
        'two entries of 300 MiB each',
        buildZip(
          Array.from(files, ([name, data]) =>
            name === blobEntry || name === pgEntry
              ? { name, data, deflate: true, declaredSize: 300 * MiB }
              : { name, data },
          ),
        ),
        'tooLarge',
      );
      add(
        'a document declaring 64 MiB + 1',
        zipWith(files, nbEntry, { deflate: true, declaredSize: MAX_BACKUP_DOC_BYTES + 1 }),
        'entryTooLarge',
      );
      add(
        'manifest.json declaring 4 MiB + 1',
        zipWith(files, 'manifest.json', {
          deflate: true,
          declaredSize: MAX_BACKUP_MANIFEST_BYTES + 1,
        }),
        'entryTooLarge',
      );
      add(
        'manifest.json whose stream inflates 8 MiB past its declared size',
        zipWith(files, 'manifest.json', {
          stream: deflateSync(concat(manifestBytes, new Uint8Array(8 * MiB))),
        }),
        'corrupt',
      );
      add(
        'a document whose stream inflates 8 MiB past its declared size',
        zipWith(files, nbEntry, { stream: deflateSync(concat(nbBytes, new Uint8Array(8 * MiB))) }),
        'corrupt',
      );
      add(
        'a document whose stream inflates to less than its declared size',
        zipWith(files, nbEntry, { stream: deflateSync(nbBytes.subarray(0, -1)) }),
        'corrupt',
      );
      add(
        'a document with damaged deflate data',
        zipWith(files, nbEntry, { stream: Uint8Array.of(0xff, 0xff, 0xff, 0xff) }),
        'corrupt',
      );

      // (b) Entry count: an end record that declares fewer entries than the directory holds (a wrapped count).
      add(
        'an end record declaring one entry fewer',
        buildZip(specsOf(files), { count: files.size - 1 }),
        'tooManyEntries',
      );
      add(
        'an end record declaring 65,536 more (wrapped to the same count) plus a hidden entry',
        buildZip([...specsOf(files), { name: 'hidden', data: x }], { count: files.size }),
        'tooManyEntries',
      );

      // (c) Paths, duplicates, links.
      for (const name of HOSTILE_NAMES)
        add(`an entry named ${JSON.stringify(name)}`, plus({ name, data: x }), 'badPath');
      add('an empty name', plus({ name: '', data: x }), 'badPath');
      add('a 256-byte name', plus({ name: `blobs/${'a'.repeat(250)}`, data: x }), 'badPath');
      add(
        'a name that is not UTF-8',
        plus({ name: Uint8Array.of(0x64, 0xff, 0xfe), data: x }),
        'badPath',
      );
      add(
        'a second manifest.json',
        plus({ name: 'manifest.json', data: manifestBytes }),
        'badPath',
      );
      add('a second copy of a document', plus({ name: nbEntry, data: nbBytes }), 'badPath');
      add(
        'manifest.json as a Unix symbolic link (S1-F4)',
        zipWith(files, 'manifest.json', { madeBy: HOST_UNIX, externalAttrs: MODE.symlink }),
        'badPath',
      );
      add(
        'a document as a macOS symbolic link (S1-F4)',
        zipWith(files, nbEntry, { madeBy: HOST_MACOS, externalAttrs: MODE.symlink }),
        'badPath',
      );
      add(
        'a blob as a Unix directory (S1-F4)',
        zipWith(files, blobEntry, { madeBy: HOST_UNIX, externalAttrs: MODE.directory }),
        'badPath',
      );
      add(
        'a blob as a character device (S1-F4)',
        zipWith(files, blobEntry, { madeBy: HOST_UNIX, externalAttrs: MODE.charDevice }),
        'badPath',
      );
      add(
        'a blob as a FIFO (S1-F4)',
        zipWith(files, blobEntry, { madeBy: HOST_UNIX, externalAttrs: MODE.fifo }),
        'badPath',
      );

      // (e) Integrity and schema.
      add(
        'a document checksum that does not match',
        zipOf(
          await sealed(
            files,
            (_files, manifest) => {
              required(manifest.docs[0]).sha256 = '0'.repeat(64);
            },
            { resealDocs: false },
          ),
        ),
        'checksum',
      );
      add(
        'a blob with one bit flipped',
        zipOf(
          await sealed(files, (edited) => {
            edited.set(blobEntry, flipBit(required(edited.get(blobEntry)), 0, 0));
          }),
        ),
        'checksum',
      );
      add(
        'a notebook from a newer schema',
        zipOf(
          await sealed(files, (edited) => {
            const doc = new Y.Doc();
            Y.applyUpdateV2(doc, nbBytes);
            doc.getMap<unknown>('meta').set('schema', CURRENT_SCHEMA.nb + 1);
            edited.set(nbEntry, Y.encodeStateAsUpdateV2(doc));
            doc.destroy();
          }),
        ),
        'newerSchema',
      );
      add(
        'a page that does not decode',
        zipOf(
          await sealed(files, (edited) => {
            edited.set(pgEntry, Uint8Array.of(9, 9, 9));
          }),
        ),
        'badDoc',
      );
      add(
        'a manifest that lists a document the archive does not hold',
        zipOf(
          await sealed(files, (_files, manifest) => {
            manifest.docs.push({ docId: 'pg:missing', sha256: '0'.repeat(64), bytes: 1 });
          }),
        ),
        'manifest',
      );
    }

    const before = await liveHashes(rig, seeded);
    const mark = rig.handle.faultyIdb.transactions.length;
    for (const [label, input, code] of cases) {
      const error = await refusal(importNenBackup(importDeps(rig), input));
      expect(error.code, label).toBe(code);
      expect(error.imported, label).toBe(0);
    }
    expect(writesSince(rig, mark)).toEqual([]);
    expect(await liveHashes(rig, seeded)).toEqual(before);
    expect(cases.length).toBeGreaterThan(90);
  });

  it('refuses a declared 600 MiB entry after reading only the end record and the central directory', async () => {
    const rig = await createRig();
    const seeded = await seed(rig.services);
    const backup = required((await exportBoth(rig, seeded))[0], '.nenbackup')[1];
    const files = await unpack(backup);
    // A 256 KiB stream in front, so a read of any entry would show in the byte count.
    const archive = buildZip([
      {
        name: `blobs/${'f'.repeat(64)}`,
        data: new Uint8Array(0),
        stream: crypto.getRandomValues(new Uint8Array(64 * 1024)).map((byte, i) => byte ^ i),
        declaredSize: MAX_BACKUP_TOTAL_BYTES + 88 * MiB,
      },
      { name: 'pad', data: new Uint8Array(0), stream: new Uint8Array(192 * 1024) },
      ...specsOf(files),
    ]);
    const slice = vi.spyOn(Blob.prototype, 'slice');
    const error = await refusal(importNenBackup(importDeps(rig), archive));
    const read = slice.mock.calls.reduce(
      (sum, [start = 0, end = archive.size]) => sum + (end - start),
      0,
    );
    slice.mockRestore();
    expect(error.code).toBe('tooLarge');
    expect(archive.size).toBeGreaterThan(256 * 1024);
    expect(read).toBeLessThan(8 * 1024);
  });

  it('stops inflating a 1000:1 deflate bomb at the declared size of manifest.json', async () => {
    const rig = await createRig();
    const seeded = await seed(rig.services);
    const backup = required((await exportBoth(rig, seeded))[0], '.nenbackup')[1];
    const files = await unpack(backup);
    const manifestBytes = required(files.get('manifest.json'));
    const bomb = deflateSync(concat(manifestBytes, new Uint8Array(64 * MiB)));
    expect(bomb.byteLength).toBeGreaterThan(48 * 1024);
    const push = vi.spyOn(Inflate.prototype, 'push');
    const error = await refusal(
      importNenBackup(importDeps(rig), zipWith(files, 'manifest.json', { stream: bomb })),
    );
    expect(error.code).toBe('corrupt');
    // The stream is fed in 16 KiB pieces; the first piece already passes the declared size.
    expect(push).toHaveBeenCalledTimes(1);
    push.mockRestore();
  });

  it('refuses 65,536 entries (the 16-bit count wraps to 0) and reads exactly 65,535', async () => {
    const rig = await createRig();
    const mark = rig.handle.faultyIdb.transactions.length;
    const over = await refusal(
      importNenBackup(importDeps(rig), manyEntryZip(MAX_ARCHIVE_ENTRIES + 1)),
    );
    expect(over.code).toBe('tooManyEntries');
    const atLimit = manyEntryZip(MAX_ARCHIVE_ENTRIES);
    expect((await readZipDirectory(atLimit)).entries).toHaveLength(MAX_ARCHIVE_ENTRIES);
    // The importer reads that directory too, then refuses the first name outside its whitelist.
    expect((await refusal(importNenBackup(importDeps(rig), atLimit))).code).toBe('badPath');
    expect(writesSince(rig, mark)).toEqual([]);
  });

  it('pollutes no prototype through manifest keys, document ids or Yjs map keys, whether it imports or refuses', async () => {
    const rig = await createRig();
    const seeded = await seed(rig.services);
    const nbDocId = notebookDocId(seeded.notebookId);
    const pgDocId = pageDocId(seeded.pageId);
    const outcomes: Record<string, string> = {};
    const attempt = async (label: string, archive: Blob): Promise<void> => {
      try {
        const result = await importNenBackup(importDeps(rig), archive);
        outcomes[label] = `imported ${String(result.imported)}`;
      } catch (error) {
        if (!(error instanceof BackupImportError)) throw error;
        outcomes[label] = `refused ${error.code}`;
      }
      expectNoPollution(label);
    };

    for (const [format, file] of await exportBoth(rig, seeded)) {
      const files = await unpack(file);
      const text = (edit: (json: string) => string): Promise<Files> =>
        sealed(files, undefined, { text: edit });
      await attempt(
        `${format} manifest root __proto__`,
        zipOf(await text((json) => `{"__proto__":${POISON},${json.slice(1)}`)),
      );
      await attempt(
        `${format} manifest root constructor.prototype`,
        zipOf(await text((json) => `{"constructor":{"prototype":${POISON}},${json.slice(1)}`)),
      );
      await attempt(
        `${format} manifest docs[0] __proto__`,
        zipOf(await text((json) => json.replace('"docs":[{', `"docs":[{"__proto__":${POISON},`))),
      );
      if (format === 'nen') {
        await attempt(
          'nen manifest entry __proto__',
          zipOf(await text((json) => json.replace('"entry":{', `"entry":{"__proto__":${POISON},`))),
        );
        await attempt(
          'nen manifest cover __proto__',
          zipOf(await text((json) => json.replace('"cover":{', `"cover":{"__proto__":${POISON},`))),
        );
      }
      for (const to of ['nb:__proto__', 'nb:constructor']) {
        await attempt(
          `${format} notebook doc renamed ${to}`,
          zipOf(
            await sealed(files, (edited, manifest) => {
              renameDoc(edited, manifest, nbDocId, to);
            }),
          ),
        );
      }
      await attempt(
        `${format} page doc renamed pg:prototype`,
        zipOf(
          await sealed(files, (edited, manifest) => {
            renameDoc(edited, manifest, pgDocId, 'pg:prototype');
          }),
        ),
      );
      const poison = (docId: string, maps: readonly string[]): Promise<Files> =>
        sealed(files, (edited) => {
          const entry = `docs/${docId}.ybin`;
          edited.set(entry, poisoned(required(edited.get(entry), entry), maps));
        });
      await attempt(
        `${format} notebook maps with prototype keys`,
        zipOf(await poison(nbDocId, ['meta', 'pages', 'assets', 'recordings'])),
      );
      await attempt(
        `${format} page maps with prototype keys`,
        zipOf(await poison(pgDocId, ['meta', 'strokes', 'items', 'elements'])),
      );
      if (format === 'nenbackup') {
        await attempt(
          'nenbackup library maps with prototype keys',
          zipOf(await poison('lib', ['notebooks', 'folders', 'tags', 'smartViews', 'meta'])),
        );
      }
    }
    // Every outcome is pinned. JSON.parse makes `__proto__` an own data key, which the manifest checks ignore; the
    // backup's library still names the original notebook, so a renamed notebook doc is skipped (0 imported), and a
    // `.nen` re-ids every document on import. None of them reaches a prototype.
    expect(outcomes).toStrictEqual({
      'nenbackup manifest root __proto__': 'imported 1',
      'nenbackup manifest root constructor.prototype': 'imported 1',
      'nenbackup manifest docs[0] __proto__': 'imported 1',
      'nenbackup notebook doc renamed nb:__proto__': 'imported 0',
      'nenbackup notebook doc renamed nb:constructor': 'imported 0',
      'nenbackup page doc renamed pg:prototype': 'imported 1',
      'nenbackup notebook maps with prototype keys': 'imported 1',
      'nenbackup page maps with prototype keys': 'imported 1',
      'nenbackup library maps with prototype keys': 'imported 1',
      'nen manifest root __proto__': 'imported 1',
      'nen manifest root constructor.prototype': 'imported 1',
      'nen manifest docs[0] __proto__': 'imported 1',
      'nen manifest entry __proto__': 'imported 1',
      'nen manifest cover __proto__': 'imported 1',
      'nen notebook doc renamed nb:__proto__': 'imported 1',
      'nen notebook doc renamed nb:constructor': 'imported 1',
      'nen page doc renamed pg:prototype': 'imported 1',
      'nen notebook maps with prototype keys': 'imported 1',
      'nen page maps with prototype keys': 'imported 1',
    });
  });

  it('re-authors a document written under a reserved client id: no live doc carries the reserved id (D8)', async () => {
    const reserved = required([...RESERVED_CLIENT_IDS][0], 'reserved client id');
    const rig = await createRig();
    const seeded = await seed(rig.services);
    const pgEntry = `docs/${pageDocId(seeded.pageId)}.ybin`;
    for (const [format, file] of await exportBoth(rig, seeded)) {
      const files = await unpack(file);
      const hostile = authoredBy(required(files.get(pgEntry)), reserved, (doc) => {
        pageOf(doc, rig.services.model).setStroke('s-reserved', Uint8Array.of(7, 7, 7), 'local');
      });
      expect(clientsOf(hostile), format).toContain(reserved);
      const result = await importNenBackup(
        importDeps(rig),
        zipOf(
          await sealed(files, (edited) => {
            edited.set(pgEntry, hostile);
          }),
        ),
      );
      expect(result.imported, format).toBe(1);
      const notebookId = required(result.notebookIds[0]);
      const nbDocId = notebookDocId(notebookId);
      const nbDoc = await rig.services.docStore.open(nbDocId);
      const pageIds = notebookOf(nbDoc, rig.services.model)
        .pages.list({ includeTrashed: true })
        .map((page) => page.id);
      rig.services.docStore.release(nbDocId);
      expect(pageIds, format).toHaveLength(1);
      const pgDocId = pageDocId(required(pageIds[0]));
      const pgDoc = await rig.services.docStore.open(pgDocId);
      expect(pageOf(pgDoc, rig.services.model).strokeIds().sort(), format).toEqual([
        's-1',
        's-reserved',
      ]);
      rig.services.docStore.release(pgDocId);
      await rig.services.docStore.flush();
      for (const docId of [nbDocId, pgDocId]) {
        const clients = clientsOf(await rig.services.docStore.exportState(docId));
        expect(
          clients.filter((id) => RESERVED_CLIENT_IDS.has(id)),
          `${format} ${docId}`,
        ).toEqual([]);
      }
    }
  });
});

// --- Recognition model ----------------------------------------------------------------------------------------------

const BASE = 'https://app.example/base/';

class FakeCache implements CacheLike {
  readonly entries = new Map<string, Uint8Array>();
  match(url: string): Promise<Response | undefined> {
    const bytes = this.entries.get(url);
    return Promise.resolve(bytes === undefined ? undefined : new Response(bytes.slice()));
  }
  async put(url: string, response: Response): Promise<void> {
    this.entries.set(url, new Uint8Array(await response.arrayBuffer()));
  }
  delete(url: string): Promise<boolean> {
    return Promise.resolve(this.entries.delete(url));
  }
  keys(): Promise<readonly { readonly url: string }[]> {
    return Promise.resolve([...this.entries.keys()].map((url) => ({ url })));
  }
}

class FakeCaches implements CacheStorageLike {
  readonly opened: string[] = [];
  readonly cache = new FakeCache();
  open(name: string): Promise<CacheLike> {
    this.opened.push(name);
    return Promise.resolve(this.cache);
  }
}

const json = (value: unknown): Uint8Array => encoder.encode(JSON.stringify(value));

/** Bytes that differ at every position, so every flip lands on distinct data. */
function patterned(length: number, seedValue: number): Uint8Array {
  return Uint8Array.from({ length }, (_, i) => (i * 31 + seedValue * 17 + 5) & 0xff);
}

interface SourceFile {
  readonly role: ManifestRole;
  readonly name: string;
  readonly dir: string;
  readonly bytes: Uint8Array;
  readonly parts: number;
}

const SOURCE_FILES: readonly SourceFile[] = [
  { role: 'ort-wasm', name: 'ort.wasm', dir: 'ort/9.9.9/', bytes: patterned(48, 1), parts: 1 },
  {
    role: 'ort-glue',
    name: 'ort.mjs',
    dir: 'ort/9.9.9/',
    bytes: encoder.encode('export {};'),
    parts: 1,
  },
  { role: 'encoder', name: 'encoder.onnx', dir: 'models/m/r/', bytes: patterned(96, 2), parts: 3 },
  { role: 'decoder', name: 'decoder.onnx', dir: 'models/m/r/', bytes: patterned(64, 3), parts: 2 },
  {
    role: 'config',
    name: 'config.json',
    dir: 'models/m/r/',
    bytes: json({ decoder: { decoder_attention_heads: 2, d_model: 4 }, eos_token_id: 2 }),
    parts: 1,
  },
  {
    role: 'generation',
    name: 'generation_config.json',
    dir: 'models/m/r/',
    bytes: json({ decoder_start_token_id: 2 }),
    parts: 1,
  },
  {
    role: 'preprocessor',
    name: 'preprocessor_config.json',
    dir: 'models/m/r/',
    bytes: json({ size: 8 }),
    parts: 1,
  },
  {
    role: 'tokenizer',
    name: 'tokenizer.json',
    dir: 'models/m/r/',
    bytes: json({
      added_tokens: [{ id: 2, content: '</s>', special: true }],
      model: {
        type: 'Unigram',
        vocab: [
          ['<s>', 0],
          ['<pad>', 0],
          ['</s>', 0],
          ['▁hi', -1],
        ],
      },
      decoder: { type: 'Metaspace', replacement: '▁', prepend_scheme: 'always' },
    }),
    parts: 1,
  },
];

interface TestModel {
  readonly manifest: ModelManifest;
  /** Absolute part URL to its bytes. */
  readonly served: ReadonlyMap<string, Uint8Array>;
}

async function testModel(): Promise<TestModel> {
  const served = new Map<string, Uint8Array>();
  const files = await Promise.all(
    SOURCE_FILES.map(async (source) => {
      const size = Math.ceil(source.bytes.byteLength / source.parts);
      const parts = await Promise.all(
        Array.from({ length: source.parts }, async (_, index) => {
          const bytes = source.bytes.subarray(index * size, (index + 1) * size);
          const url = `${source.dir}${source.name}${source.parts === 1 ? '' : `.part${String(index)}`}`;
          served.set(`${BASE}${url}`, bytes);
          return { url, bytes: bytes.byteLength, sha256: await sha256Hex(bytes) };
        }),
      );
      return {
        name: source.name,
        role: source.role,
        bytes: source.bytes.byteLength,
        sha256: await sha256Hex(source.bytes),
        parts,
      };
    }),
  );
  return {
    manifest: {
      id: 'm',
      revision: 'r',
      license: 'MIT',
      ortVersion: '9.9.9',
      bytes: files.reduce((sum, file) => sum + file.bytes, 0),
      files,
    },
    served,
  };
}

/** Serves the model, with `overrides` replacing some URLs' answers; records every requested URL. */
function server(
  model: TestModel,
  overrides: ReadonlyMap<string, () => Response> = new Map(),
): { readonly fetch: FetchLike; readonly requested: string[] } {
  const requested: string[] = [];
  const fetch: FetchLike = (url) => {
    requested.push(url);
    const override = overrides.get(url);
    if (override !== undefined) return Promise.resolve(override());
    const bytes = model.served.get(url);
    return Promise.resolve(
      bytes === undefined ? new Response(null, { status: 404 }) : new Response(bytes.slice()),
    );
  };
  return { fetch, requested };
}

function writing(): Uint8Array {
  return encodeStroke(makeStroke({ tool: TOOL.ballpoint, x: [0, 6, 10], y: [0, 12, 4] }));
}

interface LockPart {
  readonly name: string;
  readonly bytes: number;
  readonly sha256: string;
}

interface LockFile {
  readonly name: string;
  readonly role: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly parts: readonly LockPart[];
}

interface ModelsLock {
  readonly ort: { readonly version: string; readonly files: readonly LockFile[] };
  readonly model: {
    readonly id: string;
    readonly revision: string;
    readonly license: string;
    readonly files: readonly LockFile[];
  };
}

describe('surface 11: the recognition model stays on our origin and pinned to its lock', () => {
  it('ships the lock file as its manifest: every file, part, size and SHA-256, all under BASE_URL', () => {
    const lock = JSON.parse(readSource('scripts/models.lock.json')) as ModelsLock;
    const expected = [
      ...lock.ort.files.map((file) => ({ file, dir: `ort/${lock.ort.version}/` })),
      ...lock.model.files.map((file) => ({
        file,
        dir: `models/${lock.model.id}/${lock.model.revision}/`,
      })),
    ].map(({ file, dir }) => ({
      name: file.name,
      role: file.role,
      bytes: file.bytes,
      sha256: file.sha256,
      parts: file.parts.map((part) => ({
        url: `${dir}${part.name}`,
        bytes: part.bytes,
        sha256: part.sha256,
      })),
    }));
    expect(MODEL_MANIFEST.files).toEqual(expected);
    expect(MODEL_MANIFEST).toMatchObject({
      id: lock.model.id,
      revision: lock.model.revision,
      ortVersion: lock.ort.version,
      bytes: expected.reduce((sum, file) => sum + file.bytes, 0),
    });
    for (const file of MODEL_MANIFEST.files) {
      expect(file.sha256, file.name).toMatch(/^[0-9a-f]{64}$/);
      expect(
        file.parts.reduce((sum, part) => sum + part.bytes, 0),
        file.name,
      ).toBe(file.bytes);
      for (const part of file.parts) expect(part.sha256, part.url).toMatch(/^[0-9a-f]{64}$/);
    }
    const urls = partUrls({ baseUrl: BASE, manifest: MODEL_MANIFEST });
    expect(
      urls.filter((url) => !url.startsWith(`${BASE}models/`) && !url.startsWith(`${BASE}ort/`)),
    ).toEqual([]);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('refuses every part URL that would leave our origin or BASE_URL, before any request', async () => {
    const hostile = [
      'https://huggingface.co/Xenova/trocr-small-handwritten/resolve/main/onnx/encoder_model_quantized.onnx',
      '//cdn.jsdelivr.net/npm/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
      'http://app.example/base/models/m/r/encoder.onnx',
      'https://app.example.evil.test/base/models/x',
      'https://app.example:8443/base/models/x',
      '\\\\evil.test/base/models/x',
      '/models/m/r/encoder.onnx',
      '../models/x',
      'models/../../x',
      '%2e%2e/%2e%2e/x',
      '/base/../x',
      'https://app.example/based/x',
      'javascript:alert(1)',
      'data:application/wasm;base64,AGFzbQ==',
      'blob:https://app.example/0b7e3e4e',
    ];
    for (const url of hostile) {
      expect(() => resolvePartUrl(BASE, url), url).toThrow(ModelDownloadError);
    }
    expect(resolvePartUrl(BASE, 'models/m/r/encoder.onnx')).toBe(`${BASE}models/m/r/encoder.onnx`);

    // One foreign part in a manifest stops the download before its first request, and caches nothing.
    const model = await testModel();
    const files = model.manifest.files.map((file, index) =>
      index === 3
        ? { ...file, parts: [{ ...required(file.parts[0]), url: required(hostile[0]) }] }
        : file,
    );
    const caches = new FakeCaches();
    const { fetch, requested } = server(model);
    const error: unknown = await downloadModel({
      caches,
      baseUrl: BASE,
      manifest: { ...model.manifest, files },
      fetch,
      signal: new AbortController().signal,
      online: () => true,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ModelDownloadError);
    expect((error as ModelDownloadError).reason).toBe('failed');
    expect(requested).toEqual([]);
    expect(caches.cache.entries.size).toBe(0);
  });

  it('fails SHA-256 on a one-bit flip in any part, at any byte, and leaves nothing cached', async () => {
    const model = await testModel();
    const targets = [
      'ort/9.9.9/ort.wasm',
      'ort/9.9.9/ort.mjs',
      'models/m/r/encoder.onnx.part0',
      'models/m/r/encoder.onnx.part1',
      'models/m/r/encoder.onnx.part2',
      'models/m/r/decoder.onnx.part1',
      'models/m/r/tokenizer.json',
    ];
    let runs = 0;
    for (const target of targets) {
      const url = `${BASE}${target}`;
      const bytes = required(model.served.get(url), target);
      for (const index of [0, bytes.byteLength >> 1, bytes.byteLength - 1]) {
        for (const bit of [0, 7]) {
          const caches = new FakeCaches();
          const flipped = flipBit(bytes, index, bit);
          const { fetch, requested } = server(
            model,
            new Map([[url, () => new Response(flipped.slice())]]),
          );
          const error: unknown = await downloadModel({
            caches,
            baseUrl: BASE,
            manifest: model.manifest,
            fetch,
            signal: new AbortController().signal,
            online: () => true,
          }).catch((caught: unknown) => caught);
          const label = `${target} byte ${String(index)} bit ${String(bit)}`;
          expect(error, label).toBeInstanceOf(ModelDownloadError);
          expect((error as ModelDownloadError).reason, label).toBe('failed');
          expect([...caches.cache.entries.keys()], label).toEqual([]);
          expect(caches.opened, label).toEqual([MODELS_CACHE]);
          expect(
            requested.every((requestedUrl) => requestedUrl.startsWith(BASE)),
            label,
          ).toBe(true);
          runs += 1;
        }
      }
    }
    expect(runs).toBe(targets.length * 6);
  });

  it('refuses a body that is longer or shorter than its part, an error status and a captive-portal page', async () => {
    const model = await testModel();
    const url = `${BASE}models/m/r/decoder.onnx.part0`;
    const bytes = required(model.served.get(url));
    const answers: [string, () => Response][] = [
      ['one byte longer', () => new Response(concat(bytes, Uint8Array.of(0)))],
      ['one byte shorter', () => new Response(bytes.slice(0, -1))],
      ['404', () => new Response(null, { status: 404 })],
      ['500', () => new Response(bytes.slice(), { status: 500 })],
      [
        'a 200 HTML page',
        () =>
          new Response('<html><script>steal()</script></html>', {
            headers: { 'Content-Type': 'text/html' },
          }),
      ],
    ];
    for (const [label, answer] of answers) {
      const caches = new FakeCaches();
      const { fetch } = server(model, new Map([[url, answer]]));
      const error: unknown = await downloadModel({
        caches,
        baseUrl: BASE,
        manifest: model.manifest,
        fetch,
        signal: new AbortController().signal,
        online: () => true,
      }).catch((caught: unknown) => caught);
      expect(error, label).toBeInstanceOf(ModelDownloadError);
      expect((error as ModelDownloadError).reason, label).toBe('failed');
      expect(caches.cache.entries.size, label).toBe(0);
    }
  });

  it('never reaches onnxruntime-web after a failed download or with a cached part changed later', async () => {
    const model = await testModel();
    const createSessions = vi.fn<CreateSessions>(() => Promise.reject(new Error('sessions: stub')));
    const handlerFor = (
      caches: FakeCaches,
      fetch: FetchLike,
    ): ReturnType<typeof createRecognitionHandler> =>
      createRecognitionHandler({
        caches,
        fetch,
        online: () => true,
        emit: () => undefined,
        createContext: () => {
          throw new Error('recognition: no pixels in this test');
        },
        createSessions,
        manifest: model.manifest,
      });
    const line = recognizeRequest(BASE, [writing()]);

    // A flipped shard: the download fails and recognition finds no model.
    const encoderPart = `${BASE}models/m/r/encoder.onnx.part1`;
    const flipped = flipBit(required(model.served.get(encoderPart)), 5, 3);
    const broken = new FakeCaches();
    const failing = handlerFor(
      broken,
      server(model, new Map([[encoderPart, () => new Response(flipped.slice())]])).fetch,
    );
    await expect(failing.handle('download', { baseUrl: BASE })).rejects.toThrow(
      downloadErrorOf('failed'),
    );
    expect(broken.cache.entries.size).toBe(0);
    await expect(failing.handle('recognize', line)).rejects.toThrow(MODEL_MISSING_ERROR);
    expect(createSessions).not.toHaveBeenCalled();

    // Control: a good install does reach the session factory.
    const good = new FakeCaches();
    const handler = handlerFor(good, server(model).fetch);
    await handler.handle('download', { baseUrl: BASE });
    expect(good.cache.entries.size).toBe(model.served.size);
    await expect(handler.handle('recognize', line)).rejects.toThrow('sessions: stub');
    expect(createSessions).toHaveBeenCalledTimes(1);

    // A cached shard changed after the install: refused on every read, the factory is not called again.
    good.cache.entries.set(
      encoderPart,
      flipBit(required(good.cache.entries.get(encoderPart)), 0, 0),
    );
    await expect(handler.handle('recognize', line)).rejects.toThrow(MODEL_MISSING_ERROR);
    await expect(
      readModelFiles({ caches: good, baseUrl: BASE, manifest: model.manifest }, ['encoder']),
    ).rejects.toBeInstanceOf(ModelMissingError);
    expect(createSessions).toHaveBeenCalledTimes(1);
  });

  it('imports onnxruntime-web only in ort.ts, loads ort.ts only from the worker, and names no model host or CDN', () => {
    const ortImporters: string[] = [];
    const ortLoaders: string[] = [];
    const remoteHosts: string[] = [];
    const fileSystems: string[] = [];
    for (const file of productionFiles('src')) {
      const source = readSource(file);
      const code = codeOf(source);
      if (/(?:from\s+|import\s*\(\s*)['"]onnxruntime-web(?:\/[^'"]*)?['"]/.test(code))
        ortImporters.push(file);
      if (
        /(?:from\s+|import\s*\(\s*)['"](?:\.\/ort|@\/features\/recognition\/ort)['"]/.test(code)
      ) {
        ortLoaders.push(file);
      }
      if (
        /huggingface\.co|hf\.co\/|jsdelivr|unpkg\.com|cdnjs|esm\.sh|skypack|githubusercontent/i.test(
          source,
        )
      ) {
        remoteHosts.push(file);
      }
      if (
        file.startsWith('src/features/recognition/') &&
        /getDirectory|createSyncAccessHandle|showSaveFilePicker/.test(code)
      ) {
        fileSystems.push(file);
      }
    }
    expect(ortImporters).toEqual(['src/features/recognition/ort.ts']);
    expect(ortLoaders).toEqual(['src/features/recognition/worker.ts']);
    expect(remoteHosts).toEqual([]);
    // The model bytes live only in Cache Storage (no OPFS copy), which a failed download clears.
    expect(fileSystems).toEqual([]);
  });
});

describe('surface 9: the service worker stores no network answer; nen-models holds verified files only', () => {
  it('opens no Cache Storage but nen-models, and only the recognition wiring and worker touch the global caches', () => {
    const openers: string[] = [];
    const globals: string[] = [];
    for (const file of productionFiles('src')) {
      const code = codeOf(readSource(file));
      for (const match of code.matchAll(/caches\.open\(([^)]*)\)/g))
        openers.push(`${file}: ${match[1] ?? ''}`);
      if (/\b(?:self|window|globalThis|win)\.caches\b/.test(code)) globals.push(file);
    }
    expect(openers.length).toBeGreaterThan(0);
    expect(
      openers.filter((opener) => opener !== `src/features/recognition/models.ts: MODELS_CACHE`),
    ).toEqual([]);
    expect(MODELS_CACHE).toBe('nen-models');
    expect(globals.sort()).toEqual([
      'src/features/recognition/wire.ts',
      'src/workers/recognition.ts',
    ]);
  });

  it('keeps model, ORT, harness and internal paths out of the app-shell fallback and the precache, and caches no network answer', () => {
    const config = readSource('vite.config.ts');
    const workbox = config.slice(config.indexOf('workbox: {'));
    const denyLine = required(/navigateFallbackDenylist: \[(.*)\],/.exec(workbox)?.[1], 'denylist');
    const deny = Array.from(
      denyLine.matchAll(/\/((?:\\.|[^/\\\n])+)\/([a-z]*)/g),
      (match) => new RegExp(required(match[1]), match[2]),
    );
    expect(deny).toHaveLength(4);
    const denied = (path: string): boolean => deny.some((pattern) => pattern.test(path));
    for (const path of [
      '/models/trocr-small-handwritten/r/encoder_model_quantized.onnx.part0',
      '/ort/1.31.1/ort-wasm-simd-threaded.wasm',
      '/base/models/x',
      '/harness.html',
      '/__nen/anything',
    ]) {
      expect(denied(path), path).toBe(true);
    }
    for (const path of ['/', '/index.html', '/?q=notes', '/settings'])
      expect(denied(path), path).toBe(false);

    const ignores = required(/globIgnores: \[([\s\S]*?)\]/.exec(workbox)?.[1], 'globIgnores');
    for (const pattern of [
      "'models/**'",
      "'ort/**'",
      "'harness.html'",
      "'_headers'",
      "'**/*.map'",
    ]) {
      expect(ignores, pattern).toContain(pattern);
    }
    // One runtime route, same-origin model and ORT paths only, CacheFirst over the downloader's copies, and a
    // plugin that refuses to store any network answer (so no Google response and no unverified file is cached).
    expect(workbox.match(/urlPattern:/g)).toHaveLength(1);
    expect(workbox).toMatch(
      /urlPattern: \(\{ sameOrigin, url \}\) =>\s+sameOrigin && \(url\.pathname\.includes\('\/models\/'\) \|\| url\.pathname\.includes\('\/ort\/'\)\)/,
    );
    expect(workbox).toContain(`cacheName: '${MODELS_CACHE}'`);
    expect(workbox).toContain('plugins: [{ cacheWillUpdate: () => Promise.resolve(null) }]');
  });
});
