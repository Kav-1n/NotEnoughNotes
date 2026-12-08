import 'fake-indexeddb/auto';
import { zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import type { Scheduler, Task } from '@/lib/scheduler';
import { sha256Hex } from '@/lib/sha256';
import {
  CURRENT_SCHEMA,
  type DocId,
  isTrashed,
  notebookDocId,
  notebookOf,
  orderBetween,
  pageDocId,
  pageOf,
} from '@/model';
import { createFakeBridge, type FakeBridge } from '@/platform/testing';
import type { DocStore } from '@/storage';
import { collectPageBlobHashes } from '@/storage/versions';
import { createIsolatedIdb } from '@/test/data';
import { createTestServices, type TestServices, type TestServicesHandle } from '@/test/services';
import { importNenBackup, sanitizeCover } from './importer';
import { normalizeTagName } from './libMerge';
import {
  BackupExportError,
  type BackupExportErrorCode,
  BackupImportError,
  type BackupImportErrorCode,
  type BackupProgress,
  type ImportNenBackupDeps,
  type WriteNenBackupDeps,
} from './types';
import {
  type BackupExportLimits,
  backupFileName,
  writeNenBackup,
  type WriteNenBackupOptions,
} from './writer';
import { readZipDirectory, readZipEntryBytes, type ZipDirectory } from './zipReader';

/**
 * `.nenbackup` export and import end to end (B11v Deliverable 3, rulings V6, V7, V12–V14), over real stores: the
 * export writes every notebook that is not purged with the library and the blobs they reference; the import puts a
 * backup into an empty or a populated library as new copies, refuses a damaged file with zero writes, stops between
 * notebooks when cancelled, and never touches an existing notebook.
 */

const APP_VERSION = '1.4.0-test';
/** A local time, so the file name's date does not depend on the time zone. */
const EXPORTED_AT = new Date(2026, 11, 8, 10, 30).getTime();

const encoder = new TextEncoder();
const decoder = new TextDecoder();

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

function required<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`Missing ${what}.`);
  }
  return value;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected a rejection.');
}

function writeDeps(rig: Rig, overrides: Partial<WriteNenBackupDeps> = {}): WriteNenBackupDeps {
  const { services } = rig;
  return {
    docStore: services.docStore,
    blobStore: services.blobStore,
    model: services.model,
    bridge: rig.bridge,
    appVersion: APP_VERSION,
    idle: rig.handle.idle,
    now: () => EXPORTED_AT,
    ...overrides,
  };
}

function importDeps(rig: Rig, overrides: Partial<ImportNenBackupDeps> = {}): ImportNenBackupDeps {
  const { services } = rig;
  return {
    store: services.store,
    docStore: services.docStore,
    blobStore: services.blobStore,
    model: services.model,
    idle: rig.handle.idle,
    ...overrides,
  };
}

async function exportBackup(
  rig: Rig,
  options: WriteNenBackupOptions = {},
  overrides: Partial<WriteNenBackupDeps> = {},
): Promise<{ readonly result: Awaited<ReturnType<typeof writeNenBackup>>; readonly file: Blob }> {
  const result = await writeNenBackup(writeDeps(rig, overrides), options);
  return { result, file: required(rig.bridge.savedFiles.at(-1), 'saved file').blob };
}

function holdsBackupBlocker(rig: Rig): boolean {
  return rig.handle.idle.blockers.some((blocker) => blocker.id === 'backup');
}

/** A proxy of `target` with some members replaced; the others stay bound to `target`. */
function override<T extends object>(target: T, members: Partial<T>): T {
  return new Proxy(target, {
    get(obj, prop, receiver): unknown {
      if (Object.hasOwn(members, prop)) {
        return (members as Record<string | symbol, unknown>)[prop];
      }
      const member = Reflect.get(obj, prop, receiver) as unknown;
      return typeof member === 'function'
        ? (member as (...args: unknown[]) => unknown).bind(obj)
        : member;
    },
  });
}

/** Fails the `failAt`-th `open` of a notebook doc, the way a full disk would part way through an import. */
function failingDocStore(docStore: DocStore, failAt: number): DocStore {
  let notebookOpens = 0;
  return override(docStore, {
    open: async (docId: DocId) => {
      if (docId.startsWith('nb:')) {
        notebookOpens += 1;
        if (notebookOpens === failAt) {
          throw new Error('injected write failure');
        }
      }
      return docStore.open(docId);
    },
  });
}

/** A scheduler that runs nothing and records each task's lane, label and signal. */
function recordingScheduler(log: string[], signals: (AbortSignal | undefined)[] = []): Scheduler {
  return {
    beginContact: () => () => undefined,
    inContact: false,
    enqueue(task: Task, signal?: AbortSignal): Promise<void> {
      log.push(`${task.lane}:${task.label}`);
      signals.push(signal);
      return signal?.aborted === true
        ? Promise.reject(new DOMException('Aborted.', 'AbortError'))
        : Promise.resolve();
    },
    quiet: () => Promise.resolve(),
    subscribe: () => () => undefined,
  };
}

function writesSince(rig: Rig, mark: number): string[] {
  return rig.handle.faultyIdb.transactions
    .slice(mark)
    .filter((tx) => tx.mode === 'readwrite')
    .map((tx) => tx.storeNames.join('+'));
}

async function libHash(rig: Rig): Promise<string> {
  return sha256Hex(await rig.services.docStore.exportState('lib'));
}

