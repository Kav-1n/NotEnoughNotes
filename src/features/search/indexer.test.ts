import { afterEach, describe, expect, it } from 'vitest';
import { buildTextContent } from '@/features/text';
import { CONTACT_COOLDOWN_MS } from '@/lib/scheduler';
import { notebookDocId, notebookOf, pageDocId, pageOf, type PdfPageRef } from '@/model';
import type { LocalStore } from '@/storage';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { createSearchCore } from './core';
import { INDEX_VERSION } from './constants';
import type { SearchConnection } from './connection';
import {
  createIndexer,
  HWR_CLEAR_FAILED,
  HWR_CLEARED_MESSAGE,
  type DerivedChannelLike,
  type Indexer,
} from './indexer';
import { readRecord, writeRecord } from './persist';
import { createSearchRequestHandler, type SearchRequestHandler } from './worker';

const tick = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/** An in-process connection whose backend a test can swap (a crashed worker) and whose calls it can read. */
function createTestConnection() {
  let handler: SearchRequestHandler = createSearchRequestHandler();
  const calls: { type: string; payload: unknown }[] = [];
  const connection: SearchConnection = {
    request: (type, payload) => {
      calls.push({ type, payload });
      try {
        return Promise.resolve(handler.handle(type, payload)) as never;
      } catch (error: unknown) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    mode: () => 'fallback',
    dispose: () => undefined,
  };
  return {
    connection,
    calls,
    /** Page ids sent with text, in order. */
    extracted: (): string[] =>
      calls.flatMap((call) =>
        call.type === 'replace'
          ? (call.payload as { pages: { pageId: string }[] }).pages.map((page) => page.pageId)
          : [],
      ),
    swap: (): void => {
      handler = createSearchRequestHandler();
    },
  };
}

function createChannel() {
  const listeners = new Set<(event: MessageEvent<unknown>) => void>();
  const posted: unknown[] = [];
  const channel: DerivedChannelLike = {
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
    postMessage: (message) => {
      posted.push(message);
    },
  };
  return {
    channel,
    posted,
    dispatch: (data: unknown): void => {
      for (const listener of listeners) listener({ data } as MessageEvent<unknown>);
    },
    listeners: (): number => listeners.size,
  };
}

function createTestLock(held = true) {
  const listeners = new Set<() => void>();
  return {
    held,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next: boolean): void {
      this.held = next;
      for (const listener of listeners) listener();
    },
  };
}

interface PageSeed {
  readonly id: string;
  readonly typed?: string;
  readonly pdf?: PdfPageRef;
}

interface Rig {
  readonly handle: TestServicesHandle;
  readonly indexer: Indexer;
  readonly test: ReturnType<typeof createTestConnection>;
  readonly derived: ReturnType<typeof createChannel>;
  readonly lock: ReturnType<typeof createTestLock>;
  settle(rounds?: number): Promise<void>;
  until(condition: () => boolean, rounds?: number): Promise<void>;
  idle(): Promise<void>;
  query(text: string): Promise<{ pageId?: string; notebookId: string; source: string }[]>;
}

const rigs: Rig[] = [];
const handles: TestServicesHandle[] = [];

afterEach(async () => {
  for (const rig of rigs.splice(0)) rig.indexer.dispose();
  for (const handle of handles.splice(0)) await handle.dispose();
});

async function services(): Promise<TestServicesHandle> {
  const handle = await createTestServices();
  handles.push(handle);
  return handle;
}

async function drive<T>(handle: TestServicesHandle, promise: Promise<T>): Promise<T> {
  const state: { done: boolean; value?: T; error?: unknown; failed: boolean } = {
    done: false,
    failed: false,
  };
  promise.then(
    (value) => {
      state.done = true;
      state.value = value;
    },
    (error: unknown) => {
      state.done = true;
      state.failed = true;
      state.error = error;
    },
  );
  for (let i = 0; i < 400 && !state.done; i++) {
    await tick();
    handle.frames.step();
  }
  if (!state.done) throw new Error('drive: still pending');
  if (state.failed) throw state.error instanceof Error ? state.error : new Error('drive failed');
  return state.value as T;
}

