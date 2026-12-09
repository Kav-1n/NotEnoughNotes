/**
 * B7 import and insert (`PDF-1`, D5, S17) on pdf.js's legacy build in Node with the e2e fixtures. Preflight reads
 * sizes and rotations and rejects damaged, truncated, oversized and password-cancelled files before any write. An
 * import writes blob → notebook doc (asset, then pages in batches of 25) → flush → library entry. An insert runs every
 * batch in one history group, lands after the chosen page and leaves the notebook as it was when cancelled. Passwords
 * stay in this tab's memory: never in storage, logs or errors.
 */
import * as pdfjsNode from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EngineExtensionContext } from '@/engine';
import type { Scheduler, Task } from '@/lib/scheduler';
import { notebookDocId, notebookOf, type NotebookAccessor } from '@/model';
import type { LocalStore } from '@/storage';
import { createIsolatedIdb } from '@/test/data';
import { getNodeFs, getNodePath } from '@/test/nodeFs';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { PDF_IMPORT_BATCH, PDF_MAX_PAGES } from './constants';
import { isPdfError, PdfError, toPdfError } from './errors';
import { createPdfHostStore, type PdfHostStore } from './hostStore';
import {
  importDefaults,
  importPdfFiles,
  pickAndImportPdfs,
  runInBatches,
  withImportBlocker,
  writePdfNotebook,
  type PdfLibraryDeps,
} from './import';
import { insertPdfPages, type PdfInsertDeps } from './insert';
import { closeAllDocsForTests, configurePdfjs, setPdfjsForTests } from './pdfjs';
import { resetPasswordsForTests, sessionPassword, setPasswordPrompter } from './passwords';
import type { DeleteForever, PendingImportServices } from './pendingImports';
import { looksLikePdf, normalizeRotation, preflightPdf, titleFromFilename } from './preflight';

const LOCKED_PASSWORD = 'nen-pass-1234';
const fs = getNodeFs() as unknown as { readFileSync(path: string): Uint8Array };
const path = getNodePath();

function fixture(name: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(fs.readFileSync(path.resolve('e2e/fixtures/pdf', name)));
}

function fileOf(bytes: Uint8Array<ArrayBuffer>, name: string): File {
  return new File([bytes], name, { type: 'application/pdf' });
}