/** SHA-256 of every doc of a notebook, plus its `lib` entry: proof that an import did not touch it. */
async function snapshotNotebook(services: TestServices, notebookId: string): Promise<unknown> {
  const nbDocId = notebookDocId(notebookId);
  const doc = await services.docStore.open(nbDocId);
  const pageIds = notebookOf(doc, services.model)
    .pages.list({ includeTrashed: true, includePurged: true })
    .map((page) => page.id);
  services.docStore.release(nbDocId);
  const states: Record<string, string> = {};
  for (const docId of [nbDocId, ...pageIds.map((id) => pageDocId(id))]) {
    states[docId] = await sha256Hex(await services.docStore.exportState(docId));
  }
  return { states, entry: services.library.accessor.notebooks.get(notebookId) };
}

async function readNotebook(services: TestServices, notebookId: string) {
  const docId = notebookDocId(notebookId);
  const doc = await services.docStore.open(docId);
  try {
    const nb = notebookOf(doc, services.model);
    return {
      pages: nb.pages.list({ includeTrashed: true }),
      recordings: nb.recordings
        .list({ includeTrashed: true })
        .map((recording) => [recording.id, recording.segments.map((segment) => segment.blob)]),
      assets: nb.assets().map((asset) => asset.sha256),
    };
  } finally {
    services.docStore.release(docId);
  }
}

async function readPage(services: TestServices, pageId: string) {
  const docId = pageDocId(pageId);
  const doc = await services.docStore.open(docId);
  try {
    return {
      strokes: pageOf(doc, services.model).strokeIds().sort(),
      blobs: collectPageBlobHashes(doc),
    };
  } finally {
    services.docStore.release(docId);
  }
}

// --- Archives -------------------------------------------------------------------------------------------------------

interface ManifestJson {
  [key: string]: unknown;
  docs: { docId: string; sha256: string; bytes: number }[];
  blobs: { sha256: string; mime: string; bytes: number }[];
  omitted: unknown[];
  totalBytes: number;
}

async function unpack(
  file: Blob,
): Promise<{ readonly dir: ZipDirectory; readonly files: Map<string, Uint8Array> }> {
  const dir = await readZipDirectory(file);
  const files = new Map<string, Uint8Array>();
  for (const entry of dir.entries) {
    files.set(entry.name, await readZipEntryBytes(file, entry));
  }
  return { dir, files };
}

function readManifestJson(files: ReadonlyMap<string, Uint8Array>): ManifestJson {
  return JSON.parse(decoder.decode(required(files.get('manifest.json')))) as ManifestJson;
}

function pack(files: ReadonlyMap<string, Uint8Array>): Blob {
  return new Blob([zipSync(Object.fromEntries(files), { level: 0 })]);
}

/**
 * Rebuilds a backup after `edit`. With `resealDocs` (the default) the manifest's doc checksums follow the edited
 * bytes, so only the content is wrong; `totalBytes` always matches, so the archive passes the inventory check.
 */
async function repack(
  file: Blob,
  edit: (files: Map<string, Uint8Array>, manifest: ManifestJson) => void,
  { resealDocs = true }: { readonly resealDocs?: boolean } = {},
): Promise<Blob> {
  const { files } = await unpack(file);
  const manifest = readManifestJson(files);
  files.delete('manifest.json');
  edit(files, manifest);
  if (resealDocs) {
    for (const doc of manifest.docs) {
      const bytes = files.get(`docs/${doc.docId}.ybin`);
      if (bytes !== undefined) {
        doc.sha256 = await sha256Hex(bytes);
        doc.bytes = bytes.byteLength;
      }
    }
  }
  let payload = 0;
  for (const bytes of files.values()) {
    payload += bytes.byteLength;
  }
  let total = payload;
  let json = '';
  for (let round = 0; round < 8; round++) {
    manifest.totalBytes = total;
    json = JSON.stringify(manifest);
    const next = payload + encoder.encode(json).byteLength;
    if (next === total) break;
    total = next;
  }
  files.set('manifest.json', encoder.encode(json));
  return pack(files);
}

function flipFirstByte(files: Map<string, Uint8Array>, name: string): void {
  const bytes = new Uint8Array(required(files.get(name), name));
  bytes[0] = (bytes[0] ?? 0) ^ 0xff;
  files.set(name, bytes);
}

/** A notebook doc state from a newer app (schema above this build's). */
async function newerSchemaState(services: TestServices): Promise<Uint8Array> {
  const docId = notebookDocId('from-a-newer-app');
  const doc = await services.docStore.open(docId);
  try {
    notebookOf(doc, services.model).ensureMeta({ notebookId: 'from-a-newer-app' }, 'local');
    doc.transact(() => {
      doc.getMap<unknown>('meta').set('schema', CURRENT_SCHEMA.nb + 1);
    }, 'local');
  } finally {
    services.docStore.release(docId);
  }
  await services.docStore.flush();
  return services.docStore.exportState(docId);
}

// --- Library fixture ------------------------------------------------------------------------------------------------

interface LibraryFixture {
  readonly folders: { readonly science: string; readonly physics: string; readonly old: string };
  readonly tag: string;
  readonly view: string;
  readonly notebooks: {
    readonly a: string;
    readonly b: string;
    readonly c: string;
    readonly d: string;
  };
  readonly pages: {
    readonly p1: string;
    readonly p2: string;
    readonly p3: string;
    readonly p4: string;
    readonly b1: string;
  };
  readonly blobs: {
    readonly photo: string;
    readonly image: string;
    readonly pdf: string;
    readonly audio: string;
  };
}

type NotebookApi = ReturnType<typeof notebookOf>;
type PageApi = ReturnType<typeof pageOf>;