async function writeTyped(handle: TestServicesHandle, pageId: string, text: string): Promise<void> {
  const { docStore, model } = handle.services;
  const doc = await docStore.open(pageDocId(pageId));
  pageOf(doc, model).createItem({
    kind: 'text',
    frame: { x: 40, y: 60, w: 300, h: 80, rot: 0 },
    content: buildTextContent(text),
  });
  docStore.release(pageDocId(pageId));
}

async function addNotebook(
  handle: TestServicesHandle,
  title: string,
  pages: readonly PageSeed[],
): Promise<string> {
  const { docStore, model, library } = handle.services;
  const entry = library.accessor.notebooks.create({ title });
  const doc = await docStore.open(notebookDocId(entry.id));
  const notebook = notebookOf(doc, model);
  notebook.ensureMeta({ notebookId: entry.id });
  for (const page of pages) {
    notebook.pages.create(
      page.pdf === undefined ? { id: page.id } : { id: page.id, pdf: page.pdf },
    );
  }
  docStore.release(notebookDocId(entry.id));
  for (const page of pages)
    if (page.typed !== undefined) await writeTyped(handle, page.id, page.typed);
  await drive(handle, docStore.flush());
  return entry.id;
}

async function writeDerived(
  handle: TestServicesHandle,
  key: [string, string, string],
  value: unknown,
) {
  await handle.services.store.tx(['derived'], 'readwrite', (t) =>
    t.objectStore('derived').put(value, key),
  );
}

const hwrLine = (text: string, y = 0) => ({
  v: 1,
  model: 'trocr@1',
  text,
  bounds: { x: 10, y, w: 200, h: 40 },
  strokeIds: [],
});

/** `real`, except that every `search` write fails while `failing()` says so; `attempts` counts the failures. */
function failingSearchWrites(real: LocalStore, failing: () => boolean) {
  const counter = { attempts: 0 };
  const store: LocalStore = {
    ...real,
    tx: (stores, mode, fn, opts) => {
      if (stores.includes('search') && mode === 'readwrite' && failing()) {
        counter.attempts++;
        return Promise.reject(new DOMException('full', 'QuotaExceededError'));
      }
      return real.tx(stores, mode, fn, opts);
    },
    onVersionChange: (cb) => real.onVersionChange(cb),
    close: () => {
      real.close();
    },
    get closed() {
      return real.closed;
    },
    get versionChanged() {
      return real.versionChanged;
    },
  };
  return { store, counter };
}

function createRig(
  handle: TestServicesHandle,
  options: {
    lock?: ReturnType<typeof createTestLock>;
    store?: LocalStore;
    recovered?: Promise<boolean>;
  } = {},
): Rig {
  const { services: s } = handle;
  const test = createTestConnection();
  const derived = createChannel();
  const lock = options.lock ?? createTestLock();
  const indexer = createIndexer({
    docStore: {
      open: (docId) => s.docStore.open(docId),
      release: (docId) => {
        s.docStore.release(docId);
      },
      subscribeCommitted: (cb) => s.docStore.subscribeCommitted(cb),
      recovered: () => options.recovered ?? s.docStore.recovered(),
    },
    store: options.store ?? s.store,
    model: s.model,
    library: s.library,
    session: s.session,
    scheduler: s.scheduler,
    clock: handle.clock,
    connection: test.connection,
    lock,
    derived: derived.channel,
  });
  const settle = async (rounds = 60): Promise<void> => {
    for (let i = 0; i < rounds; i++) {
      await tick();
      handle.frames.step();
    }
  };
  const until = async (condition: () => boolean, rounds = 600): Promise<void> => {
    for (let i = 0; i < rounds; i++) {
      if (condition()) return;
      await tick();
      handle.frames.step();
    }
    throw new Error('until: condition not met');
  };
  const rig: Rig = {
    handle,
    indexer,
    test,
    derived,
    lock,
    settle,
    until,
    idle: async () => {
      await until(() => !indexer.status().indexing);
      await settle(10);
    },
    query: async (text) => {
      const result = await test.connection.request('query', { text });
      return result.hits.map((hit) => ({
        ...(hit.pageId === undefined ? {} : { pageId: hit.pageId }),
        notebookId: hit.notebookId,
        source: hit.source,
      }));
    },
  };
  rigs.push(rig);
  return rig;
}