/** A valid PDF with `count` distinct blank Letter pages, written here so no 2001-page file is checked in. */
function blankPagesPdf(count: number): Uint8Array<ArrayBuffer> {
  const kids = Array.from({ length: count }, (_, i) => `${String(i + 3)} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${String(count)} /Kids [${kids}] >>`,
    ...Array.from(
      { length: count },
      () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
    ),
  ];
  let body = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${String(i + 1)} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  const rows = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${rows}`;
  body += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

/** Runs a scheduler task's slices back to back on microtasks; `afterSlice` sees each slice number. */
function inlineScheduler(afterSlice?: (slice: number) => void): Pick<Scheduler, 'enqueue'> {
  return {
    async enqueue(task: Task, signal?: AbortSignal) {
      for (let slice = 1; ; slice += 1) {
        await Promise.resolve();
        if (signal?.aborted === true) {
          throw new DOMException('The operation was aborted.', 'AbortError');
        }
        const more = task.run({ timeRemaining: () => 8 });
        afterSlice?.(slice);
        if (!more) return;
      }
    },
  };
}

/**
 * The device store's write of the journal key (`src/app/services/device/store.ts`): the `prefs` row, deleted when
 * empty. `createTestServices`' device store keeps values in memory, so the journal gets this one. Logs
 * `journal:<entries>` per write.
 */
function prefsDevice(
  store: Pick<LocalStore, 'tx'>,
  events: string[] = [],
): PendingImportServices['device'] {
  return {
    set: (key, value) => {
      events.push(`journal:${String(value.length)}`);
      return store.tx(['prefs'], 'readwrite', async (tx) => {
        if (value.length === 0) await tx.objectStore('prefs').delete(key);
        else await tx.objectStore('prefs').put([...value], key);
      });
    },
  };
}

/** No test here fails an import after its doc opened (`pendingImports.test.ts` covers those paths). */
const unusedDelete: DeleteForever = () =>
  Promise.reject(new Error('deleteForever was not expected'));

/** The import's deps over real test services, logging the write order. */
function libraryDeps(
  handle: TestServicesHandle,
  events: string[],
  scheduler: Pick<Scheduler, 'enqueue'> = inlineScheduler(),
): PdfLibraryDeps {
  const { services } = handle;
  const accessor = services.library.accessor;
  return {
    store: services.store,
    device: prefsDevice(services.store, events),
    locks: null,
    bridge: services.bridge,
    blobStore: {
      put: (blob, mime) => {
        events.push('blob');
        return services.blobStore.put(blob, mime);
      },
    },
    docStore: {
      open: (id) => {
        events.push('doc');
        return services.docStore.open(id);
      },
      release: (id) => {
        services.docStore.release(id);
      },
      flush: () => {
        events.push('flush');
        return services.docStore.flush();
      },
    },
    model: services.model,
    ids: services.ids,
    scheduler,
    idle: services.idle,
    library: {
      accessor: new Proxy(accessor, {
        get(target, key, receiver): unknown {
          if (key === 'create') {
            return (...args: Parameters<typeof accessor.create>) => {
              events.push('library');
              return target.create(...args);
            };
          }
          return Reflect.get(target, key, receiver) as unknown;
        },
      }),
    },
    prefs: services.prefs,
  };
}

beforeAll(() => {
  setPdfjsForTests(pdfjsNode);
  configurePdfjs({ assetBase: `${path.resolve('node_modules/pdfjs-dist')}/` });
});

afterEach(() => {
  closeAllDocsForTests();
  resetPasswordsForTests();
  vi.restoreAllMocks();
});

afterAll(() => {
  setPdfjsForTests(null);
});

describe('preflight helpers', () => {
  it('derives titles, rotations and the PDF sniff', () => {
    expect(titleFromFilename('C:\\docs\\Lecture 3.PDF')).toBe('Lecture 3');
    expect(titleFromFilename('/tmp/notes.pdf')).toBe('notes');
    expect(titleFromFilename('.pdf')).toBe('');
    expect(
      [0, 90, 180, 270, 360, -90, 450, 44, 46, Number.NaN, '90'].map(normalizeRotation),
    ).toEqual([0, 90, 180, 270, 0, 270, 90, 0, 90, 0, 0]);
    expect(looksLikePdf(new TextEncoder().encode('junk\n%PDF-1.4\n'))).toBe(true);
    expect(looksLikePdf(new TextEncoder().encode('%PDF'))).toBe(false);
    expect(looksLikePdf(new TextEncoder().encode('hello world'))).toBe(false);
    expect(looksLikePdf(new Uint8Array(2000).fill(32))).toBe(false);
  });

  it('maps foreign errors to fixed codes that carry no message', () => {
    expect(toPdfError({ name: 'PasswordException', message: 'secret' }).code).toBe('locked');
    expect(toPdfError(new DOMException('x', 'AbortError')).code).toBe('cancelled');
    expect(toPdfError({ name: 'RenderingCancelledException' }).code).toBe('cancelled');
    expect(toPdfError(new DOMException('x', 'QuotaExceededError')).code).toBe('storage');
    expect(toPdfError('boom', 'missing').code).toBe('missing');
    const kept = new PdfError('locked');
    expect(toPdfError(kept)).toBe(kept);
    expect(kept.message).toBe('pdf:locked');
    expect(isPdfError(kept, 'invalid')).toBe(false);
    expect(isPdfError(kept)).toBe(true);
  });
});

describe('preflightPdf', () => {
  it('reads every page size in displayed points and its rotation', async () => {
    const pre = await preflightPdf(fileOf(fixture('links.pdf'), 'links.pdf'), 'links.pdf');
    try {
      expect(pre.title).toBe('links');
      expect(pre.blobHash).toMatch(/^[0-9a-f]{64}$/u);
      expect(pre.pages).toEqual([
        { size: { w: 612, h: 792 }, rotation: 0 },
        { size: { w: 792, h: 612 }, rotation: 90 },
        { size: { w: 842, h: 595 }, rotation: 0 },
      ]);
    } finally {
      pre.lease.release();
    }
  });

  it.each([
    ['a corrupt file', () => fixture('corrupt.pdf'), 'invalid'],
    ['a truncated file', () => fixture('links.pdf').slice(0, 900), 'invalid'],
    ['a file that is not a PDF', () => new TextEncoder().encode('hello'), 'invalid'],
    [
      `${String(PDF_MAX_PAGES + 1)} pages`,
      () => blankPagesPdf(PDF_MAX_PAGES + 1),
      'too-many-pages',
    ],
  ] as const)('rejects %s', async (_label, bytes, code) => {
    await expect(preflightPdf(fileOf(bytes(), 'x.pdf'), 'x.pdf')).rejects.toMatchObject({ code });
  });

  it('rejects an unreadable file and an aborted read', async () => {
    const broken = { arrayBuffer: () => Promise.reject(new Error('gone')) } as unknown as Blob;
    await expect(preflightPdf(broken, 'x.pdf')).rejects.toMatchObject({ code: 'read-failed' });
    const controller = new AbortController();
    controller.abort();
    await expect(
      preflightPdf(fileOf(fixture('links.pdf'), 'links.pdf'), 'links.pdf', {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('asks again after a wrong password and keeps the right one for this session only', async () => {
    const asked: boolean[] = [];
    setPasswordPrompter(({ wrong }) => {
      asked.push(wrong);
      return Promise.resolve(asked.length === 1 ? 'wrong-password' : LOCKED_PASSWORD);
    });
    const pre = await preflightPdf(fileOf(fixture('locked.pdf'), 'locked.pdf'), 'locked.pdf');
    pre.lease.release();
    expect(asked).toEqual([false, true]);
    expect(sessionPassword(pre.blobHash)).toBe(LOCKED_PASSWORD);

    // A later open in the same session reuses it without asking.
    closeAllDocsForTests();
    const again = await preflightPdf(fileOf(fixture('locked.pdf'), 'locked.pdf'), 'locked.pdf');
    again.lease.release();
    expect(asked).toHaveLength(2);
  });

  it('fails with password-cancelled when the dialog is dismissed', async () => {
    setPasswordPrompter(() => Promise.resolve(null));
    await expect(
      preflightPdf(fileOf(fixture('locked.pdf'), 'locked.pdf'), 'locked.pdf'),
    ).rejects.toMatchObject({ code: 'password-cancelled' });
  });
});

describe('import helpers', () => {
  it('runs batches of 25 on the visible lane and stops when aborted', async () => {
    const spans: [number, number][] = [];
    await runInBatches(inlineScheduler(), 60, (start, end) => spans.push([start, end]));
    expect(spans).toEqual([
      [0, 25],
      [25, 50],
      [50, 60],
    ]);
    expect(PDF_IMPORT_BATCH).toBe(25);
    await runInBatches(inlineScheduler(), 0, () => {
      throw new Error('never');
    });

    const controller = new AbortController();
    const seen: number[] = [];
    // A scheduler that keeps slicing after the abort: the task itself stops writing.
    const lenient: Pick<Scheduler, 'enqueue'> = {
      async enqueue(task) {
        while (task.run({ timeRemaining: () => 8 })) await Promise.resolve();
      },
    };
    await expect(
      runInBatches(
        lenient,
        100,
        (start) => {
          seen.push(start);
          if (start === 25) controller.abort();
        },
        { signal: controller.signal, batch: 25 },
      ),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(seen).toEqual([0, 25]);
  });

  it('takes page 1 size and the user template and paper as defaults', () => {
    const prefs = (value: unknown) => ({ get: () => value });
    const size = { w: 400, h: 600 };
    expect(importDefaults(prefs(undefined), size)).toEqual({
      size,
      template: { kind: 'lined' },
      paper: 'white',
    });
    expect(
      importDefaults(prefs({ template: { kind: 'grid' }, paper: 'dark' }), { w: 0, h: 10 }).size,
    ).not.toEqual({ w: 0, h: 10 });
    expect(importDefaults(prefs({ template: { kind: 'grid' }, paper: 'dark' }), size)).toEqual({
      size,
      template: { kind: 'grid' },
      paper: 'dark',
    });
    expect(importDefaults(prefs({ paper: 'neon' }), size).paper).toBe('white');
  });

  it('holds the import idle blocker while running, including when the run fails', async () => {
    const registered: { isBusy(): boolean; subscribe(cb: () => void): () => void }[] = [];
    let unregistered = 0;
    const idle = {
      registerBlocker(blocker: { isBusy(): boolean; subscribe(cb: () => void): () => void }) {
        registered.push(blocker);
        return () => {
          unregistered += 1;
        };
      },
    };
    const notified = vi.fn();
    let busyInside = false;
    await withImportBlocker(idle, () => {
      const blocker = registered[0];
      blocker?.subscribe(notified);
      busyInside = blocker?.isBusy() ?? false;
      return Promise.resolve();
    });
    expect(busyInside).toBe(true);
    expect(registered[0]?.isBusy()).toBe(false);
    await expect(withImportBlocker(idle, () => Promise.reject(new Error('x')))).rejects.toThrow(
      'x',
    );
    expect(unregistered).toBe(2);
    expect(notified).toHaveBeenCalled();
  });
});

describe('importPdfFiles', () => {
  let handle: TestServicesHandle;
  beforeAll(async () => {
    handle = await createTestServices();
  });
  afterAll(async () => {
    await handle.dispose();
  });

  it('writes blob, journal, doc, flush, then the library entry, and opens the notebook (D5)', async () => {
    const events: string[] = [];
    const host = createPdfHostStore();
    const open = vi.fn();
    const imported = vi.fn();
    const ids = await importPdfFiles(
      libraryDeps(handle, events),
      [fileOf(fixture('hundred.pdf'), 'Hundred pages.pdf')],
      { folderId: 'no-such-folder', open, host, onImported: imported, deleteForever: unusedDelete },
      'Untitled',
    );
    expect(ids).toHaveLength(1);
    const id = ids[0] ?? '';
    // The journal entry (fix round 1) is durable before the doc opens and is cleared only once the library entry is
    // durable (the second flush), so the doc never exists without one of the two.
    expect(events).toEqual(['blob', 'journal:1', 'doc', 'flush', 'library', 'flush', 'journal:0']);
    expect(open).toHaveBeenCalledWith(id);
    expect(imported).toHaveBeenCalledWith(id, expect.stringMatching(/^[0-9a-f]{64}$/u));
    expect(host.get()).toEqual({ password: null, progress: null, error: null });

    const entry = handle.services.library.accessor.notebooks.get(id);
    expect(entry).toMatchObject({ title: 'Hundred pages', folder: null, pageCount: 100 });
    const doc = await handle.services.docStore.open(notebookDocId(id));
    const nb = notebookOf(doc, handle.services.model);
    const pages = nb.pages.list();
    const hash = String(imported.mock.calls[0]?.[1]);
    expect(pages).toHaveLength(100);
    expect(pages.map((page) => page.pdf?.pageIndex)).toEqual(
      Array.from({ length: 100 }, (_, i) => i),
    );
    expect(pages.every((page) => page.pdf?.blob === hash)).toBe(true);
    expect(nb.asset(hash)).toMatchObject({ kind: 'pdf', mime: 'application/pdf' });
    handle.services.docStore.release(notebookDocId(id));
  });

  it('reports progress per batch of 25', async () => {
    const events: string[] = [];
    const pre = await preflightPdf(fileOf(fixture('hundred.pdf'), 'h.pdf'), 'h.pdf');
    const progress: number[] = [];
    try {
      await writePdfNotebook(libraryDeps(handle, events), pre, {
        folderId: null,
        title: 'H',
        filename: 'h.pdf',
        deleteForever: unusedDelete,
        onProgress: (done, total) => {
          expect(total).toBe(100);
          progress.push(done);
        },
      });
    } finally {
      pre.lease.release();
    }
    expect(progress).toEqual([25, 50, 75, 100]);
  });

  it('registers the PDF asset before the first page record (D5)', async () => {
    const pre = await preflightPdf(fileOf(fixture('hundred.pdf'), 'h.pdf'), 'h.pdf');
    const deps = libraryDeps(handle, []);
    const states: { readonly pages: number; readonly asset: boolean }[] = [];
    const docStore: PdfLibraryDeps['docStore'] = {
      ...deps.docStore,
      open: async (id) => {
        const doc = await deps.docStore.open(id);
        const nb = notebookOf(doc, handle.services.model);
        doc.on('afterTransaction', () => {
          states.push({ pages: nb.pages.list().length, asset: nb.asset(pre.blobHash) !== null });
        });
        return doc;
      },
    };
    try {
      await writePdfNotebook({ ...deps, docStore }, pre, {
        folderId: null,
        title: 'H',
        filename: 'h.pdf',
        deleteForever: unusedDelete,
      });
    } finally {
      pre.lease.release();
    }
    // One transaction for meta and asset, then one per batch of 25: no page ever exists without its asset.
    expect(states).toEqual([
      { pages: 0, asset: true },
      { pages: 25, asset: true },
      { pages: 50, asset: true },
      { pages: 75, asset: true },
      { pages: 100, asset: true },
    ]);
  });

  it.each([
    ['corrupt', () => fixture('corrupt.pdf'), true],
    ['truncated', () => fixture('links.pdf').slice(0, 900), true],
    ['2001 pages', () => blankPagesPdf(PDF_MAX_PAGES + 1), true],
    ['password-cancelled', () => fixture('locked.pdf'), false],
  ] as const)('makes zero writes for a %s file', async (_label, bytes, showsError) => {
    setPasswordPrompter(() => Promise.resolve(null));
    const events: string[] = [];
    const host = createPdfHostStore();
    const before = handle.services.library.accessor.notebooks.list().length;
    const open = vi.fn();
    const ids = await importPdfFiles(
      libraryDeps(handle, events),
      [fileOf(bytes(), 'Bad file.pdf')],
      { folderId: null, open, host, deleteForever: unusedDelete },
      'Untitled',
    );
    expect(ids).toEqual([]);
    expect(events).toEqual([]);
    expect(open).not.toHaveBeenCalled();
    expect(handle.services.library.accessor.notebooks.list()).toHaveLength(before);
    expect(host.get().error?.filename ?? null).toBe(showsError ? 'Bad file.pdf' : null);
  });

  it('turns a storage refusal into an error notice and publishes nothing', async () => {
    const events: string[] = [];
    const host = createPdfHostStore();
    const deps = libraryDeps(handle, events);
    const failing: PdfLibraryDeps = {
      ...deps,
      blobStore: { put: () => Promise.reject(new DOMException('full', 'QuotaExceededError')) },
    };
    const ids = await importPdfFiles(
      failing,
      [fileOf(fixture('links.pdf'), 'links.pdf')],
      { folderId: null, open: vi.fn(), host, deleteForever: unusedDelete },
      'Untitled',
    );
    expect(ids).toEqual([]);
    expect(host.get().error?.filename).toBe('links.pdf');
    expect(events).not.toContain('library');
  });

  it('picks files first, and returns nothing when the picker fails or is dismissed', async () => {
    const events: string[] = [];
    const deps = libraryDeps(handle, events);
    const request = {
      folderId: null,
      open: vi.fn(),
      host: createPdfHostStore(),
      deleteForever: unusedDelete,
    };
    const failing = { ...deps, bridge: { pickFiles: () => Promise.reject(new Error('no')) } };
    await expect(pickAndImportPdfs(failing, request, 'Untitled')).resolves.toEqual([]);
    const empty = { ...deps, bridge: { pickFiles: () => Promise.resolve([]) } };
    await expect(pickAndImportPdfs(empty, request, 'Untitled')).resolves.toEqual([]);
    const picked = {
      ...deps,
      bridge: { pickFiles: () => Promise.resolve([fileOf(fixture('links.pdf'), '.pdf')]) },
    };
    const ids = await pickAndImportPdfs(picked, request, 'Untitled');
    expect(ids).toHaveLength(1);
    expect(handle.services.library.accessor.notebooks.get(ids[0] ?? '')?.title).toBe('Untitled');
  });
});

describe('passwords never reach storage, logs or errors', () => {
  it('imports a locked PDF and leaves no trace of its password', async () => {
    const idb = createIsolatedIdb();
    const handle = await createTestServices({ indexedDB: idb.indexedDB, dbName: idb.name });
    const logged: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(...args);
      });
    }
    let attempt = 0;
    const errors: unknown[] = [];
    setPasswordPrompter(() => {
      attempt += 1;
      return Promise.resolve(attempt === 1 ? `${LOCKED_PASSWORD}-wrong` : LOCKED_PASSWORD);
    });
    try {
      const ids = await importPdfFiles(
        libraryDeps(handle, []),
        [fileOf(fixture('locked.pdf'), 'locked.pdf')],
        { folderId: null, open: vi.fn(), host: createPdfHostStore(), deleteForever: unusedDelete },
        'Untitled',
      );
      expect(ids).toHaveLength(1);
      // A refused open only ever surfaces a fixed code.
      closeAllDocsForTests();
      resetPasswordsForTests();
      setPasswordPrompter(() => Promise.resolve(null));
      await preflightPdf(fileOf(fixture('locked.pdf'), 'locked.pdf'), 'locked.pdf').catch(
        (error: unknown) => errors.push(error),
      );
      await handle.services.docStore.flush();

      const stored = await storedText(idb.indexedDB);
      expect(stored.length).toBeGreaterThan(0);
      expect(stored).not.toContain(LOCKED_PASSWORD);
      expect(JSON.stringify(logged.map(String))).not.toContain(LOCKED_PASSWORD);
      expect(errors).toHaveLength(1);
      expect(String(errors[0])).toBe('PdfError: pdf:password-cancelled');
      expect(JSON.stringify(errors[0])).not.toContain(LOCKED_PASSWORD);
    } finally {
      await handle.dispose();
    }
  });
});

/** Every value in every IndexedDB store, flattened to Latin-1 text (Yjs updates and blobs included). */
async function storedText(factory: IDBFactory): Promise<string> {
  const request = <T>(req: IDBRequest<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      req.onsuccess = () => {
        resolve(req.result);
      };
      req.onerror = () => {
        reject(req.error ?? new Error('idb'));
      };
    });
  const parts: string[] = [];
  const flatten = async (value: unknown): Promise<void> => {
    if (value instanceof Blob) {
      await flatten(new Uint8Array(await value.arrayBuffer()));
    } else if (value instanceof ArrayBuffer) {
      await flatten(new Uint8Array(value));
    } else if (ArrayBuffer.isView(value)) {
      const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      let text = '';
      for (const byte of bytes) text += String.fromCharCode(byte);
      parts.push(text);
    } else if (typeof value === 'object' && value !== null) {
      for (const item of Object.values(value)) await flatten(item);
    } else {
      parts.push(String(value));
    }
  };
  for (const info of await factory.databases()) {
    if (info.name === undefined) continue;
    const db = await request(factory.open(info.name));
    for (const store of Array.from(db.objectStoreNames)) {
      const values = await request(db.transaction(store).objectStore(store).getAll());
      for (const value of values) await flatten(value);
    }
    db.close();
  }
  return parts.join('\n');
}

interface FakeGroup {
  /** `history.group()` calls: one insert opens exactly one group (review nit #5). */
  created: number;
  runs: number;
  ended: number;
  cancelled: number;
}

function insertContext(
  nb: NotebookAccessor,
  transact: (fn: () => void) => void,
  currentId: string,
  readOnly = false,
): { ctx: EngineExtensionContext; group: FakeGroup; scrolled: ReturnType<typeof vi.fn> } {
  const group: FakeGroup = { created: 0, runs: 0, ended: 0, cancelled: 0 };
  const scrolled = vi.fn();
  const ctx = {
    notebookId: 'nb',
    engine: { getSnapshot: () => ({ readOnly }) },
    pages: {
      notebook: () => nb,
      list: () => nb.pages.list(),
      currentId: () => currentId,
      scrollToPage: scrolled,
    },
    camera: { state: () => ({ zoom: 1, x: 0, y: 0 }) },
    selection: { toMeta: () => null },
    history: {
      group: () => {
        group.created += 1;
        return {
          run: (fn: () => void) => {
            group.runs += 1;
            transact(fn);
          },
          end: () => {
            group.ended += 1;
          },
          cancel: () => {
            group.cancelled += 1;
          },
        };
      },
    },
  } as unknown as EngineExtensionContext;
  return { ctx, group, scrolled };
}

describe('insertPdfPages', () => {
  let handle: TestServicesHandle;
  let nb: NotebookAccessor;
  let transact: (fn: () => void) => void;
  let anchors: string[];
  beforeAll(async () => {
    handle = await createTestServices();
    const doc = await handle.services.docStore.open(notebookDocId('nb'));
    nb = notebookOf(doc, handle.services.model);
    transact = (fn) => {
      doc.transact(fn, 'local');
    };
    anchors = [
      nb.pages.create({ order: 'a0' }, 'local').id,
      nb.pages.create({ order: 'a1' }, 'local').id,
      nb.pages.create({ order: 'a2' }, 'local').id,
    ];
  });
  afterAll(async () => {
    handle.services.docStore.release(notebookDocId('nb'));
    await handle.dispose();
  });

  function deps(
    host: PdfHostStore,
    scheduler = inlineScheduler(),
  ): PdfInsertDeps & {
    readonly writes: string[];
  } {
    const writes: string[] = [];
    return {
      writes,
      bridge: handle.services.bridge,
      blobStore: {
        put: (blob, mime) => {
          writes.push('blob');
          return handle.services.blobStore.put(blob, mime);
        },
      },
      scheduler,
      idle: handle.services.idle,
      host,
    };
  }

  it('inserts after the chosen page in one history group and scrolls to the first new page', async () => {
    const host = createPdfHostStore();
    const inserted = vi.fn();
    const { ctx, group, scrolled } = insertContext(nb, transact, anchors[0] ?? '');
    const ok = await insertPdfPages(
      ctx,
      { ...deps(host), onInserted: inserted },
      { afterPageId: anchors[1], file: fileOf(fixture('links.pdf'), 'links.pdf') },
    );
    expect(ok).toBe(true);
    expect(group).toEqual({ created: 1, runs: 1, ended: 1, cancelled: 0 });
    const list = nb.pages.list();
    expect(list).toHaveLength(6);
    expect(list.map((page) => page.id).filter((id) => anchors.includes(id))).toEqual(anchors);
    expect(list[0]?.id).toBe(anchors[0]);
    expect(list[1]?.id).toBe(anchors[1]);
    expect(list.slice(2, 5).map((page) => [page.pdf?.pageIndex, page.size])).toEqual([
      [0, { w: 612, h: 792 }],
      [1, { w: 792, h: 612 }],
      [2, { w: 842, h: 595 }],
    ]);
    expect(list[5]?.id).toBe(anchors[2]);
    const hash = list[2]?.pdf?.blob ?? '';
    expect(nb.asset(hash)).toMatchObject({ kind: 'pdf' });
    expect(inserted).toHaveBeenCalledWith('nb', hash);
    expect(scrolled).toHaveBeenCalledWith(list[2]?.id, { smooth: true });
  });

  it('writes 100 pages in four batches of one group, and a cancel leaves no group or asset', async () => {
    const host = createPdfHostStore();
    const { ctx, group } = insertContext(nb, transact, anchors[2] ?? '');
    const before = nb.pages.list().length;
    const ok = await insertPdfPages(ctx, deps(host), {
      file: fileOf(fixture('hundred.pdf'), 'hundred.pdf'),
    });
    expect(ok).toBe(true);
    expect(group).toEqual({ created: 1, runs: 4, ended: 1, cancelled: 0 });
    expect(nb.pages.list()).toHaveLength(before + 100);

    // Cancel from the progress pill after the first batch: the group is cancelled, never ended.
    const cancelHost = createPdfHostStore();
    const cancelling = inlineScheduler((slice) => {
      if (slice === 1) cancelHost.get().progress?.cancel?.();
    });
    const second = insertContext(nb, transact, anchors[2] ?? '');
    const blank = blankPagesPdf(60);
    const cancelled = await insertPdfPages(second.ctx, deps(cancelHost, cancelling), {
      file: fileOf(blank, 'blank.pdf'),
    });
    expect(cancelled).toBe(false);
    expect(second.group.created).toBe(1);
    expect(second.group.ended).toBe(0);
    expect(second.group.cancelled).toBe(1);
    expect(cancelHost.get()).toEqual({ password: null, progress: null, error: null });
    const blankHash = await sha256(blank);
    expect(nb.asset(blankHash)).toBeNull();
  });

  it('shows an error for a damaged file and writes nothing', async () => {
    const host = createPdfHostStore();
    const { ctx, group } = insertContext(nb, transact, anchors[0] ?? '');
    const insert = deps(host);
    const ok = await insertPdfPages(ctx, insert, {
      file: fileOf(fixture('corrupt.pdf'), 'bad.pdf'),
    });
    expect(ok).toBe(false);
    expect(insert.writes).toEqual([]);
    expect(group.created).toBe(0);
    expect(group.runs).toBe(0);
    expect(host.get().error?.filename).toBe('bad.pdf');
  });

  it('does nothing when read-only, when the picker fails or when aborted first', async () => {
    const host = createPdfHostStore();
    const readOnly = insertContext(nb, transact, anchors[0] ?? '', true);
    expect(await insertPdfPages(readOnly.ctx, deps(host))).toBe(false);
    const { ctx } = insertContext(nb, transact, anchors[0] ?? '');
    const failingPicker: PdfInsertDeps = {
      ...deps(host),
      bridge: { pickFiles: () => Promise.reject(new Error('dismissed')) },
    };
    expect(await insertPdfPages(ctx, failingPicker)).toBe(false);
    const controller = new AbortController();
    controller.abort();
    expect(
      await insertPdfPages(ctx, deps(host), {
        signal: controller.signal,
        file: fileOf(fixture('links.pdf'), 'links.pdf'),
      }),
    ).toBe(false);
    expect(host.get().error).toBeNull();
  });
});

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