async function editNotebook<T>(
  services: TestServices,
  notebookId: string,
  edit: (nb: NotebookApi) => T,
): Promise<T> {
  const docId = notebookDocId(notebookId);
  const doc = await services.docStore.open(docId);
  try {
    const nb = notebookOf(doc, services.model);
    nb.ensureMeta({ notebookId }, 'local');
    return edit(nb);
  } finally {
    services.docStore.release(docId);
  }
}

async function editPage(
  services: TestServices,
  notebookId: string,
  pageId: string,
  edit: (page: PageApi) => void,
): Promise<void> {
  const docId = pageDocId(pageId);
  const doc = await services.docStore.open(docId);
  try {
    const page = pageOf(doc, services.model);
    page.ensureMeta({ pageId, notebookId }, 'local');
    edit(page);
  } finally {
    services.docStore.release(docId);
  }
}

/**
 * Science / Physics (nested, coloured) and Old (trashed); tag `exam` and a smart view on it.
 * - A "Mechanics" in Physics: tagged, starred, palette cover; pages p1 (stroke + image item), p2 (PDF, trashed),
 *   p3 (blank), p4 (trashed and purged, with a page doc); an image asset and a recording.
 * - B "Draft" in Old, so trashed with it; one page.
 * - C "Gone": purged. D "Never opened": a library entry without a notebook doc.
 */
async function buildLibrary(services: TestServices): Promise<LibraryFixture> {
  const lib = services.library.accessor;
  const put = (text: string, mime: string): Promise<string> =>
    services.blobStore.put(new Blob([encoder.encode(text)], { type: mime }), mime);
  const blobs = {
    photo: await put('photo of the whiteboard', 'image/png'),
    image: await put('jpeg image asset', 'image/jpeg'),
    pdf: await put('%PDF-1.7 lecture slides', 'application/pdf'),
    audio: await put('lecture audio segment', 'audio/mp4'),
  };

  const science = lib.folders.create({ name: 'Science' }, 'local');
  const physics = lib.folders.create(
    { name: 'Physics', parent: science.id, color: '#BCA5F2' },
    'local',
  );
  const old = lib.folders.create({ name: 'Old' }, 'local');
  const tag = lib.tags.create({ name: 'exam' }, 'local');
  const view = lib.smartViews.create({ name: 'Exams', tags: [tag.id], tagMode: 'any' }, 'local');

  const a = lib.notebooks.create(
    {
      title: 'Mechanics',
      folder: physics.id,
      tags: [tag.id],
      starred: true,
      cover: { kind: 'palette', id: 'lavender' },
    },
    'local',
  );
  const pages = await editNotebook(services, a.id, (nb) => {
    const p1 = nb.pages.create(undefined, 'local');
    const p2 = nb.pages.create({ pdf: { blob: blobs.pdf, pageIndex: 0, rotation: 0 } }, 'local');
    const p3 = nb.pages.create(undefined, 'local');
    const p4 = nb.pages.create(undefined, 'local');
    nb.pages.trash(p2.id, 'local');
    nb.pages.trash(p4.id, 'local');
    nb.pages.markPurged(p4.id, 'local');
    nb.registerAsset(
      { sha256: blobs.image, kind: 'image', mime: 'image/jpeg', bytes: 16 },
      'local',
    );
    nb.createRecording({ id: 'rec-1', title: 'Lecture' }, 'local');
    nb.appendSegment(
      'rec-1',
      { blob: blobs.audio, startMs: 0, durationMs: 1_000, mime: 'audio/mp4' },
      'local',
    );
    return { p1: p1.id, p2: p2.id, p3: p3.id, p4: p4.id };
  });
  await editPage(services, a.id, pages.p1, (page) => {
    page.setStroke('s-1', new Uint8Array([1, 2, 3]), 'local');
    page.createItem(
      {
        id: 'img-1',
        kind: 'image',
        frame: { x: 0, y: 0, w: 10, h: 10, rot: 0 },
        blob: blobs.photo,
        px: { w: 10, h: 10 },
        mime: 'image/png',
      },
      'local',
    );
  });
  await editPage(services, a.id, pages.p2, (page) => {
    page.setStroke('s-2', new Uint8Array([4]), 'local');
  });
  await editPage(services, a.id, pages.p4, (page) => {
    page.setStroke('s-4', new Uint8Array([8]), 'local');
  });

  // The import follows library order (order key, then id). A and B are first in their folders, so without this they
  // would tie on the order key and sort by their random ids; B sorts after A in every run instead.
  const b = lib.notebooks.create(
    { title: 'Draft', folder: old.id, order: orderBetween(a.order, null) },
    'local',
  );
  const b1 = await editNotebook(services, b.id, (nb) => nb.pages.create(undefined, 'local').id);
  await editPage(services, b.id, b1, (page) => {
    page.setStroke('s-b', new Uint8Array([5]), 'local');
  });

  const c = lib.notebooks.create({ title: 'Gone' }, 'local');
  const c1 = await editNotebook(services, c.id, (nb) => nb.pages.create(undefined, 'local').id);
  await editPage(services, c.id, c1, (page) => {
    page.setStroke('s-c', new Uint8Array([6]), 'local');
  });
  lib.notebooks.trash(c.id, 'local');
  lib.notebooks.markPurged(c.id, 'local');
  const d = lib.notebooks.create({ title: 'Never opened' }, 'local');

  lib.folders.trash(old.id);
  await services.docStore.flush();

  return {
    folders: { science: science.id, physics: physics.id, old: old.id },
    tag: tag.id,
    view: view.id,
    notebooks: { a: a.id, b: b.id, c: c.id, d: d.id },
    pages: { ...pages, b1 },
    blobs,
  };
}

// --- Export ---------------------------------------------------------------------------------------------------------