/** Commits, waits past the debounce and lets the pump run. */
async function afterDebounce(rig: Rig): Promise<void> {
  await drive(rig.handle, rig.handle.services.docStore.flush());
  await rig.settle(10);
  rig.handle.clock.advance(2_000);
  await rig.idle();
}

describe('search indexer', () => {
  it('waits for recovery, then indexes every live notebook', async () => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [
      { id: 'p1', typed: 'Mitochondria are the powerhouse' },
      { id: 'p2' },
    ]);
    const history = await addNotebook(handle, 'History', [
      { id: 'p3', typed: 'Treaty of Westphalia' },
    ]);
    const trashed = await addNotebook(handle, 'Archived chemistry', [
      { id: 'p4', typed: 'Covalent bonds' },
    ]);
    handle.services.library.accessor.notebooks.trash(trashed);
    await drive(handle, handle.services.docStore.flush());

    let recover: (value: boolean) => void = () => undefined;
    const recovered = new Promise<boolean>((resolve) => {
      recover = resolve;
    });
    const rig = createRig(handle, { recovered });
    const statuses: boolean[] = [];
    rig.indexer.subscribe(() => statuses.push(rig.indexer.status().indexing));
    rig.indexer.start();
    expect(rig.indexer.status().indexing).toBe(true);
    await rig.settle(20);
    expect(rig.test.calls).toHaveLength(0);

    recover(true);
    await rig.idle();
    expect(rig.indexer.status()).toEqual({ indexing: false, pendingPages: 0 });
    expect(statuses.at(-1)).toBe(false);
    expect(await rig.query('mitochondria')).toEqual([
      { pageId: 'p1', notebookId: biology, source: 'typed' },
    ]);
    expect(await rig.query('westphalia')).toEqual([
      { pageId: 'p3', notebookId: history, source: 'typed' },
    ]);
    expect((await rig.query('biology')).map((hit) => hit.source)).toEqual(['title']);
    expect(await rig.query('covalent')).toEqual([]);
    expect(await rig.query('archived')).toEqual([]);
    expect(rig.test.extracted().sort()).toEqual(['p1', 'p2', 'p3']);
  });

  it('re-extracts a page 2 s after its last commit', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();

    await writeTyped(handle, 'p1', 'Ribosome synthesis');
    await drive(handle, handle.services.docStore.flush());
    await rig.settle(10);
    expect(rig.indexer.status().pendingPages).toBe(1);
    handle.clock.advance(1_900);
    await rig.settle(20);
    expect(await rig.query('ribosome')).toEqual([]);
    handle.clock.advance(100);
    await rig.idle();
    expect((await rig.query('ribosome')).map((hit) => hit.pageId)).toEqual(['p1']);
    expect((await rig.query('mitochondria')).map((hit) => hit.pageId)).toEqual(['p1']);
  });

  it('re-extracts the pages a nen-derived message names', async () => {
    const handle = await services();
    const pdf: PdfPageRef = { blob: 'blob-9', pageIndex: 0, rotation: 0 };
    await addNotebook(handle, 'Lectures', [{ id: 'p1' }, { id: 'p2', pdf }]);
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();

    await writeDerived(handle, ['hwr', 'p1', 'line-a'], hwrLine('photosynthesis diagram'));
    await writeDerived(handle, ['pdfText', 'blob-9', '0'], {
      v: 1,
      pageIndex: 0,
      size: { w: 612, h: 792 },
      items: [{ str: 'Invoice total', box: { x: 0, y: 0, w: 90, h: 12 }, dir: 'ltr', eol: true }],
    });
    rig.derived.dispatch({ type: 'hwr', pageId: 'p1' });
    rig.derived.dispatch({ type: 'pdfText', blobHash: 'blob-9', pageIndex: 0 });
    rig.derived.dispatch({ type: 'pdfText', blobHash: 'other', pageIndex: 0 });
    rig.derived.dispatch({ type: 'hwr', pageId: 'not-indexed' });
    rig.derived.dispatch('noise');
    expect(rig.indexer.status().pendingPages).toBe(2);
    handle.clock.advance(2_000);
    await rig.idle();
    expect(await rig.query('photosynthesis')).toEqual([
      expect.objectContaining({ pageId: 'p1', source: 'hwr' }),
    ]);
    expect(await rig.query('invoice')).toEqual([
      expect.objectContaining({ pageId: 'p2', source: 'pdf' }),
    ]);
  });

  it('runs nothing while a contact is held (E4)', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();

    await writeTyped(handle, 'p1', 'Chloroplast');
    await drive(handle, handle.services.docStore.flush());
    const endContact = handle.services.scheduler.beginContact();
    const before = rig.test.calls.length;
    handle.clock.advance(2_000);
    await rig.settle(60);
    expect(rig.test.calls.length).toBe(before);
    expect(await rig.query('chloroplast')).toEqual([]);
    endContact();
    handle.clock.advance(CONTACT_COOLDOWN_MS);
    await rig.idle();
    expect((await rig.query('chloroplast')).map((hit) => hit.pageId)).toEqual(['p1']);
  });

  it('indexes the open notebook first', async () => {
    const handle = await services();
    await addNotebook(handle, 'First', [{ id: 'a1', typed: 'alpha' }, { id: 'a2' }]);
    const open = await addNotebook(handle, 'Second', [{ id: 'b1', typed: 'beta' }, { id: 'b2' }]);
    handle.setCurrentNotebookId(open);
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();
    expect(rig.test.extracted().slice(0, 2).sort()).toEqual(['b1', 'b2']);
    expect(rig.test.extracted()).toHaveLength(4);
  });

  it('writes records and answers from a current record without re-extracting', async () => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const first = createRig(handle);
    first.indexer.start();
    await first.idle();
    await first.indexer.flush();
    const stored = (await readRecord(handle.services.store, biology)) as { indexVersion: number };
    expect(stored.indexVersion).toBe(INDEX_VERSION);
    first.indexer.dispose();

    const second = createRig(handle);
    second.indexer.start();
    await second.idle();
    expect(second.test.extracted()).toEqual([]);
    expect((await second.query('mitochondria')).map((hit) => hit.pageId)).toEqual(['p1']);
  });

  it.each([
    ['corrupt', (id: string) => ({ v: 1, indexVersion: INDEX_VERSION, notebookId: id, index: 7 })],
    [
      'from an older index version',
      (id: string) => ({ v: 1, indexVersion: 0, notebookId: id, modified: {}, index: '{}' }),
    ],
  ])('rebuilds from a %s record', async (_label, make) => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    await handle.services.store.tx(['search'], 'readwrite', (t) =>
      t.objectStore('search').put(make(biology), biology),
    );
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();
    expect(rig.test.extracted()).toEqual(['p1']);
    expect((await rig.query('mitochondria')).map((hit) => hit.pageId)).toEqual(['p1']);
  });

  it('ignores and rebuilds a record made by the previous tokenizer (T14u)', async () => {
    const handle = await services();
    const kana = await addNotebook(handle, 'Units', [{ id: 'p1', typed: 'Wert 5 ㌥' }]);
    // The previous tokenizer indexed `㌥` as the one term `テシ`, which no query of today reaches.
    const old = createSearchCore();
    old.setNotebook(kana, { title: 'Units', tags: [], trashed: false, pages: ['p1'] });
    old.replacePages(kana, [{ pageId: 'p1', typed: 'wert 5 テシ', pdf: '', hwr: '' }]);
    const modified = handle.services.library.accessor.notebooks.get(kana)?.modified ?? {};
    await writeRecord(handle.services.store, {
      v: 1,
      // Literal on purpose: version 1 is the tokenizer before T14u, so lowering INDEX_VERSION fails this test.
      indexVersion: 1,
      notebookId: kana,
      modified,
      index: old.serialize(kana) ?? '',
    });
    const rig = createRig(handle);
    rig.indexer.start();
    // As on a first start: no hit while the pages are extracted, and no error.
    expect(await rig.query('デシ')).toEqual([]);
    await rig.idle();
    expect(rig.test.extracted()).toEqual(['p1']);
    for (const query of ['㌥', 'デシ', 'テシ']) {
      expect(
        (await rig.query(query)).map((hit) => hit.pageId),
        query,
      ).toEqual(['p1']);
    }
    await rig.indexer.flush();
    const stored = (await readRecord(handle.services.store, kana)) as { indexVersion: number };
    expect(stored.indexVersion).toBe(INDEX_VERSION);
  });

  it('answers from a stale record at once and re-extracts its pages', async () => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const first = createRig(handle);
    first.indexer.start();
    await first.idle();
    await first.indexer.flush();
    first.indexer.dispose();

    // Another device edited the notebook while this tab was closed.
    await writeTyped(handle, 'p1', 'Golgi apparatus');
    handle.clock.advance(5_000);
    handle.services.library.accessor.touchModified(biology);
    await drive(handle, handle.services.docStore.flush());

    const second = createRig(handle);
    second.indexer.start();
    await second.until(() => second.test.calls.some((call) => call.type === 'load'));
    expect((await second.query('mitochondria')).map((hit) => hit.pageId)).toEqual(['p1']);
    await second.idle();
    expect(second.test.extracted()).toEqual(['p1']);
    expect((await second.query('golgi')).map((hit) => hit.pageId)).toEqual(['p1']);
    await second.indexer.flush();
    const stored = (await readRecord(handle.services.store, biology)) as {
      modified: Record<string, number>;
    };
    expect(stored.modified).toEqual(
      handle.services.library.accessor.notebooks.get(biology)?.modified,
    );
  });

  it('keeps the index in memory when a write fails and retries later (D7)', async () => {
    const handle = await services();
    const real = handle.services.store;
    let failWrites = true;
    const { store, counter } = failingSearchWrites(real, () => failWrites);
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const rig = createRig(handle, { store });
    rig.indexer.start();
    await rig.idle();
    const before = counter.attempts;
    await rig.indexer.flush();
    expect(counter.attempts).toBeGreaterThan(before);
    expect((await rig.query('mitochondria')).map((hit) => hit.pageId)).toEqual(['p1']);

    failWrites = false;
    handle.clock.advance(30_000);
    await rig.settle(40);
    expect(await readRecord(real, biology)).toBeDefined();
  });

  it('never writes records in a tab without the lock (R4)', async () => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const lock = createTestLock(false);
    const rig = createRig(handle, { lock });
    rig.indexer.start();
    await rig.idle();
    await rig.indexer.flush();
    handle.clock.advance(60_000);
    await rig.settle(20);
    expect(await readRecord(handle.services.store, biology)).toBeUndefined();
    expect((await rig.query('mitochondria')).map((hit) => hit.pageId)).toEqual(['p1']);

    lock.set(true);
    await rig.settle(40);
    expect(await readRecord(handle.services.store, biology)).toBeDefined();
  });

  it('drops a trashed notebook, keeps its record and brings it back on restore', async () => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();
    await rig.indexer.flush();

    handle.services.library.accessor.notebooks.trash(biology);
    await afterDebounce(rig);
    expect(await rig.query('mitochondria')).toEqual([]);
    expect(await readRecord(handle.services.store, biology)).toBeDefined();

    const before = rig.test.extracted().length;
    handle.services.library.accessor.notebooks.restore(biology);
    await afterDebounce(rig);
    expect((await rig.query('mitochondria')).map((hit) => hit.pageId)).toEqual(['p1']);
    expect(rig.test.extracted().length).toBe(before);
  });

  it('follows title, tag and page-list changes', async () => {
    const handle = await services();
    const { library, docStore, model } = handle.services;
    const biology = await addNotebook(handle, 'Biology', [
      { id: 'p1', typed: 'Mitochondria' },
      { id: 'p2', typed: 'Chloroplast' },
    ]);
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();

    const tag = library.accessor.tags.create({ name: 'Exam prep' });
    library.accessor.notebooks.setTags(biology, [tag.id]);
    library.accessor.notebooks.update(biology, { title: 'Cell biology' });
    const doc = await docStore.open(notebookDocId(biology));
    notebookOf(doc, model).pages.trash('p2');
    notebookOf(doc, model).pages.create({ id: 'p3' });
    docStore.release(notebookDocId(biology));
    await writeTyped(handle, 'p3', 'Endoplasmic reticulum');
    await afterDebounce(rig);

    expect((await rig.query('cell')).map((hit) => hit.source)).toEqual(['title']);
    expect((await rig.query('exam')).map((hit) => hit.source)).toEqual(['tag']);
    expect(await rig.query('chloroplast')).toEqual([]);
    expect((await rig.query('reticulum')).map((hit) => hit.pageId)).toEqual(['p3']);
  });

  it('deletes the records of notebooks that no longer exist on the first pass', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    await writeRecord(handle.services.store, {
      v: 1,
      indexVersion: INDEX_VERSION,
      notebookId: 'purged-notebook',
      modified: {},
      index: '{}',
    });
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();
    expect(await readRecord(handle.services.store, 'purged-notebook')).toBeUndefined();
  });

  it('reloads every notebook after a backend reset', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();
    rig.test.swap();
    expect(await rig.query('mitochondria')).toEqual([]);
    rig.indexer.reset();
    await rig.idle();
    expect((await rig.query('mitochondria')).map((hit) => hit.pageId)).toEqual(['p1']);
  });

  it('clears handwriting text, deletes every record and tells the other tabs', async () => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    await writeDerived(handle, ['hwr', 'p1', 'line-a'], hwrLine('photosynthesis'));
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();
    await rig.indexer.flush();
    expect(await rig.query('photosynthesis')).toHaveLength(1);

    await drive(handle, rig.indexer.clearHandwriting());
    expect(rig.derived.posted).toEqual([HWR_CLEARED_MESSAGE]);
    expect(await rig.query('photosynthesis')).toEqual([]);
    expect((await rig.query('mitochondria')).map((hit) => hit.pageId)).toEqual(['p1']);
    expect(await readRecord(handle.services.store, biology)).toBeUndefined();
    // The holder writes the notebook again at the next interval, without the handwriting.
    handle.clock.advance(30_000);
    await rig.settle(40);
    expect(await readRecord(handle.services.store, biology)).toBeDefined();
  });

  it('rejects a clear whose records it could not delete, and a retry deletes them', async () => {
    const handle = await services();
    const real = handle.services.store;
    let failWrites = false;
    const { store } = failingSearchWrites(real, () => failWrites);
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    await writeDerived(handle, ['hwr', 'p1', 'line-a'], hwrLine('photosynthesis'));
    const rig = createRig(handle, { store });
    rig.indexer.start();
    await rig.idle();
    await rig.indexer.flush();
    expect(await readRecord(real, biology)).toBeDefined();

    failWrites = true;
    await expect(drive(handle, rig.indexer.clearHandwriting())).rejects.toThrow(HWR_CLEAR_FAILED);
    // The stored record still holds the text: nothing may report the handwriting gone.
    expect(await readRecord(real, biology)).toBeDefined();
    expect(await rig.query('photosynthesis')).toEqual([]);

    failWrites = false;
    await drive(handle, rig.indexer.clearHandwriting());
    expect(await readRecord(real, biology)).toBeUndefined();
  });

  it('rejects a clear still waiting when the indexer is disposed', async () => {
    const handle = await services();
    const rig = createRig(handle, { recovered: new Promise<boolean>(() => undefined) });
    rig.indexer.start();
    const clear = rig.indexer.clearHandwriting();
    rig.indexer.dispose();
    await expect(clear).rejects.toThrow('search: disposed');
  });

  it('drops handwriting text when another tab removed the model', async () => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1' }]);
    await writeDerived(handle, ['hwr', 'p1', 'line-a'], hwrLine('photosynthesis'));
    const rig = createRig(handle);
    rig.indexer.start();
    await rig.idle();
    await rig.indexer.flush();
    rig.derived.dispatch(HWR_CLEARED_MESSAGE);
    await rig.settle(20);
    expect(await rig.query('photosynthesis')).toEqual([]);
    expect(rig.derived.posted).toEqual([]);
    expect(await readRecord(handle.services.store, biology)).toBeDefined();
  });

  it('stops listening on dispose', async () => {
    const handle = await services();
    const rig = createRig(handle);
    rig.indexer.start();
    expect(rig.derived.listeners()).toBe(1);
    rig.indexer.dispose();
    expect(rig.derived.listeners()).toBe(0);
    expect(rig.indexer.status().indexing).toBe(false);
    await expect(rig.indexer.clearHandwriting()).resolves.toBeUndefined();
  });
});