describe('writeNenBackup', () => {
  it('writes the library, every notebook that is not purged and the blobs they reference, then saves once', async () => {
    const rig = await createRig();
    const fx = await buildLibrary(rig.services);
    const progress: BackupProgress[] = [];
    const busy: boolean[] = [];
    const { result, file } = await exportBackup(rig, {
      onProgress: (p) => {
        progress.push(p);
        busy.push(holdsBackupBlocker(rig));
      },
    });

    const { dir, files } = await unpack(file);
    const docEntry = (docId: string): string => `docs/${docId}.ybin`;
    const blobEntry = (sha: string): string => `blobs/${sha}`;
    expect([...files.keys()].sort()).toEqual(
      [
        'manifest.json',
        docEntry('lib'),
        docEntry('prefs'),
        docEntry(notebookDocId(fx.notebooks.a)),
        docEntry(pageDocId(fx.pages.p1)),
        docEntry(pageDocId(fx.pages.p2)),
        docEntry(notebookDocId(fx.notebooks.b)),
        docEntry(pageDocId(fx.pages.b1)),
        blobEntry(fx.blobs.photo),
        blobEntry(fx.blobs.image),
        blobEntry(fx.blobs.pdf),
        blobEntry(fx.blobs.audio),
      ].sort(),
    );
    for (const entry of dir.entries) {
      expect(entry.method, entry.name).toBe(entry.name.startsWith('blobs/') ? 0 : 8);
    }

    const manifest = readManifestJson(files);
    expect(manifest).toMatchObject({
      format: 'nenbackup',
      version: 1,
      appVersion: APP_VERSION,
      exportedAt: EXPORTED_AT,
      totalBytes: dir.totalSize,
      omitted: [{ kind: 'doc', docId: notebookDocId(fx.notebooks.d), reason: 'missing' }],
    });
    for (const doc of manifest.docs) {
      const bytes = required(files.get(docEntry(doc.docId)), doc.docId);
      expect(doc).toEqual({
        docId: doc.docId,
        sha256: await sha256Hex(bytes),
        bytes: bytes.byteLength,
      });
    }
    expect(manifest.blobs.map((blob) => `${blob.sha256} ${blob.mime}`).sort()).toEqual(
      [
        `${fx.blobs.photo} image/png`,
        `${fx.blobs.image} image/jpeg`,
        `${fx.blobs.pdf} application/pdf`,
        `${fx.blobs.audio} audio/mp4`,
      ].sort(),
    );
    for (const blob of manifest.blobs) {
      const bytes = required(files.get(blobEntry(blob.sha256)), blob.sha256);
      expect(await sha256Hex(bytes)).toBe(blob.sha256);
      expect(bytes.byteLength).toBe(blob.bytes);
    }

    expect(result).toEqual({
      filename: 'NotEnoughNotes-Backup-2026-12-08.nenbackup',
      bytes: file.size,
      notebooks: 2,
      entries: 12,
      totalBytes: dir.totalSize,
      omitted: manifest.omitted,
    });
    expect(rig.bridge.savedFiles.map((saved) => saved.name)).toEqual([backupFileName(EXPORTED_AT)]);
    expect(progress).toEqual([
      { phase: 'scan', done: 0, total: 3 },
      { phase: 'scan', done: 1, total: 3 },
      { phase: 'scan', done: 2, total: 3 },
      { phase: 'scan', done: 3, total: 3 },
      { phase: 'pack', done: 0, total: 3 },
      { phase: 'pack', done: 1, total: 3 },
      { phase: 'pack', done: 2, total: 3 },
      { phase: 'pack', done: 3, total: 3 },
      { phase: 'save', done: 2, total: 2 },
    ]);
    expect(busy.every(Boolean)).toBe(true);
    expect(holdsBackupBlocker(rig)).toBe(false);
  });

  it('refuses a library over a limit after the size pass, before it builds or saves anything (V7, V12)', async () => {
    const rig = await createRig();
    await buildLibrary(rig.services);
    const { result } = await exportBackup(rig);
    // Exactly at the entry limit is fine.
    await exportBackup(rig, { limits: { maxEntries: result.entries } });
    const saved = rig.bridge.savedFiles.length;

    const cases: [Partial<BackupExportLimits>, BackupExportErrorCode][] = [
      [{ maxEntries: result.entries - 1 }, 'tooManyEntries'],
      [{ maxManifestBytes: 400 }, 'tooManyEntries'],
      [{ maxTotalBytes: result.totalBytes - 1 }, 'tooLarge'],
      [{ maxDocBytes: 10 }, 'tooLarge'],
    ];
    for (const [limits, code] of cases) {
      const phases = new Set<string>();
      const error = await rejection(
        writeNenBackup(writeDeps(rig), {
          limits,
          onProgress: (p) => {
            phases.add(p.phase);
          },
        }),
      );
      expect(error, JSON.stringify(limits)).toBeInstanceOf(BackupExportError);
      expect((error as BackupExportError).code, JSON.stringify(limits)).toBe(code);
      expect([...phases].filter((phase) => phase !== 'scan')).toEqual([]);
      expect(rig.bridge.savedFiles).toHaveLength(saved);
      expect(holdsBackupBlocker(rig)).toBe(false);
    }
  });

  it('saves nothing when cancelled before it starts or while it packs (V14)', async () => {
    const rig = await createRig();
    await buildLibrary(rig.services);

    const early = await rejection(writeNenBackup(writeDeps(rig), { signal: AbortSignal.abort() }));
    expect(early).toMatchObject({ name: 'AbortError' });

    const controller = new AbortController();
    const phases: string[] = [];
    const late = await rejection(
      writeNenBackup(writeDeps(rig), {
        signal: controller.signal,
        onProgress: (p) => {
          phases.push(p.phase);
          if (p.phase === 'pack') controller.abort();
        },
      }),
    );
    expect(late).toMatchObject({ name: 'AbortError' });
    expect(phases.at(-1)).toBe('pack');
    expect(rig.bridge.savedFiles).toHaveLength(0);
    expect(holdsBackupBlocker(rig)).toBe(false);
  });

  it('leaves out missing or damaged blobs and docs that do not decode, lists them, and the result still imports', async () => {
    const rig = await createRig();
    const fx = await buildLibrary(rig.services);
    const { services } = rig;
    const blobStore = override(services.blobStore, {
      get: async (sha256: string) => {
        if (sha256 === fx.blobs.photo) return null;
        if (sha256 === fx.blobs.pdf) {
          return new Blob([encoder.encode('%PDF-1.7 tampered slides')], {
            type: 'application/pdf',
          });
        }
        return services.blobStore.get(sha256);
      },
    });
    const docStore = override(services.docStore, {
      exportState: async (docId) =>
        docId === pageDocId(fx.pages.p2)
          ? new Uint8Array([9, 9, 9])
          : services.docStore.exportState(docId),
    });

    const { result, file } = await exportBackup(rig, {}, { blobStore, docStore });
    const byKey = (entry: unknown): string => JSON.stringify(entry);
    expect(result.omitted.map(byKey).sort()).toEqual(
      [
        { kind: 'doc', docId: notebookDocId(fx.notebooks.d), reason: 'missing' },
        { kind: 'doc', docId: pageDocId(fx.pages.p2), reason: 'error' },
        { kind: 'blob', sha256: fx.blobs.photo, reason: 'missing' },
        { kind: 'blob', sha256: fx.blobs.pdf, reason: 'error' },
      ]
        .map(byKey)
        .sort(),
    );
    const { files } = await unpack(file);
    expect(files.has(`blobs/${fx.blobs.photo}`)).toBe(false);
    expect(files.has(`blobs/${fx.blobs.pdf}`)).toBe(false);
    expect(files.has(`docs/${pageDocId(fx.pages.p2)}.ybin`)).toBe(false);
    expect(readManifestJson(files).omitted.map(byKey).sort()).toEqual(
      result.omitted.map(byKey).sort(),
    );

    const target = await createRig();
    const imported = await importNenBackup(importDeps(target), file);
    expect(imported).toMatchObject({ imported: 2, total: 2, skipped: 1, cancelled: false });
    const copy = await readNotebook(target.services, required(imported.notebookIds[0]));
    const page2 = required(copy.pages[1]).id;
    expect(await readPage(target.services, page2)).toEqual({ strokes: [], blobs: [] });
  });

  it('yields on the compaction lane once per notebook and pass, passing the signal on', async () => {
    const rig = await createRig();
    await buildLibrary(rig.services);
    const log: string[] = [];
    const signals: (AbortSignal | undefined)[] = [];
    const controller = new AbortController();
    await exportBackup(
      rig,
      { signal: controller.signal },
      { scheduler: recordingScheduler(log, signals) },
    );
    expect(log).toEqual(Array<string>(6).fill('compaction:backup.export'));
    expect(signals.every((signal) => signal === controller.signal)).toBe(true);
  });
});

// --- Import ---------------------------------------------------------------------------------------------------------

describe('importNenBackup', () => {
  it('round-trips into an empty library: nested folders, tags, smart views, trash, pages, PDFs, audio and blobs', async () => {
    const source = await createRig();
    const fx = await buildLibrary(source.services);
    // The backup carries the source device's preferences (`docs/prefs.ybin`); the import keeps the target's (V7).
    source.services.prefs.accessor.set('defaults', { device: 'source' });
    await source.services.docStore.flush();
    const { file } = await exportBackup(source);

    const target = await createRig();
    target.services.prefs.accessor.set('defaults', { device: 'target' });
    await target.services.docStore.flush();
    const prefsBefore = await sha256Hex(await target.services.docStore.exportState('prefs'));
    const progress: BackupProgress[] = [];
    const busy: boolean[] = [];
    const result = await importNenBackup(importDeps(target), file, {
      onProgress: (p) => {
        progress.push(p);
        busy.push(holdsBackupBlocker(target));
      },
    });
    expect(result).toMatchObject({
      format: 'nenbackup',
      imported: 2,
      total: 2,
      skipped: 1,
      cancelled: false,
    });
    expect(progress).toEqual([
      { phase: 'verify', done: 0, total: 11 },
      { phase: 'verify', done: 11, total: 11 },
      { phase: 'write', done: 0, total: 2 },
      { phase: 'write', done: 1, total: 2 },
      { phase: 'write', done: 2, total: 2 },
    ]);
    expect(busy.every(Boolean)).toBe(true);
    expect(holdsBackupBlocker(target)).toBe(false);

    const lib = target.services.library.accessor;
    expect(lib.folders.get(fx.folders.science)).toMatchObject({ name: 'Science', parent: null });
    expect(lib.folders.get(fx.folders.physics)).toMatchObject({
      name: 'Physics',
      parent: fx.folders.science,
      color: '#BCA5F2',
    });
    expect(lib.folders.get(fx.folders.old)).toBeNull();
    expect(lib.tags.list()).toEqual([expect.objectContaining({ id: fx.tag, name: 'exam' })]);
    expect(lib.smartViews.list()).toEqual([
      expect.objectContaining({ id: fx.view, name: 'Exams', tags: [fx.tag], tagMode: 'any' }),
    ]);

    const [aId, bId] = result.notebookIds;
    const a = required(lib.notebooks.get(required(aId)));
    expect(a).toMatchObject({
      title: 'Mechanics',
      folder: fx.folders.physics,
      tags: [fx.tag],
      starred: true,
      cover: { kind: 'palette', id: 'lavender' },
    });
    expect(isTrashed(a)).toBe(false);
    const b = required(lib.notebooks.get(required(bId)));
    expect(b).toMatchObject({ title: 'Draft', folder: null });
    expect(isTrashed(b)).toBe(true);
    expect(lib.notebooks.list({ includeTrashed: true })).toHaveLength(2);

    const copy = await readNotebook(target.services, a.id);
    expect(copy.pages.map((page) => isTrashed(page))).toEqual([false, true, false]);
    expect(copy.pages[1]?.pdf?.blob).toBe(fx.blobs.pdf);
    expect(copy.recordings).toEqual([['rec-1', [fx.blobs.audio]]]);
    expect(copy.assets).toEqual([fx.blobs.image]);
    const [n1, n2, n3] = copy.pages.map((page) => page.id);
    expect(await readPage(target.services, required(n1))).toEqual({
      strokes: ['s-1'],
      blobs: [fx.blobs.photo],
    });
    expect(await readPage(target.services, required(n2))).toEqual({ strokes: ['s-2'], blobs: [] });
    expect(await readPage(target.services, required(n3))).toEqual({ strokes: [], blobs: [] });
    const draft = await readNotebook(target.services, b.id);
    expect(draft.pages).toHaveLength(1);
    expect(await readPage(target.services, required(draft.pages[0]).id)).toEqual({
      strokes: ['s-b'],
      blobs: [],
    });

    for (const sha of Object.values(fx.blobs)) {
      const blob = await target.services.blobStore.get(sha);
      expect(blob === null ? null : await sha256Hex(blob)).toBe(sha);
    }

    expect(target.services.prefs.accessor.get('defaults')).toEqual({ device: 'target' });
    expect(await sha256Hex(await target.services.docStore.exportState('prefs'))).toBe(prefsBefore);
  });

  it('imports into a populated library as new copies with fresh ids where they collide, and never touches the originals', async () => {
    const rig = await createRig();
    const fx = await buildLibrary(rig.services);
    const { file } = await exportBackup(rig);
    const lib = rig.services.library.accessor;
    // The live library moved on: its tag has another name and the smart view is gone.
    lib.tags.update(fx.tag, { name: 'tests' }, 'local');
    lib.smartViews.delete(fx.view, 'local');
    await rig.services.docStore.flush();
    const before = {
      a: await snapshotNotebook(rig.services, fx.notebooks.a),
      b: await snapshotNotebook(rig.services, fx.notebooks.b),
    };

    const first = await importNenBackup(importDeps(rig), file);
    expect(first).toMatchObject({ imported: 2, total: 2, skipped: 1, cancelled: false });
    expect(first.notebookIds).not.toContain(fx.notebooks.a);
    expect(first.notebookIds).not.toContain(fx.notebooks.b);
    const sciences = lib.folders.list().filter((folder) => folder.name === 'Science');
    expect(sciences).toHaveLength(2);
    const science2 = required(sciences.find((folder) => folder.id !== fx.folders.science));
    const physics2 = required(
      lib.folders
        .list()
        .find((folder) => folder.name === 'Physics' && folder.id !== fx.folders.physics),
    );
    expect(physics2.parent).toBe(science2.id);
    const exam = required(lib.tags.list().find((tag) => tag.name === 'exam'));
    expect(exam.id).not.toBe(fx.tag);
    expect(lib.tags.get(fx.tag)?.name).toBe('tests');
    expect(lib.smartViews.get(fx.view)).toMatchObject({ name: 'Exams', tags: [exam.id] });
    expect(lib.notebooks.get(required(first.notebookIds[0]))).toMatchObject({
      title: 'Mechanics',
      folder: physics2.id,
      tags: [exam.id],
      starred: true,
    });
    expect(await snapshotNotebook(rig.services, fx.notebooks.a)).toEqual(before.a);
    expect(await snapshotNotebook(rig.services, fx.notebooks.b)).toEqual(before.b);

    // Again: the tag now matches by name and the smart view exists, so only folders and notebooks are added.
    const second = await importNenBackup(importDeps(rig), file);
    expect(second.imported).toBe(2);
    expect(lib.folders.list().filter((folder) => folder.name === 'Science')).toHaveLength(3);
    expect(lib.tags.list().filter((tag) => tag.name === 'exam')).toHaveLength(1);
    expect(lib.smartViews.list()).toHaveLength(1);
    expect(lib.notebooks.get(required(second.notebookIds[0]))?.tags).toEqual([exam.id]);
    expect(lib.notebooks.list().filter((entry) => entry.title === 'Mechanics')).toHaveLength(3);
    expect(await snapshotNotebook(rig.services, fx.notebooks.a)).toEqual(before.a);
    expect(await snapshotNotebook(rig.services, fx.notebooks.b)).toEqual(before.b);
  });

  it('P6: a smart view keeps a deleted tag as a dead id (a fresh one where the live library uses it), so it still matches nothing (fix round 1)', async () => {
    const rig = await createRig();
    const fx = await buildLibrary(rig.services);
    const lib = rig.services.library.accessor;
    // In the backup, two tags were deleted: their views keep the ids and match nothing (the missing-tag chip).
    const gone = lib.tags.create({ name: 'gone' }, 'local');
    const clash = lib.tags.create({ name: 'clash' }, 'local');
    const goneView = lib.smartViews.create(
      { name: 'Gone', tags: [gone.id, clash.id], tagMode: 'any' },
      'local',
    );
    const mixedView = lib.smartViews.create(
      { name: 'Mixed', tags: [fx.tag, clash.id, gone.id], tagMode: 'all' },
      'local',
    );
    lib.tags.delete(gone.id, 'local');
    lib.tags.delete(clash.id, 'local');
    await rig.services.docStore.flush();
    const { file } = await exportBackup(rig);

    // The target already uses the id of `clash` for a live tag of its own, and has its own `exam`.
    const target = await createRig();
    const targetLib = target.services.library.accessor;
    const other = targetLib.tags.create({ id: clash.id, name: 'homework' }, 'local');
    const exam = targetLib.tags.create({ name: 'Exam' }, 'local');
    await target.services.docStore.flush();
    await importNenBackup(importDeps(target), file);

    // A view of deleted tags only: no live tag has its ids and no notebook carries them, so it matches nothing.
    // A view's tags read back sorted by id, so these checks never depend on their order.
    const goneTags = required(targetLib.smartViews.get(goneView.id)).tags;
    expect(goneTags).toHaveLength(2);
    expect(goneTags).toContain(gone.id);
    const fresh = required(goneTags.find((id) => id !== gone.id));
    expect(fresh).not.toBe(clash.id);
    expect(targetLib.tags.get(gone.id)).toBeNull();
    expect(targetLib.tags.get(fresh)).toBeNull();
    expect(targetLib.tags.get(other.id)?.name).toBe('homework');
    const carriers = targetLib.notebooks
      .list()
      .filter((entry) => entry.tags.includes(gone.id) || entry.tags.includes(fresh));
    expect(carriers).toEqual([]);
    // A merged tag still remaps, and a dead id the target uses gets one fresh id, the same in every view.
    const mixed = required(targetLib.smartViews.get(mixedView.id)).tags;
    expect(mixed).toHaveLength(3);
    expect(new Set(mixed)).toEqual(new Set([exam.id, fresh, gone.id]));
  });

  it('refuses a damaged archive with zero writes: checksums, decoding, schema, paths and ZIP structure', async () => {
    const rig = await createRig();
    const fx = await buildLibrary(rig.services);
    const { file } = await exportBackup(rig);
    const newer = await newerSchemaState(rig.services);
    const libEntry = 'docs/lib.ybin';

    const cases: [string, Blob, BackupImportErrorCode][] = [
      [
        'a blob byte flipped',
        await repack(file, (files) => {
          flipFirstByte(files, `blobs/${fx.blobs.photo}`);
        }),
        'checksum',
      ],
      [
        'a doc checksum that does not match',
        await repack(
          file,
          (_files, manifest) => {
            required(manifest.docs[0]).sha256 = '0'.repeat(64);
          },
          { resealDocs: false },
        ),
        'checksum',
      ],
      [
        'a page that does not decode',
        await repack(file, (files) => {
          files.set(`docs/${pageDocId(fx.pages.p1)}.ybin`, new Uint8Array([9, 9, 9]));
        }),
        'badDoc',
      ],
      [
        'a notebook from a newer app',
        await repack(file, (files) => {
          files.set(`docs/${notebookDocId(fx.notebooks.a)}.ybin`, newer);
        }),
        'newerSchema',
      ],
      [
        'an entry outside the whitelist',
        await repack(file, (files) => {
          files.set('notes.txt', encoder.encode('hello'));
        }),
        'badPath',
      ],
      [
        'a path trick',
        await repack(file, (files) => {
          files.set('docs/../lib.ybin', required(files.get(libEntry)));
        }),
        'badPath',
      ],
      ['not a ZIP', new Blob([encoder.encode('just some text, not an archive')]), 'corrupt'],
      ['a truncated archive', file.slice(0, file.size - 30), 'corrupt'],
    ];

    const lib = await libHash(rig);
    const mark = rig.handle.faultyIdb.transactions.length;
    for (const [label, input, code] of cases) {
      const error = await rejection(importNenBackup(importDeps(rig), input));
      expect(error, label).toBeInstanceOf(BackupImportError);
      expect((error as BackupImportError).code, label).toBe(code);
      expect((error as BackupImportError).imported, label).toBe(0);
    }
    expect(writesSince(rig, mark)).toEqual([]);
    expect(await libHash(rig)).toBe(lib);
    expect(holdsBackupBlocker(rig)).toBe(false);
  });

  it('writes nothing when cancelled before the first write, and stops between notebooks after it (V14)', async () => {
    const rig = await createRig();
    const fx = await buildLibrary(rig.services);
    const { file } = await exportBackup(rig);
    const lib = await libHash(rig);
    const before = await snapshotNotebook(rig.services, fx.notebooks.a);
    const mark = rig.handle.faultyIdb.transactions.length;

    const early = await rejection(
      importNenBackup(importDeps(rig), file, { signal: AbortSignal.abort() }),
    );
    expect(early).toMatchObject({ name: 'AbortError' });
    const verifying = new AbortController();
    const duringVerify = await rejection(
      importNenBackup(importDeps(rig), file, {
        signal: verifying.signal,
        onProgress: (p) => {
          if (p.phase === 'verify') verifying.abort();
        },
      }),
    );
    expect(duringVerify).toMatchObject({ name: 'AbortError' });
    expect(writesSince(rig, mark)).toEqual([]);
    expect(await libHash(rig)).toBe(lib);

    const writing = new AbortController();
    const result = await importNenBackup(importDeps(rig), file, {
      signal: writing.signal,
      onProgress: (p) => {
        if (p.phase === 'write' && p.done === 1) writing.abort();
      },
    });
    expect(result).toMatchObject({
      format: 'nenbackup',
      imported: 1,
      total: 2,
      cancelled: true,
    });
    const titles = rig.services.library.accessor.notebooks
      .list({ includeTrashed: true })
      .map((entry) => entry.title)
      .sort();
    expect(titles).toEqual(['Draft', 'Mechanics', 'Mechanics', 'Never opened']);
    expect(await snapshotNotebook(rig.services, fx.notebooks.a)).toEqual(before);
    expect(holdsBackupBlocker(rig)).toBe(false);
  });

  it('stops in the blob phase without merging the library when cancelled there', async () => {
    const source = await createRig();
    await buildLibrary(source.services);
    const { file } = await exportBackup(source);

    const target = await createRig();
    const lib = await libHash(target);
    const controller = new AbortController();
    const blobStore = override(target.services.blobStore, {
      put: async (data: Blob, mime: string) => {
        const sha = await target.services.blobStore.put(data, mime);
        controller.abort();
        return sha;
      },
    });
    const result = await importNenBackup(importDeps(target, { blobStore }), file, {
      signal: controller.signal,
    });
    expect(result).toMatchObject({ imported: 0, total: 0, cancelled: true });
    expect(await libHash(target)).toBe(lib);
    expect(target.services.library.accessor.folders.list()).toEqual([]);
    expect(holdsBackupBlocker(target)).toBe(false);
  });

  it('reports writeFailed with the notebooks it finished when a write fails part way, leaving them complete (V13)', async () => {
    const rig = await createRig();
    const fx = await buildLibrary(rig.services);
    const { file } = await exportBackup(rig);
    const before = await snapshotNotebook(rig.services, fx.notebooks.a);

    const error = await rejection(
      importNenBackup(
        importDeps(rig, { docStore: failingDocStore(rig.services.docStore, 2) }),
        file,
      ),
    );
    expect(error).toBeInstanceOf(BackupImportError);
    expect(error).toMatchObject({ code: 'writeFailed', imported: 1 });

    const entries = rig.services.library.accessor.notebooks.list({ includeTrashed: true });
    const copies = entries.filter(
      (entry) => entry.title === 'Mechanics' && entry.id !== fx.notebooks.a,
    );
    expect(copies).toHaveLength(1);
    expect(entries.filter((entry) => entry.title === 'Draft')).toHaveLength(1);
    const copy = await readNotebook(rig.services, required(copies[0]).id);
    expect(copy.pages.map((page) => isTrashed(page))).toEqual([false, true, false]);
    expect(await snapshotNotebook(rig.services, fx.notebooks.a)).toEqual(before);
    expect(holdsBackupBlocker(rig)).toBe(false);
  });

  it('imports a .nen notebook export as one live notebook, in the given folder when it is live, else the root', async () => {
    const rig = await createRig();
    const fx = await buildLibrary(rig.services);
    await rig.services.exportNotebook(fx.notebooks.a);
    const nen = required(rig.bridge.savedFiles.at(-1), '.nen file').blob;
    const lib = rig.services.library.accessor;

    const result = await importNenBackup(importDeps(rig), nen, { folderId: fx.folders.physics });
    expect(result).toMatchObject({
      format: 'nen',
      imported: 1,
      total: 1,
      skipped: 0,
      cancelled: false,
    });
    const entry = required(lib.notebooks.get(required(result.notebookIds[0])));
    expect(entry).toMatchObject({
      title: 'Mechanics',
      folder: fx.folders.physics,
      tags: [],
      starred: false,
      cover: { kind: 'palette', id: 'lavender' },
    });
    expect(isTrashed(entry)).toBe(false);
    const copy = await readNotebook(rig.services, entry.id);
    expect(copy.pages.map((page) => isTrashed(page))).toEqual([false, true, false]);
    expect(copy.assets).toEqual([fx.blobs.image]);
    expect(await readPage(rig.services, required(copy.pages[0]).id)).toEqual({
      strokes: ['s-1'],
      blobs: [fx.blobs.photo],
    });

    for (const folderId of [fx.folders.old, 'no-such-folder', null]) {
      const again = await importNenBackup(importDeps(rig), nen, { folderId });
      const placed = required(lib.notebooks.get(required(again.notebookIds[0])));
      expect(placed.folder, String(folderId)).toBeNull();
      expect(isTrashed(placed)).toBe(false);
    }
  });

  it('yields on the compaction lane between notebooks and before each page it writes', async () => {
    const source = await createRig();
    await buildLibrary(source.services);
    const { file } = await exportBackup(source);
    const target = await createRig();
    const log: string[] = [];
    await importNenBackup(importDeps(target, { scheduler: recordingScheduler(log) }), file);
    expect(log.filter((entry) => entry === 'compaction:backup.import')).toHaveLength(2);
    expect(log.filter((entry) => entry === 'compaction:copy.fromScratch')).toHaveLength(3);
    expect(log).toHaveLength(5);
  });
});

describe('import helpers', () => {
  it('keeps palette covers only', () => {
    expect(sanitizeCover({ kind: 'palette', id: 'lavender' })).toEqual({
      kind: 'palette',
      id: 'lavender',
    });
    expect(sanitizeCover({ kind: 'palette', id: 'x'.repeat(65) })).toEqual({ kind: 'page1' });
    expect(sanitizeCover({ kind: 'image', id: 'a' })).toEqual({ kind: 'page1' });
    expect(sanitizeCover('palette')).toEqual({ kind: 'page1' });
    expect(sanitizeCover(null)).toEqual({ kind: 'page1' });
  });

  it('matches tag names without the #, surrounding spaces or case', () => {
    expect(normalizeTagName('#Exam ')).toBe('exam');
    expect(normalizeTagName('  exam')).toBe('exam');
  });
});
